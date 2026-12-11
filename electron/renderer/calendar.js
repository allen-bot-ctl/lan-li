'use strict';

const api = window.lanli;
let inboxDateLinkEnabled = true;

const MIN_YEAR = 1900;
const MAX_YEAR = 2100;

const monthTitle = document.getElementById('month-title');
const yearSelect = document.getElementById('year-select');
const lunarSubtitle = document.getElementById('lunar-subtitle');
const prevMonth = document.getElementById('prev-month');
const nextMonth = document.getElementById('next-month');
const todayButton = document.getElementById('today-button');
const settingsButton = document.getElementById('settings-button');
const pinButton = document.getElementById('pin-button');
const iconTooltip = document.getElementById('icon-tooltip');
const pinIconPin = pinButton.querySelector('.pin-icon-pin');
const pinIconClose = pinButton.querySelector('.pin-icon-close');
const grid = document.getElementById('grid');
const almanacCard = document.getElementById('almanac-card');
const almanacStyleName = document.getElementById('almanac-style-name');
const almanacCustomize = document.getElementById('almanac-customize');
const almanacFocusYi = document.getElementById('almanac-focus-yi');
const almanacFocusJi = document.getElementById('almanac-focus-ji');
const almanacQuote = document.getElementById('almanac-quote');
const almanacRedraw = document.getElementById('almanac-redraw');
let drawnQuote = null;
let drawnFor = '';
const clockList = document.getElementById('clock-list');
const clockEmpty = document.getElementById('clock-empty');
const clockEdit = document.getElementById('clock-edit');
const clockConvert = document.getElementById('clock-convert');
const clockConvertOverlay = document.getElementById('clock-convert-overlay');
const clockConvertInput = document.getElementById('clock-convert-input');
const clockConvertSource = document.getElementById('clock-convert-source');
const clockConvertTarget = document.getElementById('clock-convert-target');
const clockConvertResult = document.getElementById('clock-convert-result');
const clockConvertClose = document.getElementById('clock-convert-close');
const clockConvertSubmit = document.getElementById('clock-convert-submit');
const clockStamp = document.getElementById('clock-stamp');
const clockStampOverlay = document.getElementById('clock-stamp-overlay');
const clockStampZone = document.getElementById('clock-stamp-zone');
const clockStampInput = document.getElementById('clock-stamp-input');
const clockStampResult = document.getElementById('clock-stamp-result');
const clockPicker = document.getElementById('clock-picker');
const clockSearch = document.getElementById('clock-search');
const clockSearchResults = document.getElementById('clock-search-results');
const clockPickerClose = document.getElementById('clock-picker-close');
const clockAddedList = document.getElementById('clock-added-list');
const weatherCard = document.getElementById('weather-card');
const weatherEmoji = document.getElementById('weather-emoji');
const weatherTemp = document.getElementById('weather-temp');
const weatherRange = document.getElementById('weather-range');
const weatherCity = document.getElementById('weather-city');
const appVersion = document.getElementById('app-version');
const checkUpdate = document.getElementById('check-update');
const weatherPicker = document.getElementById('weather-picker');
const weatherSearch = document.getElementById('weather-search');
const weatherPickerClose = document.getElementById('weather-picker-close');
const weatherList = document.getElementById('weather-list');
const almanacPicker = document.getElementById('almanac-picker');
const almanacPickerClose = document.getElementById('almanac-picker-close');
const almanacStyleList = document.getElementById('almanac-style-list');

const appBody = document.querySelector('.app-body');
const settingsView = document.getElementById('settings-view');
const settingsBack = document.getElementById('settings-back');
const settingsTabs = document.querySelectorAll('.settings-tab');
const settingsPageUi = document.getElementById('settings-page-ui');
const settingsPageUpdate = document.getElementById('settings-page-update');
const settingsPageTags = document.getElementById('settings-page-tags');
const settingOpenAtLogin = document.getElementById('setting-open-at-login');
const settingShowDate = document.getElementById('setting-show-date');
const settingCompactClock = document.getElementById('setting-compact-clock');
const settingInboxDateLink = document.getElementById('setting-inbox-date-link');
let inboxDateLinkWrite = 0;
const settingCaptureHint = document.getElementById('setting-capture-hint');
const settingsVersion = document.getElementById('settings-version');
const settingsPageTitle = document.getElementById('settings-page-title');
const weatherRetry = document.getElementById('weather-retry');
const settingsCheckUpdate = document.getElementById('settings-check-update');

let settingsTab = null;

let state = null;
let lastAlmanac = null;
let yearOptionsBuilt = false;
let clocks = null;
let searchToken = 0;
let searchTimer = null;
let weatherToken = 0;
let weatherSearchToken = 0;
let weatherSearchTimer = null;
let weatherQuickCities = null;
let weatherQuickToken = 0;
let almanacStylesToken = 0;
let pendingNotice = null;
let pinned = false;
let iconTooltipTimer = null;
// 指针是否已在窗口内：格子重建时 Chromium 会重复派发 mouseenter，只在真正进入时重取状态。
let pointerInside = false;
// 0.1.30：黄历跟随选中日期。selectedKey 为 null 表示跟随今天。
let selectedKey = null;
let selectedAlmanac = null;
let todayAlmanac = null;
let lastOpenSeq = null;
let selectToken = 0;

function cellKey(cell) {
  return `${cell.year}-${String(cell.month).padStart(2, '0')}-${String(cell.day).padStart(2, '0')}`;
}

function clearSelection() {
  selectedKey = null;
  selectedAlmanac = null;
  selectToken += 1;
}

function isTodayAlmanac(almanac) {
  return !todayAlmanac || !almanac.dateKey || almanac.dateKey === todayAlmanac.dateKey;
}

// 卡片与详情显示选中那天；没有选中（或选中的那天已成为今天）时显示今天。
function showAlmanac() {
  if (selectedKey && todayAlmanac && selectedKey === todayAlmanac.dateKey) clearSelection();
  renderAlmanac(selectedKey && selectedAlmanac ? selectedAlmanac : todayAlmanac);
}

function daysInMonth(year, month) {
  return new Date(year, month, 0).getDate();
}

function buildYearOptions() {
  if (yearOptionsBuilt) return;
  for (let year = MIN_YEAR; year <= MAX_YEAR; year += 1) {
    const option = document.createElement('option');
    option.value = String(year);
    option.textContent = String(year);
    yearSelect.append(option);
  }
  yearOptionsBuilt = true;
}

function renderAlmanac(almanac) {
  if (!almanac) return;
  lastAlmanac = almanac;
  almanacStyleName.textContent = isTodayAlmanac(almanac)
    ? almanac.styleName
    : `${almanac.styleName.replace('黄历', '')} · ${almanac.lunarDayText}`;
  almanacCard.classList.toggle('is-dated', !isTodayAlmanac(almanac));
  almanacStyleName.title = `公历${almanac.solarText}`;

  // CSSOM custom properties are the only per-style colours; inline style
  // attributes stay forbidden by the CSP.
  if (almanac.styleId === 'lunar') {
    almanacCard.style.removeProperty('--almanac-accent-light');
    almanacCard.style.removeProperty('--almanac-accent-dark');
  } else {
    almanacCard.style.setProperty('--almanac-accent-light', almanac.accentLight);
    almanacCard.style.setProperty('--almanac-accent-dark', almanac.accentDark);
  }

  almanacFocusYi.textContent = almanac.focusYi.text;
  almanacFocusYi.title = almanac.focusYi.title;
  almanacFocusJi.textContent = almanac.focusJi.text;
  almanacFocusJi.title = almanac.focusJi.title;
  const drawKey = `${almanac.dateKey}|${almanac.styleId}`;
  if (drawKey !== drawnFor) {
    drawnQuote = null;
    drawnFor = drawKey;
  }
  renderQuote(almanacQuote, drawnQuote || almanac.quote);
}

// 0.1.35：签语有空格就在空格处断成两行（两段各自不换行）；没有空格交给
// CSS text-wrap: balance。textContent 仍等于原签语。
function renderQuote(el, text) {
  const t = String(text || '');
  const i = t.indexOf(' ');
  if (i > 0 && i < t.length - 1) {
    const line = (value) => {
      const span = document.createElement('span');
      span.className = 'q-line';
      span.textContent = value;
      return span;
    };
    el.replaceChildren(line(t.slice(0, i)), document.createTextNode(' '), line(t.slice(i + 1)));
    return;
  }
  el.textContent = t;
}

function renderClockList(snapshot) {
  if (!snapshot) return;
  clocks = snapshot;

  const items = Array.isArray(snapshot.items) ? snapshot.items : [];
  clockEmpty.hidden = items.length > 0;
  clockList.replaceChildren();

  for (const item of items) {
    const row = document.createElement('div');
    row.className = 'clock-entry';

    const main = document.createElement('div');
    main.className = 'clock-entry-main';

    const name = document.createElement('div');
    name.className = 'clock-entry-name';

    const label = document.createElement('span');
    label.className = 'clock-entry-label';
    label.textContent = item.label;
    label.title = `${item.label}（${item.id}）`;
    name.append(label);

    if (item.isMenuBar) {
      const tag = document.createElement('span');
      tag.className = 'menu-bar-tag';
      tag.textContent = '菜单栏';
      name.append(tag);
    }

    const sub = document.createElement('span');
    sub.className = 'clock-entry-sub' + (item.isLocal ? ' is-current-zone' : '');
    sub.textContent = item.relativeText || '';

    const time = document.createElement('span');
    time.className = 'clock-entry-time';
    time.textContent = item.time || '--:--';

    main.append(name, sub);
    row.append(main, time);
    clockList.append(row);
  }
}

function renderClockEditor(snapshot) {
  const source = snapshot || clocks;
  const items = source && Array.isArray(source.items) ? source.items : [];
  clockAddedList.replaceChildren();

  if (items.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'picker-empty';
    empty.textContent = '还没有添加城市';
    clockAddedList.append(empty);
    return;
  }

  for (const item of items) {
    const row = document.createElement('div');
    row.className = 'clock-edit-row';

    const main = document.createElement('div');
    main.className = 'clock-edit-main';

    const name = document.createElement('span');
    name.className = 'clock-edit-name';
    name.textContent = item.label;
    main.append(name);

    if (item.isMenuBar) {
      const tag = document.createElement('span');
      tag.className = 'menu-bar-tag';
      tag.textContent = '菜单栏';
      main.append(tag);
    }

    const actions = document.createElement('div');
    actions.className = 'clock-edit-actions';

    const pin = document.createElement('button');
    pin.type = 'button';
    pin.className = 'clock-edit-action';
    pin.textContent = '设为菜单栏';
    pin.disabled = Boolean(item.isMenuBar);
    pin.addEventListener('click', () => {
      if (pin.disabled) return;
      api.setMenuBarClock({ id: item.id }).then(handleClockSnapshot).catch(() => {
        refreshState();
      });
    });

    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'clock-edit-action';
    remove.textContent = '移除';
    remove.addEventListener('click', () => {
      api.removeClock({ id: item.id }).then(handleClockSnapshot).catch(() => {
        refreshState();
      });
    });

    actions.append(pin, remove);
    row.append(main, actions);
    clockAddedList.append(row);
  }
}

function handleClockSnapshot(snapshot) {
  renderClockList(snapshot);
  if (!clockPicker.hidden) {
    renderClockEditor(snapshot);
    runClockSearchNow();
  }
}

function clearSearchTimer() {
  if (searchTimer) {
    clearTimeout(searchTimer);
    searchTimer = null;
  }
}

function renderSearchResults(rows) {
  clockSearchResults.replaceChildren();

  const available = Array.isArray(rows)
    ? rows.filter((row) => row && !row.added)
    : [];

  if (available.length === 0) {
    if (clockSearch.value.trim() === '') return;
    const empty = document.createElement('div');
    empty.className = 'picker-empty';
    empty.textContent = '没有匹配的时区';
    clockSearchResults.append(empty);
    return;
  }

  for (const row of available) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'picker-item';
    button.setAttribute('role', 'option');

    const name = document.createElement('span');
    name.className = 'picker-name';
    name.textContent = row.label;

    const meta = document.createElement('span');
    meta.className = 'picker-zone';
    meta.textContent = row.id;

    button.append(name, meta);
    button.addEventListener('click', () => {
      api.addClock({ id: row.id, label: row.label }).then(handleClockSnapshot).catch(() => {
        refreshState();
      });
    });
    clockSearchResults.append(button);
  }
  fitEmbeddedClockResults();
}

// N3：设置页里结果列表占满剩余高度，但高度取整到整行，最后一行不被切掉一半。
function fitEmbeddedClockResults() {
  const el = clockSearchResults;
  el.style.removeProperty('height');
  el.style.removeProperty('flex');
  if (!clockPicker.classList.contains('is-embedded') || clockPicker.hidden) return;
  const first = el.querySelector('.picker-item');
  if (!first) return;
  const row = first.getBoundingClientRect().height;
  const cs = getComputedStyle(el);
  const pad = parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom);
  // 按设置页卡片可见高度算，不按被挤压后的自身高度算。
  const sheet = el.closest('.picker-sheet');
  const sr = sheet.getBoundingClientRect();
  const top = el.getBoundingClientRect().top - sr.top - sheet.clientTop + sheet.scrollTop;
  const borders = el.offsetHeight - el.clientHeight;
  // 0.1.110 底部只剩一行「公网 IP 探测源 ›」入口，给它留出位置。
  const entry = document.getElementById('clock-ip-src-open');
  const entryH = entry && entry.offsetParent && getComputedStyle(entry).position !== 'absolute' ? entry.offsetHeight + parseFloat(getComputedStyle(entry).marginTop) : 0;
  const avail = sheet.clientHeight - parseFloat(getComputedStyle(sheet).paddingBottom) - top - borders - pad - entryH;
  if (!(row > 0) || !(avail > row)) return;
  el.style.flex = '0 0 auto';
  el.style.height = `${Math.floor(avail / row) * row + pad}px`;
}

function runClockSearchNow() {
  if (clockPicker.hidden) return;
  const token = searchToken + 1;
  searchToken = token;
  api.searchClocks({ query: clockSearch.value }).then((rows) => {
    if (token === searchToken) renderSearchResults(rows);
  }).catch(() => {
    if (token === searchToken) renderSearchResults([]);
  });
}

function runClockSearch() {
  clearSearchTimer();
  searchTimer = setTimeout(() => {
    searchTimer = null;
    runClockSearchNow();
  }, 60);
}

function openClockEditor() {
  closeWeatherPicker();
  closeAlmanacPicker();
  clearSettingsHighlight();
  clockPicker.hidden = false;
  clockSearch.value = '';
  clockSearchResults.replaceChildren();
  renderClockEditor(clocks);
  runClockSearchNow();
  clockSearch.focus();
}

function closeClockEditor() {
  closeClockIpPicker();
  clockPicker.hidden = true;
  clearSearchTimer();
  searchToken += 1;
  clockSearchResults.replaceChildren();
  clockAddedList.replaceChildren();
}

// 0.1.26：顶栏副标题不再来自「今天」的黄历，而是跟随所显示的月份。
// 主进程按「本月取今天、其他月取 1 号」算好 viewSubtitle 下发，渲染层只写入。
function renderViewSubtitle(subtitle) {
  if (typeof subtitle !== 'string' || subtitle === '') return;
  lunarSubtitle.textContent = subtitle;
}

function renderCells(next) {
  grid.replaceChildren();

  for (const cell of next.cells) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'cell';
    button.setAttribute('role', 'gridcell');
    button.setAttribute(
      'aria-label',
      `${cell.year}年${cell.month}月${cell.day}日 ${cell.secondaryText}`
    );

    if (!cell.inMonth) button.classList.add('is-outside');
    if (cell.inMonth) button.classList.add('in-month');
    if (cell.isWeekend) button.classList.add('is-weekend');
    if (cell.isFestival || cell.isJieQi) button.classList.add('is-festive');
    if (cell.isToday) button.classList.add('is-today');
    if (selectedKey && selectedKey === cellKey(cell) && !cell.isToday) {
      button.classList.add('is-selected');
    }

    const dayText = document.createElement('span');
    dayText.className = 'cell-day';
    dayText.textContent = String(cell.day);

    const secondaryText = document.createElement('span');
    secondaryText.className = 'cell-secondary';
    secondaryText.textContent = cell.secondaryText;

    button.append(dayText, secondaryText);
    // 0.1.44：有收纳的日期在数字下方画灰色 4px 圆点
    button.dataset.day = `${cell.year}-${cell.month}-${cell.day}`;
    if (inboxDateLinkEnabled && inboxDaySet?.has(button.dataset.day)) {
      button.classList.add('has-inbox');
      const dot = document.createElement('span');
      dot.className = 'cell-inbox-dot';
      button.appendChild(dot);
    }
    button.dataset.selected = isCellSelected(cell) ? '1' : '';
    decorateInboxCell(button);
    watchIconTooltip(button);
    // 0.1.55：有圆点且已选中（未选其它日期时今天算已选中）→ 再点打开收纳并按这天筛选
    button.addEventListener('click', () => {
      if (inboxDateLinkEnabled && button.classList.contains('has-inbox') && isCellSelected(cell)) {
        hideIconTooltip();
        openInboxForDay(button.dataset.day);
        return;
      }
      selectCell(cell);
    });

    grid.append(button);
  }
}

function applyState(next) {
  if (!next || !Array.isArray(next.cells)) return;
  state = next;
  if (next.openSeq !== lastOpenSeq) {
    clearSelection();
    lastOpenSeq = next.openSeq;
  }
  if (next.almanac) todayAlmanac = next.almanac;

  buildYearOptions();
  yearSelect.value = String(next.view.year);
  monthTitle.textContent = `${next.view.year}年${next.view.month}月`;
  renderViewSubtitle(next.viewSubtitle);

  renderCells(next);
  showAlmanac();
  renderClockList(next.clocks);
  renderPin(next.pinned);
  if (!clockPicker.hidden) renderClockEditor(next.clocks);
}

function refreshState() {
  return api.getState().then(applyState);
}

function requestView(payload) {
  return api.setView(payload).then(applyState);
}

// 0.1.30：点格子选中那天，灰色格同时翻到那个月；点今天的格子等于回到今天。
function isCellSelected(cell) {
  return selectedKey ? selectedKey === cellKey(cell) : Boolean(cell.isToday);
}

// 0.1.55：有圆点的日期悬停气泡「收纳 N 项」（0.1.56 条→项），已选中加「 · 点击查看」并显示手型。
function decorateInboxCell(button) {
  const has = inboxDateLinkEnabled && button.classList.contains('has-inbox');
  const n = (typeof inboxDayCounts !== 'undefined' && inboxDayCounts[button.dataset.day]) || 0;
  const selected = button.dataset.selected === '1';
  if (has && n > 0) {
    button.dataset.tooltip = selected ? `收纳 ${n} 项 · 点击查看` : `收纳 ${n} 项`;
    button.dataset.tooltipPlace = 'above';
  } else {
    delete button.dataset.tooltip;
    delete button.dataset.tooltipPlace;
  }
  button.classList.toggle('inbox-openable', has && selected);
}

function selectCell(cell) {
  if (cell.isToday) {
    clearSelection();
  } else {
    selectedKey = cellKey(cell);
    selectedAlmanac = null;
    selectToken += 1;
  }
  const token = selectToken;
  const key = selectedKey;
  return Promise.all([
    api.setView({ year: cell.year, month: cell.month, focusY: cell.year, focusM: cell.month, focusD: cell.day }),
    key ? api.getAlmanacForDate(key) : Promise.resolve(null)
  ]).then(([next, almanac]) => {
    if (token !== selectToken) return;
    if (key && !almanac) clearSelection();
    else selectedAlmanac = almanac;
    applyState(next);
  });
}

function shiftMonth(delta) {
  if (!state) return;

  let year = state.view.year;
  let month = state.view.month + delta;
  if (month < 1) {
    month = 12;
    year -= 1;
  } else if (month > 12) {
    month = 1;
    year += 1;
  }

  if (year < MIN_YEAR || year > MAX_YEAR) return;

  const day = Math.min(state.focus.day, daysInMonth(year, month));
  requestView({ year, month, focusY: year, focusM: month, focusD: day });
}

prevMonth.addEventListener('click', () => {
  shiftMonth(-1);
});

nextMonth.addEventListener('click', () => {
  shiftMonth(1);
});

todayButton.addEventListener('click', () => {
  clearSelection();
  api.goToday().then(applyState);
});

yearSelect.addEventListener('change', () => {
  if (!state) return;
  const year = Number(yearSelect.value);
  if (!Number.isInteger(year) || year < MIN_YEAR || year > MAX_YEAR) return;

  const month = state.view.month;
  const day = Math.min(state.focus.day, daysInMonth(year, month));
  requestView({ year, month, focusY: year, focusM: month, focusD: day });
});

function clearSettingsHighlight() {}

const ICON_TOOLTIP_UNPINNED = '钉住窗口，移开鼠标也不隐藏';
const ICON_TOOLTIP_PINNED = '取消钉住并关闭';
const ICON_TOOLTIP_CHECK = '检查更新';

function renderPin(nextPinned) {
  pinned = Boolean(nextPinned);
  pinButton.setAttribute('aria-label', pinned ? ICON_TOOLTIP_PINNED : '钉住窗口');
  pinButton.setAttribute('aria-pressed', pinned ? 'true' : 'false');
  // SVG elements do not implement the HTML `hidden` IDL attribute, so the
  // graphic swap has to toggle the content attribute itself.
  pinIconPin.toggleAttribute('hidden', pinned);
  pinIconClose.toggleAttribute('hidden', !pinned);
  pinButton.classList.toggle('is-pinned', pinned);
}

function hideIconTooltip() {
  if (iconTooltipTimer) {
    clearTimeout(iconTooltipTimer);
    iconTooltipTimer = null;
  }
  iconTooltip.hidden = true;
}

// In-page bubble instead of a native title: 500ms hover delay, below the
// hovered icon, right edges aligned, clamped so it never leaves the window.
function showIconTooltip(button) {
  iconTooltip.textContent = button.dataset.tooltip ||
    (button === checkUpdate
      ? ICON_TOOLTIP_CHECK
      : (pinned ? ICON_TOOLTIP_PINNED : ICON_TOOLTIP_UNPINNED));
  iconTooltip.hidden = false;
  const rect = button.getBoundingClientRect();
  const width = iconTooltip.offsetWidth;
  const height = iconTooltip.offsetHeight;

  let left;
  let top;
  if (button.dataset.tooltipPlace === 'left') {
    // 锚在卡片左缘外侧，避免挡到列表里的时钟名称或时刻。
    const host = button.closest('.world-clock-card') || button;
    const hostRect = host.getBoundingClientRect();
    left = hostRect.left - width - 6;
    top = rect.top + (rect.height - height) / 2;
    left = Math.max(4, Math.min(left, window.innerWidth - width - 4));
    top = Math.max(4, Math.min(top, window.innerHeight - height - 4));
  } else {
    left = rect.right - width;
    left = Math.max(4, Math.min(left, window.innerWidth - width - 4));
    top = rect.bottom + 6;
    if (button.dataset.tooltipPlace === 'above' || top + height > window.innerHeight - 4) {
      top = Math.max(4, rect.top - height - 6);
    }
  }

  iconTooltip.style.left = `${Math.round(left)}px`;
  iconTooltip.style.top = `${Math.round(top)}px`;
}

function watchIconTooltip(button) {
  button.addEventListener('mouseenter', () => {
    hideIconTooltip();
    // 0.1.55：日历格子没有 data-tooltip 时不出气泡
    if (button.classList.contains('cell') && !button.dataset.tooltip) return;
    iconTooltipTimer = setTimeout(() => {
      iconTooltipTimer = null;
      if (button.classList.contains('cell') && !button.dataset.tooltip) return;
      showIconTooltip(button);
    }, 500);
  });

  button.addEventListener('mouseleave', hideIconTooltip);
}

watchIconTooltip(pinButton);
watchIconTooltip(checkUpdate);

// 0.1.30：年月标题、翻月按钮、「今天」与黄历卡沿用同一个提示气泡，文字在 data-tooltip。
for (const el of document.querySelectorAll('[data-tooltip]')) watchIconTooltip(el);

pinButton.addEventListener('click', () => {
  hideIconTooltip();
  api.togglePin().then((result) => {
    if (result) renderPin(result.pinned);
  }).catch(() => {});
});

// 0.1.63：⚙ 设置直接进设置页（下拉菜单已去掉）；进入后由主进程按 0.1.62 规则自动钉住。
settingsButton.addEventListener('click', () => { hideIconTooltip(); openSettingsView(); });

function renderVersion(label) {
  const text = typeof label === 'string' ? label : '';
  appVersion.textContent = text;
  appVersion.setAttribute('aria-label', text ? `当前版本 ${text}` : '当前版本');
}

function loadVersion() {
  api.getVersion().then(renderVersion).catch(() => {
    renderVersion('');
  });
}

// The top-bar icon is a second entry to the same main-process check as the
// settings menu; feedback still arrives through update:status. When an update
// is already waiting, the icon re-opens its notice instead of re-checking.
checkUpdate.addEventListener('click', () => {
  hideIconTooltip();
  if (pendingNotice?.mode === 'ready') {
    showUpdateNotice(pendingNotice);
    return;
  }
  api.checkUpdate();
});

function renderWeather(result) {
  const ok = result && result.ok === true &&
    Number.isFinite(result.temperature) &&
    typeof result.city === 'string' && typeof result.weather === 'string';

  if (ok) {
    weatherEmoji.textContent = result.emoji || '🌡️';
    weatherTemp.textContent = `${Math.round(result.temperature)}°`;
    const range = typeof result.rangeText === 'string' ? result.rangeText : '';
    weatherRange.textContent = range;
    weatherRange.hidden = !range;
    weatherCity.textContent = result.city;
    weatherCard.title = `${result.city} · ${result.weather}`;
    weatherCard.classList.remove('is-failed');
    weatherRetry.hidden = true;
    fitWeatherCity();
    return;
  }

  const text = result && typeof result.text === 'string' && result.text.trim()
    ? result.text.trim()
    : '天气暂不可用';
  weatherEmoji.textContent = result && result.emoji ? result.emoji : '🌡️';
  weatherTemp.textContent = '—';
  weatherRange.textContent = '';
  weatherRange.hidden = true;
  // 0.1.35：失败态常显「重试」，并隐藏悬停的「更换 ›」（CSS .is-failed）；
  // N1：失败时文案统一为「天气不可用」、不显示「—」占位温度。
  const failed = !(result && typeof result.text === 'string' && result.text.includes('加载中'));
  const shown = failed ? '天气不可用' : text;
  weatherCity.textContent = shown;
  weatherCard.title = shown;
  weatherCard.classList.remove('is-compact');
  weatherCard.classList.toggle('is-failed', failed);
  weatherRetry.hidden = !failed;
}

// 0.1.36：城市名放不下时先隐藏区间（.is-compact），每次渲染都重新判断。
function fitWeatherCity() {
  weatherCard.classList.remove('is-compact');
  if (weatherRange.hidden) return;
  if (weatherCity.scrollWidth > weatherCity.clientWidth) weatherCard.classList.add('is-compact');
}

function retryWeather(event) {
  event.stopPropagation();
  event.preventDefault();
  weatherCity.textContent = '正在刷新…';
  api.refreshWeather().then((result) => {
    if (result) renderWeather(result);
  }).catch(() => {});
}

weatherRetry.addEventListener('click', retryWeather);
weatherRetry.addEventListener('keydown', (event) => {
  if (event.key === 'Enter' || event.key === ' ') retryWeather(event);
});

function requestWeather() {
  const token = weatherToken + 1;
  weatherToken = token;
  api.getWeather().then((result) => {
    if (token === weatherToken) renderWeather(result);
  }).catch(() => {
    if (token === weatherToken) renderWeather(null);
  });
}

// The main process owns the weather location: a saved city or IP geolocation.
// The renderer only asks for the current result; all network access stays in
// the main process.
function refreshWeather() {
  requestWeather();
}

function weatherRowButton(row) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'picker-item';
  button.setAttribute('role', 'option');

  const name = document.createElement('span');
  name.className = 'picker-name';
  name.textContent = row.label;

  const selected = row.auto
    ? Boolean(weatherQuickCities && weatherQuickCities.manual === false)
    : row.selected === true;
  if (selected) {
    // 0.1.36：选中行仍可点，用底色 + ✓ 表示，不再置灰、不写「已选」。
    button.classList.add('is-selected');
    button.setAttribute('aria-selected', 'true');
    const check = document.createElement('span');
    check.className = 'picker-check';
    check.setAttribute('aria-label', '已选');
    check.textContent = '✓';
    button.append(name, check);
  } else {
    button.append(name);
  }
  button.addEventListener('click', () => {
    const city = row.auto
      ? null
      : {
          name: row.name,
          latitude: row.latitude,
          longitude: row.longitude,
          country: row.country,
          admin1: row.admin1
        };
    const label = row.auto ? '当前位置' : row.name;
    // Close the panel and show progress immediately; the main process saves
    // the city and pushes the refreshed result via weather:update, so this
    // never waits on the network.
    closeWeatherPicker();
    afterPickerChoice('weather');
    renderWeather({ ok: false, text: `${label} · 加载中…` });
    api.setCity(city).catch(() => {
      refreshWeather();
    });
  });
  return button;
}

function renderWeatherPicker(rows) {
  weatherList.replaceChildren();
  weatherList.append(weatherRowButton({ auto: true, label: '自动（按 IP）' }));

  if (weatherSearch.value.trim() === '') {
    const cities = weatherQuickCities && Array.isArray(weatherQuickCities.cities)
      ? weatherQuickCities.cities
      : [];
    if (cities.length === 0) return;

    const section = document.createElement('div');
    section.className = 'picker-section-label';
    section.textContent = '常用城市';
    weatherList.append(section);
    for (const row of cities) {
      weatherList.append(weatherRowButton(row));
    }
    return;
  }

  if (!Array.isArray(rows) || rows.length === 0) return;
  for (const row of rows) {
    weatherList.append(weatherRowButton(row));
  }
}

function loadQuickCities() {
  const token = weatherQuickToken + 1;
  weatherQuickToken = token;
  api.getQuickCities().then((result) => {
    if (token !== weatherQuickToken) return;
    if (weatherSearch.value.trim() !== '') return;
    weatherQuickCities = result && Array.isArray(result.cities) ? result : null;
    renderWeatherPicker([]);
  }).catch(() => {
    if (token !== weatherQuickToken) return;
    weatherQuickCities = null;
    if (weatherSearch.value.trim() === '') renderWeatherPicker([]);
  });
}

function runWeatherSearch() {
  if (weatherSearchTimer) {
    clearTimeout(weatherSearchTimer);
    weatherSearchTimer = null;
  }

  if (weatherSearch.value.trim() === '') {
    weatherSearchToken += 1;
    renderWeatherPicker([]);
    loadQuickCities();
    return;
  }

  weatherSearchTimer = setTimeout(() => {
    weatherSearchTimer = null;
    const token = weatherSearchToken + 1;
    weatherSearchToken = token;
    api.searchCity(weatherSearch.value).then((rows) => {
      if (token === weatherSearchToken) renderWeatherPicker(rows);
    }).catch(() => {
      if (token === weatherSearchToken) renderWeatherPicker([]);
    });
  }, 60);
}

function openWeatherPicker() {
  closeClockEditor();
  closeAlmanacPicker();
  clearSettingsHighlight();
  weatherPicker.hidden = false;
  weatherSearch.value = '';
  weatherQuickCities = null;
  weatherQuickToken += 1;
  runWeatherSearch();
  weatherSearch.focus();
}

function closeWeatherPicker() {
  weatherPicker.hidden = true;
  if (weatherSearchTimer) {
    clearTimeout(weatherSearchTimer);
    weatherSearchTimer = null;
  }
  weatherSearchToken += 1;
  weatherQuickToken += 1;
  weatherQuickCities = null;
  weatherList.replaceChildren();
}

function renderAlmanacStyleRows(rows) {
  almanacStyleList.replaceChildren();
  if (!Array.isArray(rows)) return;

  for (const row of rows) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'picker-item almanac-style-item';
    button.setAttribute('role', 'option');
    button.setAttribute('aria-selected', row.selected ? 'true' : 'false');

    const badge = document.createElement('span');
    badge.className = 'almanac-badge';
    badge.textContent = row.badge;
    badge.style.setProperty('--almanac-badge-light', row.accentLight);
    badge.style.setProperty('--almanac-badge-dark', row.accentDark);

    const info = document.createElement('span');
    info.className = 'almanac-style-info';

    const name = document.createElement('span');
    name.className = 'picker-name';
    name.textContent = row.name;

    const tagline = document.createElement('span');
    tagline.className = 'picker-zone';
    tagline.textContent = row.tagline;

    info.append(name, tagline);
    button.append(badge, info);

    if (row.selected) {
      button.classList.add('is-selected');
      const selected = document.createElement('span');
      selected.className = 'almanac-style-check';
      selected.setAttribute('aria-label', '已选');
      selected.textContent = '✓';
      button.append(selected);
    }

    button.addEventListener('click', () => {
      selectAlmanacStyle(row);
    });
    almanacStyleList.append(button);
  }
}

function loadAlmanacStyles() {
  const token = almanacStylesToken + 1;
  almanacStylesToken = token;
  api.getAlmanacStyles().then((rows) => {
    if (token === almanacStylesToken) renderAlmanacStyleRows(rows);
  }).catch(() => {
    if (token === almanacStylesToken) renderAlmanacStyleRows([]);
  });
}

function selectAlmanacStyle(row) {
  if (!row) return;
  if (row.selected) {
    closeAlmanacPicker();
    return;
  }

  api.setAlmanacStyle(row.id).then((result) => {
    if (!result || result.ok !== true) return;
    todayAlmanac = result.almanac;
    if (selectedKey) {
      const token = selectToken;
      api.getAlmanacForDate(selectedKey).then((almanac) => {
        if (token !== selectToken || !almanac) return;
        selectedAlmanac = almanac;
        showAlmanac();
      }).catch(() => {});
    }
    showAlmanac();
    closeAlmanacPicker();
    afterPickerChoice('almanac');
  }).catch(() => {});
}

function openAlmanacPicker() {
  closeClockEditor();
  closeWeatherPicker();
  clearSettingsHighlight();
  almanacPicker.hidden = false;
  almanacStyleList.replaceChildren();
  loadAlmanacStyles();
}

function closeAlmanacPicker() {
  almanacPicker.hidden = true;
  almanacStylesToken += 1;
  almanacStyleList.replaceChildren();
}

function checkFailedToast(state = 'error') {
  const failed = state === 'download-error' ? ['下载失败', '本次下载未完成，请重试']
    : state === 'prepare-error' ? ['更新未完成', '未能验证或准备更新，请重试']
    : ['检查失败', '网络不通或更新源暂不可用'];
  return {
    type: 'error', title: failed[0], detail: failed[1],
    action: { label: '重试', onClick: () => api.checkUpdate() }
  };
}

function showUpdateNotice(notice) {
  if (!notice || notice.mode !== 'ready') return;
  clearSettingsHighlight();
  pendingNotice = notice;
  checkUpdate.classList.add('has-update');
  showToast({
    type: 'warning',
    title: '新版本已就绪',
    detail: '重启后完成更新',
    action: { label: '立即重启', onClick: () => api.restartToUpdate() },
    sticky: true
  });
}

// Manual check statuses share the toast with update notices. Sticky notices win
// so a pending download/restart prompt is never replaced by a status line.
// N5：升级页「检查更新」下面一行显示上次检查结果；没检查过不显示。
const UPDATE_RESULT_TEXT = {
  'up-to-date': '已是最新',
  error: '检查失败，请稍后再试',
  'download-error': '下载失败，可重试',
  'prepare-error': '更新未完成，可重试',
  ready: '新版本已就绪，重启即可更新'
};

function recordUpdateResult(state, label) {
  const el = document.getElementById('settings-update-result');
  if (!el || !state || state === 'checking' || state === 'downloading') return;
  const text = UPDATE_RESULT_TEXT[state] || label;
  if (!text) return;
  el.textContent = `上次检查：${text}`;
  el.hidden = false;
}

function applyCheckStatus(status) {
  if (!status) return;
  const state = typeof status.state === 'string' ? status.state : '';
  const label = typeof status.label === 'string' ? status.label : '';
  if (status.resetReady === true) {
    pendingNotice = null;
    checkUpdate.classList.remove('has-update');
  }
  // A verified ready notice survives late status messages and re-opened views.
  if (pendingNotice?.mode === 'ready' && state !== 'ready') return;
  recordUpdateResult(state, label);
  if (!state && !label) {
    if (toastState && toastState.type === 'progress') hideToast();
    return;
  }
  if (pendingNotice?.mode === 'ready') return;

  const version = appVersion.textContent.trim();
  if (state === 'checking') {
    showToast({ type: 'progress', title: '正在检查更新…', progressTimeoutMs: 0 });
  } else if (state === 'downloading') {
    showToast({
      type: 'progress',
      progressTimeoutMs: 0,
      title: Number.isFinite(status.percent)
        ? `正在下载新版本 ${Math.round(status.percent)}%`
        : '正在下载新版本'
    });
  } else if (state === 'up-to-date') {
    showToast({ type: 'success', title: version ? `已是最新版本 ${version}` : '已是最新版本' });
  } else if (['error', 'manual', 'download-error', 'prepare-error'].includes(state)) {
    showToast(checkFailedToast(state));
  } else if (state === 'ready') {
    if (toastState?.type === 'progress') hideToast();
  } else {
    showToast({ type: 'info', title: label || '开发态不检查更新' });
  }
}

// 进行中的提示目前只有更新检查/下载，顶栏图标的弧线随之旋转。
onToastChange((kind) => checkUpdate.classList.toggle('is-spinning', kind === 'progress'));
setToastProgressFallback(checkFailedToast);

api.onUpdateNotice(showUpdateNotice);
api.onUpdateStatus(applyCheckStatus);
api.onWeatherUpdate(renderWeather);
api.onPinState((payload) => renderPin(payload && payload.pinned));

clockEdit.addEventListener('click', () => {
  openClockEditor();
});

function optionValue(row) {
  return `${row.id}::${row.label}`;
}

function parseConvertOption(raw) {
  const value = raw || '';
  const sep = value.indexOf('::');
  return {
    id: sep >= 0 ? value.slice(0, sep) : value,
    label: sep >= 0 ? value.slice(sep + 2) : value
  };
}

function findConvertOption(options, id, label) {
  if (!id) return null;
  return options.find((row) => row.id === id && row.label === label)
    || options.find((row) => row.id === id && row.isLocal)
    || options.find((row) => row.id === id)
    || null;
}

function fillConvertSelect(select, options, selected, relabelCurrent) {
  select.replaceChildren();
  for (const row of options) {
    const option = document.createElement('option');
    option.value = optionValue(row);
    option.textContent = relabelCurrent && selected
      && row.id === selected.id && row.label === selected.label
      ? `当前时区（${row.label}）`
      : row.label;
    select.append(option);
  }
  if (selected) select.value = optionValue(selected);
}

function closeClockConvert() {
  clockConvertOverlay.hidden = true;
  clockConvertResult.hidden = true;
  setClockResultText(clockConvertResult, '');
}

function openClockConvert() {
  hideIconTooltip();
  clockConvertResult.hidden = true;
  setClockResultText(clockConvertResult, '');
  api.convertClockContext().then((ctx) => {
    clockConvertInput.value = ctx && ctx.input ? ctx.input : '';
    const options = ctx && Array.isArray(ctx.options) ? ctx.options : [];
    const source = findConvertOption(
      options,
      ctx && ctx.sourceId,
      ctx && ctx.sourceLabel
    );
    const target = findConvertOption(
      options,
      ctx && ctx.defaultTargetId,
      ctx && ctx.defaultTargetLabel
    );
    fillConvertSelect(clockConvertSource, options, source, true);
    fillConvertSelect(clockConvertTarget, options, target, false);
    clockConvertOverlay.hidden = false;
    clockConvertInput.focus();
    clockConvertInput.select();
  }).catch(() => {});
}

function submitClockConvert() {
  const source = parseConvertOption(clockConvertSource.value);
  const target = parseConvertOption(clockConvertTarget.value);
  api.convertClock({
    input: clockConvertInput.value,
    sourceId: source.id,
    targetId: target.id,
    targetLabel: target.label
  }).then((result) => {
    if (!result || !result.ok) {
      clockConvertResult.hidden = true;
      setClockResultText(clockConvertResult, '');
      showToast({ type: 'warning', title: '请输入日期时间' });
      return;
    }
    setClockResultText(clockConvertResult, result.text);
    clockConvertResult.hidden = false;
  }).catch(() => {
    clockConvertResult.hidden = true;
    setClockResultText(clockConvertResult, '');
    showToast({ type: 'warning', title: '请输入日期时间' });
  });
}

clockConvert.addEventListener('click', (event) => {
  event.preventDefault();
  event.stopPropagation();
  openClockConvert();
});

clockConvertClose.addEventListener('click', closeClockConvert);

clockConvertSubmit.addEventListener('click', submitClockConvert);

clockConvertInput.addEventListener('keydown', (event) => {
  if (event.key === 'Enter') {
    event.preventDefault();
    submitClockConvert();
  }
});

clockConvertOverlay.addEventListener('click', (event) => {
  if (event.target === clockConvertOverlay) closeClockConvert();
});

document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && !clockConvertOverlay.hidden) {
    event.preventDefault();
    closeClockConvert();
  }
});


// 0.1.105 结果区带「复制」按钮，文字写进内部 span，避免清掉按钮。
function setClockResultText(box, text) {
  const span = box.querySelector('.clock-result-text');
  (span || box).textContent = text;
}

function copyClockResult(box) {
  const span = box.querySelector('.clock-result-text');
  const text = ((span || box).textContent || '').trim();
  if (!text) return;
  api.writeClipboardText(text).then(() => {
    showToast({ type: 'success', title: '已复制' });
  }).catch(() => {});
}

// 0.1.104 时间戳转换
function clearClockStampResult() {
  clockStampResult.hidden = true;
  setClockResultText(clockStampResult, '');
}

function closeClockStamp() {
  clockStampOverlay.hidden = true;
  clearClockStampResult();
}

function openClockStamp() {
  hideIconTooltip();
  clearClockStampResult();
  api.stampClockContext().then((ctx) => {
    const label = ctx && ctx.zoneLabel ? ctx.zoneLabel : '';
    clockStampZone.textContent = `按当前时区（${label}）换算`;
    clockStampInput.value = '';
    clockStampOverlay.hidden = false;
    clockStampInput.focus();
  }).catch(() => {});
}

function submitClockStamp(mode) {
  api.stampClock({ input: clockStampInput.value, mode }).then((result) => {
    if (!result || !result.ok) {
      clearClockStampResult();
      showToast({ type: 'warning', title: mode === 'toWall' ? '请输入时间戳' : '请输入日期时间' });
      return;
    }
    setClockResultText(clockStampResult, result.text);
    clockStampResult.hidden = false;
  }).catch(() => clearClockStampResult());
}

clockStamp.addEventListener('click', (event) => {
  event.preventDefault();
  event.stopPropagation();
  openClockStamp();
});
document.getElementById('clock-stamp-close').addEventListener('click', closeClockStamp);
document.getElementById('clock-stamp-copy').addEventListener('click', () => copyClockResult(clockStampResult));
document.getElementById('clock-convert-copy').addEventListener('click', () => copyClockResult(clockConvertResult));
document.getElementById('clock-stamp-to-stamp').addEventListener('click', () => submitClockStamp('toStamp'));
document.getElementById('clock-stamp-to-wall').addEventListener('click', () => submitClockStamp('toWall'));
document.getElementById('clock-stamp-now').addEventListener('click', () => {
  api.stampClockContext().then((ctx) => {
    clockStampInput.value = ctx && ctx.now ? ctx.now : '';
    if (ctx && ctx.nowText) {
      setClockResultText(clockStampResult, ctx.nowText);
      clockStampResult.hidden = false;
    } else {
      clearClockStampResult();
    }
    clockStampInput.focus();
  }).catch(() => {});
});
document.getElementById('clock-stamp-clear').addEventListener('click', () => {
  clockStampInput.value = '';
  clearClockStampResult();
  clockStampInput.focus();
});
clockStampInput.addEventListener('keydown', (event) => {
  if (event.key !== 'Enter') return;
  event.preventDefault();
  submitClockStamp(/^\s*-?\d{10}(\d{3})?\s*$/.test(clockStampInput.value) ? 'toWall' : 'toStamp');
});
clockStampOverlay.addEventListener('click', (event) => {
  if (event.target === clockStampOverlay) closeClockStamp();
});
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && !clockStampOverlay.hidden) {
    event.preventDefault();
    closeClockStamp();
  }
});

// 0.1.107 公网 IP：打开即查一次；「查看详细」会重新并发请求所有启用的源；不在后台查，不存历史。
const clockIp = document.getElementById('clock-ip');
const clockIpOverlay = document.getElementById('clock-ip-overlay');
const clockIpCard = document.getElementById('clock-ip-card');
const clockIpMain = document.getElementById('clock-ip-main');
const clockIpDetail = document.getElementById('clock-ip-detail');
const clockIpDetailText = document.getElementById('clock-ip-detail-text');
const clockIpValueEl = document.getElementById('clock-ip-value');
const clockIpCopy = document.getElementById('clock-ip-copy');
const clockIpMeta = document.getElementById('clock-ip-meta');
const clockIpRefresh = document.getElementById('clock-ip-refresh');
const clockIpDetailOpen = document.getElementById('clock-ip-detail-open');
let clockIpValue = '';
let clockIpSeq = 0;
let clockIpLast = null;

// ipinfo 等常见 JSON 键的中文名；不认识的键原样显示。
const CLOCK_IP_LABELS = { city: '城市', region: '地区', country: '国家', org: '运营商', timezone: '时区', loc: '位置', postal: '邮编', hostname: '主机名' };

function ipEl(tag, cls, text) {
  const el = document.createElement(tag);
  if (cls) el.className = cls;
  if (text !== undefined) el.textContent = text;
  return el;
}

function renderClockIpDetail(res) {
  clockIpDetailText.textContent = '';
  const results = (res && res.results) || [];
  if (res && res.ok && res.mismatch) {
    clockIpDetailText.appendChild(ipEl('div', 'clock-ip-warn', '不同探测源返回的 IP 不一致，可能经过了代理或分流'));
  }
  if (!results.length) {
    clockIpDetailText.appendChild(ipEl('div', 'clock-ip-empty', '没有启用的探测源'));
    return;
  }
  results.forEach((r) => {
    const card = ipEl('div', 'clock-ip-src-card');
    const head = ipEl('div', 'clock-ip-src-head');
    head.append(
      ipEl('b', 'clock-ip-src-title', r.name),
      ipEl('span', `clock-ip-tag ${r.status === 'ok' ? 'ok' : 'bad'}`, r.status === 'ok' ? '成功' : (r.status === 'timeout' ? '超时' : '失败')),
      ipEl('span', 'clock-ip-ms', `${r.ms} ms`)
    );
    card.append(head, ipEl('div', 'clock-ip-src-url', r.url));
    if (r.status === 'ok') {
      card.appendChild(ipEl('div', 'clock-ip-src-ip', `IP：${r.ip}`));
      const fields = r.fields || [];
      if (fields.length) {
        const dl = ipEl('dl', 'clock-ip-fields');
        fields.forEach(([k, v]) => {
          if (k) {
            dl.append(ipEl('dt', '', `${CLOCK_IP_LABELS[k] || k}：`), ipEl('dd', '', v));
          } else {
            dl.appendChild(ipEl('dd', 'clock-ip-raw', v));
          }
        });
        card.appendChild(dl);
      }
    } else {
      card.appendChild(ipEl('div', 'clock-ip-fail', r.reason || '查询失败'));
    }
    clockIpDetailText.appendChild(card);
  });
}

function showClockIpDetail(on) {
  clockIpMain.hidden = on;
  clockIpDetail.hidden = !on;
  clockIpCard.classList.toggle('is-detail', on);
}

function renderClockIp(res) {
  const ok = Boolean(res && res.ok);
  clockIpValueEl.classList.toggle('is-fail', !ok);
  clockIpValueEl.classList.remove('is-busy');
  clockIpValue = ok ? res.ip : '';
  clockIpValueEl.textContent = ok ? `IP：${res.ip}` : ((res && res.text) || '查询失败，请检查网络');
  clockIpCopy.hidden = !ok;
  clockIpMeta.textContent = ok ? `来源：${res.source}\u3000查询时间：${res.time}` : '';
  clockIpLast = res;
  renderClockIpDetail(res);
}

function queryClockIp() {
  const seq = ++clockIpSeq;
  clockIpValue = '';
  clockIpRefresh.disabled = true;
  clockIpRefresh.textContent = '查询中…';
  clockIpDetailOpen.disabled = true;
  clockIpValueEl.classList.remove('is-fail');
  clockIpValueEl.classList.add('is-busy');
  clockIpValueEl.textContent = '查询中…';
  clockIpCopy.hidden = true;
  clockIpMeta.textContent = '';
  clockIpDetailText.textContent = '';
  clockIpDetailText.appendChild(ipEl('div', 'clock-ip-empty', '查询中…'));
  return api.publicIp().catch(() => null).then((r) => {
    if (seq !== clockIpSeq) return;
    renderClockIp(r);
    clockIpRefresh.disabled = false;
    clockIpRefresh.textContent = '重新查询';
    clockIpDetailOpen.disabled = false;
  });
}

function closeClockIp() {
  clockIpSeq += 1;
  clockIpOverlay.hidden = true;
  showClockIpDetail(false);
  clockIpRefresh.disabled = false;
  clockIpRefresh.textContent = '重新查询';
  clockIpDetailOpen.disabled = false;
}

clockIp.addEventListener('click', (event) => {
  event.preventDefault();
  event.stopPropagation();
  hideIconTooltip();
  clockIpOverlay.hidden = false;
  showClockIpDetail(false);
  queryClockIp();
});
document.getElementById('clock-ip-close').addEventListener('click', closeClockIp);
document.getElementById('clock-ip-detail-close').addEventListener('click', closeClockIp);
clockIpRefresh.addEventListener('click', () => { if (!clockIpRefresh.disabled) queryClockIp(); });
clockIpDetailOpen.addEventListener('click', () => {
  if (clockIpDetailOpen.disabled) return;
  showClockIpDetail(true);
  queryClockIp();
});
document.getElementById('clock-ip-back').addEventListener('click', () => showClockIpDetail(false));
clockIpCopy.addEventListener('click', () => {
  if (!clockIpValue) return;
  api.writeClipboardText(clockIpValue).then(() => {
    showToast({ type: 'success', title: '已复制' });
  }).catch(() => {});
});
clockIpOverlay.addEventListener('click', (event) => {
  if (event.target === clockIpOverlay) closeClockIp();
});
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && !clockIpOverlay.hidden) {
    event.preventDefault();
    closeClockIp();
  }
});

// 0.1.107 设置 → 世界时钟 → 公网 IP 探测源：开关、顺序、删除、添加、恢复默认；校验不过不保存并提示。
const clockIpSrcList = document.getElementById('clock-ip-src-list');
const clockIpSetErr = document.getElementById('clock-ip-set-err');
let clockIpCfg = null;

function setClockIpErr(text) { clockIpSetErr.textContent = text || ''; }

function clockIpPayload(mut) {
  const next = { sources: clockIpCfg.sources.map((s) => ({ ...s })) };
  mut(next);
  return next;
}

// 保存成功才更新状态；失败只提示，界面回到已保存的状态。
function saveClockIpCfg(next) {
  return api.savePublicIpConfig(next).then((r) => {
    if (!r || !r.ok) {
      renderClockIpSettings();
      setClockIpErr((r && r.error) || '保存失败，请重试');
      return false;
    }
    setClockIpErr('');
    clockIpCfg = r.config;
    renderClockIpSettings();
    return true;
  }).catch(() => { setClockIpErr('保存失败，请重试'); return false; });
}

function clockIpIconBtn(label, text, cls, disabled, onClick) {
  const b = ipEl('button', `clock-ip-iconbtn ${cls}`, text);
  b.type = 'button';
  b.setAttribute('aria-label', label);
  b.disabled = disabled;
  b.addEventListener('click', onClick);
  return b;
}

function renderClockIpSettings() {
  if (!clockIpCfg) return;
  clockIpSrcList.textContent = '';
  const n = clockIpCfg.sources.length;
  clockIpCfg.sources.forEach((src, i) => {
    const row = ipEl('div', 'clock-ip-src');
    const sw = document.createElement('input');
    sw.type = 'checkbox';
    sw.className = 'clock-ip-src-on';
    sw.checked = src.enabled !== false;
    sw.setAttribute('role', 'switch');
    sw.setAttribute('aria-label', `启用 ${src.name}`);
    sw.addEventListener('change', () => {
      saveClockIpCfg(clockIpPayload((c) => { c.sources[i].enabled = sw.checked; }));
    });
    const move = (d) => saveClockIpCfg(clockIpPayload((c) => { const [m] = c.sources.splice(i, 1); c.sources.splice(i + d, 0, m); }));
    row.append(
      sw,
      ipEl('span', 'clock-ip-src-name', src.name),
      ipEl('span', 'clock-ip-src-urltext', src.url),
      clockIpIconBtn('上移', '↑', '', i === 0, () => move(-1)),
      clockIpIconBtn('下移', '↓', '', i === n - 1, () => move(1)),
      clockIpIconBtn('删除', '×', 'is-del', false, () => saveClockIpCfg(clockIpPayload((c) => { c.sources.splice(i, 1); })))
    );
    clockIpSrcList.appendChild(row);
  });
}

function loadClockIpSettings() {
  setClockIpErr('');
  api.publicIpConfig().then((cfg) => { clockIpCfg = cfg; renderClockIpSettings(); }).catch(() => {});
}

// 0.1.110：默认只显示「+ 添加探测源」，点开才出现名称/地址输入框和「添加」「取消」。
const clockIpAddOpen = document.getElementById('clock-ip-add-open');
const clockIpAddForm = document.getElementById('clock-ip-add');

function setClockIpAddOpen(open) {
  clockIpAddForm.hidden = !open;
  clockIpAddOpen.hidden = open;
  if (!open) {
    document.getElementById('clock-ip-add-name').value = '';
    document.getElementById('clock-ip-add-url').value = '';
    setClockIpErr('');
  }
}

clockIpAddOpen.addEventListener('click', () => {
  setClockIpAddOpen(true);
  document.getElementById('clock-ip-add-name').focus();
});
document.getElementById('clock-ip-add-cancel').addEventListener('click', () => setClockIpAddOpen(false));
document.getElementById('clock-ip-add-ok').addEventListener('click', () => {
  const nameEl = document.getElementById('clock-ip-add-name');
  const urlEl = document.getElementById('clock-ip-add-url');
  saveClockIpCfg(clockIpPayload((c) => { c.sources.push({ name: nameEl.value, url: urlEl.value, enabled: true }); })).then((ok) => {
    if (!ok) return;
    setClockIpAddOpen(false);
  });
});
document.getElementById('clock-ip-reset').addEventListener('click', () => {
  api.resetPublicIpConfig().then((r) => {
    if (!r || !r.ok) { setClockIpErr((r && r.error) || '保存失败，请重试'); return; }
    setClockIpErr('');
    clockIpCfg = r.config;
    renderClockIpSettings();
  }).catch(() => {});
});


// 0.1.110：「编辑世界时钟」底部一行入口打开独立的探测源面板；返回回到编辑世界时钟，完成全部关闭。
const clockIpPicker = document.getElementById('clock-ip-picker');

function openClockIpPicker() {
  clockIpPicker.classList.toggle('is-embedded', clockPicker.classList.contains('is-embedded'));
  clockIpPicker.hidden = false;
  clockPicker.classList.add('is-covered');
  clockIpPicker.querySelector('.picker-sheet').scrollTop = 0;
  setClockIpAddOpen(false);
  loadClockIpSettings();
}

function closeClockIpPicker() {
  clockIpPicker.hidden = true;
  clockPicker.classList.remove('is-covered');
}

document.getElementById('clock-ip-src-open').addEventListener('click', openClockIpPicker);
document.getElementById('clock-ip-picker-back').addEventListener('click', () => {
  closeClockIpPicker();
  clockSearch.focus();
});
document.getElementById('clock-ip-picker-close').addEventListener('click', () => {
  closeClockIpPicker();
  if (!clockPicker.classList.contains('is-embedded')) closeClockEditor();
});
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && !clockIpPicker.hidden) {
    event.preventDefault();
    closeClockIpPicker();
  }
});

// 0.1.110 全局：任何区域滚动时加 .is-scrolling 显示细滚动条，停止 1 秒后去掉（样式见 calendar.css）。
{
  const scrollTimers = new WeakMap();
  document.addEventListener('scroll', (event) => {
    const el = event.target === document ? document.scrollingElement : event.target;
    if (!el || !el.classList) return;
    el.classList.add('is-scrolling');
    clearTimeout(scrollTimers.get(el));
    scrollTimers.set(el, setTimeout(() => el.classList.remove('is-scrolling'), 1000));
  }, { capture: true, passive: true });
}

clockPickerClose.addEventListener('click', () => {
  closeClockEditor();
});

clockSearch.addEventListener('input', () => {
  runClockSearch();
});

weatherCard.addEventListener('click', () => {
  openWeatherPicker();
});

weatherPickerClose.addEventListener('click', () => {
  closeWeatherPicker();
});

weatherSearch.addEventListener('input', () => {
  runWeatherSearch();
});

let redrawShakeTimer = null;

almanacRedraw.addEventListener('click', (event) => {
  event.stopPropagation();
  if (!lastAlmanac) return;
  const current = almanacQuote.textContent;
  const pool = (lastAlmanac.quotePool || []).filter((q) => q !== current);
  if (pool.length === 0) return;
  drawnQuote = pool[Math.floor(Math.random() * pool.length)];
  renderQuote(almanacQuote, drawnQuote);
  almanacRedraw.classList.remove('is-shaking');
  almanacQuote.classList.remove('is-fresh');
  void almanacRedraw.offsetWidth;
  almanacRedraw.classList.add('is-shaking');
  almanacQuote.classList.add('is-fresh');
  // 动画 400ms；reduced-motion 时没有 animationend，也按时移除。
  clearTimeout(redrawShakeTimer);
  redrawShakeTimer = setTimeout(() => almanacRedraw.classList.remove('is-shaking'), 450);
});

almanacRedraw.addEventListener('animationend', () => almanacRedraw.classList.remove('is-shaking'));
almanacQuote.addEventListener('animationend', () => almanacQuote.classList.remove('is-fresh'));

almanacCustomize.addEventListener('click', () => {
  openAlmanacPicker();
});

almanacPickerClose.addEventListener('click', () => {
  closeAlmanacPicker();
});

const EMBEDDED = { almanac: [almanacPicker, openAlmanacPicker], weather: [weatherPicker, openWeatherPicker], clocks: [clockPicker, openClockEditor] };

function closeAllPickers() {
  closeClockEditor();
  closeWeatherPicker();
  closeAlmanacPicker();
  almanacPicker.classList.remove('is-embedded');
  weatherPicker.classList.remove('is-embedded');
  clockPicker.classList.remove('is-embedded');
}

function selectSettingsTab(tab) {
  settingsTab = tab;
  settingsTabs.forEach((el) => {
    const on = el.dataset.tab === tab;
    if (on) settingsPageTitle.textContent = el.textContent;
    el.classList.toggle('is-selected', on);
    el.setAttribute('aria-selected', on ? 'true' : 'false');
  });
  closeAllPickers();
  settingsPageUi.hidden = tab !== 'ui';
  settingsPageUpdate.hidden = tab !== 'update';
  settingsPageTags.hidden = tab !== 'tags';
  if (tab === 'tags') {
    renderTagManager();
    if (typeof renderInboxOrganizeSettings === 'function') renderInboxOrganizeSettings();
  }
  const readerPage = document.getElementById('settings-page-reader');
  if (readerPage) readerPage.hidden = tab !== 'reader';
  if (tab === 'reader' && typeof renderReaderSettings === 'function') renderReaderSettings();
  document.getElementById('settings-page-llm').hidden = tab !== 'llm';
  if (tab === 'llm' && typeof renderModelSettings === 'function') renderModelSettings();
  const embedded = EMBEDDED[tab];
  if (embedded) {
    embedded[0].classList.add('is-embedded');
    embedded[1]();
  }
}

function openSettingsView(tab = 'ui') {
  if (typeof closeInboxView === 'function') closeInboxView();
  if (typeof closeReaderView === 'function') closeReaderView();
  closeAllPickers();
  clearSettingsHighlight();
  appBody.hidden = true;
  settingsView.hidden = false;
  api.setSettingsView(true);
  selectSettingsTab(tab);
  const dateLinkSnapshot = inboxDateLinkWrite;
  api.getSettings().then((s) => {
    settingOpenAtLogin.checked = s.openAtLogin === true;
    settingShowDate.checked = s.menuBarShowDate !== false;
    settingCompactClock.checked = s.menuBarCompactClock === true;
    if (dateLinkSnapshot === inboxDateLinkWrite) {
      settingInboxDateLink.checked = s.inboxDateLinkEnabled !== false;
      settingInboxDateLink.disabled = false;
    }
    renderHotkeys(s.hotkeys);
    settingsVersion.textContent = s.version;
  }).catch(() => {});
}

function closeSettingsView() {
  closeQuitConfirm();
  if (typeof window.closePromptAi === 'function') window.closePromptAi();
  if (typeof window.closeInboxOrganizeAi === 'function') window.closeInboxOrganizeAi();
  if (settingsView.hidden) return;
  closeAllPickers();
  settingsTab = null;
  settingsView.hidden = true;
  appBody.hidden = false;
  api.setSettingsView(false);
}

function afterPickerChoice(tab) {
  if (!settingsView.hidden && settingsTab === tab) selectSettingsTab(tab);
}

// 0.1.63 设置页「退出栏历」：窗口内确认框，默认聚焦「取消」；退出走主进程 quitWithFallback。
const quitOverlay = document.getElementById('quit-overlay');
const quitCancel = document.getElementById('quit-cancel');
const quitConfirm = document.getElementById('quit-confirm');
function openQuitConfirm() {
  quitOverlay.hidden = false;
  api.setQuitConfirm(true);
  quitCancel.focus();
}
function closeQuitConfirm() {
  if (quitOverlay.hidden) return;
  quitOverlay.hidden = true;
  api.setQuitConfirm(false);
}
document.getElementById('settings-quit').addEventListener('click', openQuitConfirm);
quitCancel.addEventListener('click', closeQuitConfirm);
quitConfirm.addEventListener('click', () => { api.quitApp(); });
quitOverlay.addEventListener('pointerdown', (e) => { if (e.target === quitOverlay) closeQuitConfirm(); });
api.onQuitEscape(closeQuitConfirm);
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !quitOverlay.hidden) { e.preventDefault(); closeQuitConfirm(); }
});

settingsBack.addEventListener('click', () => {
  closeSettingsView();
});
settingsTabs.forEach((el) => {
  el.addEventListener('click', () => selectSettingsTab(el.dataset.tab));
});
settingOpenAtLogin.addEventListener('change', () => {
  const el = settingOpenAtLogin;
  api.setOpenAtLogin(el.checked).then((v) => { el.checked = v === true; }).catch(() => {});
});
// 0.1.50：两个快捷键可录入新组合、可清空，立即生效；注册失败显示「快捷键被占用」。
const RH = window.LanliRegionHelpers;
const hotkeyUi = {
  capture: { key: document.getElementById('setting-capture-key'), clear: document.getElementById('setting-capture-clear'), hint: settingCaptureHint },
  region: { key: document.getElementById('setting-region-key'), clear: document.getElementById('setting-region-clear'), hint: document.getElementById('setting-region-hint') }
};
let hotkeyRecording = null;
function renderHotkey(kind, st) {
  const u = hotkeyUi[kind]; const acc = st && st.accelerator;
  u.key.classList.remove('recording');
  u.key.classList.toggle('empty', !acc);
  u.key.textContent = acc ? RH.acceleratorLabel(acc) : '未设置';
  u.key.dataset.accelerator = acc || '';
  u.clear.hidden = !acc;
  u.hint.hidden = !(st && st.busy);
}
function renderHotkeys(h) { if (!h) return; renderHotkey('capture', h.capture); renderHotkey('region', h.region); }
function stopHotkeyRecording() {
  if (!hotkeyRecording) return;
  const kind = hotkeyRecording; hotkeyRecording = null;
  api.getSettings().then((s) => renderHotkey(kind, s.hotkeys && s.hotkeys[kind])).catch(() => {});
}
function applyHotkey(kind, accelerator) {
  return api.setHotkey(kind, accelerator).then((r) => { renderHotkey(kind, r); return r; }).catch(() => {});
}
Object.keys(hotkeyUi).forEach((kind) => {
  const u = hotkeyUi[kind];
  u.key.addEventListener('click', () => {
    if (hotkeyRecording && hotkeyRecording !== kind) stopHotkeyRecording();
    hotkeyRecording = kind;
    u.key.classList.add('recording');
    u.key.textContent = '按下新组合…';
    u.key.focus();
  });
  u.key.addEventListener('blur', () => { if (hotkeyRecording === kind) stopHotkeyRecording(); });
  u.key.addEventListener('keydown', (e) => {
    if (hotkeyRecording !== kind) return;
    e.preventDefault(); e.stopPropagation();
    if (e.key === 'Escape') { stopHotkeyRecording(); return; }
    const acc = RH.eventToAccelerator(e);
    if (!acc) return;   // 只按了修饰键，继续等
    hotkeyRecording = null;
    applyHotkey(kind, acc);
  });
  u.clear.addEventListener('click', () => { hotkeyRecording = null; applyHotkey(kind, ''); });
});
async function setMenuBarClockStyle(control, other, setter) {
  const old = !control.checked, oldOther = other.checked;
  if (control.checked) other.checked = false;
  control.disabled = other.disabled = true;
  try {
    const value = await setter(control.checked);
    control.checked = value;
    other.checked = !value && oldOther;
  } catch {
    control.checked = old;
    other.checked = oldOther;
    showToast({type:'warning', title:'未能保存菜单栏时钟设置'});
  } finally { control.disabled = other.disabled = false; }
}
settingShowDate.addEventListener('change', () => setMenuBarClockStyle(settingShowDate, settingCompactClock, api.setMenuBarShowDate));
settingCompactClock.addEventListener('change', () => setMenuBarClockStyle(settingCompactClock, settingShowDate, api.setMenuBarCompactClock));
settingInboxDateLink.addEventListener('change', async () => {
  inboxDateLinkWrite += 1;
  const enabled = settingInboxDateLink.checked;
  settingInboxDateLink.disabled = true;
  let previous = !enabled;
  try {
    const result = await api.setInboxDateLinkEnabled(enabled);
    if (typeof result?.inboxDateLinkEnabled === 'boolean') previous = result.inboxDateLinkEnabled;
    if (!result?.ok) throw new Error('Unable to save the inbox calendar setting');
    settingInboxDateLink.checked = previous;
  } catch {
    settingInboxDateLink.checked = previous;
    showToast({ type: 'warning', title: '未能保存日历联动设置' });
  } finally {
    settingInboxDateLink.disabled = false;
    inboxDateLinkWrite += 1;
  }
});
settingsCheckUpdate.addEventListener('click', () => {
  if (pendingNotice?.mode === 'ready') {
    showUpdateNotice(pendingNotice);
    return;
  }
  api.checkUpdate();
});

// ---- 0.1.42 收纳：最简列表 ----
const inboxView = document.getElementById('inbox-view');
const inboxList = document.getElementById('inbox-list');
const inboxEmpty = document.getElementById('inbox-empty');
const inboxCount = document.getElementById('inbox-count');
const inboxDetail = document.getElementById('inbox-detail');
const inboxDetailFrame = document.getElementById('inbox-detail-frame');
let inboxOpenGeneration = 0;
let inboxListOrigin = null;
let inboxListNeedsRender = false;
// 0.1.58：详情 iframe 继承页面 CSP（style-src 'self'），这段内联样式靠 calendar.html CSP 里的 sha256 放行；改这里要同步改哈希（单测 R5 会校验）
const DETAIL_FRAME_CSS = ":root{color-scheme:light dark}body{background:transparent;font:13px -apple-system,\"PingFang SC\",sans-serif;margin:12px 16px;color:#1d1d1f;word-break:break-word}img{max-width:100%;height:auto}@media (prefers-color-scheme:dark){body{color:#f5f5f7}a{color:#6ab0ff}}";
const inboxBack = document.getElementById('inbox-back');
const inboxTitle = document.getElementById('inbox-title');
const inboxButton = document.getElementById('inbox-button');
const INBOX_TYPE_ICON = { file: '📄', image: '🖼', text: '📝', link: '🔗' };

function formatInboxTime(iso, now = new Date()) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const day = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day(now) - day(d)) / 86400000);
  if (diff === 0) return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  if (diff === 1) return '昨天';
  if (d.getFullYear() === now.getFullYear()) return `${d.getMonth() + 1}月${d.getDate()}日`;
  return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日`;
}

function formatSize(n) {
  if (!n) return '';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(n < 10240 ? 1 : 0)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1)} MB`;
  return `${(n / 1024 / 1024 / 1024).toFixed(1)} GB`;
}

// 0.1.46：文件副标题只显示上一级文件夹名（常见目录用中文名），完整路径放悬停提示
const INBOX_DIR_NAMES = { Downloads: '下载', Desktop: '桌面', Documents: '文稿', Pictures: '图片', Movies: '影片', Music: '音乐' };
function inboxParentName(p) {
  if (!p) return '';
  const parts = String(p).split('/').filter(Boolean);
  if (parts.length < 2) return '';
  const dir = parts[parts.length - 2];
  return INBOX_DIR_NAMES[dir] || dir;
}

function inboxSubtitle(m) {
  if (m.type === 'file') return m.missing ? '原文件已移动或删除' : [m.isDir ? '文件夹' : formatSize(m.size), inboxParentName(m.sourcePath)].filter(Boolean).join(' · ');
  if (m.type === 'image' && m.via === 'region') return ['框选', m.sourceApp ? `来自 ${m.sourceApp}` : ''].filter(Boolean).join(' · ');
  if (m.type === 'image') return [formatSize(m.size), m.preview].filter(Boolean).join(' · ');
  if (m.type === 'link') return m.targetUrl || m.preview || m.sourceUrl || '';
  if (m.type === 'text' && m.rich) {
    const n = (m.assets || []).length;
    return ['图文', n ? `含 ${n} 张图` : '', m.sourceApp ? `来自 ${m.sourceApp}` : ''].filter(Boolean).join(' · ');
  }
  if (m.type === 'text' && m.rest != null) return [m.editRest ?? m.rest, m.sourceApp ? `来自 ${m.sourceApp}` : ''].filter(Boolean).join(' · ');
  return m.preview || '';
}

// ---- 0.1.44 收纳 B 段：检索、类型/标签/日期筛选、日期分组、行操作 ----
const IQ = window.LanliInboxQuery;
const inboxSearch = document.getElementById('inbox-search');
const inboxTypes = document.getElementById('inbox-types');
const inboxTagsEl = document.getElementById('inbox-tags');
const inboxMore = document.getElementById('inbox-more');
const inboxMoreMenu = document.getElementById('inbox-more-menu');
const inboxDayChip = document.getElementById('inbox-day-chip');
const inboxDayChipText = document.getElementById('inbox-day-chip-text');
const inboxNoResult = document.getElementById('inbox-noresult');
const inboxUndo = document.getElementById('inbox-undo');
const inboxTagPop = document.getElementById('inbox-tagpop');
const inboxTagInput = document.getElementById('inbox-tag-input');
const inboxTagSuggest = document.getElementById('inbox-tag-suggest');
const inboxTagErr = document.getElementById('inbox-tagpop-err');
const inboxMiniCal = document.getElementById('inbox-minical');
const inboxMiniGrid = document.getElementById('inbox-minical-grid');
const inboxMiniTitle = document.getElementById('inbox-minical-title');
const INBOX_TAG_SHOW = 6;
let inboxEntries = [];
const inboxFilter = { query: '', type: 'all', tags: [], day: null, range: null };
let inboxPickStart = null; // 0.1.46 区间选择：已点的起点
const inboxCustom = document.getElementById('inbox-custom');
let inboxTagCounts = [];
let inboxUndoIds = [];
let inboxUndoTimer = null;
const inboxSelected = new Set();
let inboxOrganizeBusy = false;
var inboxDaySet = new Set(); // var：月历 renderCells 可能先于这里执行
var inboxDayCounts = {}; // 0.1.55：每天收纳条数
var inboxOpenedFromDay = false; // 0.1.55：由日历日期打开收纳，返回时清掉日期筛选
let miniMonth = null; // { y, m(0-11) }

function appendHighlighted(el, text, query) {
  el.textContent = '';
  for (const part of IQ.highlightParts(text, query)) {
    if (part.hit) { const mark = document.createElement('mark'); mark.className = 'inbox-hit'; mark.textContent = part.text; el.appendChild(mark); }
    else el.appendChild(document.createTextNode(part.text));
  }
}

function inboxFilterActive() {
  return Boolean(inboxFilter.query.trim() || !['all', 'archived'].includes(inboxFilter.type) || inboxFilter.tags.length || inboxFilter.day || inboxFilter.range);
}

function renderInboxTags() {
  const allTags = new Set(inboxEntries.flatMap((m) => m.tags || []));
  inboxFilter.tags = inboxFilter.tags.filter((tag) => allTags.has(tag));
  const counts = IQ.tagCounts(IQ.scopeEntries(inboxEntries, inboxFilter.type));
  for (const tag of inboxFilter.tags) if (!counts.some((c) => c.tag === tag)) counts.push({ tag, count: 0 });
  inboxTagsEl.textContent = '';
  inboxMoreMenu.textContent = '';
  // 选中的标签即使排在 6 名以后也显示出来
  const selected = counts.filter((c) => inboxFilter.tags.includes(c.tag));
  const shown = [...selected, ...counts.filter((c) => !inboxFilter.tags.includes(c.tag)).slice(0, Math.max(0, INBOX_TAG_SHOW - selected.length))];
  const rest = counts.filter((c) => !shown.includes(c));
  const makePill = (c, inMenu) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = (inMenu ? 'inbox-more-item' : 'inbox-pill inbox-tag') + (inboxFilter.tags.includes(c.tag) ? ' is-active' : '');
    b.dataset.tag = c.tag;
    b.title = `#${c.tag}（${c.count}）`;
    b.textContent = `#${c.tag}`;
    b.addEventListener('click', (e) => { e.stopPropagation(); toggleInboxTag(c.tag); });
    b.addEventListener('contextmenu', (e) => { e.preventDefault(); api.inboxTagMenu(c.tag); });
    return b;
  };
  for (const c of shown) inboxTagsEl.appendChild(makePill(c, false));
  for (const c of rest) inboxMoreMenu.appendChild(makePill(c, true));
  inboxMore.hidden = rest.length === 0;
  inboxMore.textContent = `+${rest.length}`;
  inboxMore.classList.toggle('is-active', rest.some((c) => inboxFilter.tags.includes(c.tag)));
  if (!rest.length) inboxMoreMenu.hidden = true;
  inboxTagCounts = counts;
  // 当前范围没有的已选标签仍显示，用户可直接取消，切换范围不丢条件。
}

function clearOrganizeOnFilterChange() {
  if (!isOrganizeMode()) return;
  inboxSelected.clear();
}

function toggleInboxTag(tag) {
  const i = inboxFilter.tags.indexOf(tag);
  if (i >= 0) inboxFilter.tags.splice(i, 1); else inboxFilter.tags.push(tag);
  clearOrganizeOnFilterChange();
  renderInbox();
}

function setInboxType(type) {
  inboxFilter.type = type;
  for (const b of inboxTypes.querySelectorAll('.inbox-type')) {
    const on = b.dataset.type === type;
    b.classList.toggle('is-active', on);
    b.setAttribute('aria-checked', on ? 'true' : 'false');
  }
  closeTagPop();
  clearOrganizeOnFilterChange();
  renderInbox();
}

function updateInboxRangeChip() {
  const r = inboxFilter.range;
  inboxDayChip.hidden = !r;
  inboxDayChipText.textContent = r ? IQ.rangeChipLabel(r, IQ.filterEntries(inboxEntries, inboxFilter).length) : '';
}
function setInboxRange(r) {
  inboxFilter.day = null;
  inboxFilter.range = r || null;
  inboxPickStart = null;
  clearOrganizeOnFilterChange();
  renderMiniCal();
  renderInbox();
}
function setInboxDay(key) { setInboxRange(key ? { from: key, to: key } : null); }
function closeInboxRangePop(commitPending) {
  if (inboxMiniCal.hidden) return;
  if (commitPending && inboxPickStart) { setInboxDay(inboxPickStart); }
  inboxPickStart = null;
  inboxMiniCal.hidden = true;
  document.getElementById('inbox-cal-toggle').classList.remove('is-active');
}

function clearInboxFilters() {
  inboxFilter.query = ''; inboxSearch.value = '';
  inboxFilter.tags = [];
  setInboxType(inboxFilter.type === 'archived' ? 'archived' : 'all');
  setInboxDay(null);
}

function rowAction(label, cls, onClick) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'inbox-act ' + cls;
  b.textContent = label;
  b.title = label;
  b.setAttribute('aria-label', label);
  b.addEventListener('click', (e) => { e.stopPropagation(); onClick(e); });
  return b;
}

function buildInboxRow(m) {
  const q = inboxFilter.query;
  const row = document.createElement('div');
  row.className = 'inbox-row' + (m.missing ? ' is-missing' : '');
  row.setAttribute('role', 'listitem');
  row.dataset.id = m.id;
  row.dataset.type = m.type;
  if (m.type === 'text') {
    row.tabIndex = 0;
    row.addEventListener('keydown', (e) => {
      if (e.target === row && !e.isComposing && (e.key === 'Enter' || e.key === ' ')) {
        e.preventDefault();
        openInboxRow(m);
      }
    });
  }
  const icon = document.createElement('span');
  icon.className = 'inbox-row-icon';
  const richThumb = m.type === 'text' && m.rich && m.thumb;
  if (m.thumb && !richThumb) {
    const img = document.createElement('img');
    img.src = m.thumb; img.alt = '';
    icon.appendChild(img);
  } else {
    icon.textContent = m.type === 'text' && m.rich ? '🗞' : (INBOX_TYPE_ICON[m.type] || '📄');
  }
  const body = document.createElement('span');
  body.className = 'inbox-row-body';
  const title = document.createElement('span');
  title.className = 'inbox-row-title';
  appendHighlighted(title, m.displayTitle || m.title || '（无标题）', q);
  const sub = document.createElement('span');
  sub.className = 'inbox-row-sub';
  appendHighlighted(sub, inboxSubtitle(m), q);
  if (m.type === 'file' && m.sourcePath) sub.title = m.sourcePath;
  if ((m.tags || []).length) {
    const tags = document.createElement('span');
    tags.className = 'inbox-row-tags';
    appendHighlighted(tags, m.tags.map((t) => '#' + t).join(' '), q);
    sub.appendChild(tags);
  }
  body.append(title, sub);
  const time = document.createElement('span');
  time.className = 'inbox-row-time';
  time.textContent = formatInboxTime(m.createdAt);
  const acts = document.createElement('span');
  acts.className = 'inbox-row-actions';
  if (m.missing) {
    acts.appendChild(rowAction('重新指定原文件…', 'inbox-act-relink', () => {
      api.relinkInboxEntry(m.id).then((r) => {
        if (r && r.ok) refreshInbox();
        else if (r && r.text) showToast({ type: 'warning', title: r.text });
      }).catch(() => {});
    }));
  } else {
    // 0.1.59：只有文件类才有「在 Finder 中显示」；文字、图文、链接、图片不是用户的文件
    if (m.type === 'file' && !m.missing) acts.appendChild(rowAction('在 Finder 中显示', 'inbox-act-reveal', () => api.revealInboxEntry(m.id)));
    acts.appendChild(rowAction('复制', 'inbox-act-copy', () => {
      api.copyInboxEntry(m.id).then(() => showToast({ type: 'success', title: '已复制' })).catch(() => {});
    }));
  }
  const archived = m.archived === true;
  const archive = rowAction(archived ? '恢复收纳' : '归档收纳', 'inbox-act-archive', () => setInboxArchived(m.id, !archived));
  archive.innerHTML = archived
    ? '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 6h10v7H3zM2 3h12v3H2zM8 11V7m-2 2 2-2 2 2"/></svg>'
    : '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 6h10v7H3zM2 3h12v3H2zM6 9h4"/></svg>';
  acts.appendChild(archive);
  if (!m.missing) acts.appendChild(rowAction('#', 'inbox-act-tag', (e) => openTagPop(m, e.currentTarget)));
  acts.appendChild(rowAction('×', 'inbox-act-delete', () => deleteInboxEntry(m.id)));
  if (richThumb) {
    const th = document.createElement('img');
    th.className = 'inbox-row-thumb';
    th.src = m.thumb; th.alt = '';
    row.append(icon, body, th, time, acts);
  } else {
    row.append(icon, body, time, acts);
  }
  // 0.1.59：把按钮组实际宽度写进 --acts-w，标题区按它让位
  const measureActs = () => row.style.setProperty('--acts-w', acts.offsetWidth + 'px');
  row.addEventListener('mouseenter', measureActs);
  row.addEventListener('focusin', measureActs);
  if (m.missing) requestAnimationFrame(measureActs);
  if (isOrganizeMode()) {
    const check = document.createElement('input');
    check.type = 'checkbox';
    check.className = 'inbox-row-check';
    check.checked = inboxSelected.has(m.id);
    check.setAttribute('aria-label', '选择这条收纳');
    check.addEventListener('click', (e) => e.stopPropagation());
    check.addEventListener('change', (e) => {
      e.stopPropagation();
      setOrganizeSelected(m.id, check.checked);
    });
    row.prepend(check);
    if (inboxSelected.has(m.id)) row.classList.add('is-selected');
  }
  row.addEventListener('click', (e) => {
    if (e.target.closest('input,button,a')) return;
    openInboxRow(m);
  });
  row.addEventListener('contextmenu', (e) => { e.preventDefault(); api.inboxContextMenu(m.id); });
  return row;
}

function renderInbox(entries) {
  if (Array.isArray(entries)) inboxEntries = entries;
  if (!inboxDetail.hidden) { inboxListNeedsRender = true; return; }
  inboxListNeedsRender = false;
  renderInboxTags();
  const shown = IQ.filterEntries(inboxEntries, inboxFilter);
  inboxList.textContent = '';
  const scoped = IQ.scopeEntries(inboxEntries, inboxFilter.type);
  inboxCount.textContent = scoped.length ? (inboxFilterActive() ? `${shown.length}/${scoped.length} 项` : `${scoped.length} 项`) : '';
  inboxEmpty.hidden = scoped.length > 0;
  inboxEmpty.querySelector('.inbox-empty-text').textContent = inboxFilter.type === 'archived' ? '还没有归档的收纳' : '把文件、图片、文字或链接拖到菜单栏时钟上，就会收在这里';
  updateInboxRangeChip();
  inboxNoResult.hidden = !(scoped.length > 0 && shown.length === 0);
  for (const g of IQ.groupByDate(shown, new Date())) {
    const head = document.createElement('div');
    head.className = 'inbox-group';
    head.textContent = g.label;
    inboxList.appendChild(head);
    for (const m of g.entries) inboxList.appendChild(buildInboxRow(m));
  }
  if (!inboxMiniCal.hidden) renderMiniCal();
  syncOrganizeBar();
}

const inboxArchivePending = new Set();
async function setInboxArchived(id, archived) {
  if (inboxArchivePending.has(id)) return;
  inboxArchivePending.add(id);
  try {
    const result = await api.setInboxArchived(id, archived);
    if (!result?.ok) throw new Error(result?.text || '操作失败，请重试');
    if (inboxTagSession?.id === id) closeTagPop();
    await refreshInbox();
    showToast({ type: 'success', title: archived ? '已归档' : '已恢复收纳' });
  } catch (error) { showToast({ type: 'warning', title: error.message || '操作失败，请重试' }); }
  finally { inboxArchivePending.delete(id); }
}

function showInboxUndo(ids) {
  inboxUndoIds = ids.slice();
  inboxUndo.hidden = false;
  if (inboxUndoTimer) clearTimeout(inboxUndoTimer);
  inboxUndoTimer = setTimeout(() => { inboxUndo.hidden = true; inboxUndoIds = []; }, 5000);
}

function deleteInboxEntries(ids) {
  const unique = [...new Set(ids.filter(Boolean))];
  if (!unique.length) return Promise.resolve();
  inboxUndoIds = [];
  return Promise.all(unique.map(async (id) => {
    try {
      const result = await api.removeInboxEntry(id);
      return { id, ok: result !== false };
    } catch {
      return { id, ok: false };
    }
  })).then((results) => {
    const okIds = results.filter((r) => r.ok).map((r) => r.id);
    const failed = results.length - okIds.length;
    const gone = new Set(okIds);
    inboxEntries = inboxEntries.filter((m) => !gone.has(m.id));
    okIds.forEach((id) => inboxSelected.delete(id));
    renderInbox();
    if (failed) {
      showToast({ type: 'warning', title: `${okIds.length} 项已完成，${failed} 项失败，请重试` });
      return;
    }
    if (okIds.length) showInboxUndo(okIds);
  });
}

function deleteInboxEntry(id) {
  return deleteInboxEntries([id]);
}

document.getElementById('inbox-undo-btn').addEventListener('click', () => {
  const ids = inboxUndoIds.slice();
  inboxUndo.hidden = true; inboxUndoIds = [];
  if (inboxUndoTimer) { clearTimeout(inboxUndoTimer); inboxUndoTimer = null; }
  if (ids.length) Promise.all(ids.map((id) => api.undoRemoveInboxEntry(id))).then(() => refreshInbox()).catch(() => {});
});

let inboxTagLib = [];
let inboxTagSession = null;
let inboxTagAnchor = null;
function loadTagPopLibrary(session) {
  const request = ++session.libraryRequest;
  api.inboxTags().then((list) => {
    if (inboxTagSession !== session || request !== session.libraryRequest) return;
    inboxTagLib = list || [];
    renderTagSuggest();
    positionTagPop();
  }).catch(() => {});
}
function openTagPop(m, anchor) {
  const session = { mode: 'item', id: m.id, tags: [...(m.tags || [])], busy: false, libraryRequest: 0 };
  inboxTagSession = session;
  inboxTagErr.textContent = '';
  inboxTagInput.value = '';
  inboxTagInput.readOnly = false;
  // Keep geometry after a filter removes the original row or a refresh replaces it.
  inboxTagAnchor = anchor.getBoundingClientRect();
  inboxTagPop.hidden = false;
  renderTagSuggest();
  positionTagPop();
  loadTagPopLibrary(session);
  inboxTagInput.focus();
}
// 弹层右缘对齐打开时的「#」位置；目标行消失也不跟随其它条目。
function positionTagPop() {
  if (!inboxTagAnchor || inboxTagPop.hidden) return;
  const vr = inboxView.getBoundingClientRect();
  const ar = inboxTagAnchor;
  const h = inboxTagPop.offsetHeight;
  const w = inboxTagPop.offsetWidth;
  let top = ar.bottom - vr.top + 4;
  if (top + h > vr.height - 8) top = ar.top - vr.top - 4 - h;
  top = Math.max(8, Math.min(top, vr.height - h - 8));
  inboxTagPop.style.top = `${top}px`;
  inboxTagPop.style.right = `${Math.min(Math.max(8, vr.right - ar.right), Math.max(8, vr.width - w - 8))}px`;
}
function renderTagSuggest(focusTag = document.activeElement?.dataset?.tag) {
  const session = inboxTagSession;
  if (!session) return;
  const scroll = inboxTagSuggest.scrollTop;
  const q = inboxTagInput.value.trim().replace(/^#+/, '').toLowerCase();
  const names = [...new Set([...inboxTagLib.map((t) => t.name), ...session.tags])]
    .sort((a, b) => a.localeCompare(b, 'zh-Hans-CN'));
  inboxTagSuggest.replaceChildren(...names.filter((name) => !q || name.toLowerCase().includes(q)).map((name) => {
    const selected = session.tags.includes(name);
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'inbox-tag-suggest-item';
    b.dataset.tag = name;
    b.title = '#' + name;
    b.textContent = '#' + name;
    b.setAttribute('aria-pressed', String(selected));
    b.disabled = session.busy || (session.mode !== 'batch' && !selected && session.tags.length >= IQ.MAX_TAGS);
    b.addEventListener('click', (e) => { e.stopPropagation(); changeItemTag(name, selected); });
    return b;
  }));
  if (focusTag) Array.from(inboxTagSuggest.children).find((b) => b.dataset.tag === focusTag && !b.disabled)?.focus({ preventScroll: true });
  inboxTagSuggest.scrollTop = scroll;
}
inboxTagInput.addEventListener('input', () => { renderTagSuggest(); positionTagPop(); });

async function changeItemTag(tag, remove = false, fromInput = false) {
  const session = inboxTagSession;
  if (!session || session.busy) return;
  if (session.mode === 'batch') {
    if (remove) return;
    return applyOrganizeTag(tag, fromInput);
  }
  const focusTag = document.activeElement?.dataset?.tag;
  const inputFocused = document.activeElement === inboxTagInput;
  session.busy = true;
  inboxTagInput.readOnly = true;
  renderTagSuggest();
  let result;
  try { result = await (remove ? api.removeInboxItemTag(session.id, tag) : api.addInboxTag(session.id, tag)); }
  catch { result = { ok: false, text: '没能修改标签，请重试' }; }
  if (result?.ok) refreshInbox();
  // A completed write belongs to its original item, never a newly opened popup.
  if (inboxTagSession !== session) return;
  session.busy = false;
  inboxTagInput.readOnly = false;
  if (result?.ok) {
    session.tags = [...result.tags];
    inboxTagErr.textContent = '';
    if (fromInput) inboxTagInput.value = '';
    loadTagPopLibrary(session);
  } else inboxTagErr.textContent = result?.text || '没能修改标签';
  renderTagSuggest(focusTag);
  if (inputFocused) inboxTagInput.focus({ preventScroll: true });
  positionTagPop();
}
function submitTag() { return changeItemTag(inboxTagInput.value, false, true); }
function closeTagPop() {
  const returnFocus = inboxTagPop.contains(document.activeElement);
  const targetId = inboxTagSession?.id;
  inboxTagPop.hidden = true;
  inboxTagSession = null;
  inboxTagAnchor = null;
  inboxTagInput.readOnly = false;
  if (returnFocus && !inboxView.hidden) (findInboxRow(targetId)?.querySelector('.inbox-act-tag') || inboxSearch).focus({ preventScroll: true });
}

inboxTagInput.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeTagPop(); return; }
  if (e.key !== 'Enter' || e.isComposing) return;
  e.preventDefault();
  submitTag();
});

inboxSearch.addEventListener('input', () => { inboxFilter.query = inboxSearch.value; clearOrganizeOnFilterChange(); renderInbox(); });
inboxSearch.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); inboxSearch.value = ''; inboxFilter.query = ''; renderInbox(); }
});
inboxTypes.addEventListener('click', (e) => {
  const b = e.target.closest('.inbox-type');
  if (b) setInboxType(b.dataset.type);
});
inboxMore.addEventListener('click', (e) => { e.stopPropagation(); inboxMoreMenu.hidden = !inboxMoreMenu.hidden; });
document.getElementById('inbox-day-chip-x').addEventListener('click', () => setInboxDay(null));
document.getElementById('inbox-clear').addEventListener('click', () => clearInboxFilters());
document.addEventListener('keydown', (e) => {
  if (inboxView.hidden || inboxEditDialog.open || captureTags.open || writerState) return;
  if (inboxDetail.hidden && (e.metaKey || e.ctrlKey) && (e.key === 'f' || e.key === 'F')) { e.preventDefault(); inboxSearch.focus(); inboxSearch.select(); }
  // 0.1.49：焦点不在输入框时 ⌘V 收纳剪贴板
  const typing = e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.isContentEditable);
  if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && (e.key === 'v' || e.key === 'V') && !typing) { e.preventDefault(); captureFromPanel(); }
});
// 录入与面板粘贴共用同一个保存后标签框。只认本次成功返回的 ID。
const capEl = (id) => document.getElementById('capture-tags-' + id);
const captureTags = document.getElementById('inbox-capture-tags');
let captureRequestPending = false;
let captureTagState = null;

// 内层选择与外层已确认草稿分别持有副本；只有外层保存调用写入 IPC。
let capturePickerDraft = null;

function renderCaptureTags() {
  const state = captureTagState;
  if (!state) return;
  const selected = state.tags.length > 0;
  capEl('confirmed').hidden = !selected;
  capEl('toggle').hidden = selected;
  capEl('save').hidden = !selected;
  for (const id of ['toggle', 'edit', 'skip']) capEl(id).disabled = state.saving;
  capEl('save').disabled = state.saving || !selected;
  capEl('picked').replaceChildren(...state.tags.map((name) => {
    const chip = document.createElement('span');
    chip.className = 'inbox-tag-suggest-item';
    chip.textContent = '#' + name;
    return chip;
  }));
  if (capturePickerDraft) renderCapturePicker();
}

function positionCapturePicker() {
  const picker = capEl('picker');
  if (!picker.open) return;
  const parent = captureTags.getBoundingClientRect();
  picker.style.left = Math.max(8, Math.min(parent.left + (parent.width - picker.offsetWidth) / 2,
    window.innerWidth - picker.offsetWidth - 8)) + 'px';
  picker.style.top = Math.max(8, Math.min(parent.top + (parent.height - picker.offsetHeight) / 2,
    window.innerHeight - picker.offsetHeight - 8)) + 'px';
}

function renderCapturePicker() {
  const draft = capturePickerDraft;
  if (!draft || !captureTagState) return;
  const raw = IQ.normalizeTag(capEl('input').value);
  const q = raw.toLowerCase();
  const names = [...new Set([...captureTagState.library, ...draft.created, ...draft.tags])]
    .sort((a, b) => a.localeCompare(b, 'zh-Hans-CN'));
  const has = (name) => draft.tags.some((tag) => tag.toLowerCase() === name.toLowerCase());
  const option = (name, create = false) => {
    const b = document.createElement('button');
    const picked = has(name);
    b.type = 'button';
    b.className = 'inbox-tag-suggest-item';
    b.textContent = (create ? '＋ 新建 #' : '#') + name;
    b.setAttribute('aria-label', create ? '新建标签 ' + name : '#' + name);
    if (!create) b.setAttribute('aria-pressed', String(picked));
    b.disabled = !picked && draft.tags.length >= IQ.MAX_TAGS;
    b.addEventListener('click', () => {
      if (picked) {
        draft.tags = draft.tags.filter((tag) => tag.toLowerCase() !== name.toLowerCase());
        capEl('picker-status').textContent = '';
        renderCapturePicker();
        capEl('input').focus();
      } else stageCaptureTag(name);
    });
    return b;
  };
  const matches = names.filter((name) => !q || name.toLowerCase().includes(q));
  const options = matches.map((name) => option(name));
  if (raw && !names.some((name) => name.toLowerCase() === q)) options.push(option(raw, true));
  capEl('options').replaceChildren(...options);
  capEl('count').textContent = draft.tags.length + ' / ' + IQ.MAX_TAGS;
  positionCapturePicker();
}

function openCapturePicker() {
  const state = captureTagState;
  if (!state || state.saving || capEl('picker').open) return;
  capturePickerDraft = { tags: [...state.tags], created: [] };
  capEl('input').value = '';
  capEl('picker-status').textContent = '';
  renderCapturePicker();
  capEl('picker').showModal();
  positionCapturePicker();
  capEl('input').focus();
}

function closeCapturePicker(focus = true) {
  capturePickerDraft = null;
  if (capEl('picker').open) capEl('picker').close();
  if (focus && captureTagState) (captureTagState.tags.length ? capEl('edit') : capEl('toggle')).focus();
}

function confirmCapturePicker() {
  if (!capturePickerDraft || !captureTagState) return;
  captureTagState.tags = [...capturePickerDraft.tags];
  capEl('status').textContent = '';
  renderCaptureTags();
  closeCapturePicker();
}

function openCaptureTags(result, source) {
  if (inboxView.hidden || !inboxDetail.hidden || captureTags.open ||
      !result?.ok || result.dup || !result.ids?.length) return false;
  const state = { ids: [...result.ids], tags: [], library: [], saving: false };
  captureTagState = state;
  capEl('input').value = '';
  capEl('status').textContent = '';
  capEl('title').textContent = source === 'manual' ? '录入成功' : '粘贴收纳成功';
  const batch = state.ids.length > 1;
  capEl('desc').textContent = batch ? '本次保存了 ' + state.ids.length + ' 项，标签将应用到全部条目。' : '';
  capEl('saved').classList.toggle('capture-tags-single', !batch && result.items?.[0]?.type === 'text');
  closeCapturePicker(false);
  const labels = { file: '文件', image: '图片', link: '链接', text: '文字' };
  capEl('items').replaceChildren(...(result.items || []).slice(0, 2).map((item) => {
    const row = document.createElement('li');
    const kind = document.createElement('span');
    kind.className = 'capture-tags-item-type';
    kind.textContent = item.type === 'text' && item.rich ? '富文本' : (labels[item.type] || '收纳');
    const name = document.createElement('span');
    name.className = 'capture-tags-item-title';
    if (item.preview) {
      name.textContent = item.preview;
    } else {
      name.textContent = batch ? kind.textContent : '已收纳 1 条' + kind.textContent;
      kind.hidden = true;
    }
    row.append(kind, name);
    return row;
  }));
  if (state.ids.length > 2) {
    const more = document.createElement('li');
    more.className = 'capture-tags-item-type';
    more.textContent = '另有 ' + (state.ids.length - 2) + ' 项';
    capEl('items').append(more);
  }
  renderCaptureTags();
  // A new successful receipt replaces transient notices from earlier actions.
  if (toastState && toastState.type !== 'progress' && !toastState.sticky) hideToast();
  captureTags.showModal();
  capEl('title').focus({ preventScroll: true });
  api.inboxTags().then((list) => {
    if (captureTagState !== state) return;
    state.library = (list || []).map((t) => t.name).sort((a, b) => a.localeCompare(b, 'zh-Hans-CN'));
    renderCaptureTags();
  }).catch(() => { /* 输入新标签仍然可用 */ });
  return true;
}

function stageCaptureTag(value) {
  const state = captureTagState;
  const draft = capturePickerDraft;
  if (!state || !draft || state.saving) return false;
  const name = IQ.normalizeTag(value);
  try {
    const known = [...state.library, ...draft.created, ...draft.tags]
      .find((n) => n.toLowerCase() === name.toLowerCase()) || name;
    if (!draft.tags.some((n) => n.toLowerCase() === known.toLowerCase())) {
      draft.tags = IQ.addTag(draft.tags, known);
      if (!state.library.includes(known) && !draft.created.includes(known)) draft.created.push(known);
    }
    capEl('picker-status').textContent = '';
    capEl('input').value = '';
    renderCapturePicker();
    capEl('input').focus();
    return true;
  } catch (error) {
    capEl('picker-status').textContent = error.message;
    positionCapturePicker();
    return false;
  }
}

function closeCaptureTags() {
  if (captureTagState?.saving) return;
  closeCapturePicker(false);
  captureTagState = null;
  if (captureTags.open) captureTags.close();
}

async function saveCaptureTags() {
  const state = captureTagState;
  if (!state || state.saving || capEl('picker').open) return;
  if (!state.tags.length) return;
  state.saving = true;
  renderCaptureTags();
  const results = await Promise.all(state.ids.map(async (id) => {
    try { return await api.addInboxCaptureTags(id, state.tags); }
    catch { return { ok: false, text: '保存失败，请再试一次' }; }
  }));
  const remaining = state.ids.filter((_id, i) => !results[i]?.ok);
  state.saving = false;
  refreshInbox();
  if (!remaining.length) {
    closeCaptureTags();
    showToast({ type: 'success', title: '标签已保存' });
    return;
  }
  const saved = state.ids.length - remaining.length;
  state.ids = remaining;
  capEl('status').textContent = saved ? ('已保存 ' + saved + ' 项，剩余 ' + remaining.length + ' 项可重试。') :
    (results.find((r) => !r?.ok)?.text || '没能保存标签，请重试。');
  renderCaptureTags();
  capEl('save').focus();
}

function escapeCaptureTags() {
  if (!captureTagState || captureTagState.saving) return;
  if (capEl('picker').open) closeCapturePicker();
  else closeCaptureTags();
}

capEl('toggle').addEventListener('click', openCapturePicker);
capEl('edit').addEventListener('click', openCapturePicker);
capEl('confirm').addEventListener('click', confirmCapturePicker);
capEl('input').addEventListener('input', () => { capEl('picker-status').textContent = ''; renderCapturePicker(); });
capEl('input').addEventListener('keydown', (e) => {
  if (e.key !== 'Enter' || e.isComposing) return;
  e.preventDefault();
  stageCaptureTag(capEl('input').value);
});
capEl('save').addEventListener('click', saveCaptureTags);
capEl('skip').addEventListener('click', closeCaptureTags);
capEl('picker').addEventListener('cancel', (e) => { e.preventDefault(); e.stopPropagation(); closeCapturePicker(); });
captureTags.addEventListener('cancel', (e) => { e.preventDefault(); escapeCaptureTags(); });
window.addEventListener('resize', positionCapturePicker);

async function captureFromPanel() {
  if (captureRequestPending || captureTags.open) return;
  captureRequestPending = true;
  const generation = inboxOpenGeneration;
  try {
    const r = await api.captureClipboard();
    refreshInbox();
    if (!r) return;
    const opened = inboxOpenGeneration === generation && openCaptureTags(r, 'clipboard');
    if (!opened && r.text) {
      const type = r.dup ? 'info' : r.ok ? 'success' : r.kind === 'empty' ? 'warning' : 'error';
      showToast({ type, title: r.text });
    }
  } catch {
    showToast({ type: 'error', title: '收纳失败' });
  } finally {
    captureRequestPending = false;
  }
}
document.getElementById('inbox-paste').addEventListener('click', () => captureFromPanel());

// 0.1.62 录入：手动输入或粘贴纯文字，走和粘贴文字同一条入库路径（inbox:addManual）
const composeBox = document.getElementById('inbox-compose');
const composeText = document.getElementById('inbox-compose-text');
const composeCount = document.getElementById('inbox-compose-count');
const composeSave = document.getElementById('inbox-compose-save');
const composeBtn = document.getElementById('inbox-compose-btn');
const COMPOSE_MAX = 20000;
function composeSync() {
  const n = [...composeText.value].length;
  const blank = !composeText.value.trim();
  composeCount.textContent = n ? `${n} / ${COMPOSE_MAX}` : '';
  composeCount.classList.toggle('is-over', n > COMPOSE_MAX);
  composeSave.disabled = blank || n > COMPOSE_MAX;
  composeText.style.height = 'auto';
  composeText.style.height = Math.min(composeText.scrollHeight + 2, 10 * 20 + 16) + 'px';
}
function openCompose() {
  composeBox.hidden = false;
  composeBtn.classList.add('inbox-compose-btn-on');
  composeSync();
  composeText.focus();
}
function closeCompose(clear) {
  composeBox.hidden = true;
  composeBtn.classList.remove('inbox-compose-btn-on');
  if (clear) { composeText.value = ''; composeSync(); }
}
async function saveCompose() {
  if (composeSave.disabled || captureRequestPending || captureTags.open) return;
  captureRequestPending = true;
  const generation = inboxOpenGeneration;
  const text = composeText.value;
  try {
    const r = await api.addInboxManual(text);
    if (r?.ok) {
      closeCompose(true);
      refreshInbox();
      const opened = inboxOpenGeneration === generation && openCaptureTags(r, 'manual');
      if (!opened) showToast({ type: 'success', title: r.text || '已收纳' });
    } else {
      showToast({ type: r?.kind === 'empty' ? 'warning' : 'error', title: r?.text || '收纳失败' });
    }
  } catch {
    showToast({ type: 'error', title: '收纳失败' });
  } finally {
    captureRequestPending = false;
  }
}
composeBtn.addEventListener('click', () => { if (composeBox.hidden) openCompose(); else closeCompose(false); });
composeText.addEventListener('input', composeSync);
composeText.addEventListener('paste', (e) => {
  // 只取纯文本，图片和富文本格式丢弃
  const t = e.clipboardData && e.clipboardData.getData('text/plain');
  e.preventDefault();
  if (!t) return;
  composeText.setRangeText(t, composeText.selectionStart, composeText.selectionEnd, 'end');
  composeSync();
});
composeText.addEventListener('keydown', (e) => {
  if (e.isComposing) return;
  if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') { e.preventDefault(); saveCompose(); }
  else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeCompose(true); }
});
composeSave.addEventListener('click', saveCompose);
document.getElementById('inbox-compose-cancel').addEventListener('click', () => closeCompose(true));
document.addEventListener('click', (e) => {
  if (!inboxMoreMenu.hidden && !e.target.closest('.inbox-more-wrap')) inboxMoreMenu.hidden = true;
  if (!inboxTagPop.hidden && !e.target.closest('#inbox-tagpop') && !e.target.closest('.inbox-act-tag')) closeTagPop();
});

// 日历联动：收纳面板里的月历（主界面月历同样画小圆点）。只有收纳面板打开时点日期才筛到当天。
function syncInboxPresets() {
  const r = inboxFilter.range;
  for (const b of document.querySelectorAll('.inbox-preset')) {
    const p = b.dataset.preset;
    const on = p === 'custom' ? Boolean(r && !r.preset) : Boolean(r && r.preset === p);
    b.classList.toggle('is-active', on);
  }
}
function renderMiniCal() {
  syncInboxPresets();
  const scopeDays = new Set(IQ.scopeEntries(inboxEntries, inboxFilter.type).map(IQ.entryDayKey));
  if (!miniMonth) { const n = new Date(); miniMonth = { y: n.getFullYear(), m: n.getMonth() }; }
  const { y, m } = miniMonth;
  inboxMiniTitle.textContent = `${y}年${m + 1}月`;
  inboxMiniGrid.textContent = '';
  for (const w of ['一', '二', '三', '四', '五', '六', '日']) { const h = document.createElement('span'); h.className = 'inbox-minical-dow'; h.textContent = w; inboxMiniGrid.appendChild(h); }
  const first = new Date(y, m, 1);
  const lead = (first.getDay() + 6) % 7;
  for (let i = 0; i < lead; i += 1) inboxMiniGrid.appendChild(document.createElement('span'));
  const daysIn = new Date(y, m + 1, 0).getDate();
  const todayKey = IQ.dayKeyOf(new Date());
  const nowD = new Date(); const todayMs = new Date(nowD.getFullYear(), nowD.getMonth(), nowD.getDate()).getTime();
  for (let d = 1; d <= daysIn; d += 1) {
    const key = `${y}-${m + 1}-${d}`;
    const b = document.createElement('button');
    b.type = 'button';
    const r = inboxFilter.range;
    const t = new Date(y, m, d).getTime();
    const future = t > todayMs;
    const isEnd = inboxPickStart ? key === inboxPickStart : Boolean(r && (key === r.from || key === r.to));
    const inSel = !inboxPickStart && r && IQ.inRange({ createdMs: t }, r);
    b.className = 'inbox-minical-day' + (scopeDays.has(key) ? ' has-inbox' : ' no-inbox') + (isEnd ? ' is-active' : (inSel ? ' is-in-range' : '')) + (key === todayKey ? ' is-today' : '') + (future ? ' is-future' : '');
    if (future) b.disabled = true;
    b.dataset.day = key;
    const num = document.createElement('span'); num.textContent = String(d);
    b.appendChild(num);
    if (scopeDays.has(key)) { const dot = document.createElement('span'); dot.className = 'inbox-dot'; b.appendChild(dot); }
    b.addEventListener('click', (ev) => {
      ev.stopPropagation();
      if (inboxView.hidden || b.disabled) return;
      const before = inboxPickStart && IQ.makeRange(inboxPickStart, key).from === key && key !== inboxPickStart;
      if (!inboxPickStart || before) { inboxPickStart = key; renderMiniCal(); return; }
      const range = IQ.makeRange(inboxPickStart, key);
      setInboxRange(range);
      closeInboxRangePop(false);
    });
    inboxMiniGrid.appendChild(b);
  }
}
document.getElementById('inbox-cal-toggle').addEventListener('click', (ev) => {
  ev.stopPropagation();
  if (!inboxMiniCal.hidden) { closeInboxRangePop(false); return; }
  const tb = document.getElementById('inbox-toolbar').getBoundingClientRect();
  inboxMiniCal.style.top = `${Math.round(tb.bottom - inboxView.getBoundingClientRect().top + 4)}px`;
  inboxPickStart = null;
  // 0.1.47：已有区间时直接展开月历把区间标出来，月份跳到区间终点所在月
  const cur = inboxFilter.range;
  inboxCustom.hidden = false; // 0.1.47：月历始终可见
  if (cur) { const e = cur.to.split('-').map(Number); miniMonth = { y: e[0], m: e[1] - 1 }; }
  inboxMiniCal.hidden = false;
  document.getElementById('inbox-cal-toggle').classList.add('is-active');
  renderMiniCal();
});
for (const btn of document.querySelectorAll('.inbox-preset')) {
  btn.addEventListener('click', (ev) => {
    ev.stopPropagation();
    if (btn.dataset.preset === 'custom') {
      inboxCustom.hidden = false;
      inboxPickStart = null;
      renderMiniCal();
      return;
    }
    setInboxRange(IQ.presetRange(btn.dataset.preset, new Date()));
    closeInboxRangePop(false);
  });
}
inboxMiniCal.addEventListener('click', (ev) => ev.stopPropagation());
document.addEventListener('click', () => closeInboxRangePop(false));
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !inboxMiniCal.hidden) { e.preventDefault(); e.stopImmediatePropagation(); closeInboxRangePop(false); }
}, true);
document.getElementById('inbox-minical-prev').addEventListener('click', (ev) => { ev.stopPropagation(); const d = new Date(miniMonth.y, miniMonth.m - 1, 1); miniMonth = { y: d.getFullYear(), m: d.getMonth() }; renderMiniCal(); });
document.getElementById('inbox-minical-next').addEventListener('click', (ev) => { ev.stopPropagation(); const d = new Date(miniMonth.y, miniMonth.m + 1, 1); miniMonth = { y: d.getFullYear(), m: d.getMonth() }; renderMiniCal(); });

function paintCalendarInboxDays() {
  for (const cell of grid.querySelectorAll('.cell')) {
    const has = inboxDateLinkEnabled && inboxDaySet.has(cell.dataset.day);
    cell.classList.toggle('has-inbox', has);
    let dot = cell.querySelector('.cell-inbox-dot');
    if (has && !dot) { dot = document.createElement('span'); dot.className = 'cell-inbox-dot'; cell.appendChild(dot); }
    if (!has && dot) dot.remove();
    decorateInboxCell(cell);
  }
}
function refreshInboxDays() {
  // The independent inbox's own date filter keeps its markers while unlinked.
  if (!inboxDateLinkEnabled && inboxView.hidden) return Promise.resolve();
  return Promise.all([api.inboxDays(), api.inboxDayCounts ? api.inboxDayCounts().catch(() => ({})) : Promise.resolve({})]).then(([keys, counts]) => {
    inboxDaySet = new Set(keys || []);
    inboxDayCounts = counts || {};
    paintCalendarInboxDays();
    if (!inboxMiniCal.hidden) renderMiniCal();
  }).catch(() => {});
}
function applyInboxDateLinkEnabled(value) {
  const enabled = value !== false;
  if (inboxDateLinkEnabled !== enabled) {
    inboxDateLinkEnabled = enabled;
    hideIconTooltip();
  }
  document.documentElement.toggleAttribute('data-calendar-inbox-unlinked', !enabled);
  paintCalendarInboxDays();
  if (enabled) refreshInboxDays();
}

function findInboxRow(id) {
  return Array.from(inboxList.querySelectorAll('.inbox-row')).find((row) => row.dataset.id === id);
}

function refreshInbox() {
  refreshInboxDays();
  if (inboxView.hidden) return Promise.resolve();
  const redraw = (entries) => {
    const row = document.activeElement?.closest('.inbox-row');
    const focused = row === document.activeElement && inboxList.contains(row);
    const scrollTop = inboxList.scrollTop;
    renderInbox(entries);
    if (!inboxTagPop.hidden) inboxList.scrollTop = scrollTop;
    if (focused && !inboxView.hidden && inboxDetail.hidden) {
      (findInboxRow(row.dataset.id) || inboxSearch).focus({ preventScroll: true });
      inboxList.scrollTop = scrollTop;
    }
  };
  return api.listInbox().then(redraw).catch(() => redraw([]));
}

function isOrganizeMode() {
  return inboxView.dataset.mode === 'organize';
}

function shownInboxIds() {
  return IQ.filterEntries(inboxEntries, inboxFilter).map((m) => m.id);
}

function selectedInShown() {
  return IQ.visibleSelectedIds([...inboxSelected], shownInboxIds());
}

function setOrganizeSelected(id, on) {
  if (on) inboxSelected.add(id); else inboxSelected.delete(id);
  const row = findInboxRow(id);
  if (row) {
    row.classList.toggle('is-selected', inboxSelected.has(id));
    const check = row.querySelector('.inbox-row-check');
    if (check) check.checked = inboxSelected.has(id);
  }
  syncOrganizeBar();
}

function syncOrganizeBar() {
  const bar = document.getElementById('inbox-organize-bar');
  if (!bar) return;
  if (!isOrganizeMode()) {
    bar.hidden = true;
    inboxList.classList.remove('has-organize-bar');
    return;
  }
  const visible = new Set(shownInboxIds());
  for (const id of [...inboxSelected]) {
    if (!visible.has(id)) inboxSelected.delete(id);
  }
  const ids = [...inboxSelected];
  bar.hidden = ids.length === 0;
  document.getElementById('inbox-organize-picked').textContent = `已选 ${ids.length} 项`;
  document.getElementById('inbox-organize-archive').textContent = inboxFilter.type === 'archived' ? '恢复' : '归档';
  inboxList.classList.toggle('has-organize-bar', !bar.hidden);
}

function clearOrganizeSelection() {
  inboxSelected.clear();
  syncOrganizeBar();
}

function openOrganizeView() {
  if (inboxView.hidden || !inboxDetail.hidden) return;
  closeCompose(true);
  closeTagPop();
  closeInboxRangePop(false);
  inboxMoreMenu.hidden = true;
  inboxView.dataset.mode = 'organize';
  inboxTitle.textContent = '整理';
  inboxBack.textContent = '‹ 返回';
  inboxBack.setAttribute('aria-label', '返回收纳');
  clearOrganizeSelection();
  renderInbox();
}

function exitOrganizeView() {
  if (!isOrganizeMode()) return;
  if (typeof window.closeInboxOrganizeAi === 'function') window.closeInboxOrganizeAi();
  closeTagPop();
  clearOrganizeSelection();
  delete inboxView.dataset.mode;
  inboxTitle.textContent = '收纳';
  inboxBack.textContent = '‹ 返回';
  inboxBack.removeAttribute('aria-label');
  renderInbox();
}

async function archiveSelectedInbox() {
  const ids = selectedInShown();
  if (!ids.length || inboxOrganizeBusy) return;
  const archived = inboxFilter.type !== 'archived';
  inboxOrganizeBusy = true;
  try {
    const results = await Promise.all(ids.map(async (id) => {
      try { return { id, result: await api.setInboxArchived(id, archived) }; }
      catch { return { id, result: { ok: false } }; }
    }));
    const okIds = results.filter((r) => r.result?.ok).map((r) => r.id);
    const failed = results.length - okIds.length;
    okIds.forEach((id) => inboxSelected.delete(id));
    await refreshInbox();
    if (failed) showToast({ type: 'warning', title: `${okIds.length} 项已完成，${failed} 项失败，请重试` });
    else showToast({ type: 'success', title: archived ? (okIds.length === 1 ? '已归档' : `已归档 ${okIds.length} 项`) : (okIds.length === 1 ? '已恢复收纳' : `已恢复 ${okIds.length} 项`) });
  } catch (error) {
    showToast({ type: 'warning', title: error.message || '操作失败，请重试' });
  } finally {
    inboxOrganizeBusy = false;
  }
}

async function applyOrganizeTag(tag, fromInput = false) {
  const session = inboxTagSession;
  if (!session || session.mode !== 'batch' || session.busy) return;
  const entries = IQ.filterEntries(inboxEntries, inboxFilter).filter((m) => session.ids.includes(m.id));
  let classified;
  try { classified = IQ.classifyBatchAddTag(entries, tag); }
  catch (error) { inboxTagErr.textContent = error.message || '标签无效'; return; }
  session.busy = true;
  inboxTagInput.readOnly = true;
  renderTagSuggest();
  let failed = 0;
  for (const entry of classified.add) {
    try {
      const result = await api.addInboxTag(entry.id, classified.tag);
      if (!result?.ok) failed += 1;
    } catch { failed += 1; }
  }
  if (inboxTagSession !== session) return;
  session.busy = false;
  inboxTagInput.readOnly = false;
  if (fromInput) inboxTagInput.value = '';
  await refreshInbox();
  if (inboxTagSession !== session) return;
  const added = Math.max(0, classified.add.length - failed);
  if (failed) {
    showToast({ type: 'warning', title: `${added} 项已完成，${failed} 项失败，请重试` });
  } else {
    showToast({
      type: 'success',
      title: IQ.formatBatchAddTagMessage({
        tag: classified.tag,
        addedCount: added,
        skippedExistingCount: classified.skippedExisting.length,
        skippedFullCount: classified.skippedFull.length
      }) || '已添加标签'
    });
  }
  inboxTagErr.textContent = failed ? '部分条目添加失败' : '';
  loadTagPopLibrary(session);
  renderTagSuggest();
  if (fromInput) inboxTagInput.focus({ preventScroll: true });
  positionTagPop();
}

function openOrganizeTagPop(anchor) {
  const ids = selectedInShown();
  if (!ids.length) return;
  const session = { mode: 'batch', ids, tags: [], busy: false, libraryRequest: 0 };
  inboxTagSession = session;
  inboxTagErr.textContent = '';
  inboxTagInput.value = '';
  inboxTagInput.readOnly = false;
  inboxTagAnchor = anchor.getBoundingClientRect();
  inboxTagPop.hidden = false;
  renderTagSuggest();
  positionTagPop();
  loadTagPopLibrary(session);
  inboxTagInput.focus();
}


const inboxImageDetail = document.getElementById('inbox-image-detail');
const inboxImagePreview = document.getElementById('inbox-image-preview');
const inboxImageView = document.getElementById('inbox-image-view');
const inboxImageOpen = document.getElementById('inbox-image-open');
const inboxOcrBtn = document.getElementById('inbox-ocr-btn');
const inboxOcrPlaceholder = document.getElementById('inbox-ocr-placeholder');
const inboxOcrResult = document.getElementById('inbox-ocr-result');
const inboxOcrBody = document.getElementById('inbox-ocr-body');
let imageOcrBusy = false;
let imageOcrSaved = '';

function hideImageDetail() {
  if (!inboxImageDetail) return;
  inboxImageDetail.hidden = true;
  inboxDetailFrame.hidden = false;
  imageOcrBusy = false;
  if (inboxOcrBtn) {
    inboxOcrBtn.disabled = false;
    inboxOcrBtn.textContent = 'OCR 识别';
  }
}

function renderOcrText(text, placeholder) {
  const value = typeof text === 'string' ? text : '';
  if (value) {
    inboxOcrResult.hidden = false;
    inboxOcrResult.textContent = value;
    inboxOcrPlaceholder.hidden = true;
    inboxOcrBody.classList.add('has-result');
  } else {
    inboxOcrResult.hidden = true;
    inboxOcrResult.textContent = '';
    inboxOcrPlaceholder.hidden = false;
    inboxOcrPlaceholder.textContent = placeholder || '暂未进行OCR识别';
    inboxOcrBody.classList.remove('has-result');
  }
}

function showImageDetail(r) {
  inboxDetailFrame.hidden = true;
  inboxDetailFrame.srcdoc = '';
  inboxImageDetail.hidden = false;
  inboxImagePreview.src = r.imageSrc || '';
  imageOcrSaved = typeof r.ocrText === 'string' ? r.ocrText : '';
  renderOcrText(imageOcrSaved, '暂未进行OCR识别');
}

async function openImageFileFromDetail() {
  const id = inboxListOrigin?.id;
  if (!id || !inboxImageDetail || inboxImageDetail.hidden) return;
  await api.openInboxImageFile(id).catch(() => {});
}

async function runImageOcr() {
  const id = inboxListOrigin?.id;
  if (!id || imageOcrBusy || !inboxImageDetail || inboxImageDetail.hidden) return;
  imageOcrBusy = true;
  inboxOcrBtn.disabled = true;
  inboxOcrBtn.textContent = '识别中…';
  try {
    const result = await api.ocrInboxImage(id);
    if (inboxListOrigin?.id !== id || inboxImageDetail.hidden) return;
    if (result && result.ok) {
      imageOcrSaved = typeof result.ocrText === 'string' ? result.ocrText : '';
      renderOcrText(imageOcrSaved, '暂未进行OCR识别');
      return;
    }
    if (imageOcrSaved) {
      renderOcrText(imageOcrSaved);
      return;
    }
    if (result && result.code === 'no-key') renderOcrText('', '还没配置大模型');
    else renderOcrText('', '识别失败，请重试');
  } catch {
    if (imageOcrSaved) renderOcrText(imageOcrSaved);
    else renderOcrText('', '识别失败，请重试');
  } finally {
    imageOcrBusy = false;
    inboxOcrBtn.disabled = false;
    inboxOcrBtn.textContent = 'OCR 识别';
  }
}

function showInboxList() {
  inboxOpenGeneration += 1;
  closeInboxWriter();
  inboxDetailData = null;
  const origin = inboxListOrigin;
  inboxListOrigin = null;
  inboxDetail.hidden = true;
  inboxDetailFrame.srcdoc = '';
  hideImageDetail();
  inboxDetailEdit.hidden = true;
  const stayOrganize = origin?.organize === true;
  if (!stayOrganize) inboxSelected.clear();
  inboxList.hidden = false;
  if (stayOrganize) {
    inboxView.dataset.mode = 'organize';
    inboxTitle.textContent = '整理';
    inboxTitle.removeAttribute('title');
    inboxBack.textContent = '‹ 返回';
    inboxBack.setAttribute('aria-label', '返回收纳');
  } else {
    delete inboxView.dataset.mode;
    inboxTitle.textContent = '收纳';
    inboxTitle.removeAttribute('title');
    inboxBack.textContent = '‹ 返回';
    inboxBack.removeAttribute('aria-label');
  }
  if (!origin) { refreshInbox(); return; }
  if (inboxListNeedsRender) renderInbox();
  // A list update can replace the row: restore by short-lived item ID, not by index.
  (findInboxRow(origin.id) || inboxSearch).focus({ preventScroll: true });
  inboxList.scrollTop = origin.scrollTop;
}

function openInboxRow(m) {
  if (m.missing) { showToast({ type: 'warning', title: '原文件已移动或删除', detail: '右键可删除这条' }); return; }
  const generation = ++inboxOpenGeneration;
  api.openInboxEntry(m.id).then((r) => {
    if (generation !== inboxOpenGeneration || inboxView.hidden || !inboxDetail.hidden) return;
    if (r && r.imageDetail && findInboxRow(m.id)) {
      inboxListOrigin = { id: m.id, scrollTop: inboxList.scrollTop, organize: isOrganizeMode() };
      closeTagPop();
      closeInboxRangePop(false);
      inboxMoreMenu.hidden = true;
      inboxList.hidden = true;
      inboxDetail.hidden = false;
      inboxView.dataset.mode = 'detail';
      inboxDetailData = r;
      inboxDetailEdit.hidden = false;
      inboxTitle.textContent = r.title || m.displayTitle || m.title || '图片';
      inboxTitle.title = inboxTitle.textContent;
      inboxBack.textContent = '‹ 收纳';
      inboxBack.setAttribute('aria-label', '返回收纳列表');
      inboxBack.focus({ preventScroll: true });
      showImageDetail(r);
      return;
    }
    if (r && typeof r.html === 'string' && findInboxRow(m.id)) {
      hideImageDetail();
      inboxListOrigin = { id: m.id, scrollTop: inboxList.scrollTop, organize: isOrganizeMode() };
      closeTagPop();
      closeInboxRangePop(false);
      inboxMoreMenu.hidden = true;
      inboxList.hidden = true;
      inboxDetail.hidden = false;
      inboxView.dataset.mode = 'detail';
      inboxDetailData = r;
      inboxDetailEdit.hidden = false;
      inboxTitle.textContent = r.title || m.displayTitle || m.title || '文字';
      inboxTitle.title = inboxTitle.textContent;
      inboxBack.textContent = '‹ 收纳';
      inboxBack.setAttribute('aria-label', '返回收纳列表');
      inboxBack.focus({ preventScroll: true });
      inboxDetailFrame.srcdoc = `<!doctype html><meta charset="utf-8"><style>${DETAIL_FRAME_CSS}</style>${r.html}`;
    }
  }).catch(() => {});
}

function openInboxView() {
  closeAllPickers();
  closeSettingsView();
  if (typeof closeReaderView === 'function') closeReaderView();
  appBody.hidden = true;
  inboxView.hidden = false;
  api.setSettingsView(true);
  api.setInboxView(true);
  showInboxList();
}

function openInboxForDay(key) {
  if (!inboxDateLinkEnabled || !key) return;
  setInboxType('all');
  clearInboxFilters();
  setInboxDay(key);
  inboxOpenedFromDay = true;
  openInboxView();
}

function closeInboxView() {
  if (inboxView.hidden || captureTags.open || !requestCloseInboxWriter() || !requestCloseInboxEditor()) return;
  if (inboxOpenedFromDay) { inboxOpenedFromDay = false; setInboxDay(null); }
  inboxOpenGeneration += 1;
  inboxListOrigin = null;
  inboxDetailEdit.hidden = true;
  inboxView.hidden = true;
  inboxSelected.clear();
  delete inboxView.dataset.mode;
  if (typeof window.closeInboxOrganizeAi === 'function') window.closeInboxOrganizeAi();
  inboxList.classList.remove('has-organize-bar');
  inboxDetail.hidden = true;
  inboxDetailFrame.srcdoc = '';
  closeTagPop();
  inboxMoreMenu.hidden = true;
  appBody.hidden = false;
  api.setSettingsView(false);
  api.setInboxView(false);
}

inboxBack.addEventListener('click', () => {
  if (!inboxDetail.hidden) { if (requestCloseInboxWriter()) showInboxList(); return; }
  if (isOrganizeMode()) { exitOrganizeView(); return; }
  closeInboxView();
});
document.getElementById('inbox-organize-btn').addEventListener('click', openOrganizeView);
document.getElementById('inbox-organize-all').addEventListener('click', () => {
  shownInboxIds().forEach((id) => inboxSelected.add(id));
  renderInbox();
});
document.getElementById('inbox-organize-invert').addEventListener('click', () => {
  const next = IQ.invertVisibleIds([...inboxSelected], shownInboxIds());
  inboxSelected.clear();
  next.forEach((id) => inboxSelected.add(id));
  renderInbox();
});
document.getElementById('inbox-organize-tag').addEventListener('click', (e) => {
  e.stopPropagation();
  openOrganizeTagPop(e.currentTarget);
});
document.getElementById('inbox-organize-archive').addEventListener('click', () => { archiveSelectedInbox(); });
document.getElementById('inbox-organize-delete').addEventListener('click', () => { deleteInboxEntries(selectedInShown()); });
inboxButton.addEventListener('click', () => {
  if (!inboxDateLinkEnabled && !appBody.hidden) return;
  if (inboxView.hidden) openInboxView(); else closeInboxView();
});
const inboxEditEl = (id) => document.getElementById('inbox-edit-' + id);
const inboxEditDialog = inboxEditEl('dialog');
const inboxDetailEdit = document.getElementById('inbox-detail-edit');
let inboxDraft = null;
let inboxEditGeneration = 0;
let inboxEditBusy = false;
let inboxEditFocus = null;

function closeInboxEditor() {
  inboxEditGeneration += 1;
  inboxDraft = null;
  if (inboxEditDialog.open) inboxEditDialog.close();
  if (!inboxView.hidden && inboxEditFocus?.isConnected) inboxEditFocus.focus({ preventScroll: true });
  inboxEditFocus = null;
}
function inboxEditorDirty() {
  if (!inboxDraft) return false;
  return inboxEditEl('name').value !== inboxDraft.displayTitle ||
    (inboxDraft.type === 'link' && inboxEditEl('url').value !== inboxDraft.url);
}
function requestCloseInboxEditor() {
  if (inboxEditBusy) return false;
  if (inboxEditDialog.open && inboxEditorDirty()) {
    inboxEditEl('status').textContent = '修改尚未保存。保存后离开，或选择「放弃修改」。';
    inboxEditEl('discard').hidden = false;
    return false;
  }
  closeInboxEditor();
  return true;
}

async function openInboxEditor(id) {
  if (!id || inboxView.hidden || inboxEditBusy || inboxEditDialog.open) return;
  const generation = ++inboxEditGeneration;
  const result = await api.readInboxEdit(id).catch(() => null);
  if (generation !== inboxEditGeneration || inboxView.hidden) return;
  if (!result?.ok) { showToast({ type: 'warning', title: result?.text || '无法打开编辑' }); return; }
  const draft = inboxDraft = result.value;
  inboxEditFocus = document.activeElement;
  inboxEditEl('name').placeholder = draft.title || '';
  inboxEditEl('name').value = draft.displayTitle;
  inboxEditEl('url-row').hidden = draft.type !== 'link';
  inboxEditEl('url').value = draft.url;
  inboxEditEl('undo-url').hidden = !draft.canUndoUrl;
  inboxEditEl('protected').hidden = draft.type !== 'text';
  inboxEditEl('status').textContent = '';
  inboxEditEl('discard').hidden = true;
  if (!inboxEditDialog.open) inboxEditDialog.showModal();
  inboxEditEl('name').focus();
}

async function saveInboxDraft(action) {
  if (!inboxDraft || inboxEditBusy) return;
  const { id, revision, type } = inboxDraft;
  const generation = inboxEditGeneration;
  const payload = { revision, displayTitle: inboxEditEl('name').value };
  if (action === 'undo-url') payload.undoUrl = true;
  else if (type === 'link') payload.url = inboxEditEl('url').value;
  inboxEditBusy = true;
  for (const control of inboxEditEl('form').elements) control.disabled = true;
  try {
    const result = await api.saveInboxEdit(id, payload);
    if (generation !== inboxEditGeneration) return;
    if (!result?.ok) { inboxEditEl('status').textContent = result?.text || '保存失败'; return; }
    closeInboxEditor();
    if (inboxListOrigin?.id === id && !inboxDetail.hidden) {
      const r = await api.openInboxEntry(id);
      if (!inboxDetail.hidden && inboxListOrigin?.id === id && (typeof r?.html === 'string' || r?.imageDetail)) {
        inboxDetailData = r;
        inboxTitle.textContent = r.title || (r.imageDetail ? '图片' : '文字');
        inboxTitle.title = inboxTitle.textContent;
        if (typeof r.html === 'string') {
          inboxDetailFrame.srcdoc = `<!doctype html><meta charset="utf-8"><style>${DETAIL_FRAME_CSS}</style>${r.html}`;
        }
      }
    }
    if (result.changed) showToast({ type: 'success', title: result.indexPending ? '已保存，索引稍后刷新' : '已保存收纳' });
  } catch { if (generation === inboxEditGeneration) inboxEditEl('status').textContent = '保存失败'; }
  finally { inboxEditBusy = false; for (const control of inboxEditEl('form').elements) control.disabled = false; }
}

const wysEl = id => document.getElementById('inbox-wys-' + id);
let inboxDetailData = null;
let inboxWriter = null;
let writerState = null;
let writerBusy = false;
function closeInboxWriter() {
  if (!writerState) return;
  writerState = null;
  inboxWriter?.reset();
  wysEl('title').hidden = true;
  inboxTitle.hidden = false;
  wysEl('panel').hidden = true;
  const imageDetailOpen = inboxImageDetail && !inboxImageDetail.hidden;
  inboxDetailFrame.hidden = imageDetailOpen;
  inboxDetailEdit.hidden = false;
  inboxDetailEdit.focus({ preventScroll: true });
}
function requestCloseInboxWriter() {
  if (!writerState) return true;
  if (writerBusy) return false;
  let dirty = true;
  try { dirty = writerState.title !== wysEl('title').value || (writerState.rich &&
    (inboxWriter.hasPendingPaste() || writerState.initial !== JSON.stringify(inboxWriter.document()))); } catch { /* malformed draft is still unsaved */ }
  if (!dirty) { closeInboxWriter(); return true; }
  wysEl('status').textContent = '修改尚未保存。请保存，或选择「放弃修改」。';
  wysEl('discard').hidden = false;
  return false;
}
function openInboxWriter() {
  const id = inboxListOrigin?.id;
  if (!id) return;
  if (!inboxDetailData || writerState) return;
  try {
    const rich = Boolean(inboxDetailData.document);
    if (rich) {
      inboxWriter ||= window.LanliInboxWriter.createWriter(wysEl('body'), wysEl('toolbar'), (message) => {
        if (writerState?.rich) wysEl('status').textContent = message;
      });
      inboxWriter.begin(inboxDetailData.document, inboxDetailData.attachments);
    }
    const title = inboxTitle.textContent;
    writerState = { id, rich, title, revision: inboxDetailData.revision, initial: rich ? JSON.stringify(inboxWriter.document()) : null };
    wysEl('title').value = title;
    wysEl('title').hidden = false;
    inboxTitle.hidden = true;
    wysEl('panel').hidden = false;
    wysEl('panel').toggleAttribute('data-title-only', !rich);
    wysEl('toolbar').hidden = !rich;
    wysEl('body').hidden = !rich;
    wysEl('link-form').hidden = true;
    wysEl('discard').hidden = true;
    wysEl('status').textContent = '';
    const imageDetailOpen = inboxImageDetail && !inboxImageDetail.hidden;
    inboxDetailFrame.hidden = rich || imageDetailOpen;
    inboxDetailEdit.hidden = true;
    if (rich) inboxWriter.focusForOpen();
    else wysEl('title').focus({ preventScroll: true });
  } catch (e) { showToast({ type: 'warning', title: e.message || '无法打开编辑器' }); }
}
async function saveInboxWriter() {
  if (!writerState || writerBusy) return;
  const { id, revision, rich, title } = writerState;
  if (rich && inboxWriter.hasPendingPaste()) {
    wysEl('status').textContent = '正在读入剪贴板图片，请等读入后再保存。';
    return;
  }
  const displayTitle = wysEl('title').value;
  writerBusy = true;
  wysEl('title').readOnly = true;
  if (rich) inboxWriter.setEditable(false);
  for (const b of wysEl('panel').querySelectorAll('button')) b.disabled = true;
  try {
    const draft = { revision, ...(displayTitle !== title ? { displayTitle } : {}) };
    const bodyDraft = rich ? inboxWriter.saveDraft() : null;
    const result = rich ? await api.saveInboxDocument(id, { ...draft, ...bodyDraft }) :
      (displayTitle === title ? { ok: true } : await api.saveInboxEdit(id, draft));
    if (!result?.ok) { wysEl('status').textContent = result?.text || '保存失败'; return; }
    if (result.changed) {
      const r = await api.openInboxEntry(id).catch(() => null);
      if (writerState?.id !== id) return;
      if (!r?.ok) {
        if (bodyDraft?.newAttachments) {
          if (result.title) inboxTitle.textContent = inboxTitle.title = result.title;
          closeInboxWriter();
          showToast({ type: 'warning', title: '收纳已保存，重新打开可查看附图' });
          return;
        }
        writerState.revision = result.revision;
        wysEl('status').textContent = '收纳已保存；如果预览未刷新，请返回后重新打开。';
        writerState.title = displayTitle;
        if (result.title) inboxTitle.textContent = inboxTitle.title = result.title;
        if (rich) writerState.initial = JSON.stringify(inboxWriter.document());
        return;
      }
      inboxDetailData = r;
      inboxTitle.textContent = inboxTitle.title = r.title || '文字';
      if (rich) inboxDetailFrame.srcdoc = `<!doctype html><meta charset="utf-8"><style>${DETAIL_FRAME_CSS}</style>${r.html}`;
    }
    closeInboxWriter();
  } catch (e) { wysEl('status').textContent = e.message || '保存失败'; }
  finally {
    writerBusy = false;
    wysEl('title').readOnly = false;
    if (rich) inboxWriter.setEditable(true);
    for (const b of wysEl('panel').querySelectorAll('button')) b.disabled = false;
  }
}
inboxDetailEdit.addEventListener('click', openInboxWriter);
inboxImageView.addEventListener('click', openImageFileFromDetail);
inboxImageOpen.addEventListener('click', openImageFileFromDetail);
inboxOcrBtn.addEventListener('click', runImageOcr);
wysEl('cancel').addEventListener('click', requestCloseInboxWriter);
wysEl('discard').addEventListener('click', () => { if (!writerBusy) closeInboxWriter(); });
wysEl('save').addEventListener('click', saveInboxWriter);
wysEl('link').addEventListener('pointerdown', e => e.preventDefault());
wysEl('link').addEventListener('click', () => {
  wysEl('link-form').hidden = false;
  wysEl('href').value = inboxWriter.getLink();
  wysEl('href').focus();
});
wysEl('link-form').addEventListener('submit', e => {
  e.preventDefault();
  if (writerBusy) return;
  if (!inboxWriter.applyLink(wysEl('href').value.trim())) { wysEl('status').textContent = '请输入有效的 HTTP 或 HTTPS 网址。'; return; }
  wysEl('link-form').hidden = true;
  wysEl('status').textContent = '';
});
wysEl('link-cancel').addEventListener('click', () => { wysEl('link-form').hidden = true; inboxWriter.focus(); });
inboxEditDialog.addEventListener('cancel', e => { e.preventDefault(); requestCloseInboxEditor(); });
inboxEditEl('cancel').addEventListener('click', requestCloseInboxEditor);
inboxEditEl('discard').addEventListener('click', () => { if (!inboxEditBusy) closeInboxEditor(); });
inboxEditEl('form').addEventListener('submit', e => { e.preventDefault(); saveInboxDraft(); });
inboxEditEl('undo-url').addEventListener('click', () => saveInboxDraft('undo-url'));
api.onInboxRequestEdit(openInboxEditor);
api.onInboxChanged(() => { refreshInbox(); });
// 右键「删除这条」和悬停 × 走同一条可撤销删除
if (api.onInboxRequestDelete) api.onInboxRequestDelete((id) => deleteInboxEntry(id));
api.onInboxEscape(() => {
  if (captureTags.open) { escapeCaptureTags(); return; }
  if (writerState) { requestCloseInboxWriter(); return; }
  if (inboxEditDialog.open) { requestCloseInboxEditor(); return; }
  if (!inboxDetail.hidden) { showInboxList(); return; }
  if (!composeBox.hidden) { closeCompose(true); return; }
  if (!inboxTagPop.hidden) { closeTagPop(); return; }
  if (!inboxMoreMenu.hidden) { inboxMoreMenu.hidden = true; return; }
  if (inboxSearch.value) { inboxSearch.value = ''; inboxFilter.query = ''; renderInbox(); return; }
  if (isOrganizeMode()) { exitOrganizeView(); return; }
  closeInboxView();
});
let inboxDateLinkPreferenceChanged = false;
api.onInboxDateLinkChanged?.((value) => {
  inboxDateLinkPreferenceChanged = true;
  applyInboxDateLinkEnabled(value);
});
api.getSettings().then((settings) => {
  if (!inboxDateLinkPreferenceChanged) applyInboxDateLinkEnabled(settings?.inboxDateLinkEnabled);
}).catch(() => { if (!inboxDateLinkPreferenceChanged) applyInboxDateLinkEnabled(true); });

api.onOpenPanel((panel) => {
  if (!requestCloseInboxWriter() || (inboxEditDialog.open && !requestCloseInboxEditor())) { api.setSettingsView(true); api.setInboxView(true); return; }
  clearSettingsHighlight();
  if (panel === 'inbox') { openInboxView(); return; }
  closeInboxView();
  if (panel === 'reader' && typeof openReaderView === 'function') { openReaderView(); return; }
  if (typeof closeReaderView === 'function') closeReaderView();
  if (panel === 'settings') { openSettingsView(); return; }
  closeSettingsView();
  if (panel === 'calendar') return;
  if (panel === 'clocks') openClockEditor();
  if (panel === 'weather') openWeatherPicker();
  if (panel === 'almanac') openAlmanacPicker();
});

document.addEventListener('pointerdown', clearSettingsHighlight, true);
document.addEventListener('pointerdown', hideIconTooltip, true);
window.addEventListener('blur', clearSettingsHighlight);
window.addEventListener('blur', hideIconTooltip);

document.documentElement.addEventListener('mouseenter', () => {
  clearSettingsHighlight();
  api.pointerEnter();
  if (pointerInside) return;
  pointerInside = true;
  refreshState();
});

document.documentElement.addEventListener('mouseleave', () => {
  pointerInside = false;
  api.pointerLeave();
});

// The main process resets the browsing month whenever the panel moves from
// hidden to visible. Pick that state up as soon as the window appears.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') pointerInside = false;
  if (document.visibilityState === 'visible') {
    refreshState();
    refreshWeather();
  }
});

window.addEventListener('focus', () => {
  clearSettingsHighlight();
  refreshState();
});

api.onTick((payload) => {
  if (!payload) return;
  if (Number.isInteger(payload.openSeq) && payload.openSeq !== lastOpenSeq) {
    clearSelection();
    lastOpenSeq = payload.openSeq;
    refreshState();
  }
  if (payload.almanac) todayAlmanac = payload.almanac;
  showAlmanac();
  renderViewSubtitle(payload.viewSubtitle);
  renderClockList(payload.clocks);
});

loadVersion();
refreshState();
if (document.visibilityState === 'visible') refreshWeather();


// ===== 0.1.56 标签管理（契约 docs/changes/0.1.56-tag-manager.md C 段）=====
const tagsNew = document.getElementById('tags-new');
const tagsNewErr = document.getElementById('tags-new-err');
const tagsList = document.getElementById('tags-list');
const tagsEmpty = document.getElementById('tags-empty');

function tagDeleteText(name, count) { return `删除 #${name}？${count} 项会去掉这个标签，条目本身保留`; }

function renderTagManager(list) {
  if (!list) { api.inboxTags().then((l) => renderTagManager(l || [])).catch(() => {}); return; }
  tagsList.textContent = '';
  tagsEmpty.hidden = list.length > 0;
  for (const t of list) tagsList.appendChild(tagRow(t));
}

function tagRow(t) {
  const row = document.createElement('div');
  row.className = 'tag-row';
  row.dataset.id = t.id;
  row.dataset.name = t.name;
  const showNormal = () => {
    row.className = 'tag-row';
    row.textContent = '';
    const name = document.createElement('span'); name.className = 'tag-row-name'; name.textContent = '#' + t.name; name.title = '#' + t.name;
    const count = document.createElement('span'); count.className = 'tag-row-count'; count.textContent = `${t.count} 项`;
    const ren = document.createElement('button'); ren.type = 'button'; ren.className = 'tag-row-btn tag-row-rename'; ren.textContent = '改名';
    const del = document.createElement('button'); del.type = 'button'; del.className = 'tag-row-btn tag-row-delete'; del.textContent = '删除';
    ren.addEventListener('click', showRename);
    del.addEventListener('click', showDelete);
    row.append(name, count, ren, del);
  };
  const showRename = () => {
    row.className = 'tag-row is-editing';
    row.textContent = '';
    const input = document.createElement('input'); input.type = 'text'; input.className = 'tag-row-input'; input.maxLength = 9; input.value = t.name;
    const err = document.createElement('div'); err.className = 'tag-row-err';
    let done = false;
    const save = () => {
      if (done) return;
      const v = input.value;
      if (!v.trim().replace(/^#+/, '').trim() || v.trim().replace(/^#+/, '').trim() === t.name) { done = true; showNormal(); return; }
      api.inboxTagRename(t.id, v).then((r) => {
        if (r && r.ok) { done = true; renderTagManager(r.tags); refreshInboxIfOpen(); }
        else { err.textContent = (r && r.text) || '没改成'; input.focus(); }
      }).catch(() => {});
    };
    input.addEventListener('keydown', (e) => {
      if (e.isComposing) return;
      if (e.key === 'Enter') { e.preventDefault(); save(); }
      else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); done = true; showNormal(); }
    });
    input.addEventListener('blur', () => { if (!err.textContent) save(); });
    input.addEventListener('input', () => { err.textContent = ''; });
    row.append(input, err);
    input.focus(); input.select();
  };
  const showDelete = () => {
    row.className = 'tag-row tag-confirm is-confirm';
    row.textContent = '';
    const text = document.createElement('span'); text.className = 'tag-confirm-text'; text.textContent = tagDeleteText(t.name, t.count);
    const cancel = document.createElement('button'); cancel.type = 'button'; cancel.className = 'tag-confirm-cancel'; cancel.textContent = '取消';
    const ok = document.createElement('button'); ok.type = 'button'; ok.className = 'tag-confirm-ok'; ok.textContent = '删除';
    cancel.addEventListener('click', showNormal);
    ok.addEventListener('click', () => {
      api.inboxTagDelete(t.id).then((r) => { if (r && r.ok) { renderTagManager(r.tags); refreshInboxIfOpen(); } }).catch(() => {});
    });
    row.append(text, cancel, ok);
  };
  showNormal();
  return row;
}

function addTagFromManager() {
  const v = tagsNew.value;
  if (!v.trim()) return;
  api.inboxTagCreate(v).then((r) => {
    if (r && r.ok) { tagsNew.value = ''; tagsNewErr.textContent = ''; renderTagManager(r.tags); }
    else tagsNewErr.textContent = (r && r.text) || '没加上';
  }).catch(() => {});
}
document.getElementById('tags-add-btn').addEventListener('click', addTagFromManager);
tagsNew.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); addTagFromManager(); } });
tagsNew.addEventListener('input', () => { tagsNewErr.textContent = ''; });

function refreshInboxIfOpen() { if (typeof refreshInbox === 'function' && !inboxView.hidden) refreshInbox(); }

// 收纳页右键「删除这个标签」：先就地确认，再走同一套删除逻辑。
const inboxTagConfirm = document.getElementById('inbox-tag-confirm');
const inboxTagConfirmText = document.getElementById('inbox-tag-confirm-text');
let inboxTagConfirmName = null;
function askDeleteTag(name) {
  api.inboxTags().then((list) => {
    const t = (list || []).find((x) => x.name === name);
    if (!t) return;
    inboxTagConfirmName = t.id;
    inboxTagConfirmText.textContent = tagDeleteText(t.name, t.count);
    inboxTagConfirm.hidden = false;
  }).catch(() => {});
}
document.getElementById('inbox-tag-confirm-cancel').addEventListener('click', () => { inboxTagConfirm.hidden = true; inboxTagConfirmName = null; });
document.getElementById('inbox-tag-confirm-ok').addEventListener('click', () => {
  const id = inboxTagConfirmName;
  inboxTagConfirm.hidden = true; inboxTagConfirmName = null;
  if (id) api.inboxTagDelete(id).then(() => refreshInbox()).catch(() => {});
});
if (api.onInboxRequestTagDelete) api.onInboxRequestTagDelete((name) => askDeleteTag(name));

// 0.1.56 T6b：弹层底部「管理标签…」→ 设置页「标签」tab
document.getElementById('inbox-tagpop-manage').addEventListener('click', (e) => {
  e.stopPropagation();
  closeTagPop();
  openSettingsView();
  selectSettingsTab('tags');
});
