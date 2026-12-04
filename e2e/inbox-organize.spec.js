'use strict';
const { test, expect, _electron: electron } = require('@playwright/test');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SHOTS = path.join(__dirname, 'screenshots');

test('收纳整理页：多选批量归档、加标签和可撤销删除', async () => {
  test.setTimeout(90000);
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'lanli-organize-e2e-'));
  const root = path.join(work, 'inbox');
  const now = Date.now();
  const seed = (id, data, offset = 0) => {
    fs.mkdirSync(path.join(root, id), { recursive: true });
    fs.writeFileSync(path.join(root, id, 'meta.json'), JSON.stringify({
      id, schema: 1, tags: [], createdAt: new Date(now - offset).toISOString(),
      createdMs: now - offset, size: 0, ref: 'copy', ...data
    }));
  };
  const ids = {
    textA: '20260101-000001-text-a',
    textB: '20260101-000002-text-b',
    textC: '20260101-000003-text-c',
    already: '20260101-000004-already',
    full: '20260101-000005-full',
    fileA: '20260101-000006-file-a',
    fileB: '20260101-000007-file-b'
  };
  seed(ids.textA, { type: 'text', title: '整理甲', preview: '甲独特搜索词' }, 7000);
  seed(ids.textB, { type: 'text', title: '整理乙', preview: '乙' }, 6000);
  seed(ids.textC, { type: 'text', title: '整理丙', preview: '丙' }, 5000);
  seed(ids.already, { type: 'text', title: '已有工作', preview: '已有' }, 4000);
  seed(ids.full, { type: 'text', title: '满标签', preview: '满' }, 3000);
  seed(ids.fileA, { type: 'file', title: '附件甲.txt', sourcePath: path.join(work, '附件甲.txt'), file: '附件甲.txt' }, 2000);
  seed(ids.fileB, { type: 'file', title: '附件乙.txt', sourcePath: path.join(work, '附件乙.txt'), file: '附件乙.txt' }, 1000);
  fs.writeFileSync(path.join(work, '附件甲.txt'), 'file-a');
  fs.writeFileSync(path.join(work, '附件乙.txt'), 'file-b');
  let app, page, hook;
  try {
    app = await electron.launch({
      args: process.platform === 'linux' ? ['--no-sandbox', '.'] : ['.'],
      env: { ...process.env, LANLI_E2E: '1', LANLI_INBOX_DIR: root }
    });
    hook = (name, arg) => app.evaluate((_e, a) => globalThis.__lanliTest[a.name](a.arg), { name, arg });
    page = await app.firstWindow();
    await page.waitForSelector('#grid');
    await expect(async () => {
      await hook('openInboxPanel');
      await expect(page.locator('#inbox-view')).toBeVisible({ timeout: 500 });
    }).toPass();

    const organizeBtn = page.locator('#inbox-organize-btn');
    const composeBtn = page.locator('#inbox-compose-btn');
    const pasteBtn = page.locator('#inbox-paste');
    await expect(organizeBtn).toBeVisible();
    await expect(organizeBtn).toHaveText('整理');
    await expect(organizeBtn).toHaveClass(/inbox-paste/);
    expect(await organizeBtn.evaluate((el) => el.nextElementSibling?.id)).toBe('inbox-compose-btn');
    await expect(page.locator('#inbox-title')).toHaveText('收纳');
    await expect(page.locator('.inbox-row-check')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'AI 整理', exact: true })).toHaveCount(0);

    const shot = async (name) => {
      fs.mkdirSync(SHOTS, { recursive: true });
      for (const scheme of ['dark', 'light']) {
        await page.emulateMedia({ colorScheme: scheme });
        await page.waitForTimeout(120);
        await page.screenshot({ path: path.join(SHOTS, `${name}-${scheme}.png`) });
      }
      await page.emulateMedia({ colorScheme: null });
    };
    await shot('95-organize-entry');

    await organizeBtn.click();
    await expect(page.locator('#inbox-title')).toHaveText('整理');
    await expect(page.locator('#inbox-back')).toHaveAttribute('aria-label', '返回收纳');
    await expect(organizeBtn).toBeHidden();
    await expect(composeBtn).toBeHidden();
    await expect(pasteBtn).toBeHidden();
    await expect(page.locator('#inbox-search')).toBeVisible();
    await expect(page.locator('#inbox-types [data-type="all"]')).toBeVisible();
    await expect(page.locator('#inbox-organize-bar')).toBeHidden();
    await expect(page.getByRole('button', { name: 'AI 整理', exact: true })).toHaveCount(0);
    await shot('95-organize-idle');

    const row = (id) => page.locator(`.inbox-row[data-id="${id}"]`);
    await expect(row(ids.textA).locator('.inbox-row-time')).toBeVisible();
    await row(ids.textA).locator('.inbox-row-check').check();
    await expect(page.locator('#inbox-organize-bar')).toBeVisible();
    await expect(page.locator('#inbox-organize-picked')).toHaveText('已选 1 项');
    await expect(page.locator('#inbox-organize-archive')).toHaveText('归档');
    const listBox = await page.locator('#inbox-list').boundingBox();
    const barBox = await page.locator('#inbox-organize-bar').boundingBox();
    expect(listBox.y + listBox.height).toBeGreaterThan(barBox.y);
    await expect(page.locator('#inbox-list')).toHaveClass(/has-organize-bar/);

    // C3：当前筛选 3 项时全选为已选 3 项；改搜索使 1 项离开后勾选清空。
    await page.locator('#inbox-search').fill('整理');
    await expect(page.locator('#inbox-organize-bar')).toBeHidden();
    await expect(row(ids.textA)).toHaveCount(1);
    await expect(row(ids.textB)).toHaveCount(1);
    await expect(row(ids.textC)).toHaveCount(1);
    await row(ids.textA).locator('.inbox-row-check').check();
    await page.locator('#inbox-organize-all').click();
    await expect(page.locator('#inbox-organize-picked')).toHaveText('已选 3 项');
    await shot('95-organize-bar');
    await page.locator('#inbox-search').fill('整理甲独特搜索词');
    await expect(row(ids.textB)).toHaveCount(0);
    await expect(page.locator('#inbox-organize-bar')).toBeHidden();
    await page.locator('#inbox-search').fill('');
    await expect(page.locator('#inbox-organize-bar')).toBeHidden();

    // C4：全部筛选下归档 2 项。
    await page.locator('#inbox-types [data-type="file"]').click();
    await row(ids.fileA).locator('.inbox-row-check').check();
    await row(ids.fileB).locator('.inbox-row-check').check();
    await expect(page.locator('#inbox-organize-picked')).toHaveText('已选 2 项');
    await page.locator('#inbox-organize-archive').click();
    await expect(row(ids.fileA)).toHaveCount(0);
    await expect(row(ids.fileB)).toHaveCount(0);
    await expect(page.locator('#toast-title')).toHaveText('已归档 2 项');
    await page.locator('#inbox-types [data-type="archived"]').click();
    await expect(page.locator('#inbox-organize-bar')).toBeHidden();
    await expect(row(ids.fileA)).toHaveCount(1);
    await expect(row(ids.fileB)).toHaveCount(1);
    await row(ids.fileA).locator('.inbox-row-check').check();
    await row(ids.fileB).locator('.inbox-row-check').check();
    await expect(page.locator('#inbox-organize-archive')).toHaveText('恢复');
    if (await page.locator('#toast:not([hidden])').count()) await page.locator('#toast-close').click();
    await expect(page.locator('#toast')).toBeHidden();
    await shot('95-organize-restore');
    await page.locator('#inbox-organize-archive').click();
    await expect(row(ids.fileA)).toHaveCount(0);
    await expect(page.locator('#toast-title')).toHaveText('已恢复 2 项');
    await page.locator('#inbox-types [data-type="all"]').click();
    await expect(row(ids.fileA)).toHaveCount(1);
    await expect(row(ids.fileB)).toHaveCount(1);

    await page.evaluate(async ([already, full]) => {
      await window.lanli.addInboxTag(already, '工作');
      for (const name of ['一', '二', '三', '四', '五']) await window.lanli.addInboxTag(full, name);
    }, [ids.already, ids.full]);
    await row(ids.textA).locator('.inbox-row-check').check();
    await row(ids.already).locator('.inbox-row-check').check();
    await row(ids.full).locator('.inbox-row-check').check();
    await expect(page.locator('#inbox-organize-picked')).toHaveText('已选 3 项');
    await page.locator('#inbox-organize-tag').click();
    await expect(page.locator('#inbox-tagpop')).toBeVisible();
    await page.locator('#inbox-tag-input').fill('工作');
    await page.locator('#inbox-tag-input').press('Enter');
    const tagToast = '已为 1 项添加「工作」，1 项已有该标签，已跳过；1 项已满 5 个标签，未添加';
    await expect(page.locator('#toast-title')).toHaveText(tagToast);
    await expect(page.locator('#inbox-tagpop')).toBeVisible();
    await expect(row(ids.textA).locator('.inbox-row-tags')).toContainText('#工作');
    await expect(row(ids.full).locator('.inbox-row-tags')).not.toContainText('#工作');
    await page.keyboard.press('Escape');
    await expect(page.locator('#inbox-tagpop')).toBeHidden();
    await expect(page.locator('#toast-title')).toBeVisible();
    const toastFit = await page.evaluate((expected) => {
      const title = document.getElementById('toast-title');
      const box = document.getElementById('toast');
      const r = box.getBoundingClientRect();
      const probe = title.cloneNode(true);
      probe.style.cssText = 'position:absolute;left:-9999px;top:0;display:block;width:' + title.clientWidth + 'px;height:auto;max-height:none;overflow:visible;-webkit-line-clamp:unset;line-clamp:unset;white-space:normal';
      title.parentNode.appendChild(probe);
      const needed = probe.scrollHeight;
      probe.remove();
      return {
        text: title.textContent,
        fits: needed <= title.clientHeight + 1,
        lines: Math.round(title.getBoundingClientRect().height / 18),
        left: r.left,
        right: window.innerWidth - r.right
      };
    }, tagToast);
    expect(toastFit.text).toBe(tagToast);
    expect(toastFit.fits).toBe(true);
    expect(toastFit.lines).toBeLessThanOrEqual(2);
    expect(toastFit.left).toBeGreaterThanOrEqual(24);
    expect(toastFit.right).toBeGreaterThanOrEqual(24);
    await shot('95-organize-tag-toast');

    await row(ids.textB).locator('.inbox-row-check').check();
    await row(ids.textC).locator('.inbox-row-check').check();
    await page.locator('#inbox-organize-delete').click();
    await expect(page.locator('#inbox-undo')).toBeVisible();
    expect((await page.locator('#inbox-undo').textContent()).replace(/\u00a0/g, ' ')).toBe('已删除 · 撤销');
    await expect(row(ids.textB)).toHaveCount(0);
    await expect(row(ids.textC)).toHaveCount(0);
    await expect(page.locator('#inbox-organize-bar')).toBeHidden();
    await page.locator('#inbox-undo-btn').click();
    await expect(row(ids.textB)).toHaveCount(1);
    await expect(row(ids.textC)).toHaveCount(1);

    await page.locator('#inbox-types [data-type="text"]').click();
    await expect(page.locator('#inbox-search')).toHaveValue('');
    await page.locator('#inbox-back').click();
    await expect(page.locator('#inbox-title')).toHaveText('收纳');
    await expect(organizeBtn).toBeVisible();
    await expect(composeBtn).toBeVisible();
    await expect(pasteBtn).toBeVisible();
    await expect(page.locator('#inbox-organize-bar')).toBeHidden();
    await expect(page.locator('#inbox-types [data-type="text"]')).toHaveClass(/is-active/);
    await expect(page.locator('.inbox-row-check')).toHaveCount(0);
  } finally {
    if (app) await app.close();
    fs.rmSync(work, { recursive: true, force: true });
  }
});
