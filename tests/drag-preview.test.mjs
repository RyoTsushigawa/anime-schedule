import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
// Dragging a show: a preview card shows where it would land, with the time that will be saved; before or after
// a show it takes that slot and the shows after it move up one slot each until a free slot; "daneben" sits next to the show it would share the slot with; Escape removes it, nothing is saved.
const script = readFileSync(new URL('../drag-moves.js', import.meta.url), 'utf8');
const row = (title, time, len) => `<div class="row" data-watch-time="${time}"${len ? ` data-len="${len}"` : ''}><div class="time">${time}</div><span>${title}</span><button class="move" data-move-title="${title}"></button></div>`;
function page(monday, hidden = []) {
  const dom = new JSDOM(`<!doctype html><body><div id="dragHint" hidden></div><div id="list">
    <section class="day" data-date="Mo" data-move-day="Mo"><h2>Montag</h2>${monday || row('Alpha', '19:30') + row('Beta', '20:00') + row('Gamma', '20:30')}</section>
    <section class="day" data-date="Di" data-move-day="Di"><h2>Dienstag</h2>${row('Delta', '21:00')}</section></div></body>`, { runScripts: 'outside-only', pretendToBeVisual: true });
  const w = dom.window, saved = [];
  // every row is 40px high, stacked in document order (enough for the quarter rule of the drop target)
  w.HTMLElement.prototype.getBoundingClientRect = function () {
    const all = [...w.document.querySelectorAll('.row, .drop-ghost, h2')], i = all.indexOf(this);
    return { top: i * 40, bottom: i * 40 + 40, height: 40, left: 0, width: 300 };
  };
  Object.assign(w, { $: id => w.document.getElementById(id), canMove: () => true, view: 'week', weekOffset: 0, NIGHT_UNTIL: 6, SLOT_MINUTES: 30,
    parseTime: t => (t || '').match(/^(\d{1,2})[:.](\d{2})/)?.slice(1).map(Number),
    esc: s => String(s).replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`), placeByDrag: (b, to, others = []) => saved.push([b.dataset.moveTitle, to], ...others.map(o => [o.title, o.to])) });
  // the group plan (render(..., true)): the shows on the page plus `hidden` ones a solo view leaves out
  const mins = t => { const [h, m] = t.split(':').map(Number); return (h < 6 ? h + 24 : h) * 60 + m; };
  const plan = [...w.document.querySelectorAll('.day')].map(d => ({ date: d.dataset.date, rows: [
    ...[...d.querySelectorAll('.row')].map(r => ({ title: r.querySelector('span').textContent, time: r.dataset.watchTime, len: r.dataset.len })),
    ...hidden.filter(x => x.day === d.dataset.date)
  ].map(x => ({ show: { romaji: x.title }, slot: { tag: d.dataset.date, time: x.time }, watchAt: mins(x.time), episodes: x.len ? [1, 2] : [1] })) }));
  Object.assign(w, { lastWeekRender: [], render: () => plan, isoDay: d => d, norm: t => String(t).toLowerCase(),
    clockHM: { format: d => `${String(Math.floor(d.getTime() / 60) % 24).padStart(2, '0')}:${String(d.getTime() % 60).padStart(2, '0')}` } });
  w.eval(script);
  const fire = (type, el, y) => { const e = new w.Event(type, { bubbles: true, cancelable: true }); Object.assign(e, { clientY: y, dataTransfer: { setData() {} } }); el.dispatchEvent(e); };
  const byTitle = t => [...w.document.querySelectorAll('.row')].find(r => r.textContent.includes(t));
  const ghost = () => w.document.querySelector('.drop-ghost');
  const order = day => [...w.document.querySelector(`[data-move-day="${day}"]`).children].map(e => e.matches('.drop-ghost') ? 'GHOST' : e.querySelector('span')?.textContent).slice(1);
  return { w, fire, byTitle, ghost, order, saved };
}
const yOf = (p, el, f) => el.getBoundingClientRect().top + 40 * f;

test('before a show: the preview opens space there, with the time that is saved', () => {
  const p = page();
  p.fire('dragstart', p.byTitle('Delta'));
  const beta = p.byTitle('Beta');
  p.fire('dragover', beta, yOf(p, beta, 0.1));
  assert.deepEqual(p.order('Mo'), ['Alpha', 'GHOST', 'Beta', 'Gamma']);
  // it takes Beta's slot; Beta and Gamma show their new time, the old one struck through
  assert.equal(p.ghost().querySelector('.drop-ghost-time').textContent, '20:00');
  assert.equal(p.byTitle('Beta').querySelector('.time').innerHTML, '<s>20:00</s> 20:30');
  assert.equal(p.byTitle('Gamma').querySelector('.time').innerHTML, '<s>20:30</s> 21:00');
  assert.equal(p.byTitle('Alpha').querySelector('.time').innerHTML, '19:30');
  // over the preview itself nothing moves
  p.fire('dragover', p.ghost(), yOf(p, p.ghost(), 0.5));
  assert.deepEqual(p.order('Mo'), ['Alpha', 'GHOST', 'Beta', 'Gamma']);
  p.fire('drop', p.ghost(), yOf(p, p.ghost(), 0.5));
  assert.equal(p.ghost(), null);
  assert.equal(p.byTitle('Beta').querySelector('.time').innerHTML, '20:00', 'the preview times are gone again');
  assert.deepEqual(p.saved.map(([t, to]) => [t, to.tag, to.time]), [['Delta', 'Mo', '20:00'], ['Beta', 'Mo', '20:30'], ['Gamma', 'Mo', '21:00']]);
});
test('"daneben": the preview sits next to the show it would share the slot with', () => {
  const p = page();
  p.fire('dragstart', p.byTitle('Delta'));
  const beta = p.byTitle('Beta');
  p.fire('dragover', beta, yOf(p, beta, 0.5));
  assert.deepEqual(p.order('Mo'), ['Alpha', 'Beta', 'GHOST', 'Gamma']);
  assert.ok(p.ghost().classList.contains('beside'));
  assert.equal(p.ghost().querySelector('.drop-ghost-time').textContent, '20:00 · daneben');
  assert.ok(beta.classList.contains('drop-slot'));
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
  p.fire('drop', p.ghost(), yOf(p, p.ghost(), 0.5));
  assert.deepEqual(p.saved.map(([t, to]) => [t, to.time]), [['Omega', '20:00'], ['Beta', '20:30'], ['Gamma', '21:30']]);
});
test('after a show: the slot after it; nothing moves when that slot is free', () => {
  const p = page();
  p.fire('dragstart', p.byTitle('Delta'));
  const gamma = p.byTitle('Gamma');
  p.fire('dragover', gamma, yOf(p, gamma, 0.9));
  p.fire('drop', p.ghost(), yOf(p, p.ghost(), 0.5));
  assert.deepEqual(p.saved.map(([t, to]) => [t, to.time]), [['Delta', '21:00']]);
});
test('shows a solo view hides move up too, so nothing ends up in the same slot', () => {
  const p = page(undefined, [{ day: 'Mo', title: 'Hidden', time: '20:30' }]);
  p.fire('dragstart', p.byTitle('Delta'));
  const beta = p.byTitle('Beta');
  p.fire('dragover', beta, yOf(p, beta, 0.1));
  p.fire('drop', p.ghost(), yOf(p, p.ghost(), 0.5));
  assert.deepEqual(p.saved.map(([t, to]) => [t, to.time]), [['Delta', '20:00'], ['Beta', '20:30'], ['Gamma', '21:00'], ['Hidden', '21:00']]);
});
