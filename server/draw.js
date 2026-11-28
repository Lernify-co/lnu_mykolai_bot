import { randomInt } from 'node:crypto';

/**
 * Draw algorithm (critical requirement of the spec).
 *
 * Shuffle all N participants with Fisher–Yates (crypto RNG) into [U1, U2, …, UN]
 * and assign U1→U2, U2→U3, …, UN→U1. That is always exactly ONE Hamiltonian cycle
 * of length N: no sub-cycles (no "two people gift each other while 18 go in a circle"),
 * no self-assignment, O(N).
 *
 * Assignments are represented as Map<giverId, receiverId>.
 */

export function shuffle(items, rand = randomInt) {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = rand(i + 1); // 0 ≤ j ≤ i
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export function buildCycle(ids, rand = randomInt) {
  if (new Set(ids).size !== ids.length) throw new Error('Duplicate participant ids');
  if (ids.length < 2) throw new Error('At least 2 participants are required');
  const order = shuffle(ids, rand);
  const cycle = new Map();
  order.forEach((id, i) => cycle.set(id, order[(i + 1) % order.length]));
  return cycle;
}

/** True when the map is a permutation that forms one single cycle covering everyone. */
export function isSingleCycle(cycle) {
  const n = cycle.size;
  if (n < 2) return false;
  const receivers = new Set(cycle.values());
  if (receivers.size !== n) return false;
  for (const r of receivers) if (!cycle.has(r)) return false;
  const start = cycle.keys().next().value;
  let cur = start;
  let steps = 0;
  do {
    cur = cycle.get(cur);
    steps++;
  } while (cur !== start && steps <= n);
  return cur === start && steps === n;
}

/** Participant ids in chain order, starting anywhere: [a, b, c] means a→b→c→a. */
export function chainOrder(cycle) {
  if (!cycle.size) return [];
  const start = cycle.keys().next().value;
  const order = [start];
  for (let cur = cycle.get(start); cur !== start && order.length <= cycle.size; cur = cycle.get(cur)) order.push(cur);
  return order;
}

/**
 * Remove a participant after the draw without breaking the cycle:
 * G→X→R becomes G→R. Only G gets a new receiver. Returns a new map
 * (empty if fewer than 2 people would remain).
 */
export function removeFromCycle(cycle, id) {
  const next = new Map(cycle);
  if (!next.has(id)) return next;
  const receiver = next.get(id);
  const giver = [...next].find(([, r]) => r === id)?.[0];
  next.delete(id);
  if (giver === undefined || giver === receiver) return new Map();
  next.set(giver, receiver);
  return next;
}

/**
 * Add a late participant into a random place of the cycle:
 * G→R becomes G→X→R. Only G gets a new receiver.
 */
export function insertIntoCycle(cycle, id, rand = randomInt) {
  if (cycle.has(id)) throw new Error('Participant is already in the cycle');
  if (cycle.size < 2) throw new Error('No cycle to insert into');
  const givers = [...cycle.keys()];
  const giver = givers[rand(givers.length)];
  const next = new Map(cycle);
  next.set(id, next.get(giver));
  next.set(giver, id);
  return next;
}
