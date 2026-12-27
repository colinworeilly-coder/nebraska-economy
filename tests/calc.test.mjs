import test from 'node:test';
import assert from 'node:assert/strict';
import { time, name, next, growth, rolling12, common } from '../js/calc.js';

test('periods', () => {
  assert.equal(name('2026-Q3'), 'Q3 2026'); assert.equal(name('2026-11'), 'November 2026'); assert.equal(name('2025'), '2025');
  assert.equal(next('2025-12'), '2026-01'); assert.equal(next('2025-Q4'), '2026-Q1'); assert.equal(time('2026-07'), 2026.5);
});
test('growth skips missing year-earlier values', () => {
  const g = growth({ '2024-01': 100, '2025-01': 110, '2025-02': 5 });
  assert.deepEqual(Object.keys(g), ['2025-01']); assert.ok(Math.abs(g['2025-01'] - 10) < 1e-9);
});
test('rolling total needs 12 consecutive months', () => {
  const p = {}; for (let m = 1; m <= 12; m++) p[`2025-${String(m).padStart(2, '0')}`] = m;
  assert.deepEqual(rolling12(p), { '2025-12': 78 });
  delete p['2025-05']; p['2026-01'] = 1;
  assert.deepEqual(rolling12(p), {});
});
test('areas are compared at the newest shared period', () => {
  assert.equal(common([{ a: 1, b: 1, c: 1 }, { a: 1, b: 1 }]), 'b'); assert.equal(common([{ a: 1 }, {}]), undefined);
});
