'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const Dedup = require('../electron/inbox-dedup');
const { createLlmUsageStore } = require('../electron/llm-usage');

const DEFAULT = [
  '你是收纳助手。下面每组是本地比对后拿不准的条目，请判断它们是不是同一条内容的重复收纳。',
  '',
  '要求：',
  '· 只根据资料判断，不要编造资料里没有的信息。',
  '· 对每一组只输出一行：组号、是或否。格式：1 是',
  '· 不要引号，不要解释，不要输出其他文字。',
  '· 标点、空白、换行或语气略有不同，但内容实质相同，判为是。',
  '· 主题相近但不是同一件事、同一份材料，判为否。'
].join('\n');

test('C11 内置提示词逐字一致，用量 kind 接受 inbox-dedup', (t) => {
  assert.equal(Dedup.DEFAULT_DEDUP_PROMPT, DEFAULT);
  const system = Dedup.buildDedupSystem(DEFAULT);
  assert.ok(system.startsWith(DEFAULT + '\n\n'));
  assert.ok(system.endsWith(Dedup.DEDUP_SAFETY));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lanli-dedup-usage-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const store = createLlmUsageStore({ file: path.join(dir, 'llm-usage.jsonl') });
  const base = { at: Date.now(), status: 'success', baseURL: 'https://api.example.org', requestedModel: 'm', durationMs: 1, usage: null };
  store.record({ ...base, kind: 'inbox-dedup' });
  store.record({ ...base, kind: 'inbox-title' });
  store.record({ ...base, kind: 'not-a-kind' });
  const q = store.query({ period: 'all' });
  assert.equal(q.summary.requests, 2);
  assert.deepEqual(q.tasks.map((r) => r.kind).sort(), ['inbox-dedup', 'inbox-title']);
});

test('C4 文字规范化后完全一致 → 本地确定；标题不同不影响；空正文不互为重复', () => {
  assert.equal(Dedup.normalizeText('  你好\r\n世界  '), '你好\n世界');
  assert.equal(Dedup.classifyTextPair('  同一段\r\n文字  ', '同一段\n文字'), 'exact');
  assert.equal(Dedup.classifyTextPair('', ''), 'no');
  assert.equal(Dedup.classifyTextPair('   ', '\n'), 'no');
  const found = Dedup.findDuplicateGroups({
    seedIds: ['a'],
    items: [
      { id: 'a', type: 'text', body: '  同一段\r\n正文  ', createdAt: '2026-01-01T10:00:00.000Z', label: '标题甲' },
      { id: 'b', type: 'text', body: '同一段\n正文', createdAt: '2026-01-02T10:00:00.000Z', label: '标题乙' },
      { id: 'c', type: 'text', body: '', createdAt: '2026-01-03T10:00:00.000Z' },
      { id: 'd', type: 'text', body: '', createdAt: '2026-01-04T10:00:00.000Z' }
    ]
  });
  assert.equal(found.localGroups.length, 1);
  assert.deepEqual(found.localGroups[0].items.map((i) => i.id).sort(), ['a', 'b']);
  assert.equal(found.localGroups[0].keepId, 'a');
  assert.equal(found.llmGroups.length, 0);
});

test('C5 相似度阈值：≥20 字且 0.88≤sim<1 → llm；低于或不完全一致的过短 → no', () => {
  const longA = '作业：3 -> 3 快速构建 Mac Apple Silicon';
  const longB = '作业 3 -> 3 快速构建 Mac Apple Silicon';
  assert.equal(longA.length >= 20, true);
  assert.ok(Dedup.similarity(longA, longB) >= 0.88);
  assert.ok(Dedup.similarity(longA, longB) < 1);
  assert.equal(Dedup.classifyTextPair(longA, longB), 'llm');
  assert.equal(Dedup.classifyTextPair('短句甲', '短句乙'), 'no');
  assert.equal(Dedup.classifyTextPair('完全不同的一段话啊啊啊啊啊啊啊啊啊啊', '另一件完全不相关的事情哈哈哈'), 'no');
});

test('C6 图片/文件 sha256 或缺失时 path+size → 本地确定', () => {
  const sha = crypto.createHash('sha256').update('same-bytes').digest('hex');
  assert.equal(Dedup.classifyBinaryPair(
    { sha256: sha, missing: false },
    { sha256: sha, missing: false }
  ), 'exact');
  assert.equal(Dedup.classifyBinaryPair(
    { sha256: null, missing: true, sourcePath: '/tmp/a/b.dmg ', size: 12 },
    { sha256: null, missing: true, sourcePath: '/tmp/a/b.dmg', size: 12 }
  ), 'exact');
  assert.equal(Dedup.classifyBinaryPair(
    { sha256: null, missing: true, sourcePath: '/tmp/a/b.dmg', size: 12 },
    { sha256: null, missing: true, sourcePath: '/tmp/a/b.dmg', size: 99 }
  ), 'no');
  assert.equal(Dedup.classifyBinaryPair(
    { sha256: 'aa', missing: false },
    { sha256: 'bb', missing: false }
  ), 'no');
});

test('C7 链接规范化与相似度区间', () => {
  assert.equal(Dedup.normalizeUrl(' https://Example.com/path/ '), 'https://Example.com/path');
  assert.equal(Dedup.normalizeUrl('https://example.com/'), 'https://example.com');
  assert.equal(Dedup.normalizeUrl('https://example.com'), 'https://example.com');
  assert.equal(Dedup.normalizeUrl('/'), '/');
  assert.equal(Dedup.classifyLinkPair('https://a.com/x/', 'https://a.com/x'), 'exact');
  const u1 = 'https://example.com/docs/very-long-path-name-alpha';
  const u2 = 'https://example.com/docs/very-long-path-name-beta';
  assert.equal(Dedup.classifyLinkPair(u1, u2), 'llm');
});

test('C8 查找范围：未归档全部、归档不参与、跨类型不比、以已选为种子', () => {
  const found = Dedup.findDuplicateGroups({
    seedIds: ['seed-text'],
    items: [
      { id: 'seed-text', type: 'text', body: '重复正文内容示例', createdAt: '2026-01-01T01:00:00.000Z' },
      { id: 'other-text', type: 'text', body: '重复正文内容示例', createdAt: '2026-01-01T02:00:00.000Z' },
      { id: 'archived', type: 'text', body: '重复正文内容示例', archived: true, createdAt: '2026-01-01T03:00:00.000Z' },
      { id: 'seed-link', type: 'link', url: 'https://x.test/a', createdAt: '2026-01-01T04:00:00.000Z' },
      { id: 'same-as-text-url', type: 'text', body: 'https://x.test/a', createdAt: '2026-01-01T05:00:00.000Z' },
      { id: 'dir-file', type: 'file', isDir: true, sourcePath: '/tmp/d', size: 0, missing: true, createdAt: '2026-01-01T06:00:00.000Z' },
      { id: 'unrelated', type: 'text', body: '别的内容', createdAt: '2026-01-01T07:00:00.000Z' }
    ]
  });
  assert.equal(found.localGroups.length, 1);
  assert.deepEqual(found.localGroups[0].items.map((i) => i.id).sort(), ['other-text', 'seed-text']);
  // 只有 seed-link 被选时才找链接重复；这里种子不含它，链接组不应出现
  assert.equal(found.localGroups.some((g) => g.type === 'link'), false);
});

test('默认保留较早一条；页脚文案；连通组合并', () => {
  assert.equal(Dedup.defaultKeepId([
    { id: 'b', createdAt: '2026-01-02T00:00:00.000Z' },
    { id: 'a', createdAt: '2026-01-01T00:00:00.000Z' }
  ]), 'a');
  assert.equal(Dedup.defaultKeepId([
    { id: 'b', createdAt: '2026-01-01T00:00:00.000Z' },
    { id: 'a', createdAt: '2026-01-01T00:00:00.000Z' }
  ]), 'a');
  assert.equal(Dedup.previewFooter(2, 3, 2), '已选 2 / 3 组，将删除 2 项');

  const found = Dedup.findDuplicateGroups({
    seedIds: ['a'],
    items: [
      { id: 'a', type: 'text', body: '同一正文', createdAt: '2026-01-01T00:00:00.000Z' },
      { id: 'b', type: 'text', body: '同一正文', createdAt: '2026-01-02T00:00:00.000Z' },
      { id: 'c', type: 'text', body: '同一正文', createdAt: '2026-01-03T00:00:00.000Z' }
    ]
  });
  assert.equal(found.localGroups.length, 1);
  assert.equal(found.localGroups[0].items.length, 3);
  assert.equal(found.localGroups[0].keepId, 'a');
});

test('模型回复解析与用户消息结构', () => {
  const groups = [
    { type: 'text', items: [{ body: '甲' }, { body: '乙' }] },
    { type: 'text', items: [{ body: '丙' }, { body: '丁' }] }
  ];
  const user = Dedup.buildDedupUser(groups);
  assert.ok(user.includes('<<<资料>>>'));
  assert.ok(user.includes('<<<结束>>>'));
  assert.ok(user.includes('第 1 组'));
  const map = Dedup.parseDedupResponse('1 是\n2 否\n废话\n3 是', 2);
  assert.equal(map.get(1), true);
  assert.equal(map.get(2), false);
  assert.equal(map.has(3), false);
});

test('fileSha256 可读文件', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lanli-dedup-hash-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const f = path.join(dir, 'a.bin');
  fs.writeFileSync(f, 'payload');
  const expect = crypto.createHash('sha256').update('payload').digest('hex');
  assert.equal(Dedup.fileSha256(f), expect);
  assert.equal(Dedup.fileSha256(path.join(dir, 'missing.bin')), null);
});
