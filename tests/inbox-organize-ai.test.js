'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Org = require('../electron/inbox-organize');
const C = require('../electron/reader-core');
const { createLlmUsageStore } = require('../electron/llm-usage');

const DEFAULT = [
  '你是收纳助手。请用简体中文给这条内容起一个更清楚的标题，',
  '原文是外语也用中文。',
  '',
  '要求：',
  '· 只输出一行标题，不要引号，不要解释，不要编号。',
  '· 不超过 30 个字。',
  '· 保留关键专有名词、路径、数字；去掉时间戳、无意义前缀和重复信息。',
  '· 不要编造原内容里没有的信息。'
].join('\n');

test('默认提示词与契约逐字一致', () => {
  assert.equal(Org.DEFAULT_ORGANIZE_PROMPT, DEFAULT);
});

test('system 以用户提示词开头、以固定安全说明结尾', () => {
  const custom = '自定义提示词';
  const system = Org.buildOrganizeSystem(custom);
  assert.ok(system.startsWith(custom + '\n\n'));
  assert.ok(system.endsWith(Org.ORGANIZE_SAFETY));
  assert.equal(system, `${custom}\n\n${Org.ORGANIZE_SAFETY}`);
  assert.equal(Org.buildOrganizeSystem('  '), `${DEFAULT}\n\n${Org.ORGANIZE_SAFETY}`);
});

test('user 含当前标题、类型和 <<<内容>>> 标记', () => {
  const text = Org.buildOrganizeUser({
    type: 'text', title: '原标题', displayTitle: '显示标题', body: '正文第一段\n第二段'
  });
  assert.equal(text, '当前标题：显示标题\n类型：文字\n<<<内容>>>\n正文第一段\n第二段\n<<<结束>>>');

  const link = Org.buildOrganizeUser({
    type: 'link', title: '链接名', sourceUrl: 'https://example.com/a'
  });
  assert.equal(link, '当前标题：链接名\n类型：链接\n<<<内容>>>\nhttps://example.com/a\n链接名\n<<<结束>>>');

  const file = Org.buildOrganizeUser({
    type: 'file', title: '笔记.txt', file: '笔记.txt', sourcePath: '/tmp/笔记.txt'
  });
  assert.equal(file, '当前标题：笔记.txt\n类型：文件\n<<<内容>>>\n笔记.txt\n/tmp/笔记.txt\n<<<结束>>>');

  const image = Org.buildOrganizeUser({ type: 'image', title: '截图' });
  assert.equal(image, '当前标题：截图\n类型：图片\n<<<内容>>>\n\n<<<结束>>>');
});

test('文字正文最多 4000 字，优先 body', () => {
  const long = '中'.repeat(4010);
  const user = Org.buildOrganizeUser({ type: 'text', title: 't', body: long, preview: '预览' });
  const inner = user.split('<<<内容>>>\n')[1].split('\n<<<结束>>>')[0];
  assert.equal([...inner].length, 4000);
  const fallback = Org.buildOrganizeUser({ type: 'text', title: 't', preview: '只用预览' });
  assert.match(fallback, /只用预览/);
});

test('模型标题：取第一行、去包裹引号、空则失败、换行压空格、超过 120 字截断', () => {
  assert.deepEqual(Org.normalizeGeneratedTitle('  新标题  \n第二行'), { ok: true, title: '新标题' });
  assert.deepEqual(Org.normalizeGeneratedTitle('"加引号的标题"'), { ok: true, title: '加引号的标题' });
  assert.deepEqual(Org.normalizeGeneratedTitle('「中文引号」'), { ok: true, title: '中文引号' });
  assert.deepEqual(Org.normalizeGeneratedTitle('“弯引号”'), { ok: true, title: '弯引号' });
  assert.equal(Org.normalizeGeneratedTitle('   \n').ok, false);
  assert.equal(Org.normalizeGeneratedTitle('""').ok, false);
  const long = '字'.repeat(125);
  const cut = Org.normalizeGeneratedTitle(long);
  assert.equal(cut.ok, true);
  assert.equal([...cut.title].length, 120);
});

test('AI 改提示词 system 面向收纳，不改帮阅原文', () => {
  const m = Org.buildOrganizeRewriteMessages({ prompt: '旧提示词\n第二行', request: '  再短一些  ' });
  assert.equal(m.system, Org.ORGANIZE_REWRITE_SYSTEM);
  assert.ok(m.system.includes('给收纳助手整理标题用的'));
  assert.equal(m.system.includes('给阅读助手整理文章用的'), false);
  assert.equal(C.REWRITE_SYSTEM.includes('给阅读助手整理文章用的'), true);
  assert.equal(m.user, '<<<现行提示词>>>\n旧提示词\n第二行\n<<<结束>>>\n\n<<<修改需求>>>\n再短一些\n<<<结束>>>');
});

test('预览页脚与可写项：只计已勾选且有变化', () => {
  const rows = [
    { id: 'a', checked: true, unchanged: false, failed: false },
    { id: 'b', checked: true, unchanged: true, failed: false },
    { id: 'c', checked: false, unchanged: false, failed: false },
    { id: 'd', checked: false, unchanged: false, failed: true }
  ];
  const s = Org.previewState(rows);
  assert.equal(s.footer, '已选 2 / 4 项将写入（1 项无变化）');
  assert.equal(s.canAccept, true);
  assert.deepEqual(s.writableIds, ['a']);
  const none = Org.previewState(rows.map((r) => ({ ...r, checked: r.unchanged })));
  assert.equal(none.canAccept, false);
  assert.equal(Org.successToast(3), '已更新 3 项标题');
  assert.equal(Org.partialToast(2, 1), '2 项已完成，1 项失败，请重试');
});

test('整理提示词与帮阅提示词文件互不影响', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lanli-org-prompt-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const readerFile = path.join(dir, 'reader-prompt.txt');
  const orgFile = path.join(dir, 'inbox-organize-prompt.txt');
  const reader = C.createPromptStore({ file: readerFile });
  const organize = C.createPromptStore({ file: orgFile, defaultPrompt: Org.DEFAULT_ORGANIZE_PROMPT });
  assert.equal(organize.get(), DEFAULT);
  assert.equal(reader.get(), C.DEFAULT_PROMPT);
  const saved = organize.save('收纳专用提示词');
  assert.equal(saved.ok, true);
  assert.equal(organize.get(), '收纳专用提示词');
  assert.equal(reader.get(), C.DEFAULT_PROMPT);
  reader.save('帮阅专用提示词');
  assert.equal(organize.get(), '收纳专用提示词');
  const empty = organize.save('   ');
  assert.equal(empty.ok, false);
  assert.equal(empty.error, '提示词不能为空');
  assert.equal(organize.get(), '收纳专用提示词');
  assert.equal(organize.reset(), DEFAULT);
  assert.equal(organize.get(), DEFAULT);
  assert.equal(reader.get(), '帮阅专用提示词');
});

test('用量 kind 接受 inbox-title 与 inbox-prompt-rewrite，不丢帮阅 kind', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lanli-org-usage-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const store = createLlmUsageStore({ file: path.join(dir, 'llm-usage.jsonl') });
  const base = { at: Date.now(), status: 'success', baseURL: 'https://api.example.org', requestedModel: 'm', durationMs: 1, usage: null };
  store.record({ ...base, kind: 'summarize' });
  store.record({ ...base, kind: 'inbox-title' });
  store.record({ ...base, kind: 'inbox-prompt-rewrite' });
  store.record({ ...base, kind: 'not-a-kind' });
  const q = store.query({ period: 'all' });
  assert.equal(q.summary.requests, 3);
  assert.deepEqual(q.tasks.map((r) => r.kind).sort(), ['inbox-prompt-rewrite', 'inbox-title', 'summarize']);
});
