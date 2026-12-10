'use strict';

// 0.1.104 时间戳转换：按当前时区换算，10 位秒、13 位毫秒。
const test = require('node:test');
const assert = require('node:assert/strict');
const { wallToTimestamp, timestampToWall } = require('../electron/world-clocks');

const NY = 'America/New_York';

test('戳值→时间：10 位按秒、13 位按毫秒，结果相同且补零', () => {
  assert.deepEqual(timestampToWall('1796871368', NY), { ok: true, text: '2026-12-09 21:56:08' });
  assert.deepEqual(timestampToWall('1796871368000', NY), { ok: true, text: '2026-12-09 21:56:08' });
  assert.deepEqual(timestampToWall('1796871368', 'Asia/Shanghai'), { ok: true, text: '2026-12-10 10:56:08' });
});

test('戳值→时间：不是 10 或 13 位数字时失败', () => {
  for (const input of ['', '17968', '17968713680', 'abc', '1796871368.5']) {
    assert.equal(timestampToWall(input, NY).ok, false, input);
  }
});

test('时间→戳值：复用日期解析，输出 10 位秒，含秒和不补零写法', () => {
  assert.deepEqual(wallToTimestamp('2026-12-09 21:56:08', NY), { ok: true, text: '1796871368' });
  assert.deepEqual(wallToTimestamp('2026-12-9 21:56:8', NY), { ok: true, text: '1796871368' });
  assert.deepEqual(wallToTimestamp('2026-12-09 21:56', NY), { ok: true, text: '1796871360' });
  assert.deepEqual(wallToTimestamp('2026-12-09T21:56:08-05:00', 'Asia/Tokyo'), { ok: true, text: '1796871368' });
  assert.equal(wallToTimestamp('abc', NY).ok, false);
  assert.equal(wallToTimestamp('', NY).ok, false);
});
