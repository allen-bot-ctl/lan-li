'use strict';

// 0.1.100 C1–C9：世界时钟卡片底栏与转换弹框；0.1.109 起底栏常驻显示（W1）。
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

test('C1 0.1.109 未悬停且未聚焦时底栏常驻显示、可点击，「编辑 ›」仍隐藏', async () => {
  await showUnpinned();
  await leaveCard();
  await page.locator('.world-clock-card').blur().catch(() => {});
  const info = await cardOpacity();
  expect(info.edit).toBeCloseTo(0, 1);
  expect(info.toolbar).toBe(1);
  expect(info.tools).toEqual(['clock-convert', 'clock-stamp', 'clock-ip']);
  const bar = await page.locator('#clock-toolbar').evaluate((el) => {
    const s = getComputedStyle(el);
    return { pointer: s.pointerEvents, position: s.position, visibility: s.visibility };
  });
  expect(bar.pointer).not.toBe('none');
  expect(bar.position).not.toBe('absolute');
  expect(bar.visibility).toBe('visible');
  await expect(page.locator('#clock-convert')).toBeVisible();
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

const CIP = 'https://www.cip.cc';
const IPIFY = 'https://api.ipify.org';
const IPINFO = 'https://ipinfo.io/json';
const IPIP = 'https://myip.ipip.net';
const IFCONFIG = 'https://ifconfig.me/ip';
const CIP_SAMPLE = 'IP\t: 104.28.201.73\n地址\t: 美国 加利福尼亚州 洛杉矶\n运营商\t: \n\n数据二\t: 美国 加利福尼亚州 洛杉矶\n\n数据三\t: United States California\n\nURL\t: http://www.cip.cc/104.28.201.73\n';
const IPINFO_SAMPLE = '{"ip":"104.28.201.73","hostname":"","city":"Los Angeles","region":"California","country":"US","org":"AS13335 Cloudflare","timezone":"America/Los_Angeles"}';
const IPIP_SAMPLE = '当前 IP：104.28.201.73  来自于：美国 加利福尼亚州 洛杉矶 cloudflare.com\n';
const FAIL_TEXT = '查询失败，请检查网络';
const MISMATCH_TEXT = '不同探测源返回的 IP 不一致，可能经过了代理或分流';
const SHOT_DIR = process.env.LANLI_IP_SHOTS || SHOTS;
const ALL_OK = () => ({ [CIP]: CIP_SAMPLE, [IPIFY]: '104.28.201.73', [IPINFO]: IPINFO_SAMPLE, [IPIP]: IPIP_SAMPLE });

async function shotBoth(name) {
  for (const scheme of ['light', 'dark']) {
    await page.emulateMedia({ colorScheme: scheme });
    await page.waitForTimeout(150);
    await page.screenshot({ path: path.join(SHOT_DIR, `107-${name}-${scheme}.png`) });
  }
  await page.emulateMedia({ colorScheme: null });
}

async function resetIpConfig() {
  await page.evaluate(() => window.lanli.resetPublicIpConfig());
}

const ipConfig = () => page.evaluate(() => window.lanli.publicIpConfig());

async function openIp() {
  await showUnpinned();
  await revealToolbar();
  await page.locator('#clock-ip').click();
  await expect(page.locator('#clock-ip-overlay')).toBeVisible();
}

async function closeIp() {
  await page.locator('#clock-ip-overlay .inbox-ai-x:visible').click();
  await expect(page.locator('#clock-ip-overlay')).toBeHidden();
}

async function openIpSettings() {
  await page.evaluate(() => openSettingsView('clocks'));
  // 0.1.111：设置 › 世界时钟 页第二张卡片就是探测源，直接显示。
  await expect(page.locator('#clock-ip-settings')).toBeVisible();
  await expect(page.locator('#clock-ip-src-list .clock-ip-src').first()).toBeVisible();
}

async function closeSettings() {
  await page.evaluate(() => closeSettingsView());
}

const srcNames = () => page.locator('#clock-ip-src-list .clock-ip-src-name').allTextContents();
const srcRow = (i) => page.locator('#clock-ip-src-list .clock-ip-src').nth(i);

test('P1 0.1.107 四源都成功：面板只有一个「复制」，只复制 IP；来源与查询时间；两个按钮；主面板没有不一致提示', async () => {
  await hook('setNow', '2026-12-10T03:30:05');
  await resetIpConfig();
  await hook('setPublicIpMock', { ...ALL_OK(), [CIP]: { body: CIP_SAMPLE, delayMs: 400 } });
  await openIp();
  const refresh = page.locator('#clock-ip-refresh');
  await expect(refresh).toHaveText('查询中…');
  await expect(refresh).toBeDisabled();
  const value = page.locator('#clock-ip-value');
  await expect(value).toHaveText('IP：104.28.201.73');
  await expect(refresh).toHaveText('重新查询');
  await expect(refresh).toBeEnabled();
  await expect(page.locator('#clock-ip-detail-open')).toHaveText('查看详细 ›');
  await expect(page.locator('#clock-ip-meta')).toHaveText('来源：cip.cc\u3000查询时间：2026-12-10 03:30:05');
  // 整个工具只有一个「复制」
  await expect(page.locator('#clock-ip-overlay button', { hasText: '复制' })).toHaveCount(1);
  await expect(page.locator('#clock-ip-overlay button', { hasText: '复制 IP' })).toHaveCount(0);
  expect(await value.evaluate((el) => getComputedStyle(el).userSelect)).toBe('text');
  const calls = await hook('publicIpCalls');
  expect(calls.map((c) => c.url).sort()).toEqual([CIP, IPIFY, IPINFO, IPIP].sort());
  expect(calls.every((c) => c.ua === 'curl/8')).toBe(true);
  const layout = await page.evaluate(() => {
    const card = document.querySelector('#clock-ip-card').getBoundingClientRect();
    const bs = [...document.querySelectorAll('#clock-ip-overlay .clock-ip-btn')].map((b) => b.getBoundingClientRect());
    const row = document.querySelector('#clock-ip-overlay .clock-ip-actions').getBoundingClientRect();
    return { width: Math.round(card.width), gap: Math.round(bs[1].left - bs[0].right), left: Math.round(bs[0].left - row.left) };
  });
  expect(layout).toEqual({ width: 340, gap: 6, left: 0 });
  await hook('setClipboardText', '');
  await page.locator('#clock-ip-copy').click();
  await expect.poll(() => hook('readClipboardText')).toBe('104.28.201.73');
  await expect(page.locator('#toast')).toContainText('已复制');
  await shotBoth('main');
  await closeIp();
});

test('P2 0.1.107 查看详细：重新并发查询，4 个源各一张卡片（名称/状态/耗时/URL/IP/字段，空值不显示），没有任何复制按钮，可选中，⌘C', async () => {
  await hook('setPublicIpMock', ALL_OK());
  await openIp();
  await expect(page.locator('#clock-ip-value')).toHaveText('IP：104.28.201.73');
  const before = (await hook('publicIpCalls')).length;
  await page.locator('#clock-ip-detail-open').click();
  const detail = page.locator('#clock-ip-detail-text');
  await expect(detail).toBeVisible();
  await expect(page.locator('#clock-ip-main')).toBeHidden();
  await expect(page.locator('#clock-ip-detail-title')).toHaveText('公网 IP · 详细');
  await expect(page.locator('#clock-ip-back')).toHaveText('‹ 返回');
  await expect(page.locator('#clock-ip-detail-text .clock-ip-src-card')).toHaveCount(4);
  expect((await hook('publicIpCalls')).length).toBe(before + 4);
  expect(await page.locator('#clock-ip-detail-text .clock-ip-src-title').allTextContents()).toEqual(['cip.cc', 'ipify', 'ipinfo', 'IPIP']);
  await expect(page.locator('#clock-ip-detail-text .clock-ip-tag.ok')).toHaveCount(4);
  await expect(page.locator('#clock-ip-detail-text .clock-ip-ms').first()).toHaveText(/^\d+ ms$/);
  await expect(detail).toContainText('https://www.cip.cc');
  await expect(detail).toContainText('地址：美国 加利福尼亚州 洛杉矶');
  await expect(detail).toContainText('数据三：United States California');
  await expect(page.locator('#clock-ip-detail-text .clock-ip-src-card').nth(0)).not.toContainText('运营商');
  await expect(detail).toContainText('城市：Los Angeles');
  await expect(detail).toContainText('运营商：AS13335 Cloudflare');
  await expect(detail).not.toContainText('主机名');
  await expect(detail).toContainText('来自于：美国 加利福尼亚州 洛杉矶 cloudflare.com');
  await expect(page.locator('#clock-ip-detail-text .clock-ip-warn')).toHaveCount(0);
  // 详细里没有任何复制按钮，整个工具仍只有一个「复制」（主面板上、此刻被隐藏）
  await expect(page.locator('#clock-ip-detail button', { hasText: '复制' })).toHaveCount(0);
  await expect(page.locator('#clock-ip-overlay button', { hasText: '复制' })).toHaveCount(1);
  expect(await detail.evaluate((el) => getComputedStyle(el).userSelect)).toBe('text');
  await shotBoth('detail');
  const first = page.locator('#clock-ip-detail-text .clock-ip-src-title').first();
  const box = await first.boundingBox();
  await page.mouse.move(box.x - 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width + 1, box.y + box.height / 2, { steps: 6 });
  await page.mouse.up();
  const selected = await page.evaluate(() => String(window.getSelection()));
  expect(selected.length).toBeGreaterThan(0);
  await hook('setClipboardText', '');
  await hook('sendKey', { key: 'c', modifiers: ['meta'] });
  await expect.poll(() => hook('readClipboardText')).toBe(selected);
  await page.locator('#clock-ip-back').click();
  await expect(page.locator('#clock-ip-main')).toBeVisible();
  await closeIp();
});

test('P3 0.1.107 cip.cc 超时：5 秒后标「超时」「5 秒内无响应」，主面板来源顺延到 ipify', async () => {
  await hook('setPublicIpMock', { ...ALL_OK(), [CIP]: { hang: true } });
  await openIp();
  await expect(page.locator('#clock-ip-value')).toHaveText('IP：104.28.201.73', { timeout: 9000 });
  await expect(page.locator('#clock-ip-meta')).toContainText('来源：ipify');
  await page.locator('#clock-ip-detail-open').click();
  const card = page.locator('#clock-ip-detail-text .clock-ip-src-card').first();
  await expect(card).toContainText('cip.cc', { timeout: 9000 });
  await expect(card.locator('.clock-ip-tag')).toHaveText('超时');
  await expect(card.locator('.clock-ip-fail')).toHaveText('5 秒内无响应');
  await expect(card.locator('.clock-ip-ms')).toHaveText(/^5\d{3} ms$/);
  await shotBoth('timeout');
  await closeIp();
});

test('P4 0.1.107 全部失败：「查询失败，请检查网络」，无复制按钮，「查看详细」仍可点，详细里每个源有失败原因；重新查询可恢复', async () => {
  await hook('setPublicIpMock', { [CIP]: { status: 403 } });
  await openIp();
  const value = page.locator('#clock-ip-value');
  await expect(value).toHaveText(FAIL_TEXT);
  await expect(page.locator('#clock-ip-copy')).toBeHidden();
  await expect(page.locator('#clock-ip-overlay button:visible', { hasText: '复制' })).toHaveCount(0);
  await expect(page.locator('#clock-ip-meta')).toHaveText('');
  await expect(page.locator('#clock-ip-detail-open')).toBeEnabled();
  expect(await hook('windowCount')).toBe(1);
  await shotBoth('fail');
  await page.locator('#clock-ip-detail-open').click();
  await expect(page.locator('#clock-ip-detail-text .clock-ip-src-card')).toHaveCount(4);
  await expect(page.locator('#clock-ip-detail-text .clock-ip-tag.bad')).toHaveCount(4);
  await expect(page.locator('#clock-ip-detail-text .clock-ip-src-card').first().locator('.clock-ip-fail')).toHaveText('HTTP 403');
  await expect(page.locator('#clock-ip-detail-text .clock-ip-src-card').nth(1).locator('.clock-ip-fail')).toHaveText('网络不通或无法连接');
  await page.locator('#clock-ip-back').click();
  await hook('setPublicIpMock', { [IPIFY]: '1.2.3.4' });
  await page.locator('#clock-ip-refresh').click();
  await expect(value).toHaveText('IP：1.2.3.4');
  await expect(page.locator('#clock-ip-meta')).toContainText('来源：ipify');
  await closeIp();
});

test('P5 0.1.107 IP 不一致：提示只在详细顶部，主面板没有', async () => {
  await hook('setPublicIpMock', { ...ALL_OK(), [IPINFO]: '{"ip":"8.8.8.8","city":"Mountain View"}' });
  await openIp();
  await expect(page.locator('#clock-ip-value')).toHaveText('IP：104.28.201.73');
  await expect(page.locator('#clock-ip-main')).not.toContainText('不一致');
  await expect(page.locator('#clock-ip-main')).not.toContainText('代理');
  await page.locator('#clock-ip-detail-open').click();
  const warn = page.locator('#clock-ip-detail-text > :first-child');
  await expect(warn).toHaveClass(/clock-ip-warn/);
  await expect(warn).toHaveText(MISMATCH_TEXT);
  await expect(page.locator('#clock-ip-detail-text')).toContainText('IP：8.8.8.8');
  await shotBoth('mismatch');
  await page.locator('#clock-ip-back').click();
  await expect(page.locator('#clock-ip-main')).not.toContainText('不一致');
  await closeIp();
});

test('P6 0.1.107 设置：卡片「公网 IP 探测源」；关掉 cip.cc 后来源变 ipify；添加 ifconfig.me 后详细里出现；非法 URL 不保存', async () => {
  await resetIpConfig();
  await hook('setPublicIpMock', { ...ALL_OK(), [IFCONFIG]: '104.28.201.73\n' });
  await openIpSettings();
  await expect(page.locator('#clock-ip-settings-title')).toHaveText('公网 IP 探测源');
  expect(await srcNames()).toEqual(['cip.cc', 'ipify', 'ipinfo', 'IPIP']);
  await expect(page.locator('#clock-ip-settings .clock-ip-foot-hint')).toHaveText('每个源超时 5 秒');
  await expect(page.locator('#clock-ip-reset')).toHaveText('恢复默认');
  await expect(page.locator('#clock-ip-settings input[type="text"], #clock-ip-settings input[inputmode]')).toHaveCount(2);
  await expect(page.locator('#clock-ip-add')).toBeHidden();
  await expect(page.locator('#clock-ip-add-open')).toBeVisible();
  await expect(srcRow(0).getByLabel('上移')).toBeDisabled();
  await expect(srcRow(3).getByLabel('下移')).toBeDisabled();
  await expect(srcRow(1).getByLabel('上移')).toBeEnabled();
  await page.evaluate(() => { document.getElementById('clock-ip-reset').scrollIntoView({ block: 'end' }); });
  await page.waitForTimeout(100);
  await shotBoth('settings');
  // 非法 URL 不保存并提示（0.1.110：先点「+ 添加探测源」展开输入框）
  await page.locator('#clock-ip-add-open').click();
  await page.locator('#clock-ip-add-name').fill('坏的');
  await page.locator('#clock-ip-add-url').fill('ftp://x.com');
  await page.locator('#clock-ip-add-ok').click();
  await expect(page.locator('#clock-ip-set-err')).toHaveText('地址必须以 http:// 或 https:// 开头');
  expect((await ipConfig()).sources.length).toBe(4);
  // 关 cip.cc
  await srcRow(0).locator('.clock-ip-src-on').uncheck();
  await expect.poll(async () => (await ipConfig()).sources[0].enabled).toBe(false);
  await closeSettings();
  await openIp();
  await expect(page.locator('#clock-ip-meta')).toHaveText(/^来源：ipify\u3000查询时间：/);
  expect((await hook('publicIpCalls')).some((c) => c.url === CIP)).toBe(false);
  await closeIp();
  // 添加自定义源
  await openIpSettings();
  await page.locator('#clock-ip-add-open').click();
  await page.locator('#clock-ip-add-name').fill('ifconfig');
  await page.locator('#clock-ip-add-url').fill(IFCONFIG);
  await page.locator('#clock-ip-add-ok').click();
  await expect.poll(srcNames).toEqual(['cip.cc', 'ipify', 'ipinfo', 'IPIP', 'ifconfig']);
  await expect(page.locator('#clock-ip-set-err')).toHaveText('');
  await closeSettings();
  await openIp();
  await page.locator('#clock-ip-detail-open').click();
  const card = page.locator('#clock-ip-detail-text .clock-ip-src-card', { hasText: 'ifconfig' });
  await expect(card).toHaveCount(1);
  await expect(card).toContainText('https://ifconfig.me/ip');
  await expect(card.locator('.clock-ip-tag')).toHaveText('成功');
  await expect(card).toContainText('IP：104.28.201.73');
  expect((await hook('publicIpCalls')).find((c) => c.url === IFCONFIG).ua).toBe('curl/8');
  await closeIp();
  await resetIpConfig();
});

test('P7 0.1.107 设置：上移/下移改变主显示优先级；删除；恢复默认；最后一个启用的源不能关也不能删，提示「至少保留一个探测源」', async () => {
  await resetIpConfig();
  await hook('setPublicIpMock', { [CIP]: CIP_SAMPLE, [IPIFY]: '1.1.1.1', [IPINFO]: '{"ip":"2.2.2.2"}', [IPIP]: '当前 IP：3.3.3.3' });
  await openIpSettings();
  const err = page.locator('#clock-ip-set-err');
  // 上移 / 下移
  await srcRow(3).getByLabel('上移').click();
  await expect.poll(srcNames).toEqual(['cip.cc', 'ipify', 'IPIP', 'ipinfo']);
  await srcRow(0).getByLabel('下移').click();
  await expect.poll(srcNames).toEqual(['ipify', 'cip.cc', 'IPIP', 'ipinfo']);
  expect((await ipConfig()).sources.map((s) => s.name)).toEqual(['ipify', 'cip.cc', 'IPIP', 'ipinfo']);
  await closeSettings();
  await openIp();
  await expect(page.locator('#clock-ip-value')).toHaveText('IP：1.1.1.1');
  await expect(page.locator('#clock-ip-meta')).toContainText('来源：ipify');
  await closeIp();
  // 删除后列表更新
  await openIpSettings();
  await srcRow(0).getByLabel('删除').click();
  await expect.poll(srcNames).toEqual(['cip.cc', 'IPIP', 'ipinfo']);
  // 只留一个启用的源，其余关掉
  await srcRow(0).locator('.clock-ip-src-on').uncheck();
  await expect.poll(async () => (await ipConfig()).sources[0].enabled).toBe(false);
  await srcRow(1).locator('.clock-ip-src-on').uncheck();
  await expect.poll(async () => (await ipConfig()).sources[1].enabled).toBe(false);
  // 最后一个启用的源：关不掉
  await srcRow(2).locator('.clock-ip-src-on').click();
  await expect(err).toHaveText('至少保留一个探测源');
  await expect(srcRow(2).locator('.clock-ip-src-on')).toBeChecked();
  expect((await ipConfig()).sources[2].enabled).toBe(true);
  // 也删不掉
  await srcRow(2).getByLabel('删除').click();
  await expect(err).toHaveText('至少保留一个探测源');
  expect(await srcNames()).toEqual(['cip.cc', 'IPIP', 'ipinfo']);
  expect((await ipConfig()).sources.length).toBe(3);
  // 恢复默认
  await page.locator('#clock-ip-reset').click();
  await expect.poll(srcNames).toEqual(['cip.cc', 'ipify', 'ipinfo', 'IPIP']);
  await expect(err).toHaveText('');
  expect((await ipConfig()).sources.every((s) => s.enabled)).toBe(true);
  await closeSettings();
  await hook('setPublicIpMock', null);
  await hook('setNow', '2026-11-21T13:24:00');
  await resetIpConfig();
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

// 0.1.109 W1：底栏常驻；城市 2 个 / 8 个两种情况，列表滚动区止于底栏顶边，滚到底最后一行完整可见。
// CI（GitHub macOS）上没有 /workspace，默认写到仓库里的 e2e/screenshots/ 子目录。
const SHOTS_0109 = process.env.LANLI_SHOTS_0109 || path.join(SHOTS, '0109');
const EXTRA_ZONES = [
  ['Europe/London', '伦敦'],
  ['Europe/Paris', '巴黎'],
  ['Asia/Shanghai', '上海'],
  ['Australia/Sydney', '悉尼'],
  ['Asia/Dubai', '迪拜'],
  ['America/Los_Angeles', '洛杉矶'],
  ['Asia/Singapore', '新加坡'],
  ['Europe/Berlin', '柏林']
];

async function clockLayout() {
  return page.evaluate(() => {
    const card = document.querySelector('.world-clock-card').getBoundingClientRect();
    const listEl = document.getElementById('clock-list');
    const list = listEl.getBoundingClientRect();
    const bar = document.getElementById('clock-toolbar').getBoundingClientRect();
    const entries = [...listEl.querySelectorAll('.clock-entry')];
    const last = entries.at(-1).getBoundingClientRect();
    // 列表可视底边（扣掉下边框，滚动条也在这一区域内）
    const visibleBottom = list.top + listEl.clientTop + listEl.clientHeight;
    const hit = document.elementFromPoint(last.left + last.width / 2, last.bottom - 2);
    return {
      count: entries.length,
      cardTop: card.top,
      cardBottom: card.bottom,
      cardHeight: card.height,
      listBottom: list.bottom,
      visibleBottom,
      scrollable: listEl.scrollHeight > listEl.clientHeight + 1,
      atEnd: Math.abs(listEl.scrollTop + listEl.clientHeight - listEl.scrollHeight) <= 1,
      barTop: bar.top,
      barBottom: bar.bottom,
      barHeight: bar.height,
      lastBottom: last.bottom,
      lastHitInList: !!(hit && listEl.contains(hit))
    };
  });
}

async function shootCard(name) {
  fs.mkdirSync(SHOTS_0109, { recursive: true });
  await page.screenshot({ path: path.join(SHOTS_0109, name) });
}

test('W1 0.1.109 城市 2 个 / 8 个：底栏常驻且不遮挡列表，8 个滚到底最后一行完整可见（深浅色）', async () => {
  test.setTimeout(60000);
  await showUnpinned();
  await hook('setNow', '2026-11-21T13:24:00');
  const keep = ['America/New_York', 'Asia/Tokyo'];
  const before = (await page.evaluate(() => window.lanli.getState())).clocks.items;
  const removed = before.filter((c) => !keep.includes(c.id));
  const temp = [];
  try {
    for (const c of removed) await page.evaluate((id) => window.lanli.removeClock({ id }), c.id);
    await page.evaluate(() => refreshState());
    await leaveCard();

    // 2 个城市：无滚动条，底栏贴卡片底部
    for (const scheme of ['light', 'dark']) {
      await page.emulateMedia({ colorScheme: scheme });
      await page.waitForTimeout(150);
      const two = await clockLayout();
      expect(two.count).toBe(2);
      expect(two.scrollable).toBe(false);
      expect(two.barHeight).toBeCloseTo(24, 0);
      expect(two.listBottom).toBeLessThanOrEqual(two.barTop + 0.5);
      expect(two.lastBottom).toBeLessThanOrEqual(two.barTop + 0.5);
      expect(two.cardBottom - two.barBottom).toBeLessThanOrEqual(2);
      expect((await cardOpacity()).toolbar).toBe(1);
      await shootCard(`0109-cities2-${scheme}.png`);
    }

    // 8 个城市：列表内部滚动，滚到底最后一行底边 ≤ 列表可视底边 ≤ 工具条顶边
    const now = (await page.evaluate(() => window.lanli.getState())).clocks.items.map((c) => c.id);
    for (const [id, label] of EXTRA_ZONES) {
      if (now.length + temp.length >= 8) break;
      if (now.includes(id)) continue;
      await page.evaluate((payload) => window.lanli.addClock(payload), { id, label });
      temp.push(id);
    }
    await page.evaluate(() => refreshState());
    await page.emulateMedia({ colorScheme: 'light' });
    await leaveCard();
    const top8 = await clockLayout();
    expect(top8.count).toBe(8);
    expect(top8.scrollable).toBe(true);
    for (const scheme of ['light', 'dark']) {
      await page.emulateMedia({ colorScheme: scheme });
      await page.evaluate(() => {
        const el = document.getElementById('clock-list');
        el.scrollTop = el.scrollHeight;
      });
      await page.waitForTimeout(150);
      const eight = await clockLayout();
      expect(eight.atEnd).toBe(true);
      expect(eight.barHeight).toBeCloseTo(24, 0);
      expect(eight.lastBottom).toBeLessThanOrEqual(eight.visibleBottom + 0.5);
      expect(eight.visibleBottom).toBeLessThanOrEqual(eight.barTop + 0.5);
      expect(eight.listBottom).toBeLessThanOrEqual(eight.barTop + 0.5);
      expect(eight.lastHitInList).toBe(true);
      expect(eight.cardBottom - eight.barBottom).toBeLessThanOrEqual(2);
      expect((await cardOpacity()).toolbar).toBe(1);
      await shootCard(`0109-cities8-scrolled-${scheme}.png`);
    }
  } finally {
    await page.emulateMedia({ colorScheme: null }).catch(() => {});
    for (const id of temp) await page.evaluate((x) => window.lanli.removeClock({ id: x }), id).catch(() => {});
    for (const c of removed) {
      await page.evaluate((payload) => window.lanli.addClock(payload), { id: c.id, label: c.label }).catch(() => {});
    }
    await page.evaluate(() => refreshState()).catch(() => {});
  }
});

// 0.1.110：探测源移到独立面板；编辑世界时钟只管城市；滚动条平时隐藏。
const SHOTS_0110 = process.env.LANLI_SHOTS_0111 || process.env.LANLI_SHOTS_0110 || path.join(SHOTS, '0111');

async function box(selector) {
  return page.locator(selector).boundingBox();
}

async function shoot0110(name) {
  fs.mkdirSync(SHOTS_0110, { recursive: true });
  for (const scheme of ['light', 'dark']) {
    await page.emulateMedia({ colorScheme: scheme });
    await page.waitForTimeout(150);
    await page.screenshot({ path: path.join(SHOTS_0110, `0111-${name}-${scheme}.png`) });
  }
  await page.emulateMedia({ colorScheme: null });
}

// 把城市调成正好 n 个（保留纽约、东京），返回恢复函数。
async function useCities(n) {
  const keep = ['America/New_York', 'Asia/Tokyo'];
  const before = (await page.evaluate(() => window.lanli.getState())).clocks.items;
  const removed = before.filter((c) => !keep.includes(c.id));
  const temp = [];
  for (const c of removed) await page.evaluate((id) => window.lanli.removeClock({ id }), c.id);
  const now = (await page.evaluate(() => window.lanli.getState())).clocks.items.map((c) => c.id);
  for (const [id, label] of EXTRA_ZONES) {
    if (now.length + temp.length >= n) break;
    if (now.includes(id)) continue;
    await page.evaluate((payload) => window.lanli.addClock(payload), { id, label });
    temp.push(id);
  }
  await page.evaluate(() => refreshState());
  return async () => {
    await page.emulateMedia({ colorScheme: null }).catch(() => {});
    for (const id of temp) await page.evaluate((x) => window.lanli.removeClock({ id: x }), id).catch(() => {});
    for (const c of removed) {
      await page.evaluate((payload) => window.lanli.addClock(payload), { id: c.id, label: c.label }).catch(() => {});
    }
    await page.evaluate(() => refreshState()).catch(() => {});
  };
}

function wholeRows(listSel, rowSel) {
  return page.evaluate(({ listSel, rowSel }) => {
    const el = document.querySelector(listSel);
    const r = el.getBoundingClientRect();
    const top = r.top + el.clientTop;
    const bottom = top + el.clientHeight;
    const rows = [...el.querySelectorAll(rowSel)].map((x) => x.getBoundingClientRect());
    const whole = rows.filter((x) => x.top >= top - 0.5 && x.bottom <= bottom + 0.5).length;
    return { whole, total: rows.length, height: el.clientHeight, sheetBottom: el.closest('.picker-sheet').getBoundingClientRect().bottom, bottom: r.bottom };
  }, { listSel, rowSel });
}

test('E1 0.1.111 主窗口「编辑 ›」：只管城市，没有探测源入口；6 个城市搜索时结果至少 4 整行、已添加城市至少 3 整行、可滚到最后一个', async () => {
  test.setTimeout(60000);
  await showUnpinned();
  const restore = await useCities(6);
  try {
    await page.locator('.world-clock-card').hover();
    await page.locator('#clock-edit').click();
    await expect(page.locator('#clock-picker')).toBeVisible();
    await expect(page.locator('#clock-picker #clock-ip-settings')).toHaveCount(0);
    await expect(page.locator('#clock-ip-src-open')).toHaveCount(0);
    await expect(page.locator('#clock-ip-picker')).toHaveCount(0);
    await expect(page.locator('#clock-picker')).not.toContainText('探测源');
    await page.fill('#clock-search', 'a');
    await expect(page.locator('#clock-search-results .picker-item').first()).toBeVisible();
    await page.mouse.move(4, 4);
    await page.waitForTimeout(200);
    const added = await wholeRows('#clock-added-list', '.clock-edit-row');
    expect(added.total).toBe(6);
    expect(added.whole).toBeGreaterThanOrEqual(3);
    const results = await wholeRows('#clock-search-results', '.picker-item');
    expect(results.whole).toBeGreaterThanOrEqual(4);
    expect(added.bottom).toBeLessThanOrEqual(added.sheetBottom + 0.5);
    await shoot0110('edit-6cities-searching');
    // 已添加城市滚到底：最后一个整行可见
    await page.evaluate(() => { const el = document.getElementById('clock-added-list'); el.scrollTop = el.scrollHeight; });
    await page.waitForTimeout(100);
    const end = await page.evaluate(() => {
      const el = document.getElementById('clock-added-list');
      const r = el.getBoundingClientRect();
      const last = [...el.querySelectorAll('.clock-edit-row')].at(-1).getBoundingClientRect();
      return { lastBottom: last.bottom, bottom: r.top + el.clientTop + el.clientHeight, lastTop: last.top, top: r.top };
    });
    expect(end.lastBottom).toBeLessThanOrEqual(end.bottom + 0.5);
    expect(end.lastTop).toBeGreaterThanOrEqual(end.top - 0.5);
  } finally {
    await page.locator('#clock-picker-close').click().catch(() => {});
    await restore();
  }
});

test('E2 0.1.111 设置 › 世界时钟：卡片 1「编辑世界时钟」无探测源入口、结果至少 4 整行；卡片 2「公网 IP 探测源」直接列出 4 个默认源，添加表单默认收起，恢复默认可见；整页滚动', async () => {
  test.setTimeout(60000);
  await resetIpConfig();
  await showUnpinned();
  const restore = await useCities(6);
  try {
    await page.evaluate(() => openSettingsView('clocks'));
    const pageEl = page.locator('#settings-page-clocks');
    await expect(pageEl).toBeVisible();
    await expect(page.locator('.settings-scroll #settings-page-clocks')).toHaveCount(1);
    await expect(page.locator('#settings-page-clocks #clock-picker .picker-title')).toHaveText('编辑世界时钟');
    await expect(page.locator('#clock-picker')).not.toContainText('探测源');
    await expect(page.locator('#clock-ip-settings.settings-card')).toBeVisible();
    await expect(page.locator('#clock-ip-settings-title')).toHaveText('公网 IP 探测源');
    await expect.poll(srcNames).toEqual(['cip.cc', 'ipify', 'ipinfo', 'IPIP']);
    for (let i = 0; i < 4; i += 1) {
      await expect(srcRow(i).locator('.clock-ip-src-on')).toBeVisible();
      await expect(srcRow(i).getByLabel('上移')).toHaveCount(1);
      await expect(srcRow(i).getByLabel('下移')).toHaveCount(1);
      await expect(srcRow(i).getByLabel('删除')).toHaveCount(1);
    }
    // 卡片顺序：编辑世界时钟在上，探测源紧跟其下；二者同宽
    const order = await page.evaluate(() => {
      const a = document.querySelector('#settings-page-clocks #clock-picker .picker-sheet').getBoundingClientRect();
      const b = document.getElementById('clock-ip-settings').getBoundingClientRect();
      return { below: b.top >= a.bottom - 0.5 && b.top - a.bottom <= 20, sameWidth: Math.abs(a.width - b.width) <= 1 };
    });
    expect(order).toEqual({ below: true, sameWidth: true });
    // 搜索：结果至少 4 整行，最后一行不被切
    await page.fill('#clock-search', 'a');
    await expect(page.locator('#clock-search-results .picker-item').first()).toBeVisible();
    await page.waitForTimeout(150);
    const results = await wholeRows('#clock-search-results', '.picker-item');
    expect(results.whole).toBeGreaterThanOrEqual(4);
    const clip = await page.evaluate(() => {
      const el = document.getElementById('clock-search-results');
      const r = el.getBoundingClientRect();
      return [...el.querySelectorAll('.picker-item')].map((x) => x.getBoundingClientRect())
        .filter((x) => x.top < r.bottom - 0.5 && x.bottom > r.top + 0.5).every((x) => x.bottom <= r.bottom + 0.5 && x.top >= r.top - 0.5);
    });
    expect(clip).toBe(true);
    await page.evaluate(() => { document.querySelector('.settings-scroll').scrollTop = 0; });
    await page.mouse.move(6, 420);
    await page.waitForTimeout(1100);
    await shoot0110('settings-clocks-top');
    await page.evaluate(() => document.getElementById('clock-search-results').scrollIntoView({ block: 'end' }));
    await page.waitForTimeout(1100);
    await shoot0110('settings-clocks-searching');
    // 向下滚动看到完整的探测源卡片
    await page.evaluate(() => document.getElementById('clock-ip-settings').scrollIntoView({ block: 'end' }));
    await page.waitForTimeout(100);
    const full = await page.evaluate(() => {
      const sc = document.querySelector('.settings-scroll').getBoundingClientRect();
      const c = document.getElementById('clock-ip-settings').getBoundingClientRect();
      const reset = document.getElementById('clock-ip-reset').getBoundingClientRect();
      return { scrolled: document.querySelector('.settings-scroll').scrollTop > 0, inView: c.top >= sc.top - 0.5 && c.bottom <= sc.bottom + 0.5, reset: reset.bottom <= sc.bottom + 0.5 && reset.height > 0 };
    });
    expect(full).toEqual({ scrolled: true, inView: true, reset: true });
    await expect(page.locator('#clock-ip-add')).toBeHidden();
    await expect(page.locator('#clock-ip-add-open')).toBeVisible();
    await page.waitForTimeout(1100);
    await shoot0110('settings-clocks-probe-card');
    await page.locator('#clock-ip-add-open').click();
    await expect(page.locator('#clock-ip-add')).toBeVisible();
    await expect(page.locator('#clock-ip-add-open')).toBeHidden();
    await expect(page.locator('#clock-ip-add button')).toHaveText(['添加', '取消']);
    await page.evaluate(() => document.getElementById('clock-ip-settings').scrollIntoView({ block: 'end' }));
    await page.mouse.move(6, 420);
    await page.waitForTimeout(1100);
    await shoot0110('settings-clocks-probe-adding');
    await page.locator('#clock-ip-add-cancel').click();
    await expect(page.locator('#clock-ip-add')).toBeHidden();
    await expect(page.locator('#clock-ip-add-open')).toBeVisible();
    expect((await ipConfig()).sources.length).toBe(4);
    await expect(page.locator('#clock-ip-reset')).toHaveText('恢复默认');
    // 离开设置后主窗口「编辑 ›」弹框照常
    await page.evaluate(() => closeSettingsView());
    await page.locator('.world-clock-card').hover();
    await page.locator('#clock-edit').click();
    await expect(page.locator('#clock-picker')).toBeVisible();
    await expect(page.locator('#clock-picker .picker-close')).toBeVisible();
    await expect(page.locator('#clock-ip-settings')).toBeHidden();
    await page.locator('#clock-picker-close').click();
    await expect(page.locator('#clock-picker')).toBeHidden();
  } finally {
    await page.evaluate(() => { if (!document.getElementById('settings-view').hidden) closeSettingsView(); }).catch(() => {});
    await restore();
  }
});

test('H1 0.1.110 世界时钟卡片 5 个城市：鼠标不在列表上看不到滚动条，悬停才出现，滚轮仍能滚到最后一个；工具条常驻', async () => {
  test.setTimeout(60000);
  await showUnpinned();
  const restore = await useCities(5);
  try {
    await page.mouse.move(6, 220);
    await page.waitForTimeout(800);
    const lay = await clockLayout();
    expect(lay.count).toBe(5);
    expect(lay.scrollable).toBe(true);
    expect((await cardOpacity()).toolbar).toBe(1);
    // 滚动条那 4px：鼠标移开时与强制透明一样；悬停时不一样
    const clip = await page.evaluate(() => {
      const el = document.getElementById('clock-list');
      const r = el.getBoundingClientRect();
      return { x: Math.floor(r.left + el.clientLeft + el.clientWidth), y: Math.ceil(r.top) + 2, width: 4, height: Math.floor(el.clientHeight) - 4 };
    });
    const away = await page.screenshot({ clip });
    // CSP 不许内联 <style>，用 CSSOM 临时插一条规则：强制滑块透明，作为「没有滚动条」的基准。
    await page.evaluate(() => { const sh = [...document.styleSheets].find((x) => x.href && x.href.includes('calendar.css')); sh.insertRule('.clock-list::-webkit-scrollbar-thumb{background:transparent !important}', sh.cssRules.length); });
    await page.waitForTimeout(100);
    const blank = await page.screenshot({ clip });
    await page.evaluate(() => { const sh = [...document.styleSheets].find((x) => x.href && x.href.includes('calendar.css')); sh.deleteRule(sh.cssRules.length - 1); });
    expect(away.equals(blank)).toBe(true);
    await shoot0110('card-5cities-pointer-away');
    await page.locator('#clock-list').hover();
    await page.waitForTimeout(200);
    const hover = await page.screenshot({ clip });
    expect(hover.equals(blank)).toBe(false);
    // 滚轮滚到底，最后一行整行可见
    await page.mouse.wheel(0, 600);
    await expect.poll(async () => (await clockLayout()).atEnd).toBe(true);
    expect(await page.evaluate(() => document.getElementById('clock-list').classList.contains('is-scrolling'))).toBe(true);
    await expect.poll(() => page.evaluate(() => document.getElementById('clock-list').classList.contains('is-scrolling')), { timeout: 2000 }).toBe(false);
    const end = await clockLayout();
    expect(end.lastBottom).toBeLessThanOrEqual(end.visibleBottom + 0.5);
    expect(end.visibleBottom).toBeLessThanOrEqual(end.barTop + 0.5);
    expect((await cardOpacity()).toolbar).toBe(1);
    await shoot0110('card-5cities-hover');
    // 全局规则：设置页、收纳页鼠标不在滚动区上也看不到滚动条（走查截图）
    await page.evaluate(() => openSettingsView('llm'));
    await page.waitForTimeout(200);
    await page.mouse.move(6, 420);
    await shoot0110('settings-llm-pointer-away');
    await page.evaluate(() => { const el = document.querySelector('.settings-content'); el.scrollTop = el.scrollHeight; });
    await page.waitForTimeout(1300);
    expect(await page.evaluate(() => document.querySelector('.settings-content').classList.contains('is-scrolling'))).toBe(false);
    await page.evaluate(() => closeSettingsView());
    await page.evaluate(() => openInboxView());
    await page.waitForTimeout(300);
    await page.mouse.move(6, 420);
    await shoot0110('inbox-pointer-away');
    await page.evaluate(() => closeInboxView());
  } finally {
    await page.evaluate(() => { document.getElementById('clock-list').scrollTop = 0; }).catch(() => {});
    await restore();
  }
});
