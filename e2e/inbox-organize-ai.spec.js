'use strict';
// 0.1.96 AI 整理标题（契约 docs/changes/0.1.96.md C1–C8）。大模型用假接口。
const { test, expect, _electron: electron } = require('@playwright/test');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SHOTS = path.join(__dirname, 'screenshots');
const DEFAULT_PROMPT = [
  '你是收纳助手。请用简体中文给这条内容起一个更清楚的标题，',
  '原文是外语也用中文。',
  '',
  '要求：',
  '· 只输出一行标题，不要引号，不要解释，不要编号。',
  '· 不超过 30 个字。',
  '· 保留关键专有名词、路径、数字；去掉时间戳、无意义前缀和重复信息。',
  '· 不要编造原内容里没有的信息。'
].join('\n');

test('0.1.96 AI 整理标题：入口、未选、未配置、预览采纳、提示词和截图', async () => {
  test.setTimeout(120000);
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'lanli-org-ai-e2e-'));
  const root = path.join(work, 'inbox');
  const user = path.join(work, 'user');
  fs.mkdirSync(user, { recursive: true });
  const now = Date.now();
  const seed = (id, data, offset = 0) => {
    const dir = path.join(root, id);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'meta.json'), JSON.stringify({
      id, schema: 1, tags: [], createdAt: new Date(now - offset).toISOString(),
      createdMs: now - offset, size: 0, ref: 'copy', ...data
    }));
    if (data.type === 'text') {
      fs.writeFileSync(path.join(dir, 'content.html'), `<p>${data.body || data.preview || data.title}</p>`);
    }
  };
  const ids = {
    a: '20260101-000101-text-a',
    b: '20260101-000102-text-b',
    c: '20260101-000103-text-c',
    fail: '20260101-000104-text-fail'
  };
  seed(ids.a, { type: 'text', title: '构建失败没有弹窗', preview: '日志路径示例', body: '日志路径示例' }, 4000);
  seed(ids.b, { type: 'text', title: '剪贴板图片', preview: '图片说明', body: '图片说明' }, 3000);
  seed(ids.c, { type: 'text', title: '作业原文较长', preview: '作业内容', body: '作业内容' }, 2000);
  seed(ids.fail, { type: 'text', title: '这条会生成失败', preview: '失败正文', body: '失败正文' }, 1000);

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
  const shot = async (name, locator) => {
    fs.mkdirSync(SHOTS, { recursive: true });
    for (const scheme of ['dark', 'light']) {
      await page.emulateMedia({ colorScheme: scheme });
      await page.waitForTimeout(120);
      await (locator || page).screenshot({ path: path.join(SHOTS, `${name}-${scheme}.png`) });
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
  const row = (id) => page.locator(`.inbox-row[data-id="${id}"]`);

  try {
    app = await electron.launch({
      args: process.platform === 'linux' ? ['--no-sandbox', '.'] : ['.'],
      env: {
        ...process.env,
        LANLI_E2E: '1',
        LANLI_INBOX_DIR: root,
        LANLI_READER_DIR: user
      }
    });
    page = await app.firstWindow();
    await page.waitForSelector('#grid');
    await hook('showWindow');

    await expect(async () => {
      await hook('openInboxPanel');
      await expect(page.locator('#inbox-view')).toBeVisible({ timeout: 500 });
    }).toPass();

    const ai = page.getByRole('button', { name: 'AI 整理', exact: true });
    await expect(page.locator('#inbox-title')).toHaveText('收纳');
    await expect(ai).toBeHidden();
    await expect(page.locator('#inbox-organize-btn')).toBeVisible();

    await page.locator('#inbox-organize-btn').click();
    await expect(page.locator('#inbox-title')).toHaveText('整理');
    await expect(ai).toBeVisible();
    await expect(ai).toHaveClass(/inbox-paste/);
    await expect(page.locator('#inbox-count')).toBeVisible();

    const barFit = await page.evaluate(() => {
      const head = document.querySelector('.inbox-head');
      const btn = document.getElementById('inbox-ai-btn');
      const count = document.getElementById('inbox-count');
      const hr = head.getBoundingClientRect();
      const br = btn.getBoundingClientRect();
      const cr = count.getBoundingClientRect();
      const mid = (r) => (r.top + r.bottom) / 2;
      return {
        width: Math.round(window.innerWidth),
        headHeight: hr.height,
        btn: { top: br.top, bottom: br.bottom, left: br.left, right: br.right },
        count: { top: cr.top, bottom: cr.bottom, left: cr.left, right: cr.right },
        sameRow: mid(br) > hr.top && mid(br) < hr.bottom && mid(cr) > hr.top && mid(cr) < hr.bottom && Math.abs(mid(br) - mid(cr)) < 6,
        countLeftOfBtn: cr.right <= br.left + 1,
        inside: br.right <= hr.right + 1 && br.left >= hr.left - 1 && cr.top >= hr.top - 1 && br.bottom <= hr.bottom + 1,
        clipped: btn.scrollWidth > btn.clientWidth + 1 || count.scrollWidth > count.clientWidth + 1,
        complete: btn.textContent.trim() === 'AI 整理' && getComputedStyle(btn).display !== 'none'
      };
    });
    expect(barFit, JSON.stringify(barFit)).toMatchObject({
      width: 580,
      sameRow: true,
      countLeftOfBtn: true,
      inside: true,
      clipped: false,
      complete: true
    });
    await shot('96-organize-entry');

    // C2：未选只 toast，不弹窗
    await ai.click();
    await expect(page.locator('#toast-title')).toHaveText('请先选择要整理的条目');
    await expect(page.locator('#inbox-ai-menu')).toBeHidden();
    await expect(page.locator('#inbox-ai-nollm')).toBeHidden();
    await expect(page.locator('#inbox-ai-preview')).toBeHidden();
    await shot('96-no-selection');
    await closeToast();

    // 0.1.97 C2：未配置时已选后仍打开菜单；自动整理标题才检查配置
    await row(ids.a).locator('.inbox-row-check').check();
    await ai.click();
    await expect(page.locator('#inbox-ai-menu')).toBeVisible();
    await expect(page.locator('#inbox-ai-nollm')).toBeHidden();
    await expect(page.locator('#inbox-ai-dedup')).toContainText('自动寻找重复收纳');
    await expect(page.locator('#inbox-ai-dedup')).toContainText('先本地比对，拿不准的再交给大模型');
    await page.locator('#inbox-ai-titles').click();
    await expect(page.locator('#inbox-ai-nollm')).toBeVisible();
    await expect(page.locator('#inbox-ai-menu')).toBeHidden();
    await expect(page.locator('#inbox-ai-nollm-title')).toHaveText('还没配置大模型');
    await expect(page.locator('#inbox-ai-nollm-desc')).toHaveText('整理标题会用到设置里的大模型，配置好再试。');
    await expect(page.locator('#inbox-ai-nollm-go')).toHaveText('去设置 ›');
    await shot('96-no-llm');
    await page.locator('#inbox-ai-nollm-go').click();
    await expect(page.locator('#settings-page-llm')).toBeVisible();
    await expect(page.locator('#settings-view')).toBeVisible();

    // C6 / C7：设置 › 收纳 保留日历联动和标签，其下有整理标题
    await page.locator('.settings-tab[data-tab="tags"]').click();
    await expect(page.locator('#settings-page-tags')).toBeVisible();
    await expect(page.locator('#settings-inbox-calendar-title')).toHaveText('日历联动');
    await expect(page.locator('#settings-tags-title')).toHaveText('标签');
    await expect(page.locator('#settings-organize-title')).toHaveText('整理标题');
    const prompt = page.locator('#inbox-organize-prompt');
    await expect(prompt).toHaveValue(DEFAULT_PROMPT);
    await expect(page.locator('#inbox-organize-prompt-ai')).toBeDisabled();
    await expect(page.locator('#inbox-organize-prompt-save')).toBeEnabled();
    await expect(page.locator('#inbox-organize-prompt-reset')).toBeEnabled();
    await prompt.fill('   ');
    await page.locator('#inbox-organize-prompt-save').click();
    await expect(page.locator('#inbox-organize-prompt-err')).toHaveText('提示词不能为空');
    await prompt.fill('自定义整理提示词，保存后应仍在');
    await page.locator('#inbox-organize-prompt-save').click();
    await expect(page.locator('#toast-title')).toHaveText('提示词已保存');
    await closeToast();
    await page.locator('.settings-tab[data-tab="ui"]').click();
    await page.locator('.settings-tab[data-tab="tags"]').click();
    await expect(prompt).toHaveValue('自定义整理提示词，保存后应仍在');
    await page.locator('#inbox-organize-prompt-reset').click();
    await expect(page.locator('#toast-title')).toHaveText('已恢复默认');
    await expect(prompt).toHaveValue(DEFAULT_PROMPT);
    await closeToast();
    await page.locator('.settings-scroll').evaluate((el) => { el.scrollTop = 0; });
    await expect(page.locator('#settings-inbox-calendar-title')).toBeInViewport();
    await expect(page.locator('#settings-tags-title')).toBeInViewport();
    await expect(page.locator('#settings-organize-title')).toBeInViewport();
    await expect(page.locator('#inbox-organize-prompt-save')).toBeInViewport();
    await expect(page.locator('#inbox-organize-prompt-reset')).toBeInViewport();
    await expect(page.locator('#inbox-organize-prompt-ai')).toBeInViewport();
    await expect(page.locator('#inbox-organize-prompt-hint')).toBeInViewport();
    expect(await page.locator('#inbox-organize-prompt').evaluate((el) => el.scrollHeight <= el.clientHeight + 1)).toBe(true);
    const settingsBox = await page.evaluate(() => ({ width: window.innerWidth, height: window.outerHeight || window.innerHeight }));
    expect(settingsBox.width).toBe(580);
    await shot('96-settings-prompt');

    // 配置 Key 后「AI 改提示词」可用，使用新版只写收纳文件
    expect((await hook('readerSaveConfig', {
      baseURL: 'https://api.deepseek.com', model: 'deepseek-chat', apiKey: 'sk-e2e-0196'
    })).ok).toBe(true);
    await hook('readerSetFakeLlm', { raw: '改过的收纳提示词全文' });
    await page.locator('.settings-tab[data-tab="llm"]').click();
    await page.locator('.settings-tab[data-tab="tags"]').click();
    await expect(page.locator('#inbox-organize-prompt-ai')).toBeEnabled();
    const readerBefore = await hook('readerPrompt');
    await page.locator('#inbox-organize-prompt-ai').click();
    await expect(page.locator('#prompt-ai-overlay')).toBeVisible();
    await page.fill('#prompt-ai-input', '再短一些');
    await page.locator('#prompt-ai-go').click();
    await expect(page.locator('#prompt-ai-use')).toBeVisible();
    await page.locator('#prompt-ai-use').click();
    await expect(page.locator('#prompt-ai-overlay')).toBeHidden();
    await expect(page.locator('#toast-title')).toHaveText('提示词已更新');
    expect(await hook('organizePrompt')).toBe('改过的收纳提示词全文');
    expect(await hook('readerPrompt')).toBe(readerBefore);
    expect(fs.existsSync(path.join(user, 'reader-prompt.txt'))).toBe(false);
    expect(fs.readFileSync(path.join(user, 'inbox-organize-prompt.txt'), 'utf8')).toBe('改过的收纳提示词全文');
    await page.locator('#inbox-organize-prompt-reset').click();
    await expect(prompt).toHaveValue(DEFAULT_PROMPT);
    await closeToast();

    // 测试未通过时，已选后仍打开菜单；点整理标题才出未配置弹窗
    await hook('readerSetFakeLlm', { networkError: true });
    await page.locator('.settings-tab[data-tab="llm"]').click();
    await page.locator('#reader-test').click();
    await expect(page.locator('#reader-key-status')).toContainText('测试失败');
    await openOrganize();
    await row(ids.a).locator('.inbox-row-check').check();
    await ai.click();
    await expect(page.locator('#inbox-ai-menu')).toBeVisible();
    await page.locator('#inbox-ai-titles').click();
    await expect(page.locator('#inbox-ai-nollm')).toBeVisible();
    await page.locator('#inbox-ai-nollm-close').click();
    await expect(page.locator('#inbox-ai-nollm')).toBeHidden();

    // 测试通过后进入 AI 弹窗与预览
    await hook('readerSetFakeLlm', {
      map: {
        '构建失败没有弹窗': '构建失败没有弹窗，附带日志路径',
        '剪贴板图片': '剪贴板图片',
        '作业原文较长': '作业：更快构建',
        '这条会生成失败': { status: 500 }
      }
    });
    await page.evaluate(() => window.openSettingsView('llm'));
    await page.locator('#reader-test').click();
    await expect(page.locator('#reader-key-status')).toHaveText('测试通过');

    await openOrganize();
    await row(ids.a).locator('.inbox-row-check').check();
    await row(ids.b).locator('.inbox-row-check').check();
    await row(ids.c).locator('.inbox-row-check').check();
    const callsBeforeMenu = (await hook('readerLlmCalls')).length;
    await ai.click();
    await expect(page.locator('#inbox-ai-menu')).toBeVisible();
    await expect(page.locator('#inbox-ai-titles')).toContainText('自动整理标题');
    await expect(page.locator('#inbox-ai-titles')).toContainText('按设置中的提示词，给已选条目生成新标题');
    await expect(page.locator('#inbox-ai-dedup')).toContainText('自动寻找重复收纳');
    await expect(page.locator('#inbox-ai-dedup')).toContainText('先本地比对，拿不准的再交给大模型');
    await expect(page.locator('#inbox-ai-tags')).toBeEnabled();
    await expect(page.locator('#inbox-ai-tags')).toContainText('自动打标签');
    await expect(page.locator('#inbox-ai-tags')).toContainText('只打已有标签，先本地再交给大模型');
    await expect(page.locator('#inbox-ai-tags')).not.toContainText('即将推出');
    expect((await hook('readerLlmCalls')).length).toBe(callsBeforeMenu);
    await shot('96-ai-modal');

    await page.locator('#inbox-ai-titles').click();
    await expect(page.locator('#inbox-ai-preview')).toBeVisible({ timeout: 15000 });
    await expect(page.locator('#inbox-ai-preview-title')).toHaveText('预览标题');
    await expect(page.locator('#inbox-ai-preview-desc')).toHaveText('默认全选，去掉不满意的再采纳。');
    await expect(page.locator('#inbox-ai-preview-summary')).toHaveText('已选 3 / 3 项将写入（1 项无变化）');
    const previewRows = page.locator('#inbox-ai-preview-list .inbox-ai-row');
    await expect(previewRows).toHaveCount(3);
    await expect(previewRows.nth(1)).toContainText('无变化');
    await expect(previewRows.nth(0).locator('input')).toBeChecked();
    await expect(previewRows.nth(1).locator('input')).toBeChecked();
    await expect(previewRows.nth(2).locator('input')).toBeChecked();
    const acceptBtn = page.locator('#inbox-ai-preview-accept');
    await expect(acceptBtn).toBeEnabled();
    const acceptTone = await acceptBtn.evaluate((el) => {
      const s = getComputedStyle(el);
      return { bg: s.backgroundColor, color: s.color };
    });
    expect(acceptTone.color.replace(/\s/g, '')).toMatch(/^rgb\(255,255,255\)$|^oklab/);
    const [r, g, b] = (acceptTone.bg.match(/\d+/g) || []).map(Number);
    expect(r).toBeGreaterThan(200);
    expect(g).toBeGreaterThan(80);
    expect(g).toBeLessThan(180);
    expect(b).toBeLessThan(80);
    await shot('96-preview');

    // 取消第三项后采纳：只写第一项
    await previewRows.nth(2).locator('input').uncheck();
    await expect(page.locator('#inbox-ai-preview-summary')).toHaveText('已选 2 / 3 项将写入（1 项无变化）');
    await page.locator('#inbox-ai-preview-accept').click();
    await expect(page.locator('#toast-title')).toHaveText('已更新 1 项标题');
    await expect(row(ids.a).locator('.inbox-row-title')).toHaveText('构建失败没有弹窗，附带日志路径');
    await expect(row(ids.b).locator('.inbox-row-title')).toHaveText('剪贴板图片');
    await expect(row(ids.c).locator('.inbox-row-title')).toHaveText('作业原文较长');
    await closeToast();

    // C5：部分失败（勾选仍会变化的项 + 会失败的项）
    await row(ids.a).locator('.inbox-row-check').uncheck();
    await row(ids.b).locator('.inbox-row-check').uncheck();
    await row(ids.c).locator('.inbox-row-check').check();
    await row(ids.fail).locator('.inbox-row-check').check();
    await expect(page.locator('#inbox-organize-picked')).toHaveText('已选 2 项');
    await ai.click();
    await page.locator('#inbox-ai-titles').click();
    await expect(page.locator('#inbox-ai-preview')).toBeVisible({ timeout: 15000 });
    await expect(page.locator('#toast-title')).toHaveText('1 项已完成，1 项失败，请重试');
    const failRows = page.locator('#inbox-ai-preview-list .inbox-ai-row');
    await expect(failRows).toHaveCount(2);
    const failedRow = page.locator('#inbox-ai-preview-list .inbox-ai-row.is-failed');
    await expect(failedRow).toHaveCount(1);
    await expect(failedRow.locator('input')).not.toBeChecked();
    await expect(failedRow.locator('input')).toBeDisabled();
    await expect(failedRow.locator('.inbox-ai-row-flag')).toHaveText('失败');
    await expect(page.locator('#inbox-ai-preview-accept')).toBeEnabled();
    const list = await hook('inboxList');
    const beforeFail = list.find((m) => m.id === ids.fail);
    await page.locator('#inbox-ai-preview-close').click();
    await expect(page.locator('#inbox-ai-preview')).toBeHidden();
    const after = (await hook('inboxList')).find((m) => m.id === ids.fail);
    expect(after.displayTitle || after.title).toBe(beforeFail.displayTitle || beforeFail.title);

    // 请求结构：system 以提示词开头、以安全说明结尾，user 含 <<<内容>>>
    const titleCalls = (await hook('readerLlmCalls')).filter((c) => !c.ping && c.system && c.system.includes('只输出一行标题，不要输出 Markdown 或 HTML。'));
    expect(titleCalls.length).toBeGreaterThan(0);
    for (const call of titleCalls) {
      expect(call.system.startsWith(DEFAULT_PROMPT)).toBe(true);
      expect(call.system.endsWith('只输出一行标题，不要输出 Markdown 或 HTML。')).toBe(true);
      expect(call.user).toContain('<<<内容>>>');
      expect(call.user).toContain('<<<结束>>>');
      expect(call.user).toMatch(/当前标题：/);
      expect(call.user).toMatch(/类型：文字/);
    }

    // 收纳列表页仍没有入口
    await page.locator('#inbox-back').click();
    await expect(page.locator('#inbox-title')).toHaveText('收纳');
    await expect(ai).toBeHidden();
  } finally {
    if (app) await app.close();
    fs.rmSync(work, { recursive: true, force: true });
  }
});

test('已保存 Key 时，升级重启后不打开设置也能整理标题', async () => {
  test.setTimeout(60000);
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'lanli-org-ai-persist-e2e-'));
  const root = path.join(work, 'inbox');
  const user = path.join(work, 'user');
  fs.mkdirSync(user, { recursive: true });
  fs.writeFileSync(path.join(user, 'reader-api-key'), 'sk-e2e-saved\n');
  const now = Date.now();
  const id = '20260101-000101-text-a';
  const dir = path.join(root, id);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'meta.json'), JSON.stringify({
    id, schema: 1, type: 'text', tags: [], title: '构建失败没有弹窗', preview: '日志路径示例',
    createdAt: new Date(now).toISOString(), createdMs: now, size: 0, ref: 'copy'
  }));
  fs.writeFileSync(path.join(dir, 'content.html'), '<p>日志路径示例</p>');

  let app;
  try {
    app = await electron.launch({
      args: process.platform === 'linux' ? ['--no-sandbox', '.'] : ['.'],
      env: { ...process.env, LANLI_E2E: '1', LANLI_INBOX_DIR: root, LANLI_READER_DIR: user }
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
    await hook('readerSetFakeLlm', { map: { '构建失败没有弹窗': '构建失败没有弹窗，附带日志路径' } });

    // 不打开帮阅或设置，直接进整理
    // 冷启动时渲染层可能还没挂好监听，openInboxPanel 的消息会丢（CI 慢机器上偶发）：没打开就重发，直到收纳页出现。
    await expect(async () => {
      if (await page.locator('#inbox-view').isHidden()) await hook('openInboxPanel');
      await expect(page.locator('#inbox-view')).toBeVisible({ timeout: 2000 });
    }).toPass({ timeout: 20000 });
    await page.locator('#inbox-organize-btn').click();
    await expect(page.locator('#inbox-title')).toHaveText('整理');
    await page.locator(`.inbox-row[data-id="${id}"] .inbox-row-check`).check();
    await page.getByRole('button', { name: 'AI 整理', exact: true }).click();
    await expect(page.locator('#inbox-ai-menu')).toBeVisible();
    await page.locator('#inbox-ai-titles').click();
    await expect(page.locator('#inbox-ai-nollm')).toBeHidden();
    await expect(page.locator('#inbox-ai-preview')).toBeVisible({ timeout: 15000 });
  } finally {
    if (app) await app.close();
    fs.rmSync(work, { recursive: true, force: true });
  }
});
