'use strict';

// 0.1.106 公网 IP：cip.cc 文本解析、超时/失败转 ipify、全失败。
const test = require('node:test');
const assert = require('node:assert/strict');
const { parseCipText, lookupPublicIp, formatQueryTime, CIP_URL, IPIFY_URL } = require('../electron/public-ip');

const SAMPLE = 'IP\t: 104.28.201.73\n地址\t: 美国 加利福尼亚州 洛杉矶\n运营商\t: \n\n数据二\t: 美国 加利福尼亚州 洛杉矶\n\n数据三\t: United States California\n\nURL\t: http://www.cip.cc/104.28.201.73\n';
const fixedNow = () => new Date(2026, 11, 10, 2, 30, 5);

function fakeFetch(map, calls = []) {
  return (url, init) => {
    calls.push({ url, ua: init && init.headers ? init.headers['User-Agent'] : undefined });
    const r = map[url];
    if (r === 'hang') return new Promise(() => {});
    if (!r || r instanceof Error) return Promise.reject(r || new Error('offline'));
    return Promise.resolve({ ok: true, status: 200, text: () => Promise.resolve(r) });
  };
}

test('只解析带冒号的行，空字段不出现，地址/数据二/数据三去重', () => {
  const r = parseCipText(SAMPLE);
  assert.equal(r.ip, '104.28.201.73');
  assert.deepEqual(r.places, ['美国 加利福尼亚州 洛杉矶', 'United States California']);
  assert.equal(r.isp, '');
});

test('HTML 或解析不到 IP 时 ip 为空', () => {
  assert.equal(parseCipText('<html><body>hi: there</body></html>').ip, '');
  assert.equal(parseCipText('IP\t: \n地址\t: x').ip, '');
});

test('主源正常：来源 cip.cc，带 curl UA', async () => {
  const calls = [];
  const r = await lookupPublicIp({ fetch: fakeFetch({ [CIP_URL]: SAMPLE }, calls), now: fixedNow });
  assert.equal(r.ok, true);
  assert.equal(r.source, 'cip.cc');
  assert.equal(r.ip, '104.28.201.73');
  assert.equal(r.ipOnly, false);
  assert.equal(r.time, '2026-12-10 02:30:05');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].ua, 'curl/8');
});

test('主源失败或超时转 ipify，只有 IP', async () => {
  for (const cip of [new Error('x'), '<html></html>', 'hang']) {
    const r = await lookupPublicIp({ fetch: fakeFetch({ [CIP_URL]: cip, [IPIFY_URL]: '1.2.3.4\n' }), now: fixedNow, timeoutMs: 50 });
    assert.deepEqual(r, { ok: true, source: 'ipify', ip: '1.2.3.4', places: [], isp: '', ipOnly: true, time: '2026-12-10 02:30:05' });
  }
});

test('两个源都失败：失败文案', async () => {
  const r = await lookupPublicIp({ fetch: fakeFetch({}), now: fixedNow });
  assert.equal(r.ok, false);
  assert.equal(r.text, '查询失败，请检查网络');
});

test('查询时间格式 YYYY-MM-DD HH:mm:ss', () => {
  assert.equal(formatQueryTime(new Date(2026, 0, 2, 3, 4, 5)), '2026-01-02 03:04:05');
});
