// Main page, part 6: loading the views, moving shows (moves.json), Nachholen and the catch-up planner.
let weekLoadGeneration = 0;
async function loadContent(refresh = false) {
  const generation = ++weekLoadGeneration;
  if (view === 'score') return drawRateList();
  if (listView()) return loadCatchup(refresh);
  const start = weekStart(weekOffset);
  const end = new Date(start);
  end.setDate(end.getDate() + 6);
  const currentWeek = () =>
    generation === weekLoadGeneration && view === 'week' && start.getTime() === weekStart(weekOffset).getTime();
  // the year only for weeks far away: "28. Dez. – 3. Jan." is clear around New Year and keeps the bar on one line
  const year = Math.abs(start - weekStart(0)) > 56 * 864e5;
  const fmt = d => d.toLocaleDateString('de-DE', { day: 'numeric', month: 'short', ...(year && { year: 'numeric' }) });
  // "9. – 15. Nov." within a month, "26. Okt. – 1. Nov." across two
  const dates =
    !year && start.getMonth() === end.getMonth() ? `${start.getDate()}. – ${fmt(end)}` : `${fmt(start)} – ${fmt(end)}`;
  const selectedDay =
    range === 'today' ? watchEvening() : range === 'day' && pickedDay ? new Date(pickedDay + 'T12:00:00') : null;
  $('week').textContent = selectedDay ? `${shortDayName(selectedDay)} ${fmt(selectedDay)}` : dates;
  $('weekSub').textContent = selectedDay ? `${$('week').textContent} · Einzelansicht` : dates;
  $('week').title = dates;
  if (!weekCached(start) && !(refresh && document.querySelector('#list .row'))) $('list').innerHTML = LOADING_HTML;
  const lastWeek = new Date(start);
  lastWeek.setDate(lastWeek.getDate() - 7);
  const airings = Promise.all([fetchWeek(lastWeek), fetchWeek(start)]);
  airings.catch(() => {});
  await tabsReady;
  if (!currentWeek()) return;
  const needed = new Map();
  for (const date of [lastWeek, start, end]) for (const t of activeTabs(tabs, date)) needed.set(t.gid, t);
  const plans = new Map();
  const problems = [];
  await Promise.all(
    [...needed.values()].map(t =>
      sheetFor(t)
        .then(sheet => {
          plans.set(t.gid, sheet);
          setNote('missing ' + t.gid, null);
        })
        .catch(e => {
          problems.push(`${t.name}: ${e.message}`);
          setNote(
            'missing ' + t.gid,
            `${unreachable('Google Sheets')}: „${t.name}“ konnte nicht gelesen werden, seine Serien fehlen.`
          );
        })
    )
  );
  const weekTabs = [...new Set([tabFor(tabs, start), tabFor(tabs, end)])];
  if (!currentWeek()) return;
  if (!weekTabs.some(t => plans.has(t.gid))) {
    if (refresh && document.querySelector('#list .row')) {
      notice('Der Guckplan konnte nicht aktualisiert werden. Es werden weiter die bisherigen Daten angezeigt.');
      return;
    }
    $('list').innerHTML = failed(
      navigator.onLine === false
        ? 'Du bist offline, und dieser Guckplan ist in diesem Browser noch nicht gespeichert.'
        : `Der Guckplan konnte nicht gelesen werden (${problems.join('; ') || 'unbekannter Fehler'}).`
    );
    return;
  }
  $('tabName').textContent = weekTabs.map(t => t.name).join(' / ');
  rememberColors(plans.values());
  fillPeople([...new Set(weekTabs.flatMap(t => plans.get(t.gid)?.people || []))]);
  const previewKey = 'weekPreview:' + start.getTime();
  const saved = savedWeek(start);
  let painted = false;
  const savedItems =
    saved && !document.querySelector('#list .row') ? [...(savedWeek(lastWeek)?.items || []), ...saved.items] : null;
  if (savedItems) {
    setNote(previewKey, '~Gespeicherter Zeitplan · wird aktualisiert…');
    try {
      render(savedItems, start, plans);
      painted = true;
      if (!refresh) scrollToStart();
    } catch {
      setNote(previewKey, null);
    }
  }
  try {
    const items = (await airings).flat();
    if (!currentWeek()) return;
    setNote(previewKey, null);
    render(items, start, plans, false, !!painted);
    // the group's AniList progress: an episode everyone has seen before its slot becomes a skip (seenByAll)
    refreshGroupSeen(items.map(it => it.media.id)).then(
      changed => {
        if (changed && currentWeek() && lastWeekRender) render(...lastWeekRender, false, true);
      },
      () => {}
    );
    chaseLookups();
    if (!refresh && !painted) scrollToStart();
    resumeScroll();
    updateCatchupCount();
    readyNeighbours(start);
  } catch (e) {
    if (!currentWeek()) return;
    if (painted) {
      setNote(
        previewKey,
        `Sendetermine konnten nicht aktualisiert werden. Gespeicherter Stand: ${savedAt(saved.time)}.`
      );
      render(savedItems, start, plans, false, true);
      resumeScroll();
      return;
    }
    if (refresh && document.querySelector('#list .row')) {
      notice(
        `Der Zeitplan konnte nicht aktualisiert werden: ${e.message}. Es werden weiter die bisherigen Daten angezeigt.`
      );
      return;
    }
    $('list').innerHTML = failed(failText(e, 'Der Zeitplan konnte nicht geladen werden'));
  }
}
$('list').addEventListener('click', e => {
  if (e.target.closest('.retry')) load();
});
$('list').addEventListener('click', e => {
  const more = e.target.closest('.who-more');
  if (!more) return;
  const open = more.parentElement.classList.toggle('open');
  more.setAttribute('aria-expanded', open);
  more.textContent = open ? '–' : more.dataset.more;
});
let range = 'rest';
let pickedDay = null;
function pickDay(iso) {
  const isToday = weekOffset === 0 && iso === isoDay(watchEvening());
  if (isToday ? range === 'today' : range === 'day' && pickedDay === iso) setRange(weekOffset === 0 ? 'rest' : 'week');
  else if (isToday) setRange('today');
  else {
    setRange('day');
    pickedDay = iso;
  }
  enter = { y: 4 };
  load();
}
function stepDay(by) {
  const [y, m, d] = (range === 'today' ? isoDay(watchEvening()) : pickedDay).split('-').map(Number);
  const next = new Date(y, m - 1, d + by);
  if (next < weekStart(weekOffset)) weekOffset--;
  else if (next >= weekStart(weekOffset + 1)) weekOffset++;
  if (weekOffset === 0 && isoDay(next) === isoDay(watchEvening())) setRange('today');
  else {
    setRange('day');
    pickedDay = isoDay(next);
  }
  enter = { x: by * 14 };
  load();
}
function setRange(next) {
  range = next;
  if (next !== 'day') pickedDay = null;
  $('fullWeek').setAttribute('aria-pressed', range === 'week');
  $('jumpToday').setAttribute('aria-current', weekOffset === 0 && range === 'today' ? 'date' : 'false');
  $('fullWeek').title =
    range === 'week' ? 'Ganze Woche wird angezeigt · Klick: wieder ab heute' : 'Alle sieben Tage anzeigen';
  $('fullWeek').setAttribute('aria-label', $('fullWeek').title);
}
setRange('rest');
let resumeY = null,
  resumeShow = '';
try {
  const place = JSON.parse(sessionStorage.getItem('resumePlace'));
  sessionStorage.removeItem('resumePlace');
  // U: back from a streaming service after the browser dropped the page: the same week, day and spot again
  let stream = null;
  try {
    stream = !place && JSON.parse(sessionStorage.getItem('streamReturn'));
    sessionStorage.removeItem('streamReturn');
  } catch {}
  const back = place || (stream && Date.now() - stream.time < 4 * 3600000 && stream.view === 'week' && stream);
  if (back) {
    weekOffset = back.weekOffset;
    setRange(back.range);
    pickedDay = back.pickedDay;
    resumeY = back.y;
  }
  // the show that was opened: highlighted and in view, like a shared link (sharedShowKey)
  if (back === stream && stream?.key) {
    resumeShow = stream.key;
    resumeY = null;
  }
} catch {}
let sharedShowKey = resumeShow;
let sharedShowShown = false;
{
  const params = new URLSearchParams(location.search);
  const date = params.get('day');
  if (/^\d{4}-\d{2}-\d{2}$/.test(date || '')) {
    const picked = new Date(date + 'T12:00:00');
    if (isoDay(picked) === date) {
      const today = weekStart(0);
      weekOffset = Math.floor(
        Math.round(
          (Date.UTC(picked.getFullYear(), picked.getMonth(), picked.getDate()) -
            Date.UTC(today.getFullYear(), today.getMonth(), today.getDate())) /
            86400000
        ) / 7
      );
      view = 'week';
      setRange('day');
      pickedDay = date;
      sharedShowKey = params.get('show') || '';
    }
  }
}
function resumeScroll() {
  if (resumeY !== null) scrollTo(0, resumeY);
  resumeY = null;
}
$('prev').onclick = () => {
  weekOffset--;
  setRange('week');
  enter = { x: -14 };
  load();
};
$('next').onclick = () => {
  weekOffset++;
  setRange('week');
  enter = { x: 14 };
  load();
};
$('list').addEventListener('click', e => {
  const step = e.target.closest('[data-week-step]');
  if (step) $(step.dataset.weekStep === '1' ? 'next' : 'prev').click();
});
$('jumpToday').onclick = () => {
  setView('week');
  weekOffset = 0;
  setRange('today');
  enter = { y: 4 };
  load();
};
$('fullWeek').onclick = () => {
  if (range === 'week') {
    weekOffset = 0;
    setRange('rest');
  } else setRange('week');
  enter = { y: 4 };
  load();
};
$('list').addEventListener('click', e => {
  if (e.target.closest('[data-rest-of-week]')) {
    setRange('rest');
    enter = { y: 4 };
    load();
  }
  const jump = e.target.closest('[data-jump]');
  if (jump) pickDay(jump.dataset.jump);
});
{
  let from = null;
  $('list').addEventListener(
    'touchstart',
    e => {
      const t = e.touches[0];
      from =
        e.touches.length === 1 &&
        view === 'week' &&
        document.body.classList.contains('no-move') &&
        t.clientX > 24 &&
        t.clientX < innerWidth - 24
          ? { x: t.clientX, y: t.clientY, at: Date.now() }
          : null;
    },
    { passive: true }
  );
  $('list').addEventListener(
    'touchend',
    e => {
      if (!from) return;
      const t = e.changedTouches[0],
        dx = t.clientX - from.x,
        dy = t.clientY - from.y,
        quick = Date.now() - from.at < 700;
      from = null;
      if (!quick || Math.abs(dx) <= 70 || Math.abs(dx) <= 2 * Math.abs(dy)) return;
      if ((range === 'day' || range === 'today') && !searching()) stepDay(dx < 0 ? 1 : -1);
      else $(dx < 0 ? 'next' : 'prev').click();
    },
    { passive: true }
  );
}
stash.drop('todayFirst');
stash.drop('others');
const MOVES_API = 'https://api.github.com/repos/RyoTsushigawa/anime-schedule/contents/moves.json';
let moves = [];
// The moves as last seen on the server (loaded, or written by this browser): what a save compares with, so it
// writes only this browser's own changes and keeps everyone else's (mergeMoves)
let movesBase = [],
  movesWriteSeq = 0;
const movesWrites = [];
let delays = [];
// absentDays: [{ day, people }] for the whole day, or with from ("ab 21:00") / until ("bis 20:00"),
// or maybe: true ("spontan da": not planned with, but might turn up).
// absentRules: weekly absences without an end, [{ id, person, weekdays: [0 = Mo … 6 = So], start, end?,
// from? | until? | maybe?, skip?: [days it doesn't apply] }]. moves.json keeps both ("absent", "absentRules");
// absencesForDay combines dated entries and recurring rules for the requested day.
// absentShows: away for single episodes only, [{ day, person, show: the show's key (norm of its title), title }]:
// the person misses just that show on that day (moves.json "absentShows"; the bot and old entries don't see it)
let absentDays = [],
  absentRules = [],
  absentShows = [],
  movesUpdated = '';
const goodShowAbsences = list =>
  (Array.isArray(list) ? list : []).filter(
    x => x && /^\d{4}-\d{2}-\d{2}$/.test(x.day) && typeof x.person === 'string' && typeof x.show === 'string' && x.show
  );
const showAbsencesFor = day => absentShows.filter(x => x.day === day);
// a change: { day, person, shows: [{ show, title }] } replaces that person's single-episode absences on that day
const applyShowAbsences = (list, change) =>
  change
    ? list
        .filter(x => !(x.day === change.day && x.person === change.person))
        .concat(change.shows.map(s => ({ day: change.day, person: change.person, show: s.show, title: s.title })))
    : list;
const ruleWeekday = day => (new Date(day + 'T12:00:00').getDay() + 6) % 7;
const ruleCovers = (r, day) => day >= r.start && (!r.end || day <= r.end) && r.weekdays.includes(ruleWeekday(day));
const ruleKind = r => (r.maybe ? { maybe: true } : r.from ? { from: r.from } : r.until ? { until: r.until } : {});
function goodRules(list) {
  return (Array.isArray(list) ? list : []).filter(
    r =>
      r &&
      typeof r.person === 'string' &&
      /^\d{4}-\d{2}-\d{2}$/.test(r.start) &&
      Array.isArray(r.weekdays) &&
      r.weekdays.length &&
      (!r.end || r.end >= r.start)
  );
}
const absencesForDay = day => [
  ...absentDays.filter(x => x.day === day),
  ...absentRules
    .filter(rule => ruleCovers(rule, day) && !rule.skip?.includes(day))
    .map(rule => ({ day, people: [rule.person], ...ruleKind(rule), rule: rule.id }))
];
const absentOn = date =>
  absencesForDay(date)
    .filter(x => !x.from && !x.until && !x.maybe)
    .flatMap(x => x.people || []);
// minutes after the evening's midnight: like the shows, a time before NIGHT_UNTIL is the night after (00:30 = 1470)
const clockMinutes = t => {
  const m = /^(\d{1,2}):(\d{2})$/.exec(t || '');
  return m ? (+m[1] < NIGHT_UNTIL ? 24 * 60 : 0) + +m[1] * 60 + +m[2] : null;
};
// minute: minutes after the day's midnight (after midnight counts on: 00:30 = 1470); null = unknown time
const awayAt = (date, person, minute, show = '') =>
  absencesForDay(date).some(
    x =>
      x.people?.includes(person) &&
      (!x.from || (minute != null && minute >= clockMinutes(x.from))) &&
      (!x.until || (minute != null && minute < clockMinutes(x.until)))
  ) ||
  (!!show && absentShows.some(x => x.day === date && x.person === person && x.show === show));
// ab/bis read the wrong way round too easily: "weg ab 20:00" (from) and "da ab 21:00" (until)
const awayLabel = x =>
  x.maybe ? 'spontan da' : x.from ? `weg ab ${x.from}` : x.until ? `da ab ${x.until}` : 'ganztägig';
// an absence's kind and its optional reason, e.g. "ganztägig · Urlaub": entries only group and match with the same
const awayCond = x => [awayLabel(x), x.reason].filter(Boolean).join(' · ');
// single episodes only: "Belly (teilweise)" (which ones: in the Abwesenheiten dialog)
const awayText = date => [
  ...absencesForDay(date).flatMap(x =>
    (x.people || []).map(p => {
      const note = [x.from || x.until || x.maybe ? awayLabel(x) : '', x.reason].filter(Boolean).join(', ');
      return note ? `${p} (${note})` : p;
    })
  ),
  ...[...new Set(showAbsencesFor(date).map(x => x.person))]
    .filter(p => !absencesForDay(date).some(x => x.people?.includes(p)))
    .map(p => `${p} (teilweise)`)
];
// a show's title for short lines: without a long subtitle or "Season 2", at most about 28 characters
const shortShow = title => {
  let t = String(title || '')
    .replace(/^(.{8,}?)\s*:\s+.{12,}$/, '$1')
    .replace(/\s+(?:Season\s*\d+|\d+(?:st|nd|rd|th)\s+Season|Part\s*\d+|II|III|IV)$/i, '')
    .trim();
  if (t.length > 28) t = t.slice(0, 27).replace(/\s+\S*$/, '') + '…';
  return t;
};
let reasonList = [];
let delaysUrl = '';
config().then(c => {
  if (c.delaysUrl) {
    delaysUrl = c.delaysUrl;
    if (lastWeekRender && view === 'week') render(...lastWeekRender);
    refreshEditor();
  }
});
let movesKey = '';
movesKey = stash.get('movesKey') || '';
// N61 Bearbeiter-Zugang: a trusted member moves shows with their own code instead of the owner's GitHub key.
// The owner creates the codes (a link "#editor=…"); moves.json "editors" keeps only each code's SHA-256, and
// the delays helper (v20+) checks it before it saves. Keys, editors and everything else stay owner-only.
let editorCode = '',
  editorName = '',
  editorList = [];
editorCode = stash.get('editorCode') || '';
// a just-opened editor link says once whether it works (the address loses it at once)
let editorLinkNew = false;
if (location.hash.startsWith('#editor=')) {
  editorLinkNew = true;
  editorCode = decodeURIComponent(location.hash.slice(8)).trim();
  stash.set('editorCode', editorCode);
  history.replaceState(null, '', location.pathname + location.search);
}
const canMove = () => !!movesKey || (!!editorName && !!delaysUrl);
const sha256Hex = async text =>
  [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))]
    .map(b => b.toString(16).padStart(2, '0'))
    .join('');
async function refreshEditor() {
  const before = canMove();
  let name = '';
  try {
    if (editorCode && !movesKey) {
      const hash = await sha256Hex(editorCode);
      name = editorList.find(e => e?.hash === hash)?.name || '';
    }
  } catch {}
  editorName = name;
  $('moveToggle').hidden = !canMove();
  $('movesSetup').hidden = !movesKey && !editorCode;
  $('editorAccess').hidden = !canMove();
  $('editorAccessButton').textContent = movesKey ? 'Eigentümer-Schlüssel aktiv' : 'Aktiv als ' + editorName;
  syncMoveEditor();
  if (before !== canMove() && lastWeekRender && view === 'week') render(...lastWeekRender, false, true);
}
function isoDay(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
let movesSeeded = false;
async function loadMoves() {
  let site = stash.json('movesSiteSnapshot', null);
  if (!movesSeeded) {
    movesSeeded = true;
    applyMovesSnapshot(site);
  }
  try {
    const res = await fetch('moves.json', { cache: 'no-cache' });
    if (!res.ok && res.status !== 404) throw Error('Kalender nicht erreichbar');
    site = res.status === 404 ? { moves: [] } : await res.json();
    stash.set('movesSiteSnapshot', JSON.stringify(site));
    setNote('moves', null);
    announceLive(site);
  } catch {
    setNote(
      'moves',
      `${unreachable('Die Seite')}: Planänderungen konnten nicht geladen werden.${site || stash.get('movesOwn') ? ' Gespeicherte Änderungen werden angezeigt.' : ' Es gelten die Guckplan-Slots.'}`
    );
  }
  applyMovesSnapshot(site);
  if (editorLinkNew && site && !movesKey) {
    editorLinkNew = false;
    await refreshEditor();
    notice(
      editorName
        ? `Bearbeiter-Zugang aktiv: du darfst als ${editorName} den Plan bearbeiten. Dafür oben „Edit“ einschalten.`
        : 'Dieser Bearbeiter-Link gilt nicht (mehr). Frag nach einem neuen.'
    );
  }
}
// A save is on GitHub at once, on the site (moves.json, what everyone loads) a minute or two later: the 30 s
// follow (followMoves) says when the site has it
let liveWaiting = 0;
function keepOwnSave(file) {
  stash.set('movesOwn', JSON.stringify(file));
  liveWaiting = Date.parse(file?.updated) || 0;
}
function announceLive(site) {
  if (!liveWaiting || !(Date.parse(site?.updated) >= liveWaiting) || !$('noticeUndo').hidden) return;
  liveWaiting = 0;
  notice('Jetzt bei allen sichtbar.');
}
function applyMovesSnapshot(site) {
  const own = stash.json('movesOwn', null);
  const newest = own && (!site || !site.updated || Date.parse(own.updated) > Date.parse(site.updated)) ? own : site;
  moves = newest?.moves || [];
  movesBase = moves;
  delays = newest?.delays || [];
  movesUpdated = newest?.updated || '';
  absentDays = Array.isArray(newest?.absent) ? newest.absent : [];
  absentRules = goodRules(newest?.absentRules);
  absentShows = goodShowAbsences(newest?.absentShows);
  reasonList = goodReasons(newest?.reasons);
  editorList = Array.isArray((site || newest)?.editors) ? (site || newest).editors : [];
  refreshEditor();
}
function moveFor(show, monday) {
  const key = norm(show.romaji || show.english);
  return moves.find(m => m.show === key && m.week === isoDay(monday)) || moves.find(m => m.show === key && !m.week);
}
let movesQueue = Promise.resolve(),
  movesPending = 0;
// Apply only this editor's changes to the newest saved calendar. A stale tab must
// never replace another person's entries (including additions on the same day).
function mergeAwayState(remote, next) {
  const base = next.base;
  if (!base) throw new Error('Abwesenheiten bitte neu öffnen und erneut speichern.');
  const stable = x => JSON.stringify(x, Object.keys(x || {}).sort());
  const dayMap = rows =>
    new Map(
      (rows || []).flatMap(({ people, ...row }) =>
        (people || []).map(person => [JSON.stringify([row.day, person]), { ...row, people: [person] }])
      )
    );
  const merge = (old, wanted, current) => {
    for (const key of new Set([...old.keys(), ...wanted.keys()])) {
      const a = old.get(key),
        b = wanted.get(key),
        c = current.get(key);
      if (stable(a) === stable(b)) continue;
      if (stable(c) !== stable(a) && stable(c) !== stable(b))
        throw new Error('Dieser Eintrag wurde inzwischen geändert. Bitte den Kalender neu öffnen.');
      if (b) current.set(key, b);
      else current.delete(key);
    }
    return [...current.values()];
  };
  const ruleMap = rows => new Map((rows || []).map(r => [r.id, r]));
  return {
    days: merge(dayMap(base.days), dayMap(next.days), dayMap(remote.absent)).sort((a, b) => a.day.localeCompare(b.day)),
    rules: merge(ruleMap(base.rules), ruleMap(next.rules), ruleMap(remote.absentRules))
  };
}
// U: a small "Speichert… / Gespeichert" at the bottom edge for every change to the plan; a failed change stays
// there with "Nochmal versuchen" (a conflict: keep theirs, or save your own version over it)
const saveState = (() => {
  let box = null,
    timer = 0,
    retry = null;
  const el = () => {
    if (box) return box;
    box = Object.assign(document.createElement('div'), { id: 'saveState', hidden: true });
    box.setAttribute('role', 'status');
    document.body.append(box);
    return box;
  };
  const show = (text, cls, buttons = []) => {
    const b = el();
    clearTimeout(timer);
    b.className = cls;
    b.hidden = false;
    b.replaceChildren(
      Object.assign(document.createElement('span'), { textContent: text }),
      ...buttons.map(([label, act, primary]) => {
        const x = Object.assign(document.createElement('button'), {
          type: 'button',
          className: 'pill' + (primary ? ' primary' : ''),
          textContent: label
        });
        x.onclick = act;
        return x;
      })
    );
  };
  const hide = () => {
    if (box) box.hidden = true;
    retry = null;
  };
  const again = force => {
    const run = retry;
    retry = null;
    if (!run) return;
    run(force).then(
      () => {
        notice('Gespeichert. Alle sehen es in etwa einer Minute.');
        load(true);
      },
      () => {}
    );
  };
  return {
    pending() {
      if (!retry) show('Speichert…', 'busy');
    },
    done() {
      if (movesPending > 0 || retry) return;
      show('Gespeichert ✓', 'ok');
      timer = setTimeout(hide, 2500);
    },
    failed(error, run) {
      retry = run;
      if (error instanceof MovesConflict)
        show(error.message, 'failed conflict', [
          ['Ihre behalten', hide],
          ['Meine Fassung speichern', () => again(true), true]
        ]);
      else
        show('Nicht gespeichert: ' + error.message, 'failed', [
          ['Nochmal versuchen', () => again(false), true],
          ['✕', hide]
        ]);
    }
  };
})();
// One entry per show and week ("dauerhaft" = no week); keys are compared in a stable order
const moveGroup = m => m.show + '|' + (m.week || '');
const canonJson = x =>
  Array.isArray(x)
    ? '[' + x.map(canonJson).join(',') + ']'
    : x && typeof x === 'object'
      ? '{' +
        Object.keys(x)
          .sort()
          .map(k => JSON.stringify(k) + ':' + canonJson(x[k]))
          .join(',') +
        '}'
      : JSON.stringify(x);
function groupMoves(list) {
  const groups = new Map();
  for (const m of list || []) groups.set(moveGroup(m), [...(groups.get(moveGroup(m)) || []), m]);
  return groups;
}
const sameRows = (a, b) => canonJson((a || []).map(canonJson).sort()) === canonJson((b || []).map(canonJson).sort());
// U: three-way merge. base = what this browser started from, local = what it wants, remote = what is saved now.
// Only the entries this browser changed are written; an entry someone else changed in the meantime is a conflict
// (unless both want the same), and stays theirs unless "force" (the person chose to keep their own version).
function mergeMoves(base, local, remote, force = false) {
  const B = base instanceof Map ? base : groupMoves(base),
    L = groupMoves(local),
    R = groupMoves(remote);
  const out = new Map(R),
    conflicts = [];
  for (const key of new Set([...B.keys(), ...L.keys()])) {
    if (sameRows(B.get(key), L.get(key)) || sameRows(R.get(key), L.get(key))) continue;
    if (!sameRows(R.get(key), B.get(key)) && !force) {
      conflicts.push({ key, mine: L.get(key) || [], theirs: R.get(key) || [], before: B.get(key) || [] });
      continue;
    }
    if (L.get(key)) out.set(key, L.get(key));
    else out.delete(key);
  }
  return { moves: [...out.values()].flat(), conflicts };
}
// the base a save started from, plus what this browser itself wrote since (a queued second change builds on the first)
function baseFor(start) {
  const groups = groupMoves(start.base);
  for (const w of movesWrites)
    if (w.seq > start.seq)
      for (const [key, rows] of w.changed) {
        if (rows) groups.set(key, rows);
        else groups.delete(key);
      }
  return groups;
}
function noteWrite(base, written) {
  const B = base instanceof Map ? base : groupMoves(base),
    W = groupMoves(written),
    changed = new Map();
  for (const key of new Set([...B.keys(), ...W.keys()]))
    if (!sameRows(B.get(key), W.get(key))) changed.set(key, W.get(key) || null);
  movesWrites.push({ seq: ++movesWriteSeq, changed });
  if (movesWrites.length > 50) movesWrites.shift();
  movesBase = written;
}
function describeMove(rows) {
  const r = rows.find(x => !x.extra) || rows[0];
  if (!r) return 'wieder in ihrem normalen Slot';
  if (r.skip) return 'geskippt' + (r.keepTime ? ' (Zeiten beibehalten)' : '');
  if (r.extra) return 'als Nachholen eingetragen';
  return [r.tag && String(r.tag).slice(0, 2), r.time].filter(Boolean).join(' ') || 'verschoben';
}
class MovesConflict extends Error {
  constructor(conflicts, remote) {
    const week = w =>
      !w
        ? 'dauerhaft'
        : w === isoDay(weekStart(0))
          ? 'diese Woche'
          : 'Woche ab ' + new Date(w + 'T12:00:00').toLocaleDateString('de-DE', { day: 'numeric', month: 'numeric' });
    const lines = conflicts.map(c => {
      const [, w] = c.key.split('|');
      const title = (c.theirs[0] || c.mine[0] || c.before[0])?.title || c.key.split('|')[0];
      return `„${title}“ (${week(w)}) hat inzwischen jemand anders geändert: jetzt ${describeMove(c.theirs)}, du wolltest ${describeMove(c.mine)}`;
    });
    super(lines.join(' · ') + '. Nichts davon wurde überschrieben.');
    this.conflicts = conflicts;
    this.remote = remote;
  }
}
function saveMoves(next, changeDelays = null, reasons = null, absentNext = null, start = null) {
  next = next.filter(m => !m.week || Date.parse(m.week) > Date.now() - 14 * 86400000);
  const before = { moves, absentDays, absentRules };
  if (!changeDelays) {
    moves = next;
    if (absentNext) {
      absentDays = absentNext.days;
      absentRules = absentNext.rules;
    }
    if (lastWeekRender && view === 'week') render(...lastWeekRender, false, true);
  }
  const begun = start || { base: movesBase, seq: movesWriteSeq };
  movesPending++;
  saveState.pending();
  const job = movesQueue
    .catch(() => {})
    .then(() => saveMovesNow(next, changeDelays, reasons, absentNext, begun))
    .finally(() => movesPending--);
  movesQueue = job;
  return job.then(
    () => {
      saveState.done();
    },
    e => {
      if (!changeDelays) {
        moves = before.moves;
        absentDays = before.absentDays;
        absentRules = before.absentRules;
      }
      // a conflict: show what is saved now, so the person sees the other change
      if (e instanceof MovesConflict && Array.isArray(e.remote?.moves)) {
        moves = e.remote.moves;
        movesBase = e.remote.moves;
      }
      if (lastWeekRender && view === 'week' && (!changeDelays || e instanceof MovesConflict))
        render(...lastWeekRender, false, true);
      saveState.failed(e, force => saveMoves(next, changeDelays, reasons, absentNext, { ...begun, force }));
      throw e;
    }
  );
}
let movesWritten = null;
async function saveMovesNow(next, changeDelays, reasons, absentNext, start) {
  if (!movesKey) return saveMovesAsEditor(next, changeDelays || reasons || absentNext, start);
  const headers = { Authorization: `Bearer ${movesKey}`, Accept: 'application/vnd.github+json' };
  for (let attempt = 0; attempt < 4; attempt++) {
    if (attempt) await new Promise(r => setTimeout(r, 800 * attempt));
    const current = await fetch(MOVES_API + '?ref=main&_=' + Date.now(), { headers, cache: 'no-store' });
    if (absentNext && !current.ok)
      throw new Error('Der aktuelle Kalender konnte nicht geladen werden. Bitte nochmal versuchen.');
    let meta = current.ok ? await current.json() : null;
    let remote = {};
    try {
      if (meta?.content) remote = JSON.parse(decodeURIComponent(escape(atob(meta.content.replace(/\s/g, '')))));
    } catch (e) {
      if (absentNext)
        throw new Error('Der gespeicherte Kalender konnte nicht gelesen werden. Es wurde nichts überschrieben.');
    }
    if (absentNext && !meta?.sha) throw new Error('Der aktuelle Kalender fehlt. Es wurde nichts überschrieben.');
    if (meta?.sha && movesWritten && meta.sha === movesWritten.replaced) {
      remote = movesWritten.file;
      meta = { sha: movesWritten.sha };
    }
    const base = baseFor(start);
    const merged = changeDelays ? null : mergeMoves(base, next, remote.moves || [], start.force);
    if (merged?.conflicts.length) throw new MovesConflict(merged.conflicts, remote);
    let nextDelays = remote.delays || [];
    if (changeDelays) nextDelays = changeDelays(nextDelays);
    nextDelays = nextDelays.filter(d => Date.parse(d.day) > Date.now() - 2 * 86400000);
    const remoteReasons = goodReasons(remote.reasons);
    const mergedAway = absentNext ? mergeAwayState(remote, absentNext) : null;
    const nextAbsent = (mergedAway?.days || (Array.isArray(remote.absent) ? remote.absent : [])).filter(
      x => Date.parse(x.day) > Date.now() - 2 * 86400000 && x.people?.length
    );
    // rules that ended more than two days ago go, like single days
    const nextRules = goodRules(mergedAway ? mergedAway.rules : remote.absentRules).filter(
      r => !r.end || Date.parse(r.end) > Date.now() - 2 * 86400000
    );
    const nextShows = (absentNext?.shows || [])
      .reduce(applyShowAbsences, goodShowAbsences(remote.absentShows))
      .filter(x => Date.parse(x.day) > Date.now() - 2 * 86400000);
    const file = {
      updated: new Date().toISOString(),
      moves: changeDelays ? remote.moves || next : merged.moves,
      ...(nextDelays.length && { delays: nextDelays }),
      ...(nextAbsent.length && { absent: nextAbsent }),
      ...(nextRules.length && { absentRules: nextRules }),
      ...(nextShows.length && { absentShows: nextShows }),
      ...(Array.isArray(remote.editors) && remote.editors.length && { editors: remote.editors }),
      reasons: reasons || (remoteReasons.length ? remoteReasons : DELAY_REASONS)
    };
    const content = btoa(unescape(encodeURIComponent(JSON.stringify(file, null, 1) + '\n')));
    const res = await fetch(MOVES_API, {
      method: 'PUT',
      headers,
      body: JSON.stringify({
        message: reasons ? 'Verspätungsgründe' : absentNext ? 'Abwesend' : changeDelays ? 'Verspätung' : 'Move shows',
        content,
        branch: 'main',
        ...(meta?.sha && { sha: meta.sha })
      })
    });
    if (res.ok) {
      const sha = (await res.json().catch(() => null))?.content?.sha;
      movesWritten = sha && meta?.sha ? { replaced: meta.sha, sha, file } : null;
      noteWrite(changeDelays ? groupMoves(remote.moves || []) : base, file.moves);
      const later = movesPending > 1;
      if (!later) {
        moves = file.moves;
        absentDays = nextAbsent;
        absentRules = nextRules;
        absentShows = nextShows;
      }
      delays = nextDelays;
      reasonList = file.reasons;
      movesSeen = movesStamp();
      keepOwnSave(file);
      return;
    }
    if (res.status !== 409 && res.status !== 422)
      throw new Error(
        res.status === 401 || res.status === 403
          ? 'der GitHub-Schlüssel darf hier nicht schreiben'
          : `GitHub antwortet ${res.status}`
      );
  }
  throw new Error('gerade gleichzeitig gespeichert, bitte nochmal versuchen');
}
// N61: an editor's moves go through the delays helper, which checks the code
async function saveMovesAsEditor(next, other, start) {
  if (other || !editorName || !delaysUrl) throw new Error('kein Bearbeitungszugang');
  // the newest saved list (public), so only this editor's own changes go out; without it, as before
  const base = baseFor(start);
  let send = next;
  try {
    const current = await fetch(MOVES_API + '?ref=main&_=' + Date.now(), {
      headers: { Accept: 'application/vnd.github+json' },
      cache: 'no-store'
    });
    if (current.ok) {
      const remote = JSON.parse(decodeURIComponent(escape(atob((await current.json()).content.replace(/\s/g, '')))));
      const merged = mergeMoves(base, next, remote.moves || [], start.force);
      if (merged.conflicts.length) throw new MovesConflict(merged.conflicts, remote);
      send = merged.moves;
    }
  } catch (e) {
    if (e instanceof MovesConflict) throw e;
  }
  const res = await fetch(delaysUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ editor: editorCode, moves: send })
  });
  const file = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 403 && /Bearbeiter/.test(file.error || '')) {
      editorName = '';
      refreshEditor();
    }
    const old = Number(res.headers?.get?.('X-Helper-Version')) < 20;
    throw new Error(
      old
        ? 'der Speicher-Dienst kann noch keine Bearbeiter (Version 20 nötig)'
        : file.error || `Speicher-Dienst antwortet ${res.status}`
    );
  }
  if (movesPending <= 1) {
    moves = file.moves || [];
    absentDays = Array.isArray(file.absent) ? file.absent : [];
    absentRules = goodRules(file.absentRules);
    absentShows = goodShowAbsences(file.absentShows);
  }
  noteWrite(base, file.moves || []);
  delays = file.delays || [];
  movesSeen = movesStamp();
  keepOwnSave(file);
}
const movesStamp = () => JSON.stringify([moves, delays, absentDays, absentRules]);
let movesSeen = '';
let followingMoves = false;
const canFollowMoves = () =>
  document.visibilityState === 'visible' &&
  view === 'week' &&
  lastWeekRender &&
  lastWeekRender[1].getTime() === weekStart(weekOffset).getTime() &&
  !movesPending &&
  !document.querySelector('dialog[open]') &&
  !document.body.classList.contains('dnd-moving');
async function followMoves() {
  if (followingMoves || !canFollowMoves()) return;
  const known = new Set(delays.map(d => d.id));
  followingMoves = true;
  try {
    await loadMoves();
  } finally {
    followingMoves = false;
  }
  if (!canFollowMoves()) return;
  const stamp = movesStamp();
  if (stamp === movesSeen) return;
  const fresh = movesSeen && delays.filter(d => !known.has(d.id) && d.day === isoDay(watchEvening()));
  movesSeen = stamp;
  render(...lastWeekRender, false, true);
  if (fresh?.length) notice(fresh.map(d => `Verspätung: +${d.minutes} Min. ab ${d.title || d.show}`).join(' · '));
}
setInterval(followMoves, 30000);
$('movesSetup').hidden = !movesKey && !editorCode;
$('moveToggle').hidden = !canMove();
syncMoveEditor();
function openKeyDialog() {
  $('keyInput').value = '';
  $('keyMsg').textContent = movesKey ? 'In diesem Browser ist ein Schlüssel gespeichert.' : '';
  drawEditorBoxes();
  $('keyDlg').showModal();
}
$('movesSetup').onclick = $('editorAccessButton').onclick = openKeyDialog;
// N61: the owner's list of editors (name, date); an editor sees their own access
function drawEditorBoxes() {
  $('editorAdmin').hidden = !movesKey;
  $('editorSelf').hidden = !!movesKey || !editorCode;
  // an editor needs no GitHub key: the owner's key form would only suggest otherwise
  $('keyOwner').hidden = !movesKey && !!editorCode;
  $('editorSelfText').textContent = editorName
    ? `Du darfst als ${editorName} Serien verschieben.` +
      (delaysUrl ? '' : ' Der Speicher-Dienst ist gerade nicht erreichbar.')
    : 'Dieser Bearbeiter-Link gilt nicht (mehr). Frag nach einem neuen.';
  $('editorList').innerHTML = editorList.length
    ? editorList
        .map(
          e =>
            `<li><b>${esc(e.name)}</b><span>seit ${esc(new Date(e.at).toLocaleDateString('de-DE'))} <button type="button" class="pill" data-editor-remove="${esc(e.hash)}">Entfernen</button></span></li>`
        )
        .join('')
    : '<li class="muted">Noch niemand.</li>';
}
// the owner changes the editors in moves.json directly (GitHub key); nothing else in the file changes
async function saveEditors(change) {
  const headers = { Authorization: `Bearer ${movesKey}`, Accept: 'application/vnd.github+json' };
  for (let attempt = 0; attempt < 4; attempt++) {
    const current = await fetch(MOVES_API + '?ref=main&_=' + Date.now(), { headers, cache: 'no-store' });
    const meta = current.ok ? await current.json() : null;
    let file = { moves: [] };
    try {
      if (meta?.content) file = JSON.parse(decodeURIComponent(escape(atob(meta.content.replace(/\s/g, '')))));
    } catch {}
    const editors = change(Array.isArray(file.editors) ? file.editors : []);
    const next = { ...file, updated: new Date().toISOString(), editors };
    if (!editors.length) delete next.editors;
    const content = btoa(unescape(encodeURIComponent(JSON.stringify(next, null, 1) + '\n')));
    const res = await fetch(MOVES_API, {
      method: 'PUT',
      headers,
      body: JSON.stringify({ message: 'Bearbeiter', content, branch: 'main', ...(meta?.sha && { sha: meta.sha }) })
    });
    if (res.ok) {
      editorList = editors;
      movesWritten = null;
      stash.set('movesOwn', JSON.stringify(next));
      return;
    }
    if (res.status !== 409 && res.status !== 422)
      throw new Error(
        res.status === 401 || res.status === 403
          ? 'der GitHub-Schlüssel darf hier nicht schreiben'
          : `GitHub antwortet ${res.status}`
      );
  }
  throw new Error('gerade gleichzeitig gespeichert, bitte nochmal versuchen');
}
$('editorAdd').onclick = async () => {
  const name = $('editorNameInput').value.trim().replace(/[<>]/g, '').slice(0, 40);
  if (!name) {
    $('editorMsg').textContent = 'Erst einen Namen eintragen.';
    return;
  }
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  const code = btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
  const hash = await sha256Hex(code);
  $('editorAdd').disabled = true;
  $('editorMsg').textContent = 'Wird gespeichert …';
  try {
    await saveEditors(list => list.filter(e => e.name !== name).concat({ name, hash, at: new Date().toISOString() }));
    const link = location.origin + location.pathname + '#editor=' + encodeURIComponent(code);
    let copied = false;
    try {
      await navigator.clipboard.writeText(link);
      copied = true;
    } catch {}
    $('editorMsg').textContent =
      (copied
        ? 'Link kopiert, nur diese eine Person schicken (z. B. per Discord-DM): '
        : 'Diesen Link nur dieser einen Person schicken (z. B. per Discord-DM): ') + link;
    $('editorNameInput').value = '';
    drawEditorBoxes();
  } catch (e) {
    $('editorMsg').textContent = notSaved(e);
  } finally {
    $('editorAdd').disabled = false;
  }
};
$('editorList').addEventListener('click', async e => {
  const b = e.target.closest('[data-editor-remove]');
  if (!b) return;
  b.disabled = true;
  try {
    await saveEditors(list => list.filter(x => x.hash !== b.dataset.editorRemove));
    $('editorMsg').textContent = 'Entfernt; der Link gilt nicht mehr.';
    drawEditorBoxes();
  } catch (err) {
    $('editorMsg').textContent = 'Nicht entfernt: ' + err.message;
    b.disabled = false;
  }
});
$('editorLeave').onclick = () => {
  editorCode = '';
  editorName = '';
  stash.drop('editorCode');
  refreshEditor();
  drawEditorBoxes();
  $('keyMsg').textContent = 'Bearbeiter-Zugang aus diesem Browser entfernt.';
};
if (location.hash === '#moves') {
  history.replaceState(null, '', location.pathname + location.search);
  openKeyDialog();
}
$('keySave').onclick = async () => {
  const key = $('keyInput').value.trim();
  if (!key) return;
  $('keyMsg').textContent = 'Wird geprüft…';
  try {
    const res = await fetch('https://api.github.com/repos/RyoTsushigawa/anime-schedule', {
      headers: { Authorization: `Bearer ${key}` }
    });
    const repo = res.ok ? await res.json() : null;
    if (!repo?.permissions?.push)
      throw new Error(res.ok ? 'dieser Schlüssel kann die Seite nicht ändern' : `GitHub antwortet ${res.status}`);
    movesKey = key;
    stash.set('movesKey', key);
    $('movesSetup').hidden =
      $('moveToggle').hidden =
      $('repairButton').hidden =
      $('deliveryButton').hidden =
      $('adventReviewLink').hidden =
        false;
    syncMoveEditor();
    drawEditorBoxes();
    $('keyMsg').textContent = 'Gespeichert.';
    load(true);
  } catch (e) {
    $('keyMsg').textContent = `Nicht gespeichert: ${e.message}`;
  }
};
$('keyRemove').onclick = () => {
  movesKey = '';
  $('repairButton').hidden = $('deliveryButton').hidden = $('adventReviewLink').hidden = true;
  refreshEditor();
  drawEditorBoxes();
  stash.drop('movesKey');
  $('keyMsg').textContent = 'Aus diesem Browser entfernt.';
  load(true);
};
let moving = null,
  moveScope = 'week';
const syncMoveDialog = () => {
  const double = ['moveDouble', 'moveLong'].some(id => $(id).getAttribute('aria-pressed') === 'true');
  if (double) setMoveScope('week');
  $('moveAlways').disabled = $('moveUntil').disabled = double;
};
const setMoveScope = scope => {
  moveScope = scope;
  $('moveWeek').setAttribute('aria-pressed', scope === 'week');
  $('moveAlways').setAttribute('aria-pressed', scope === 'always');
  $('moveUntil').setAttribute('aria-pressed', scope === 'until');
  // U66: "Bis …": until which week (2 to 8 weeks), then the show is back in its Guckplan slot
  $('moveUntilWeek').hidden = scope !== 'until';
  if (scope === 'until' && !$('moveUntilWeek').options.length)
    $('moveUntilWeek').replaceChildren(
      ...[1, 2, 3, 4, 5, 6, 7].map(n => {
        const monday = weekStart(weekOffset + n),
          sunday = new Date(monday);
        sunday.setDate(monday.getDate() + 6);
        return new Option(
          `bis ${sunday.toLocaleDateString('de-DE', { day: 'numeric', month: 'short' })} (${n + 1} Wochen)`,
          String(n)
        );
      })
    );
  if (moving?.schedule) refreshWholeSlotActions();
};
$('moveWeek').onclick = () => setMoveScope('week');
$('moveAlways').onclick = () => setMoveScope('always');
$('moveUntil').onclick = () => setMoveScope('until');
// U61 / U63: warnings while choosing the new slot, without stopping the move: another show with the same people
// at that time, or a slot before this week's episode is out
function normalizeMoveTime(raw) {
  const value = String(raw || '').trim();
  if (!value) return '';
  const match =
    value.match(/^(\d{1,2})[:.](\d{2})$/) || value.match(/^(\d{1,2})(\d{2})$/) || value.match(/^(\d{1,2})$/);
  if (!match) return null;
  const hour = Number(match[1]),
    minute = Number(match[2] || 0);
  if (hour > 29 || minute > 59) return null;
  return `${String(hour % 24).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}
function shiftedMoveTime(by) {
  const value = normalizeMoveTime($('moveTime').value);
  if (!value) return null;
  const [h, m] = value.split(':').map(Number),
    at = (h < NIGHT_UNTIL ? h + 24 : h) * 60 + m + by;
  if (at < NIGHT_UNTIL * 60 || at >= (24 + NIGHT_UNTIL) * 60) return null;
  return `${String(Math.floor(at / 60) % 24).padStart(2, '0')}:${String(at % 60).padStart(2, '0')}`;
}
function syncMoveTimeSteps() {
  for (const [id, by] of [
    ['moveEarlier', -30],
    ['moveLater', 30]
  ])
    $(id).disabled = shiftedMoveTime(by) === null || !!$('moveDlg').saveToken;
}
for (const [id, by] of [
  ['moveEarlier', -30],
  ['moveLater', 30]
])
  $(id).onclick = () => {
    const value = shiftedMoveTime(by);
    if (value === null || $('moveDlg').saveToken) return;
    $('moveTime').value = value;
    syncMoveTimeSteps();
    drawMoveWarnings();
  };
$('moveTime').addEventListener('input', syncMoveTimeSteps);
$('moveTime').addEventListener('blur', () => {
  const value = normalizeMoveTime($('moveTime').value);
  if (value !== null) $('moveTime').value = value;
  syncMoveTimeSteps();
  drawMoveWarnings();
});
function moveWarnings() {
  if (!moving || !lastWeekRender) return '';
  const rows = editorGroupRows().filter(r => !r.pause),
    key = moving.key;
  const mine = rows.find(r => r.show && norm(r.show.romaji || r.show.english) === key);
  const day = weekStart(weekOffset);
  day.setDate(day.getDate() + DAY_TAGS.indexOf($('moveTag').value));
  const hm = parseTime(normalizeMoveTime($('moveTime').value));
  const out = [];
  if (hm) {
    const at = new Date(day);
    at.setHours(hm[0] < NIGHT_UNTIL ? hm[0] + 24 : hm[0], hm[1], 0, 0);
    const people = new Set(mine?.who || []);
    const clash = rows.filter(
      r =>
        r.show &&
        norm(r.show.romaji || r.show.english) !== key &&
        r.watchAt === at.getTime() &&
        (!people.size || (r.who || []).some(p => people.has(p)))
    );
    for (const r of clash) {
      const shared = (r.who || []).filter(p => people.has(p));
      out.push(
        `⚠ Um ${$('moveTime').value.trim()} läuft schon ${r.show.english || r.show.romaji}${shared.length ? ' (mit ' + shared.join(', ') + ')' : ''}.`
      );
    }
    if (mine?.when && at < new Date(mine.when))
      out.push(
        `⚠ Die Folge kommt erst ${new Date(mine.when).toLocaleString('de-DE', { weekday: 'short', hour: '2-digit', minute: '2-digit' })} raus.`
      );
  } else if (mine?.when) {
    const end = new Date(day);
    end.setHours(23, 59, 0, 0);
    if (end < new Date(mine.when))
      out.push(
        `⚠ Die Folge kommt erst ${new Date(mine.when).toLocaleString('de-DE', { weekday: 'short', hour: '2-digit', minute: '2-digit' })} raus.`
      );
  }
  return out.join(' ');
}
const drawMoveWarnings = () => {
  try {
    $('moveWarn').textContent = moveWarnings();
  } catch {
    $('moveWarn').textContent = '';
  }
};
$('moveTag').addEventListener('change', drawMoveWarnings);
$('moveTime').addEventListener('input', drawMoveWarnings);
$('list').addEventListener('click', e => {
  const b = e.target.closest('.move');
  if (!b || document.body.dataset.suppressMoveClick) return;
  if (b.dataset.extra) {
    const x = moves.find(m => m.extra && m.show === b.dataset.extra && m.week === isoDay(weekStart(weekOffset)));
    if (x) openPlan(x);
    return;
  }
  openMoveDialog(b);
});
function openMoveDialog(b, destination = null) {
  if (!canMove() || !b) return;
  moving = {
    key: norm(b.dataset.moveTitle),
    name: b.dataset.moveName,
    tag: b.dataset.tag,
    time: b.dataset.time,
    fromTag: b.dataset.fromTag,
    fromTime: b.dataset.fromTime
  };
  $('moveDlg').addEventListener(
    'close',
    () => {
      if (b.isConnected && !$('moveDlg').open) b.focus({ preventScroll: true });
    },
    { once: true }
  );
  const week = isoDay(weekStart(weekOffset));
  const mv =
    moves.find(m => m.show === moving.key && m.week === week) || moves.find(m => m.show === moving.key && !m.week);
  // the name on the card (AniList's), not the Guckplan's that the move is saved under
  $('moveName').textContent = b.closest('.row')?.querySelector('.title a')?.textContent.trim() || moving.name;
  const thisWeek = moves.find(m => m.show === moving.key && m.week === week);
  const series = mv?.week ? moveSeries(moving.key, week) : [];
  const until =
    series.length > 1
      ? (() => {
          const d = new Date(series.at(-1).week + 'T12:00:00');
          d.setDate(d.getDate() + 6);
          return d.toLocaleDateString('de-DE', { day: 'numeric', month: 'short' });
        })()
      : '';
  $('moveFrom').textContent = thisWeek?.skip
    ? 'Diese Woche geskippt; „Zurücksetzen“ holt sie zurück.'
    : mv
      ? `Verschoben ${!mv.week ? 'ab jetzt immer' : until ? 'bis ' + until : 'für diese Woche'}; „Zurücksetzen“ setzt sie ${until ? 'ab dieser Woche ' : ''}in den Guckplan-Slot zurück.`
      : `Guckplan: ${slotLabel({ tag: b.dataset.tag, time: b.dataset.time })}`;
  if ((thisWeek?.skip ? thisWeek : mv)?.by)
    $('moveFrom').textContent += ` Zuletzt geändert von ${(thisWeek?.skip ? thisWeek : mv).by}.`;
  $('moveTag').value = b.dataset.tag || 'Mo.';
  $('moveTime').value = b.dataset.time || '';
  setMoveScope(mv && !mv.week ? 'always' : 'week');
  $('moveReset').hidden = !mv;
  $('moveMsg').textContent = '';
  $('moveSkip').hidden = !!thisWeek?.skip;
  $('keepSkipOption').hidden = !!thisWeek?.skip;
  $('keepSkipTime').checked = false;
  moving.mates = [...(b.closest('.parallel-slot')?.querySelectorAll('.move:not([data-extra])') || [])]
    .filter(x => x !== b)
    .map(x => ({ key: norm(x.dataset.moveTitle), name: x.dataset.moveName }));
  const all = [moving.name, ...moving.mates.map(m => m.name)].join(', ');
  $('moveBoth').hidden = !moving.mates.length;
  $('moveBoth').title = `Zusammen verschieben: ${all}`;
  $('skipBoth').hidden = !moving.mates.length || !!thisWeek?.skip;
  const schedule = (moving.schedule = groupSlotEntries());
  moving.groupSlot = schedule.find(entry => entry.key === moving.key);
  moving.swaps = schedule
    .filter(entry => entry.key !== moving.key && !entry.extra && !entry.paused)
    .sort((a, b) => Number(sameGroupSlot(moving.groupSlot, a)) - Number(sameGroupSlot(moving.groupSlot, b)));
  $('moveSwapRow').hidden = !moving.swaps.length || !moving.groupSlot || moving.groupSlot.paused;
  $('moveSwap').replaceChildren(
    ...moving.swaps.map((entry, i) => new Option(`${slotLabel(entry)} · ${entry.name}`, i))
  );
  refreshWholeSlotActions(schedule);
  $('skipBoth').title = `Zusammen skippen: ${all}`;
  // the less used actions are folded away; open when this week already has a double or long episode
  $('moveMore').open = !!(thisWeek?.double || thisWeek?.long);
  $('moveDouble').setAttribute('aria-pressed', String(!!thisWeek?.double));
  $('moveLong').setAttribute('aria-pressed', String(!!thisWeek?.long));
  syncMoveDialog();
  $('moveUntilWeek').replaceChildren();
  if (destination) {
    $('moveTag').value = destination.tag;
    $('moveTime').value = destination.time;
    setMoveScope('week');
    $('moveMsg').textContent = destination.parallel ? 'Sie teilt sich dann den Slot mit der Zielserie.' : '';
  }
  openEditorDraft('moveDlg', moving.key);
  drawMoveWarnings();
  syncMoveTimeSteps();
  $('moveDlg').showModal();
}
let movesUndo = null,
  delayUndo = null,
  lastMoveFocus = {};
function focusMoveControl({ key, tag }, origin) {
  if ((!key && !tag) || view !== 'week' || document.querySelector('dialog[open]')) return;
  const active = document.activeElement;
  if (active && active !== document.body && active !== origin && active.id !== 'noticeUndo') return;
  const button = key
    ? [...document.querySelectorAll('#list .move[data-move-title]')].find(b => norm(b.dataset.moveTitle) === key)
    : [...document.querySelectorAll('#list [data-day-edit]')].find(b => b.closest('.day')?.dataset.moveDay === tag);
  (button || $('editSchedule'))?.focus();
}
// others: the shows that move one slot on after it ({ title, fromTag, fromTime, to }), saved and undone together
async function placeByDrag(b, to, others = []) {
  const thisWeek = isoDay(weekStart(weekOffset)),
    before = moves;
  const week = editScope === 'week' ? thisWeek : '';
  let next = moves;
  const self = { title: b.dataset.moveTitle, fromTag: b.dataset.fromTag, fromTime: b.dataset.fromTime, to };
  for (const { title, fromTag, fromTime, to: place } of [self, ...others]) {
    const key = norm(title);
    const home = place.tag === fromTag && place.time === clockOf(fromTime);
    const was = week ? next.find(m => m.show === key && m.week === thisWeek) : null;
    const double = !!(was?.double || was?.long);
    next = next.filter(m => !(m.show === key && (m.week === week || (!week && m.week === thisWeek))));
    if (!home || double || (week && next.some(m => m.show === key && !m.week)))
      next = next.concat({
        show: key,
        title,
        tag: place.tag,
        time: place.time,
        week,
        ...(was?.double && { double: true }),
        ...(was?.long && { long: true })
      });
  }
  try {
    await saveMoves(next);
  } catch (e) {
    notice(notSaved(e, 'Nicht verschoben'));
    return;
  }
  notice(
    `${b.dataset.moveName}: ${slotLabel(to)}${to.parallel ? ' (daneben)' : ''}, ${week ? 'diese Woche' : 'ab jetzt'}.` +
      (others.length
        ? ` ${others.length === 1 ? '1 Serie rückt' : others.length + ' Serien rücken'} einen Slot weiter.`
        : ''),
    true
  );
  movesUndo = before;
  lastMoveFocus = { key: norm(b.dataset.moveTitle) };
  load(true);
}
// movesUndo: the whole list before, or a function that undoes only its own entries on the newest list
async function undoMove() {
  const before = movesUndo;
  const origin = document.activeElement,
    target = lastMoveFocus;
  try {
    await saveMoves(typeof before === 'function' ? before(moves) : before);
    notice('Rückgängig gemacht.');
    before.after?.();
    await load(true).catch(() => {});
    focusMoveControl(target, origin);
  } catch (e) {
    notice(`Nicht rückgängig gemacht: ${e.message}`);
  }
}

// An Esc by accident must not throw away what was picked (the Edit dialog and the day editor keep drafts instead,
// openEditorDraft): with changes, the first Esc only says so, a second one (within 4 s) closes. Changes = values and pressed buttons differ from when the dialog opened.
function keepOnEsc(dialogId, messageId) {
  const dialog = $(dialogId),
    state = () =>
      JSON.stringify([
        ...[...dialog.querySelectorAll('input, select, textarea')].map(el =>
          el.type === 'checkbox' ? el.checked : el.value
        ),
        ...[...dialog.querySelectorAll('[aria-pressed]')].map(el => el.getAttribute('aria-pressed'))
      ]);
  let opened = '',
    warned = 0;
  new MutationObserver(() => {
    if (dialog.open) ((opened = state()), (warned = 0));
  }).observe(dialog, { attributes: true, attributeFilter: ['open'] });
  dialog.addEventListener('cancel', e => {
    if (e.defaultPrevented || state() === opened || Date.now() - warned < 4000) return;
    e.preventDefault();
    warned = Date.now();
    $(messageId).textContent = 'Nicht gespeichert. Noch einmal Esc verwirft die Änderungen.';
  });
}
keepOnEsc('delayDlg', 'delayMsg');
// Keep a pending save attached to the editor that started it.
function beginEditorSave(dialogId, messageId) {
  const dialog = $(dialogId),
    message = $(messageId);
  const token = Symbol('editor-save');
  dialog.saveToken = token;
  const controls = [...dialog.querySelectorAll('input, select, textarea, button')].map(el => [el, el.disabled]);
  controls.forEach(([el]) => {
    el.disabled = true;
  });
  dialog.setAttribute('aria-busy', 'true');
  message.setAttribute('role', 'status');
  message.textContent = 'Speichert…';
  const cancel = e => e.preventDefault();
  dialog.addEventListener('cancel', cancel);
  const finish = () => {
    if (dialog.saveToken !== token) return;
    controls.forEach(([el, disabled]) => {
      el.disabled = disabled;
    });
    dialog.removeAttribute('aria-busy');
    dialog.removeEventListener('cancel', cancel);
    dialog.removeEventListener('close', finish);
    delete dialog.saveToken;
  };
  dialog.addEventListener('close', finish, { once: true });
  return {
    active: () => dialog.saveToken === token && dialog.open,
    finish,
    failed: error => {
      if (dialog.saveToken === token) message.textContent = notSaved(error) + ' Deine Eingaben bleiben erhalten.';
    }
  };
}
let refreshingViews = 0;
async function withRefreshFeedback(refresh, action) {
  const visible = refresh && !!document.querySelector('#list .row');
  let badge = document.getElementById('refreshFeedback');
  if (visible) {
    if (!badge) {
      badge = document.createElement('span');
      badge.id = 'refreshFeedback';
      badge.setAttribute('role', 'status');
      document.body.append(badge);
    }
    refreshingViews++;
    badge.hidden = false;
    badge.textContent = 'Wird aktualisiert…';
  }
  try {
    return await action();
  } finally {
    if (visible && --refreshingViews === 0) badge.hidden = true;
  }
}
async function load(refresh = false) {
  return withRefreshFeedback(refresh, () => loadContent(refresh));
}
async function loadCatchup(refresh = false) {
  return withRefreshFeedback(refresh, () => loadCatchupContent(refresh));
}

async function storeMoves(next, done, dlg = 'moveDlg', msg = 'moveMsg', undoable = false) {
  if ($(dlg).saveToken) return;
  const before = moves;
  const target = { key: dlg === 'moveDlg' ? moving?.key : null, tag: dlg === 'dayDlg' ? dayEdit?.tag : null };
  const origin = document.activeElement;
  const editor = beginEditorSave(dlg, msg);
  $(msg).textContent = 'Speichert…';
  try {
    await saveMoves(next);
    if (editor.active()) {
      clearEditorDraft(dlg);
      $(dlg).close();
    }
    notice(`${done} Alle sehen es in etwa einer Minute.`, undoable);
    if (undoable)
      movesUndo = latest => {
        const reversed = mergeMoves(next, before, latest);
        if (reversed.conflicts.length) throw new Error('Der Slot wurde inzwischen erneut geändert.');
        return reversed.moves;
      };
    lastMoveFocus = target;
    await load(true).catch(() => {});
    focusMoveControl(target, origin);
  } catch (e) {
    editor.failed(e);
  } finally {
    editor.finish();
  }
}
$('moveTag').addEventListener('change', syncMoveDialog);
for (const id of ['moveDouble', 'moveLong'])
  $(id).onclick = () => {
    $(id).setAttribute('aria-pressed', String($(id).getAttribute('aria-pressed') !== 'true'));
    syncMoveDialog();
  };
const namesOf = shows => shows.map(s => s.name).join(' und ');
// a "Bis …" series: this week's move and the following weeks with the same day and time, without a gap
function moveSeries(key, week) {
  const first = moves.find(m => m.show === key && m.week === week && !m.skip && !m.extra);
  if (!first) return [];
  const out = [first];
  for (let d = new Date(week + 'T12:00:00'); ; ) {
    d.setDate(d.getDate() + 7);
    const next = moves.find(
      m =>
        m.show === key &&
        m.week === isoDay(d) &&
        !m.skip &&
        !m.extra &&
        m.tag === first.tag &&
        (m.time || '') === (first.time || '') &&
        !m.double &&
        !m.long
    );
    if (!next) return out;
    out.push(next);
  }
}
const moveShows = shows => {
  const double = $('moveDouble').getAttribute('aria-pressed') === 'true';
  const long = $('moveLong').getAttribute('aria-pressed') === 'true';
  const time = normalizeMoveTime($('moveTime').value);
  if (time === null) {
    $('moveMsg').textContent = 'Gültige Uhrzeit wie 1930 oder 19:30, oder leer für den nächsten freien Slot.';
    $('moveTime').focus();
    return;
  }
  $('moveTime').value = time;
  const keys = shows.map(s => s.key);
  // "Bis …": one move per week up to the chosen one; afterwards the Guckplan slot counts again by itself
  if (moveScope === 'until' && !double && !long) {
    const n = Number($('moveUntilWeek').value) || 1;
    const weeks = Array.from({ length: n + 1 }, (_, i) => isoDay(weekStart(weekOffset + i)));
    const next = moves
      .filter(m => !(keys.includes(m.show) && weeks.includes(m.week)))
      .concat(
        weeks.flatMap(week => shows.map(s => ({ show: s.key, title: s.name, tag: $('moveTag').value, time, week })))
      );
    const last = weekStart(weekOffset + n);
    last.setDate(last.getDate() + 6);
    reviewEditorMoves(
      next,
      `${namesOf(shows)} auf ${slotLabel({ tag: $('moveTag').value, time })} bis ${last.toLocaleDateString('de-DE', { day: 'numeric', month: 'short' })}.`
    );
    return;
  }
  const week = moveScope === 'week' || double || long ? isoDay(weekStart(weekOffset)) : '';
  const next = moves
    .filter(m => !(keys.includes(m.show) && m.week === week))
    .concat(
      shows.map(s => ({
        show: s.key,
        title: s.name,
        tag: $('moveTag').value,
        time,
        week,
        ...(double && { double: true }),
        ...(long && { long: true })
      }))
    );
  reviewEditorMoves(
    next,
    `${namesOf(shows)}${double ? ' mit Doppelfolge' : long ? ' mit langer Folge' : ''} auf ${slotLabel({ tag: $('moveTag').value, time })}${week ? ' (diese Woche)' : ''}.`
  );
};
$('moveSave').onclick = () => moveShows([moving]);
// Use the unfiltered group timeline and the planned clock, before skips and delays.
function groupSlotEntries() {
  if (!lastWeekRender || +lastWeekRender[1] !== +weekStart(weekOffset)) return [];
  return slotEntries(editorGroupRows());
}
function slotEntries(rows) {
  return rows.flatMap(row => {
    const key = row.extra?.show || norm(row.show?.romaji || row.show?.english);
    const planned = row.plannedAt ?? row.watchAt;
    if (!key || row.slot?.alone || !Number.isFinite(planned)) return [];
    const date = new Date(planned);
    const from = row.slot?.from || row.slot;
    return [
      {
        key,
        tag: DAY_TAGS[(row.date.getDay() + 6) % 7],
        time: date.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }),
        name: row.show?.english || row.show?.romaji || row.extra?.title || row.m?.title?.english || key,
        fromTag: from?.tag,
        fromTime: from?.time,
        extra: row.extra,
        paused: !!row.pause,
        row
      }
    ];
  });
}
function sameGroupSlot(a, b) {
  return !!a && !!b && a.tag === b.tag && a.time === b.time;
}
function refreshWholeSlotActions(schedule = moving.schedule) {
  const source = moving?.groupSlot;
  const target = moving?.swaps?.[$('moveSwap').value];
  moving.slotMembers = source ? schedule.filter(entry => sameGroupSlot(source, entry)) : [];
  moving.targetMembers = schedule.filter(entry => sameGroupSlot(target, entry));
  $('moveBoth').hidden = moving.slotMembers.length < 2;
  $('moveBoth').textContent = 'Ganzen Slot verschieben';
  $('moveBoth').title = moving.slotMembers.map(entry => entry.name).join(', ');
  $('moveSwapWhole').disabled = !target || sameGroupSlot(source, target);
  $('moveSwapWhole').title = [...moving.slotMembers, ...moving.targetMembers].map(entry => entry.name).join(', ');
  $('moveSwapSave').disabled = !target || (moveScope !== 'always' && sameGroupSlot(source, target));
}
$('moveSwap').onchange = () => refreshWholeSlotActions();
function replaceWeeklySlots(list, assignments, week) {
  const keys = new Set(assignments.map(([entry]) => entry.key));
  return list
    .filter(m => !(keys.has(m.show) && m.week === week))
    .concat(
      assignments.map(([entry, to]) => {
        const prior =
          list.find(m => m.show === entry.key && m.week === week) || list.find(m => m.show === entry.key && !m.week);
        if (entry.extra) {
          const date = new Date(week + 'T12:00:00');
          date.setDate(date.getDate() + DAY_TAGS.indexOf(to.tag));
          return { ...entry.extra, day: isoDay(date), time: to.time };
        }
        return { ...prior, show: entry.key, title: prior?.title || entry.name, tag: to.tag, time: to.time, week };
      })
    );
}
function swapMoves(list, a, b, scope, weeks) {
  const usual = entry =>
    list.find(m => m.show === entry.key && !m.week) || {
      tag: entry.fromTag || entry.tag,
      time: entry.fromTime || entry.time
    };
  const pairs =
    scope === 'always'
      ? [
          [a, usual(b)],
          [b, usual(a)]
        ]
      : [
          [a, b],
          [b, a]
        ];
  return (scope === 'always' ? [''] : weeks).reduce((next, week) => replaceWeeklySlots(next, pairs, week), list);
}
function checkWholeSlots(source, target) {
  const current = groupSlotEntries();
  const signature = members =>
    JSON.stringify(members.map(entry => [entry.key, entry.tag, entry.time, entry.paused, entry.extra]).sort());
  if (
    !source.length ||
    signature(source) !== signature(current.filter(entry => sameGroupSlot(source[0], entry))) ||
    (target &&
      (!target.length || signature(target) !== signature(current.filter(entry => sameGroupSlot(target[0], entry)))))
  ) {
    $('moveMsg').textContent = 'Der Plan hat sich geändert. Bitte den Editor neu öffnen.';
    return false;
  }
  return true;
}
$('moveSwapWhole').onclick = () => {
  const { slotMembers, targetMembers, groupSlot } = moving;
  const other = moving.swaps[$('moveSwap').value];
  if (!other || sameGroupSlot(groupSlot, other) || !checkWholeSlots(slotMembers, targetMembers)) return;
  const assignments = [...slotMembers.map(entry => [entry, other]), ...targetMembers.map(entry => [entry, groupSlot])];
  const week = isoDay(weekStart(weekOffset));
  reviewEditorMoves(
    replaceWeeklySlots(moves, assignments, week),
    'Ganze Slots getauscht (diese Woche).',
    'moveDlg',
    'moveMsg',
    true
  );
};
$('moveSwapSave').onclick = () => {
  const source = moving.groupSlot,
    other = moving.swaps?.[$('moveSwap').value];
  if (!source || !other || !checkWholeSlots(moving.slotMembers, moving.targetMembers)) return;
  if (moveScope !== 'always' && sameGroupSlot(source, other)) return;
  const n = moveScope === 'until' ? Number($('moveUntilWeek').value) || 1 : 0;
  const weeks = Array.from({ length: n + 1 }, (_, i) => isoDay(weekStart(weekOffset + i)));
  const span = moveScope === 'always' ? ' ab jetzt' : moveScope === 'until' ? ` für ${n + 1} Wochen` : ' (diese Woche)';
  reviewEditorMoves(
    swapMoves(moves, source, other, moveScope, weeks),
    `${source.name} und ${other.name} getauscht${span}.`,
    'moveDlg',
    'moveMsg',
    true
  );
};
$('moveBoth').onclick = () => {
  const members = moving.slotMembers,
    time = normalizeMoveTime($('moveTime').value);
  if (!checkWholeSlots(members)) return;
  if (!time) {
    $('moveMsg').textContent = 'Bitte eine gemeinsame Uhrzeit für den ganzen Slot eingeben.';
    $('moveTime').focus();
    return;
  }
  const week = isoDay(weekStart(weekOffset)),
    to = { tag: $('moveTag').value, time };
  reviewEditorMoves(
    replaceWeeklySlots(
      moves,
      members.map(entry => [entry, to]),
      week
    ),
    'Ganzer Slot verschoben (diese Woche).',
    'moveDlg',
    'moveMsg',
    true
  );
};
const skipShows = shows => {
  const week = isoDay(weekStart(weekOffset)),
    keys = shows.map(s => s.key);
  const next = moves
    .filter(m => !(keys.includes(m.show) && m.week === week))
    .concat(
      shows.map(s => {
        const current =
          moves.find(m => m.show === s.key && m.week === week) || moves.find(m => m.show === s.key && !m.week);
        return {
          show: s.key,
          title: s.name,
          tag: current?.tag || '',
          time: current?.time || '',
          week,
          skip: true,
          ...($('keepSkipTime').checked && { keepTime: true })
        };
      })
    );
  storeMoves(next, `${namesOf(shows)} ${shows.length > 1 ? 'werden' : 'wird'} diese Woche geskippt.`);
};
$('moveSkip').onclick = () => skipShows([moving]);
$('skipBoth').onclick = () => skipShows([moving, ...moving.mates]);
$('moveReset').onclick = () => {
  const week = isoDay(weekStart(weekOffset));
  const own = m => m.week === week || !m.week;
  const mine =
    moves.find(m => m.show === moving.key && m.week === week) || moves.find(m => m.show === moving.key && !m.week);
  const same = m =>
    mine &&
    m.week === mine.week &&
    m.tag === mine.tag &&
    m.time === mine.time &&
    !!m.skip === !!mine.skip &&
    !!m.keepTime === !!mine.keepTime;
  const shows = [moving, ...moving.mates.filter(s => moves.some(m => m.show === s.key && same(m)))],
    keys = shows.map(s => s.key);
  // a "Bis …" move: the following weeks of the series go too
  const later = new Set(shows.flatMap(s => moveSeries(s.key, week).slice(1)));
  storeMoves(
    moves.filter(m => !(keys.includes(m.show) && own(m)) && !later.has(m)),
    `${namesOf(shows)}: zurück im Guckplan-Slot${later.size ? ' (auch in den folgenden Wochen)' : ''}.`
  );
};
let catchupById = new Map(),
  planning = null;
function openPlan(source) {
  if (!canMove()) return;
  const x = source.extra ? source : null;
  const r = x ? null : source;
  const m = x ? x.media : r.m;
  const first = x ? x.first : r.first,
    out = x ? x.out : r.out;
  planning = { m: x ? x.media : slimMedia(m), first, out, old: x };
  const name = m.title.english || m.title.romaji;
  $('planName').textContent = `Einplanen · ${name}`;
  $('planFrom').textContent = x ? 'Nachholen, diese Woche.' : `Offen ab Folge ${first}.`;
  const today = watchEvening();
  const days = Array.from({ length: 7 }, (_, i) => {
    const d = weekStart(0);
    d.setDate(d.getDate() + i);
    return d;
  }).filter(d => d >= today);
  $('planDay').innerHTML = days
    .map(d => `<option value="${isoDay(d)}">${esc(nearDayName(d) || dayName(d))}, ${esc(germanDate(d))}</option>`)
    .join('');
  if (x && days.some(d => isoDay(d) === x.day)) $('planDay').value = x.day;
  $('planTime').value = x?.time || '';
  const count = Math.max(1, out - first + 1);
  $('planCount').innerHTML = Array.from(
    { length: count },
    (_, i) => `<option value="${i + 1}">${i ? `Folgen ${first}–${first + i}` : `Folge ${first}`}</option>`
  ).join('');
  $('planCount').value = String(x ? x.last - x.first + 1 : 1);
  $('planRemove').hidden = !x;
  $('planSave').textContent = x ? 'Speichern' : 'Einplanen';
  $('planMsg').textContent = '';
  $('planDlg').showModal();
}
$('list').addEventListener('click', e => {
  const b = e.target.closest('[data-plan]');
  const r = b && catchupById.get(Number(b.dataset.plan));
  if (r) openPlan(r);
});
$('planSave').onclick = () => {
  const time = $('planTime').value.trim();
  if (time && !parseTime(time)) {
    $('planMsg').textContent = 'Uhrzeit wie 21:00, oder leer für den nächsten freien Slot.';
    return;
  }
  const day = $('planDay').value;
  if (!day) {
    $('planMsg').textContent = 'Diese Woche ist kein Tag mehr übrig.';
    return;
  }
  const { m, first, out, old } = planning;
  const week = isoDay(weekStart(0)),
    key = `extra:${m.id}`,
    last = first + Number($('planCount').value || 1) - 1;
  const name = m.title.english || m.title.romaji;
  const entry = {
    show: key,
    title: name,
    extra: true,
    media: m,
    first,
    last,
    out,
    day,
    time,
    week
  };
  const next = moves.filter(x => !(x.show === key && x.week === week) && x !== old).concat(entry);
  const label = new Date(day + 'T12:00').toLocaleDateString('de-DE', { weekday: 'short' });
  storeMoves(
    next,
    `${name} (${last > first ? `Folgen ${first}–${last}` : `Folge ${first}`}) eingeplant: ${label}${time ? ' ' + time : ''}.`,
    'planDlg',
    'planMsg'
  );
};
// Smart catch-up planner: spreads the open episodes over this week's remaining evenings as "Nachholen"
// entries (one per show and week, time empty = next free slot). Shows whose next episode comes soonest go
// first, each on the least busy evening before that episode if possible; leftovers wait for next week.
const slimMedia = m => ({
  id: m.id,
  title: { romaji: m.title.romaji, english: m.title.english },
  coverImage: { medium: m.coverImage?.medium || '' },
  siteUrl: m.siteUrl,
  episodes: m.episodes || null,
  duration: m.duration || null,
  externalLinks: (m.externalLinks || []).map(l => ({ site: l.site, url: l.url }))
});
// N80: budgets { day: minutes } limit each evening by time too (episode length from AniList, else 24 min);
// a day without a budget is limited only by the number of episodes
const episodeMinutes = m => m?.duration || 24;
function autoCatchupPlan(rows, days, max, week, existing = [], budgets = null) {
  const ids = new Set(rows.map(r => `extra:${r.m.id}`));
  const load = new Map(days.map(d => [d, 0])),
    minutes = new Map(days.map(d => [d, 0]));
  for (const x of existing)
    if (x.extra && x.week === week && !ids.has(x.show) && load.has(x.day)) {
      load.set(x.day, load.get(x.day) + x.last - x.first + 1);
      minutes.set(x.day, minutes.get(x.day) + (x.last - x.first + 1) * episodeMinutes(x.media));
    }
  const room = (d, length) =>
    Math.min(max - load.get(d), budgets?.[d] ? Math.floor((budgets[d] - minutes.get(d)) / length) : Infinity);
  const order = rows
    .filter(r => !r.missing && r.out >= r.first)
    .sort((a, b) => (a.nextAt || Infinity) - (b.nextAt || Infinity) || a.out - a.first - (b.out - b.first));
  const entries = [];
  let left = 0;
  for (const r of order) {
    const open = r.out - r.first + 1,
      length = episodeMinutes(r.m);
    const free = days.filter(d => room(d, length) > 0);
    const before = r.nextAt ? free.filter(d => new Date(d + 'T23:59').getTime() / 1000 < r.nextAt) : free;
    const pick = (before.length ? before : free).sort((a, b) => load.get(a) - load.get(b) || a.localeCompare(b))[0];
    if (!pick) {
      left += open;
      continue;
    }
    const count = Math.min(open, room(pick, length));
    load.set(pick, load.get(pick) + count);
    minutes.set(pick, minutes.get(pick) + count * length);
    left += open - count;
    const m = slimMedia(r.m);
    entries.push({
      show: `extra:${m.id}`,
      title: m.title.english || m.title.romaji,
      extra: true,
      media: m,
      first: r.first,
      last: r.first + count - 1,
      out: r.out,
      day: pick,
      time: '',
      week
    });
  }
  return { entries, left, minutes: Object.fromEntries(minutes) };
}
let autoPlan = null;
// time budget per weekday (0 = Mo … 6 = So), remembered in this browser; none = only the episode limit
const AUTO_BUDGETS = [0, 30, 45, 60, 90, 120, 180];
let autoBudgets = {};
autoBudgets = stash.json('autoPlanBudgets', {});
const budgetWeekday = d => (new Date(d + 'T12:00').getDay() + 6) % 7;
const planClock = ms =>
  new Date(ms).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
// when the evening's own plan ends: the last regular slot (not catch-up) plus one slot
function eveningEnd(day) {
  const found = typeof discordDay === 'function' ? discordDay(day) : null;
  const times = (found?.groups || [])
    .flat()
    .filter(r => !r.extra && Number.isFinite(r.watchAt))
    .map(r => r.watchAt);
  return times.length ? Math.max(...times) + SLOT_MINUTES * 60000 : null;
}
function drawAutoPlan() {
  const max = Number($('autoPlanMax').value);
  const days = [...document.querySelectorAll('#autoPlanDays input:checked')].map(i => i.value);
  const week = isoDay(weekStart(0));
  const budgets = Object.fromEntries(days.map(d => [d, Number(autoBudgets[budgetWeekday(d)]) || 0]));
  autoPlan = autoCatchupPlan([...catchupById.values()], days, max, week, moves, budgets);
  const byDay = days.map(d => [d, autoPlan.entries.filter(e => e.day === d)]);
  const budgetPick = d =>
    `<select class="auto-plan-budget" data-budget-day="${budgetWeekday(d)}" aria-label="Zeit zum Nachholen">${AUTO_BUDGETS.map(v => `<option value="${v}"${v === budgets[d] ? ' selected' : ''}>${v ? v + ' Min.' : 'Zeit offen'}</option>`).join('')}</select>`;
  const timing = d => {
    const end = eveningEnd(d),
      used = autoPlan.minutes[d] || 0;
    const parts = [
      end ? 'ab ' + planClock(end) : 'Abend ohne Plan',
      used && end ? 'bis ca. ' + planClock(end + used * 60000) : '',
      budgets[d] ? `${used} von ${budgets[d]} Min.` : used ? `${used} Min.` : ''
    ];
    return `<small class="auto-plan-time">${esc(parts.filter(Boolean).join(' · '))}</small>`;
  };
  $('autoPlanPreview').innerHTML = !days.length
    ? '<div class="muted">Mindestens einen Abend wählen.</div>'
    : byDay
        .map(
          ([d, list]) =>
            `<div class="auto-plan-day"><b>${esc(new Date(d + 'T12:00').toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'numeric' }))}</b><span>${
              list.length
                ? list
                    .map(e => `${esc(e.title)} <small>${e.last > e.first ? `${e.first}–${e.last}` : e.first}</small>`)
                    .join(' · ')
                : '<span class="muted">nichts</span>'
            }<br>${timing(d)}</span>${budgetPick(d)}</div>`
        )
        .join('') +
      (autoPlan.left
        ? `<div class="muted">${autoPlan.left} ${autoPlan.left === 1 ? 'Folge bleibt' : 'Folgen bleiben'} für nächste Woche.</div>`
        : '');
  $('autoPlanSave').disabled = !autoPlan.entries.length;
}
$('autoPlanPreview').addEventListener('change', e => {
  const pick = e.target.closest('[data-budget-day]');
  if (!pick) return;
  autoBudgets[pick.dataset.budgetDay] = Number(pick.value);
  stash.set('autoPlanBudgets', JSON.stringify(autoBudgets));
  drawAutoPlan();
});
$('list').addEventListener('click', e => {
  if (!e.target.closest('#autoPlanOpen')) return;
  const today = watchEvening();
  const days = Array.from({ length: 7 }, (_, i) => {
    const d = weekStart(0);
    d.setDate(d.getDate() + i);
    return d;
  }).filter(d => d >= today);
  $('autoPlanDays').innerHTML = days
    .map(
      d =>
        `<label class="auto-plan-check"><input type="checkbox" value="${isoDay(d)}" checked> ${esc(nearDayName(d) || shortDayName(d))}</label>`
    )
    .join('');
  try {
    $('autoPlanMax').value = localStorage.getItem('autoPlanMax') || '2';
  } catch {}
  $('autoPlanMsg').textContent = '';
  drawAutoPlan();
  $('autoPlanDlg').showModal();
});
$('autoPlanMax').onchange = () => {
  stash.set('autoPlanMax', $('autoPlanMax').value);
  drawAutoPlan();
};
$('autoPlanDays').onchange = drawAutoPlan;
$('autoPlanSave').onclick = () => {
  if (!autoPlan?.entries.length) return;
  const week = isoDay(weekStart(0)),
    keys = new Set(autoPlan.entries.map(e => e.show));
  const next = moves.filter(x => !(keys.has(x.show) && x.week === week)).concat(autoPlan.entries);
  const count = autoPlan.entries.reduce((n, e) => n + e.last - e.first + 1, 0);
  storeMoves(
    next,
    `${count} ${count === 1 ? 'Folge' : 'Folgen'} zum Nachholen eingeplant.`,
    'autoPlanDlg',
    'autoPlanMsg'
  );
};
$('planRemove').onclick = () => {
  const { m, old } = planning;
  storeMoves(
    moves.filter(x => x !== old),
    `${m.title.english || m.title.romaji}: Nachholen entfernt.`,
    'planDlg',
    'planMsg'
  );
};

// Use one group snapshot for the editor, with a separate projection for the proposed edit.
let editorSnapshot;
function editorGroupRows() {
  if (!lastWeekRender || +lastWeekRender[1] !== +weekStart(weekOffset)) return [];
  const stamp = JSON.stringify([moves, delays, absentDays, absentRules, absentShows]);
  if (editorSnapshot?.render === lastWeekRender && editorSnapshot.stamp === stamp) return editorSnapshot.rows;
  const rows = editorRows(lastWeekRender);
  editorSnapshot = { render: lastWeekRender, stamp, rows };
  return rows;
}
function editorRows(source) {
  return render(...source, true).flatMap(day => day.rows.map(row => ({ ...row, date: day.date })));
}
const editorRevision = () =>
  JSON.stringify([
    isoDay(weekStart(weekOffset)),
    moves,
    delays,
    absentDays,
    absentRules,
    absentShows,
    slotEntries(editorGroupRows()).map(({ key, tag, time, paused, row }) => [
      key,
      tag,
      time,
      paused,
      row.when,
      row.watchAt,
      row.who
    ])
  ]);
const editorDrafts = new Map();
const draftBanner = dlg => $(dlg === 'moveDlg' ? 'moveDraft' : 'dayDraft');
const pressed = id => $(id).getAttribute('aria-pressed') === 'true';
function readEditorFields(dlg) {
  if (dlg === 'moveDlg')
    return {
      tag: $('moveTag').value,
      time: $('moveTime').value,
      scope: moveScope,
      until: $('moveUntilWeek').value,
      double: pressed('moveDouble'),
      long: pressed('moveLong'),
      keep: $('keepSkipTime').checked,
      swap: moving.swaps?.[$('moveSwap').value]?.key || ''
    };
  return {
    text: $('dayText').value,
    scope: dayEdit.scope,
    keep: $('dayKeepTime').checked,
    missing: Object.fromEntries(
      [...$('dayMissing').querySelectorAll('.day-missing')].map(row => [
        row.dataset.key,
        { tag: row.querySelector('select').value, time: row.querySelector('input').value }
      ])
    )
  };
}
function restoreMissingDraft() {
  const list = editorDrafts.get('dayDlg')?.missing;
  if (!list) return;
  for (const row of $('dayMissing').querySelectorAll('.day-missing')) {
    const slot = list[row.dataset.key];
    if (slot) {
      row.querySelector('select').value = slot.tag;
      row.querySelector('input').value = slot.time;
    }
  }
}
function applyDraft(dlg, fields) {
  if (dlg === 'moveDlg') {
    if (DAY_TAGS.includes(fields.tag)) $('moveTag').value = fields.tag;
    $('moveTime').value = fields.time;
    if (fields.double || fields.long || fields.swap !== moving.swaps[0]?.key) $('moveMore').open = true;
    for (const id of ['moveDouble', 'moveLong'])
      $(id).setAttribute('aria-pressed', String(!!fields[id === 'moveDouble' ? 'double' : 'long']));
    $('keepSkipTime').checked = !!fields.keep;
    setMoveScope(fields.scope);
    if (fields.until) $('moveUntilWeek').value = fields.until;
    const swap = moving.swaps.findIndex(entry => entry.key === fields.swap);
    if (swap >= 0) $('moveSwap').value = String(swap);
    refreshWholeSlotActions();
    syncMoveDialog();
    syncMoveTimeSteps();
    drawMoveWarnings();
  } else {
    $('dayText').value = fields.text;
    setDayScope(fields.scope);
    $('dayKeepTime').checked = !!fields.keep;
    editorDrafts.get(dlg).missing = fields.missing;
  }
}
function openEditorDraft(dlg, subject) {
  const key = 'editDraft:v1:' + SHEET_ID + ':' + dlg + ':' + isoDay(weekStart(weekOffset)) + ':' + subject;
  const revision = editorRevision(),
    base = readEditorFields(dlg),
    saved = stash.json(key, null),
    box = draftBanner(dlg);
  const session = { key, revision, base, blocked: false };
  editorDrafts.set(dlg, session);
  box.hidden = true;
  box.replaceChildren();
  if (!saved?.fields) return;
  const stale = saved.revision !== revision;
  session.blocked = stale;
  const label = document.createElement('span');
  label.textContent = stale
    ? 'Der Plan hat sich seit deinem Entwurf geändert. Du kannst ihn öffnen und vor dem Speichern prüfen.'
    : 'Entwurf wiederhergestellt.';
  const discard = document.createElement('button');
  discard.type = 'button';
  discard.className = 'pill';
  discard.textContent = 'Entwurf verwerfen';
  discard.onclick = () => {
    stash.drop(key);
    session.blocked = false;
    session.missing = null;
    applyDraft(dlg, base);
    box.hidden = true;
  };
  if (stale) {
    const load = document.createElement('button');
    load.type = 'button';
    load.className = 'pill';
    load.textContent = 'Entwurf laden';
    load.onclick = () => {
      session.blocked = false;
      applyDraft(dlg, saved.fields);
      label.textContent = 'Entwurf geladen. Bitte die Änderungen prüfen.';
      load.remove();
    };
    box.append(label, load, discard);
  } else {
    applyDraft(dlg, saved.fields);
    box.append(label, discard);
  }
  box.hidden = false;
}
function saveEditorDraft(dlg) {
  const session = editorDrafts.get(dlg);
  if (!session || session.blocked || $(dlg).saveToken) return;
  const fields = readEditorFields(dlg);
  if (dlg === 'dayDlg' && !Object.keys(fields.missing).length && session.missing) fields.missing = session.missing;
  if (JSON.stringify(fields) === JSON.stringify(session.base)) {
    stash.drop(session.key);
    return;
  }
  stash.set(session.key, JSON.stringify({ revision: session.revision, fields, savedAt: Date.now() }));
  try {
    const drafts = Object.keys(localStorage).filter(key => key.startsWith('editDraft:v1:') && key !== session.key);
    if (drafts.length >= 24)
      storageDraftOrder(drafts)
        .slice(23)
        .forEach(key => stash.drop(key));
  } catch {}
}
function storageDraftOrder(keys) {
  return keys
    .map(key => ({ key, time: stash.json(key, null)?.savedAt || 0 }))
    .sort((a, b) => b.time - a.time)
    .map(entry => entry.key);
}
function clearEditorDraft(dlg) {
  const session = editorDrafts.get(dlg);
  if (session) stash.drop(session.key);
  editorDrafts.delete(dlg);
}
for (const dlg of ['moveDlg', 'dayDlg']) {
  $(dlg).addEventListener('input', () => saveEditorDraft(dlg));
  $(dlg).addEventListener('change', () => saveEditorDraft(dlg));
  $(dlg).addEventListener('click', () => queueMicrotask(() => saveEditorDraft(dlg)));
  $(dlg).addEventListener('close', () => {
    saveEditorDraft(dlg);
    editorDrafts.delete(dlg);
  });
}
addEventListener('pagehide', () => {
  for (const dlg of editorDrafts.keys()) saveEditorDraft(dlg);
});

function reviewedSlot(entry) {
  if (!entry) return 'Nicht im Wochenplan';
  const time = entry.row.watchAt;
  const clock = Number.isFinite(time)
    ? new Date(time).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    : entry.time;
  return [entry.tag, clock, entry.row.skipped ? 'übersprungen' : entry.paused ? 'Pause' : ''].filter(Boolean).join(' ');
}
function editorPreviewWarnings(before, projected, changed, assignments) {
  const warnings = new Set();
  const duration = r => (r.long || (r.double && r.episodes?.length > 1) ? 60 : 30);
  for (const key of changed) {
    const prior = before.get(key),
      entry = projected.get(key);
    if (!prior || prior.paused) continue;
    const when = prior.row.when && +new Date(prior.row.when);
    const assignment = assignments.get(key);
    const day =
      assignment && (assignment.day ? new Date(assignment.day + 'T12:00:00') : new Date(weekStart(weekOffset)));
    if (day && !assignment.day) day.setDate(day.getDate() + DAY_TAGS.indexOf(assignment.tag));
    const intended = day && assignment.time ? delayClock(day, assignment.time) : null;
    const at = entry?.row.watchAt ?? intended;
    // the time asked for, not where the Plan then puts it (a move for one week before the release stays on that day)
    const asked = intended ?? at;
    if (when && asked != null && asked < when)
      warnings.add(
        `${prior.name} · Die aktuelle Folge erscheint erst ${shortDayName(new Date(when))} ${clockHM.format(new Date(when))}.`
      );
    if (entry?.row.missing?.length) warnings.add(entry.name + ' · Abwesend: ' + entry.row.missing.join(', ') + '.');
    if (!entry || entry.paused) continue;
    const who = new Set(entry.row.who || []);
    const end = at + duration(entry.row) * 60000;
    for (const other of projected.values()) {
      if (
        other.key === key ||
        other.paused ||
        other.row.watchAt >= end ||
        other.row.watchAt + duration(other.row) * 60000 <= at
      )
        continue;
      const shared = (other.row.who || []).filter(person => who.has(person));
      if (shared.length)
        warnings.add(
          [entry.name, other.name].sort().join(' und ') + ' überschneiden sich für ' + shared.sort().join(', ') + '.'
        );
    }
    const midnight = new Date(entry.row.date);
    midnight.setHours(0, 0, 0, 0);
    const minute = (at - midnight.getTime()) / 60000;
    const away = [...who].filter(person => awayAt(isoDay(entry.row.date), person, minute, key));
    if (away.length) warnings.add(entry.name + ' · Abwesend: ' + away.join(', ') + '.');
  }
  return [...warnings];
}
let pendingEditorPreview = null;
function reviewEditorMoves(next, done, dlg = 'moveDlg', msg = 'moveMsg', undoable = false) {
  if ($(dlg).saveToken || $('editPreview').open) return;
  const existing = groupMoves(moves),
    proposed = groupMoves(next),
    assignments = new Map(),
    changed = new Set(),
    scopes = new Set();
  const week = isoDay(weekStart(weekOffset));
  for (const key of new Set([...existing.keys(), ...proposed.keys()])) {
    if (sameRows(existing.get(key), proposed.get(key))) continue;
    const entry = proposed.get(key)?.[0] || existing.get(key)?.[0];
    changed.add(entry.show);
    scopes.add(entry.week || '');
    if (!assignments.has(entry.show) || entry.week === week) assignments.set(entry.show, entry);
  }
  if (!changed.size) {
    $(msg).textContent = 'Der Plan bleibt unverändert.';
    return;
  }
  const before = new Map(groupSlotEntries().map(entry => [entry.key, entry]));
  let after = before;
  if (lastWeekRender && +lastWeekRender[1] === +weekStart(weekOffset)) {
    const original = moves;
    try {
      moves = next;
      after = new Map(slotEntries(editorRows(lastWeekRender)).map(entry => [entry.key, entry]));
    } finally {
      moves = original;
    }
  }
  const effects = new Set([
    ...changed,
    ...[...new Set([...before.keys(), ...after.keys()])].filter(
      key => reviewedSlot(before.get(key)) !== reviewedSlot(after.get(key))
    )
  ]);
  const routes = new Map();
  for (const key of effects) {
    const old = before.get(key),
      entry = after.get(key),
      target = assignments.get(key);
    const name = old?.name || entry?.name || target?.title || key;
    const label = reviewedSlot(old) + ' → ' + reviewedSlot(entry);
    const detail =
      target && changed.has(key) && target.week !== week && reviewedSlot(old) === reviewedSlot(entry)
        ? ' · ' + (target.day || slotLabel(target))
        : '';
    const direct = changed.has(key);
    const route = JSON.stringify([label + detail, direct]);
    if (!routes.has(route)) routes.set(route, { names: [], label: label + detail, direct });
    routes.get(route).names.push(name);
  }
  const rows = [...routes.values()].map(
    ({ names, label, direct }) =>
      '<li><b>' + esc(names.join(' + ')) + '</b><span>' + esc(label + (direct ? '' : ' · rückt mit')) + '</span></li>'
  );
  const dates = [...scopes].filter(Boolean).sort();
  const weekLabel = date =>
    new Date(date + 'T12:00:00').toLocaleDateString('de-DE', { day: 'numeric', month: 'short' });
  const scope = [
    scopes.has('') ? 'jede Woche' : '',
    dates.length === 1
      ? dates[0] === week
        ? 'nur diese Woche'
        : 'Woche ab ' + weekLabel(dates[0])
      : dates.length > 1
        ? dates.length + ' Wochen · ' + weekLabel(dates[0]) + ' bis ' + weekLabel(dates.at(-1))
        : ''
  ]
    .filter(Boolean)
    .join(' und ');
  const warnings = editorPreviewWarnings(before, after, changed, assignments);
  $('editPreviewSummary').textContent = done;
  $('editPreviewScope').textContent = 'Gilt für: ' + scope;
  $('editPreviewChanges').innerHTML = rows.join('');
  $('editPreviewWarnings').innerHTML = warnings.map(w => '<li>' + esc(w) + '</li>').join('');
  $('editPreviewWarnings').hidden = !warnings.length;
  $('editPreviewStatus').hidden = true;
  $('editPreviewSave').disabled = false;
  pendingEditorPreview = { next, done, dlg, msg, undoable, revision: editorRevision(), opener: document.activeElement };
  $('editPreview').showModal();
}
$('editPreviewSave').onclick = () => {
  const edit = pendingEditorPreview;
  if (!edit || !canMove() || !$('editPreview').open) return;
  if (edit.revision !== editorRevision()) {
    $('editPreviewStatus').textContent = 'Der Plan hat sich geändert. Geh zurück und prüfe die aktualisierte Vorschau.';
    $('editPreviewStatus').hidden = false;
    $('editPreviewSave').disabled = true;
    return;
  }
  pendingEditorPreview = null;
  $('editPreview').close();
  storeMoves(edit.next, edit.done, edit.dlg, edit.msg, edit.undoable);
};
$('editPreview').addEventListener('close', () => {
  if ($('editPreview').open) return;
  const canceled = pendingEditorPreview;
  pendingEditorPreview = null;
  if (canceled?.opener?.isConnected) canceled.opener.focus({ preventScroll: true });
});

$('list').addEventListener('click', event => {
  const button = event.target.closest('[data-shift-time]');
  if (!button) return;
  const { from, to, reasons } = JSON.parse(button.dataset.shiftTime);
  $('shiftInfoTimes').textContent = from + ' → ' + to;
  $('shiftInfoReasons').replaceChildren(
    ...reasons.map(text => Object.assign(document.createElement('li'), { textContent: text }))
  );
  if (!$('shiftInfo').open) $('shiftInfo').showModal();
});
