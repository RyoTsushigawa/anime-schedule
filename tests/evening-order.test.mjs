import test from 'node:test';
import assert from 'node:assert/strict';
import { openPage, MEDIA, sec } from './harness.mjs';
// The evening is decided in time order (9 Dec 2026): a skip moves the later shows up, an absence counts at the time
// a show really gets, "Schon gesehen" holds for the whole evening, and absence times after midnight are the night after.
// Wednesday 28 Oct: Alpha 20:00, Beta 20:30, Gamma 21:00, each watched by MaRyo and Belly.
const profiles = { MaRyo: [{ provider: 'anilist', name: 'ryo' }, { provider: 'anilist', name: 'marvin' }], Belly: [{ provider: 'anilist', name: 'belly' }] };
const CSV = ['Anime Titel,Eng Anime Titel,Wo,Tag,Uhrzeit,MaRyo,Belly',
  'Show Alpha,Alpha EN,C,Mi.,20:00,Ja,Ja', 'Show Beta,Beta EN,C,Mi.,20:30,Ja,Ja', 'Show Gamma,Gamma EN,C,Mi.,21:00,Ja,Ja'].join('\n');
const airings = [1, 2, 3].map(id => ({ airingAt: sec(2026, 9, 28, 10), episode: 4, media: MEDIA[id] }));
const skipAlpha = { show: 'showalpha', title: 'Show Alpha', tag: 'Mi.', time: '20:00', week: '2026-10-26', skip: true };
const actualTime = row => {
  const time = row.querySelector(':scope > .time')?.cloneNode(true);
  time?.querySelector('.original-watch-time')?.remove();
  return time?.textContent.trim();
};
const evening = p => [...p.$('list').querySelectorAll('.day[data-date="2026-10-28"] .row')].map(r =>
  (r.classList.contains('skipped') ? 'skip' : actualTime(r)) + ' ' + r.querySelector('.title').textContent.trim().split(' ')[0]);
async function open(opts = {}) {
  const p = await openPage({ profiles, airings, sheets: { tabs: [['Guckplan Herbst 2026', 111], ['Herbst 2026', 222]], csv: { 111: CSV } }, ...opts, storage: { time: 'watch', ...opts.storage } });
  await p.settle(400);
  return p;
}
const away = (absent, moves = []) => ({ movesFile: { moves, absent } });

test('"Schon gesehen" stays a skip after its slot time: the shows after it keep their moved-up times', async () => {
  const before = sec(2026, 9, 28, 6); // everyone ticked it in the morning
  const p = await open({ groupSeen: { ryo: { 1: [4, before] }, marvin: { 1: [4, before] }, belly: { 1: [4, before] } } });
  try {
    assert.deepEqual(evening(p), ['20:00 Beta', '20:30 Gamma', 'skip Alpha']);
    p.advance(8 * 3600000 + 2 * 60000); // 20:02
    p.run('redraw()');
    await p.settle(300);
    assert.deepEqual(evening(p), ['20:00 Beta', '20:30 Gamma', 'skip Alpha']);
  } finally { p.close(); }
});

test('ticked during its own slot: it stays in the plan', async () => {
  const during = sec(2026, 9, 28, 19, 20); // 20:20 Berlin
  const p = await open({ now: Date.UTC(2026, 9, 28, 19, 25), groupSeen: { ryo: { 1: [4, during] }, marvin: { 1: [4, during] }, belly: { 1: [4, during] } } });
  try { assert.deepEqual(evening(p), ['20:00 Alpha', '20:30 Beta', '21:00 Gamma']); } finally { p.close(); }
});

test('"da ab 20:30": the group waits instead of moving the next show into the absence', async () => {
  const p = await open(away([{ day: '2026-10-28', people: ['MaRyo'], until: '20:30' }]));
  try { assert.deepEqual(evening(p), ['20:30 Beta', '21:00 Gamma', 'skip Alpha']); } finally { p.close(); }
});

test('"weg ab 20:30" after a skip: the show moved up to 20:00 runs while MaRyo is still there', async () => {
  const p = await open(away([{ day: '2026-10-28', people: ['MaRyo'], from: '20:30' }], [skipAlpha]));
  try { assert.deepEqual(evening(p), ['20:00 Beta', 'skip Alpha', 'skip Gamma']); } finally { p.close(); }
});

test('absence times after midnight: "weg ab 00:30" keeps the evening, "da ab 00:30" is away all evening', async () => {
  let p = await open(away([{ day: '2026-10-28', people: ['MaRyo'], from: '00:30' }]));
  try { assert.deepEqual(evening(p), ['20:00 Alpha', '20:30 Beta', '21:00 Gamma']); } finally { p.close(); }
  p = await open(away([{ day: '2026-10-28', people: ['MaRyo'], until: '00:30' }]));
  try { assert.deepEqual(evening(p), ['skip Alpha', 'skip Beta', 'skip Gamma']); } finally { p.close(); }
});

test('the delay dialog names the time on screen after a skip, with the Guckplan time beside it', async () => {
  const p = await open(away([], [skipAlpha]));
  try {
    p.run(`openDelay('2026-10-28')`);
    const options = [...p.$('delayFrom').options].map(o => o.textContent);
    assert.deepEqual(options, ['ab 20:00 Beta EN (Guckplan 20:30)', 'ab 20:30 Gamma EN (Guckplan 21:00)']);
  } finally { p.close(); }
});

test('one remaining viewer: auto skip moves later shows up by default; the day toggle keeps their original times', async () => {
  const p = await open({
    storage: { movesKey: 'k' },
    movesFile: { moves: [], absentShows: [{ day: '2026-10-28', person: 'MaRyo', show: 'showalpha', title: 'Show Alpha' }] }
  });
  try {
    assert.deepEqual(evening(p), ['20:00 Beta', '20:30 Gamma', 'skip Alpha']);
    await p.click(p.$('editSchedule'));
    await p.click(p.document.querySelector('[data-pause-shift="2026-10-28"]'), 300);
    assert.deepEqual(evening(p), ['20:30 Beta', '21:00 Gamma', 'skip Alpha']);
    const pause = p.document.querySelector('.day[data-date="2026-10-28"] .row.pause');
    assert.match(pause.querySelector('.time').textContent, /Pause20:00/);
  } finally { p.close(); }
});

test('moving a newly formed parallel slot saves both shows together and one undo restores the group', async () => {
  const p = await open({ storage: { movesKey: 'k' } });
  try {
    await p.click(p.$('editSchedule'));
    await p.run(`placeByDrag(document.querySelector('[data-move-title="Show Beta"]'), { tag: 'Mi.', time: '20:00', parallel: true })`);
    await p.settle(400);
    const group = p.document.querySelector('.day[data-date="2026-10-28"] .parallel-slot');
    assert.equal(group.querySelectorAll('button.move').length, 2);
    await p.run(`(() => {
      const buttons = [...document.querySelectorAll('.day[data-date="2026-10-28"] .parallel-slot button.move')];
      return placeByDrag(buttons[0], { tag: 'Do.', time: '21:00' }, [], buttons);
    })()`);
    await p.settle(400);
    const saved = () => p.state.movesSaved.moves.map(m => [m.show, m.tag, m.time]).sort();
    assert.deepEqual(saved(), [['showalpha', 'Do.', '21:00'], ['showbeta', 'Do.', '21:00']]);
    await p.click(p.$('noticeUndo'), 300);
    assert.deepEqual(saved(), [['showbeta', 'Mi.', '20:00']]);
  } finally { p.close(); }
});

test('pause section remembers a collapsed day and temporarily opens on a search match', async () => {
  const p = await open(away([], [skipAlpha]));
  try {
    const fold = () => p.document.querySelector('.day[data-date="2026-10-28"] details.paused-section');
    assert.ok(fold().open);
    assert.match(fold().querySelector('summary').textContent, /Pausen \(1\)/);
    assert.ok(fold().querySelector('.row.pause'));
    fold().open = false;
    fold().dispatchEvent(new p.window.Event('toggle'));
    p.run('redraw()');
    await p.settle(300);
    assert.equal(fold().open, false);
    p.$('search').value = 'Alpha';
    p.run('applySearch()');
    assert.equal(fold().open, true);
    assert.ok(!fold().classList.contains('hidden-by-search'));
    p.$('search').value = '';
    p.run('applySearch()');
    assert.equal(fold().open, false);
  } finally { p.close(); }
});

test('adjusted watch times display the original time without changing the schedule', async () => {
  const p = await open(away([], [skipAlpha]));
  try {
    const day = p.document.querySelector('.day[data-date="2026-10-28"]');
    const card = name => [...day.querySelectorAll('.row')].find(row => row.querySelector('.title').textContent.includes(name));
    assert.equal(actualTime(card('Beta')), '20:00');
    assert.equal(card('Beta').querySelector('.original-watch-time').textContent, 'vorher 20:30');
    assert.equal(actualTime(card('Gamma')), '20:30');
    assert.equal(card('Gamma').querySelector('.original-watch-time').textContent, 'vorher 21:00');
    assert.equal(card('Alpha').querySelector('.time').textContent, 'Pause20:00');
  } finally { p.close(); }
});

test('edit history restores consecutive saves one step at a time', async () => {
  const p = await open({ storage: { movesKey: 'k' } });
  try {
    await p.click(p.$('editSchedule'));
    await p.run(`placeByDrag(document.querySelector('[data-move-title="Show Alpha"]'), {tag:'Do.',time:'21:00'})`);
    await p.settle(400);
    await p.run(`placeByDrag(document.querySelector('[data-move-title="Show Alpha"]'), {tag:'Fr.',time:'22:00'})`);
    await p.settle(400);
    const saved = () => p.state.movesSaved.moves.map(m=>[m.show,m.tag,m.time]);
    assert.deepEqual(saved(), [['showalpha','Fr.','22:00']]);
    assert.equal(p.$('scheduleUndoHistory').textContent, 'Rückgängig (2)');
    await p.click(p.$('scheduleUndoHistory'), 300);
    assert.deepEqual(saved(), [['showalpha','Do.','21:00']]);
    assert.equal(p.$('scheduleUndoHistory').textContent, 'Rückgängig (1)');
    await p.click(p.$('scheduleUndoHistory'), 300);
    assert.deepEqual(saved(), []);
    assert.equal(p.$('scheduleUndoHistory').hidden, true);
  } finally { p.close(); }
});

test('undo history keeps unrelated changes and refuses a changed slot', async () => {
  const p = await open({ storage: { movesKey: 'k' } });
  try {
    await p.click(p.$('editSchedule'));
    await p.run(`placeByDrag(document.querySelector('[data-move-title="Show Alpha"]'), {tag:'Do.',time:'21:00'})`);
    await p.settle(400);
    assert.equal(p.run(`scheduleUndoHistory.at(-1)([...moves,{show:'other',tag:'Mi.',time:'23:00'}]).some(m=>m.show==='other')`), true);
    assert.throws(() => p.run(`scheduleUndoHistory.at(-1)(moves.map(m=>({...m,time:'23:00'})))`), /inzwischen erneut geändert/);
    assert.equal(p.$('scheduleUndoHistory').textContent, 'Rückgängig (1)');
  } finally { p.close(); }
});

test('day keep-times toggle participates in edit undo history', async () => {
  const p = await open({
    storage: { movesKey: 'k' },
    movesFile: { moves: [], absentShows: [{ day: '2026-10-28', person: 'MaRyo', show: 'showalpha', title: 'Show Alpha' }] }
  });
  try {
    await p.click(p.$('editSchedule'));
    await p.click(p.document.querySelector('[data-pause-shift="2026-10-28"]'), 300);
    assert.deepEqual(evening(p), ['20:30 Beta', '21:00 Gamma', 'skip Alpha']);
    assert.equal(p.$('scheduleUndoHistory').textContent, 'Rückgängig (1)');
    await p.click(p.$('scheduleUndoHistory'), 300);
    assert.deepEqual(evening(p), ['20:00 Beta', '20:30 Gamma', 'skip Alpha']);
    assert.equal(p.$('scheduleUndoHistory').hidden, true);
  } finally { p.close(); }
});

test('drag into an absence asks for review before saving, cancel writes nothing', async () => {
  const p = await open({
    storage: { movesKey: 'k' },
    movesFile: { moves: [], absent: [{day:'2026-10-29',people:['MaRyo'],from:'20:00'}] }
  });
  try {
    await p.click(p.$('editSchedule'));
    await p.run(`placeByDrag(document.querySelector('[data-move-title="Show Alpha"]'), {tag:'Do.',time:'21:00'})`);
    assert.equal(p.$('editPreview').open, true);
    assert.match(p.$('editPreviewWarnings').textContent, /Abwesend: MaRyo/);
    assert.equal(p.state.movesSaved, undefined);
    p.$('editPreview').close();
    await p.settle(200);
    assert.equal(p.state.movesSaved, undefined);
    await p.run(`placeByDrag(document.querySelector('[data-move-title="Show Alpha"]'), {tag:'Do.',time:'21:00'})`);
    await p.click(p.$('editPreviewSave'), 300);
    assert.deepEqual(p.state.movesSaved.moves.map(m=>[m.show,m.tag,m.time]), [['showalpha','Do.','21:00']]);
  } finally { p.close(); }
});
