'use strict';

// 0.1.100 C1–C9：世界时钟卡片悬停底栏与转换弹框。
const { test, expect, _electron: electron } = require('@playwright/test');
const fs = require('node:fs');
const path = require('node:path');

const SHOTS = path.join(__dirname, 'screenshots');

let app = null;
let page = null;
const added = [];

async function mainEval(fn, arg) {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await app.evaluate(fn, arg);
    } catch (error) {
      if (attempt >= 2 || !/garbage collected/.test(String(error))) throw error;
      await page.waitForTimeout(150);
    }
  }
}

const hook = (name, arg) => mainEval((_e, a) => globalThis.__lanliTest[a.name](a.arg), { name, arg });

async function trayEnter() {
  return hook('trayEnter');
}

async function isPinned() {
  return hook('isPinned');
}

async function showUnpinned() {
  if (await isPinned()) {
    await page.click('#pin-button');
    await page.waitForTimeout(100);
  }
  await trayEnter();
  await expect(page.locator('#pin-button')).toHaveAttribute('aria-label', '钉住窗口');
  await page.mouse.move(6, 220);
}

async function leaveCard() {
  await page.mouse.move(6, 220);
  await page.waitForTimeout(80);
}

async function revealToolbar() {
  await page.locator('.world-clock-card').hover();
  await expect.poll(async () => cardOpacity().then((v) => v.toolbar)).toBeCloseTo(1, 1);
}

async function openConvert() {
  await revealToolbar();
  await page.locator('#clock-convert').click();
  await expect(page.locator('#clock-convert-overlay')).toBeVisible();
}

async function cardOpacity() {
  return page.evaluate(() => {
    const styleOf = (sel) => {
      const el = document.querySelector(sel);
      const s = el ? getComputedStyle(el) : null;
      return s ? Number(s.opacity) : null;
    };
    return {
      edit: styleOf('#clock-edit'),
      toolbar: styleOf('#clock-toolbar'),
      tools: [...document.querySelectorAll('#clock-toolbar .clock-tool')].map((el) => el.id)
    };
  });
}

async function ensureClocks() {
  const local = await hook('localZone');
  expect(local).toBe('America/New_York');
  const state = await page.evaluate(() => window.lanli.getState());
  const items = state.clocks.items || [];
  const ids = items.map((c) => c.id);
  for (const [id, label] of [['America/New_York', '纽约'], ['Asia/Tokyo', '东京']]) {
    if (!ids.includes(id)) {
      await page.evaluate((payload) => window.lanli.addClock(payload), { id, label });
      added.push(id);
    }
  }
  await page.evaluate(() => refreshState());
  const snapshot = await page.evaluate(() => window.lanli.getState());
  const ny = snapshot.clocks.items.find((c) => c.id === 'America/New_York');
  const tokyo = snapshot.clocks.items.find((c) => c.id === 'Asia/Tokyo');
  expect(ny && ny.isLocal).toBe(true);
  expect(tokyo && !tokyo.isLocal).toBe(true);
  return snapshot.clocks.items;
}

test.describe.configure({ mode: 'serial' });

test.beforeAll(async () => {
  fs.mkdirSync(SHOTS, { recursive: true });
  const args = process.platform === 'linux' ? ['--no-sandbox', '.'] : ['.'];
  app = await electron.launch({
    args,
    env: { ...process.env, LANLI_E2E: '1', TZ: 'America/New_York' }
  });
  page = await app.firstWindow();
  await page.waitForSelector('#pin-button');
  await page.waitForSelector('#clock-list');
  await trayEnter();
  await hook('setNow', '2026-11-21T13:24:00');
  await ensureClocks();
});

test.afterAll(async () => {
  if (!app) return;
  await hook('setNow', null).catch(() => {});
  for (const id of added) {
    await page.evaluate((x) => window.lanli.removeClock({ id: x }), id).catch(() => {});
  }
  await page.emulateMedia({ colorScheme: null }).catch(() => {});
  await app.close();
});

test('C1 未悬停且未聚焦时不显示底栏，也不显示「编辑 ›」', async () => {
  await showUnpinned();
  await leaveCard();
  await page.locator('.world-clock-card').blur().catch(() => {});
  const info = await cardOpacity();
  expect(info.edit).toBeCloseTo(0, 1);
  expect(info.toolbar).toBeCloseTo(0, 1);
});

test('C2 悬停卡片时「编辑 ›」与 24px 工具栏同时出现，转换、时间戳转换、公网 IP 依次排列（0.1.106）', async () => {
  await showUnpinned();
  await page.locator('.world-clock-card').hover();
  await expect.poll(async () => cardOpacity()).toEqual({
    edit: 1,
    toolbar: 1,
    tools: ['clock-convert', 'clock-stamp', 'clock-ip']
  });
  await expect(page.locator('#clock-edit')).toHaveText('编辑 ›');
  const bar = await page.locator('#clock-toolbar').evaluate((el) => {
    const r = el.getBoundingClientRect();
    return { height: r.height, count: el.querySelectorAll('.clock-tool').length };
  });
  expect(bar.height).toBeCloseTo(24, 0);
  expect(bar.count).toBe(3);
  await page.screenshot({ path: path.join(SHOTS, '100-toolbar-hover.png') });
});

test('C3 悬停前后卡片外壳高度不跳动，工具栏不盖住最后一条时钟', async () => {
  await showUnpinned();
  await hook('setNow', '2026-11-21T13:24:00');
  await page.evaluate(() => refreshState());
  await leaveCard();
  const before = await page.evaluate(() => {
    const card = document.querySelector('.world-clock-card').getBoundingClientRect();
    return { height: card.height, width: card.width, top: card.top, bottom: card.bottom };
  });
  const winBefore = await page.evaluate(() => ({ w: window.innerWidth, h: window.innerHeight }));
  await page.locator('.world-clock-card').hover();
  await expect.poll(async () => cardOpacity().then((v) => v.toolbar)).toBeCloseTo(1, 1);
  const after = await page.evaluate(() => {
    const card = document.querySelector('.world-clock-card').getBoundingClientRect();
    const list = document.getElementById('clock-list').getBoundingClientRect();
    const bar = document.getElementById('clock-toolbar').getBoundingClientRect();
    const entries = [...document.querySelectorAll('#clock-list .clock-entry')];
    const last = entries.at(-1);
    const lastBox = last ? last.getBoundingClientRect() : null;
    return {
      height: card.height,
      width: card.width,
      top: card.top,
      bottom: card.bottom,
      listTop: list.top,
      listBottom: list.bottom,
      barTop: bar.top,
      barHeight: bar.height,
      lastTop: lastBox ? lastBox.top : null,
      lastBottom: lastBox ? lastBox.bottom : null
    };
  });
  const winAfter = await page.evaluate(() => ({ w: window.innerWidth, h: window.innerHeight }));
  expect(after.height).toBeCloseTo(before.height, 0);
  expect(after.width).toBeCloseTo(before.width, 0);
  expect(after.top).toBeCloseTo(before.top, 0);
  expect(winAfter).toEqual(winBefore);
  expect(winAfter).toEqual({ w: 580, h: 432 });
  expect(after.barHeight).toBeCloseTo(24, 0);
  expect(after.listBottom).toBeLessThanOrEqual(after.barTop + 0.5);
  if (after.lastBottom != null) {
    expect(after.lastTop).toBeGreaterThanOrEqual(after.listTop - 0.5);
    expect(after.lastBottom).toBeLessThanOrEqual(after.listBottom + 1);
    expect(after.lastBottom).toBeLessThanOrEqual(after.barTop + 1);
  }
});

test('C4 提示文案走 #icon-tooltip，约 500ms 后出现在图标左侧，图标无 alt/title', async () => {
  await showUnpinned();
  const icon = page.locator('#clock-convert');
  await expect(icon).toHaveAttribute('data-tooltip', '世界时钟转换');
  await expect(icon).toHaveAttribute('data-tooltip-place', 'left');
  const attrs = await icon.evaluate((el) => ({
    title: el.getAttribute('title'),
    alt: el.getAttribute('alt'),
    svgTitle: Boolean(el.querySelector('title')),
    childAlt: [...el.querySelectorAll('[alt],[title]')].map((n) => n.outerHTML)
  }));
  expect(attrs.title).toBeNull();
  expect(attrs.alt).toBeNull();
  expect(attrs.svgTitle).toBe(false);
  expect(attrs.childAlt).toEqual([]);

  await leaveCard();
  const tip = page.locator('#icon-tooltip');
  await expect(tip).toBeHidden();
  // 工具栏默认 pointer-events:none，先悬停卡片再对准图标。
  await revealToolbar();
  await icon.hover();
  await page.waitForTimeout(350);
  expect(await tip.isVisible()).toBe(false);
  await expect(tip).toBeVisible({ timeout: 800 });
  await expect(tip).toHaveText('世界时钟转换');
  const place = await page.evaluate(() => {
    const tipEl = document.getElementById('icon-tooltip');
    const iconEl = document.getElementById('clock-convert');
    const t = tipEl.getBoundingClientRect();
    const i = iconEl.getBoundingClientRect();
    const names = [...document.querySelectorAll('#clock-list .clock-entry-name, #clock-list .clock-entry-time, #clock-list .clock-entry-label')];
    const overlaps = names.some((el) => {
      const r = el.getBoundingClientRect();
      return t.left < r.right && t.right > r.left && t.top < r.bottom && t.bottom > r.top;
    });
    return {
      tipRight: t.right,
      iconLeft: i.left,
      overlapsNameOrTime: overlaps,
      tipText: tipEl.textContent
    };
  });
  expect(place.tipText).toBe('世界时钟转换');
  expect(place.tipRight).toBeLessThanOrEqual(place.iconLeft + 0.5);
  expect(place.overlapsNameOrTime).toBe(false);
  await page.screenshot({ path: path.join(SHOTS, '100-tooltip-left.png') });
});

test('C5 打开弹框预填当前时区此刻，源时区默认当前时区，无说明行，× 关闭且不出现结果', async () => {
  await showUnpinned();
  await hook('setNow', '2026-11-21T13:24:00');
  await page.evaluate(() => refreshState());
  await openConvert();
  const overlay = page.locator('#clock-convert-overlay');
  await expect(page.locator('#clock-convert-title')).toHaveText('世界时钟转换');
  await expect(page.locator('#clock-convert-input')).toHaveValue('2026-11-21 13:24');
  await expect(page.locator('#clock-convert-help')).toHaveCount(0);
  await expect(page.locator('#clock-convert-source').locator('option:checked')).toHaveText('当前时区（纽约）');
  await expect(page.locator('#clock-convert-result')).toBeHidden();
  await page.locator('#clock-convert-close').click();
  await expect(overlay).toBeHidden();
  await expect(page.locator('#clock-convert-result')).toBeHidden();
  await expect(page.locator('#clock-convert-result-text')).toHaveText('');
});

test('C6 目标下拉已添加项在前，默认选中第一个非当前时区的已添加时钟', async () => {
  await showUnpinned();
  const snapshot = await page.evaluate(() => window.lanli.getState());
  const addedItems = snapshot.clocks.items;
  const expectedDefault = addedItems.find((c) => !c.isLocal) || addedItems[0];
  await openConvert();
  const selectInfo = await page.evaluate((addedLabels) => {
    const select = document.getElementById('clock-convert-target');
    const options = [...select.options].map((o) => ({
      value: o.value,
      label: o.textContent,
      id: o.value.split('::')[0]
    }));
    const selected = select.options[select.selectedIndex];
    return {
      labels: options.map((o) => o.label),
      firstLabels: options.slice(0, addedLabels.length).map((o) => o.label),
      selectedLabel: selected ? selected.textContent : null,
      selectedId: selected ? selected.value.split('::')[0] : null
    };
  }, addedItems.map((c) => c.label));
  expect(selectInfo.firstLabels).toEqual(addedItems.map((c) => c.label));
  expect(selectInfo.selectedLabel).toBe(expectedDefault.label);
  expect(selectInfo.selectedId).toBe(expectedDefault.id);
  await page.locator('#clock-convert-close').click();
});

test('C7 固定用例转换结果为东京次日 03:24，弹框不关闭，可再转', async () => {
  await showUnpinned();
  await openConvert();
  await page.locator('#clock-convert-input').fill('2026-11-21 13:24');
  await page.locator('#clock-convert-target').selectOption({ label: '东京' });
  await page.locator('#clock-convert-submit').click();
  await expect(page.locator('#clock-convert-result')).toBeVisible();
  await expect(page.locator('#clock-convert-result-text')).toHaveText('东京  2026-11-22 03:24');
  await expect(page.locator('#clock-convert-overlay')).toBeVisible();
  await page.locator('#clock-convert-input').fill('2026-11-21 14:24');
  await page.locator('#clock-convert-submit').click();
  await expect(page.locator('#clock-convert-result-text')).toHaveText('东京  2026-11-22 04:24');
  await page.screenshot({ path: path.join(SHOTS, '100-convert-result.png') });
});

test('C8 清空输入再转换：弹框不关，无结果行，toast「请输入日期时间」', async () => {
  await showUnpinned();
  const overlay = page.locator('#clock-convert-overlay');
  if (!(await overlay.isVisible())) {
    await openConvert();
  }
  await page.locator('#clock-convert-input').fill('');
  await page.locator('#clock-convert-submit').click();
  await expect(overlay).toBeVisible();
  await expect(page.locator('#clock-convert-result')).toBeHidden();
  await expect(page.locator('#clock-convert-result-text')).toHaveText('');
  await expect(page.locator('#toast')).toBeVisible();
  await expect(page.locator('#toast-title')).toHaveText('请输入日期时间');
  await page.locator('#clock-convert-close').click();
  await expect(overlay).toBeHidden();
});

test('C10 打开后不改预填即可转换成功，结果为东京次日 03:24', async () => {
  await showUnpinned();
  await hook('setNow', '2026-11-21T13:24:00');
  await page.evaluate(() => refreshState());
  await openConvert();
  await expect(page.locator('#clock-convert-input')).toHaveValue('2026-11-21 13:24');
  await page.locator('#clock-convert-target').selectOption({ label: '东京' });
  await page.locator('#clock-convert-submit').click();
  await expect(page.locator('#clock-convert-result')).toBeVisible();
  await expect(page.locator('#clock-convert-result-text')).toHaveText('东京  2026-11-22 03:24');
  await expect(page.locator('#clock-convert-overlay')).toBeVisible();
  await page.locator('#clock-convert-close').click();
  await expect(page.locator('#clock-convert-overlay')).toBeHidden();
});

test('C11 常见地区格式（含秒和 AM/PM）可转换，无法识别才提示', async () => {
  await showUnpinned();
  const leftover = page.locator('#clock-convert-overlay');
  if (await leftover.isVisible()) {
    await page.locator('#clock-convert-close').click();
    await expect(leftover).toBeHidden();
  }
  await openConvert();
  await page.locator('#clock-convert-input').fill('12/6/2026, 12:29:40 PM');
  await page.locator('#clock-convert-target').selectOption({ label: '北京' });
  await page.locator('#clock-convert-submit').click();
  await expect(page.locator('#clock-convert-result')).toBeVisible();
  await expect(page.locator('#clock-convert-result-text')).toHaveText('北京  2026-12-07 01:29');
  await expect(page.locator('#clock-convert-overlay')).toBeVisible();
  await page.locator('#clock-convert-input').fill('完全不是日期');
  await page.locator('#clock-convert-submit').click();
  await expect(page.locator('#toast-title')).toHaveText('请输入日期时间');
  await expect(page.locator('#clock-convert-overlay')).toBeVisible();
  await page.locator('#clock-convert-close').click();
  await expect(page.locator('#clock-convert-overlay')).toBeHidden();
});

test('C12 源时区改为东京后，同一墙钟转到北京结果不同', async () => {
  await showUnpinned();
  await hook('setNow', '2026-11-21T13:24:00');
  await page.evaluate(() => refreshState());
  await openConvert();
  await page.locator('#clock-convert-input').fill('2026-11-21 13:24');
  await page.locator('#clock-convert-source').selectOption({ label: '东京' });
  await page.locator('#clock-convert-target').selectOption({ label: '北京' });
  await page.locator('#clock-convert-submit').click();
  await expect(page.locator('#clock-convert-result')).toBeVisible();
  await expect(page.locator('#clock-convert-result-text')).toHaveText('北京  2026-11-21 12:24');
  await page.locator('#clock-convert-close').click();
  await expect(page.locator('#clock-convert-overlay')).toBeHidden();
});

test('C13 带 Z 的 ISO 不论源时区，都按绝对时刻转换', async () => {
  await showUnpinned();
  await hook('setNow', '2026-11-21T13:24:00');
  await page.evaluate(() => refreshState());
  await openConvert();
  await page.locator('#clock-convert-input').fill('2026-11-21T18:24:00Z');
  await page.locator('#clock-convert-source').selectOption({ label: '东京' });
  await page.locator('#clock-convert-target').selectOption({ label: '东京' });
  await page.locator('#clock-convert-submit').click();
  await expect(page.locator('#clock-convert-result')).toBeVisible();
  await expect(page.locator('#clock-convert-result-text')).toHaveText('东京  2026-11-22 03:24');
  await page.locator('#clock-convert-close').click();
  await expect(page.locator('#clock-convert-overlay')).toBeHidden();
});

test('S1 0.1.104 时间戳转换：纽约 1796871368 ↔ 2026-12-09 21:56:08，13 位结果相同', async () => {
  await showUnpinned();
  await revealToolbar();
  await page.locator('#clock-stamp').click();
  await expect(page.locator('#clock-stamp-overlay')).toBeVisible();
  await expect(page.locator('#clock-stamp-zone')).toHaveText('按当前时区（纽约）换算');
  for (const id of ['#clock-stamp-to-stamp', '#clock-stamp-to-wall', '#clock-stamp-now', '#clock-stamp-clear']) {
    await expect(page.locator(id)).toBeVisible();
  }
  const input = page.locator('#clock-stamp-input');
  const result = page.locator('#clock-stamp-result');
  const resultText = page.locator('#clock-stamp-result-text');
  await input.fill('1796871368');
  await page.locator('#clock-stamp-to-wall').click();
  await expect(resultText).toHaveText('2026-12-09 21:56:08');
  await input.fill('1796871368000');
  await page.locator('#clock-stamp-to-wall').click();
  await expect(resultText).toHaveText('2026-12-09 21:56:08');
  await input.fill('2026-12-09 21:56:08');
  await page.locator('#clock-stamp-to-stamp').click();
  await expect(resultText).toHaveText('1796871368');
  await page.screenshot({ path: path.join(SHOTS, '104-stamp.png') });
  await page.locator('#clock-stamp-clear').click();
  await expect(result).toBeHidden();
  await expect(input).toHaveValue('');
  await input.fill('12345');
  await page.locator('#clock-stamp-to-wall').click();
  await expect(page.locator('#toast')).toContainText('请输入时间戳');
  await expect(result).toBeHidden();
  await page.locator('#clock-stamp-now').click();
  await expect(input).toHaveValue(/^\d{10}$/);
  const stamp = await input.inputValue();
  const expected = await page.evaluate((v) => window.lanli.stampClock({ input: v, mode: 'toWall' }), stamp);
  await expect(resultText).toHaveText(expected.text);
  expect(await resultText.evaluate((el) => getComputedStyle(el).userSelect)).toBe('text');
  await expect(resultText).toHaveText(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);
  await page.locator('#clock-stamp-close').click();
  await expect(page.locator('#clock-stamp-overlay')).toBeHidden();
});

test('S2 0.1.105 结果区「复制」按钮把整段结果写进剪贴板，四个按钮从左紧挨着排，间距 6px', async () => {
  await showUnpinned();
  await revealToolbar();
  await page.locator('#clock-stamp').click();
  await expect(page.locator('#clock-stamp-overlay')).toBeVisible();
  const input = page.locator('#clock-stamp-input');
  await input.fill('1796871368');
  await page.locator('#clock-stamp-to-wall').click();
  await expect(page.locator('#clock-stamp-result-text')).toHaveText('2026-12-09 21:56:08');
  await hook('setClipboardText', '');
  await page.locator('#clock-stamp-copy').click();
  await expect.poll(() => hook('readClipboardText')).toBe('2026-12-09 21:56:08');
  await expect(page.locator('#toast')).toContainText('已复制');
  const gaps = await page.evaluate(() => {
    const bs = [...document.querySelectorAll('.clock-stamp-btn')].map((b) => b.getBoundingClientRect());
    return bs.slice(1).map((b, i) => Math.round(b.left - bs[i].right));
  });
  expect(gaps).toEqual([6, 6, 6]);
  await page.screenshot({ path: path.join(SHOTS, '105-stamp-copy.png') });
  await page.locator('#clock-stamp-close').click();
});

test('S3 0.1.105 鼠标拖选结果后按 ⌘C，剪贴板是选中的结果', async () => {
  await showUnpinned();
  await revealToolbar();
  await page.locator('#clock-stamp').click();
  await expect(page.locator('#clock-stamp-overlay')).toBeVisible();
  await page.locator('#clock-stamp-input').fill('1796871368');
  await page.locator('#clock-stamp-to-wall').click();
  const text = page.locator('#clock-stamp-result-text');
  await expect(text).toHaveText('2026-12-09 21:56:08');
  const box = await text.boundingBox();
  await page.mouse.move(box.x + 1, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width - 1, box.y + box.height / 2, { steps: 8 });
  await page.mouse.up();
  const selected = await page.evaluate(() => String(window.getSelection()));
  expect(selected).toBe('2026-12-09 21:56:08');
  await hook('setClipboardText', '');
  await hook('sendKey', { key: 'c', modifiers: ['meta'] });
  await expect.poll(() => hook('readClipboardText')).toBe('2026-12-09 21:56:08');
  await page.locator('#clock-stamp-close').click();
});

const CIP_SAMPLE = 'IP\t: 104.28.201.73\n地址\t: 美国 加利福尼亚州 洛杉矶\n运营商\t: \n\n数据二\t: 美国 加利福尼亚州 洛杉矶\n\n数据三\t: United States California\n\nURL\t: http://www.cip.cc/104.28.201.73\n';
const SHOT_DIR = process.env.LANLI_IP_SHOTS || SHOTS;

async function openIp() {
  await showUnpinned();
  await revealToolbar();
  await page.locator('#clock-ip').click();
  await expect(page.locator('#clock-ip-overlay')).toBeVisible();
}

test('P1 0.1.106 公网 IP：主源 cip.cc 解析，空的运营商不显示，地址去重，复制 IP 只复制 IP', async () => {
  await hook('setNow', '2026-12-10T02:30:05');
  await hook('setPublicIpMock', { cip: CIP_SAMPLE, ipify: '9.9.9.9', delayMs: 400 });
  await openIp();
  const refresh = page.locator('#clock-ip-refresh');
  await expect(refresh).toHaveText('查询中…');
  await expect(refresh).toBeDisabled();
  const text = page.locator('#clock-ip-result-text');
  await expect(text).toHaveText('IP：104.28.201.73\n地址：美国 加利福尼亚州 洛杉矶\n\u3000\u3000\u3000United States California');
  await expect(refresh).toHaveText('重新查询');
  await expect(refresh).toBeEnabled();
  await expect(text).not.toContainText('运营商');
  await expect(page.locator('#clock-ip-note')).toBeHidden();
  await expect(page.locator('#clock-ip-meta')).toHaveText('来源：cip.cc\u3000查询时间：2026-12-10 02:30:05');
  const calls = await hook('publicIpCalls');
  expect(calls).toEqual([{ url: 'https://www.cip.cc', ua: 'curl/8' }]);
  expect(await text.evaluate((el) => getComputedStyle(el).userSelect)).toBe('text');
  const layout = await page.evaluate(() => {
    const card = document.querySelector('#clock-ip-overlay .clock-stamp-card').getBoundingClientRect();
    const bs = [...document.querySelectorAll('#clock-ip-overlay .clock-ip-btn')].map((b) => b.getBoundingClientRect());
    const row = document.querySelector('#clock-ip-overlay .clock-ip-actions').getBoundingClientRect();
    return { width: Math.round(card.width), gap: Math.round(bs[1].left - bs[0].right), leftAligned: Math.round(bs[0].left - row.left) };
  });
  expect(layout).toEqual({ width: 340, gap: 6, leftAligned: 0 });
  await hook('setClipboardText', '');
  await page.locator('#clock-ip-copy-ip').click();
  await expect.poll(() => hook('readClipboardText')).toBe('104.28.201.73');
  await expect(page.locator('#toast')).toContainText('已复制');
  await page.emulateMedia({ colorScheme: 'light' });
  await page.waitForTimeout(150);
  await page.screenshot({ path: path.join(SHOT_DIR, '106-ip-light.png') });
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.waitForTimeout(150);
  await page.screenshot({ path: path.join(SHOT_DIR, '106-ip-dark.png') });
  await page.emulateMedia({ colorScheme: null });
  await page.locator('#clock-ip-close').click();
  await expect(page.locator('#clock-ip-overlay')).toBeHidden();
});

test('P2 0.1.106 主源失败转 ipify：只显示 IP 和「仅获取到 IP」，重新查询会再发请求', async () => {
  await hook('setPublicIpMock', { cip: null, ipify: '1.2.3.4\n' });
  await openIp();
  const text = page.locator('#clock-ip-result-text');
  await expect(text).toHaveText('IP：1.2.3.4');
  await expect(page.locator('#clock-ip-note')).toHaveText('仅获取到 IP');
  await expect(page.locator('#clock-ip-meta')).toContainText('来源：ipify');
  expect((await hook('publicIpCalls')).map((c) => c.url)).toEqual(['https://www.cip.cc', 'https://api.ipify.org']);
  await hook('setPublicIpMock', { cip: '<html><body>a: b</body></html>', ipify: '5.6.7.8' });
  await page.locator('#clock-ip-refresh').click();
  await expect(text).toHaveText('IP：5.6.7.8');
  await page.emulateMedia({ colorScheme: 'light' });
  await page.waitForTimeout(150);
  await page.screenshot({ path: path.join(SHOT_DIR, '106-ip-fallback-light.png') });
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.waitForTimeout(150);
  await page.screenshot({ path: path.join(SHOT_DIR, '106-ip-fallback-dark.png') });
  await page.emulateMedia({ colorScheme: null });
  await hook('setClipboardText', '');
  await page.locator('#clock-ip-copy-ip').click();
  await expect.poll(() => hook('readClipboardText')).toBe('5.6.7.8');
  await page.locator('#clock-ip-close').click();
});

test('P3 0.1.106 两个源都失败：结果区显示「查询失败，请检查网络」，不弹窗，重新查询可恢复', async () => {
  await hook('setPublicIpMock', { cip: null, ipify: null });
  await openIp();
  const text = page.locator('#clock-ip-result-text');
  await expect(text).toHaveText('查询失败，请检查网络');
  await expect(page.locator('#clock-ip-copy-ip')).toBeDisabled();
  await expect(page.locator('#clock-ip-refresh')).toBeEnabled();
  await expect(page.locator('#clock-ip-meta')).toHaveText('');
  expect(await hook('windowCount')).toBe(1);
  await page.emulateMedia({ colorScheme: 'light' });
  await page.waitForTimeout(150);
  await page.screenshot({ path: path.join(SHOT_DIR, '106-ip-fail-light.png') });
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.waitForTimeout(150);
  await page.screenshot({ path: path.join(SHOT_DIR, '106-ip-fail-dark.png') });
  await page.emulateMedia({ colorScheme: null });
  await hook('setPublicIpMock', { cip: CIP_SAMPLE, ipify: null });
  await page.locator('#clock-ip-refresh').click();
  await expect(text).toContainText('IP：104.28.201.73');
  await page.locator('#clock-ip-close').click();
  await hook('setPublicIpMock', null);
  await hook('setNow', '2026-11-21T13:24:00');
});

test('P4 0.1.106 拖选 IP 结果后按 ⌘C，剪贴板是选中的文字', async () => {
  await hook('setPublicIpMock', { cip: null, ipify: '1.2.3.4' });
  await openIp();
  const text = page.locator('#clock-ip-result-text');
  await expect(text).toHaveText('IP：1.2.3.4');
  const box = await text.boundingBox();
  await page.mouse.move(box.x + 1, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width - 1, box.y + box.height / 2, { steps: 8 });
  await page.mouse.up();
  expect(await page.evaluate(() => String(window.getSelection()))).toBe('IP：1.2.3.4');
  await hook('setClipboardText', '');
  await hook('sendKey', { key: 'c', modifiers: ['meta'] });
  await expect.poll(() => hook('readClipboardText')).toBe('IP：1.2.3.4');
  await page.locator('#clock-ip-close').click();
  await hook('setPublicIpMock', null);
});

test('C9 窗口仍为 580×432', async () => {
  await showUnpinned();
  const bounds = await mainEval(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0].getBounds());
  expect(bounds.width).toBe(580);
  expect(bounds.height).toBe(432);
  const viewport = await page.evaluate(() => ({
    width: window.innerWidth,
    height: window.innerHeight
  }));
  expect(viewport).toEqual({ width: 580, height: 432 });
});
