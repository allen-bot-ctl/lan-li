'use strict';

// 0.1.107 公网 IP：通用解析、多源并行查询、设置校验。
const test = require('node:test');
const assert = require('node:assert/strict');
const P = require('../electron/public-ip');

const CIP = 'IP\t: 104.28.201.73\n地址\t: 美国 加利福尼亚州 洛杉矶\n运营商\t: \n\n数据二\t: 美国 加利福尼亚州 洛杉矶\n\n数据三\t: United States California\n\nURL\t: http://www.cip.cc/104.28.201.73\n';
const IPINFO = '{"ip":"104.28.201.73","hostname":"","city":"Los Angeles","loc":"34.05,-118.24","org":"AS13335 Cloudflare","anycast":true,"abuse":{"name":"x"}}';
const IPIP = '当前 IP：104.28.201.73  来自于：美国 加利福尼亚州 洛杉矶 cloudflare.com\n';
const fixedNow = () => new Date(2026, 11, 10, 3, 30, 5);

test('isIp / findIp：IPv4 和 IPv6', () => {
  assert.equal(P.isIp('1.2.3.4'), true);
  assert.equal(P.isIp('256.1.1.1'), false);
  assert.equal(P.isIp('2408:8207:1850:1::1'), true);
  assert.equal(P.isIp('12:30:05'), false);
  assert.equal(P.isIp('abc'), false);
  assert.equal(P.findIp('your ip is 8.8.4.4, ok'), '8.8.4.4');
  assert.equal(P.findIp('time 12:30:05 only'), '');
  assert.equal(P.findIp('v6 2001:db8::1 here'), '2001:db8::1');
});

test('文本（cip.cc 风格）：只取含冒号的行，空值不显示，IP 键不重复进字段', () => {
  const r = P.parseBody(CIP);
  assert.equal(r.ok, true);
  assert.equal(r.ip, '104.28.201.73');
  assert.deepEqual(r.fields.map((f) => f[0]), ['地址', '数据二', '数据三', 'URL']);
  assert.equal(P.parseBody('abc 1.2.3.4 xyz\nhello').fields[1][0], '');
  assert.ok(!r.fields.some((f) => f[0] === '运营商'));
});

test('JSON（ipinfo 风格）：取顶层键值，对象值转一行文字，空值丢掉', () => {
  const r = P.parseBody(IPINFO);
  assert.equal(r.ok, true);
  assert.equal(r.ip, '104.28.201.73');
  assert.deepEqual(r.fields, [['city', 'Los Angeles'], ['loc', '34.05,-118.24'], ['org', 'AS13335 Cloudflare'], ['anycast', 'true'], ['abuse', '{"name":"x"}']]);
});

test('IPIP 文本：同一行两段按两个以上空格拆开，「当前 IP」作为 IP', () => {
  const r = P.parseBody(IPIP);
  assert.equal(r.ip, '104.28.201.73');
  assert.deepEqual(r.fields, [['来自于', '美国 加利福尼亚州 洛杉矶 cloudflare.com']]);
});

test('整体就是 IP；JSON 没有 ip 键时用正则提取', () => {
  assert.deepEqual(P.parseBody('1.2.3.4\n'), { ok: true, ip: '1.2.3.4', fields: [] });
  const r = P.parseBody('{"data":{"addr":"5.6.7.8 (CN)"}}');
  assert.equal(r.ip, '5.6.7.8');
});

test('HTML、空内容、没有 IP 都算失败', () => {
  assert.equal(P.parseBody('<!DOCTYPE html><html><body>IP: 1.2.3.4</body></html>').ok, false);
  assert.equal(P.parseBody('  <html lang="zh">hi</html>').ok, false);
  assert.equal(P.parseBody('').ok, false);
  assert.equal(P.parseBody('hello: world').ok, false);
});

test('设置校验：URL 必须 http/https，名称非空，至少保留一个启用的源', () => {
  const ok = P.validateConfig({ sources: [{ name: 'ifconfig', url: 'https://ifconfig.me/ip', enabled: true }] });
  assert.deepEqual(ok, { ok: true, config: { sources: [{ name: 'ifconfig', url: 'https://ifconfig.me/ip', enabled: true }] } });
  for (const url of ['ftp://a.com', 'ifconfig.me', 'javascript:alert(1)', '', 'http://']) {
    assert.equal(P.validateConfig({ sources: [{ name: 'x', url, enabled: true }] }).ok, false, url);
  }
  assert.equal(P.validateConfig({ sources: [{ name: ' ', url: 'https://a.com', enabled: true }] }).ok, false);
  const none = P.validateConfig({ sources: [] });
  assert.deepEqual(none, { ok: false, error: '至少保留一个探测源' });
  assert.equal(P.validateConfig({ sources: [{ name: 'a', url: 'https://a.com', enabled: false }] }).error, '至少保留一个探测源');
  assert.equal(P.validateConfig({ sources: Array.from({ length: 11 }, () => ({ name: 'a', url: 'https://a.com' })) }).ok, false);
  assert.equal(P.validateConfig(null).ok, false);
});

test('默认 4 个源（顺序即优先级）；偏好缺失、损坏或没有启用源时回到默认', () => {
  const d = P.defaultConfig();
  assert.deepEqual(d.sources.map((s) => [s.name, s.url, s.enabled]), [
    ['cip.cc', 'https://www.cip.cc', true], ['ipify', 'https://api.ipify.org', true],
    ['ipinfo', 'https://ipinfo.io/json', true], ['IPIP', 'https://myip.ipip.net', true]
  ]);
  assert.equal(P.TIMEOUT_MS, 5000);
  assert.deepEqual(P.configFromPreferences({}), d);
  assert.deepEqual(P.configFromPreferences({ publicIpProbe: { sources: 'x' } }), d);
  assert.deepEqual(P.configFromPreferences({ publicIpProbe: { sources: [{ name: 'a', url: 'https://a.com', enabled: false }] } }), d);
  assert.equal(P.configFromPreferences({ publicIpProbe: { sources: [{ name: 'a', url: 'https://a.com' }] } }).sources[0].name, 'a');
});

function fakeFetch(map, calls = []) {
  return (url, init) => {
    calls.push({ url, ua: init.headers['User-Agent'] });
    const r = map[url];
    if (r === 'hang') return new Promise(() => {});
    if (r === undefined || r === null) return Promise.reject(new Error('offline'));
    if (typeof r === 'object') return Promise.resolve({ ok: false, status: r.status, text: () => Promise.resolve('') });
    return Promise.resolve({ ok: true, status: 200, text: () => Promise.resolve(r) });
  };
}

test('并行查询：主 IP 取优先级最高的成功源，三源一致无不一致提示，都带 curl/8', async () => {
  const calls = [];
  const r = await P.lookupPublicIp({
    fetch: fakeFetch({ 'https://www.cip.cc': CIP, 'https://ipinfo.io/json': IPINFO, 'https://api.ipify.org': '104.28.201.73', 'https://myip.ipip.net': IPIP }, calls),
    config: P.defaultConfig(), now: fixedNow
  });
  assert.equal(r.ok, true);
  assert.equal(r.ip, '104.28.201.73');
  assert.equal(r.source, 'cip.cc');
  assert.equal(r.mismatch, false);
  assert.equal(r.time, '2026-12-10 03:30:05');
  assert.equal(r.results.length, 4);
  assert.deepEqual(r.results.map((x) => x.status), ['ok', 'ok', 'ok', 'ok']);
  assert.deepEqual(calls.map((c) => c.ua), ['curl/8', 'curl/8', 'curl/8', 'curl/8']);
});

test('优先级源失败时顺延；超时、HTTP 错误、HTML 都记录状态和原因', async () => {
  const r = await P.lookupPublicIp({
    fetch: fakeFetch({ 'https://www.cip.cc': 'hang', 'https://api.ipify.org': { status: 429 }, 'https://ipinfo.io/json': '{"ip":"9.9.9.9"}' }),
    config: P.defaultConfig(), now: fixedNow, timeoutMs: 40
  });
  assert.equal(r.ip, '9.9.9.9');
  assert.equal(r.source, 'ipinfo');
  assert.deepEqual(r.results.map((x) => x.status), ['timeout', 'fail', 'ok', 'fail']);
  assert.equal(r.results[1].reason, 'HTTP 429');
  const h = await P.lookupPublicIp({ fetch: fakeFetch({ 'https://www.cip.cc': '<html>x</html>' }), config: { sources: [{ name: 'a', url: 'https://www.cip.cc', enabled: true }] }, now: fixedNow });
  assert.equal(h.ok, false);
  assert.equal(h.results[0].status, 'fail');
});

test('不一致：两个成功源 IP 不同', async () => {
  const r = await P.lookupPublicIp({ fetch: fakeFetch({ 'https://www.cip.cc': CIP, 'https://api.ipify.org': '8.8.8.8' }), config: P.defaultConfig(), now: fixedNow });
  assert.equal(r.ip, '104.28.201.73');
  assert.equal(r.mismatch, true);
});

test('关掉的源不请求，主 IP 顺延到下一个启用的源；全失败给失败文案', async () => {
  const calls = [];
  const cfg = P.defaultConfig();
  cfg.sources[0].enabled = false;
  const r = await P.lookupPublicIp({ fetch: fakeFetch({ 'https://api.ipify.org': '1.1.1.1', 'https://ipinfo.io/json': IPINFO }, calls), config: cfg, now: fixedNow });
  assert.equal(r.source, 'ipify');
  assert.equal(calls.some((c) => c.url === 'https://www.cip.cc'), false);
  const bad = await P.lookupPublicIp({ fetch: fakeFetch({}), config: P.defaultConfig(), now: fixedNow });
  assert.equal(bad.ok, false);
  assert.equal(bad.text, '查询失败，请检查网络');
  assert.equal(bad.results.length, 4);
});
