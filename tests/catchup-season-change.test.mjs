import test from 'node:test';
import assert from 'node:assert/strict';
import { openPage, sec, MEDIA } from './harness.mjs';
// The week of the change to Winter 2027 (Mon 28 Dec - Sun 3 Jan): Alpha's finale from the autumn plan airs
// Wed 30 Dec and is watched Sat 2 Jan 20:00. From 1 Jan the Winter plan is current; Catch-up still knows
// Alpha's autumn slot, also when it is opened without the week view (lastWeekRender cleared).
const plan = row => ['Anime Titel,Eng Anime Titel,Wo,Tag,Uhrzeit,MaRyo,Belly', row].join('\n');
const herbst = plan('Show Alpha,Alpha EN,C,Sa.,20:00,Ja,Ja'), winter = plan('Show Delta,Delta EN,C,Mo.,20:00,Ja,Ja');
const inCatchup = async (hours, aired = sec(2026, 11, 30, 14), now = Date.UTC(2027, 0, 1, 11), status = 'FINISHED') => {
  const p = await openPage({
    now,
    sheets: { tabs: [['Guckplan Winter 2027', 333], ['Winter 2027', 444], ['Guckplan Herbst 2026', 111], ['Herbst 2026', 222]],
      csv: { 333: winter, 444: winter, 111: herbst, 222: herbst } },
    storage: { soloPerson: 'MaRyo' },
    list: { 1: { status: 'CURRENT', progress: 11 } }, listNext: { 1: null },
    media: { 1: { status, episodes: status === 'FINISHED' ? 12 : 24 } },
    airings: [{ airingAt: aired, episode: 12, media: { ...MEDIA[1], status } }],
    streams: { generated: new Date(now).toISOString(), byAnilist: {}, release: {},
      status: { 1: { titles: ['Show Alpha', 'Alpha EN'], next: null, airings: [{ episode: 12, at: aired }] } } }
  });
  try {
    p.advance(hours * 3600000);
    await p.click(p.$('viewWeek'));
    p.run('lastWeekRender = null');
    await p.click(p.$('viewCatchup'));
    return p.$('list').textContent.includes('Alpha EN');
  } finally { p.close(); }
};
test('after the season change, last season\'s finale still waits for its slot', async () => {
  assert.equal(await inCatchup(0), false); // Fri 1 Jan 12:00, slot Sat 20:00
});
test('and is in Catch-up once that slot has passed', async () => {
  assert.equal(await inCatchup(34), true); // Sat 2 Jan 22:00
});
test('a show from last season running on keeps its old slot also weeks into the new season', async () => {
  // episode 12 airs Wed 27 Jan, Alpha's autumn slot is Saturday: on Fri 29 Jan it is not due yet
  const wed = sec(2027, 0, 27, 14), fri = Date.UTC(2027, 0, 29, 11);
  assert.equal(await inCatchup(0, wed, fri, 'RELEASING'), false);
  assert.equal(await inCatchup(34, wed, fri, 'RELEASING'), true);
});
test('the last episodes stay in Catch-up when LiveChart only has reruns left', async () => {
  const p = await openPage({ now: Date.UTC(2027, 1, 5, 11) });
  try {
    assert.equal(p.run(`(() => {
      const day = n => Date.UTC(2027, 0, n) / 1000;
      streamsDe = { byAnilist: {}, release: {}, status: { 1: { titles: ['Show'], airings: [{ episode: 2, at: day(6) }, { episode: 6, at: day(34) }] } } };
      const media = { id: 1, title: { romaji: 'Show' }, status: 'FINISHED', episodes: 12, nextAiringEpisode: null,
        startDate: { year: 2026, month: 10, day: 5 }, endDate: { year: 2026, month: 12, day: 21 } };
      return catchupRows([{ progress: 0, media }], [], null).rows[0].out;
    })()`), 12);
  } finally { p.close(); }
});
test('a slot given to another show in the old plan does not put the slot\'s own show in Catch-up', async () => {
  // MaRyo's cell names Show Beta, which ended and is not carried over; Belly said yes to Alpha
  const now = Date.UTC(2027, 0, 1, 11), aired = sec(2026, 11, 30, 14);
  const old = herbst.replace('Ja,Ja', 'Show Beta,Ja') + '\nShow Beta,Beta EN,C,Sa.,,Vielleicht,Nein';
  const votes = async cell => {
    const p = await openPage({
      now,
      sheets: { tabs: [['Guckplan Winter 2027', 333], ['Winter 2027', 444], ['Guckplan Herbst 2026', 111], ['Herbst 2026', 222]],
        csv: { 333: winter, 444: winter, 111: cell, 222: cell } },
      storage: { soloPerson: 'MaRyo' },
      streams: { generated: new Date(now).toISOString(), byAnilist: {}, release: {},
        status: { 1: { titles: ['Show Alpha', 'Alpha EN'], next: null, airings: [{ episode: 12, at: aired }] } } }
    });
    try {
      return JSON.parse(await p.run(`catchupPlan().then(plan => JSON.stringify(['MaRyo', 'Belly'].map(who =>
        [...picks(plan, who).keys()].map(s => s.english))))`));
    } finally { p.close(); }
  };
  assert.deepEqual(await votes(old), [['Delta EN'], ['Delta EN', 'Alpha EN']]);
  // the other way round: a cell elsewhere that names Alpha still counts for Alpha
  assert.deepEqual(await votes(herbst.replace('Ja,Ja', 'Nein,Ja') + '\nShow Beta,Beta EN,C,Sa.,21:00,Show Alpha,Nein'),
    [['Delta EN', 'Alpha EN'], ['Delta EN', 'Alpha EN']]);
});
test('a cell that names something the plan does not know is no yes for its row in Catch-up', async () => {
  const now = Date.UTC(2027, 0, 2, 18), aired = sec(2026, 11, 26, 14);
  const open = async cell => {
    const csv = plan(`Show Alpha,Alpha EN,C,Sa.,23:00,Ja,${cell}`);
    const p = await openPage({
      now,
      sheets: { tabs: [['Guckplan Winter 2027', 333], ['Winter 2027', 444]], csv: { 333: csv, 444: csv } },
      storage: { soloPerson: 'Belly' },
      media: { 1: { status: 'RELEASING', episodes: 20 } }, list: {}, listNext: { 1: null },
      streams: { generated: new Date(now).toISOString(), byAnilist: {}, release: {},
        status: { 1: { titles: ['Show Alpha', 'Alpha EN'], next: null, airings: [{ episode: 12, at: aired }] } } }
    });
    try {
      return JSON.parse(await p.run(`catchupPlan().then(x => missingPlanShows(x, [])).then(r => JSON.stringify(r.map(e => e.media.id)))`));
    } finally { p.close(); }
  };
  assert.deepEqual(await open('Ja'), [1]);
  assert.deepEqual(await open('Demons'), [1]);
  assert.deepEqual(await open('Okinawa 3'), [1]);
  assert.deepEqual(await open('Little Yaoi'), []);
});
test('initials in a vote cell are found: OPM S3 Part 2 is One-Punch Man Season 3 Part 2', async () => {
  const csv = ['Anime Titel,Eng Anime Titel,Wo,Tag,Uhrzeit,MaRyo,Belly', 'Show Alpha,Alpha EN,AM,Sa.,23:00,Ja,OPM S3 Part 2',
    'One-Punch Man Season 3 Cour 2,One-Punch Man Season 3 Part 2,C,,15:00,Nein,Ja',
    'One-Punch Man Season 2,One-Punch Man Season 2,C,,,Nein,Nein'].join('\n');
  const p = await openPage({ now: Date.UTC(2027, 0, 2, 18),
    sheets: { tabs: [['Guckplan Winter 2027', 333], ['Winter 2027', 444]], csv: { 333: csv, 444: csv } } });
  try {
    const found = JSON.parse(await p.run(`sheetFor(tabs[0]).then(s => JSON.stringify([
      ...['OPM S3 Part 2', 'OPM S2', 'OPM', 'OPM S4', 'XYZ'].map(v => resolveName(s, v)?.english || null),
      [...picks(s, 'Belly')].map(([x, slot]) => [x.english, slot.tag, slot.time])]))`));
    assert.deepEqual(found, ['One-Punch Man Season 3 Part 2', 'One-Punch Man Season 2', null, null, null,
      [['One-Punch Man Season 3 Part 2', 'Sa.', '23:00']]]);
  } finally { p.close(); }
});
test('Demons means watching the row\'s show, not Welcome to Demon School!', async () => {
  const csv = ['Anime Titel,Eng Anime Titel,Wo,Tag,Uhrzeit,MaRyo,Terra', 'Show Alpha,Alpha EN,C,Di.,20:30,Ja,Demons',
    'Mairimashita! Iruma-kun,Welcome to Demon School! Iruma-kun,C,Mo.,15:00,Ja,Allein'].join('\n');
  const p = await openPage({ now: Date.UTC(2027, 0, 2, 18),
    sheets: { tabs: [['Guckplan Winter 2027', 333], ['Winter 2027', 444]], csv: { 333: csv, 444: csv } } });
  try {
    assert.deepEqual(JSON.parse(await p.run(`sheetFor(tabs[0]).then(s => JSON.stringify(
      [...picks(s, 'Terra')].map(([x, slot]) => [x.english, slot.tag, slot.time])))`)), [['Alpha EN', 'Di.', '20:30']]);
  } finally { p.close(); }
});
