import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const core = readFileSync(new URL('../planner-core.js', import.meta.url), 'utf8');
const between = (from, to) => core.slice(core.indexOf(from), core.indexOf(to));
const COST = { slot: 4, late: 10, hard: 10000000, delay: 12, keep: 2, stay: 30, gap: 60, gapSquared: 10, weekGap: 8 };
const solver = () =>
  runInNewContext(between('function planCost(', 'function changePlan(') + '\n({planCost})', {
    SLOT_LENGTH: 30,
    MAX_SLOTS: 5,
    MAX_SIDE_BY_SIDE: 3,
    LATE_FROM: 1380,
    PLAN_COST: COST,
    PLAN_DAYS_SHORT: ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'],
    clock: String
  });
const ctx = shows => ({
  active: shows.map((s, i) => i),
  people: ['A', 'B'],
  breakWeight: [1, 1],
  fixed: shows.map(() => null),
  shows,
  times: Array.from({ length: 7 }, () => [1140, 1170, 1200, 1230, 1260]),
  busy: Array.from({ length: 7 }, () => [0, 0, 0, 0, 0]),
  keepReleaseDay: false,
  moveCost: 0
});

test("appointments of last season's ended shows stop blocking, others stay", () => {
  const jan = Date.UTC(2027, 0, 4);
  const endedBusy = runInNewContext(between('const endedBusyCache', 'function planCost(') + '\nendedBusy', {
    streamsDe: {
      status: {
        1: {
          titles: ['Chitose-kun wa Ramune Bin no Naka Part 2', 'Chitose Is in the Ramune Bottle Part 2'],
          airings: [{ at: Date.UTC(2026, 11, 22) / 1000 }]
        },
        2: {
          titles: ['Aoki Denshou: Welsh & Shedar'],
          airings: [{ at: Date.UTC(2026, 11, 31) / 1000 }],
          next: { at: Date.UTC(2027, 0, 14) / 1000 }
        }
      }
    }
  });
  assert.equal(endedBusy('Chitose', jan), Date.UTC(2026, 11, 22));
  assert.equal(endedBusy('Welsh', jan), 0, 'still airing in the planned week');
  assert.equal(endedBusy('Training', jan), 0);
  assert.equal(endedBusy('Chitose', Date.UTC(2026, 11, 1)), 0, 'not over yet before its finale');
});

test('two short shows share a slot one after the other, two long ones cannot', () => {
  const { planCost } = solver();
  const short = [
    { title: 'S1', mask: 3, short: true },
    { title: 'S2', mask: 3, short: true }
  ];
  assert.equal(planCost([[[0, 1]], [], [], [], [], [], []], ctx(short), true).problems.length, 0);
  const long = [
    { title: 'L1', mask: 3 },
    { title: 'L2', mask: 3 }
  ];
  assert.equal(planCost([[[0, 1]], [], [], [], [], [], []], ctx(long), true).problems.length, 1);
});

test('a new run pays for moving a show away from the last suggestion', () => {
  const { planCost } = solver();
  const c = ctx([
    { title: 'A', mask: 1 },
    { title: 'B', mask: 2 }
  ]);
  const plan = [[[0], [1]], [], [], [], [], [], []];
  const base = planCost(plan, c);
  c.previous = new Map([
    [0, { d: 0, k: 0 }],
    [1, { d: 0, k: 1 }]
  ]);
  assert.equal(planCost(plan, c), base);
  c.previous.set(1, { d: 2, k: 0 });
  assert.equal(planCost(plan, c), base + COST.stay);
});
