import test from 'node:test';
import assert from 'node:assert/strict';
import { openPage } from './harness.mjs';
// Abwesenheiten, easier to enter (Dec 2026): "Früher weg" / "Komme später" instead of "Ab" / "Bis", the day's
// episodes instead of typing a time, "Jede Woche" right in the form, and a tap in your own row of the Woche tab.
// "Today" in the harness is Wed 28 Oct 2026.
const page = (storage = {}) => openPage({ storage: { 'personPin:MaRyo': '1234', ...storage }, config: { delaysUrl: 'https://helper.test/' }, movesFile: { moves: [] },
  delaysReply: op => ({ moves: [], absent: op.absent || [], ...(op.rules && { absentRules: op.rules }) }) });

test('Komme später: the day\'s episodes give the time, and the button says what is saved', async () => {
  const p = await page();
  try {
    p.window.Element.prototype.scrollIntoView = () => {};
    await p.click(p.$('awayButton'));
    const modes = [...p.$('awayMode').querySelectorAll('button')].map(b => b.textContent);
    assert.deepEqual(modes.slice(0, 3), ['Ganzer Tag', 'Früher weg', 'Komme später']);
    // a day of the shown week with timed episodes
    const day = p.run("Array.from({length:5},(_, i)=>addDay('2026-10-28', i)).find(d => dayShows(d).some(s => /^\\d\\d:\\d\\d$/.test(s.time)))");
    assert.ok(day, 'a day with episodes');
    await p.click(p.$('awayGrid').querySelector(`[data-away-day="${day}"]`));
    await p.click(p.$('awayMode').querySelector('[data-mode="until"]'));
    assert.equal(p.$('awayEps').hidden, false);
    assert.equal(p.$('awayTime').hidden, true, 'no time field while the episodes are shown');
    assert.match(p.$('awayEps').querySelector('p').textContent, /Ab welcher Folge bist du da/);
    const ep = p.$('awayEps').querySelector('[data-away-ep]:not([data-away-ep=""])');
    await p.click(ep);
    assert.equal(p.$('awayClock').value, ep.dataset.awayEp);
    assert.equal(p.$('awaySave').textContent, `Speichern: da ab ${ep.dataset.awayEp}`);
    await p.click(p.$('awayPeople').querySelector('[data-away="Belly"]'));
    await p.click(p.$('awaySave'), 300);
    const saved = p.state.delayPosts.at(-1).absent.find(x => x.day === day);
    assert.deepEqual(saved.people, ['Belly']);
    assert.equal(saved.until, ep.dataset.awayEp);
    // "andere Zeit" brings the field back
    await p.click(p.$('awayGrid').querySelector(`[data-away-day="${day}"]`));
    await p.click(p.$('awayMode').querySelector('[data-mode="from"]'));
    assert.match(p.$('awayEps').querySelector('p').textContent, /Ab welcher Folge bist du weg/);
    await p.click(p.$('awayEps').querySelector('[data-away-ep=""]'));
    assert.equal(p.$('awayTime').hidden, false);
  } finally { p.close(); }
});

test('Jede Woche: one day becomes a weekly rule from that day on', async () => {
  const p = await page();
  try {
    p.window.Element.prototype.scrollIntoView = () => {};
    await p.click(p.$('awayButton'));
    await p.click(p.$('awayGrid').querySelector('[data-away-day="2026-10-29"]'));
    assert.equal(p.$('awayWeeklyBox').hidden, false);
    assert.equal(p.$('awayWeeklyText').textContent, 'Jede Woche (Donnerstag)');
    const who = p.$('awayPeople').querySelector('[data-away]').dataset.away;
    await p.click(p.$('awayPeople').querySelector(`[data-away="${who}"]`));
    p.$('awayWeekly').checked = true;
    await p.click(p.$('awaySave'), 300);
    const post = p.state.delayPosts.at(-1);
    assert.equal(post.rules.length, 1);
    const { id, ...rule } = post.rules[0];
    assert.deepEqual(rule, { person: who, weekdays: [3], start: '2026-10-29' });
    assert.match(p.$('awayMsg').textContent, new RegExp(who + ': jeden Donnerstag, ganztägig, bis auf Weiteres'));
    // a range of days has no "Jede Woche"
    p.run('awayCal.start = null; awayCal.end = null; drawAway()');
    await p.click(p.$('awayGrid').querySelector('[data-away-day="2026-10-30"]'));
    await p.click(p.$('awayGrid').querySelector('[data-away-day="2026-10-31"]'));
    assert.equal(p.$('awayWeeklyBox').hidden, true);
  } finally { p.close(); }
});

test('Woche: a tap in your own row opens a menu: weg, spontan da, da, später da / früher weg by episode', async () => {
  const p = await page({ ownPerson: 'Belly' });
  try {
    p.window.Element.prototype.scrollIntoView = () => {};
    await p.click(p.$('awayButton'));
    await p.click(p.$('awayTabWeek'));
    const day = p.run("Array.from({length:4},(_, i)=>addDay('2026-10-29', i)).find(d => dayShows(d).some(s => /^\\d\\d:\\d\\d$/.test(s.time)))");
    assert.ok(day, 'a coming day with episodes');
    const cell = () => p.$('awayWeek').querySelector(`[data-aw-tap="${day}"]`);
    assert.ok(cell(), 'own row, a coming day');
    assert.equal(p.$('awayWeek').querySelector('tr.aw-mine th').textContent, 'Belly');
    assert.equal(p.$('awayWeek').querySelector('[data-aw-tap="2026-10-26"]'), null, 'past days stay');
    const state = () => p.state.delayPosts.at(-1).absent.filter(x => x.day === day);
    const pick = async sel => { await p.click(cell()); assert.ok(p.$('awayWeekMenu'), 'the menu opens'); await p.click(p.$('awayWeekMenu').querySelector(sel), 300); };
    await p.click(cell());
    assert.equal(p.$('awayWeekMenu').querySelector('[data-aw-set=""]').getAttribute('aria-pressed'), 'true', 'Da is pressed');
    await p.click(cell());
    assert.equal(p.$('awayWeekMenu'), null, 'a second tap closes it');
    await pick('[data-aw-set="day"]');
    assert.deepEqual(state(), [{ day, people: ['Belly'] }]);
    assert.equal(p.$('awayWeekMenu'), null, 'closed after the choice');
    await pick('[data-aw-set="maybe"]');
    assert.deepEqual(state(), [{ day, people: ['Belly'], maybe: true }]);
    await pick('[data-aw-set="until"]');
    const time = state()[0].until;
    assert.match(time, /^\d\d:\d\d$/);
    await p.click(cell());
    assert.equal(p.$('awayWeekMenu').querySelector(`[data-aw-set="until"][data-aw-time="${time}"]`).getAttribute('aria-pressed'), 'true');
    await p.click(p.$('awayWeekMenu').querySelector('[data-aw-set="from"]'), 300);
    assert.match(state()[0].from, /^\d\d:\d\d$/);
    assert.equal(state()[0].until, undefined);
    await pick('[data-aw-set=""]');
    assert.deepEqual(state(), []);
  } finally { p.close(); }
});

test('Kalender: each person keeps the same place in every day, and a weekly rule\'s dot is fainter', async () => {
  const rule = { id: 'abcd1234', person: 'Belly', weekdays: [3], start: '2026-10-01' };
  const p = await openPage({ storage: { movesKey: 'fixture-only' }, movesFile: { moves: [], absent: [
    { day: '2026-10-29', people: ['MaRyo'] }, { day: '2026-11-05', people: ['MaRyo'] }], absentRules: [rule] } });
  try {
    p.window.Element.prototype.scrollIntoView = () => {};
    await p.click(p.$('awayButton'));
    const order = p.run('activePlanPeople()');
    const dots = day => [...p.$('awayGrid').querySelector(`[data-away-day="${day}"] .away-dots`).children];
    const names = day => dots(day).map(i => i.title.split(' ')[0]);
    const want = ['Belly', 'MaRyo'].sort((a, b) => order.indexOf(a) - order.indexOf(b));
    assert.deepEqual(names('2026-10-29'), want, 'the plan\'s order, whatever the entry order');
    const belly = dots('2026-10-29').find(i => i.title.startsWith('Belly'));
    assert.ok(belly.classList.contains('rec'), 'the rule\'s dot is marked');
    assert.ok(!dots('2026-10-29').find(i => i.title.startsWith('MaRyo')).classList.contains('rec'));
  } finally { p.close(); }
});
