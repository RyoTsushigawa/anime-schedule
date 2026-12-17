import { CALENDAR_YEAR, calendarState, readOpened, writeOpened } from './advent-core.mjs';
import { doors, sample } from './advent-content.mjs';
import { mountAnswers } from './advent-answers.mjs';
import { review, loadReview, mountReview, summary } from './advent-review.mjs';
const $ = id => document.getElementById(id);
const preview = new URLSearchParams(location.search).get('preview') === '1';
let currentDoor = 0;
let storage;
try {
  storage = localStorage;
} catch {}
let opened = readOpened(storage),
  lastTrigger = null;
let answered = new Set();
try {
  answered = new Set(JSON.parse(storage.getItem('advent-answered:' + CALENDAR_YEAR) || '[]'));
} catch {}
function markAnswered(n) {
  if (preview || !n || answered.has(n)) return;
  answered.add(n);
  try {
    storage.setItem('advent-answered:' + CALENDAR_YEAR, JSON.stringify([...answered]));
  } catch {}
  render();
}
const types = { quiz: 'Anime-Quiz', challenge: 'Mini-Challenge', prompt: 'Für die Runde' };
function el(tag, text, className) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (className) node.className = className;
  return node;
}
function render() {
  const state = calendarState();
  $('adventDoors').replaceChildren(
    ...doors.map((_, i) => {
      const n = i + 1,
        available = preview || n <= state.available,
        seen = !preview && opened.has(n) && available,
        done = seen && answered.has(n),
        missed = !preview && available && !done && n < (state.today || 25),
        b = el('button', null, 'advent-door');
      b.type = 'button';
      b.dataset.day = n;
      b.setAttribute('aria-disabled', String(!available));
      b.setAttribute(
        'aria-label',
        `${n}. Dezember · ${available ? (done ? 'beantwortet' : missed ? 'nachholen' : seen ? 'schon geöffnet' : 'Türchen öffnen') : 'noch geschlossen'}`
      );
      b.classList.toggle('is-open', seen);
      b.classList.toggle('is-today', state.today === n);
      const verdict = preview ? review.doors?.[n]?.status : '';
      if (verdict) b.dataset.review = verdict;
      b.append(
        el('span', String(n).padStart(2, '0'), 'door-number'),
        el(
          'span',
          preview
            ? verdict === 'ok'
              ? '✓ Passt'
              : verdict === 'change'
                ? '✎ Ändern'
                : 'Offen'
            : done
              ? '✓ Beantwortet'
              : missed
                ? 'Nachholen'
                : seen
                  ? 'Geöffnet'
                  : state.today === n
                    ? 'Heute'
                    : available
                      ? 'Öffnen'
                      : `${n}. Dezember`,
          'door-note'
        )
      );
      b.addEventListener('click', () => openDoor(n, b));
      return b;
    })
  );
  $('adventCount').textContent = `${[...opened].filter(n => n <= state.available).length} von 24 geöffnet`;
  $('adventToday').hidden = preview || !state.today;
  $('adventReview').hidden = !preview;
  if (preview) $('adventReviewSummary').textContent = summary();
  $('adventStatus').textContent =
    state.available === 0
      ? 'Das erste Türchen öffnet am 1. Dezember.'
      : state.available === 24
        ? 'Alle Türchen sind offen. Viel Spaß beim Nachholen!'
        : `${state.available} Türchen warten auf dich.`;
  updateSnow();
}
function openDoor(n, trigger) {
  if (!preview && n && n > calendarState().available) {
    $('adventStatus').textContent =
      `Noch ein bisschen Geduld: Dieses Türchen öffnet am ${n}. Dezember ${CALENDAR_YEAR}.`;
    return;
  }
  currentDoor = n || 0;
  lastTrigger = trigger;
  const item = n ? doors[n - 1] : sample;
  $('adventDoorType').textContent = (n ? `${n}. Dezember` : 'Probetürchen') + ' · ' + types[item.type];
  $('adventDoorTitle').textContent = item.title;
  const body = $('adventDoorBody');
  body.replaceChildren(el('p', item.text));
  if (item.type === 'quiz') {
    const choices = el('div', null, 'advent-choices'),
      answer = el('p', null, 'advent-answer');
    answer.hidden = true;
    answer.setAttribute('role', 'status');
    item.options.forEach((option, i) => {
      const b = el('button', option);
      b.type = 'button';
      b.addEventListener('click', () => {
        [...choices.children].forEach((button, j) => {
          button.disabled = true;
          button.classList.toggle('correct', j === item.answer);
        });
        answer.textContent = (i === item.answer ? 'Richtig! ' : 'Fast! ') + item.explanation;
        answer.hidden = false;
        markAnswered(n);
      });
      choices.append(b);
    });
    body.append(choices, answer);
  } else body.append(el('p', item.note, 'advent-prompt-note'));
  if (n && !preview) {
    opened.add(n);
    if (!writeOpened(storage, opened))
      body.append(
        el(
          'p',
          'Dein Browser kann den Fortschritt gerade nicht speichern. Die Türchen funktionieren trotzdem.',
          'advent-prompt-note'
        )
      );
    render();
  }
  if (!preview) {
    const answers = el('section', null, 'advent-answers');
    body.append(answers);
    mountAnswers(answers, n || 0, { chain: !!item.chain, onAnswered: () => markAnswered(n) });
  } else if (n) {
    const box = el('section', null, 'advent-answers advent-review-box');
    body.append(box);
    mountReview(box, n, render);
  }
  $('adventReviewNav').hidden = !preview || !n;
  $('adventPrev').disabled = n <= 1;
  $('adventNext').disabled = n >= 24;
  $('adventDialog').showModal();
  $('adventClose').focus();
}
function close() {
  $('adventDialog').close();
}
$('adventPrev').addEventListener('click', () => {
  const n = currentDoor - 1;
  close();
  openDoor(n, document.querySelector(`[data-day="${n}"]`));
});
$('adventNext').addEventListener('click', () => {
  const n = currentDoor + 1;
  close();
  openDoor(n, document.querySelector(`[data-day="${n}"]`));
});
$('adventClose').addEventListener('click', close);
$('adventDone').addEventListener('click', close);
$('adventDialog').addEventListener('close', () => {
  const n = lastTrigger?.dataset.day;
  (n ? document.querySelector(`[data-day="${n}"]`) : lastTrigger)?.focus();
});
$('adventDialog').addEventListener('click', e => {
  if (e.target === $('adventDialog')) {
    const r = e.target.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) close();
  }
});
$('adventSample').addEventListener('click', e => openDoor(null, e.currentTarget));
$('adventToday').addEventListener('click', e => {
  const today = calendarState().today;
  if (today) openDoor(today, e.currentTarget);
});
// the snow itself is snow.js (also on the Plan); this button switches it everywhere in this browser
function updateSnow() {
  const snow = window.SiteSnow;
  const button = $('adventSnow');
  button.hidden = !snow?.december();
  if (!snow) return;
  button.setAttribute('aria-pressed', String(snow.on));
  const label = snow.on ? 'Schnee an' : 'Schnee aus';
  button.querySelector('span').textContent = label;
  button.setAttribute('aria-label', label);
  button.title = label;
}
$('adventSnow').addEventListener('click', () => {
  window.SiteSnow?.set(!window.SiteSnow.on);
  updateSnow();
});
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) render();
  else updateSnow();
});
window.addEventListener('storage', e => {
  if (e.key === 'advent-opened-' + CALENDAR_YEAR) {
    opened = readOpened(storage);
    render();
  }
});
// Refresh availability over midnight without interrupting an open door or keyboard focus.
let available = calendarState().available;
setInterval(() => {
  const next = calendarState().available;
  if (next !== available) {
    available = next;
    render();
  } else updateSnow();
}, 30000);
render();
if (preview)
  loadReview().then(render, e => {
    $('adventReviewSummary').textContent = failText(e, 'Freigaben konnten nicht geladen werden');
  });
