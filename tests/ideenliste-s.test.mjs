import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
// S7: the season (quarter) of a date in Berlin time decides whether Awards and Jar are done for this season
const common = readFileSync(new URL('../common.js', import.meta.url), 'utf8');
const seasonQuarter = new Function(
  common.slice(common.indexOf('const seasonQuarter'), common.indexOf('const markSeasonDone')) + 'return seasonQuarter;'
)();
test('S7 seasonQuarter follows Berlin time', () => {
  assert.equal(seasonQuarter(new Date('2026-12-31T22:30:00Z')), '2026-4');
  assert.equal(seasonQuarter(new Date('2026-12-31T23:30:00Z')), '2027-1');
  assert.equal(seasonQuarter(new Date('2027-04-01T10:00:00Z')), '2027-2');
});
// S9: the Watch planner's suggestion as Discord text, one line per day
const planner = readFileSync(new URL('../planner-core.js', import.meta.url), 'utf8') + readFileSync(new URL('../planner.js', import.meta.url), 'utf8');
const body = planner.slice(planner.indexOf('function planDiscordText'), planner.indexOf('async function copyPlanDiscord'));
test('S9 planDiscordText: a line per day, shows of one slot joined with +', () => {
  const planDiscordText = new Function(
    'planContext',
    'clock',
    'planSlotTime',
    'SHEET_DAYS',
    body + 'return planDiscordText;'
  )(
    () => ({ dayOnly: [[], [], [3], [], [], [], []] }),
    m => `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`,
    (start, k) => start + k * 30,
    ['Mo.', 'Di.', 'Mi.', 'Do.', 'Fr.', 'Sa.', 'So.']
  );
  const data = { shows: ['A', 'B', 'C', 'D'].map(sheetTitle => ({ sheetTitle })) };
  const plan = [[[0], [1, 2]], [], [], [], [], [], []];
  assert.equal(
    planDiscordText(data, plan, [1200, 1200, 1200, 1200, 1200, 1200, 1200]),
    '**Mo.** 20:00 A · 20:30 B + C\n**Mi.** D'
  );
});
