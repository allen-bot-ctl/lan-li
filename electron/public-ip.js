'use strict';

// 0.1.107 世界时钟「公网 IP」：多个探测源并行查询，主区 IP 取优先级最高的成功源。
// 只在打开工具或点「重新查询」时调用，不在后台查，也不存历史。

const UA = 'curl/8';
const TIMEOUT_MS = 5000; // 每个源固定 5 秒，不做可配置
const MAX_SOURCES = 10;
const FAIL_TEXT = '查询失败，请检查网络';
const KEEP_ONE_TEXT = '至少保留一个探测源';

const DEFAULT_SOURCES = [
  { name: 'cip.cc', url: 'https://www.cip.cc', enabled: true },
  { name: 'ipify', url: 'https://api.ipify.org', enabled: true },
  { name: 'ipinfo', url: 'https://ipinfo.io/json', enabled: true },
  { name: 'IPIP', url: 'https://myip.ipip.net', enabled: true }
];

function defaultConfig() {
  return { sources: DEFAULT_SOURCES.map((s) => ({ ...s })) };
}

const IPV4_SRC = '(?:25[0-5]|2[0-4]\\d|1\\d\\d|[1-9]?\\d)(?:\\.(?:25[0-5]|2[0-4]\\d|1\\d\\d|[1-9]?\\d)){3}';
const IPV4_EXACT = new RegExp(`^${IPV4_SRC}$`);
const IPV4_FIND = new RegExp(`(?<![\\d.])${IPV4_SRC}(?![\\d.])`);
const IPV6_EXACT = /^(?:[0-9a-fA-F]{0,4}:){2,7}[0-9a-fA-F]{0,4}$/;
const IPV6_FIND = /(?<![0-9a-fA-F:])(?:[0-9a-fA-F]{1,4}:){7}[0-9a-fA-F]{1,4}(?![0-9a-fA-F:])|(?<![0-9a-fA-F:])(?:[0-9a-fA-F]{1,4}:){1,6}(?::[0-9a-fA-F]{1,4}){1,6}(?![0-9a-fA-F:])|(?<![0-9a-fA-F:])(?:[0-9a-fA-F]{1,4}:){1,7}:(?![0-9a-fA-F:])|(?<![0-9a-fA-F:])::(?:[0-9a-fA-F]{1,4}:){0,6}[0-9a-fA-F]{1,4}(?![0-9a-fA-F:])/;

function isIp(value) {
  const v = String(value == null ? '' : value).trim();
  if (IPV4_EXACT.test(v)) return true;
  return v.length >= 3 && v.length <= 45 && IPV6_EXACT.test(v) && (v.includes('::') || v.split(':').length === 8) && /[0-9a-fA-F]/.test(v);
}

function findIp(text) {
  const s = String(text == null ? '' : text);
  const v4 = s.match(IPV4_FIND);
  if (v4) return v4[0];
  const v6 = s.match(IPV6_FIND);
  return v6 && isIp(v6[0]) ? v6[0] : '';
}

function looksLikeHtml(text) {
  const head = String(text || '').slice(0, 2000);
  return /^\s*<(?:!doctype|html|head|body)\b/i.test(head) || /<html[\s>]/i.test(head);
}

const MAX_FIELDS = 40;
const MAX_VALUE = 200;

function clip(v) {
  const s = String(v).replace(/\s+/g, ' ').trim();
  return s.length > MAX_VALUE ? `${s.slice(0, MAX_VALUE)}…` : s;
}

// JSON 取顶层键值；对象/数组值转成一行文字。空值丢掉。
function jsonTopFields(value) {
  const out = [];
  if (!value || typeof value !== 'object' || Array.isArray(value)) return out;
  for (const [k, v] of Object.entries(value)) {
    if (v === null || v === undefined) continue;
    const text = clip(typeof v === 'object' ? JSON.stringify(v) : v);
    if (text) out.push([k, text]);
    if (out.length >= MAX_FIELDS) break;
  }
  return out;
}

// 文本按行展示：含冒号（: 或 ：）的行拆成「键 / 值」，同一行里两个以上空格隔开的多段也分别拆；
// 其余行原样展示（键为空）。空值、空行丢掉。
function parseTextFields(text) {
  const out = [];
  const pushSeg = (seg) => {
    const m = seg.match(/^([^:：]{1,24}?)\s*[:：]\s*(.*)$/);
    if (m && !m[2].startsWith('//')) {
      const value = clip(m[2]);
      if (m[1].trim() && value) out.push([m[1].trim(), value]);
      return;
    }
    const raw = clip(seg);
    if (raw && !/[:：]\s*$/.test(raw)) out.push(['', raw]);
  };
  for (const line of String(text || '').split(/\r?\n/)) {
    if (!line.trim()) continue;
    const segs = line.trim().split(/\s{2,}/).filter(Boolean);
    const allPairs = segs.length > 1 && segs.every((x) => /[:：]/.test(x));
    if (allPairs) segs.forEach(pushSeg); else pushSeg(line.trim());
    if (out.length >= MAX_FIELDS) break;
  }
  return out;
}

const IP_KEYS = new Set(['ip', 'ip address', 'ipaddress', 'query', 'origin', 'ip_addr', 'ipv4', 'ipv6']);
function isIpKey(key) {
  const k = String(key).toLowerCase();
  return IP_KEYS.has(k) || /^(当前\s*)?ip$/.test(k);
}

// 通用解析：返回 { ok, ip, fields } 或 { ok:false, reason }。
// JSON 取 ip 字段并展示顶层键值；否则在文本里找第一个 IPv4/IPv6，原文按行展示。
function parseBody(body) {
  const text = String(body == null ? '' : body);
  const trimmed = text.trim();
  if (!trimmed) return { ok: false, reason: '返回内容为空' };
  if (looksLikeHtml(trimmed)) return { ok: false, reason: '返回的是网页，不是 IP 信息' };
  if (isIp(trimmed)) return { ok: true, ip: trimmed, fields: [] };

  let fields = null;
  if (trimmed[0] === '{' || trimmed[0] === '[') {
    try { fields = jsonTopFields(JSON.parse(trimmed)); } catch (_) { fields = null; }
  }
  if (!fields) fields = parseTextFields(trimmed);

  let ip = '';
  let ipKey = -1;
  fields.forEach(([k, v], i) => {
    if (ip) return;
    if (k && isIpKey(k) && isIp(v)) { ip = v; ipKey = i; }
  });
  if (!ip) ip = findIp(trimmed);
  if (!ip) return { ok: false, reason: '没有找到 IP' };
  return { ok: true, ip, fields: fields.filter((_f, i) => i !== ipKey) };
}

function pad(n) { return String(n).padStart(2, '0'); }

function formatQueryTime(date) {
  const d = date instanceof Date ? date : new Date(date);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

function isHttpUrl(value) {
  try {
    const u = new URL(String(value));
    return (u.protocol === 'http:' || u.protocol === 'https:') && Boolean(u.hostname);
  } catch (_) {
    return false;
  }
}

// 设置校验：不过就不保存。至少保留一个启用的源。
function validateConfig(raw) {
  const input = raw && typeof raw === 'object' ? raw : {};
  if (!Array.isArray(input.sources)) return { ok: false, error: '探测源列表无效' };
  if (input.sources.length > MAX_SOURCES) return { ok: false, error: `最多 ${MAX_SOURCES} 个探测源` };
  const sources = [];
  for (const item of input.sources) {
    const name = String(item && item.name != null ? item.name : '').trim();
    const url = String(item && item.url != null ? item.url : '').trim();
    if (!name) return { ok: false, error: '探测源名称不能为空' };
    if (name.length > 20) return { ok: false, error: '探测源名称最多 20 个字' };
    if (!isHttpUrl(url) || url.length > 500) return { ok: false, error: '地址必须以 http:// 或 https:// 开头' };
    sources.push({ name, url, enabled: !(item && item.enabled === false) });
  }
  if (!sources.some((s) => s.enabled)) return { ok: false, error: KEEP_ONE_TEXT };
  return { ok: true, config: { sources } };
}

// 读偏好文件里的配置；没有或损坏就用默认。
function configFromPreferences(preferences) {
  const raw = preferences && preferences.publicIpProbe;
  if (!raw) return defaultConfig();
  const checked = validateConfig(raw);
  return checked.ok ? checked.config : defaultConfig();
}

async function withTimeout(promise, ms, controller) {
  let timer = null;
  const timeout = new Promise((_resolve, reject) => {
    timer = setTimeout(() => {
      if (controller) controller.abort();
      const e = new Error('timeout');
      e.isTimeout = true;
      reject(e);
    }, ms);
  });
  try {
    return await Promise.race([promise, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

async function probeSource(source, fetchImpl, timeoutMs, clock) {
  const base = { name: source.name, url: source.url, status: 'fail', reason: '', ms: 0, ip: '', fields: [] };
  const start = clock();
  const controller = new AbortController();
  try {
    const run = (async () => {
      const res = await fetchImpl(source.url, { headers: { 'User-Agent': UA }, signal: controller.signal });
      if (!res || !res.ok) throw new Error(`HTTP ${res ? res.status : '?'}`);
      return res.text();
    })();
    const body = await withTimeout(run, timeoutMs, controller);
    base.ms = Math.max(0, Math.round(clock() - start));
    const parsed = parseBody(body);
    if (!parsed.ok) return { ...base, reason: parsed.reason };
    return { ...base, status: 'ok', ip: parsed.ip, fields: parsed.fields };
  } catch (error) {
    base.ms = Math.max(0, Math.round(clock() - start));
    if (error && error.isTimeout) return { ...base, status: 'timeout', reason: `${Math.round(timeoutMs / 100) / 10} 秒内无响应` };
    const msg = error && error.message ? String(error.message) : '';
    return { ...base, reason: /^HTTP \d+/.test(msg) ? msg : '网络不通或无法连接' };
  }
}

async function lookupPublicIp({ fetch: fetchImpl, config, now = () => new Date(), clock = () => Date.now(), timeoutMs } = {}) {
  const cfg = config || defaultConfig();
  const enabled = cfg.sources.filter((s) => s.enabled !== false);
  const ms = timeoutMs || TIMEOUT_MS;
  const results = await Promise.all(enabled.map((s) => probeSource(s, fetchImpl, ms, clock)));
  const time = formatQueryTime(now());
  const first = results.find((r) => r.status === 'ok');
  if (!first) return { ok: false, text: FAIL_TEXT, time, results };
  const distinct = new Set(results.filter((r) => r.status === 'ok').map((r) => r.ip.toLowerCase()));
  return { ok: true, ip: first.ip, source: first.name, time, mismatch: distinct.size > 1, results };
}

module.exports = {
  UA, FAIL_TEXT, KEEP_ONE_TEXT, DEFAULT_SOURCES, TIMEOUT_MS, MAX_SOURCES,
  defaultConfig, isIp, findIp, parseBody, formatQueryTime, isHttpUrl, validateConfig, configFromPreferences, lookupPublicIp
};
