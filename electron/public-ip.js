'use strict';

// 0.1.106 世界时钟第三个工具「公网 IP」：主进程查询，主源 cip.cc，备用 ipify。
// 只在打开工具或点「重新查询」时调用，不在后台查，也不存历史。

const CIP_URL = 'https://www.cip.cc';
const IPIFY_URL = 'https://api.ipify.org';
const CIP_UA = 'curl/8';
const TIMEOUT_MS = 5000;

const IPV4 = /^(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/;
const IPV6 = /^[0-9a-fA-F:]+$/;

function isIp(value) {
  const v = String(value || '').trim();
  if (IPV4.test(v)) return true;
  return v.includes(':') && v.length >= 2 && v.length <= 39 && IPV6.test(v);
}

// 只解析含冒号的行（`键\t: 值`），值为空的字段丢掉。
function parseCipText(text) {
  const fields = {};
  for (const raw of String(text || '').split(/\r?\n/)) {
    const idx = raw.indexOf(':');
    if (idx <= 0) continue;
    const key = raw.slice(0, idx).trim();
    const value = raw.slice(idx + 1).trim();
    if (!key || !value || key in fields) continue;
    fields[key] = value;
  }
  const ip = isIp(fields.IP) ? fields.IP.trim() : '';
  const places = [];
  for (const key of ['地址', '数据二', '数据三']) {
    const v = fields[key];
    if (v && !places.includes(v)) places.push(v);
  }
  return { ip, places, isp: fields['运营商'] || '' };
}

function pad(n) { return String(n).padStart(2, '0'); }

function formatQueryTime(date) {
  const d = date instanceof Date ? date : new Date(date);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

async function fetchText(fetchImpl, url, headers, timeoutMs) {
  const controller = new AbortController();
  let timer = null;
  const timeout = new Promise((_resolve, reject) => {
    timer = setTimeout(() => { controller.abort(); reject(new Error('timeout')); }, timeoutMs);
  });
  try {
    const res = await Promise.race([fetchImpl(url, { headers, signal: controller.signal }), timeout]);
    if (!res || !res.ok) throw new Error(`HTTP ${res ? res.status : '?'}`);
    return await Promise.race([res.text(), timeout]);
  } finally {
    clearTimeout(timer);
  }
}

async function lookupPublicIp({ fetch: fetchImpl, now = () => new Date(), timeoutMs = TIMEOUT_MS } = {}) {
  try {
    const text = await fetchText(fetchImpl, CIP_URL, { 'User-Agent': CIP_UA }, timeoutMs);
    const parsed = parseCipText(text);
    if (parsed.ip) {
      return { ok: true, source: 'cip.cc', ip: parsed.ip, places: parsed.places, isp: parsed.isp, ipOnly: false, time: formatQueryTime(now()) };
    }
  } catch (_) { /* 走备用源 */ }
  try {
    const text = await fetchText(fetchImpl, IPIFY_URL, {}, timeoutMs);
    const ip = String(text || '').trim();
    if (isIp(ip)) {
      return { ok: true, source: 'ipify', ip, places: [], isp: '', ipOnly: true, time: formatQueryTime(now()) };
    }
  } catch (_) { /* 两个源都失败 */ }
  return { ok: false, text: '查询失败，请检查网络', time: formatQueryTime(now()) };
}

module.exports = { CIP_URL, IPIFY_URL, CIP_UA, TIMEOUT_MS, isIp, parseCipText, formatQueryTime, lookupPublicIp };
