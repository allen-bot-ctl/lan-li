'use strict';

// Pure world-clock logic for the right-hand orange pane. This module has no
// Electron dependency and never touches the filesystem or network, so it can
// be required directly by `node --test`. Every external fact (supported IANA
// zones, the current instant, the local zone) is passed in by the caller.

const WEEKDAY_NAMES = {
  Sun: '星期日',
  Mon: '星期一',
  Tue: '星期二',
  Wed: '星期三',
  Thu: '星期四',
  Fri: '星期五',
  Sat: '星期六'
};

const MENU_TITLE_PATTERN =
  /^(?:(?:[1-9]|1[0-2])月(?:[1-9]|[12]\d|3[01])日 )?(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d$/;

const DEFAULT_WORLD_CLOCK = Object.freeze({
  id: 'Asia/Shanghai',
  label: '北京'
});

const MAX_LABEL_LENGTH = 40;
const MAX_SEARCH_RESULTS = 40;

// Deliberately small and offline. Rows may share an IANA id (洛杉矶/旧金山):
// duplicates are rejected by id, while the label the user picked is stored
// as-is.
const CITY_CATALOG = Object.freeze([
  { id: 'Asia/Shanghai', label: '北京', aliases: ['上海', '中国'] },
  { id: 'Asia/Tokyo', label: '东京', aliases: [] },
  { id: 'Asia/Seoul', label: '首尔', aliases: ['韩国'] },
  { id: 'Asia/Singapore', label: '新加坡', aliases: [] },
  { id: 'Asia/Hong_Kong', label: '香港', aliases: [] },
  { id: 'Asia/Taipei', label: '台北', aliases: [] },
  { id: 'Asia/Bangkok', label: '曼谷', aliases: [] },
  { id: 'Asia/Kolkata', label: '新德里', aliases: ['德里', '印度'] },
  { id: 'Asia/Dubai', label: '迪拜', aliases: [] },
  { id: 'Europe/Moscow', label: '莫斯科', aliases: [] },
  { id: 'Europe/London', label: '伦敦', aliases: [] },
  { id: 'Europe/Paris', label: '巴黎', aliases: [] },
  { id: 'Europe/Berlin', label: '柏林', aliases: [] },
  { id: 'America/New_York', label: '纽约', aliases: [] },
  { id: 'America/Los_Angeles', label: '洛杉矶', aliases: [] },
  { id: 'America/Los_Angeles', label: '旧金山', aliases: ['三藩市'] },
  { id: 'America/Chicago', label: '芝加哥', aliases: [] },
  { id: 'America/Vancouver', label: '温哥华', aliases: [] },
  { id: 'America/Toronto', label: '多伦多', aliases: [] },
  { id: 'Australia/Sydney', label: '悉尼', aliases: [] },
  { id: 'Pacific/Auckland', label: '奥克兰', aliases: [] },
  { id: 'America/Sao_Paulo', label: '圣保罗', aliases: [] },
  { id: 'UTC', label: 'UTC', aliases: ['协调世界时'] }
]);

function pad2(value) {
  return String(value).padStart(2, '0');
}

function defaultSupportedValuesOf() {
  return supportedTimeZoneList();
}

function supportedTimeZoneList() {
  try {
    if (typeof Intl.supportedValuesOf === 'function') {
      return Intl.supportedValuesOf('timeZone');
    }
  } catch {
    // Older ICU builds may not expose supportedValuesOf.
  }
  return [];
}

function defaultLocalTimeZone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

function asSupportedList(supportedValuesOf) {
  if (typeof supportedValuesOf === 'function') {
    try {
      const value = supportedValuesOf('timeZone');
      return Array.isArray(value) ? value : [];
    } catch {
      return [];
    }
  }
  return Array.isArray(supportedValuesOf) ? supportedValuesOf : [];
}

// Intl.DateTimeFormat is the ground truth, not supportedValuesOf: the list
// canonicalises aliases (Asia/Kolkata appears as Asia/Calcutta on some ICU
// builds) and omits UTC. The optional list is accepted for call-site symmetry
// but never lets an unknown id through.
function isValidTimeZone(id, supportedValuesOf) {
  void supportedValuesOf;
  if (typeof id !== 'string') return false;
  const zone = id.trim();
  if (!zone || zone.length > 80) return false;

  try {
    new Intl.DateTimeFormat('en-US', {
      timeZone: zone,
      calendar: 'gregory',
      numberingSystem: 'latn'
    });
    return true;
  } catch {
    return false;
  }
}

function sanitizeLabel(label, fallbackId) {
  if (typeof label === 'string') {
    const trimmed = label.trim().slice(0, MAX_LABEL_LENGTH);
    if (trimmed) return trimmed;
  }
  return fallbackId;
}

function getFormatter(timeZone) {
  return new Intl.DateTimeFormat('en-US', {
    timeZone,
    calendar: 'gregory',
    numberingSystem: 'latn',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
    weekday: 'short'
  });
}

function zonedParts(date, timeZone) {
  const parts = getFormatter(timeZone).formatToParts(date);
  const values = {};
  for (const part of parts) {
    if (part.type !== 'literal') values[part.type] = part.value;
  }
  return {
    year: Number(values.year),
    month: Number(values.month),
    day: Number(values.day),
    hour: Number(values.hour),
    minute: Number(values.minute),
    second: Number(values.second),
    weekday: values.weekday
  };
}

// Format the current instant in a specific IANA zone. Local time is not part
// of this card, so the caller only supplies the clock's own zone.
function formatClock(now, timeZone) {
  if (!(now instanceof Date) || Number.isNaN(now.getTime())) return null;
  if (!isValidTimeZone(timeZone)) return null;

  const zone = zonedParts(now, timeZone);

  return {
    time: `${pad2(zone.hour)}:${pad2(zone.minute)}:${pad2(zone.second)}`,
    date: `${zone.month}月${zone.day}日`,
    weekday: WEEKDAY_NAMES[zone.weekday] || ''
  };
}

// Compact wall-clock time for the right-hand clock list: HH:mm, no seconds.
function formatClockTime(now, timeZone) {
  if (!(now instanceof Date) || Number.isNaN(now.getTime())) return '';
  if (!isValidTimeZone(timeZone)) return '';

  const zone = zonedParts(now, timeZone);
  return `${pad2(zone.hour)}:${pad2(zone.minute)}`;
}

function offsetMinutesAt(now, timeZone) {
  const zone = zonedParts(now, timeZone);
  const wallAsUtc = Date.UTC(
    zone.year,
    zone.month - 1,
    zone.day,
    zone.hour,
    zone.minute,
    zone.second
  );
  return Math.round((wallAsUtc - now.getTime()) / 60000);
}

function dayNumber(parts) {
  return Math.round(Date.UTC(parts.year, parts.month - 1, parts.day) / 86400000);
}

// Human-readable offset against the host zone, e.g. 快 1 小时 / 慢 13 小时.
// Half-hour zones split into hours and minutes so 新德里 reads 快 5 小时 30 分.
// Returns an empty string when the two zones agree or the value is not finite.
function formatClockOffset(offsetMinutes) {
  if (!Number.isFinite(offsetMinutes) || offsetMinutes === 0) return '';
  const abs = Math.abs(offsetMinutes);
  const h = Math.floor(abs / 60);
  const m = abs % 60;
  const word = offsetMinutes > 0 ? '快' : '慢';
  return m ? (h ? `${word} ${h} 小时 ${m} 分` : `${word} ${m} 分`) : `${word} ${h} 小时`;
}

// Relative label shown under each city: the 快/慢 offset against the local
// zone, or the city's own 月/日 when it is on a different calendar day. Same-zone cities show 当前时区 (0.1.55, was 本地); a zero offset reads 时间相同.
// dayText/dayDelta still expose the calendar-day difference for callers.
function describeClockRelative(now, timeZone, localTimeZone) {
  if (!(now instanceof Date) || Number.isNaN(now.getTime())) return null;
  if (!isValidTimeZone(timeZone) || !isValidTimeZone(localTimeZone)) return null;

  const zone = zonedParts(now, timeZone);
  const local = zonedParts(now, localTimeZone);
  const dayDelta = dayNumber(zone) - dayNumber(local);
  const isLocal = timeZone.trim() === localTimeZone.trim();
  const dayText = dayDelta > 0 ? '明天' : dayDelta < 0 ? '昨天' : '';
  const offsetMinutes = offsetMinutesAt(now, timeZone) - offsetMinutesAt(now, localTimeZone);
  const offsetText = formatClockOffset(offsetMinutes);
  // 0.1.54: a city on a different calendar day shows its own date (月/日)
  // instead of the 快/慢 offset; same-day cities keep the offset text.
  const dateText = `${zone.month}/${zone.day}`;
  const text = isLocal ? '当前时区' : (dayDelta !== 0 ? dateText : (offsetText || '时间相同'));

  return {
    dayText,
    dayDelta,
    offsetMinutes,
    offsetText,
    dateText,
    isLocal,
    text
  };
}

// Menu bar title in a specific IANA zone. Same format as
// calendar.formatMenuTitle: month/day not zero-padded, HH:mm:ss zero-padded.
// `localTimeZone` is only used when `timeZone` is unset/invalid. Pass
// `{ showDate: false }` to drop the date part and keep only HH:mm:ss.
function formatMenuTitleInZone(date, timeZone, localTimeZone, options) {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) return '';
  const localZone = isValidTimeZone(localTimeZone)
    ? localTimeZone.trim()
    : defaultLocalTimeZone();
  const zone = isValidTimeZone(timeZone) ? timeZone.trim() : localZone;
  if (!isValidTimeZone(zone)) return '';

  const parts = zonedParts(date, zone);
  const time = `${pad2(parts.hour)}:${pad2(parts.minute)}:${pad2(parts.second)}`;
  if (options && options.showDate === false) return time;
  return `${parts.month}月${parts.day}日 ` + time;
}

const TRAY_WEEKDAY_ZH = {
  Sun: '日',
  Mon: '一',
  Tue: '二',
  Wed: '三',
  Thu: '四',
  Fri: '五',
  Sat: '六'
};

function formatCompactTrayClock(date, timeZone, localTimeZone) {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) return null;
  const zone = isValidTimeZone(timeZone) ? timeZone.trim() :
    (isValidTimeZone(localTimeZone) ? localTimeZone.trim() : defaultLocalTimeZone());
  if (!isValidTimeZone(zone)) return null;
  const p = zonedParts(date, zone);
  return { seconds: pad2(p.second), day: pad2(p.day), weekday: '周' + TRAY_WEEKDAY_ZH[p.weekday],
    time: pad2(p.hour) + ':' + pad2(p.minute) };
}

// Tray tooltip in a specific IANA zone: `${year}年${month}月${day}日 周${X}`.
// Zone resolution matches formatMenuTitleInZone exactly. Illegal input → ''.
function formatTrayTooltipInZone(date, timeZone, localTimeZone) {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) return '';
  const localZone = isValidTimeZone(localTimeZone)
    ? localTimeZone.trim()
    : defaultLocalTimeZone();
  const zone = isValidTimeZone(timeZone) ? timeZone.trim() : localZone;
  if (!isValidTimeZone(zone)) return '';

  const parts = zonedParts(date, zone);
  const weekday = TRAY_WEEKDAY_ZH[parts.weekday];
  if (!weekday) return '';
  return `${parts.year}年${parts.month}月${parts.day}日 周${weekday}`;
}

function isValidMenuTitle(text) {
  return typeof text === 'string' && MENU_TITLE_PATTERN.test(text);
}

function canonicalTimeZone(id) {
  if (!isValidTimeZone(id)) return null;
  try {
    return new Intl.DateTimeFormat('en-US', { timeZone: id.trim() }).resolvedOptions().timeZone;
  } catch {
    return id.trim();
  }
}

function sameTimeZone(a, b) {
  const ca = canonicalTimeZone(a);
  const cb = canonicalTimeZone(b);
  return ca !== null && cb !== null && ca === cb;
}

// Resolve the menu-bar display zone. Unset / null / invalid / unknown stored
// zone falls back to the injected local zone. The stored zone is only kept when
// it is a valid IANA id AND present in the clock list (by IANA id, aliases
// equal).
function resolveMenuBarTimeZone(storedZone, items, localTimeZone, supportedValuesOf) {
  void supportedValuesOf;
  const localZone = isValidTimeZone(localTimeZone)
    ? localTimeZone.trim()
    : defaultLocalTimeZone();
  if (!Array.isArray(items)) return localZone;

  const stored = typeof storedZone === 'string' ? storedZone.trim() : '';
  if (!stored || !isValidTimeZone(stored)) return localZone;

  const present = items.some((item) => item && sameTimeZone(item.id, stored));
  return present ? stored : localZone;
}

function normalizeMenuBarTimeZone(storedZone, items, localTimeZone, supportedValuesOf) {
  const resolved = resolveMenuBarTimeZone(storedZone, items, localTimeZone, supportedValuesOf);
  const localZone = isValidTimeZone(localTimeZone)
    ? localTimeZone.trim()
    : defaultLocalTimeZone();
  // Persist only an explicit non-local selection that is still present.
  if (sameTimeZone(resolved, localZone)) return null;
  return resolved;
}

// After removing a clock, return the next persisted menu-bar zone value:
// cleared (null) when the removed clock was the stored menu-bar zone or the
// stored zone is no longer present; otherwise unchanged.
function nextMenuBarTimeZoneAfterRemove(storedZone, removedId, itemsAfterRemove, localTimeZone) {
  const localZone = isValidTimeZone(localTimeZone)
    ? localTimeZone.trim()
    : defaultLocalTimeZone();
  const stored = typeof storedZone === 'string' ? storedZone.trim() : '';
  if (!stored || !isValidTimeZone(stored)) return null;
  if (removedId && sameTimeZone(stored, removedId)) return null;

  const present = Array.isArray(itemsAfterRemove) &&
    itemsAfterRemove.some((item) => item && sameTimeZone(item.id, stored));
  if (!present) return null;
  return sameTimeZone(stored, localZone) ? null : stored;
}

function cloneClock(clock) {
  return { id: clock.id, label: clock.label };
}

function normalizeWorldClocks(stored, supportedValuesOf) {
  // Missing key = first run (or an older install): seed 北京. An explicit
  // `items: []` is a user choice and stays empty.
  if (stored === undefined) {
    return { items: [cloneClock(DEFAULT_WORLD_CLOCK)], index: 0 };
  }

  const items = [];
  const seen = new Set();

  if (stored && typeof stored === 'object' && Array.isArray(stored.items)) {
    for (const raw of stored.items) {
      if (!raw || typeof raw !== 'object') continue;
      const id = typeof raw.id === 'string' ? raw.id.trim() : '';
      if (!isValidTimeZone(id, supportedValuesOf) || seen.has(id)) continue;
      seen.add(id);
      items.push({ id, label: sanitizeLabel(raw.label, id) });
    }
  }

  let index = stored && typeof stored === 'object' &&
    Number.isInteger(stored.index)
    ? stored.index
    : 0;

  if (items.length === 0) {
    index = 0;
  } else if (index < 0) {
    index = 0;
  } else if (index >= items.length) {
    index = items.length - 1;
  }

  return { items, index };
}

function addClock(state, clock, supportedValuesOf) {
  if (!state || !Array.isArray(state.items)) return state;
  if (!clock || typeof clock !== 'object') return state;

  const id = typeof clock.id === 'string' ? clock.id.trim() : '';
  if (!isValidTimeZone(id, supportedValuesOf)) return state;
  if (state.items.some((item) => item.id === id)) return state;

  const items = state.items.map(cloneClock);
  items.push({ id, label: sanitizeLabel(clock.label, id) });
  // The newly added zone becomes the visible one.
  return { items, index: items.length - 1 };
}

function removeClock(state, target) {
  if (!state || !Array.isArray(state.items) || state.items.length === 0) {
    return state;
  }

  let removeIndex = state.index;
  if (typeof target === 'string') {
    removeIndex = state.items.findIndex((item) => item.id === target);
  } else if (target && typeof target === 'object') {
    if (typeof target.id === 'string') {
      removeIndex = state.items.findIndex((item) => item.id === target.id);
    } else if (Number.isInteger(target.index)) {
      removeIndex = target.index;
    }
  }

  if (!Number.isInteger(removeIndex) ||
      removeIndex < 0 || removeIndex >= state.items.length) {
    return state;
  }

  const items = state.items.filter((_item, position) => position !== removeIndex);
  const oldIndex = Number.isInteger(state.index) ? state.index : 0;

  let index;
  if (items.length === 0) {
    index = 0;
  } else if (removeIndex < oldIndex) {
    index = oldIndex - 1;
  } else if (removeIndex === oldIndex) {
    index = Math.min(oldIndex, items.length - 1);
  } else {
    index = oldIndex;
  }
  index = Math.max(0, Math.min(index, items.length - 1));

  return { items, index };
}

function searchCatalog(query, options) {
  const settings = options && typeof options === 'object' ? options : {};
  const catalog = Array.isArray(settings.catalog) ? settings.catalog : CITY_CATALOG;
  const supportedValuesOf = settings.supportedValuesOf || defaultSupportedValuesOf;
  const addedIds = settings.addedIds instanceof Set
    ? settings.addedIds
    : new Set(Array.isArray(settings.addedIds) ? settings.addedIds : []);
  const raw = typeof query === 'string'
    ? query.trim().toLowerCase().replace(/_/g, ' ')
    : '';

  const matches = [];
  for (const entry of catalog) {
    const terms = [entry.label, entry.id]
      .concat(Array.isArray(entry.aliases) ? entry.aliases : [])
      .map((value) => String(value).toLowerCase().replace(/_/g, ' '));
    if (raw === '' || terms.some((value) => value.includes(raw))) {
      matches.push({
        id: entry.id,
        label: entry.label,
        source: 'catalog',
        added: addedIds.has(entry.id)
      });
    }
  }

  if (matches.length > 0 || raw === '') return matches.slice(0, MAX_SEARCH_RESULTS);

  // Catalog had no match: fall back to the host's IANA dataset by id or by
  // the last path segment (underscores treated as spaces for typing).
  for (const zone of asSupportedList(supportedValuesOf)) {
    const lower = zone.toLowerCase().replace(/_/g, ' ');
    const lastSegment = zone.split('/').pop().toLowerCase().replace(/_/g, ' ');
    if (lower.includes(raw) || lastSegment.includes(raw)) {
      matches.push({
        id: zone,
        label: zone,
        source: 'iana',
        added: addedIds.has(zone)
      });
      if (matches.length >= MAX_SEARCH_RESULTS) break;
    }
  }

  return matches;
}


const MONTH_NAME = {
  jan: 1, january: 1,
  feb: 2, february: 2,
  mar: 3, march: 3,
  apr: 4, april: 4,
  may: 5,
  jun: 6, june: 6,
  jul: 7, july: 7,
  aug: 8, august: 8,
  sep: 9, sept: 9, september: 9,
  oct: 10, october: 10,
  nov: 11, november: 11,
  dec: 12, december: 12,
  '一月': 1, '二月': 2, '三月': 3, '四月': 4, '五月': 5, '六月': 6,
  '七月': 7, '八月': 8, '九月': 9, '十月': 10, '十一月': 11, '十二月': 12
};

function makeWall(year, month, day, hour, minute) {
  year = Number(year);
  month = Number(month);
  day = Number(day);
  hour = Number(hour);
  minute = Number(minute);
  if (
    !Number.isInteger(year) ||
    !Number.isInteger(month) ||
    !Number.isInteger(day) ||
    !Number.isInteger(hour) ||
    !Number.isInteger(minute)
  ) {
    return null;
  }
  if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59) return null;
  const probe = new Date(Date.UTC(year, month - 1, day, hour, minute));
  if (
    probe.getUTCFullYear() !== year ||
    probe.getUTCMonth() + 1 !== month ||
    probe.getUTCDate() !== day
  ) {
    return null;
  }
  return { year, month, day, hour, minute };
}

function hourFromMeridiem(hour, mer) {
  const h = Number(hour);
  if (!Number.isInteger(h) || h < 0 || h > 23) return null;
  const tag = String(mer || '').trim().toLowerCase().replace(/\./g, '');
  if (!tag) return h;
  if (h < 1 || h > 12) return null;
  if (tag === 'pm' || tag === 'p' || tag === '下午' || tag === '午后') {
    return h === 12 ? 12 : h + 12;
  }
  if (tag === 'am' || tag === 'a' || tag === '上午' || tag === '凌晨') {
    return h === 12 ? 0 : h;
  }
  return null;
}

function isMonthDayTimeZone(timeZone) {
  const id = (timeZone && isValidTimeZone(timeZone) && canonicalTimeZone(timeZone)) || String(timeZone || '');
  if (id.startsWith('US/')) return true;
  if (
    id === 'Pacific/Honolulu' ||
    id === 'Pacific/Johnston' ||
    id === 'Pacific/Pago_Pago' ||
    id === 'America/Puerto_Rico' ||
    id === 'America/St_Thomas' ||
    id === 'America/Virgin'
  ) {
    return true;
  }
  if (
    id.startsWith('America/Indiana/') ||
    id.startsWith('America/Kentucky/') ||
    id.startsWith('America/North_Dakota/')
  ) {
    return true;
  }
  const usCities = new Set([
    'New_York', 'Chicago', 'Denver', 'Los_Angeles', 'Phoenix', 'Anchorage', 'Adak',
    'Boise', 'Detroit', 'Menominee', 'Juneau', 'Sitka', 'Yakutat', 'Nome', 'Metlakatla'
  ]);
  return id.startsWith('America/') && usCities.has(id.slice('America/'.length));
}

function numericMonthDay(first, second, timeZone) {
  const a = Number(first);
  const b = Number(second);
  if (a > 12 && b <= 12) return { month: b, day: a };
  if (b > 12 && a <= 12) return { month: a, day: b };
  if (isMonthDayTimeZone(timeZone)) return { month: a, day: b };
  return { month: b, day: a };
}

function normalizeWallInput(text, timeZone) {
  if (typeof text !== 'string') return null;
  const raw = text
    .trim()
    .replace(/[\u00a0\u202f\u2009\u2007\u2060]/g, ' ')
    .replace(/,/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!raw) return null;

  // 1. ISO with Z or offset: interpret the instant in the source zone.
  let match = raw.match(
    /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?)(Z|[+-]\d{2}:?\d{2})$/i
  );
  if (match && isValidTimeZone(timeZone)) {
    const instant = new Date(match[0]);
    if (!Number.isNaN(instant.getTime())) {
      const parts = zonedParts(instant, timeZone);
      return makeWall(parts.year, parts.month, parts.day, parts.hour, parts.minute);
    }
  }

  // 2. Unambiguous year-first: ISO / YYYY-MM-DD[ HH:mm[:ss]] / YYYY/MM/DD / YYYY.MM.DD
  match = raw.match(
    /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[ T](\d{1,2}):(\d{2})(?::\d{2}(?:\.\d+)?)?(?:\s*(am|pm|a|p|上午|下午|凌晨|午后))?)?$/i
  );
  if (match) {
    const hour = match[4] == null ? 0 : hourFromMeridiem(match[4], match[6] || '');
    const minute = match[5] == null ? 0 : Number(match[5]);
    if (hour == null) return null;
    return makeWall(match[1], match[2], match[3], hour, minute);
  }

  // 3. Chinese year-month-day, time optional.
  match = raw.match(
    /^(\d{4})年(\d{1,2})月(\d{1,2})[日号]?(?:\s*(\d{1,2})[点时:](\d{2})(?:分|:\d{2})?\s*(am|pm|上午|下午|凌晨|午后)?)?$/i
  );
  if (match) {
    const hour = match[4] == null ? 0 : hourFromMeridiem(match[4], match[6] || '');
    const minute = match[5] == null ? 0 : Number(match[5]);
    if (hour == null) return null;
    return makeWall(match[1], match[2], match[3], hour, minute);
  }

  // 4. Regional forms with optional seconds and AM/PM. Ambiguous D/M vs M/D
  // uses the source timezone's habit (New York month/day, Beijing/Tokyo day/month).
  match = raw.match(
    /^([A-Za-z\u4e00-\u9fff]+)\s+(\d{1,2})\s+(\d{4})(?:\s+(\d{1,2}):(\d{2})(?::\d{2}(?:\.\d+)?)?\s*(am|pm|a|p|上午|下午|凌晨|午后)?)?$/i
  );
  if (match) {
    const month = MONTH_NAME[match[1].toLowerCase()] || MONTH_NAME[match[1]];
    if (!month) return null;
    const hour = match[4] == null ? 0 : hourFromMeridiem(match[4], match[6] || '');
    const minute = match[5] == null ? 0 : Number(match[5]);
    if (hour == null) return null;
    return makeWall(match[3], month, match[2], hour, minute);
  }

  match = raw.match(
    /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})(?:\s+(\d{1,2}):(\d{2})(?::\d{2}(?:\.\d+)?)?\s*(am|pm|a|p|上午|下午|凌晨|午后)?)?$/i
  );
  if (match) {
    const parts = numericMonthDay(match[1], match[2], timeZone);
    const hour = match[4] == null ? 0 : hourFromMeridiem(match[4], match[6] || '');
    const minute = match[5] == null ? 0 : Number(match[5]);
    if (hour == null) return null;
    return makeWall(match[3], parts.month, parts.day, hour, minute);
  }

  return null;
}

function parseWallInput(text, timeZone) {
  return normalizeWallInput(text, timeZone);
}

function formatWallStamp(parts) {
  return `${parts.year}-${pad2(parts.month)}-${pad2(parts.day)} ${pad2(parts.hour)}:${pad2(parts.minute)}`;
}

function formatClockInputNow(now, timeZone) {
  if (!(now instanceof Date) || Number.isNaN(now.getTime())) return '';
  if (!isValidTimeZone(timeZone)) return '';
  return formatWallStamp(zonedParts(now, timeZone));
}

function partsMatchWall(parts, wall) {
  return parts.year === wall.year &&
    parts.month === wall.month &&
    parts.day === wall.day &&
    parts.hour === wall.hour &&
    parts.minute === wall.minute;
}

function wallToInstant(timeZone, wall) {
  const want = Date.UTC(wall.year, wall.month - 1, wall.day, wall.hour, wall.minute, 0);
  const offsets = new Set();
  for (const hours of [-12, -8, -4, -2, -1, 0, 1, 2, 4, 8, 12]) {
    offsets.add(offsetMinutesAt(new Date(want + hours * 3600000), timeZone));
  }

  const matches = [];
  for (const offset of offsets) {
    const instant = want - offset * 60000;
    const at = new Date(instant);
    if (offsetMinutesAt(at, timeZone) !== offset) continue;
    if (partsMatchWall(zonedParts(at, timeZone), wall)) matches.push(instant);
  }
  if (matches.length > 0) return new Date(Math.min(...matches));

  // Spring gap (or other missing wall time): first legal instant at or after
  // the requested wall clock. Only used when no exact match exists, so the
  // fall-back overlap (where wall times repeat and the key is not monotonic)
  // does not go through this search.
  let lo = want - 14 * 3600000;
  let hi = want + 14 * 3600000;
  const wallKey = (ts) => {
    const parts = zonedParts(new Date(ts), timeZone);
    return Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second);
  };
  while (hi - lo > 1) {
    const mid = Math.floor((lo + hi) / 2);
    if (wallKey(mid) >= want) hi = mid;
    else lo = mid + 1;
  }
  return new Date(hi);
}

function convertWallTime(input, sourceTimeZone, targetTimeZone, targetLabel) {
  const wall = parseWallInput(input, sourceTimeZone);
  if (!wall) return { ok: false, error: 'invalid' };
  if (!isValidTimeZone(sourceTimeZone) || !isValidTimeZone(targetTimeZone)) {
    return { ok: false, error: 'zone' };
  }
  const instant = wallToInstant(sourceTimeZone, wall);
  const label = typeof targetLabel === 'string' && targetLabel.trim()
    ? targetLabel.trim()
    : targetTimeZone;
  return {
    ok: true,
    text: `${label}  ${formatWallStamp(zonedParts(instant, targetTimeZone))}`
  };
}

// 0.1.104 时间戳转换：按卡片当前时区换算，戳值为 10 位秒或 13 位毫秒。
function wallToTimestamp(input, timeZone) {
  if (!isValidTimeZone(timeZone)) return { ok: false, error: 'zone' };
  // 截图里的「2026-12-9 21:56:8」这类不补零写法，先把时分秒补成两位。
  const raw = (typeof input === 'string' ? input.trim() : '').replace(
    /(\d{1,2}):(\d{1,2})(?::(\d{1,2}))?(?!\d)/,
    (_m, h, mi, se) => `${h}:${mi.padStart(2, '0')}${se == null ? '' : `:${se.padStart(2, '0')}`}`
  );
  if (!raw) return { ok: false, error: 'invalid' };
  const iso = raw.match(
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})$/i
  );
  if (iso) {
    const ms = new Date(raw).getTime();
    if (!Number.isNaN(ms)) return { ok: true, text: String(Math.floor(ms / 1000)) };
  }
  const wall = parseWallInput(raw, timeZone);
  if (!wall) return { ok: false, error: 'invalid' };
  const sec = raw.match(/\d{1,2}[:点时]\d{2}(?:分)?[:：]?(\d{2})/);
  const seconds = sec ? Number(sec[1]) : 0;
  if (seconds > 59) return { ok: false, error: 'invalid' };
  const instant = wallToInstant(timeZone, wall).getTime() + seconds * 1000;
  return { ok: true, text: String(Math.floor(instant / 1000)) };
}

function timestampToWall(input, timeZone) {
  if (!isValidTimeZone(timeZone)) return { ok: false, error: 'zone' };
  const raw = typeof input === 'string' ? input.trim() : '';
  let ms;
  if (/^-?\d{10}$/.test(raw)) ms = Number(raw) * 1000;
  else if (/^-?\d{13}$/.test(raw)) ms = Number(raw);
  else return { ok: false, error: 'invalid' };
  const at = new Date(ms);
  if (Number.isNaN(at.getTime())) return { ok: false, error: 'invalid' };
  const parts = zonedParts(at, timeZone);
  return {
    ok: true,
    text: `${formatWallStamp(parts)}:${pad2(parts.second)}`
  };
}

function buildConvertZoneOptions(addedItems, catalog) {
  const list = Array.isArray(catalog) ? catalog : CITY_CATALOG;
  const options = [];
  const seen = new Set();
  for (const item of Array.isArray(addedItems) ? addedItems : []) {
    if (!item || typeof item.id !== 'string') continue;
    const label = typeof item.label === 'string' && item.label.trim()
      ? item.label.trim()
      : item.id;
    const key = `${item.id}\0${label}`;
    if (seen.has(key)) continue;
    seen.add(key);
    options.push({
      id: item.id,
      label,
      added: true,
      isLocal: Boolean(item.isLocal)
    });
  }
  for (const entry of list) {
    const key = `${entry.id}\0${entry.label}`;
    if (seen.has(key)) continue;
    seen.add(key);
    options.push({ id: entry.id, label: entry.label, added: false, isLocal: false });
  }
  return options;
}

function defaultConvertTarget(options) {
  const rows = Array.isArray(options) ? options : [];
  return rows.find((row) => row.added && !row.isLocal) || rows[0] || null;
}

function labelForTimeZone(id, items, catalog) {
  const added = Array.isArray(items) ? items : [];
  const hit = added.find((item) => item && sameTimeZone(item.id, id));
  if (hit && hit.label) return hit.label;
  const list = Array.isArray(catalog) ? catalog : CITY_CATALOG;
  const entry = list.find((row) => sameTimeZone(row.id, id));
  return entry ? entry.label : id;
}

module.exports = {
  WEEKDAY_NAMES,
  DEFAULT_WORLD_CLOCK,
  CITY_CATALOG,
  MAX_LABEL_LENGTH,
  MAX_SEARCH_RESULTS,
  MENU_TITLE_PATTERN,
  supportedTimeZoneList,
  defaultLocalTimeZone,
  isValidTimeZone,
  canonicalTimeZone,
  sameTimeZone,
  formatClock,
  formatClockTime,
  formatClockOffset,
  describeClockRelative,
  formatMenuTitleInZone,
  formatCompactTrayClock,
  formatTrayTooltipInZone,
  isValidMenuTitle,
  resolveMenuBarTimeZone,
  normalizeMenuBarTimeZone,
  nextMenuBarTimeZoneAfterRemove,
  normalizeWorldClocks,
  addClock,
  removeClock,
  searchCatalog,
  parseWallInput,
  normalizeWallInput,
  formatClockInputNow,
  convertWallTime,
  wallToTimestamp,
  timestampToWall,
  buildConvertZoneOptions,
  defaultConvertTarget,
  labelForTimeZone
};
