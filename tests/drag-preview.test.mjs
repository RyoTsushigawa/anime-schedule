import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import { openPage, MEDIA, sec } from './harness.mjs';
// Dragging a show: a preview card shows where it would land, with the time that will be saved; before or after
// a show it takes that slot and the shows after it move up one slot each until a free slot; on a show they swap; on its
// right quarter it goes beside it. The preview lies over the plan, nothing moves while dragging; Escape removes it.
const script = readFileSync(new URL('../drag-moves.js', import.meta.url), 'utf8');
const appSrc = readFileSync(new URL('../app.js', import.meta.url), 'utf8');
// isBlock, blocksOf and rowSlots as the page has them
const slotSrc = appSrc.slice(appSrc.indexOf('const isBlock ='), appSrc.indexOf('// Informational only: a mismatch'));
const row = (title, time, len) => `<div class="row" data-watch-time="${time}"${len ? ` data-len="${len}"` : ''}><div class="time">${time}</div><span>${title}</span><button class="move" data-move-title="${title}"></button></div>`;
function page(monday, hidden = [], kept = [], who = {}) {
  const dom = new JSDOM(`<!doctype html><body><div id="editScope"></div><div id="dragHint" hidden></div><div id="list">
    <section class="day" data-date="Mo" data-move-day="Mo"><h2>Montag</h2>${monday || row('Alpha', '19:30') + row('Beta', '20:00') + row('Gamma', '20:30')}</section>
    <section class="day" data-date="Di" data-move-day="Di"><h2>Dienstag</h2>${row('Delta', '21:00')}</section></div></body>`, { runScripts: 'outside-only', pretendToBeVisual: true });
  const w = dom.window, saved = [];
  // every row is 40px high, stacked in document order (enough for the quarter rule of the drop target)
  w.HTMLElement.prototype.getBoundingClientRect = function () {
    const all = [...w.document.querySelectorAll('.row, h2')], i = all.indexOf(this.matches('.parallel-slot') ? this.querySelector('.row') : this);
    return { top: i * 40, bottom: i * 40 + 40, height: 40, left: 0, width: 300 };
  };
  let picks = [];
  Object.assign(w, { editSelection: () => picks.map(key => ({ key })), clearEditSelection: () => (picks = []), $: id => w.document.getElementById(id), canMove: () => true, view: 'week', weekOffset: 0, NIGHT_UNTIL: 6, SLOT_MINUTES: 30,
    parseTime: t => (t || '').match(/^(\d{1,2})[:.](\d{2})/)?.slice(1).map(Number),
    esc: s => String(s).replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`),
    pauseShiftEnabled: day => !kept.includes(day),
    placeByDrag: (b, to, others = [], members = [b]) => saved.push(...members.map((x, i) => [x.dataset.moveTitle, to.memberTimes ? {...to, time:to.memberTimes[i]} : to]), ...others.map(o => [o.title, o.to])) });
  // the group plan (render(..., true)): the shows on the page plus `hidden` ones a solo view leaves out
  const mins = t => { const [h, m] = t.split(':').map(Number); return (h < 6 ? h + 24 : h) * 60 + m; };
  const plan = [...w.document.querySelectorAll('.day')].map(d => ({ date: d.dataset.date, rows: [
    ...[...d.querySelectorAll('.row[data-watch-time]')].map(r => ({ title: r.querySelector('span').textContent, time: r.dataset.watchTime, len: r.dataset.len })),
    ...hidden.filter(x => x.day === d.dataset.date)
  ].map(x => ({ show: { romaji: x.title }, who: who[x.title], slot: { tag: d.dataset.date, time: x.time }, watchAt: mins(x.time), episodes: x.len ? [1, 2] : [1] })) }));
  Object.assign(w, { lastWeekRender: [], render: () => plan, isoDay: d => d, norm: t => String(t).toLowerCase(),
    clockHM: { format: d => `${String(Math.floor(d.getTime() / 60) % 24).padStart(2, '0')}:${String(d.getTime() % 60).padStart(2, '0')}` } });
  w.eval(slotSrc + script);
  const fire = (type, el, y, x = 30) => { const e = new w.Event(type, { bubbles: true, cancelable: true }); Object.assign(e, { clientY: y, clientX: x, dataTransfer: { setData() {} } }); el.dispatchEvent(e); };
  const byTitle = t => [...w.document.querySelectorAll('.row')].find(r => r.textContent.includes(t));
  const ghost = () => w.document.querySelector('.drop-ghost');
  const order = day => [...w.document.querySelector(`[data-move-day="${day}"]`).children].filter(e => !e.matches('.drop-empty-slot')).map(e => e.matches('.drop-ghost') ? 'GHOST' : e.querySelector('span')?.textContent).slice(1);
  return { w, fire, byTitle, ghost, order, saved, pick: (...titles) => (picks = titles.map(t => t.toLowerCase())) };
}
const yOf = (p, el, f) => el.getBoundingClientRect().top + 40 * f;

test('before a show: the preview opens space there, with the time that is saved', () => {
  const p = page();
  p.fire('dragstart', p.byTitle('Delta'));
  const beta = p.byTitle('Beta');
  p.fire('dragover', beta, yOf(p, beta, 0.1));
  // a line over the plan: the cards stay where they are
  assert.deepEqual(p.order('Mo'), ['Alpha', 'Beta', 'Gamma', 'GHOST']);
  assert.ok(!p.ghost().classList.contains('on-card'));
  assert.match(p.ghost().textContent, /Davor einfügen/);
  // it takes Beta's slot; Beta and Gamma show their new time, the old one struck through
  assert.equal(p.ghost().querySelector('.drop-ghost-time').textContent, '20:00');
  assert.equal(p.byTitle('Beta').querySelector('.time').innerHTML, '<s>20:00</s> 20:30');
  assert.equal(p.byTitle('Gamma').querySelector('.time').innerHTML, '<s>20:30</s> 21:00');
  assert.equal(p.byTitle('Alpha').querySelector('.time').innerHTML, '19:30');
  // over the preview itself nothing moves
  p.fire('dragover', p.ghost(), yOf(p, beta, 0.5));
  assert.deepEqual(p.order('Mo'), ['Alpha', 'Beta', 'Gamma', 'GHOST']);
  p.fire('drop', p.ghost(), yOf(p, beta, 0.5));
  assert.equal(p.ghost(), null);
  assert.equal(p.byTitle('Beta').querySelector('.time').innerHTML, '20:00', 'the preview times are gone again');
  assert.deepEqual(p.saved.map(([t, to]) => [t, to.tag, to.time]), [['Delta', 'Mo', '20:00'], ['Beta', 'Mo', '20:30'], ['Gamma', 'Mo', '21:00']]);
});
test('"daneben": the right quarter of a show puts it beside, the preview on that card', () => {
  const p = page();
  p.fire('dragstart', p.byTitle('Delta'));
  const beta = p.byTitle('Beta');
  p.fire('dragover', beta, yOf(p, beta, 0.5), 270);
  assert.equal(p.ghost().parentElement, beta);
  assert.ok(p.ghost().classList.contains('beside'));
  assert.match(p.ghost().textContent, /Daneben/);
  assert.ok(beta.classList.contains('drop-slot'));
  p.fire('drop', beta, yOf(p, beta, 0.5), 270);
  assert.deepEqual(p.saved.map(([t, to]) => [t, to.time, to.parallel]), [['Delta', '20:00', true]]);
});
test('on an empty part of a day: after its last show; Escape removes the preview and saves nothing', () => {
  const p = page();
  p.fire('dragstart', p.byTitle('Alpha'));
  const day = p.w.document.querySelector('[data-move-day="Di"]');
  p.fire('dragover', day, 9999);
  assert.deepEqual(p.order('Di'), ['Delta', 'GHOST']);
  assert.equal(p.ghost().querySelector('.drop-ghost-time').textContent, '21:30');
  p.w.document.dispatchEvent(new p.w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  assert.equal(p.ghost(), null);
  assert.equal(p.w.document.querySelector('.move-dragging'), null);
  assert.deepEqual(p.saved, []);
});
test('within a day: the free slot it leaves takes up the push; a double episode moves by its whole length', () => {
  const p = page(row('Alpha', '19:30') + row('Beta', '20:00', 2) + row('Gamma', '21:00') + row('Omega', '21:30') + row('Late', '23:00'));
  p.fire('dragstart', p.byTitle('Omega'));
  const beta = p.byTitle('Beta');
  p.fire('dragover', beta, yOf(p, beta, 0.1));
  p.fire('drop', beta, yOf(p, beta, 0.1));
  assert.deepEqual(p.saved.map(([t, to]) => [t, to.time]), [['Omega', '20:00'], ['Beta', '20:30'], ['Gamma', '21:30']]);
});
test('after a show: the slot after it; nothing moves when that slot is free', () => {
  const p = page();
  p.fire('dragstart', p.byTitle('Delta'));
  const gamma = p.byTitle('Gamma');
  p.fire('dragover', gamma, yOf(p, gamma, 0.9));
  p.fire('drop', gamma, yOf(p, gamma, 0.9));
  assert.deepEqual(p.saved.map(([t, to]) => [t, to.time]), [['Delta', '21:00']]);
});
test('shows a solo view hides move up too, so nothing ends up in the same slot', () => {
  const p = page(undefined, [{ day: 'Mo', title: 'Hidden', time: '20:30' }]);
  p.fire('dragstart', p.byTitle('Delta'));
  const beta = p.byTitle('Beta');
  p.fire('dragover', beta, yOf(p, beta, 0.1));
  p.fire('drop', beta, yOf(p, beta, 0.1));
  assert.deepEqual(p.saved.map(([t, to]) => [t, to.time]), [['Delta', '20:00'], ['Beta', '20:30'], ['Gamma', '21:00'], ['Hidden', '21:00']]);
});

test('a picked parallel slot moves all its members together', async () => {
  const p = page(row('Alpha', '19:30') + row('Beta', '19:30', 2) + row('Gamma', '21:00'));
  const group = p.w.document.createElement('div');
  group.className = 'shared parallel-slot';
  p.byTitle('Alpha').before(group);
  group.append(p.byTitle('Alpha'), p.byTitle('Beta'));
  await Promise.resolve();
  p.pick('Alpha', 'Beta');
  p.fire('dragstart', p.byTitle('Beta'));
  const delta = p.byTitle('Delta');
  p.fire('dragover', delta, yOf(p, delta, 0.1));
  assert.match(p.ghost().textContent, /2 Serien/);
  assert.equal(delta.querySelector('.time').innerHTML, '<s>21:00</s> 22:00');
  p.fire('drop', delta, yOf(p, delta, 0.1));
  assert.deepEqual(p.saved.map(([t, to]) => [t, to.tag, to.time]), [
    ['Alpha', 'Di', '21:00'], ['Beta', 'Di', '21:00'], ['Delta', 'Di', '22:00']
  ]);
});

test('with fixed times, an occupied insertion shares the slot without shifting anything', () => {
  const p = page(undefined, [], ['Mo']);
  p.fire('dragstart', p.byTitle('Delta'));
  const beta = p.byTitle('Beta');
  p.fire('dragover', beta, yOf(p, beta, 0.1));
  assert.equal(p.ghost().querySelector('.drop-ghost-time').textContent, '20:00');
  assert.match(p.ghost().textContent, /Daneben/);
  assert.equal(beta.querySelector('.time').innerHTML, '20:00');
  assert.equal(p.byTitle('Gamma').querySelector('.time').innerHTML, '20:30');
  p.fire('drop', beta, yOf(p, beta, 0.1));
  assert.deepEqual(p.saved.map(([t, to]) => [t, to.time, to.parallel]), [['Delta', '20:00', true]]);
});

test('with fixed times, an empty slot before a show remains a valid drop target', () => {
  const p = page(row('Alpha', '19:30') + row('Beta', '20:30'), [], ['Mo']);
  p.fire('dragstart', p.byTitle('Delta'));
  const beta = p.byTitle('Beta');
  p.fire('dragover', beta, yOf(p, beta, 0.1));
  assert.equal(p.ghost().querySelector('.drop-ghost-time').textContent, '20:00');
  assert.equal(beta.querySelector('.time').innerHTML, '20:30');
  p.fire('drop', beta, yOf(p, beta, 0.1));
  assert.deepEqual(p.saved.map(([t, to]) => [t, to.time]), [['Delta', '20:00']]);
});

test('dropping after the active plan accounts for a long last slot and ignores pauses at the bottom', () => {
  const p = page(row('Alpha', '20:00', 2) + '<div class="row pause"><span>Pause</span></div>');
  p.fire('dragstart', p.byTitle('Delta'));
  const day = p.w.document.querySelector('[data-move-day="Mo"]');
  p.fire('dragover', day, 9999);
  assert.deepEqual(p.order('Mo'), ['Alpha', 'Pause', 'GHOST']);
  assert.equal(p.ghost().querySelector('.drop-ghost-time').textContent, '21:00');
});

test('automatic and manual pauses close only fully empty slots, unless the day keeps its times', async () => {
  const p = await openPage();
  try {
    const times = p.run(`(() => {
      const date = new Date(2026, 9, 28);
      const at = (h, m = 0) => new Date(2026, 9, 28, h, m).getTime();
      const testRows = () => [
        { show: { romaji: 'Alpha' }, watchAt: at(19), pause: true, skipped: true, slot: {} },
        { show: { romaji: 'Beta' }, watchAt: at(19, 30), pause: true, slot: {} },
        { show: { romaji: 'Gamma' }, watchAt: at(19, 30), episodes: [1], slot: {} },
        { show: { romaji: 'Delta' }, watchAt: at(20), episodes: [1], slot: {} }
      ];
      const first = { date, rows: testRows() };
      applyDelays(first);
      moves = [...moves, { show: PAUSES_KEPT, day: isoDay(date), week: '2026-10-26' }];
      const second = { date, rows: testRows() };
      applyDelays(second);
      const long = { date, rows: testRows() };
      long.rows[2].long = true;
      applyDelays(long);
      return [first, second, long].map(d => d.rows.map(r => clockHM.format(new Date(r.watchAt))));
    })()`);
    assert.deepEqual(JSON.parse(JSON.stringify(times)), [
      ['19:00', '19:30', '19:00', '19:30'],
      ['19:00', '19:30', '19:30', '20:00'],
      ['19:00', '19:30', '19:30', '20:00']
    ]);
  } finally { p.close(); }
});

test('each editing day has a persistent keep-times toggle; skipped rows show their original time at the bottom', async () => {
  const csv = [
    'Anime Titel,Eng Anime Titel,Wo,Tag,Uhrzeit,MaRyo,Belly',
    'Show Alpha,Alpha EN,C,Mi.,19:30,Ja,Ja',
    'Show Delta,Delta EN,C,Mi.,20:00,Ja,Ja',
    'Show Beta,Beta EN,C,Sa.,20:00,Ja,Ja'
  ].join('\n');
  const p = await openPage({
    storage: { movesKey: 'k' },
    sheets: { tabs: [['Guckplan Herbst 2026', 111]], csv: { 111: csv } },
    streams: { status: {}, byAnilist: {}, release: {} },
    airings: [
      { airingAt: sec(2026, 9, 28, 14), episode: 4, media: MEDIA[1] },
      { airingAt: sec(2026, 9, 28, 15), episode: 2, media: MEDIA[4] },
      { airingAt: sec(2026, 9, 30, 16), episode: 2, media: MEDIA[2] }
    ],
    movesFile: { moves: [{ show: 'showalpha', title: 'Show Alpha', tag: 'Mi.', time: '19:30', skip: true, week: '2026-10-26' }] }
  });
  try {
    p.run("choices.time = 'watch'; setRange('week'); render(...lastWeekRender)");
    const day = () => p.document.querySelector('.day[data-date="2026-10-28"]');
    const card = name => [...day().querySelectorAll('.row')].find(r => r.querySelector('.title')?.textContent.includes(name));
    const button = () => day().querySelector('[data-pause-shift]');
    await p.click(p.$('editSchedule'));
    assert.equal(button().getAttribute('aria-pressed'), 'false');
    assert.ok(p.document.querySelector('.day[data-date="2026-10-31"] [data-pause-shift]'), 'available even without a pause');
    assert.match(card('Delta').querySelector('.time').textContent, /19:30/);
    assert.equal(day().querySelector('.row:last-child'), card('Alpha'));
    assert.match(card('Alpha').querySelector('.time').textContent, /Pause19:30/);
    await p.click(button(), 300);
    assert.equal(button().getAttribute('aria-pressed'), 'true');
    assert.match(card('Delta').querySelector('.time').textContent, /20:00/);
    assert.ok(p.state.movesSaved.moves.some(m => m.show === '@pauses' && m.day === '2026-10-28'));
    await p.click(button(), 300);
    assert.equal(button().getAttribute('aria-pressed'), 'false');
    assert.match(card('Delta').querySelector('.time').textContent, /19:30/);
  } finally { p.close(); }
});

test('a free slot after a show is used by dropping on its lower edge, without pushing anything', () => {
  const p = page(row('Alpha', '19:30') + row('Beta', '21:00'));
  p.fire('dragstart', p.byTitle('Delta'));
  const alpha = p.byTitle('Alpha');
  p.fire('dragover', alpha, yOf(p, alpha, 0.9));
  assert.match(p.ghost().textContent, /20:00.*Danach einfügen/);
  p.fire('drop', alpha, yOf(p, alpha, 0.9));
  assert.deepEqual(p.saved.map(([title, to]) => [title, to.time]), [['Delta', '20:00']]);
  assert.equal(p.ghost(), null);
});
test('after a double episode the next free slot counts its whole length, also with hidden group members', () => {
  const p = page(row('Alpha', '19:30', 2) + row('Beta', '21:30'), [{ day: 'Mo', title: 'Hidden', time: '21:00' }]);
  p.fire('dragstart', p.byTitle('Delta'));
  const alpha = p.byTitle('Alpha');
  p.fire('dragover', alpha, yOf(p, alpha, 0.9));
  p.fire('drop', alpha, yOf(p, alpha, 0.9));
  assert.deepEqual(p.saved.map(([title, to]) => [title, to.time]), [['Delta', '20:30']]);
});

test('on the middle of a show the two swap, across days, without pushing any other shows', () => {
  const p = page();
  p.fire('dragstart', p.byTitle('Delta'));
  const beta = p.byTitle('Beta');
  p.fire('dragover', beta, yOf(p, beta, 0.5));
  assert.match(p.ghost().textContent, /Tauschen/);
  assert.match(beta.querySelector('.time').textContent, /Di 21:00/);
  assert.equal(p.byTitle('Gamma').querySelector('.time').textContent, '20:30');
  p.fire('drop', beta, yOf(p, beta, 0.5));
  assert.deepEqual(p.saved.map(([t, to]) => [t, to.tag, to.time]), [['Delta', 'Mo', '20:00'], ['Beta', 'Di', '21:00']]);
});

test('one show swaps with the one show it is dropped on, also when that one shares its slot', () => {
  const p = page(undefined, [{day:'Mo', title:'Hidden', time:'20:00'}]);
  p.fire('dragstart', p.byTitle('Delta'));
  const beta = p.byTitle('Beta');
  p.fire('dragover', beta, yOf(p, beta, 0.5));
  p.fire('drop', beta, yOf(p, beta, 0.5));
  assert.deepEqual(p.saved.map(([t, to]) => [t, to.tag, to.time]), [['Delta', 'Mo', '20:00'], ['Beta', 'Di', '21:00']]);
});

test('a swap with a long episode is refused, and the card says why; one show of a slot swaps alone', () => {
  const p = page(row('Alpha','19:30',2) + row('Beta','20:30'));
  p.fire('dragstart', p.byTitle('Delta'));
  const alpha = p.byTitle('Alpha');
  p.fire('dragover', alpha, yOf(p, alpha, 0.5));
  assert.ok(p.ghost().classList.contains('refused'));
  assert.match(p.ghost().textContent, /Tauschen geht nicht.*lange Folge/);
  assert.match(p.w.document.getElementById('dragHint').textContent, /Tauschen geht nicht/);
  p.fire('drop', alpha, yOf(p, alpha, 0.5));
  assert.deepEqual(p.saved, []);
  const shared = page(undefined, [{day:'Di', title:'Hidden', time:'21:00'}]);
  shared.fire('dragstart', shared.byTitle('Delta'));
  const a = shared.byTitle('Alpha');
  shared.fire('dragover', a, yOf(shared, a, 0.5));
  shared.fire('drop', a, yOf(shared, a, 0.5));
  assert.deepEqual(shared.saved.map(([t, to]) => [t, to.tag, to.time]), [['Delta', 'Mo', '19:30'], ['Alpha', 'Di', '21:00']]);
});

test('a picked parallel slot swaps as one slot', async () => {
  const p = page(row('Alpha', '19:30') + row('Beta', '19:30') + row('Gamma', '20:00'));
  const group = p.w.document.createElement('div');
  group.className = 'shared parallel-slot';
  p.byTitle('Alpha').before(group);
  group.append(p.byTitle('Alpha'), p.byTitle('Beta'));
  await Promise.resolve();
  p.pick('Alpha', 'Beta');
  p.fire('dragstart', p.byTitle('Alpha'));
  const delta = p.byTitle('Delta');
  p.fire('dragover', delta, yOf(p, delta, 0.5));
  assert.match(p.ghost().textContent, /2 Serien.*Tauschen/);
  p.fire('drop', delta, yOf(p, delta, 0.5));
  assert.deepEqual(p.saved.map(([t, to]) => [t, to.tag, to.time]), [
    ['Alpha','Di','21:00'], ['Beta','Di','21:00'], ['Delta','Mo','19:30']
  ]);
});

test('swap drag saves both destinations together and undo restores the original plan', async () => {
  const csv = [
    'Anime Titel,Eng Anime Titel,Wo,Tag,Uhrzeit,MaRyo,Belly',
    'Show Alpha,Alpha EN,C,Mi.,19:30,Ja,Ja',
    'Show Beta,Beta EN,C,Sa.,20:00,Ja,Ja'
  ].join('\n');
  const p = await openPage({
    storage: { movesKey: 'k', time: 'watch' },
    sheets: { tabs: [['Guckplan Herbst 2026', 111]], csv: { 111: csv } },
    airings: [
      { airingAt: sec(2026, 9, 28, 14), episode: 4, media: MEDIA[1] },
      { airingAt: sec(2026, 9, 30, 16), episode: 2, media: MEDIA[2] }
    ]
  });
  try {
    await p.click(p.$('editSchedule'));
    p.run(script);
    const fire = (type, row) => {
      const e = new p.window.Event(type, {bubbles:true,cancelable:true});
      Object.assign(e, {clientY:20, dataTransfer:{setData(){}}});
      row.dispatchEvent(e);
    };
    const row = name => p.document.querySelector(`[data-move-title="${name}"]`).closest('.row');
    fire('dragstart', row('Show Alpha'));
    fire('dragover', row('Show Beta'));
    assert.match(p.document.querySelector('.drop-ghost').textContent, /Tauschen/);
    fire('drop', row('Show Beta'));
    await p.settle(500);
    assert.deepEqual(p.state.movesSaved.moves.map(m=>[m.show,m.tag,m.time]).sort(), [
      ['showalpha','Sa.','20:00'], ['showbeta','Mi.','19:30']
    ]);
    await p.click(p.$('noticeUndo'), 300);
    assert.deepEqual(p.state.movesSaved.moves, []);
  } finally { p.close(); }
});

test('live drag projection uses planned destinations and shows actual times after delays', async () => {
  const csv = [
    'Anime Titel,Eng Anime Titel,Wo,Tag,Uhrzeit,MaRyo,Belly',
    'Show Alpha,Alpha EN,C,Mi.,19:30,Ja,Ja',
    'Show Beta,Beta EN,C,Sa.,20:00,Ja,Ja'
  ].join('\n');
  const p = await openPage({
    storage: { movesKey: 'k', time: 'watch' },
    sheets: { tabs: [['Guckplan Herbst 2026', 111]], csv: { 111: csv } },
    airings: [
      { airingAt: sec(2026, 9, 28, 14), episode: 4, media: MEDIA[1] },
      { airingAt: sec(2026, 9, 30, 16), episode: 2, media: MEDIA[2] }
    ],
    movesFile: { moves: [], delays: [{day:'2026-10-31',show:'@19:00',minutes:30}] }
  });
  try {
    await p.click(p.$('editSchedule'));
    p.run(script);
    const fire = (type, row) => {
      const e = new p.window.Event(type, {bubbles:true,cancelable:true});
      Object.assign(e, {clientY:20, dataTransfer:{setData(){}}});
      row.dispatchEvent(e);
    };
    const row = name => p.document.querySelector(`[data-move-title="${name}"]`).closest('.row');
    assert.match(row('Show Beta').querySelector('.time').textContent, /20:30/);
    fire('dragstart', row('Show Alpha'));
    fire('dragover', row('Show Beta'));
    assert.match(p.document.querySelector('.drop-ghost-time').textContent, /20:30 · Plan 20:00/);
    assert.equal(p.state.movesSaved, undefined, 'hover is read-only');
    assert.equal(p.run('moves.length'), 0, 'projection restores the schedule state');
    fire('drop', row('Show Beta'));
    await p.settle(500);
    assert.equal(p.state.movesSaved.moves.find(m=>m.show==='showalpha').time, '20:00');
    assert.match(row('Show Alpha').querySelector('.time').textContent, /20:30/);
  } finally { p.close(); }
});

test('drag projection previews an absence pause without saving or changing the current plan', async () => {
  const p = await openPage({
    storage: { movesKey: 'k', time: 'watch' },
    movesFile: { moves: [], absent: [{day:'2026-10-29',people:['MaRyo']}] }
  });
  try {
    const result = p.run(`(() => {
      const b = document.querySelector('[data-move-title="Show Alpha"]');
      const original = moves;
      const preview = projectDragMove({tag:'Do.',time:'21:00'}, [], [b]);
      return { result:preview.dragged[0].result, unchanged:moves===original };
    })()`);
    assert.equal(result.result.paused, true);
    assert.ok(result.result.missing.includes('MaRyo'));
    assert.ok(result.unchanged);
    assert.equal(p.state.movesSaved, undefined);
  } finally { p.close(); }
});

test('multi-slot selection preserves relative times and pushes the destination by the block length', () => {
  const p = page(row('Alpha','19:30',2) + row('Beta','20:30') + row('Gamma','21:30'));
  p.pick('Alpha', 'Beta');
  // Drag from the second selected slot: the first remains the beginning of the block.
  p.fire('dragstart', p.byTitle('Beta'));
  const delta = p.byTitle('Delta');
  p.fire('dragover', delta, yOf(p,delta,0.1));
  assert.match(p.ghost().textContent, /2 Slots · 2 Serien/);
  assert.match(p.ghost().querySelector('.drop-ghost-time').textContent, /21:00 \/ 22:00/);
  p.fire('drop', delta, yOf(p,delta,0.1));
  assert.deepEqual(p.saved.map(([t,to])=>[t,to.tag,to.time]), [
    ['Alpha','Di','21:00'], ['Beta','Di','22:00'], ['Delta','Di','22:30']
  ]);
});

test('picked blocks cannot overlap fixed slots and only move within one day', () => {
  const p = page(undefined, [], ['Di']);
  p.pick('Alpha', 'Beta');
  p.fire('dragstart',p.byTitle('Alpha'));
  const d = p.byTitle('Delta');
  // Drop afterwards is permitted, but not on an occupied part of a fixed evening.
  p.fire('dragover',d,yOf(p,d,0.9));
  assert.match(p.ghost().textContent,/21:30 \/ 22:00/);
  p.w.document.dispatchEvent(new p.w.KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
  assert.deepEqual(p.saved,[]);
  const fixed = page(undefined,[{day:'Di',title:'Hidden',time:'22:00'}],['Di']);
  fixed.pick('Alpha', 'Beta');
  fixed.fire('dragstart',fixed.byTitle('Alpha'));
  const late = fixed.byTitle('Delta');
  fixed.fire('dragover',late,yOf(fixed,late,0.9));
  assert.equal(fixed.ghost(),null);
  fixed.fire('drop',late,yOf(fixed,late,0.9));
  assert.deepEqual(fixed.saved,[]);
  const days = page();
  days.pick('Alpha', 'Delta');
  days.fire('dragstart', days.byTitle('Alpha'));
  assert.match(days.w.document.getElementById('dragHint').textContent, /nur mit Serien eines Tages/);
  assert.equal(days.ghost(), null);
});

test('a range containing parallel members moves them together and preserves the next slot offset', async () => {
  const p = page(row('Alpha','19:30')+row('Beta','19:30')+row('Gamma','20:00'));
  const group = p.w.document.createElement('div');
  group.className='shared parallel-slot';
  p.byTitle('Alpha').before(group);
  group.append(p.byTitle('Alpha'),p.byTitle('Beta'));
  await Promise.resolve();
  p.pick('Alpha', 'Beta', 'Gamma');
  p.fire('dragstart',p.byTitle('Gamma'));
  const d=p.byTitle('Delta');
  p.fire('dragover',d,yOf(p,d,0.9));
  p.fire('drop',d,yOf(p,d,0.9));
  assert.deepEqual(p.saved.map(([t,to])=>[t,to.tag,to.time]), [
    ['Alpha','Di','21:30'],['Beta','Di','21:30'],['Gamma','Di','22:00']
  ]);
});

test('multi-slot drag commits the whole range once and undo restores every slot', async () => {
  const csv = [
    'Anime Titel,Eng Anime Titel,Wo,Tag,Uhrzeit,MaRyo,Belly',
    'Show Alpha,Alpha EN,C,Mi.,19:30,Ja,Ja',
    'Show Beta,Beta EN,C,Mi.,20:00,Ja,Ja',
    'Show Gamma,Gamma EN,C,Sa.,20:00,Ja,Ja'
  ].join('\n');
  const p = await openPage({
    storage:{movesKey:'k',time:'watch'},
    sheets:{tabs:[['Guckplan Herbst 2026',111]],csv:{111:csv}},
    streams:{status:{},byAnilist:{},release:{}},
    airings:[1,2,3].map(id=>({airingAt:sec(2026,9,28,10),episode:4,media:MEDIA[id]}))
  });
  try {
    await p.click(p.$('editSchedule'));
    p.run(script);
    const row=name=>p.document.querySelector(`[data-move-title="${name}"]`).closest('.row');
    const fire=(type,el)=>{
      const e=new p.window.Event(type,{bubbles:true,cancelable:true});
      Object.assign(e,{clientY:20,dataTransfer:{setData(){}}});
      el.dispatchEvent(e);
    };
    await p.click(row('Show Alpha').querySelector('.bulk-skip-pick'));
    await p.click(row('Show Beta').querySelector('.bulk-skip-pick'));
    fire('dragstart',row('Show Beta'));
    fire('dragover',row('Show Gamma'));
    assert.match(p.document.querySelector('.drop-ghost').textContent,/2 Slots/);
    fire('drop',row('Show Gamma'));
    await p.settle(500);
    assert.deepEqual(p.state.movesSaved.moves.map(m=>[m.show,m.tag,m.time]).sort(), [
      ['showalpha','Sa.','20:30'],['showbeta','Sa.','21:00']
    ]);
    assert.equal(p.$('scheduleUndoHistory').textContent,'Rückgängig (1)');
    await p.click(p.$('noticeUndo'),300);
    assert.deepEqual(p.state.movesSaved.moves,[]);
  } finally { p.close(); }
});

test('"daneben" names who would have both shows at once, and says nothing when nobody does', () => {
  const p = page(undefined, [], [], { Delta: ['Terra', 'Rei'], Beta: ['Rei', 'Blue'], Gamma: ['Blue'] });
  p.fire('dragstart', p.byTitle('Delta'));
  const beta = p.byTitle('Beta'), gamma = p.byTitle('Gamma');
  p.fire('dragover', beta, yOf(p, beta, 0.5), 270);
  assert.match(p.ghost().textContent, /Daneben⚠ Rei schaut beide/);
  p.fire('dragover', gamma, yOf(p, gamma, 0.5), 270);
  assert.doesNotMatch(p.ghost().textContent, /beide/);
});
test('−30 / +30: the picks move together from where they are planned, the shows after them make room', async () => {
  const p = page();
  p.pick('Alpha', 'Beta');
  assert.equal(await p.w.shiftPicks(30), '');
  assert.deepEqual(p.saved.map(([t, to]) => [t, to.time]), [['Alpha', '20:00'], ['Beta', '20:30'], ['Gamma', '21:00']]);
  const q = page();
  q.pick('Gamma');
  await q.w.shiftPicks(-30);
  assert.deepEqual(q.saved.map(([t, to]) => [t, to.time]), [['Gamma', '20:00'], ['Beta', '20:30']]);
});
