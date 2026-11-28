import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildCycle, isSingleCycle, chainOrder, removeFromCycle, insertIntoCycle, shuffle } from '../server/draw.js';

const range = (n) => Array.from({ length: n }, (_, i) => i + 1);

test('every draw is exactly one Hamiltonian cycle (N = 2…60, 300 draws each)', () => {
  for (let n = 2; n <= 60; n++) {
    for (let k = 0; k < 300; k++) {
      const cycle = buildCycle(range(n));
      assert.equal(cycle.size, n);
      assert.ok(isSingleCycle(cycle), `not a single cycle for n=${n}`);
      for (const [g, r] of cycle) assert.notEqual(g, r);
      assert.equal(chainOrder(cycle).length, n);
    }
  }
});

test('isSingleCycle rejects sub-cycles (18-cycle + 2-cycle)', () => {
  const ids = range(20);
  const cycle = new Map();
  for (let i = 0; i < 18; i++) cycle.set(ids[i], ids[(i + 1) % 18]);
  cycle.set(19, 20);
  cycle.set(20, 19);
  assert.equal(isSingleCycle(cycle), false);
});

test('rejects fewer than 2 participants and duplicates', () => {
  assert.throws(() => buildCycle([1]));
  assert.throws(() => buildCycle([1, 1, 2]));
});

test('removing a participant keeps a single cycle and only changes one giver', () => {
  for (let n = 3; n <= 30; n++) {
    const cycle = buildCycle(range(n));
    const victim = 1 + Math.floor(Math.random() * n);
    const next = removeFromCycle(cycle, victim);
    assert.equal(next.size, n - 1);
    assert.ok(isSingleCycle(next));
    const changed = [...next].filter(([g, r]) => cycle.get(g) !== r);
    assert.equal(changed.length, 1);
  }
  assert.equal(removeFromCycle(buildCycle([1, 2]), 1).size, 0);
});

test('inserting a late participant keeps a single cycle', () => {
  for (let n = 2; n <= 30; n++) {
    const next = insertIntoCycle(buildCycle(range(n)), 999);
    assert.equal(next.size, n + 1);
    assert.ok(isSingleCycle(next));
  }
});

test('Fisher–Yates is roughly uniform', () => {
  const counts = new Map();
  const runs = 60000;
  for (let i = 0; i < runs; i++) {
    const key = shuffle([1, 2, 3]).join('');
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  assert.equal(counts.size, 6);
  for (const c of counts.values()) assert.ok(Math.abs(c - runs / 6) < runs * 0.02);
});
