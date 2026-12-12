'use strict';
// 0.1.112：正文删图/贴图后 assets、thumb.jpg、rich 跟正文实际引用的图片一致；老脏数据读列表时自愈。
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { createInboxStore } = require('../electron/inbox-store');

const pasteToken = 'draft-d3816012-e43c-4dcc-af00-1e8e79c1f200';
const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLttAAAAABJRU5ErkJggg==';

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'lanli-asset-cleanup-'));
  t.after(() => fs.rmSync(root, { force: true, recursive: true }));
  let n = 0;
  const thumbs = [];
  // 假缩略图：内容就是源图文件名，方便断言「按哪张图生成」。
  const makeThumb = (src, dest) => { thumbs.push(path.basename(src)); fs.writeFileSync(dest, 'thumb-of:' + path.basename(src)); };
  const open = () => createInboxStore({ root, documentFormat: true, makeThumb, validPastedRaster: (_b, w, h) => w === 1 && h === 1, rand: () => String(++n).padStart(4, '0') });
  return { root, open, store: open(), thumbs };
}

const images = (doc) => doc.content.filter((node) => node.type === 'image');
const withoutImages = (doc, keep) => ({ ...doc, content: doc.content.filter((node) => node.type !== 'image' || keep(node)) });
const readMeta = (dir) => JSON.parse(fs.readFileSync(path.join(dir, 'meta.json'), 'utf8'));
const row = (store, id) => store.list().find((m) => m.id === id);

function twoImages(store) {
  return store.addText({
    html: '<p>正文开头</p><img src="a"><p>中间</p><img src="b"><p>结尾</p>',
    images: [{ src: 'a', ext: 'png', buffer: Buffer.from('A') }, { src: 'b', ext: 'jpg', buffer: Buffer.from('B') }]
  });
}

test('删掉全部图片保存：assets 为空、无 thumb 且 thumb.jpg 删除、rich=false、旧图片文件删除', (t) => {
  const { root, store, open } = fixture(t);
  const m = store.addText({ html: '<p>只有一张图</p><img src="a"><p>后文</p>', images: [{ src: 'a', ext: 'png', buffer: Buffer.from('A') }] });
  const dir = path.join(root, m.id);
  assert.equal(readMeta(dir).thumb, 'thumb.jpg');
  assert(fs.existsSync(path.join(dir, 'thumb.jpg')));
  const before = store.get(m.id);
  assert.equal(images(before.document).length, 1);
  assert(store.saveDocument(m.id, { revision: before.revision, document: withoutImages(before.document, () => false) }).changed);
  const meta = readMeta(dir);
  assert.deepEqual(meta.assets, []);
  assert.equal(meta.thumb, undefined);
  assert.equal(meta.rich, false);
  assert.equal(meta.preview, '只有一张图 后文');
  assert.equal(meta.rest, '后文');
  assert(!fs.existsSync(path.join(dir, 'thumb.jpg')));
  assert(!fs.existsSync(path.join(dir, 'assets/img-1.png')));
  const listed = row(open(), m.id);
  assert.deepEqual(listed.assets, []);
  assert.equal(listed.thumb, undefined);
  assert.equal(listed.rich, false);
  assert.match(listed.body, /只有一张图/);
  const reopened = open().get(m.id);
  assert.equal(images(reopened.document).length, 0);
  assert.doesNotMatch(reopened.html, /<img/);
});

test('两张图删掉首图：assets 只剩第二张，thumb.jpg 按第二张重新生成，首图文件删除', (t) => {
  const { root, store, thumbs } = fixture(t);
  const m = twoImages(store);
  const dir = path.join(root, m.id);
  assert.deepEqual(readMeta(dir).assets, ['assets/img-1.png', 'assets/img-2.jpg']);
  assert.equal(fs.readFileSync(path.join(dir, 'thumb.jpg'), 'utf8'), 'thumb-of:img-1.png');
  const before = store.get(m.id);
  const doc = withoutImages(before.document, (node) => node.attrs.src !== 'assets/img-1.png');
  assert(store.saveDocument(m.id, { revision: before.revision, document: doc }).changed);
  const meta = readMeta(dir);
  assert.deepEqual(meta.assets, ['assets/img-2.jpg']);
  assert.equal(meta.thumb, 'thumb.jpg');
  assert.equal(meta.rich, true);
  assert.equal(fs.readFileSync(path.join(dir, 'thumb.jpg'), 'utf8'), 'thumb-of:img-2.jpg');
  assert.equal(thumbs.at(-1), 'img-2.jpg');
  assert(!fs.existsSync(path.join(dir, 'assets/img-1.png')));
  assert.equal(fs.readFileSync(path.join(dir, 'assets/img-2.jpg'), 'utf8'), 'B');
  assert.deepEqual(row(store, m.id).assets, ['assets/img-2.jpg']);
});

test('删掉第二张图：首图不变不重做缩略图，只删第二张文件', (t) => {
  const { root, store, thumbs } = fixture(t);
  const m = twoImages(store);
  const dir = path.join(root, m.id);
  const made = thumbs.length;
  const before = store.get(m.id);
  const doc = withoutImages(before.document, (node) => node.attrs.src !== 'assets/img-2.jpg');
  store.saveDocument(m.id, { revision: before.revision, document: doc });
  assert.deepEqual(readMeta(dir).assets, ['assets/img-1.png']);
  assert.equal(thumbs.length, made);
  assert.equal(fs.readFileSync(path.join(dir, 'thumb.jpg'), 'utf8'), 'thumb-of:img-1.png');
  assert(!fs.existsSync(path.join(dir, 'assets/img-2.jpg')));
});

test('纯文字条目贴入 1 张图保存：assets 含该图、rich=true、生成 thumb.jpg', (t) => {
  const { root, store, open } = fixture(t);
  const m = store.addText({ html: '<p>纯文字一段</p>', images: [] });
  const dir = path.join(root, m.id);
  assert.equal(readMeta(dir).thumb, undefined);
  const before = store.get(m.id);
  const document = structuredClone(before.document);
  document.content.push({ type: 'image', attrs: { src: pasteToken, attachmentId: pasteToken, alt: '剪贴板图片' } });
  assert(store.saveDocument(m.id, { revision: before.revision, document, newAttachments: { [pasteToken]: 'data:image/png;base64,' + png } }).changed);
  const meta = readMeta(dir);
  assert.deepEqual(meta.assets, ['assets/img-1.png']);
  assert.equal(meta.rich, true);
  assert.equal(meta.thumb, 'thumb.jpg');
  assert.equal(fs.readFileSync(path.join(dir, 'thumb.jpg'), 'utf8'), 'thumb-of:img-1.png');
  const listed = row(open(), m.id);
  assert.equal(listed.rich, true);
  assert.equal(listed.thumb, 'thumb.jpg');
  assert.equal(listed.assets.length, 1);
});

test('贴了图又在同一次保存里没用上：新图片不留孤儿文件', (t) => {
  const { root, store } = fixture(t);
  const m = store.addText({ html: '<p>原文</p><img src="a">', images: [{ src: 'a', ext: 'png', buffer: Buffer.from('A') }] });
  const dir = path.join(root, m.id);
  const before = store.get(m.id);
  const document = withoutImages(before.document, () => false);
  store.saveDocument(m.id, { revision: before.revision, document, newAttachments: {} });
  assert.deepEqual(fs.existsSync(path.join(dir, 'assets')) ? fs.readdirSync(path.join(dir, 'assets')) : [], []);
});

test('磁盘上已有的脏数据（正文没图但 meta 仍挂 assets/thumb/rich）：读列表即自愈并写回，不用重新保存', (t) => {
  const { root, store, open } = fixture(t);
  const m = store.addText({ html: '<p>老条目</p><img src="a"><p>后文</p>', images: [{ src: 'a', ext: 'png', buffer: Buffer.from('A') }] });
  const dir = path.join(root, m.id);
  // 模拟 0.1.111 的行为：documentEdit 里图片已删，但 assets / thumb / rich 没更新
  const before = store.get(m.id);
  const meta = readMeta(dir);
  meta.documentEdit = withoutImages(before.document, () => false);
  fs.writeFileSync(path.join(dir, 'meta.json'), JSON.stringify(meta, null, 2));
  assert.equal(meta.thumb, 'thumb.jpg');
  // 旧版本的 index.json（schema 1）还缓存着脏数据
  fs.writeFileSync(path.join(root, 'index.json'), JSON.stringify({ schema: 1, entries: [{ ...meta, documentEdit: undefined }] }));
  const listed = row(open(), m.id);
  assert.deepEqual(listed.assets, []);
  assert.equal(listed.thumb, undefined);
  assert.equal(listed.rich, false);
  const healed = readMeta(dir);
  assert.deepEqual(healed.assets, []);
  assert.equal(healed.thumb, undefined);
  assert.equal(healed.rich, false);
  assert.deepEqual(healed.documentEdit, meta.documentEdit);
  assert(!fs.existsSync(path.join(dir, 'thumb.jpg')));
  assert(!fs.existsSync(path.join(dir, 'assets/img-1.png')));
  // 打开条目也一致
  const got = open().get(m.id);
  assert.equal(got.meta.thumb, undefined);
  assert.equal(images(got.document).length, 0);
  // 再读一次不再改写
  const mtime = fs.statSync(path.join(dir, 'meta.json')).mtimeMs;
  open().list();
  assert.equal(fs.statSync(path.join(dir, 'meta.json')).mtimeMs, mtime);
});

test('脏数据：两张图删了首图，自愈后 assets 只剩第二张、缩略图按第二张重做', (t) => {
  const { root, store, open } = fixture(t);
  const m = twoImages(store);
  const dir = path.join(root, m.id);
  const before = store.get(m.id);
  const meta = readMeta(dir);
  meta.documentEdit = withoutImages(before.document, (node) => node.attrs.src !== 'assets/img-1.png');
  fs.writeFileSync(path.join(dir, 'meta.json'), JSON.stringify(meta, null, 2));
  fs.rmSync(path.join(root, 'index.json'), { force: true });
  const listed = row(open(), m.id);
  assert.deepEqual(listed.assets, ['assets/img-2.jpg']);
  assert.equal(listed.thumb, 'thumb.jpg');
  assert.equal(listed.rich, true);
  assert.equal(fs.readFileSync(path.join(dir, 'thumb.jpg'), 'utf8'), 'thumb-of:img-2.jpg');
  assert(!fs.existsSync(path.join(dir, 'assets/img-1.png')));
});

test('本来就没图的格式化文字：读列表不改 rich、不改写 meta', (t) => {
  const { root, store, open } = fixture(t);
  const m = store.addText({ html: '<p><strong>加粗</strong>文字</p>', images: [] });
  const dir = path.join(root, m.id);
  const raw = fs.readFileSync(path.join(dir, 'meta.json'), 'utf8');
  fs.rmSync(path.join(root, 'index.json'), { force: true });
  const listed = row(open(), m.id);
  assert.equal(listed.rich, JSON.parse(raw).rich);
  assert.equal(fs.readFileSync(path.join(dir, 'meta.json'), 'utf8'), raw);
});
