'use strict';
// 0.1.98 自动打标签（契约 docs/changes/0.1.98.md C1–C3、C8–C10、C12）。
const { test, expect, _electron: electron } = require('@playwright/test');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SHOTS = path.join(__dirname, 'screenshots');

function writeTags(root, tags) {
  fs.writeFileSync(path.join(root, 'tags.json'), JSON.stringify({
    version: 1,
    tags: tags.map((t, i) => ({
      id: t.id,
      name: t.name,
      createdMs: t.createdMs || i + 1
    }))
  }, null, 2));
}

test('0.1.98 自动打标签：入口、本地预览、空库与未配置', async () => {
  test.setTimeout(180000);
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'lanli-tag-e2e-'));
  const root = path.join(work, 'inbox');
  const user = path.join(work, 'user');
  fs.mkdirSync(root, { recursive: true });
  fs.mkdirSync(user, { recursive: true });
  const now = Date.now();
  const tagIds = {
    work: 't_aaaaaaa1',
    vc: 't_aaaaaaa2',
    important: 't_aaaaaaa3',
    life: 't_aaaaaaa4'
  };
  writeTags(root, [
    { id: tagIds.work, name: '工作' },
    { id: tagIds.vc, name: 'VC' },
    { id: tagIds.important, name: '重要' },
    { id: tagIds.life, name: '生活' }
  ]);

  const seed = (id, data, offset = 0, files = {}) => {
    const dir = path.join(root, id);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'meta.json'), JSON.stringify({
      id, schema: 1, tags: [], createdAt: new Date(now - offset).toISOString(),
      createdMs: now - offset, size: 0, ref: 'copy', ...data
    }));
    if (data.type === 'text') {
      fs.writeFileSync(path.join(dir, 'content.html'), `<p>${data.body || data.preview || data.title}</p>`);
    }
    for (const [name, content] of Object.entries(files)) {
      const target = path.join(dir, name);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      if (Buffer.isBuffer(content) || typeof content === 'string') fs.writeFileSync(target, content);
    }
  };

  const ids = {
    local1: '20260101-000101-text-local1',
    local2: '20260101-000102-text-local2',
    already: '20260101-000103-text-already',
    short: '20260101-000104-text-short',
    uncertain: '20260101-000105-text-uncertain',
    file: '20260101-000106-file-important'
  };

  seed(ids.local1, { type: 'text', title: '今日工作安排', displayTitle: '今日工作安排', preview: '下午开会', body: '下午开会' }, 500000);
  seed(ids.local2, { type: 'text', title: '工作备忘二', displayTitle: '工作备忘二', preview: '提纲', body: '提纲' }, 400000);
  seed(ids.already, { type: 'text', title: '工作已有', displayTitle: '工作已有', preview: '已打过', body: '已打过', tags: [tagIds.work] }, 300000);
  seed(ids.short, { type: 'text', title: '短', displayTitle: '短', preview: '不够', body: '不够' }, 200000);
  seed(ids.uncertain, {
    type: 'text',
    title: '今日随记',
    displayTitle: '今日随记',
    preview: '这是一段超过二十个字符的正文内容啊',
    body: '这是一段超过二十个字符的正文内容啊'
  }, 100000);
  seed(ids.file, {
    type: 'file',
    title: '扫描件',
    sourcePath: '/tmp/重要合同.pdf',
    file: '重要合同.pdf',
    size: 12
  }, 50000, { '重要合同.pdf': 'fake-pdf' });

  let app, page;
  const hook = async (name, arg) => {
    for (let i = 0; ; i += 1) {
      try { return await app.evaluate((_e, a) => globalThis.__lanliTest[a.name](a.arg), { name, arg }); }
      catch (e) {
        if (i >= 2 || !/garbage collected/.test(String(e))) throw e;
        await new Promise((r) => setTimeout(r, 150));
      }
    }
  };
  const shot = async (name) => {
    fs.mkdirSync(SHOTS, { recursive: true });
    for (const scheme of ['dark', 'light']) {
      await page.emulateMedia({ colorScheme: scheme });
      await page.waitForTimeout(120);
      await page.screenshot({ path: path.join(SHOTS, `${name}-${scheme}.png`) });
    }
    await page.emulateMedia({ colorScheme: null });
  };
  const openOrganize = async () => {
    await expect(async () => {
      await hook('openInboxPanel');
      await expect(page.locator('#inbox-view')).toBeVisible({ timeout: 500 });
    }).toPass();
    if ((await page.locator('#inbox-title').textContent()) !== '整理') {
      await page.locator('#inbox-organize-btn').click();
    }
    await expect(page.locator('#inbox-title')).toHaveText('整理');
  };
  const closeToast = async () => {
    if (await page.locator('#toast:not([hidden])').count()) await page.locator('#toast-close').click();
    await expect(page.locator('#toast')).toBeHidden();
  };
  const closeMenu = async () => {
    if (await page.locator('#inbox-ai-menu:not([hidden])').count()) {
      await page.locator('#inbox-ai-menu-close').click();
    }
    await expect(page.locator('#inbox-ai-menu')).toBeHidden();
  };
  const row = (id) => page.locator(`.inbox-row[data-id="${id}"]`);
  const launch = async () => {
    const inst = await electron.launch({
      args: process.platform === 'linux' ? ['--no-sandbox', '.'] : ['.'],
      env: {
        ...process.env,
        LANLI_E2E: '1',
        LANLI_INBOX_DIR: root,
        LANLI_READER_DIR: user,
        ELECTRON_DISABLE_GPU: '1'
      }
    });
    const win = await inst.firstWindow();
    await win.waitForSelector('#grid');
    app = inst;
    page = win;
    await hook('showWindow');
    await openOrganize();
  };

  try {
    await launch();
    const ai = page.getByRole('button', { name: 'AI 整理', exact: true });
    await expect(ai).toBeVisible();

    // C1 未选
    await ai.click();
    await expect(page.locator('#toast-title')).toHaveText('请先选择要整理的条目');
    await expect(page.locator('#inbox-ai-menu')).toBeHidden();
    await closeToast();

    // C2 / C3 未配置也能开菜单；顺序与副文案；自动打标签已启用
    await row(ids.local1).locator('.inbox-row-check').check();
    await ai.click();
    await expect(page.locator('#inbox-ai-menu')).toBeVisible();
    await expect(page.locator('#inbox-ai-nollm')).toBeHidden();
    const options = page.locator('#inbox-ai-menu .inbox-ai-option');
    await expect(options).toHaveCount(3);
    await expect(options.nth(0)).toContainText('自动整理标题');
    await expect(options.nth(1)).toContainText('自动寻找重复收纳');
    await expect(options.nth(2)).toBeEnabled();
    await expect(options.nth(2)).toContainText('自动打标签');
    await expect(options.nth(2)).toContainText('只打已有标签，先本地再交给大模型');
    await expect(options.nth(2)).not.toContainText('即将推出');
    await shot('98-ai-menu');

    // C2：自动整理标题仍先检查配置
    await options.nth(0).click();
    await expect(page.locator('#inbox-ai-nollm')).toBeVisible();
    await expect(page.locator('#inbox-ai-nollm-title')).toHaveText('还没配置大模型');
    await expect(page.locator('#inbox-ai-nollm-desc')).toHaveText('整理标题会用到设置里的大模型，配置好再试。');
    await page.locator('#inbox-ai-nollm-close').click();
    await expect(page.locator('#inbox-ai-nollm')).toBeHidden();

    // C10 预览默认全选；取消不写库
    await ai.click();
    await options.nth(2).click();
    await expect(page.locator('#inbox-ai-tag-preview')).toBeVisible({ timeout: 15000 });
    await expect(page.locator('#inbox-ai-tag-title')).toHaveText('预览标签');
    await expect(page.locator('#inbox-ai-tag-desc')).toHaveText('只使用已有标签。默认全选，去掉不需要的再采纳。');
    const previewRows = page.locator('#inbox-ai-tag-list .inbox-ai-tag-row');
    await expect(previewRows).toHaveCount(1);
    await expect(previewRows.nth(0)).toContainText('今日工作安排');
    await expect(previewRows.nth(0)).toContainText('本地');
    await expect(previewRows.nth(0)).toContainText('工作');
    await expect(previewRows.nth(0).locator('.inbox-ai-tag-item-check')).toBeChecked();
    await expect(previewRows.nth(0).locator('.inbox-ai-tag-chip.is-suggest input')).toBeChecked();
    await expect(page.locator('#inbox-ai-tag-summary')).toHaveText('已选 1 / 1 项，将添加 1 个标签');
    await expect(page.locator('#inbox-ai-tag-accept')).toBeEnabled();
    await shot('98-preview');
    await page.locator('#inbox-ai-tag-close').click();
    await expect(page.locator('#inbox-ai-tag-preview')).toBeHidden();
    await expect(row(ids.local1)).not.toContainText('#工作');

    // 将添加 0 个标签时不写库
    await ai.click();
    await page.locator('#inbox-ai-tags').click();
    await expect(page.locator('#inbox-ai-tag-preview')).toBeVisible({ timeout: 15000 });
    await page.locator('#inbox-ai-tag-list .inbox-ai-tag-chip.is-suggest input').uncheck();
    await expect(page.locator('#inbox-ai-tag-summary')).toHaveText('已选 1 / 1 项，将添加 0 个标签');
    await page.locator('#inbox-ai-tag-accept').click();
    await expect(page.locator('#toast-title')).toHaveText('没有可添加的标签');
    await expect(row(ids.local1)).not.toContainText('#工作');
    await closeToast();

    // 采纳成功
    await ai.click();
    await page.locator('#inbox-ai-tags').click();
    await expect(page.locator('#inbox-ai-tag-preview')).toBeVisible({ timeout: 15000 });
    await page.locator('#inbox-ai-tag-accept').click();
    await expect(page.locator('#toast-title')).toHaveText('已添加 1 个标签');
    await expect(row(ids.local1).locator('.inbox-row-tags')).toContainText('#工作');
    await closeToast();

    // C8 无任何可添加建议（短文本、或已有重复）
    await row(ids.local1).locator('.inbox-row-check').uncheck();
    await row(ids.short).locator('.inbox-row-check').check();
    await row(ids.already).locator('.inbox-row-check').check();
    await ai.click();
    await page.locator('#inbox-ai-tags').click();
    await expect(page.locator('#toast-title')).toHaveText('没有可添加的标签');
    await expect(page.locator('#inbox-ai-tag-preview')).toBeHidden();
    await shot('98-no-suggest');
    await closeToast();

    // C9 未配置但有本地建议 → 预览顶栏「还有 N 项拿不准」
    await row(ids.short).locator('.inbox-row-check').uncheck();
    await row(ids.already).locator('.inbox-row-check').uncheck();
    await row(ids.local2).locator('.inbox-row-check').check();
    await row(ids.uncertain).locator('.inbox-row-check').check();
    await ai.click();
    await page.locator('#inbox-ai-tags').click();
    await expect(page.locator('#inbox-ai-tag-preview')).toBeVisible({ timeout: 15000 });
    await expect(page.locator('#inbox-ai-tag-banner')).toBeVisible();
    await expect(page.locator('#inbox-ai-tag-banner-text')).toHaveText('还有 1 项拿不准');
    await expect(page.locator('#inbox-ai-tag-list .inbox-ai-tag-row')).toHaveCount(1);
    await expect(page.locator('#inbox-ai-tag-list')).toContainText('工作备忘二');
    await shot('98-local-nollm-banner');
    await page.locator('#inbox-ai-tag-close').click();

    // C9 全部都是拿不准、且未配置 → 未配置大模型弹窗（样稿 06）
    await row(ids.local2).locator('.inbox-row-check').uncheck();
    await ai.click();
    await page.locator('#inbox-ai-tags').click();
    await expect(page.locator('#inbox-ai-nollm')).toBeVisible();
    await expect(page.locator('#inbox-ai-nollm-title')).toHaveText('还没配置大模型');
    await expect(page.locator('#inbox-ai-nollm-desc')).toHaveText('有些条目本地拿不准，会用到设置里的大模型，配置好再试。');
    await expect(page.locator('#inbox-ai-tag-preview')).toBeHidden();
    await shot('98-nollm');
    await page.locator('#inbox-ai-nollm-close').click();

    // 文件名命中「重要」
    await row(ids.uncertain).locator('.inbox-row-check').uncheck();
    await row(ids.file).locator('.inbox-row-check').check();
    await ai.click();
    await page.locator('#inbox-ai-tags').click();
    await expect(page.locator('#inbox-ai-tag-preview')).toBeVisible({ timeout: 15000 });
    await expect(page.locator('#inbox-ai-tag-list')).toContainText('重要');
    await page.locator('#inbox-ai-tag-close').click();

    await app.close();
    app = null;

    // C8 空标签库弹窗（样稿 02），去设置 › 打开设置 › 收纳
    writeTags(root, []);
    await launch();
    await page.locator(`.inbox-row[data-id="${ids.local1}"]`).locator('.inbox-row-check').check();
    await page.getByRole('button', { name: 'AI 整理', exact: true }).click();
    await page.locator('#inbox-ai-tags').click();
    await expect(page.locator('#inbox-ai-nollm')).toBeVisible();
    await expect(page.locator('#inbox-ai-nollm-title')).toHaveText('还没有标签');
    await expect(page.locator('#inbox-ai-nollm-desc')).toHaveText('自动打标签只用你已有的标签，不会新建。先在设置 › 收纳里添加，再试。');
    await expect(page.locator('#inbox-ai-tag-preview')).toBeHidden();
    await shot('98-empty-tags');
    await page.locator('#inbox-ai-nollm-go').click();
    await expect(page.locator('#settings-page-tags')).toBeVisible();
  } finally {
    if (app) await app.close();
    fs.rmSync(work, { recursive: true, force: true });
  }
});

test('已保存 Key 时，升级重启后不打开设置也能自动打标签', async () => {
  test.setTimeout(90000);
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'lanli-tag-persist-e2e-'));
  const root = path.join(work, 'inbox');
  const user = path.join(work, 'user');
  fs.mkdirSync(root, { recursive: true });
  fs.mkdirSync(user, { recursive: true });
  fs.writeFileSync(path.join(user, 'reader-api-key'), 'sk-e2e-saved\n');
  writeTags(root, [{ id: 't_aaaaaaa1', name: '工作' }]);
  const now = Date.now();
  const id = '20260101-000105-text-uncertain';
  const dir = path.join(root, id);
  fs.mkdirSync(dir, { recursive: true });
  const body = '这是一段超过二十个字符的正文内容啊';
  fs.writeFileSync(path.join(dir, 'meta.json'), JSON.stringify({
    id, schema: 1, type: 'text', tags: [], title: '今日随记', displayTitle: '今日随记',
    preview: body, body, createdAt: new Date(now).toISOString(), createdMs: now, size: 0, ref: 'copy'
  }));
  fs.writeFileSync(path.join(dir, 'content.html'), `<p>${body}</p>`);

  let app;
  try {
    app = await electron.launch({
      args: process.platform === 'linux' ? ['--no-sandbox', '.'] : ['.'],
      env: { ...process.env, LANLI_E2E: '1', LANLI_INBOX_DIR: root, LANLI_READER_DIR: user, ELECTRON_DISABLE_GPU: '1' }
    });
    const page = await app.firstWindow();
    await page.waitForSelector('#grid');
    const hook = async (name, arg) => {
      for (let i = 0; ; i += 1) {
        try { return await app.evaluate((_e, a) => globalThis.__lanliTest[a.name](a.arg), { name, arg }); }
        catch (e) {
          if (i >= 2 || !/garbage collected/.test(String(e))) throw e;
          await new Promise((r) => setTimeout(r, 150));
        }
      }
    };
    await hook('showWindow');
    await hook('readerSetFakeLlm', { raw: '1 工作' });

    // CI 的 macOS 机器慢：冷启动后收纳列表、整理模式和菜单都可能晚于默认 5 秒出现，统一放宽并先等行渲染出来。
    const SLOW = { timeout: 20000 };
    // 冷启动时渲染层可能还没挂好监听，openInboxPanel 的消息会丢：没打开就重发，直到收纳页出现。
    await expect(async () => {
      if (await page.locator('#inbox-view').isHidden()) await hook('openInboxPanel');
      await expect(page.locator('#inbox-view')).toBeVisible({ timeout: 2000 });
    }).toPass(SLOW);
    const row = page.locator(`.inbox-row[data-id="${id}"]`);
    await expect(row).toBeVisible(SLOW);
    await page.locator('#inbox-organize-btn').click();
    await expect(page.locator('#inbox-title')).toHaveText('整理', SLOW);
    await expect(row.locator('.inbox-row-check')).toBeVisible(SLOW);
    await row.locator('.inbox-row-check').check();
    await page.getByRole('button', { name: 'AI 整理', exact: true }).click();
    await expect(page.locator('#inbox-ai-menu')).toBeVisible(SLOW);
    await page.locator('#inbox-ai-tags').click();
    await expect(page.locator('#inbox-ai-nollm')).toBeHidden();
    await expect(page.locator('#inbox-ai-tag-preview')).toBeVisible(SLOW);
  } finally {
    if (app) await app.close();
    fs.rmSync(work, { recursive: true, force: true });
  }
});
