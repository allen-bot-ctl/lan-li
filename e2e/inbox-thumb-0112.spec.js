'use strict';
// 0.1.112：正文删图后列表缩略图/「含 N 张图」同步消失（含 0.1.111 留下的脏数据自愈）；长副标题不再把 #标签 挤出行。
const { test, expect, _electron: electron } = require('@playwright/test');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createInboxStore } = require('../electron/inbox-store');

const SHOTS = process.env.LANLI_SHOTS_0112 || path.join(__dirname, 'screenshots', '0112');
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLttAAAAABJRU5ErkJggg==', 'base64');

test('删图后缩略图与图片计数消失、老脏数据自愈；长文字截断时 #标签 仍完整可见（深浅色）', async () => {
  test.setTimeout(90000);
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'lanli-0112-e2e-'));
  const root = path.join(work, 'inbox');
  fs.mkdirSync(root, { recursive: true });
  fs.writeFileSync(path.join(root, 'tags.json'), JSON.stringify({ version: 1, tags: [{ id: 't_aaaaaaa1', name: '自动测试', createdMs: 1 }, { id: 't_aaaaaaa2', name: '账户密码', createdMs: 2 }, { id: 't_aaaaaaa3', name: '会议', createdMs: 3 }, { id: 't_aaaaaaa4', name: '重要', createdMs: 4 }] }));
  let n = 0;
  let ms = Date.parse('2026-12-11T10:00:00Z');
  const store = createInboxStore({ root, documentFormat: true, now: () => new Date(ms += 60000), makeThumb: (src, dest) => fs.copyFileSync(src, dest), rand: () => String(++n).padStart(4, '0') });
  const withImg = (html, title) => store.addText({ html: `<p>${title}</p>${html}<p>后文</p>`, images: [{ src: 'a', ext: 'png', buffer: PNG }] });
  const noImages = (doc) => ({ ...doc, content: doc.content.filter((x) => x.type !== 'image') });

  // A：保留图片（对照组）
  const keep = withImg('<img src="a">', '保留图片的图文');
  // B：用 0.1.112 的保存删掉唯一图片
  const saved = withImg('<img src="a">', '保存时删掉了图片');
  const s0 = store.get(saved.id);
  store.saveDocument(saved.id, { revision: s0.revision, document: noImages(s0.document) });
  // C：0.1.111 留下的脏数据——正文工作版已无图，meta 仍挂 assets/thumb/rich
  const dirty = withImg('<img src="a">', '老版本删过图片的图文');
  const d0 = store.get(dirty.id);
  const dirtyMetaFile = path.join(root, dirty.id, 'meta.json');
  const dm = JSON.parse(fs.readFileSync(dirtyMetaFile, 'utf8'));
  dm.documentEdit = noImages(d0.document);
  fs.writeFileSync(dirtyMetaFile, JSON.stringify(dm, null, 2));
  // D–G：长摘要 + 1 标签、长摘要 + 4 标签、短摘要 + 标签、无摘要 + 标签
  const LONG = '【会议】 请基于我已引用的《技术讨论：Flutter转原生重构评估》会议录音和纪要，制作一份面向管理层的技术决策 PPT，并同时整理一份公开调研 Word 文档，内容要完整详细';
  const tagged = (text, tags) => {
    const m = store.addText({ text });
    const f = path.join(root, m.id, 'meta.json');
    fs.writeFileSync(f, JSON.stringify({ ...JSON.parse(fs.readFileSync(f, 'utf8')), tags }, null, 2));
    return m;
  };
  const long1 = tagged('长摘要一个标签\n' + LONG, ['t_aaaaaaa1']);
  const long4 = tagged('长摘要四个标签\n' + LONG, ['t_aaaaaaa1', 't_aaaaaaa2', 't_aaaaaaa3', 't_aaaaaaa4']);
  const short = tagged('短摘要\n明天交', ['t_aaaaaaa3']);
  const empty = tagged('只有标题没有摘要', ['t_aaaaaaa4']);
  // 旧版 index.json（schema 1）里还缓存着脏数据
  fs.writeFileSync(path.join(root, 'index.json'), JSON.stringify({ schema: 1, entries: store.list().map((m) => (m.id === dirty.id ? { ...m, assets: ['assets/img-1.png'], thumb: 'thumb.jpg', rich: true } : m)) }));

  let app;
  try {
    app = await electron.launch({
      args: process.platform === 'linux' ? ['--no-sandbox', '.'] : ['.'],
      env: { ...process.env, LANLI_E2E: '1', LANLI_INBOX_DIR: root, ELECTRON_DISABLE_GPU: '1' }
    });
    const page = await app.firstWindow();
    await page.waitForSelector('#grid');
    const hook = (name, arg) => app.evaluate((_e, a) => globalThis.__lanliTest[a.name](a.arg), { name, arg });
    await hook('showWindow');
    await expect(async () => {
      if (await page.locator('#inbox-view').isHidden()) await hook('openInboxPanel');
      await expect(page.locator('#inbox-view')).toBeVisible({ timeout: 2000 });
    }).toPass({ timeout: 20000 });
    const row = (id) => page.locator(`.inbox-row[data-id="${id}"]`);
    await expect(row(empty.id)).toBeVisible({ timeout: 10000 });

    // 对照：保留图片的那条仍有缩略图和「含 1 张图」
    await expect(row(keep.id).locator('.inbox-row-thumb')).toHaveCount(1);
    await expect(row(keep.id).locator('.inbox-row-sub')).toContainText('含 1 张图');
    // 删了图的两条：没有缩略图、没有「含 N 张图」，副标题回到正文文字
    for (const id of [saved.id, dirty.id]) {
      await expect(row(id).locator('.inbox-row-thumb')).toHaveCount(0);
      await expect(row(id).locator('.inbox-row-icon img')).toHaveCount(0);
      await expect(row(id).locator('.inbox-row-sub')).not.toContainText('张图');
      await expect(row(id).locator('.inbox-row-sub')).toContainText('后文');
    }
    // 脏数据已写回磁盘
    const healed = JSON.parse(fs.readFileSync(dirtyMetaFile, 'utf8'));
    expect(healed.assets).toEqual([]);
    expect(healed.thumb).toBeUndefined();
    expect(fs.existsSync(path.join(root, dirty.id, 'thumb.jpg'))).toBe(false);

    // #标签：长摘要截断文字、标签完整；4 个标签折成前 2 个 + +2；短摘要标签紧跟；无摘要时不渲染摘要段、标签左对齐
    const layout = (id) => page.evaluate((rid) => {
      const r = document.querySelector(`.inbox-row[data-id="${rid}"]`);
      const sub = r.querySelector('.inbox-row-sub').getBoundingClientRect();
      const text = r.querySelector('.inbox-row-sub-text');
      const tags = r.querySelector('.inbox-row-tags');
      const t = tags.getBoundingClientRect();
      return { hasText: !!text, textClipped: !!text && text.scrollWidth > text.clientWidth + 1, tagsWhole: tags.scrollWidth <= tags.clientWidth + 1,
        tagsInside: t.left >= sub.left - 0.5 && t.right <= sub.right + 0.5 && t.width > 20, flushLeft: Math.abs(t.left - sub.left) < 1,
        tagsText: tags.textContent, title: tags.title };
    }, id);
    expect(await layout(long1.id)).toMatchObject({ hasText: true, textClipped: true, tagsWhole: true, tagsInside: true, tagsText: '#自动测试' });
    expect(await layout(long4.id)).toMatchObject({ hasText: true, textClipped: true, tagsWhole: true, tagsInside: true, tagsText: '#自动测试 #账户密码 +2', title: '#自动测试 #账户密码 #会议 #重要' });
    expect(await layout(short.id)).toMatchObject({ hasText: true, textClipped: false, tagsWhole: true, tagsInside: true, tagsText: '#会议' });
    expect(await layout(empty.id)).toMatchObject({ hasText: false, tagsWhole: true, tagsInside: true, flushLeft: true, tagsText: '#重要' });

    fs.mkdirSync(SHOTS, { recursive: true });
    for (const scheme of ['light', 'dark']) {
      await page.emulateMedia({ colorScheme: scheme });
      await page.mouse.move(5, 5);
      await page.waitForTimeout(1100);
      await page.screenshot({ path: path.join(SHOTS, `0112-inbox-list-${scheme}.png`) });
      // 悬停出现操作按钮：摘要继续让位，标签仍完整
      await row(long4.id).hover();
      await expect(row(long4.id).locator('.inbox-row-actions')).toBeVisible();
      await page.waitForTimeout(300);
      expect(await layout(long4.id)).toMatchObject({ textClipped: true, tagsWhole: true, tagsInside: true, tagsText: '#自动测试 #账户密码 +2' });
      const acts = await row(long4.id).locator('.inbox-row-actions').boundingBox();
      const tagBox = await row(long4.id).locator('.inbox-row-tags').boundingBox();
      expect(tagBox.x + tagBox.width).toBeLessThanOrEqual(acts.x + 0.5);
      await page.screenshot({ path: path.join(SHOTS, `0112-inbox-hover-${scheme}.png`) });
    }
    await page.emulateMedia({ colorScheme: null });
  } finally {
    if (app) await app.close();
    fs.rmSync(work, { recursive: true, force: true });
  }
});
