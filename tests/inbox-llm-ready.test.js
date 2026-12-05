'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createInboxOrganizeController } = require('../electron/inbox-organize-main');
const { createKeyStore } = require('../electron/reader-core');
const { createLlmUsageStore } = require('../electron/llm-usage');

const LONG_A = '作业：3 -> 3 快速构建 Mac Apple Silicon';
const LONG_B = '作业 3 -> 3 快速构建 Mac Apple Silicon';
const UNCERTAIN_BODY = '这是一段超过二十个字符的正文内容啊';

function fakeIpc() {
  const handlers = new Map();
  return {
    handle: (ch, fn) => { handlers.set(ch, fn); },
    on: () => {},
    invoke: (ch, arg) => handlers.get(ch)(null, arg)
  };
}

function makeEnv({ key, fetchBody }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lanli-llm-ready-'));
  const keyFile = path.join(dir, 'reader-api-key');
  if (key) fs.writeFileSync(keyFile, key, { mode: 0o600 });
  const calls = [];
  const fetchImpl = async () => {
    calls.push(true);
    return {
      ok: true,
      status: 200,
      json: async () => ({ choices: [{ message: { content: fetchBody } }] }),
      text: async () => fetchBody
    };
  };
  const longItems = [
    { id: 'a', type: 'text', title: '近义甲', body: LONG_A, preview: LONG_A, createdAt: '2026-01-01T10:00:00.000Z', createdMs: 1, tags: [] },
    { id: 'b', type: 'text', title: '近义乙', body: LONG_B, preview: LONG_B, createdAt: '2026-01-01T11:00:00.000Z', createdMs: 2, tags: [] }
  ];
  const tagItem = {
    id: 'u', type: 'text', title: '今日随记', body: UNCERTAIN_BODY, preview: UNCERTAIN_BODY,
    createdAt: '2026-01-01T12:00:00.000Z', createdMs: 3, tags: []
  };
  const items = [...longItems, tagItem];
  const store = {
    list: () => items,
    get: (id) => {
      const meta = items.find((m) => m.id === id);
      if (!meta) throw new Error('missing');
      return { meta, body: meta.body };
    },
    tags: { list: () => [{ id: 't1', name: '工作' }] }
  };
  const ipc = fakeIpc();
  const ctrl = createInboxOrganizeController({
    ipcMain: ipc,
    promptFile: path.join(dir, 'inbox-organize-prompt.txt'),
    getStore: () => store,
    keys: createKeyStore({ file: keyFile }),
    llmFetch: () => fetchImpl,
    usage: createLlmUsageStore({ file: path.join(dir, 'llm-usage.jsonl') })
  });
  ctrl.register();
  return { dir, ipc, calls };
}

test('主进程在 llmReady:false 且 Key 存在时，仍对不确定项走大模型', async (t) => {
  const dedup = makeEnv({ key: 'sk-saved', fetchBody: '1 是' });
  t.after(() => fs.rmSync(dedup.dir, { recursive: true, force: true }));
  const r = await dedup.ipc.invoke('inbox:findDuplicates', { rid: 1, ids: ['a', 'b'], llmReady: false });
  assert.equal(r.ok, true);
  assert.equal(r.needsLlm, false);
  assert.equal(r.llmSkipped, false);
  assert.ok(dedup.calls.length >= 1);
  assert.ok((r.groups || []).some((g) => g.source === 'llm' || g.items?.length >= 2));

  const tags = makeEnv({ key: 'sk-saved', fetchBody: '1 工作' });
  t.after(() => fs.rmSync(tags.dir, { recursive: true, force: true }));
  const tr = await tags.ipc.invoke('inbox:suggestTags', { rid: 2, ids: ['u'], llmReady: false });
  assert.equal(tr.ok, true);
  assert.equal(tr.needsLlm, false);
  assert.equal(tr.llmSkipped, false);
  assert.ok(tags.calls.length >= 1);
});

test('主进程在 Key 不存在时，传入 llmReady 与否都视为未配置', async (t) => {
  const dedup = makeEnv({ key: null, fetchBody: '1 是' });
  t.after(() => fs.rmSync(dedup.dir, { recursive: true, force: true }));
  const r = await dedup.ipc.invoke('inbox:findDuplicates', { rid: 3, ids: ['a', 'b'], llmReady: false });
  assert.equal(r.ok, true);
  assert.equal(r.needsLlm, true);
  assert.equal(r.llmSkipped, true);
  assert.equal(dedup.calls.length, 0);

  const r2 = await dedup.ipc.invoke('inbox:findDuplicates', { rid: 4, ids: ['a', 'b'], llmReady: true });
  assert.equal(r2.needsLlm, true);
  assert.equal(r2.llmSkipped, true);
  assert.equal(dedup.calls.length, 0);

  const tags = makeEnv({ key: null, fetchBody: '1 工作' });
  t.after(() => fs.rmSync(tags.dir, { recursive: true, force: true }));
  const tr = await tags.ipc.invoke('inbox:suggestTags', { rid: 5, ids: ['u'], llmReady: true });
  assert.equal(tr.ok, true);
  assert.equal(tr.needsLlm, true);
  assert.equal(tr.llmSkipped, true);
  assert.equal(tags.calls.length, 0);
});
