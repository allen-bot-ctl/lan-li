'use strict';
const test = require('node:test');
const assert = require('node:assert');
const Q = require('../electron/renderer/inbox-query');

const item = (id, tags = []) => ({ id, tags });

test('整理页全选和反选只作用于当前筛选列表', () => {
  const visible = ['a', 'b', 'c'];
  assert.deepStrictEqual(Q.visibleSelectedIds(['a', 'z', 'b'], visible), ['a', 'b']);
  assert.deepStrictEqual(Q.visibleSelectedIds(['z'], visible), []);
  assert.deepStrictEqual(Q.invertVisibleIds(['a'], visible), ['b', 'c']);
  assert.deepStrictEqual(Q.invertVisibleIds(['a', 'b', 'c'], visible), []);
  assert.deepStrictEqual(Q.invertVisibleIds(['z', 'a'], visible), ['b', 'c']);
});

test('批量加标签：已有的跳过，已满 5 个的不加，说明用实际条数', () => {
  const entries = [
    item('keep-room', ['读书']),
    item('already', ['工作', '读书']),
    item('already-case', ['工作']),
    item('full', ['一', '二', '三', '四', '五']),
    item('full-has', ['工作', '二', '三', '四', '五']),
    item('empty', [])
  ];
  const r = Q.classifyBatchAddTag(entries, '  #工作  ');
  assert.strictEqual(r.tag, '工作');
  assert.deepStrictEqual(r.add.map((e) => e.id), ['keep-room', 'empty']);
  assert.deepStrictEqual(r.skippedExisting.map((e) => e.id), ['already', 'already-case', 'full-has']);
  assert.deepStrictEqual(r.skippedFull.map((e) => e.id), ['full']);
  assert.strictEqual(
    Q.formatBatchAddTagMessage(r),
    '已为 2 项添加「工作」，3 项已有该标签，已跳过；1 项已满 5 个标签，未添加'
  );
  assert.strictEqual(
    Q.formatBatchAddTagMessage({ tag: '工作', addedCount: 79, skippedExistingCount: 21, skippedFullCount: 0 }),
    '已为 79 项添加「工作」，21 项已有该标签，已跳过'
  );
  assert.strictEqual(
    Q.formatBatchAddTagMessage({ tag: '工作', addedCount: 0, skippedExistingCount: 3, skippedFullCount: 2 }),
    '3 项已有该标签，已跳过；2 项已满 5 个标签，未添加'
  );
  assert.throws(() => Q.classifyBatchAddTag(entries, '  '), { code: 'tag-empty' });
});
