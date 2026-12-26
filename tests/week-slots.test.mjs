import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { openPage } from './harness.mjs';

// week-post.json "slots" (tools/discord-daily.mjs): who watches what when, for the bot's question after an absence
// (bot/features/free-slot.js). A show that is out only because someone is away stays listed with all its people.
test('the slots for the bot list the evening with everyone, away or not', async t => {
  const source = readFileSync(new URL('../tools/discord-daily.mjs', import.meta.url), 'utf8');
  const body = /const weekSlots = await page\.evaluate\((\(\) => \{[\s\S]*?\n {2}\})\)\.catch/.exec(source)?.[1];
  assert.ok(body, 'weekSlots in tools/discord-daily.mjs moved: update this test');
  const p = await openPage({ storage: { time: 'watch', who: '1' } });
  t.after(() => p.close());
  await p.settle(600);
  const slots = () => JSON.parse(p.run(`JSON.stringify((${body})())`));
  const before = slots();
  const [day, rows] = Object.entries(before).find(([, r]) => r.length) || [];
  assert.ok(day, 'the test week has a planned show');
  for (const row of rows) {
    assert.match(row.planned + row.at, /^\d\d:\d\d\d\d:\d\d$/);
    assert.ok(row.show && row.name && row.who.length);
  }
  p.run(`absentDays = [{ day: '${day}', people: ${JSON.stringify([...new Set(rows.flatMap(r => r.who))])} }]`);
  assert.ok(p.run(`!discordDay('${day}').groups.length`), 'everyone away: the evening is empty');
  assert.deepEqual(slots()[day].map(r => [r.planned, r.show, r.who]), rows.map(r => [r.planned, r.show, r.who]));
});
