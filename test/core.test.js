// @ts-check
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nextBackoff } from '../src/main/modbus/backoff.js';
import { mapResults } from '../src/shared/pointMap.js';

test('指数退避：1s → 2s → 4s → 8s，封顶 30s', () => {
  assert.equal(nextBackoff(1), 1000);
  assert.equal(nextBackoff(2), 2000);
  assert.equal(nextBackoff(3), 4000);
  assert.equal(nextBackoff(4), 8000);
  assert.equal(nextBackoff(5), 16000);
  assert.equal(nextBackoff(6), 30000);
  assert.equal(nextBackoff(30), 30000);
});

test('退避可自定义基准与上限', () => {
  assert.equal(nextBackoff(1, { baseMs: 500, maxMs: 5000 }), 500);
  assert.equal(nextBackoff(4, { baseMs: 500, maxMs: 5000 }), 4000);
  assert.equal(nextBackoff(9, { baseMs: 500, maxMs: 5000 }), 5000);
});

test('mapResults：块结果按点位映射并解码', () => {
  const points = [
    { id: 'p1', slaveId: 1, fc: 3, addr: 0, type: 'uint16', order: 'ABCD' },
    { id: 'p2', slaveId: 1, fc: 3, addr: 2, type: 'float32', order: 'ABCD' },
    { id: 'p3', slaveId: 1, fc: 3, addr: 10, type: 'uint16', order: 'ABCD' },
  ];
  const results = [
    { blockId: 'b1', slaveId: 1, fc: 3, start: 0, count: 1, regs: [7], ok: true },
    { blockId: 'b2', slaveId: 1, fc: 3, start: 2, count: 2, regs: [0x4048, 0xF5C3], ok: true },
  ];
  const m = mapResults(points, results);
  assert.equal(m.get('p1').value, 7);
  assert.ok(Math.abs(m.get('p2').value - 3.14) < 1e-4);
  assert.equal(m.get('p3').ok, false);
});

test('mapResults：失败块不影响其他点位', () => {
  const points = [
    { id: 'a', slaveId: 1, fc: 3, addr: 0, type: 'uint16', order: 'ABCD' },
    { id: 'b', slaveId: 1, fc: 4, addr: 0, type: 'uint16', order: 'ABCD' },
  ];
  const results = [
    { blockId: 'x', slaveId: 1, fc: 3, start: 0, count: 1, regs: [42], ok: true },
    { blockId: 'y', slaveId: 1, fc: 4, start: 0, count: 1, ok: false, err: 'timeout' },
  ];
  const m = mapResults(points, results);
  assert.equal(m.get('a').value, 42);
  assert.equal(m.get('b').ok, false);
});
