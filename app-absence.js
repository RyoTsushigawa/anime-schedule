// Main page, part 8: delays (Verspätung) and absences (Abwesend).
const DELAY_REASONS = [
  'Verzögerungen im Betriebsablauf',
  'Verspätung eines vorausfahrenden Zuschauers',
  'Reparatur am Gaming-Stuhl',
  'Personen im Gleis (Küche)',
  'Warten auf Anschlussreisende',
  'Technische Störung am Monitor',
  'Signalstörung im WLAN',
  'Kurzfristiger Personalausfall',
  'Unwetter: Pizza noch im Ofen',
  'Notarzteinsatz am Snackregal',
  'Weichenstörung in der Mikrowelle',
  'Polizeieinsatz: Maus vermisst',
  'Bauarbeiten am Discord-Server',
  'Tiere auf der Strecke (Katze auf der Tastatur)',
  'Hohes Reiseaufkommen im Bad',
  'Geänderte Wagenreihung',
  'Stellwerksstörung am Router',
  'Verspätete Bereitstellung des Zuschauers',
  'Unerwartete Updates (Windows)',
  'Ein Zuschauer steckt noch im Bus fest',
  'Kopfhörer werden noch geladen',
  'Wartung des Snackvorrats',
  'Probleme bei der Parkplatzsuche',
  'Baum in der Internetleitung',
  'Bagger hat das Glasfaserkabel gefunden',
  'Router wird neu gestartet (zum dritten Mal)',
  'Ping-Stau auf der Datenautobahn',
  'Buffering im Gegenverkehr',
  'Paketverlust zwischen Router und PC',
  'WLAN-Signal hängt im Treppenhaus fest',
  'Discord-Update wird installiert',
  'Discord-Stream ruckelt (Pixelbrei)',
  'Streamingdienst verlangt erneut das Passwort',
  'Crunchyroll lädt nur in 240p',
  'Bildschirmfreigabe zeigt nur Schwarz',
  'DNS-Störung im Stellwerk',
  'Downloadgeschwindigkeit auf Bahn-WLAN-Niveau',
  'Techniker ist informiert',
  'Mikrofon steht noch auf stumm',
  'Solutions30 macht 30 Probleme',
  'Eine Isekai-Reise dauert länger als geplant',
  'Ein Truck-kun ist auf der Strecke liegen geblieben',
  'Opening wird noch ein letztes Mal angehört',
  'Filler-Folge im Betriebsablauf',
  'Zoro sucht noch den Weg zum Bahnhof',
  'Ein Charakter hält noch seinen Power-up-Monolog',
  'Flashback auf der Strecke',
  'Tsundere weigert sich zuzugeben, dass sie mitschauen will',
  'Training im Hyperbolischen Zeitraum dauert noch',
  'Ein Zuschauer wurde von einem Stand angegriffen',
  'Beach-Folge: Zuschauer trocknen noch ab',
  'Ein Zuschauer musste erst noch das Manga-Kapitel lesen',
  'Endlose Abspannszene: es kommt bestimmt noch was',
  'Gruppenbild für die Season-Abschluss-Party',
  'Ein Zuschauer ist am Schreibtisch eingeschlafen',
  'Ein Zuschauer schaut noch die Folge von letzter Woche nach',
  'Uneinigkeit über Sub oder Dub',
  'Abstimmung über die Snackauswahl läuft',
  'Zuschauer im Gleisbett des Kühlschranks',
  'Ein Zuschauer sucht noch seine Lieblingsdecke',
  'Verspätete Ankunft aus dem Homeoffice',
  'Ein Zuschauer hat Spoiler gelesen und muss sich erholen',
  'Bereitstellung des Lieferdienstes verzögert sich',
  'Ein Zuschauer ist im Gacha-Spiel hängen geblieben',
  'Haustier fordert Aufmerksamkeit',
  'Zuschauer im falschen Discord-Kanal',
  'Ein Zuschauer muss noch „nur kurz“ etwas erledigen',
  'Escanor'
];
const LINKISH = /https?:|www\.|discord\.gg|\]\(|[a-z0-9-]+\.(com|net|org|de|gg|io|ly|me|xyz|ru|co)\b/i;
const goodReasons = list =>
  Array.isArray(list)
    ? [
        ...new Set(
          list
            .filter(r => typeof r === 'string')
            .map(r => r.trim())
            .filter(r => r && r.length <= 80 && !LINKISH.test(r))
        )
      ].slice(0, 300)
    : [];
const reasonPool = () => (reasonList.length ? reasonList : DELAY_REASONS);
const randomReason = () => {
  const pool = reasonPool();
  return pool[Math.floor(Math.random() * pool.length)];
};
const fillReasons = () => {
  $('delayReason').innerHTML = reasonPool()
    .map(r => html`<option>${r}</option>`)
    .join('');
};
fillReasons();
let delayDay = null;
const hhmmOf = t => clockHM.format(new Date(t));
const delaysOf = date => [...new Map(delays.filter(x => x.day === date).map(x => [x.show, x])).values()];
function openDelay(date, show) {
  const found = lastWeekRender && render(...lastWeekRender, true).find(d => isoDay(d.date) === date);
  if (!found) return;
  const rows = found.rows.filter(r => !r.pause && r.show);
  const keyOf = r => norm(r.show.romaji || r.show.english);
  delayDay = {
    date,
    rows: [...new Map(rows.map(r => [keyOf(r), r])).values()].map(r => ({
      key: keyOf(r),
      title: cardTitle(r.show, r.m),
      at: r.plannedAt ?? r.watchAt,
      now: r.watchAt,
      // the time on screen before any delay (after skips moved it up): the list names that one
      shown: r.watchAt - (r.delay || 0) * 60000
    }))
  };
  delayDay.keyFor = x => {
    if (x.show[0] !== '@') return x.show;
    const at = delayClock(found.date, x.show.slice(1));
    return delayDay.rows.filter(r => r.at >= at).sort((p, q) => p.at - q.at)[0]?.key;
  };
  if (show?.[0] === '@') show = delayDay.keyFor({ show });
  $('delayName').textContent = `Verspätung · ${dayName(found.date)}, ${germanDate(found.date)}`;
  const has = new Map(delaysOf(date).map(x => [delayDay.keyFor(x), x]));
  const from =
    (show && delayDay.rows.find(r => r.key === show)) ||
    delayDay.rows.find(r => r.now > Date.now()) ||
    delayDay.rows[0];
  $('delayFrom').innerHTML = delayDay.rows
    .map(
      r =>
        `<option value="${esc(r.key)}"${r === from ? ' selected' : ''}>ab ${hhmmOf(r.shown)} ${esc(r.title)}${r.shown !== r.at ? ` (Guckplan ${hhmmOf(r.at)})` : ''}${has.get(r.key) ? ` · +${has.get(r.key).minutes}` : ''}</option>`
    )
    .join('');
  $('delayMsg').textContent = delayDay.rows.length ? '' : 'An diesem Tag steht nichts an.';
  // a delay moves the evening for everyone: only for someone signed in (as for the Pinnwand) or an editor
  const signedIn = !askDialogSignIn($('delaySignIn'), signedInDelay);
  $('delaySave').disabled = !delayDay.rows.length || !signedIn;
  fillDelay();
  $('delayDlg').showModal();
}
// not signed in, or the helper refused the sign-in (wrong PIN, account not linked): the sign-in in the dialog,
// as on the Pinnwand; `then` runs once signed in. Returns whether it asked.
function askDialogSignIn(box, then, err = null) {
  if (err ? err.status !== 401 && err.status !== 403 : delaySignedIn()) {
    box.hidden = true;
    return false;
  }
  box.hidden = false;
  box.replaceChildren();
  if (typeof Identity !== 'undefined')
    Identity.askSignIn(
      box,
      () => {
        box.hidden = true;
        then();
      },
      true
    );
  return true;
}
// the delays helper checks the sign-in
const delaySignedIn = () => !!memberLogin();
function signedInDelay() {
  $('delaySave').disabled = !delayDay?.rows.length;
  fillDelay();
}
function fillDelay() {
  const current = (delayDay && delaysOf(delayDay.date).find(x => delayDay.keyFor(x) === $('delayFrom').value)) || null;
  delayDay.current = current;
  const minutes = current?.minutes || 15;
  const chip = $('delayMinutes').querySelector(`[data-min="${minutes}"]`);
  for (const x of $('delayMinutes').querySelectorAll('[data-min]')) x.setAttribute('aria-pressed', String(x === chip));
  $('delayCustom').value = chip ? '' : minutes;
  fillReasons();
  $('delayReason').value = reasonPool().includes(current?.reason) ? current.reason : randomReason();
  $('delayRemove').hidden = !current || !delaySignedIn();
  $('delayList').hidden = !isPlanOwner();
}
for (const id of ['delayReason', 'delayCustom'])
  $(id).addEventListener('keydown', e => {
    if (e.key !== 'Enter' || e.isComposing || $('delaySave').disabled) return;
    e.preventDefault();
    $('delaySave').click();
  });
$('delayFrom').addEventListener('change', fillDelay);
const delayMinutes = () =>
  Number($('delayCustom').value) || Number($('delayMinutes').querySelector('[aria-pressed="true"]')?.dataset.min) || 0;
$('delayMinutes').addEventListener('click', e => {
  const b = e.target.closest('[data-min]');
  if (!b) return;
  for (const x of $('delayMinutes').querySelectorAll('[data-min]')) x.setAttribute('aria-pressed', String(x === b));
  $('delayCustom').value = '';
});
$('delayCustom').addEventListener('input', () => {
  if ($('delayCustom').value)
    for (const x of $('delayMinutes').querySelectorAll('[data-min]')) x.setAttribute('aria-pressed', 'false');
});
$('delayDice').onclick = () => {
  $('delayReason').value = randomReason();
};
$('delayList').onclick = () => {
  $('reasonsText').value = reasonPool().join('\n');
  $('reasonsMsg').textContent = `${reasonPool().length} Gründe, einer pro Zeile.`;
  $('reasonsDlg').showModal();
  $('reasonsText').scrollTop = 0;
  $('reasonsText').setSelectionRange(0, 0);
};
$('reasonsDefault').onclick = () => {
  $('reasonsText').value = DELAY_REASONS.join('\n');
  $('reasonsMsg').textContent = `${DELAY_REASONS.length} Gründe (Standard), noch nicht gespeichert.`;
};
$('reasonsSave').onclick = async () => {
  const lines = $('reasonsText')
    .value.split('\n')
    .map(l => l.trim())
    .filter(Boolean);
  const bad = lines.find(l => l.length > 80 || LINKISH.test(l));
  if (bad) {
    $('reasonsMsg').textContent =
      `„${bad.length > 40 ? bad.slice(0, 40) + '…' : bad}“: ${bad.length > 80 ? 'höchstens 80 Zeichen' : 'keine Links'}.`;
    return;
  }
  const list = [...new Set(lines)];
  if (!list.length || list.length > 300) {
    $('reasonsMsg').textContent = 'Bitte 1 bis 300 Gründe.';
    return;
  }
  $('reasonsMsg').textContent = 'Speichert…';
  $('reasonsSave').disabled = true;
  try {
    await saveMoves(moves, d => d, list);
    $('reasonsDlg').close();
    const picked = $('delayReason').value;
    fillReasons();
    $('delayReason').value = reasonPool().includes(picked) ? picked : randomReason();
    $('delayMsg').textContent = `Liste gespeichert: ${list.length} Gründe.`;
  } catch (e) {
    $('reasonsMsg').textContent = notSaved(e);
  } finally {
    $('reasonsSave').disabled = false;
  }
};
// who saves a Verspätung or absence: the helper has the votes helper check this sign-in
const delaySigner = () => {
  const login = memberLogin() || {};
  const by = login['X-Person'] || (typeof Identity !== 'undefined' && Identity.myPeople()[0]) || discordLogin()?.person;
  return { headers: memberHeaders(), by };
};
async function postDelay(op) {
  const signer = delaySigner();
  if (signer.by) op = { ...op, by: signer.by };
  const send = async () => {
    for (let attempt = 0; ; attempt++) {
      const response = await fetch(delaysUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...signer.headers },
        body: JSON.stringify(op)
      });
      if (response.status !== 409 || attempt >= 3) return response;
      await new Promise(resolve => setTimeout(resolve, 500 * (attempt + 1)));
    }
  };
  let res;
  try {
    res = await send();
  } catch {
    await new Promise(r => setTimeout(r, 1500));
    try {
      res = await send();
    } catch {
      throw new Error(
        'der Speicherdienst (workers.dev) ist nicht erreichbar. Blockt ein Adblocker oder das Netzwerk ihn?'
      );
    }
  }
  const body = await res.json().catch(() => ({}));
  if (!res.ok)
    throw Object.assign(new Error(body.error || `der Speicherdienst hat es abgelehnt (Fehler ${res.status})`), {
      status: res.status
    });
  moves = body.moves || moves;
  if (Array.isArray(body.moves)) movesBase = body.moves;
  delays = body.delays || [];
  if (Array.isArray(body.moves)) {
    // the whole saved file
    absentDays = Array.isArray(body.absent) ? body.absent : [];
    absentRules = goodRules(body.absentRules);
    absentShows = goodShowAbsences(body.absentShows);
  }
  if (body.reasons) reasonList = goodReasons(body.reasons);
  movesSeen = movesStamp();
  keepOwnSave(body);
  return body;
}
async function changeDelays(day, show, add, oldShow = show) {
  const mine = x => x.day === day && (x.show === show || x.show === oldShow);
  const old = delays.filter(mine);
  if (!delaysUrl) throw new Error('Speichern für alle ist noch nicht eingerichtet');
  if (add) await postDelay({ add });
  for (const x of old) await postDelay({ remove: x.id });
}
async function undoDelay() {
  const { day, show, add } = delayUndo;
  try {
    await changeDelays(day, show, add);
    notice('Verspätung wieder da.');
    if (lastWeekRender) render(...lastWeekRender);
  } catch (e) {
    notice(`Nicht rückgängig gemacht: ${e.message}`);
  }
}
async function storeDelay(add, done, undo = null) {
  if ($('delayDlg').saveToken || !delaySignedIn()) return;
  const editor = beginEditorSave('delayDlg', 'delayMsg');
  $('delayMsg').textContent = 'Speichert…';
  $('delaySave').disabled = $('delayRemove').disabled = true;
  try {
    await changeDelays(delayDay.date, $('delayFrom').value, add, delayDay.current?.show);
    if (editor.active()) $('delayDlg').close();
    notice(`${done} Alle sehen es in etwa einer Minute.`, !!undo);
    delayUndo = undo;
    if (lastWeekRender) render(...lastWeekRender);
  } catch (e) {
    editor.failed(e);
    askDialogSignIn($('delaySignIn'), signedInDelay, e);
  } finally {
    editor.finish();
  }
}
$('delaySave').onclick = () => {
  const minutes = Math.round(delayMinutes());
  if (!Number.isSafeInteger(minutes) || minutes < 1 || minutes > 99999) {
    $('delayMsg').textContent = 'Bitte 1 bis 99999 Minuten eingeben.';
    return;
  }
  const from = delayDay.rows.find(r => r.key === $('delayFrom').value);
  if (!from) return;
  const reason = reasonPool().includes($('delayReason').value) ? $('delayReason').value : randomReason();
  const id = Math.random().toString(36).slice(2, 10);
  storeDelay(
    { id, day: delayDay.date, show: from.key, at: hhmmOf(from.at), title: from.title, minutes, reason },
    `${delayDay.current ? 'Verspätung geändert: ' : ''}+${minutes} Min. ab ${from.title}.`
  );
};
$('delayRemove').onclick = () => {
  const removed = delayDay.current;
  storeDelay(null, 'Verspätung entfernt.', removed && { day: delayDay.date, show: removed.show, add: removed });
};
$('list').addEventListener('click', e => {
  const b = e.target.closest('[data-day-delay]');
  if (b) openDelay(b.closest('.day').dataset.date);
  const edit = e.target.closest('[data-delay-edit]');
  if (edit) openDelay(edit.closest('.day').dataset.date, edit.dataset.delayEdit);
});
// Abwesenheiten: two tabs. "Kalender" is a month calendar (top bar button, or any day's "Abwesend") for one day
// or a range, the whole day or only "ab"/"bis" a time. "Wiederkehrend" sets up weekly absences: who, which
// weekdays, the kind, from when and (if at all) until when. Those are saved as rules (absentRules, see
// app-moves.js) with no end needed; a single day of a rule can still be changed in the calendar, which saves
// it as an exception of the rule. Shows with too few people left are skipped on the schedule and in Discord.
const awayCal = {
  month: null,
  start: null,
  end: null,
  mode: 'day',
  tab: 'calendar',
  allOnce: false,
  extra: [],
  who: ''
};
const awayRep = { people: [], weekdays: [], mode: 'day', edit: null };
const AWAY_SHOWN = 4,
  AWAY_AHEAD = 400;
const MONTHS = [
  'Januar',
  'Februar',
  'März',
  'April',
  'Mai',
  'Juni',
  'Juli',
  'August',
  'September',
  'Oktober',
  'November',
  'Dezember'
];
const AWAY_WEEKDAYS = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
const allPeople = () => {
  const fromPlan = lastWeekRender ? [...new Set([...lastWeekRender[2].values()].flatMap(s => s.people))] : [];
  return fromPlan.length ? fromPlan : [...$('soloPerson').options].map(o => o.value);
};
const activePlanPeople = () => {
  const sheets = lastWeekRender ? [...new Set([...lastWeekRender[2].values()].filter(Boolean))] : [];
  const active = [
    ...new Set(
      sheets.flatMap(s => (s.people || []).filter(p => (typeof picks === 'function' ? picks(s, p).size > 0 : true)))
    )
  ];
  return active.length ? active : allPeople();
};
const dayOf = iso => new Date(iso + 'T12:00:00');
const addDay = (iso, n) => {
  const d = dayOf(iso);
  d.setDate(d.getDate() + n);
  return isoDay(d);
};
const shortDate = iso => `${shortDayName(dayOf(iso))} ${germanDate(dayOf(iso))}`;
const weekdayOf = ruleWeekday; // 0 = Monday
const plain = ({ rule, ...x }) => x;
function selectedDays() {
  if (!awayCal.start) return [];
  const days = [];
  for (let d = awayCal.start; d <= (awayCal.end || awayCal.start) && days.length < 92; d = addDay(d, 1)) days.push(d);
  return days;
}
// Rules in one fixed shape, so the site and the save service can compare them
function canonRule(r) {
  const skip = [...new Set(r.skip || [])]
    .filter(d => d >= addDay(isoDay(new Date()), -2) && ruleCovers({ ...r, skip: [] }, d))
    .sort();
  return {
    id: r.id,
    person: r.person,
    weekdays: [...new Set(r.weekdays)].sort(),
    start: r.start,
    ...(r.end && { end: r.end }),
    ...ruleKind(r),
    ...(skip.length && { skip })
  };
}
// the save service drops what's over a little earlier or later than the site: only compare from today on
const rulesFromToday = list =>
  JSON.stringify(
    goodRules(list)
      .map(canonRule)
      .filter(r => !r.end || r.end >= isoDay(new Date()))
      .map(r => ({ ...r, skip: (r.skip || []).filter(d => d >= isoDay(new Date())) }))
  );
const newRuleId = () => Math.random().toString(36).slice(2, 10).padEnd(8, '0');
// The absences (single days, including occurrences of rules) with the people in `on` set on `days`, the rest left as
// they are. Whole day: replaces their "ab"/"bis"/"spontan da" there; people in `off` lose their whole day.
function withAway(list, days, on, mode, time, off = [], reason = '') {
  const kept = list.flatMap(x => {
    if (!days.includes(x.day)) return [x];
    const timed = x.from || x.until || x.maybe;
    const people = (x.people || []).filter(p => !on.includes(p) && (mode !== 'day' || timed || !off.includes(p)));
    return people.length ? [{ ...x, people }] : [];
  });
  const added = !on.length
    ? []
    : days.map(day => ({
        ...(mode === 'day' ? { day, people: on } : { day, people: on, [mode]: time }),
        ...(reason && { reason })
      }));
  return kept.concat(added).sort((a, b) => a.day.localeCompare(b.day));
}
// What `days` should look like (wanted, single days) → saved single days and rules: a day a rule still gives
// stays the rule's (an old exception there goes), a day it no longer gives becomes an exception of the rule.
function splitAway(wanted, days) {
  const want = wanted.filter(x => days.includes(x.day)).map(x => ({ ...plain(x), people: [...x.people] }));
  const rules = absentRules.map(r => ({ ...r, skip: [...(r.skip || [])] }));
  for (const r of rules)
    for (const d of days) {
      if (!ruleCovers(r, d)) continue;
      const hit = want.find(x => x.day === d && x.people.includes(r.person) && awayLabel(x) === awayLabel(ruleKind(r)));
      if (hit) {
        hit.people = hit.people.filter(p => p !== r.person);
        r.skip = r.skip.filter(s => s !== d);
      } else if (!r.skip.includes(d)) r.skip.push(d);
    }
  return {
    days: absentDays
      .filter(x => !days.includes(x.day))
      .concat(want.filter(x => x.people.length))
      .sort((a, b) => a.day.localeCompare(b.day)),
    rules: rules.map(canonRule)
  };
}
// an optional reason, typed freely: one short line, no links (the helper checks the same: v21)
const cleanReason = v =>
  String(v || '')
    .replace(/[<>]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 60);
const hasLink = v =>
  /https?:|www\.|discord\.gg|\]\(|[a-z0-9-]+\.(com|net|org|de|gg|io|ly|me|xyz|ru|co)\b|@(everyone|here)/i.test(v);
function withoutRun(list, run, days) {
  return list.flatMap(x => {
    if (!days.includes(x.day) || awayCond(x) !== run.cond) return [x];
    const who = run.people || [run.p];
    const people = (x.people || []).filter(p => !who.includes(p));
    return people.length ? [{ ...x, people }] : [];
  });
}
// Saved single days, grouped for the lists: a weekly series (from before rules: the same person, kind and
// weekday every 7 days, at least 3 times, not just the inside of one long stretch); the rest single days or ranges.
function awayRuns() {
  const groups = new Map();
  for (const x of absentDays)
    for (const p of x.people || []) {
      const key = JSON.stringify([p, awayCond(x)]);
      if (!groups.has(key)) groups.set(key, new Set());
      groups.get(key).add(x.day);
    }
  const runs = [];
  for (const [key, set] of groups) {
    const [p, cond] = JSON.parse(key),
      dates = [...set].sort(),
      has = new Set(dates),
      used = new Set();
    const stretch = new Map();
    dates.forEach((d, i) => stretch.set(d, i && addDay(dates[i - 1], 1) === d ? stretch.get(dates[i - 1]) : d));
    for (const d of dates) {
      if (used.has(d)) continue;
      const chain = [d];
      while (has.has(addDay(chain.at(-1), 7)) && !used.has(addDay(chain.at(-1), 7)))
        chain.push(addDay(chain.at(-1), 7));
      if (chain.length >= 3 && new Set(chain.map(c => stretch.get(c))).size > 1) {
        chain.forEach(c => used.add(c));
        runs.push({ p, cond, weekly: true, weekday: weekdayOf(d), days: chain, from: chain[0], to: chain.at(-1) });
      }
    }
    for (const d of dates) {
      if (used.has(d)) continue;
      const prev = runs.at(-1);
      if (prev && !prev.weekly && prev.p === p && prev.cond === cond && addDay(prev.to, 1) === d) {
        prev.to = d;
        prev.days.push(d);
      } else runs.push({ p, cond, days: [d], from: d, to: d });
    }
  }
  // what's left from today on (past days stay saved, but aren't offered for editing)
  const today = isoDay(new Date());
  return runs
    .map(r => {
      const days = r.days.filter(d => d >= today);
      return days.length ? { ...r, days, from: days[0], to: days.at(-1) } : null;
    })
    .filter(Boolean)
    .sort((a, b) => a.from.localeCompare(b.from) || a.p.localeCompare(b.p));
}
// the same days and kind for several people: one row
function mergedRuns(weekly) {
  const out = [];
  for (const r of awayRuns().filter(r => !!r.weekly === weekly)) {
    const same = out.find(x => x.cond === r.cond && x.days.join() === r.days.join());
    if (same) same.people.push(r.p);
    else out.push({ ...r, people: [r.p] });
  }
  return out;
}
// Rules for the list: one row for people with the same weekdays, kind and dates
function ruleGroups() {
  const out = [];
  for (const r of absentRules) {
    const key = JSON.stringify([r.weekdays, awayLabel(ruleKind(r)), r.start, r.end || '']);
    const same = out.find(g => g.key === key);
    if (same) {
      same.people.push(r.person);
      same.ids.push(r.id);
    } else
      out.push({
        key,
        ids: [r.id],
        people: [r.person],
        weekdays: r.weekdays,
        cond: awayLabel(ruleKind(r)),
        start: r.start,
        end: r.end || ''
      });
  }
  return out.sort((a, b) => a.weekdays[0] - b.weekdays[0] || a.people[0].localeCompare(b.people[0]));
}
function showAwayTab(tab) {
  awayCal.tab = ['recurring', 'week'].includes(tab) ? tab : 'calendar';
  for (const [id, name] of [
    ['Calendar', 'calendar'],
    ['Recurring', 'recurring'],
    ['Week', 'week']
  ]) {
    $('away' + id + 'Panel').hidden = awayCal.tab !== name;
    $('awayTab' + id).setAttribute('aria-selected', String(awayCal.tab === name));
  }
  $('awayWho').hidden = awayCal.tab === 'week';
  $('awayMsg').textContent = '';
  if (awayCal.tab === 'calendar') drawAway();
  else if (awayCal.tab === 'recurring') drawRepeat();
  else drawAwayWeek();
}
// N38: the whole group's week at a glance: who is there, away all day, only partly (ab/bis) or spontan da
// Schichtplan: the bot enters the late days of someone's work plan with this reason (bot/features/shift-plan.js),
// marked in the week table so nobody wonders why they're there (or removes them by mistake)
const fromShift = x => x.reason === 'Schichtplan';
function drawAwayWeek() {
  closeWeekMenu();
  const monday = isoDay(weekStart(awayCal.weekOffset || 0));
  const days = Array.from({ length: 7 }, (_, i) => addDay(monday, i)),
    today = isoDay(new Date());
  $('awayWeekTitle').textContent = `${shortDate(days[0])} – ${shortDate(days[6])}`;
  if ($('awayWeekToday')) $('awayWeekToday').disabled = (awayCal.weekOffset || 0) === 0;
  const people = [
    ...new Set([
      ...activePlanPeople(),
      ...days.flatMap(d => [
        ...absencesForDay(d).flatMap(x => x.people || []),
        ...showAbsencesFor(d).map(x => x.person)
      ])
    ])
  ];
  const mine = typeof ownPerson === 'function' && people.includes(ownPerson()) ? ownPerson() : '';
  const cell = (p, d) => {
    const x = absencesForDay(d).find(e => e.people?.includes(p));
    const rec = x?.rule ? ' (wiederkehrend)' : '';
    const why = x?.reason ? ` · ${x.reason}` : '';
    if (!x) {
      const shows = showAbsencesFor(d).filter(e => e.person === p);
      if (shows.length) return `<td class="aw-part aw-shows" title="${esc(showAwayLine(d, p))}">Folgen</td>`;
      return '<td class="aw-free" title="da"></td>';
    }
    if (x.maybe) return `<td class="aw-maybe" title="${esc(`spontan da${why}${rec}`)}">?</td>`;
    if (x.from) return `<td class="aw-part" title="${esc(`ab ${x.from} weg${why}${rec}`)}">weg ab ${x.from}</td>`;
    if (x.until)
      return fromShift(x)
        ? `<td class="aw-part aw-shift" title="${esc(`erst ab ${x.until} da · aus dem Schichtplan`)}">da ab ${esc(x.until)}<small>Schicht</small></td>`
        : `<td class="aw-part" title="${esc(`erst ab ${x.until} da${why}${rec}`)}">da ab ${esc(x.until)}</td>`;
    return `<td class="aw-off" title="${esc(`ganzer Tag weg${why}${rec}`)}">✕</td>`;
  };
  const dayHead = d => {
    const inner = `${esc(AWAY_WEEKDAYS[weekdayOf(d)])}<small>${dayOf(d).getDate()}.</small>`;
    return d >= today
      ? `<button type="button" class="aw-day-jump" data-aw-jump="${d}" title="${esc(shortDate(d))} im Kalender öffnen">${inner}</button>`
      : inner;
  };
  $('awayWeek').innerHTML =
    `<thead><tr><th></th>${days.map(d => `<th${d === today ? ' class="aw-today"' : ''}>${dayHead(d)}</th>`).join('')}</tr></thead>` +
    `<tbody>${people
      .map(
        p =>
          `<tr${p === mine ? ' class="aw-mine"' : ''}><th><span class="away-who" data-css="${personStyle(p)}">${esc(p)}</span></th>${days
            .map(d => {
              const html = cell(p, d);
              // your own row: a tap opens the day's menu; past days, the shift plan's and "Folgen" days stay as they are
              return p === mine && d >= today && !/aw-shift|aw-shows/.test(html)
                ? html.replace('<td ', `<td data-aw-tap="${d}" tabindex="0" role="button" `)
                : html;
            })
            .join('')}</tr>`
      )
      .join('')}</tbody>`;
  $('awayWeekTip').hidden = !mine;
}
function openAway(date) {
  const today = isoDay(new Date());
  const pick = date && date >= today ? date : null;
  awayCal.month = (pick || today).slice(0, 7);
  awayCal.start = pick;
  awayCal.end = null;
  awayCal.mode = 'day';
  awayCal.allOnce = false;
  awayCal.extra = [];
  awayCal.otherTime = false;
  awayPreviewKeep.clear();
  awayAlt = null;
  $('awayReason').value = '';
  // U: nobody is chosen at the start: who is away is picked by hand every time
  awayCal.me = null;
  resetRepeat();
  drawAwayWho();
  showAwayTab('calendar');
  askDialogSignIn($('awaySignIn'), () => ($('awayMsg').textContent = ''));
  $('awayDlg').showModal();
}
// A skipped rule occurrence is an exception, not an additional absence.
const awayExceptions = iso => absentRules.filter(r => r.skip?.includes(iso) && ruleCovers(r, iso));
const exceptionText = r => 'Ausnahme: ' + awayLabel(ruleKind(r)) + ' ausgesetzt';
function drawAway() {
  setTimeout(refreshAffected);
  const today = isoDay(new Date());
  const [y, m] = awayCal.month.split('-').map(Number);
  const length = new Date(y, m, 0).getDate();
  // in the current month the grid starts with this week: past weeks can't be changed anyway
  const thisMonth = awayCal.month === today.slice(0, 7);
  const startDay = thisMonth ? Math.max(1, Number(today.slice(8)) - ((new Date().getDay() + 6) % 7)) : 1;
  const lead = (new Date(y, m - 1, startDay).getDay() + 6) % 7;
  $('awayMonth').textContent = `${MONTHS[m - 1]} ${y}`;
  $('awayPrev').disabled = awayCal.month <= today.slice(0, 7);
  $('awayToday').disabled = awayCal.month === today.slice(0, 7);
  const chosen = selectedDays();
  const sel = new Set(chosen);
  $('awayHint').textContent = !awayCal.start
    ? ''
    : awayCal.end
      ? `${chosen.length} Tage ausgewählt.`
      : 'Für einen Zeitraum noch den letzten Tag antippen.';
  const hasShows = iso => showAbsencesFor(iso).length > 0;
  const dotOrder = activePlanPeople(),
    placeOf = p => {
      const n = dotOrder.indexOf(p);
      return n < 0 ? dotOrder.length : n;
    };
  const cells = AWAY_WEEKDAYS.map(d => `<span class="away-wd">${d}</span>`);
  for (let i = 0; i < lead; i++) cells.push('<span class="away-empty" aria-hidden="true"></span>');
  for (let n = startDay; n <= length; n++) {
    const iso = `${awayCal.month}-${String(n).padStart(2, '0')}`;
    const entries = absencesForDay(iso);
    const exceptions = awayExceptions(iso);
    const dotFilter = p => (awayCal.who ? (p === awayCal.who ? ' match' : ' dim') : '');
    // each person keeps the same place in every day (the Guckplan's order), so a pattern reads like a column;
    // what a weekly rule gives is fainter than a one-off
    const dots = [
      ...entries.flatMap(x =>
        (x.people || []).map(p => ({
          p,
          html: `<i data-css="${personStyle(p)}" title="${esc(p)} ${awayLabel(x)}${x.reason ? ` (${esc(x.reason)})` : ''}${x.rule ? ' (wiederkehrend)' : ''}" class="${x.maybe ? 'maybe' : x.from || x.until ? 'part' : ''}${x.rule ? ' rec' : ''}${dotFilter(p)}"></i>`
        }))
      ),
      ...exceptions.map(r => ({
        p: r.person,
        html: `<i data-css="${personStyle(r.person)}" title="${esc(r.person + ' · ' + exceptionText(r))}" class="exception${dotFilter(r.person)}"></i>`
      })),
      ...[...new Set(showAbsencesFor(iso).map(x => x.person))].map(p => ({
        p,
        html: `<i data-css="${personStyle(p)}" title="${esc(p)} nur bei einzelnen Folgen" class="part${dotFilter(p)}"></i>`
      }))
    ]
      .sort((a, b) => placeOf(a.p) - placeOf(b.p) || a.p.localeCompare(b.p, 'de'))
      .map(d => d.html)
      .join('');
    cells.push(
      `<button type="button" class="away-day${iso === today ? ' today' : ''}${sel.has(iso) ? ' sel' : ''}${entries.length || hasShows(iso) ? ' has-entries' : ''}${exceptions.length ? ' has-exception' : ''}" data-away-day="${iso}"${iso < today ? ' disabled' : ''}${iso === today ? ' aria-current="date"' : ''} aria-pressed="${sel.has(iso)}" aria-label="${esc(shortDate(iso))}${entries.length ? ': ' + esc(awayText(iso).join(', ')) : ''}${exceptions.length ? ' · ' + esc(exceptions.map(r => r.person + ' ' + exceptionText(r)).join(', ')) : ''}"><b>${n}</b><span class="away-dots">${dots}</span></button>`
    );
  }
  $('awayGrid').innerHTML = cells.join('');
  drawAwayEditor();
  drawAwayList();
}
const modeButtons = (box, current) => {
  for (const b of box.querySelectorAll('[data-mode]'))
    b.setAttribute('aria-pressed', String(b.dataset.mode === current));
};
function drawAwayDayDetails(days) {
  const box = $('awayDayDetails');
  if (!box) return;
  if (days.length !== 1) {
    box.hidden = true;
    box.innerHTML = '';
    return;
  }
  const iso = days[0];
  const rows = [],
    runs = mergedRuns(false);
  for (const x of absencesForDay(iso)) {
    for (const p of x.people || []) {
      const parts = [awayLabel(x)];
      if (x.reason) parts.push(x.reason);
      if (x.rule) parts.push('wiederkehrend');
      const tip = x.rule ? 'Nur für diesen Tag austragen (Ausnahme)' : 'Für diesen Tag entfernen';
      // part of several days in a row (a holiday): the pencil changes all of them at once
      const run = x.rule
        ? null
        : runs.find(r => (r.people || [r.p]).includes(p) && r.days.includes(iso) && r.days.length > 1);
      const pen = run
        ? `<button type="button" class="pill away-day-clear" data-away-edit="${esc(JSON.stringify(run))}" title="Ganzen Zeitraum ändern: ${esc(shortDate(run.from))} – ${esc(shortDate(run.to))}" aria-label="Ganzen Zeitraum ändern: ${esc(p)}">${pencil}</button>`
        : '';
      rows.push(
        `<li><span class="away-who" data-css="${personStyle(p)}">${esc(p)}</span><span class="away-what">${esc(parts.join(' · '))}</span>${pen}<button type="button" class="pill away-day-clear" data-away-day-clear="${esc(JSON.stringify({ day: iso, person: p }))}" title="${tip}" aria-label="${esc(tip)}: ${esc(p)}">✕</button></li>`
      );
    }
  }
  for (const r of awayExceptions(iso)) {
    rows.push(
      `<li class="away-exception-detail"><span class="away-who" data-css="${personStyle(r.person)}">${esc(r.person)}</span><span class="away-what">${esc(exceptionText(r))}</span></li>`
    );
  }
  const showPeople = [...new Set(showAbsencesFor(iso).map(x => x.person))];
  for (const p of showPeople) {
    const tip = 'Für diesen Tag wieder bei allen Folgen dabei';
    rows.push(
      `<li><span class="away-who" data-css="${personStyle(p)}">${esc(p)}</span><span class="away-what">${esc(showAwayLine(iso, p))}</span><button type="button" class="pill away-day-clear" data-away-shows-remove="${esc(JSON.stringify({ day: iso, person: p }))}" title="${tip}" aria-label="${esc(tip)}: ${esc(p)}">✕</button></li>`
    );
  }
  box.innerHTML = rows.join('');
  box.hidden = !rows.length;
}
function drawAwayEditor() {
  const days = selectedDays();
  $('awayEditor').hidden = !days.length;
  if (!days.length) return;
  $('awayRange').textContent =
    days.length > 1 ? `${shortDate(days[0])} – ${shortDate(days.at(-1))}` : shortDate(days[0]);
  drawAwayDayDetails(days);
  if (awayCal.mode === 'shows' && days.length !== 1) awayCal.mode = 'day';
  // "Nur Folgen" works for one day: with several it stays in place, greyed, and says why
  const showsMode = $('awayMode').querySelector('[data-mode="shows"]');
  showsMode.disabled = days.length > 1;
  showsMode.hidden = !days.length;
  showsMode.title =
    days.length > 1 ? 'Nur Folgen geht nur für einen Tag' : 'Nur bei bestimmten Folgen dieses Tages nicht dabei';
  modeButtons($('awayMode'), awayCal.mode);
  const timed = awayCal.mode === 'from' || awayCal.mode === 'until';
  drawAwayEps(days, timed);
  $('awayReasons').innerHTML = AWAY_REASONS.map(
    r => `<button type="button" class="pill" data-away-reason="${esc(r)}">${esc(r)}</button>`
  ).join('');
  // "Jede Woche": one day becomes a weekly rule from that day on (ganzer Tag, früher weg, komme später, spontan da)
  $('awayWeeklyBox').hidden = days.length !== 1 || awayCal.mode === 'shows';
  if ($('awayWeeklyBox').hidden) $('awayWeekly').checked = false;
  $('awayWeeklyText').textContent = `Jede Woche (${AWAY_WEEKDAY_NAMES[weekdayOf(days[0])]})`;
  drawAwaySaveLabel();
  // whole day: pressed = away on every chosen day, "mixed" = on some (left alone unless clicked)
  const markedOnDays = days.flatMap(d => [
    ...absencesForDay(d).flatMap(x => x.people || []),
    ...showAbsencesFor(d).map(x => x.person)
  ]);
  $('awayPeople').innerHTML = [...new Set([...activePlanPeople(), ...awayCal.extra, ...markedOnDays])]
    .map(p => {
      const on = awayCal.mode === 'day' ? days.filter(d => absentOn(d).includes(p)).length : 0;
      const state = on === days.length && on ? 'true' : on ? 'mixed' : p === awayCal.me ? 'true' : 'false';
      return `<button type="button" class="pill" data-away="${esc(p)}" data-away-original="${on === days.length && on ? 'true' : 'false'}" aria-pressed="${state}" data-css="${personStyle(p)}">${esc(p)}</button>`;
    })
    .join('');
  drawAwayShows(days[0]);
  markAwayWho();
}
// phones: reason and "Jede Woche" only once someone is chosen (style.css)
const markAwayWho = () =>
  $('awayEditor').classList.toggle('no-who', !$('awayPeople').querySelector('[data-away][aria-pressed="true"]'));
// Früher weg / Komme später: the day's episodes to pick instead of typing a time ("andere Zeit" shows the field)
const AWAY_REASONS = ['Arbeit', 'Unterwegs', 'Familie', 'Krank', 'Urlaub'];
const AWAY_WEEKDAY_NAMES = ['Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag', 'Sonntag'];
function drawAwayEps(days, timed) {
  const box = $('awayEps');
  let eps = [];
  if (timed && days.length === 1)
    try {
      eps = dayShows(days[0])
        .filter(s => /^\d\d:\d\d$/.test(s.time))
        .sort((a, b) => a.time.localeCompare(b.time));
    } catch {}
  const other = !!awayCal.otherTime;
  // a time that is no episode's start is cleared while the episodes are shown: one is picked, or "andere Zeit"
  if (eps.length && !other && !eps.some(s => s.time === $('awayClock').value)) $('awayClock').value = '';
  const clock = $('awayClock').value;
  box.hidden = !eps.length;
  $('awayTime').hidden = !timed || (eps.length > 0 && !other);
  if (!eps.length) return;
  box.innerHTML =
    `<p>${awayCal.mode === 'until' ? 'Ab welcher Folge bist du da?' : 'Ab welcher Folge bist du weg?'}</p>` +
    eps
      .map(
        s =>
          `<button type="button" class="pill" data-away-ep="${esc(s.time)}" aria-pressed="${!other && s.time === clock}" title="${esc(s.title)}"><b>${esc(s.time)}</b> ${esc(shortShow(s.title))}</button>`
      )
      .join('') +
    `<button type="button" class="pill away-ep-other" data-away-ep="" aria-pressed="${!!other}">andere Zeit</button>`;
}
function drawAwaySaveLabel() {
  const clock = clockOf($('awayClock').value);
  $('awaySave').textContent =
    awayCal.mode === 'from' && clock
      ? `Speichern: weg ab ${clock}`
      : awayCal.mode === 'until' && clock
        ? `Speichern: da ab ${clock}`
        : 'Speichern';
}
// "Nur Folgen": the day's shows (from the shown week) to pick; pressed = already away for it (first chosen person)
function dayShows(iso) {
  const found = lastWeekRender && render(...lastWeekRender, true).find(d => isoDay(d.date) === iso);
  const seen = new Set();
  return (found?.rows || [])
    .filter(r => r.show && !r.slot?.alone)
    .map(r => ({
      show: norm(r.show.romaji || r.show.english),
      title: r.show.english || r.show.romaji,
      who: r.who || [],
      time: r.slot?.time || ''
    }))
    .filter(s => !seen.has(s.show) && seen.add(s.show));
}
// "nicht bei …", or "nur bei …" when the shows they're there for are the shorter list (as "Nur dabei bei" was meant)
function showAwayLine(day, person) {
  const missed = showAbsencesFor(day).filter(x => x.person === person);
  let theirs = [];
  try {
    theirs = dayShows(day).filter(s => s.who.includes(person));
  } catch {}
  const present = theirs.filter(s => !missed.some(m => m.show === s.show));
  const names = list => list.map(s => shortShow(s.title || s.show)).join(', ');
  return theirs.length && present.length && present.length < missed.length
    ? `nur bei ${names(present)}`
    : `nicht bei ${names(missed)}`;
}
function drawAwayShows(iso) {
  const box = $('awayShows');
  box.hidden = awayCal.mode !== 'shows';
  if (box.hidden) return;
  // only the shows the chosen people watch (all, while nobody is chosen); ticks survive a redraw
  const chosen = [...$('awayPeople').querySelectorAll('[data-away][aria-pressed="true"]')].map(b => b.dataset.away);
  // in the evening's order, with their time in front, like the episodes of "Früher weg"
  const shows = dayShows(iso)
    .filter(s => !chosen.length || s.who.some(p => chosen.includes(p)))
    .sort((a, b) => (clockMinutes(a.time) ?? 9999) - (clockMinutes(b.time) ?? 9999));
  const ticked = new Set(
    [...box.querySelectorAll('[data-away-show][aria-pressed="true"]')].map(b => b.dataset.awayShow)
  );
  // "Nicht dabei bei" ticks the missed shows, "Nur dabei bei" the ones they're there for (the rest is missed)
  const only = awayCal.showsOnly === true,
    same = box.dataset.day === iso && box.dataset.who === chosen.join('|') && box.dataset.only === String(only);
  const away = new Set(
    showAbsencesFor(iso)
      .filter(x => x.person === chosen[0])
      .map(x => x.show)
  );
  const pressed = same
    ? ticked
    : new Set(shows.filter(s => (only ? away.size && !away.has(s.show) : away.has(s.show))).map(s => s.show));
  Object.assign(box.dataset, { day: iso, who: chosen.join('|'), only: String(only) });
  box.innerHTML =
    `<div class="segmented soft away-shows-kind" role="group" aria-label="Art"><button type="button" data-shows-kind="not" aria-pressed="${!only}">Nicht dabei bei</button><button type="button" data-shows-kind="only" aria-pressed="${only}">Nur dabei bei</button></div>` +
    (shows.length
      ? `<p>${only ? 'Bei welchen Folgen dabei?' : 'Bei welchen Folgen nicht dabei?'}</p>` +
        shows
          .map(
            s =>
              `<button type="button" class="pill" data-away-show="${esc(s.show)}" data-title="${esc(s.title)}" title="${esc(s.title)}" aria-pressed="${pressed.has(s.show)}">${s.time ? `<b>${esc(s.time)}</b> ` : ''}${esc(shortShow(s.title))}</button>`
          )
          .join('')
      : `<span class="muted">${chosen.length ? 'An diesem Tag schauen sie keine Folge.' : 'Die Folgen eines Tages lassen sich wählen, wenn seine Woche im Zeitplan offen ist.'}</span>`);
}
const pencil =
  '<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16v4zM14 6l4 4" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>';
const awayRow = (who, label, edit, remove, action) =>
  `<li><span class="away-whos">${who.map(p => `<span class="away-who" data-css="${personStyle(p)}">${esc(p)}</span>`).join('')}</span><span class="away-what">${esc(label)}</span><span class="away-entry-actions"><button type="button" class="pill" ${edit} aria-label="Bearbeiten: ${esc(who.join(', '))}, ${esc(label)}" title="Bearbeiten">${pencil}</button><button type="button" class="pill" ${remove} aria-label="${action}: ${esc(who.join(', '))}, ${esc(label)}" title="${action}">✕</button></span></li>`;
const runRow = (r, label) => {
  const payload = esc(JSON.stringify(r));
  return awayRow(
    r.people || [r.p],
    label,
    `data-away-edit="${payload}"`,
    `data-away-remove="${payload}"`,
    r.weekly ? 'Wiederholung entfernen' : 'Eintrag entfernen'
  );
};
// U29: the lists show everyone or one person (the calendar dots stay complete)
const shownFor = people => !awayCal.who || people.includes(awayCal.who);
function drawAwayWho() {
  const names = [
    ...new Set([
      ...activePlanPeople(),
      ...absentDays.flatMap(x => x.people || []),
      ...absentRules.map(r => r.person),
      ...absentShows.map(x => x.person)
    ])
  ].sort((a, b) => a.localeCompare(b, 'de'));
  if (awayCal.who && !names.includes(awayCal.who)) awayCal.who = '';
  // phones: tabs and filter share a row, so the first choice is short there
  $('awayWho').replaceChildren(
    new Option(matchMedia('(max-width: 560px)').matches ? 'Alle' : 'Alle Personen', ''),
    ...names.map(n => new Option(n, n))
  );
  $('awayWho').value = awayCal.who;
}
function drawAwayList() {
  const runs = mergedRuns(false).filter(r => shownFor(r.people || [r.p]));
  const shown = awayCal.allOnce ? runs : runs.slice(0, AWAY_SHOWN);
  $('awayListCount').textContent = runs.length ? String(runs.length) : '';
  // single episodes: one line per person and day, ✕ takes them all back
  const episodeRows = [
    ...new Map(
      absentShows.filter(x => x.day >= isoDay(new Date()) && shownFor([x.person])).map(x => [x.day + '|' + x.person, x])
    ).values()
  ]
    .sort((a, b) => a.day.localeCompare(b.day))
    .map(x =>
      awayRow(
        [x.person],
        `${shortDate(x.day)} · ${showAwayLine(x.day, x.person)}`,
        `data-away-shows-edit="${esc(JSON.stringify({ day: x.day, person: x.person }))}"`,
        `data-away-shows-remove="${esc(JSON.stringify({ day: x.day, person: x.person }))}"`,
        'Entfernen'
      )
    )
    .join('');
  $('awayList').innerHTML =
    shown
      .map(r =>
        runRow(r, `${r.from === r.to ? shortDate(r.from) : `${shortDate(r.from)} – ${shortDate(r.to)}`} · ${r.cond}`)
      )
      .join('') + episodeRows || '<li class="muted">Nichts eingetragen.</li>';
  $('awayMore').hidden = runs.length <= AWAY_SHOWN;
  $('awayMore').textContent = awayCal.allOnce ? 'Weniger anzeigen' : `Alle ${runs.length} anzeigen`;
}
// Wiederkehrend
const weekdayNames = list => list.map(i => AWAY_WEEKDAYS[i]).join(', ');
const repeatLabel = days => (days.length === AWAY_WEEKDAYS.length ? 'täglich' : 'jeden ' + weekdayNames(days));
function ruleLabel(g) {
  const today = isoDay(new Date());
  const span = g.start > today ? `ab ${shortDate(g.start)}` : '';
  // S14: an open-ended rule that has run for 8 weeks or more says since when, so a forgotten one stands out
  const weeks = g.start <= today ? Math.floor((Date.parse(today) - Date.parse(g.start)) / (7 * 86400000)) : 0;
  const end = g.end
    ? `bis ${shortDate(g.end)}`
    : weeks >= 8
      ? `seit ${weeks} Wochen, bis auf Weiteres`
      : 'bis auf Weiteres';
  return [repeatLabel(g.weekdays), g.cond, span, end].filter(Boolean).join(' · ');
}
function resetRepeat() {
  Object.assign(awayRep, { people: [], weekdays: [], mode: 'day', edit: null });
  $('repFrom').value = isoDay(new Date());
  $('repUntil').value = '';
  $('repOpen').checked = true;
}
const repEnd = () => ($('repOpen').checked ? '' : $('repUntil').value);
function drawRepeat() {
  setTimeout(refreshAffected);
  const groups = ruleGroups().filter(g => shownFor(g.people)),
    legacy = mergedRuns(true).filter(r => shownFor(r.people || [r.p]));
  // U56: two series of the same person on the same weekday at overlapping dates
  const overlaps = g =>
    ruleGroups().filter(
      o =>
        o.key !== g.key &&
        o.people.some(p => g.people.includes(p)) &&
        o.weekdays.some(w => g.weekdays.includes(w)) &&
        (!o.end || o.end >= g.start) &&
        (!g.end || g.end >= o.start)
    );
  $('repList').innerHTML =
    groups
      .map(g => {
        const o = overlaps(g);
        return awayRow(
          g.people,
          ruleLabel(g) +
            (o.length
              ? ` · ⚠ überschneidet sich mit: ${o.map(x => repeatLabel(x.weekdays) + (x.cond ? ' ' + x.cond : '')).join('; ')}`
              : ''),
          `data-rule-edit="${esc(g.key)}"`,
          `data-rule-remove="${esc(g.key)}"`,
          'Wiederholung entfernen'
        );
      })
      .join('') +
      legacy.map(r => runRow(r, `jeden ${AWAY_WEEKDAYS[r.weekday]} · ${r.cond} · bis ${shortDate(r.to)}`)).join('') ||
    '<li class="muted">Noch keine Wiederholung.</li>';
  $('repFormTitle').textContent = awayRep.edit ? 'Wiederholung ändern' : 'Neue Wiederholung';
  $('repCancel').hidden = !awayRep.edit;
  $('repPeople').innerHTML = [...new Set([...activePlanPeople(), ...awayRep.people])]
    .map(
      p =>
        `<button type="button" class="pill" data-rep-person="${esc(p)}" aria-pressed="${awayRep.people.includes(p)}" data-css="${personStyle(p)}">${esc(p)}</button>`
    )
    .join('');
  $('repWeekdays').innerHTML = AWAY_WEEKDAYS.map(
    (d, i) => `<button type="button" data-rep-day="${i}" aria-pressed="${awayRep.weekdays.includes(i)}">${d}</button>`
  ).join('');
  $('repDaily').setAttribute('aria-pressed', String(awayRep.weekdays.length === AWAY_WEEKDAYS.length));
  modeButtons($('repMode'), awayRep.mode);
  $('repTime').hidden = awayRep.mode === 'day' || awayRep.mode === 'maybe';
  $('repUntilBox').hidden = $('repOpen').checked;
  const today = isoDay(new Date());
  $('repFrom').min = today;
  $('repFrom').max = addDay(today, AWAY_AHEAD - 30);
  $('repUntil').min = $('repFrom').value || today;
  const start = $('repFrom').value > today ? $('repFrom').value : today,
    end = repEnd();
  let first = '';
  for (let d = start, i = 0; i < 7 && !first; d = addDay(d, 1), i++)
    if (awayRep.weekdays.includes(weekdayOf(d))) first = d;
  $('repSummary').textContent = !awayRep.weekdays.length
    ? 'Wochentag wählen.'
    : !first || (end && first > end)
      ? 'In diesem Zeitraum gibt es keinen solchen Tag.'
      : `Erster Termin ${shortDate(first)} · ${end ? `letzter ${shortDate(end)}` : 'ohne Ende, bis ihr es ändert'}`;
}
// Saves `next` ({ days, rules }); `days` are the single days that changed. The save service takes 92 days at a
// time; rules go along with the first part (only when they changed), and its answer must have them.
async function saveAway(next, days) {
  next = { ...next, base: { days: absentDays, rules: absentRules.map(canonRule) } };
  if (!delaysUrl) throw new Error('Speichern für alle ist noch nicht eingerichtet');
  // single episodes: the helper keeps them from v22 on (older ones drop the list, which is said so here)
  if (next.shows) {
    // the owner's helper is older than this page: say who can fix it (the version is for the owner)
    const old = () => new Error('der Speicherdienst ist veraltet, Ryo muss ihn aktualisieren (v22)');
    for (const change of next.shows) {
      // an older helper answers "nichts zu tun" (it doesn't know the field)
      const body = await postDelay({ absentShows: change }).catch(e => {
        throw /nichts zu tun|unbekannt|unknown/i.test(e.message) ? old() : e;
      });
      const want = change.shows
        .map(s => s.show)
        .sort()
        .join('|');
      const got = goodShowAbsences(body.absentShows)
        .filter(x => x.day === change.day && x.person === change.person)
        .map(x => x.show)
        .sort()
        .join('|');
      if (want !== got) throw old();
    }
    return;
  }
  const rulesChanged = JSON.stringify(next.rules) !== JSON.stringify(absentRules.map(canonRule));
  try {
    const parts = [];
    for (let i = 0; i < days.length; i += 92) parts.push(days.slice(i, i + 92));
    if (!parts.length) parts.push([]);
    for (const [i, part] of parts.entries()) {
      const withRules = rulesChanged && i === 0;
      const body = await postDelay({
        absent: next.days.filter(x => part.includes(x.day)),
        days: part,
        ...(withRules && { rules: next.rules })
      });
      if (withRules && rulesFromToday(body.absentRules) !== rulesFromToday(next.rules))
        throw new Error('der Speicherdienst ist veraltet, Ryo muss ihn aktualisieren (v19)');
    }
  } catch (e) {
    throw /nichts zu tun|unbekannt|unknown|not allowed|ungültige Tage/i.test(e.message)
      ? new Error('der Speicherdienst ist veraltet, Ryo muss ihn aktualisieren (v19)')
      : e;
  }
}
// U62: which shows the chosen people watch on the chosen weekdays (this season's Guckplan), before saving
// U62, narrowed (owner: only what is really cancelled): the shows this absence cancels, by the plan's own rule:
// a show runs only while at least two are left (MaRyo counts two); "ab"/"bis" only count when the show's time
// falls in them. days: { tag, away: people already away all day } per day; for weekly forms just the weekday tags.
function cancelledShows(people, days, mode = 'day', time = '') {
  if (!people.length || !days.length || !lastWeekRender) return [];
  const heads = p => (p === 'MaRyo' ? 2 : 1);
  const limit = time && clockMinutes(time);
  const hits = slot => {
    if (mode === 'from' || mode === 'until') {
      const at = slot?.time && clockMinutes(slot.time);
      if (at == null || limit == null) return false;
      return mode === 'from' ? at >= limit : at < limit;
    }
    return true;
  };
  const out = new Set();
  for (const sheet of new Set([...lastWeekRender[2].values()].filter(Boolean))) {
    const viewers = new Map((sheet.people || []).map(p => [p, picks(sheet, p)]));
    for (const show of sheet.shows || []) {
      if (show.hidden) continue;
      const who = [...viewers].filter(([, m]) => m.has(show)).map(([p]) => p);
      if (!who.some(p => people.includes(p)) || who.reduce((n, p) => n + heads(p), 0) < 2) continue;
      const slot = viewers.get(who[0]).get(show);
      for (const day of days) {
        if ((slot?.tag || show.tag) !== day.tag || !hits(slot)) continue;
        const left = who
          .filter(p => !people.includes(p) && !(day.away || []).includes(p))
          .reduce((n, p) => n + heads(p), 0);
        if (left < 2) {
          out.add(show.english || show.romaji);
          break;
        }
      }
    }
  }
  return [...out].sort((a, b) => a.localeCompare(b, 'de'));
}
function drawAffected(box, list) {
  box.textContent = list.length ? 'Fällt aus: ' + list.join(' · ') : '';
}
// C1: the evening this absence leaves, before saving: the week on screen drawn again with it, for the chosen days
// in that week. Cancelled shows say who is left, shows that move up their old time; the switch shows the evening
// with "Zeiten beibehalten" (only a preview, the day's setting stays). Other weeks keep the short "Fällt aus" line.
// the days whose "Zeiten beibehalten" the preview shows the other way round
const awayPreviewKeep = new Set();
function awayCandidate(days) {
  const chips = [...$('awayPeople').querySelectorAll('[data-away]')];
  const on = chips.filter(b => b.getAttribute('aria-pressed') === 'true').map(b => b.dataset.away);
  if (awayCal.mode === 'shows') {
    if (!on.length) return null;
    const shows = dayShows(days[0]);
    const changes = showAwayChanges(days[0], on, shows, tickedAwayShows());
    return { days: absentDays, rules: absentRules, shows: changes.reduce(applyShowAbsences, absentShows) };
  }
  const time = awayCal.mode === 'maybe' ? true : awayCal.mode === 'day' ? null : clockOf($('awayClock').value);
  if (awayCal.mode !== 'day' && !time) return null;
  const off = chips
    .filter(b => b.getAttribute('aria-pressed') === 'false' && b.dataset.awayOriginal === 'true')
    .map(b => b.dataset.away);
  const next = splitAway(withAway(days.flatMap(absencesForDay), days, on, awayCal.mode, time, off), days);
  return { ...next, shows: absentShows };
}
// C5: other evenings of the same week for an episode the absence cancels, where everyone who watches it is there:
// after the evening's last slot, once the episode is out, not later than 23:00. Off by default (usually whoever
// is missing catches up), on by itself for a finale; a click opens the usual move dialog for this week.
let awayAlt = null; // null: automatic
const ALT_LATEST = 23 * 60;
function awayAlternatives(r, iso, days) {
  const key = norm(r.show?.romaji || r.show?.english || ''),
    released = r.when ? +new Date(r.when) : 0,
    today = isoDay(new Date()),
    out = [];
  for (const day of days) {
    const d = isoDay(day.date);
    const playing = day.rows.filter(x => !x.pause && x.watchAt != null);
    if (d === iso || d < today || !playing.length) continue;
    const at = Math.max(...playing.map(x => +x.watchAt)) + SLOT_MINUTES * 60000,
      t = new Date(at),
      minute = t.getHours() * 60 + t.getMinutes();
    if (at < released || at < Date.now() || isoDay(t) !== d || minute > ALT_LATEST) continue;
    if ((r.who || []).some(p => awayAt(d, p, minute, key))) continue;
    out.push({ key, tag: DAY_TAGS[(t.getDay() + 6) % 7], time: clockHM.format(t) });
    if (out.length === 2) break;
  }
  return out;
}
function drawAwayPreview() {
  const box = $('awayPreview');
  box.replaceChildren();
  box.hidden = true;
  if (!lastWeekRender || awayCal.mode === 'maybe') return false;
  const weekDays = new Set(Array.from({ length: 7 }, (_, i) => addDay(isoDay(lastWeekRender[1]), i)));
  const days = selectedDays();
  const shown = days.filter(d => weekDays.has(d));
  if (!shown.length || shown.length !== days.length) return false;
  const next = awayCandidate(days);
  if (!next) return false;
  const saved = { absentDays, absentRules, absentShows, moves };
  const keepToggled = shown.filter(d => awayPreviewKeep.has(d));
  let before, after;
  try {
    before = render(...lastWeekRender, true);
    absentDays = next.days;
    absentRules = next.rules;
    absentShows = next.shows;
    moves = moves
      .filter(m => !(m.show === PAUSES_KEPT && keepToggled.includes(m.day)))
      .concat(
        keepToggled
          .filter(d => pauseShiftEnabled(d))
          .map(day => ({ show: PAUSES_KEPT, week: isoDay(lastWeekRender[1]), day }))
      );
    after = render(...lastWeekRender, true);
  } catch {
    return false;
  } finally {
    ({ absentDays, absentRules, absentShows, moves } = saved);
  }
  const key = r => norm(r.show?.romaji || r.show?.english || '');
  const hm = ms => clockHM.format(new Date(ms));
  const title = r => {
    const ep = r.episodes?.[0] ?? r.episode;
    return cardTitle(r.show, r.m) + (ep != null ? ' · Folge ' + ep : '');
  };
  let anyGone = false,
    anyFinale = false;
  const altCells = [];
  for (const iso of shown.slice(0, 3)) {
    const was = before.find(d => isoDay(d.date) === iso),
      now = after.find(d => isoDay(d.date) === iso);
    if (!was || !now) continue;
    const gone = now.rows.filter(
      r => r.pause && r.awayDay === iso && !was.rows.some(x => x.pause && key(x) === key(r))
    );
    const keep = awayPreviewKeep.has(iso) === pauseShiftEnabled(iso);
    const section = document.createElement('div');
    section.className = 'away-preview';
    section.innerHTML = `<div class="away-preview-head"><b>${esc(dayName(dayOf(iso)))} danach</b>${`<label class="away-weekly" title="Nur Vorschau: wie der Abend mit beibehaltenen Zeiten aussähe">Zeiten beibehalten <input type="checkbox" role="switch" data-preview-keep="${iso}"${keep ? ' checked' : ''}></label>`}</div>`;
    const list = document.createElement('ol');
    const playing = now.rows.filter(r => !r.pause && r.watchAt != null).sort((a, b) => a.watchAt - b.watchAt);
    const lines = [];
    for (const r of playing) {
      const old = was.rows.find(x => !x.pause && key(x) === key(r));
      const same = lines.at(-1);
      const moved = old && old.watchAt !== r.watchAt ? old.watchAt : null;
      // a parallel slot is one line, as in the Discord text
      if (same && !same.gone && same.at === r.watchAt && same.moved === moved) same.names.push(title(r));
      else lines.push({ at: r.watchAt, names: [title(r)], moved });
    }
    for (const r of gone) {
      const left = (r.who || []).filter(p => !(r.missing || []).includes(p));
      lines.push({
        at: r.decidedAt ?? r.watchAt,
        names: [title(r)],
        gone: left.length ? `fällt aus · nur ${left.join(', ')} übrig` : 'fällt aus · keiner mehr da'
      });
    }
    lines.sort((a, b) => (a.at ?? 0) - (b.at ?? 0));
    for (const r of gone) {
      const old = was.rows.find(x => !x.pause && key(x) === key(r));
      const finale = !!old?.m && isFinale(old.m, old.episodes || [r.episode]);
      if (finale) anyFinale = true;
      anyGone = true;
      const line = lines.find(l => l.gone && l.names[0] === title(r));
      if (line) line.alt = awayAlternatives(r, iso, after);
    }
    list.innerHTML = lines.length
      ? lines
          .map(
            l =>
              `<li class="${l.gone ? 'gone' : l.moved ? 'moved' : ''}"><time>${l.at == null ? '' : hm(l.at)}</time><span>${esc(l.names.join(' / '))}</span><small>${l.gone ? esc(l.gone) : l.moved ? 'statt ' + hm(l.moved) : ''}</small></li>` +
              (l.alt ? '<li class="alt" data-alt-slot hidden></li>' : '')
          )
          .join('')
      : '<li><span>Nichts geplant.</span></li>';
    section.append(list);
    list
      .querySelectorAll('[data-alt-slot]')
      .forEach((cell, i) => altCells.push([cell, lines.filter(l => l.alt)[i].alt]));
    if (!gone.length && !lines.some(l => l.moved))
      section.append(
        Object.assign(document.createElement('small'), { textContent: 'An diesem Abend ändert sich nichts.' })
      );
    box.append(section);
  }
  if (shown.length > 3)
    box.append(Object.assign(document.createElement('small'), { textContent: `+${shown.length - 3} weitere Tage` }));
  if (anyGone) {
    const on = awayAlt ?? anyFinale,
      movable = canMove();
    for (const [cell, alt] of altCells) {
      cell.hidden = !on;
      cell.innerHTML = `<time></time><span>${
        alt.length
          ? 'Ausweichen, alle da: ' +
            alt
              .map(a =>
                movable
                  ? `<button type="button" class="pill" data-away-alt="${esc(a.key)}" data-tag="${esc(a.tag)}" data-time="${esc(a.time)}">${esc(a.tag.slice(0, 2))} ${esc(a.time)}</button>`
                  : `${esc(a.tag.slice(0, 2))} ${esc(a.time)}`
              )
              .join(movable ? '' : ' · ')
          : 'Diese Woche kein anderer Abend, an dem alle da sind.'
      }</span>`;
    }
    const toggle = document.createElement('label');
    toggle.className = 'away-weekly away-alt-toggle';
    toggle.title = 'Nur Vorschläge; wer fehlt, holt sonst wie gewohnt nach';
    toggle.innerHTML = `Andere Abende vorschlagen <input type="checkbox" role="switch" data-away-alt-toggle${on ? ' checked' : ''}>`;
    box.lastElementChild?.classList.contains('away-preview') ? box.lastElementChild.append(toggle) : box.append(toggle);
  }
  box.hidden = !box.children.length;
  return !box.hidden;
}
$('awayPreview').addEventListener('click', e => {
  const b = e.target.closest('[data-away-alt]');
  if (!b) return;
  const card = [...$('list').querySelectorAll('.move[data-move-title]')].find(
    x => norm(x.dataset.moveTitle) === b.dataset.awayAlt
  );
  if (card) openMoveDialog(card, { tag: b.dataset.tag, time: b.dataset.time });
});
$('awayPreview').addEventListener('change', e => {
  if (e.target.matches('[data-away-alt-toggle]')) {
    awayAlt = e.target.checked;
    drawAwayPreview();
    return;
  }
  const day = e.target.closest('[data-preview-keep]')?.dataset.previewKeep;
  if (!day) return;
  if (!awayPreviewKeep.delete(day)) awayPreviewKeep.add(day);
  drawAwayPreview();
});
function refreshAffected() {
  try {
    const on = [...$('awayPeople').querySelectorAll('[data-away][aria-pressed="true"]')].map(b => b.dataset.away);
    const clock = awayCal.mode === 'from' || awayCal.mode === 'until' ? $('awayClock').value : '';
    if (on.length && drawAwayPreview()) $('awayAffected').textContent = '';
    else
      drawAffected(
        $('awayAffected'),
        cancelledShows(
          on,
          selectedDays().map(d => ({ tag: DAY_TAGS[weekdayOf(d)], away: absentOn(d).filter(p => !on.includes(p)) })),
          awayCal.mode,
          clock
        )
      );
    const repClock = awayRep.mode === 'from' || awayRep.mode === 'until' ? $('repClock').value : '';
    drawAffected(
      $('repAffected'),
      cancelledShows(
        awayRep.people,
        awayRep.weekdays.map(i => ({ tag: DAY_TAGS[i] })),
        awayRep.mode,
        repClock
      )
    );
  } catch {
    $('awayAffected').textContent = $('repAffected').textContent = '';
    $('awayPreview').hidden = true;
  }
}
$('awayDlg').addEventListener('click', () => setTimeout(refreshAffected));
for (const id of ['awayClock', 'repClock']) $(id).addEventListener('input', () => setTimeout(refreshAffected));
// U51: a removed absence can come back (the state before the removal, saved again)
let awayUndo = null;
function offerAwayUndo(before) {
  awayUndo = before;
  const b = Object.assign(document.createElement('button'), {
    type: 'button',
    className: 'pill',
    textContent: 'Rückgängig'
  });
  b.onclick = () => {
    const back = awayUndo;
    awayUndo = null;
    if (back) storeAway(back.next, back.days, 'Wiederhergestellt.');
  };
  $('awayMsg').append(' ', b);
}
async function storeAway(next, days, done) {
  if (askDialogSignIn($('awaySignIn'), () => ($('awayMsg').textContent = ''))) {
    $('awayMsg').textContent = 'Zum Eintragen bitte oben anmelden.';
    return false;
  }
  $('awayMsg').textContent = 'Speichert…';
  const disabled = [...$('awayDlg').querySelectorAll('button')].filter(b => !b.disabled);
  for (const b of disabled) b.disabled = true;
  try {
    await saveAway(next, days);
  } catch (e) {
    $('awayMsg').textContent = notSaved(e);
    askDialogSignIn($('awaySignIn'), () => ($('awayMsg').textContent = ''), e);
    return false;
  } finally {
    for (const b of disabled) b.disabled = false;
  }
  // saveMoves/postDelay already installed the authoritative, merged response.
  if (awayCal.tab === 'recurring') {
    resetRepeat();
    drawRepeat();
  } else if (awayCal.tab === 'week') drawAwayWeek();
  else drawAway();
  $('awayMsg').textContent = `${done} Alle sehen es in etwa einer Minute.`;
  try {
    if (lastWeekRender && view === 'week') render(...lastWeekRender, false, true);
  } catch (e) {
    console.error(e);
  }
  return true;
}
$('awayButton').onclick = () => openAway();
// Q19: the installed app's "Abwesend" shortcut
if (location.hash === '#abwesend') {
  history.replaceState(null, '', location.pathname + location.search);
  openAway();
}
// U39: the "Abwesend" tag on a set-out show opens why
$('list').addEventListener('click', e => {
  const tag = e.target.closest('[data-away-why]');
  if (!tag) return;
  const box = tag.closest('.info')?.querySelector('.away-why');
  if (!box) return;
  box.hidden = !box.hidden;
  tag.setAttribute('aria-expanded', String(!box.hidden));
});
$('awayTabCalendar').onclick = () => showAwayTab('calendar');
$('awayTabRecurring').onclick = () => showAwayTab('recurring');
$('awayTabWeek').onclick = () => {
  awayCal.weekOffset = view === 'week' ? weekOffset : 0;
  showAwayTab('week');
};
$('awayWeekPrev').onclick = () => {
  awayCal.weekOffset = (awayCal.weekOffset || 0) - 1;
  drawAwayWeek();
};
if ($('awayWeekToday'))
  $('awayWeekToday').onclick = () => {
    awayCal.weekOffset = 0;
    drawAwayWeek();
  };
$('awayWeekNext').onclick = () => {
  awayCal.weekOffset = (awayCal.weekOffset || 0) + 1;
  drawAwayWeek();
};
// Confirm just one's own tentative attendance, including a one-day exception to a recurring absence.
let attendanceConfirming = false;
function attendanceConfirmButton(day) {
  const me = ownPerson();
  return !guest &&
    me &&
    delaySignedIn() &&
    delaysUrl &&
    day >= isoDay(watchEvening()) &&
    absencesForDay(day).some(x => x.maybe && x.people.includes(me))
    ? `<button type="button" class="pill day-absent-button" data-confirm-attendance title="Eigene spontane Teilnahme für diesen Tag bestätigen"${attendanceConfirming ? ' disabled' : ''}>Bin da ✓</button>`
    : '';
}
async function confirmAttendance(day) {
  const me = ownPerson();
  if (attendanceConfirming || !attendanceConfirmButton(day)) return;
  const list = absencesForDay(day);
  const next = list
    .map(x => (x.maybe ? { ...x, people: x.people.filter(p => p !== me) } : x))
    .filter(x => x.people.length);
  attendanceConfirming = true;
  for (const b of $('list').querySelectorAll('[data-confirm-attendance]')) b.disabled = true;
  const button = $('list').querySelector(`[data-date="${day}"] [data-confirm-attendance]`);
  if (button) button.textContent = 'Speichert…';
  try {
    await saveAway(splitAway(next, [day]), [day]);
    notice(`${me}, ${shortDate(day)}: da.`);
  } catch (e) {
    notice(notSaved(e));
  } finally {
    attendanceConfirming = false;
    if (lastWeekRender && view === 'week') render(...lastWeekRender, false, true);
  }
}
$('list').addEventListener('click', e => {
  const confirm = e.target.closest('[data-confirm-attendance]');
  if (confirm) {
    confirmAttendance(confirm.closest('.day').dataset.date);
    return;
  }
  const b = e.target.closest('[data-day-absent]');
  if (b) openAway(b.closest('.day').dataset.date);
});
$('awayPrev').onclick = () => {
  const d = dayOf(awayCal.month + '-01');
  d.setMonth(d.getMonth() - 1);
  awayCal.month = isoDay(d).slice(0, 7);
  drawAway();
};
$('awayNext').onclick = () => {
  const d = dayOf(awayCal.month + '-01');
  d.setMonth(d.getMonth() + 1);
  awayCal.month = isoDay(d).slice(0, 7);
  drawAway();
};
$('awayToday').onclick = () => {
  awayCal.month = isoDay(new Date()).slice(0, 7);
  drawAway();
};
$('awayWho').onchange = () => {
  awayCal.who = $('awayWho').value;
  awayCal.allOnce = false;
  if (awayCal.tab === 'recurring') drawRepeat();
  else drawAway();
};
$('awayMore').onclick = () => {
  awayCal.allOnce = !awayCal.allOnce;
  drawAwayList();
};
$('awayGrid').addEventListener('click', e => {
  const iso = e.target.closest('[data-away-day]')?.dataset.awayDay;
  if (!iso) return;
  // first tap: one day; second tap on a later day: the range up to it; one more tap starts over
  if (awayCal.start && !awayCal.end && iso > awayCal.start) awayCal.end = iso;
  else {
    awayCal.start = iso;
    awayCal.end = null;
    $('awayReason').value = '';
  }
  $('awayMsg').textContent = '';
  drawAway();
});
$('awayMode').addEventListener('click', e => {
  const m = e.target.closest('[data-mode]')?.dataset.mode;
  if (!m) return;
  awayCal.mode = m;
  awayCal.otherTime = false;
  drawAwayEditor();
  if ((m === 'from' || m === 'until') && !$('awayTime').hidden) $('awayClock').focus();
});
$('awayDlg').addEventListener('click', e => {
  const b = e.target.closest('[data-away-shows-remove]');
  if (!b) return;
  const { day, person } = JSON.parse(b.dataset.awayShowsRemove);
  storeAway(
    { days: absentDays, rules: absentRules.map(canonRule), shows: [{ day, person, shows: [] }] },
    [],
    `${person} ist am ${shortDate(day)} wieder bei allen Folgen dabei.`
  );
});
$('awayDlg').addEventListener('click', e => {
  const b = e.target.closest('[data-away-day-clear]');
  if (!b) return;
  const { day, person } = JSON.parse(b.dataset.awayDayClear);
  const before = { next: { days: absentDays, rules: absentRules.map(canonRule) }, days: [day] };
  const nextDay = absencesForDay(day)
    .map(x => ({ ...x, people: (x.people || []).filter(p => p !== person) }))
    .filter(x => x.people.length);
  storeAway(splitAway(nextDay, [day]), [day], `${person} ist am ${shortDate(day)} wieder dabei.`).then(ok => {
    if (ok) offerAwayUndo(before);
  });
});
$('awayShows').addEventListener('click', e => {
  const kind = e.target.closest('[data-shows-kind]')?.dataset.showsKind;
  if (kind) {
    awayCal.showsOnly = kind === 'only';
    drawAwayShows(selectedDays()[0]);
    return;
  }
  const b = e.target.closest('[data-away-show]');
  if (b) b.setAttribute('aria-pressed', String(b.getAttribute('aria-pressed') !== 'true'));
});
$('awayEps').addEventListener('click', e => {
  const b = e.target.closest('[data-away-ep]');
  if (!b) return;
  awayCal.otherTime = !b.dataset.awayEp;
  if (b.dataset.awayEp) $('awayClock').value = b.dataset.awayEp;
  drawAwayEps(selectedDays(), true);
  drawAwaySaveLabel();
  if (awayCal.otherTime) $('awayClock').focus();
});
$('awayClock').addEventListener('input', drawAwaySaveLabel);
$('awayReasons').addEventListener('click', e => {
  const r = e.target.closest('[data-away-reason]')?.dataset.awayReason;
  if (r) $('awayReason').value = $('awayReason').value === r ? '' : r;
});
// Woche: a tap on a day of your own row opens a small menu: weg, spontan da, da, or an episode to come later / leave earlier
function setWeekDay(day, mode, time = null) {
  const me = ownPerson(),
    list = absencesForDay(day);
  // (the whole day's list with the rules' days in it: splitAway keeps everyone else's as they are)
  const next = mode
    ? withAway(list, [day], [me], mode, mode === 'maybe' ? true : time)
    : list.map(x => ({ ...x, people: (x.people || []).filter(p => p !== me) })).filter(x => x.people.length);
  const said = { day: 'weg', maybe: 'spontan da', from: `weg ab ${time}`, until: `da ab ${time}` }[mode] || 'da';
  closeWeekMenu();
  storeAway(splitAway(next, [day]), [day], `${me}, ${shortDate(day)}: ${said}.`);
}
function closeWeekMenu() {
  $('awayWeekMenu')?.remove();
  $('awayWeek').querySelector('td.aw-open')?.classList.remove('aw-open');
}
function openWeekMenu(day, td) {
  const me = ownPerson(),
    now = absencesForDay(day).find(x => x.people?.includes(me));
  const reopen = td.classList.contains('aw-open');
  closeWeekMenu();
  if (reopen) return;
  if (now?.rule) {
    $('awayMsg').textContent = 'Das ist eine Wiederholung: unter „Wiederkehrend“ ändern.';
    return;
  }
  let eps = [];
  try {
    eps = dayShows(day)
      .filter(s => /^\d\d:\d\d$/.test(s.time))
      .sort((a, b) => a.time.localeCompare(b.time));
  } catch {}
  // one chip per start time (the shows starting then in its tooltip)
  eps = eps.reduce((out, s) => {
    const at = out.find(x => x.time === s.time);
    if (at) at.title += ', ' + s.title;
    else out.push({ ...s });
    return out;
  }, []);
  const state = !now ? '' : now.maybe ? 'maybe' : now.from ? 'from' : now.until ? 'until' : 'day';
  const btn = (attrs, label, on, title = '') =>
    `<button type="button" class="pill" ${attrs} aria-pressed="${on}"${title ? ` title="${esc(title)}"` : ''}>${label}</button>`;
  const epRow = (mode, label) =>
    !eps.length
      ? ''
      : `<small>${label}</small><div class="aw-menu-row">${eps.map(s => btn(`data-aw-set="${mode}" data-aw-time="${esc(s.time)}"`, esc(s.time), state === mode && now[mode] === s.time, s.title)).join('')}</div>`;
  const menu = document.createElement('div');
  menu.id = 'awayWeekMenu';
  menu.className = 'aw-menu';
  menu.setAttribute('role', 'dialog');
  menu.setAttribute('aria-label', `${me}, ${shortDate(day)}`);
  menu.dataset.day = day;
  menu.innerHTML =
    `<b>${esc(me)} · ${esc(shortDate(day))}</b><div class="aw-menu-row aw-menu-main">${btn('data-aw-set="day"', 'Weg', state === 'day')}${btn('data-aw-set="maybe"', 'Spontan da', state === 'maybe')}${btn('data-aw-set=""', 'Da', !state)}</div>` +
    epRow('until', 'Komme später: ab welcher Folge?') +
    epRow('from', 'Früher weg: ab welcher Folge?');
  td.classList.add('aw-open');
  const panel = $('awayWeekPanel');
  panel.append(menu);
  // inside the panel, next to the cell; above it where there is no room below, never past the panel's edges
  const box = panel.getBoundingClientRect(),
    cell = td.getBoundingClientRect();
  const w = menu.offsetWidth,
    h = menu.offsetHeight;
  const left = Math.max(0, Math.min(cell.left - box.left + cell.width / 2 - w / 2, panel.clientWidth - w));
  const below = cell.bottom - box.top + 6,
    above = cell.top - box.top - h - 6;
  menu.style.left = left + 'px';
  menu.style.top = (below + h <= panel.clientHeight || above < 0 ? below : above) + 'px';
  menu.scrollIntoView?.({ block: 'nearest' });
  menu.querySelector('[aria-pressed="true"]')?.focus() || menu.querySelector('button')?.focus();
}
$('awayWeekPanel').addEventListener('click', e => {
  const set = e.target.closest('#awayWeekMenu [data-aw-set]');
  if (set) {
    setWeekDay($('awayWeekMenu').dataset.day, set.dataset.awSet || null, set.dataset.awTime || null);
    return;
  }
  if (!e.target.closest('#awayWeekMenu, [data-aw-tap]')) closeWeekMenu();
});
$('awayWeekPanel').addEventListener('keydown', e => {
  if (e.key === 'Escape' && $('awayWeekMenu')) {
    e.preventDefault();
    e.stopPropagation();
    const day = $('awayWeekMenu').dataset.day;
    closeWeekMenu();
    $('awayWeek').querySelector(`[data-aw-tap="${day}"]`)?.focus();
  }
});
$('awayWeek').addEventListener('click', e => {
  const jump = e.target.closest('[data-aw-jump]')?.dataset.awJump;
  if (jump) {
    closeWeekMenu();
    awayCal.month = jump.slice(0, 7);
    awayCal.start = jump;
    awayCal.end = null;
    $('awayReason').value = '';
    showAwayTab('calendar');
    return;
  }
  const td = e.target.closest('[data-aw-tap]');
  if (td) openWeekMenu(td.dataset.awTap, td);
});
$('awayWeek').addEventListener('keydown', e => {
  const td = e.target.closest?.('[data-aw-tap]');
  if (td && (e.key === 'Enter' || e.key === ' ')) {
    e.preventDefault();
    openWeekMenu(td.dataset.awTap, td);
  }
});
$('awayPeople').addEventListener('click', e => {
  const b = e.target.closest('[data-away]');
  if (b) {
    awayCal.me = null;
    b.setAttribute('aria-pressed', String(b.getAttribute('aria-pressed') !== 'true'));
    markAwayWho();
    if (awayCal.mode === 'shows') drawAwayShows(selectedDays()[0]);
  }
});
const tickedAwayShows = () =>
  [...$('awayShows').querySelectorAll('[data-away-show][aria-pressed="true"]')].map(b => ({
    show: b.dataset.awayShow,
    title: b.dataset.title
  }));
// "Nur Folgen": per person the shows missed that day; with "Nur dabei bei" their other shows (as in the plan now)
function showAwayChanges(day, who, shows, ticked) {
  const only = awayCal.showsOnly === true;
  const missed = person =>
    [
      ...shows.filter(s => s.who.includes(person) && ticked.some(t => t.show === s.show) !== only),
      ...showAbsencesFor(day).filter(entry => entry.person === person && !shows.some(s => s.show === entry.show))
    ].map(({ show, title }) => ({ show, title }));
  return who.map(person => ({ day, person, shows: missed(person) }));
}
$('awaySave').onclick = () => {
  const days = selectedDays();
  if (!days.length) {
    $('awayMsg').textContent = 'Bitte einen Tag wählen.';
    return;
  }
  if (awayCal.mode === 'shows') {
    const who = [...$('awayPeople').querySelectorAll('[data-away][aria-pressed="true"]')].map(b => b.dataset.away);
    if (!who.length) {
      $('awayMsg').textContent = 'Wer? Mindestens eine Person auswählen.';
      return;
    }
    const shows = dayShows(days[0]);
    if (!shows.length) {
      $('awayMsg').textContent =
        'Für diesen Tag sind keine Folgen geladen. Bitte zuerst seine Woche im Zeitplan öffnen.';
      return;
    }
    const ticked = tickedAwayShows();
    if (awayCal.showsOnly && !ticked.length) {
      $('awayMsg').textContent = 'Bei welchen Folgen sind sie dabei? Mindestens eine antippen.';
      return;
    }
    const label = awayCal.showsOnly
      ? `${who.join(', ')}: nur bei ${ticked.map(s => s.title).join(', ')} dabei.`
      : ticked.length
        ? `${who.join(', ')}: nicht bei ${ticked.map(s => s.title).join(', ')}.`
        : `${who.join(', ')}: wieder bei allen Folgen dabei.`;
    storeAway(
      {
        days: absentDays,
        rules: absentRules.map(canonRule),
        shows: showAwayChanges(days[0], who, shows, ticked)
      },
      [],
      label
    );
    return;
  }
  const chips = [...$('awayPeople').querySelectorAll('[data-away]')];
  const on = chips
    .filter(
      b =>
        b.getAttribute('aria-pressed') === 'true' &&
        (b.dataset.awayOriginal !== 'true' || b.dataset.awayEditing === 'true')
    )
    .map(b => b.dataset.away);
  const off = chips
    .filter(b => b.getAttribute('aria-pressed') === 'false' && b.dataset.awayOriginal === 'true')
    .map(b => b.dataset.away);
  const time = awayCal.mode === 'maybe' ? true : awayCal.mode === 'day' ? null : clockOf($('awayClock').value);
  if (awayCal.mode !== 'day' && !time) {
    $('awayMsg').textContent = $('awayEps').hidden
      ? 'Uhrzeit wie 21:00.'
      : 'Bitte eine Folge antippen (oder „andere Zeit“).';
    return;
  }
  if (awayCal.mode !== 'day' && !on.length) {
    $('awayMsg').textContent = 'Wer? Mindestens eine Person auswählen.';
    return;
  }
  const label =
    awayCal.mode === 'day'
      ? on.length
        ? `Abwesend: ${on.join(', ')}.`
        : 'Gespeichert.'
      : awayCal.mode === 'maybe'
        ? `${on.join(', ')}: spontan da.`
        : `${on.join(', ')} ${awayCal.mode === 'from' ? 'weg ab' : 'da ab'} ${time}.`;
  const reason = cleanReason($('awayReason').value);
  if (hasLink(reason)) {
    $('awayMsg').textContent = 'Bitte keine Links im Grund.';
    return;
  }
  if ($('awayWeekly').checked && days.length === 1) {
    const who = chips.filter(b => b.getAttribute('aria-pressed') === 'true').map(b => b.dataset.away);
    if (!who.length) {
      $('awayMsg').textContent = 'Wer? Mindestens eine Person auswählen.';
      return;
    }
    const start = days[0],
      wd = weekdayOf(start);
    const made = who.map(person =>
      canonRule({
        id: newRuleId(),
        person,
        weekdays: [wd],
        start,
        ...(awayCal.mode === 'maybe' ? { maybe: true } : awayCal.mode === 'day' ? {} : { [awayCal.mode]: time })
      })
    );
    // single days of these people on that weekday from then on give way to the rule (as in "Wiederkehrend")
    const covered = absentDays
      .filter(x => x.day >= start && weekdayOf(x.day) === wd && x.people.some(p => who.includes(p)))
      .map(x => x.day);
    const daysList = absentDays.flatMap(x => {
      if (!covered.includes(x.day)) return [x];
      const people = x.people.filter(p => !who.includes(p));
      return people.length ? [{ ...x, people }] : [];
    });
    $('awayWeekly').checked = false;
    storeAway(
      { days: daysList, rules: absentRules.map(canonRule).concat(made) },
      [...new Set(covered)].sort(),
      `${who.join(', ')}: jeden ${AWAY_WEEKDAY_NAMES[wd]}, ${awayLabel(awayCal.mode === 'maybe' ? { maybe: true } : awayCal.mode === 'day' ? {} : { [awayCal.mode]: time })}, bis auf Weiteres.`
    );
    return;
  }
  storeAway(
    splitAway(withAway(days.flatMap(absencesForDay), days, on, awayCal.mode, time, off, reason), days),
    days,
    label + (reason ? ` (${reason})` : '')
  );
};
$('repPeople').addEventListener('click', e => {
  const p = e.target.closest('[data-rep-person]')?.dataset.repPerson;
  if (!p) return;
  awayRep.people = awayRep.people.includes(p) ? awayRep.people.filter(x => x !== p) : [...awayRep.people, p];
  drawRepeat();
});
$('repDaily').onclick = () => {
  const daily = awayRep.weekdays.length === AWAY_WEEKDAYS.length;
  awayRep.weekdays = daily ? [] : AWAY_WEEKDAYS.map((_, day) => day);
  drawRepeat();
};
$('repWeekdays').addEventListener('click', e => {
  const d = e.target.closest('[data-rep-day]')?.dataset.repDay;
  if (d === undefined) return;
  const n = Number(d);
  awayRep.weekdays = awayRep.weekdays.includes(n)
    ? awayRep.weekdays.filter(x => x !== n)
    : [...awayRep.weekdays, n].sort();
  drawRepeat();
});
$('repMode').addEventListener('click', e => {
  const m = e.target.closest('[data-mode]')?.dataset.mode;
  if (!m) return;
  awayRep.mode = m;
  drawRepeat();
  if (m === 'from' || m === 'until') $('repClock').focus();
});
$('repFrom').onchange = $('repUntil').onchange = () => drawRepeat();
$('repOpen').onchange = () => {
  if (!$('repOpen').checked && !$('repUntil').value)
    $('repUntil').value = addDay($('repFrom').value || isoDay(new Date()), 12 * 7 - 1);
  drawRepeat();
};
$('repCancel').onclick = () => {
  resetRepeat();
  $('awayMsg').textContent = '';
  drawRepeat();
};
$('repSave').onclick = () => {
  const today = isoDay(new Date()),
    on = awayRep.people,
    say = text => {
      $('awayMsg').textContent = text;
    };
  const start = $('repFrom').value > today ? $('repFrom').value : today,
    end = repEnd();
  const time = awayRep.mode === 'maybe' ? true : awayRep.mode === 'day' ? null : clockOf($('repClock').value);
  if (!on.length) return say('Wer? Mindestens eine Person auswählen.');
  if (!awayRep.weekdays.length) return say('Mindestens einen Wochentag auswählen.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test($('repFrom').value)) return say('Ab wann? Bitte ein Datum wählen.');
  if (start > addDay(today, AWAY_AHEAD - 30)) return say('Der Start darf höchstens ein Jahr entfernt sein.');
  if (!$('repOpen').checked && !/^\d{4}-\d{2}-\d{2}$/.test(end))
    return say('Bis wann? Datum wählen oder „Ohne Ende“ ankreuzen.');
  if (end && end < start) return say('Das Ende liegt vor dem Start.');
  if (awayRep.mode !== 'day' && !time) return say('Uhrzeit wie 21:00.');
  const edit = awayRep.edit;
  // a change replaces the rules being edited (or an old series of single days); their exceptions stay where they still fit
  const oldRules = edit?.ids ? absentRules.filter(r => edit.ids.includes(r.id)) : [];
  const kept = absentRules.filter(r => !oldRules.includes(r));
  const made = on.map(person =>
    canonRule({
      id: oldRules.find(r => r.person === person)?.id || newRuleId(),
      person,
      weekdays: awayRep.weekdays,
      start,
      ...(end && { end }),
      ...(awayRep.mode === 'maybe' ? { maybe: true } : awayRep.mode === 'day' ? {} : { [awayRep.mode]: time }),
      skip: oldRules.find(r => r.person === person)?.skip
    })
  );
  // single days of these people that the new rules now cover give way to them
  const covered = absentDays
    .filter(
      x =>
        x.day >= start &&
        (!end || x.day <= end) &&
        awayRep.weekdays.includes(weekdayOf(x.day)) &&
        x.people.some(p => on.includes(p))
    )
    .map(x => x.day);
  const legacyDays = edit && !edit.ids ? edit.days : [];
  let daysList = absentDays;
  if (legacyDays.length) daysList = withoutRun(daysList, edit, legacyDays);
  daysList = daysList.flatMap(x => {
    if (!covered.includes(x.day)) return [x];
    const people = x.people.filter(p => !on.includes(p));
    return people.length ? [{ ...x, people }] : [];
  });
  const cond =
    awayRep.mode === 'day'
      ? 'ganztägig'
      : awayRep.mode === 'maybe'
        ? 'spontan da'
        : `${awayRep.mode === 'from' ? 'weg ab' : 'da ab'} ${time}`;
  const rules = kept.map(canonRule).concat(made);
  storeAway(
    { days: daysList, rules },
    [...new Set([...covered, ...legacyDays])].sort(),
    `${on.join(', ')}: ${repeatLabel(awayRep.weekdays)}, ${cond}, ${end ? `bis ${shortDate(end)}` : 'bis auf Weiteres'}.`
  );
};
// Bearbeiten / ✕ in both lists (recurring deletions use inline 2-tap confirmation instead of browser confirm())
let awaySureTimer = null;
function disarmAwaySure(except = null) {
  clearTimeout(awaySureTimer);
  awaySureTimer = null;
  for (const b of $('awayDlg').querySelectorAll('[data-away-sure]')) {
    if (b === except) continue;
    b.removeAttribute('data-away-sure');
    b.textContent = '✕';
  }
}
function confirmInlineRemove(btn, hint) {
  if (btn.hasAttribute('data-away-sure')) {
    disarmAwaySure();
    return true;
  }
  disarmAwaySure(btn);
  btn.setAttribute('data-away-sure', '1');
  btn.textContent = 'Sicher?';
  $('awayMsg').textContent = hint;
  awaySureTimer = setTimeout(() => {
    if (btn.isConnected) disarmAwaySure();
  }, 4500);
  return false;
}
$('awayDlg').addEventListener('click', e => {
  const ruleEditBtn = e.target.closest('[data-rule-edit]');
  const ruleRemoveBtn = e.target.closest('[data-rule-remove]');
  const removeBtn = e.target.closest('[data-away-remove]');
  if (!ruleRemoveBtn && !removeBtn) disarmAwaySure();
  const ruleEdit = ruleEditBtn?.dataset.ruleEdit;
  const ruleRemove = ruleRemoveBtn?.dataset.ruleRemove;
  if (ruleEdit || ruleRemove) {
    const g = ruleGroups().find(x => x.key === (ruleEdit || ruleRemove));
    if (!g) return;
    if (ruleRemove) {
      if (
        !confirmInlineRemove(
          ruleRemoveBtn,
          `Nochmal tippen, um die Wiederholung für ${g.people.join(', ')} (${repeatLabel(g.weekdays)}) zu beenden.`
        )
      )
        return;
      const before = { next: { days: absentDays, rules: absentRules.map(canonRule) }, days: [] };
      storeAway(
        { days: absentDays, rules: absentRules.filter(r => !g.ids.includes(r.id)).map(canonRule) },
        [],
        `${g.people.join(', ')}: Wiederholung beendet.`
      ).then(ok => {
        if (ok) offerAwayUndo(before);
      });
      return;
    }
    const r = absentRules.find(x => x.id === g.ids[0]);
    Object.assign(awayRep, {
      people: [...g.people],
      weekdays: [...g.weekdays],
      mode: r.maybe ? 'maybe' : r.from ? 'from' : r.until ? 'until' : 'day',
      edit: { ids: g.ids }
    });
    $('repFrom').value = g.start < isoDay(new Date()) ? isoDay(new Date()) : g.start;
    $('repOpen').checked = !g.end;
    $('repUntil').value = g.end;
    if (r.from || r.until) $('repClock').value = r.from || r.until;
    $('awayMsg').textContent = '';
    drawRepeat();
    $('repForm').scrollIntoView({ block: 'nearest', behavior: calmMotion() ? 'auto' : 'smooth' });
    return;
  }
  // a single-episode entry: that day in "Nur Folgen", the person chosen, its shows ticked
  // ("Nur dabei bei" when that was the shorter way to say it, as in the list)
  const showsEdit = e.target.closest('[data-away-shows-edit]')?.dataset.awayShowsEdit;
  if (showsEdit) {
    const { day, person } = JSON.parse(showsEdit);
    Object.assign(awayCal, {
      month: day.slice(0, 7),
      start: day,
      end: null,
      mode: 'shows',
      extra: [person],
      showsOnly: showAwayLine(day, person).startsWith('nur ')
    });
    drawAway();
    for (const b of $('awayPeople').querySelectorAll('[data-away]'))
      b.setAttribute('aria-pressed', String(b.dataset.away === person));
    $('awayShows').dataset.who = '';
    drawAwayShows(day);
    $('awayMsg').textContent = 'Eintrag ausgewählt. Ändern und speichern.';
    $('awayEditor').scrollIntoView?.({ block: 'nearest', behavior: calmMotion() ? 'auto' : 'smooth' });
    return;
  }
  const edit = e.target.closest('[data-away-edit]')?.dataset.awayEdit;
  if (edit) {
    const run = JSON.parse(edit);
    const p0 = (run.people || [run.p])[0];
    const existing = absentDays.find(
      x => x.day === run.from && (x.people || []).includes(p0) && awayCond(x) === run.cond
    );
    const kind = existing?.maybe ? 'maybe' : existing?.from ? 'from' : existing?.until ? 'until' : 'day';
    if (run.weekly) {
      // an old series of single days: edited, it becomes a rule
      Object.assign(awayRep, { people: run.people || [run.p], weekdays: [run.weekday], mode: kind, edit: run });
      $('repFrom').value = run.from;
      $('repOpen').checked = false;
      $('repUntil').value = run.to;
      if (existing?.from || existing?.until) $('repClock').value = existing.from || existing.until;
      drawRepeat();
      $('awayMsg').textContent = '';
      $('repForm').scrollIntoView({ block: 'nearest', behavior: calmMotion() ? 'auto' : 'smooth' });
      return;
    }
    awayCal.month = run.from.slice(0, 7);
    awayCal.start = run.from;
    awayCal.end = run.to !== run.from ? run.to : null;
    awayCal.mode = kind;
    awayCal.extra = run.people || [run.p];
    if (existing?.from || existing?.until) $('awayClock').value = existing.from || existing.until;
    $('awayReason').value = existing?.reason || '';
    drawAway();
    for (const b of $('awayPeople').querySelectorAll('[data-away]')) {
      const selected = (run.people || [run.p]).includes(b.dataset.away);
      b.setAttribute('aria-pressed', String(selected));
      b.dataset.awayOriginal = String(selected);
      b.dataset.awayEditing = String(selected);
    }
    $('awayMsg').textContent = 'Eintrag ausgewählt. Ändern und speichern.';
    $('awayEditor').scrollIntoView({ block: 'nearest', behavior: calmMotion() ? 'auto' : 'smooth' });
    return;
  }
  const raw = removeBtn?.dataset.awayRemove;
  if (!raw) return;
  const run = JSON.parse(raw);
  const who = (run.people || [run.p]).join(', ');
  if (
    run.weekly &&
    !confirmInlineRemove(
      removeBtn,
      `Nochmal tippen, um alle ${run.days.length} kommenden Termine (jeden ${AWAY_WEEKDAYS[run.weekday]}) für ${who} zu entfernen.`
    )
  )
    return;
  const before = { next: { days: absentDays, rules: absentRules.map(canonRule) }, days: run.days };
  storeAway(
    { days: withoutRun(absentDays, run, run.days), rules: absentRules.map(canonRule) },
    run.days,
    `${who}: entfernt.`
  ).then(ok => {
    if (ok) offerAwayUndo(before);
  });
});
