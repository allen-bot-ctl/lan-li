'use strict';
// 0.1.103 纯图片详情：点行返回详情数据；查看才系统打开；OCR 结果记在这条上。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createInboxStore } = require('../electron/inbox-store');
const { createInboxController } = require('../electron/inbox-main');
const { createInboxOrganizeController } = require('../electron/inbox-organize-main');

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

function tmp(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'lanli-image-detail-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return root;
}

test('图片点开返回详情，不记系统打开；查看才系统打开', (t) => {
  const root = tmp(t);
  const handlers = new Map();
  const controller = createInboxController({
    root,
    E2E: true,
    ipcMain: { handle: (name, fn) => handlers.set(name, fn), on() {} }
  });
  controller.register();
  const img = controller.store.addImage({ buffer: PNG, ext: 'png', name: '剪贴板图片' });
  const region = controller.store.addImage({ buffer: PNG, ext: 'png', name: '框选图片' });
  const text = controller.store.addText({ text: '一段文字' });

  const opened = handlers.get('inbox:open')(null, img.id);
  assert.equal(opened.ok, true);
  assert.equal(opened.imageDetail, true);
  assert.equal(opened.title, '剪贴板图片');
  assert.match(opened.imageSrc, /^data:image\/png;base64,/);
  assert.equal(opened.ocrText, '');
  assert.deepEqual(controller.e2e.openCalls(), []);

  const regionOpened = handlers.get('inbox:open')(null, region.id);
  assert.equal(regionOpened.imageDetail, true);
  assert.equal(regionOpened.title, '框选图片');

  const viewed = handlers.get('inbox:openImageFile')(null, img.id);
  assert.equal(viewed.ok, true);
  assert.deepEqual(controller.e2e.openCalls().map((c) => c.how), ['openPath']);

  const textOpened = handlers.get('inbox:open')(null, text.id);
  assert.equal(typeof textOpened.html, 'string');
  assert.equal(textOpened.imageDetail, undefined);
});

test('OCR 结果写入这条图片，重新打开仍在；文字不能写识别结果', (t) => {
  const root = tmp(t);
  const store = createInboxStore({ root });
  const img = store.addImage({ buffer: PNG, ext: 'png', name: '剪贴板图片' });
  const text = store.addText({ text: '文字' });
  store.saveOcrText(img.id, '识别出来的字');
  const again = createInboxStore({ root });
  assert.equal(again.get(img.id).meta.ocrText, '识别出来的字');
  assert.throws(() => store.saveOcrText(text.id, 'x'), (e) => e.code === 'unsupported');
});

test('OCR：未配置不请求；成功保存并覆盖；失败保留旧结果', async (t) => {
  const root = tmp(t);
  const store = createInboxStore({ root });
  const img = store.addImage({ buffer: PNG, ext: 'png', name: '剪贴板图片' });
  store.saveOcrText(img.id, '旧结果');
  const handlers = new Map();
  let cfg = {};
  let calls = 0;
  const organize = createInboxOrganizeController({
    ipcMain: { handle: (name, fn) => handlers.set(name, fn), on() {} },
    promptFile: path.join(root, 'prompt.txt'),
    getStore: () => store,
    keys: { config: () => cfg },
    llmFetch: () => async () => {
      calls += 1;
      if (calls === 2) throw new Error('network');
      return {
        ok: true,
        headers: { get: () => 'application/json' },
        json: async () => ({ choices: [{ message: { content: '新识别' } }] })
      };
    }
  });
  organize.register();
  const ocr = (id) => handlers.get('inbox:ocrImage')(null, id);

  const noKey = await ocr(img.id);
  assert.equal(noKey.code, 'no-key');
  assert.equal(noKey.ocrText, '旧结果');
  assert.equal(calls, 0);
  assert.equal(store.get(img.id).meta.ocrText, '旧结果');

  cfg = { apiKey: 'k', baseURL: 'https://example.com/v1', model: 'm' };
  const ok = await ocr(img.id);
  assert.equal(ok.ok, true);
  assert.equal(ok.ocrText, '新识别');
  assert.equal(store.get(img.id).meta.ocrText, '新识别');

  const failed = await ocr(img.id);
  assert.equal(failed.ok, false);
  assert.equal(failed.code, 'failed');
  assert.equal(failed.ocrText, '新识别');
  assert.equal(store.get(img.id).meta.ocrText, '新识别');
});

test('图片详情只改标题后，详情标题与列表标题一致', (t) => {
  const root = tmp(t);
  const handlers = new Map();
  const controller = createInboxController({
    root,
    E2E: true,
    ipcMain: { handle: (name, fn) => handlers.set(name, fn), on() {} }
  });
  controller.register();
  const img = controller.store.addImage({ buffer: PNG, ext: 'png', name: '剪贴板图片' });
  const before = handlers.get('inbox:open')(null, img.id);
  const saved = controller.store.saveEdit(img.id, { revision: before.revision, displayTitle: '会议白板' });
  assert.equal(saved.changed, true);
  const after = handlers.get('inbox:open')(null, img.id);
  assert.equal(after.imageDetail, true);
  assert.equal(after.title, '会议白板');
  const listed = controller.store.list().find((m) => m.id === img.id);
  assert.equal(listed.displayTitle || listed.title, '会议白板');
  assert.deepEqual(controller.e2e.openCalls(), []);
});
