'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Tag = require('../electron/inbox-tag');
const { createLlmUsageStore } = require('../electron/llm-usage');

const lib = (names) => names.map((name, i) => ({ id: `t_${i}`, name }));

test('C11 内置提示词与合同逐字一致', () => {
  const expected = [
    '你是栏历的打标签助手。只会从用户提供的已有标签里挑选，不得发明新标签。',
    '根据条目的标题和正文，选出最贴切的已有标签，可以多选，也可以一个都不选。',
    '只输出标签名，多个用顿号分隔；没有合适的就输出「无」。',
    '不要解释。'
  ].join('\n');
  assert.equal(Tag.DEFAULT_TAG_PROMPT, expected);
  assert.equal(Tag.TAG_TIMEOUT_MS, 30000);
  assert.match(Tag.buildTagSystem(), /不得发明新标签/);
});

test('C4 中文完整子串、英文单词边界、已有不重复、短标签不做本地包含', () => {
  const library = lib(['工作', 'VC', 'A', '重要', 'iPhone']);
  const work = Tag.localHits({
    id: 'a',
    type: 'text',
    title: '今日工作安排',
    body: '下午开会'
  }, library);
  assert.deepEqual(work, ['工作']);

  const vcHit = Tag.localHits({
    id: 'b',
    title: '约了 VC 见面',
    body: ''
  }, library);
  assert.deepEqual(vcHit, ['VC']);

  const vcMiss = Tag.localHits({
    id: 'c',
    title: 'CVC 融资记录',
    body: 'visitCVCnow'
  }, library);
  assert.deepEqual(vcMiss, []);

  const already = Tag.localHits({
    id: 'd',
    title: '今日工作安排',
    body: '',
    tags: ['工作']
  }, library);
  assert.deepEqual(already, []);

  const short = Tag.localHits({
    id: 'e',
    title: 'A 计划表',
    body: 'AAAAAAAA'
  }, library);
  assert.deepEqual(short, []);

  const fileHit = Tag.localHits({
    id: 'f',
    type: 'file',
    title: '扫描件',
    sourcePath: '/tmp/重要合同.pdf',
    file: '重要合同.pdf'
  }, library);
  assert.deepEqual(fileHit, ['重要']);

  const linkHit = Tag.localHits({
    id: 'g',
    type: 'link',
    title: '资料',
    targetUrl: 'https://example.com/工作手册'
  }, library);
  assert.deepEqual(linkHit, ['工作']);
});

test('C4 英文大小写不敏感，NFC 规范化', () => {
  const library = lib(['GitHub']);
  const hits = Tag.localHits({
    id: 'h',
    title: 'github 仓库地址',
    body: ''
  }, library);
  assert.deepEqual(hits, ['GitHub']);

  const cafe = lib(['café']);
  const composed = Tag.localHits({
    id: 'i',
    title: 'café 笔记',
    body: ''
  }, cafe);
  assert.deepEqual(composed, ['café']);
});

test('C5 / C6 本地已命中不送模型；零命中且标题加正文≥20 且有正文才送', () => {
  const library = lib(['工作', '生活']);
  const local = Tag.localHits({ id: 'a', title: '工作日记', body: '今天写了很长一段正文内容足够二十字' }, library);
  assert.ok(local.length);
  assert.equal(Tag.shouldSendToLlm({ id: 'a', title: '工作日记', body: '今天写了很长一段正文内容足够二十字' }, local, library), false);

  const long = { id: 'b', type: 'text', title: '今日随记', body: '这是一段超过二十个字符的正文内容啊' };
  assert.ok(Tag.charCount((long.title + long.body)) >= 20);
  assert.equal(Tag.localHits(long, library).length, 0);
  assert.equal(Tag.shouldSendToLlm(long, [], library), true);

  const short = { id: 'c', type: 'text', title: '短', body: '不够二十' };
  assert.equal(Tag.shouldSendToLlm(short, [], library), false);

  const fileOnly = { id: 'd', type: 'file', title: '一份很长的文件标题足够二十个字符了吧', sourcePath: '/tmp/abc.pdf' };
  assert.equal(Tag.shouldSendToLlm(fileOnly, [], library), false);

  assert.equal(Tag.shouldSendToLlm(long, [], []), false);
});

test('C7 模型新名字、已有标签、重复一律丢弃', () => {
  const library = lib(['工作', '生活']);
  const out = Tag.filterSuggestions(
    ['工作', '工作', '发明标签', '生活', ' 生活 ', '无', 'Life'],
    library,
    ['工作']
  );
  assert.deepEqual(out, ['生活']);
});

test('parseTagResponse 按序号解析顿号，单条可无序号，无则空', () => {
  const map = Tag.parseTagResponse('1. 工作、生活\n2. 无\n3. 发明标签、工作', 3);
  assert.deepEqual(map.get(1), ['工作', '生活']);
  assert.deepEqual(map.get(2), []);
  assert.deepEqual(map.get(3), ['发明标签', '工作']);
  assert.deepEqual(Tag.parseTagResponse('无', 1).get(1), []);
  assert.deepEqual(Tag.parseTagResponse('生活、工作', 1).get(1), ['生活', '工作']);
});

test('suggestItems 分出本地行与待送模型项；页脚文案固定', () => {
  const library = lib(['工作']);
  const { localRows, pendingLlm, uncertainCount } = Tag.suggestItems({
    library,
    items: [
      { id: 'a', type: 'text', title: '工作安排', body: '短' },
      { id: 'b', type: 'text', title: '今日随记', body: '这是一段超过二十个字符的正文内容啊' },
      { id: 'c', type: 'text', title: '短', body: '不够' }
    ]
  });
  assert.equal(localRows.length, 1);
  assert.equal(localRows[0].id, 'a');
  assert.equal(localRows[0].source, 'local');
  assert.deepEqual(localRows[0].suggested, ['工作']);
  assert.equal(pendingLlm.length, 1);
  assert.equal(pendingLlm[0].id, 'b');
  assert.equal(uncertainCount, 1);
  assert.equal(Tag.previewFooter(1, 2, 3), '已选 1 / 2 项，将添加 3 个标签');
});

test('buildTagUser 只带标题正文和已有标签名单，不带文件二进制', () => {
  const user = Tag.buildTagUser(lib(['工作']), [{ id: 'a', title: '随记', body: '正文一段', file: 'x.bin', sha256: 'abc' }]);
  assert.match(user, /已有标签：工作/);
  assert.match(user, /标题：随记/);
  assert.match(user, /正文：正文一段/);
  assert.doesNotMatch(user, /x\.bin|abc/);
  assert.match(user, /<<<资料>>>/);
});

test('C11 用量 kind 接受 inbox-tag', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lanli-tag-usage-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const store = createLlmUsageStore({ file: path.join(dir, 'llm-usage.jsonl') });
  const base = { at: Date.now(), status: 'success', baseURL: 'https://api.example.org', requestedModel: 'm', durationMs: 1, usage: null };
  store.record({ ...base, kind: 'inbox-tag' });
  store.record({ ...base, kind: 'not-a-kind' });
  const q = store.query({ period: 'all' });
  assert.equal(q.summary.requests, 1);
  assert.equal(q.tasks[0].kind, 'inbox-tag');
});
