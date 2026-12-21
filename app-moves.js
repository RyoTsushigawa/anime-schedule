// Main page, part 6: loading the views, moving shows (moves.json), saving them, Nachholen and the editors (app-movedialog.js: the dialog and the catch-up planner).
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
// moves.json "addedShows" (app-addshow.js: "Anime hinzufügen")
let addedShows = [];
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
  $('addShowButton').hidden = !canMove();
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
  addedShows = (Array.isArray(newest?.addedShows) ? newest.addedShows : []).filter(
    s => typeof s?.title === 'string' && s.title
  );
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
          : 'Woche ab ' + germanDate(new Date(w + 'T12:00:00'));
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
// Shows that ride another show's Guckplan slot: someone wrote their name in the host's row (like "Apothecary
// Diaries" in Tougen's row) and they have no time of their own. Host key → [{ key, title }].
function slotRiders(sheets) {
  const riders = new Map();
  for (const sheet of sheets)
    for (const host of sheet.shows) {
      if (host.hidden) continue;
      for (const v of Object.values(host.votes || {})) {
        if (!v || /^(ja|vielleicht|nein|default|allein)$|^wenn belly/i.test(v)) continue;
        const named = resolveName(sheet, v);
        if (!named || named === host || named.time) continue;
        const list = riders.get(norm(host.romaji)) || [];
        if (!list.some(r => r.key === norm(named.romaji))) list.push({ key: norm(named.romaji), title: named.romaji });
        riders.set(norm(host.romaji), list);
      }
    }
  return riders;
}
// A rider that sat in its host's slot moves (or goes back to the Guckplan) with it, per week and for "Immer",
// unless the same save already changes the rider itself (Zusammen verschieben, a swap, an undo). Skips and
// Doppelt/Lang stay per show: the rider's group is a different one.
function withRiders(before, next, sheets) {
  const plain = m => !m.extra && m.show[0] !== '@';
  const entry = (list, key, week) => list.find(m => plain(m) && m.show === key && (m.week || '') === week);
  const place = m => (m ? canonJson([m.tag || '', m.time || '', !!m.skip]) : null);
  // where a show is in a week: its own week entry, else its "Immer" entry, else (null) the Guckplan slot
  const at = (list, key, week) => place(entry(list, key, week) || (week ? entry(list, key, '') : null));
  for (const [host, riders] of slotRiders(sheets)) {
    const weeks = new Set([...before, ...next].filter(m => plain(m) && m.show === host).map(m => m.week || ''));
    for (const week of weeks) {
      const was = entry(before, host, week),
        now = entry(next, host, week);
      if (place(was) === place(now) || was?.skip || now?.skip) continue;
      for (const { key, title } of riders) {
        const own = list =>
          canonJson(
            list
              .filter(m => plain(m) && m.show === key)
              .map(canonJson)
              .sort()
          );
        if (own(before) !== own(next) || at(before, key, week) !== at(before, host, week)) continue;
        next = next.filter(m => !(plain(m) && m.show === key && (m.week || '') === week));
        if (now) next = next.concat({ show: key, title, tag: now.tag, time: now.time, week });
        // back on the Guckplan (or the host's "Immer") while the rider keeps an "Immer" of its own: say where
        else if (week && at(next, key, week) !== at(next, host, week)) {
          const base = entry(next, host, '');
          const slot = base || sheets.flatMap(s => s.shows).find(s => norm(s.romaji) === host);
          if (slot) next = next.concat({ show: key, title, tag: slot.tag, time: slot.time, week });
        }
      }
    }
  }
  return next;
}
// "Immer" entries a save deletes or changes, as lines for the question before saving
function changedAlways(before, next) {
  const plain = m => !m.extra && m.show[0] !== '@' && !m.week;
  const slot = m => (m.skip ? 'geskippt' : [m.tag, m.time].filter(Boolean).join(' ') || 'kein Tag');
  return before.filter(plain).flatMap(m => {
    const now = next.find(n => plain(n) && n.show === m.show);
    if (now && slot(now) === slot(m)) return [];
    return [`${m.title || m.show}: ${slot(m)} → ${now ? slot(now) : 'Guckplan-Slot'}`];
  });
}
// confirmed: no question (an undo, or a retry of a save already asked about)
function saveMoves(next, changeDelays = null, reasons = null, absentNext = null, start = null, confirmed = false) {
  next = next.filter(m => !m.week || Date.parse(m.week) > Date.now() - 14 * 86400000);
  if (!changeDelays && lastWeekRender)
    next = withRiders(moves, next, [...new Set(lastWeekRender[2].values())].filter(Boolean));
  // an "Immer" entry is meant to last: deleting or overwriting one (also by a show that moves along) is asked first
  const lost = changeDelays || start || confirmed ? [] : changedAlways(moves, next);
  if (lost.length)
    return askConfirm(
      `${lost.length === 1 ? 'Dieser Immer-Eintrag ändert sich' : 'Diese Immer-Einträge ändern sich'}: ${lost.join(' · ')}. Trotzdem speichern?`,
      'Speichern'
    ).then(ok => {
      if (!ok) throw new Error('Abgebrochen, nichts geändert.');
      return saveMovesChecked(next, changeDelays, reasons, absentNext, start);
    });
  return saveMovesChecked(next, changeDelays, reasons, absentNext, start);
}
function saveMovesChecked(next, changeDelays, reasons, absentNext, start) {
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
// who saved with the GitHub key: the people signed in here (AniList/MAL in "Wer ist wer", Discord), else the
// active list account, so the commit history of moves.json names them like the editor saves (" (Name)")
function movesAuthor() {
  let who = [];
  try {
    who = typeof Identity !== 'undefined' ? Identity.myPeople() : [];
  } catch {}
  if (!who.length && auth?.name) who = [auth.name];
  return who.length ? ' (' + who.join(', ').slice(0, 40) + ')' : '';
}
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
      ...(Array.isArray(remote.addedShows) && remote.addedShows.length && { addedShows: remote.addedShows }),
      reasons: reasons || (remoteReasons.length ? remoteReasons : DELAY_REASONS)
    };
    const content = btoa(unescape(encodeURIComponent(JSON.stringify(file, null, 1) + '\n')));
    const res = await fetch(MOVES_API, {
      method: 'PUT',
      headers,
      body: JSON.stringify({
        message:
          (reasons ? 'Verspätungsgründe' : absentNext ? 'Abwesend' : changeDelays ? 'Verspätung' : 'Move shows') +
          movesAuthor(),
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
            `<li><b>${esc(e.name)}</b><span>seit ${esc(germanDate(new Date(e.at)))} <button type="button" class="pill" data-editor-remove="${esc(e.hash)}">Entfernen</button></span></li>`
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
        return new Option(`bis ${germanDate(sunday)} (${n + 1} Wochen)`, String(n));
      })
    );
  if (moving?.schedule) refreshWholeSlotActions();
};
$('moveWeek').onclick = () => setMoveScope('week');
$('moveAlways').onclick = () => setMoveScope('always');
$('moveUntil').onclick = () => setMoveScope('until');

// B10: what changed for one day, read on demand from moves.json's own history (every save is one commit; since #607
// the commit message ends with " (Person)"). Only for key holders: an unsigned visitor has 60 GitHub calls an hour.
const MOVES_COMMITS = 'https://api.github.com/repos/RyoTsushigawa/anime-schedule/commits?path=moves.json&per_page=100';
const HISTORY_DAYS = 14;
const movesVersions = new Map();
function movesAt(sha, headers) {
  if (!movesVersions.has(sha))
    movesVersions.set(
      sha,
      fetch(MOVES_API + '?ref=' + sha, { headers: { ...headers, Accept: 'application/vnd.github.raw+json' } })
        .then(r => (r.ok ? r.json() : Promise.reject(new Error('GitHub ' + r.status))))
        .catch(e => {
          movesVersions.delete(sha);
          throw e;
        })
    );
  return movesVersions.get(sha);
}
// the entries of one moves.json version that concern a day: id -> [kind, entry]
// keys: the shows whose Guckplan slot is on that weekday (a move away from the day counts too)
function dayHistoryEntries(file, iso, tag, week, keys) {
  const out = new Map();
  for (const m of file?.moves || [])
    if (m.show === PAUSES_KEPT ? m.day === iso : (!m.week || m.week === week) && (m.tag === tag || keys.has(m.show)))
      out.set('m' + m.show + '|' + (m.week || '') + '|' + (m.day || ''), ['move', m]);
  for (const d of file?.delays || []) if (d.day === iso) out.set('d' + d.id, ['delay', d]);
  for (const a of file?.absent || []) if (a.day === iso) out.set('a' + JSON.stringify(a), ['absent', a]);
  for (const r of goodRules(file?.absentRules)) if (ruleCovers(r, iso)) out.set('r' + r.id, ['rule', r]);
  for (const s of goodShowAbsences(file?.absentShows))
    if (s.day === iso) out.set('s' + s.person + '|' + s.show, ['show', s]);
  return out;
}
// one line per change: [what, detail]
function historyLine([kind, x], removed, tag) {
  const title = shortShow(x.title || x.show);
  if (kind === 'move' && x.show === PAUSES_KEPT) return [removed ? 'Zeiten beibehalten aus' : 'Zeiten beibehalten', ''];
  if (kind === 'move') {
    const scope = x.week ? 'nur diese Woche' : 'dauerhaft';
    if (removed) return [`${title} wieder nach Guckplan`, scope];
    if (x.skip) return [`${title} übersprungen`, scope];
    const where = [x.tag && x.tag !== tag ? x.tag : '', x.time].filter(Boolean).join(' ');
    return [
      `${title}${where ? ' auf ' + where : ''}${x.double ? ' doppelt' : x.long ? ' lang' : ''}`,
      [scope, x.keepTime ? 'Zeit bleibt' : ''].filter(Boolean).join(' · ')
    ];
  }
  if (kind === 'delay')
    return removed
      ? ['Verspätung entfernt', '']
      : [`Verspätung +${x.minutes} Min.${x.at ? ' ab ' + x.at : ''}`, x.reason ? 'Grund: ' + x.reason : ''];
  if (kind === 'absent')
    return [
      `${removed ? 'Abwesenheit entfernt' : 'Abwesend'}: ${(x.people || []).join(', ')}`,
      removed ? '' : awayCond(x)
    ];
  if (kind === 'rule')
    return [
      `${removed ? 'Wöchentlich abwesend beendet' : 'Wöchentlich abwesend'}: ${x.person}`,
      removed ? '' : awayCond(x)
    ];
  return [`${x.person} ${removed ? 'doch bei' : 'nicht bei'} ${title}`, ''];
}
// commits: newest first, each { sha, parent, at, who }; versions: sha -> file
function dayHistory(commits, versions, iso, keys) {
  const date = new Date(iso + 'T12:00:00');
  const tag = DAY_TAGS[(date.getDay() + 6) % 7];
  const week = isoDay(new Date(date.getFullYear(), date.getMonth(), date.getDate() - ((date.getDay() + 6) % 7)));
  const lines = [];
  for (const c of commits) {
    if (!versions.has(c.parent)) continue;
    const after = dayHistoryEntries(versions.get(c.sha), iso, tag, week, keys),
      before = dayHistoryEntries(versions.get(c.parent), iso, tag, week, keys);
    for (const [id, entry] of after)
      if (JSON.stringify(entry) !== JSON.stringify(before.get(id)))
        lines.push({ ...c, line: historyLine(entry, false, tag) });
    for (const [id, entry] of before) if (!after.has(id)) lines.push({ ...c, line: historyLine(entry, true, tag) });
  }
  return lines;
}
async function openDayHistory(iso) {
  const list = $('historyList'),
    msg = $('historyMsg');
  const date = new Date(iso + 'T12:00:00');
  $('historyTitle').textContent = `Änderungen am ${dayName(date)}, ${germanDate(date)}`;
  list.replaceChildren();
  msg.textContent = 'Lädt …';
  $('historyDlg').showModal();
  const headers = { Authorization: `Bearer ${movesKey}`, Accept: 'application/vnd.github+json' };
  const tag = DAY_TAGS[(date.getDay() + 6) % 7];
  const keys = new Set();
  if (lastWeekRender)
    for (const d of render(...lastWeekRender, true))
      for (const r of d.rows || [])
        if (r.show && (r.slot?.from || r.slot)?.tag === tag) keys.add(norm(r.show.romaji || r.show.english || ''));
  try {
    const since = new Date(date.getTime() - HISTORY_DAYS * 864e5).toISOString(),
      until = new Date(date.getTime() + 864e5).toISOString();
    const res = await fetch(`${MOVES_COMMITS}&since=${since}&until=${until}`, { headers });
    if (!res.ok) throw new Error('GitHub ' + res.status);
    const commits = (await res.json()).map(c => ({
      sha: c.sha,
      parent: c.parents?.[0]?.sha,
      at: new Date(c.commit.committer?.date || c.commit.author?.date),
      who: /\(([^()]+)\)\s*$/.exec(c.commit.message.split('\n')[0])?.[1] || ''
    }));
    const shas = [...new Set(commits.flatMap(c => [c.sha, c.parent]).filter(Boolean))];
    const versions = new Map();
    for (let i = 0; i < shas.length; i += 8)
      await Promise.all(shas.slice(i, i + 8).map(async sha => versions.set(sha, await movesAt(sha, headers))));
    const lines = dayHistory(commits, versions, iso, keys);
    const recent = at => Date.now() - at < 6 * 864e5;
    list.replaceChildren(
      ...lines.map(({ at, who, line: [what, detail] }) => {
        const li = document.createElement('li');
        li.innerHTML = `<time datetime="${at.toISOString()}">${recent(at) ? shortDayName(at) + '.' : germanDate(at)} ${clockHM.format(at)}</time><b>${esc(who || '?')}</b><span>${esc(what)}${detail ? ` <small>· ${esc(detail)}</small>` : ''}</span>`;
        return li;
      })
    );
    msg.textContent = lines.length
      ? `Aus dem Speicherverlauf, bis ${HISTORY_DAYS} Tage vor dem Tag.` +
        (commits.length >= 100 ? ' Nur die letzten 100 Speicherungen.' : '')
      : `Keine Änderungen für diesen Tag in den ${HISTORY_DAYS} Tagen davor.`;
  } catch (e) {
    msg.textContent = notSaved(e, 'Verlauf nicht geladen');
  }
}
$('list').addEventListener('click', e => {
  const b = e.target.closest('[data-day-history]');
  if (b) openDayHistory(b.closest('.day').dataset.date);
});
