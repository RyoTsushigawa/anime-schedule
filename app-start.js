// Main page, part 10: start-up, data status, shortcuts, Listen-Check, links and their reports (app-views.js: transfer, views, welcome).
async function firstTabs() {
  try {
    if (localStorage.getItem('tabs')) return;
    const res = await fetch('tabs.json', { signal: AbortSignal.timeout(1500) });
    const list = res.ok ? await res.json() : null;
    if (
      Array.isArray(list) &&
      list.length &&
      list.every(t => t && /^\d+$/.test(t.gid) && typeof t.name === 'string' && Number.isFinite(t.start))
    )
      stash.set('tabs', JSON.stringify(list));
  } catch {}
}
let streamsAt = 0;
async function loadStreams() {
  streamsAt = Date.now();
  const res = await fetch('streams-de.json', { cache: 'no-cache' });
  streamsFile = await res.json();
  applyOwnReleases();
  setSheetNicks(nicknames, streamsDe?.status);
}
const streamsReady = loadStreams().catch(e => {
  console.warn('streams-de.json not loaded:', e);
  setNote(
    'streams',
    `${unreachable('Die Seite')}: die Stream-Daten wurden nicht geladen, daher kommen die Links von AniList, und Pausen und Rewatches fehlen.`
  );
});
// The jobs write breaks and airing times twice a day: a tab that stays open reads them again (a new evening, back
// after a while, "Aktualisieren", every 30 minutes). Without an answer the last ones stay.
async function refreshSiteData() {
  sharedAiringsFile = null;
  try {
    await loadStreams();
    setNote('streams', null);
  } catch {}
}
async function followSiteData() {
  if (Date.now() - streamsAt < 30 * 60000 || !canFollowMoves()) return;
  const before = JSON.stringify(streamsDe);
  await refreshSiteData();
  if (JSON.stringify(streamsDe) !== before && canFollowMoves()) render(...lastWeekRender, false, true);
}
setInterval(followSiteData, 60000);
const tabsReady = firstTabs()
  .then(() =>
    savedOrFresh('tabs', guckplanTabs, list => {
      tabs = list;
      load(true);
    })
  )
  .then(
    list => {
      tabs = list;
    },
    e => {
      console.warn('Sheet tabs not loaded:', e);
      setNote(
        'tabs',
        `${unreachable('Google Sheets')}: die Liste der Guckplan-Tabs ist unbekannt, daher wird „${FALLBACK_TAB.name}“ angezeigt.`
      );
    }
  );
// Trailer watch (set on the Season Preview): a row on its day. A static file of the site: read again when the tab
// comes back after a few minutes, so a time set meanwhile shows without a reload (no helper call)
let trailerWatchAt = 0;
function loadTrailerWatch() {
  trailerWatchAt = Date.now();
  return fetch('trailer-watch.json')
    .then(r => (r.ok ? r.json() : null))
    .then(
      v => {
        const changed = JSON.stringify(v) !== JSON.stringify(trailerWatch);
        trailerWatch = v;
        if (changed && lastWeekRender && view === 'week') redraw();
      },
      () => {}
    );
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && Date.now() - trailerWatchAt > 300000) loadTrailerWatch();
});
const ready = Promise.all([
  tabsReady,
  streamsReady,
  Promise.all([nicknamesReady, streamsReady]).then(() => {
    if (lastWeekRender && view === 'week') redraw();
  }),
  loadFallbackLinks().then(() => {
    if (lastWeekRender && view === 'week') redraw();
  }),
  loadTrailerWatch(),
  loadLinkFixes().then(() => {
    if (linkFixes.length && lastWeekRender && view === 'week') redraw();
  }),
  loadMoves().then(() => {
    movesSeen = movesStamp();
    if (lastWeekRender && view === 'week') redraw();
  })
]);
accountLoading = !!auth || !!malLoginCode;
const accountLoad = (async () => {
  if (malLoginCode) {
    const account = await MAL.exchange(malLoginCode);
    accounts = accounts.filter(a => a.provider !== 'mal' || a.name !== account.name);
    accounts.push(account);
    auth = account;
    saveAccounts();
    updateConnect();
  }
  await loadMe();
})()
  .catch(e => {
    console.warn('List account not loaded:', e);
    if (malLoginCode) notice(e.message);
  })
  .finally(() => {
    accountLoading = false;
    syncSavingButtons();
  });
ready.then(() => accountLoad.then(() => load(true)));
// updateConnect() and the first load() run at the end of app-views.js, once every part of the page is defined
let updateWaiting = false;
let reloadPage = () => location.reload();
const inTheMiddleOfSomething = () =>
  !!document.querySelector('dialog[open]') ||
  searching() ||
  selecting ||
  bulkSaving ||
  pendingChanges.size > 0 ||
  !!scoreSaving ||
  $('moveButtons').checked ||
  (!$('notice').hidden && !$('noticeUndo').hidden);
function reloadWhenAway() {
  if (!updateWaiting || document.visibilityState !== 'hidden' || inTheMiddleOfSomething()) return;
  try {
    sessionStorage.setItem('resumePlace', JSON.stringify({ weekOffset, range, pickedDay, y: scrollY }));
  } catch {}
  reloadPage();
}
document.addEventListener('visibilitychange', reloadWhenAway);
if ('serviceWorker' in navigator) {
  const hadWorker = !!navigator.serviceWorker.controller;
  navigator.serviceWorker
    .register('sw.js')
    .then(reg => {
      let lastUpdateCheck = Date.now();
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState !== 'visible' || Date.now() - lastUpdateCheck < 60000) return;
        lastUpdateCheck = Date.now();
        reg.update().catch(() => {});
      });
    })
    .catch(e => console.warn('No offline copy:', e));
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (hadWorker) {
      updateWaiting = true;
      $('update').hidden = false;
      reloadWhenAway();
    }
  });
}
$('updateReload').onclick = () => {
  try {
    sessionStorage.setItem('resumePlace', JSON.stringify({ weekOffset, range, pickedDay, y: scrollY }));
  } catch {}
  reloadPage();
};
// When the newest feature went live: set it with each new feature (the Patch-Notes show the time since)
const LAST_FEATURE = {
  at: '2026-12-30T17:30:00Z',
  name: 'Offizielle Release-Zeit einer Serie selbst eintragen'
};
const PATCH_NOTES = [
  {
    id: '2026-12-14',
    title: 'Klarere Wege durch den Plan',
    items: [
      'Neu hier: Ohne gewählten Namen zeigt der Plan die ganze Gruppe; im Willkommen gibt es „Nur ansehen“.',
      'Verspätungen eintragen braucht jetzt eine Anmeldung (AniList/MAL, Discord oder Name und PIN), wie die Pinnwand.',
      'Mehr ist nach Plan, Season, Taler & Profil und Sonstiges sortiert. Das Personen-Symbol heißt „Person und Konten“.',
      'Bearbeiten: Edit ist nach dem Neuladen aus, zeigt beim Bearbeiten alle Serien und sagt nach dem Öffnen eines Bearbeiter-Links, ob er gilt. Skip ist ein Kästchen, gespeichert wird mit „Auswahl skippen“.'
    ]
  },
  {
    id: '2026-11-29',
    title: 'Jahres-Awards mit eigenen Kategorien, Season-Wetten & mehr Taler',
    items: [
      'Awards: Jetzt auch als Jahres-Show („Jahr 20XX“ über alle Seasons des Jahres) und mit eigenen Kategorien (Anime, Figur oder Freitext), die vor dem Auflösen frei hinzugefügt oder entfernt werden können.',
      'Anime-Börse: Neues Wettbüro für Season-Wetten (Start-Score → End-Score, Ziel-Score & Kombi-Wetten bis 15×, auch schon für die nächste Season) sowie Tages-Wetten auf den nächsten Schlusskurs (1,9×).',
      'Mehr Taler verdienen: Höhere Belohnungen bei Quiz, Cover- & Titel-Rätsel, jetzt auch Taler beim Inhalts-Rätsel, bei Troddl-Reviews (+25), im Season Club (+30 für Jar & Draft) und bis zu 300 Taler bei der Season Preview.',
      'Mehr-Menü: Patch-Notes und „Benachrichtigungen entfernen“ direkt im Mehr-Menü.'
    ]
  },
  {
    id: '2026-11-18',
    title: 'Troddl: your own reviews, Metacritic style',
    items: [
      'New in Mehr › Spaß: Troddl. Everyone picks a pen name of their own (the others only ever see it) and writes real reviews: a score from 0 to 100 and at least 300 characters.',
      'Each show gets a Troddlrating, the average of your scores, once two of you reviewed it. Hover a show’s name in Zeitplan, Catch-up or Other to see it with the latest review; „Alle Reviews“ opens the full page, sorted by season, to read again after the season.'
    ]
  },
  {
    id: '2026-11-16',
    title: 'A calmer header, a Wartung menu and safer plan changes',
    items: [
      'The top row is lighter: the ? sits next to the name, Spiele and Mehr are icons. Your person is at the top of the account menu (switch on „Person schnell wechseln“ to keep it in the row). The week arrows sit at both ends of the day strip.',
      'Mehr is a compact grid (Season, Spaß, Plan, Sonstiges). Every check – Plan-Check, Seriendaten, Datenstand, Folgennummern, Discord-Zustellung – is now in Mehr › Wartung, not in the plan.',
      'Each day shows what you need daily (Verspätung, Alle gesehen, Abwesend); the rest is behind ⋯. Planänderungen and Folgen skippen are in the ⋯ next to the day strip. Non-seasonal is now „Other“, editing offers 1× or ∞.',
      'Saving the plan shows „Speichert… / Gespeichert“, keeps changes others made in the meantime and explains a conflict instead of overwriting it. Skipping several shows shows how the evening changes first and can be undone in one click.',
      'Season Preview: a sequel whose first season you never started now suggests „Nein“, and in the last two weeks before a season the Season Preview is linked right on the plan.'
    ]
  },
  {
    id: '2026-11-14',
    title: 'Easier to find your way: tidy menus, help next to the name, automatic double episodes',
    items: [
      'New here? A short welcome on the first visit: pick your name, how a row works, and that connecting a list is optional. The help (the ? next to the name, on phones next to the logo) can show it again under „Erste Schritte“.',
      'Settings are tidy: only real settings, the on/off options as switches right away, Streaming, Lesbarkeit and saving settings folded below. List tools moved to the account menu, plan and Discord tools to Mehr › Plan & Discord.',
      'The plan notices on its own when a show has ended (no more „unbestätigt“ after a finale), and when two episodes air together or an episode runs long: it gets two slots and a tag like „Doppel-Premiere“.',
      "Anime-Börse: limit orders (buy or sell automatically when a closing price reaches your limit). The daily Discord post adds yesterday's biggest Börse winner and loser, and before a new season who still has open Season Preview votes.",
      'Wrapped shows your Börse result and how many of your 12-point Awards picks won. Awards: a voting deadline at the start of the next season, and categories can be skipped.',
      'Moving a show „Bis …“ several weeks, with warnings for clashes and for slots before the episode is out; absences show which shows they affect and can be undone.'
    ]
  },
  {
    id: '2026-11-13',
    title: 'Awards, a daily quiz, recurring absences and many new tools',
    items: [
      'Seasonal Anime Awards, rebuilt: 22 categories like the Crunchyroll Awards (genres, characters, music, a Ceddl of the Year from candidates collected over the season), 12, 10 and 8 points per category, and after „Auflösen“ a Eurovision-style show, vote by vote. Voting is together: everyone fills in a ballot, it stays secret until „Auflösen“, then everyone sees who won. The new Ruhmeshalle lists the winners of all past seasons.',
      "New: the Anime-Börse (Mehr › Anime-Börse). Trade shares of the season's anime with play money all season long. Prices move daily with AniList and your own ratings (drops hurt, the earlier the more), with graphs, and Wall Street rules: a fee per order, sale money the next day, short selling and circuit breakers.",
      'New game: the daily Anime-Quiz, five questions about the shows in the Guckplan, the same for everyone. The games page now has four games.',
      'Titel-Rätsel: any common English word counts as a guess, Hard mode is solvable, and it still works when AniList is unreachable. Inhalts-Rätsel got an archive of past days and stats.',
      "Games load more reliably: fewer AniList requests, a clear message when a blocker stops AniList, and a „Neu laden“ button when a game can't start.",
      'Absences: the calendar has tabs for single days, recurring absences (every Tuesday from 20:00, for example) and a week overview. Click an absence note to see why someone is away.',
      "„Startet bald“ in the last weeks of a season: the next season's premieres that got „Ja“ votes, with their dates.",
      'Wrong stream link? Day menu › „Falschen Link melden“. Reports go to a queue where the plan owner checks and fixes them for everyone.',
      'Search box „Nachschlagen“: find any anime (nicknames work too) and see where and when it runs.',
      'Settings: Lesbarkeit (larger text, higher contrast), Datenstand, Sync-Verlauf, Listen-Check for your AniList, and an AniList ↔ MAL comparison.',
      'Catch-up: pin shows to the top. Season Preview: votes are kept as drafts, sequels of shows you watched are suggested, and your filter is remembered.',
      'Watch Planner: „Aus Abwesenheiten“ marks the evenings people are away.'
    ]
  },
  {
    id: '2026-11-10',
    title: 'Long episodes, clearer days and a tidier editor',
    items: [
      'Long episodes: „Lang“ in the move dialog gives an episode two slots, and later shows move back 30 minutes. LiveChart notes such as „Double-length premiere“ are picked up automatically. A „Lang“ tag marks the episode, and pushed times are coloured.',
      '„Doppelt“ now also takes two slots, survives dragging and the day editor, and shows as „(x2)“ in the Discord message.',
      'Absences: on a show that still runs, the names of absent watchers are struck through. „ab“/„bis“ absences are checked at the time a show is really watched, after delays and long episodes.',
      'Recap weeks are named „Recap“ in the Discord message; a plain break stays „Pause“.',
      '„Pause überspringen“ is now a small icon on the day heading, next to delay and absence.',
      'The move dialog is grouped into where, how and actions. „Edit“ moved to the top row, so the header stays at two lines.',
      "The daily Discord post is started by the Cloudflare helper at 08:50 and posted at 09:00, since GitHub's own timer proved unreliable.",
      'Help: new sections on the day icons, absences, pauses and long episodes.',
      "Pause rows share one „Pause“ label, with the reason (Recap, Skip, Abwesend) as a tag next to the show. The day's edit button is a pencil icon."
    ]
  },
  {
    id: '2026-11-09',
    title: 'Calendar, Discord and a cleaner schedule',
    items: [
      'New absence calendar: mark one day or a date range, including absences starting or ending at a particular time. A legend, clearer selection and a Today shortcut make it easier to use.',
      'Weekly absences: repeat a selected day for 12 weeks, see recurring dates grouped in the list and remove the series together.',
      'The watch plan and Discord messages take absences into account. If too few people are available, affected shows are skipped and later watch slots can move up.',
      'Broadcast breaks and recap episodes now appear as pauses. A day-specific option automatically moves later shows into free slots while respecting fixed times.',
      'Daily Discord schedule posts at 09:00 German time can ping the weekday role, use custom anime nicknames and show which titles dropped out of today’s plan.',
      'Nickname editing is available both in the Discord day view and in Settings: filter by weekday (including shows on break), search titles or show every anime in the season. Suggested names are only saved when confirmed.',
      'Discord messages now follow the group’s layout, with tidier formatting, short reasons and emote support.',
      'Settings, schedule controls, dialogs and the Watch Planner received a more consistent pill design, spacing and mobile styling.'
    ]
  },
  {
    id: '2026-11-08',
    title: 'Skips, absences and catching up',
    items: [
      'A show can be skipped for a week. When the slot becomes empty, later shows move up unless you select „Beim Skip Zeiten beibehalten“.',
      'Away for a day? It can be marked now. Shows left with just one watcher are skipped (MaRyo counts as two), and the evening moves up.',
      "Double episodes: last week's episode can come along in this week's slot.",
      'Catch-up shows can be put into the plan. They show up as "Nachholen" on their day.',
      'Two shows sharing a slot can be moved or skipped together.',
      'Shows dragged to a new place land in 30-minute steps.',
      'Edit windows are tidier: "Once" is for this week only, "Permanent" for every week from now on.'
    ]
  }
];
const NOTES_KEY = 'notesSeen';
// how long ago, as „3 Tagen, 4 Std.“ / „2 Std. 15 Min.“ / „5 Min.“ (short: only the largest part)
function sinceText(at, short = false, now = Date.now()) {
  const min = Math.max(0, Math.floor((now - Date.parse(at)) / 60000));
  const d = Math.floor(min / 1440),
    h = Math.floor((min % 1440) / 60),
    m = min % 60;
  const parts = d
    ? [`${d} ${d === 1 ? 'Tag' : 'Tagen'}`, h && `${h} Std.`]
    : h
      ? [`${h} Std.`, m && `${m} Min.`]
      : [`${m} Min.`];
  return 'vor ' + (short ? parts[0] : parts.filter(Boolean).join(d ? ', ' : ' '));
}
function drawFeatureTimer() {
  $('notesTimer').textContent = `Letztes neues Feature (${LAST_FEATURE.name}): ${sinceText(LAST_FEATURE.at)}`;
}
drawFeatureTimer();
setInterval(() => {
  if (!document.hidden) drawFeatureTimer();
}, 60000);
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) drawFeatureTimer();
});
function showNotes(list) {
  drawFeatureTimer();
  $('notesList').innerHTML = list
    .map(
      n => `<section class="notes-entry"><h3>${esc(n.title)}<span>${esc(new Date(n.id + 'T12:00').toLocaleDateString('de-DE', { day: 'numeric', month: 'short', year: 'numeric' }))}</span></h3>
    <ul>${n.items.map(i => `<li>${esc(i)}</li>`).join('')}</ul></section>`
    )
    .join('');
  $('notesDlg').showModal();
  $('notesDlg').scrollTop = 0;
}
function newNotes() {
  const newest = PATCH_NOTES[0]?.id;
  if (!newest) return;
  let seen = null;
  try {
    seen = localStorage.getItem(NOTES_KEY);
    localStorage.setItem(NOTES_KEY, newest);
  } catch {
    return;
  }
  if (!seen && !returningVisitor) return;
  const fresh = PATCH_NOTES.filter(n => !seen || n.id > seen);
  if (fresh.length && !document.querySelector('dialog[open]')) showNotes(fresh);
}
// N39 Datenstand: when each source was last updated, and whether a saved copy is in use
const ago = time => {
  if (!time) return 'unbekannt';
  const d = new Date(time);
  return `${germanDate(d)}, ${clockHM.format(d)}`;
};
// Save only these explicit editors; the shortcut never marks episodes or submits other dialogs.
document.addEventListener('keydown', event => {
  if (
    event.defaultPrevented ||
    event.repeat ||
    event.isComposing ||
    event.key !== 'Enter' ||
    !(event.ctrlKey || event.metaKey) ||
    event.altKey
  )
    return;
  const dialog = event.target.closest?.('#moveDlg[open], #dayDlg[open]');
  if (!dialog || dialog.saveToken || dialog.getAttribute('aria-busy') === 'true') return;
  const button = $(dialog.id === 'moveDlg' ? 'moveSave' : 'daySave');
  if (!button || button.disabled) return;
  event.preventDefault();
  button.click();
});
document.addEventListener('click', event => {
  const button = event.target.closest('[data-plan-diagnostic]');
  if (button?.disabled) return;
  if (!button) return;
  const { week, shows } = JSON.parse(button.dataset.planDiagnostic);
  const picker = $('planDiagnosticShow'),
    report = $('planDiagnosticText'),
    status = $('planDiagnosticStatus');
  const dialog = $('planDiagnosticDlg');
  const id = value => (Number.isSafeInteger(value) && value > 0 ? value : 'unbekannt');
  let weekTime;
  try {
    weekTime = JSON.parse(localStorage.getItem('week:' + week))?.time;
  } catch {}
  picker.replaceChildren(...shows.map((show, i) => new Option(show.title, i)));
  const draw = () => {
    const show = shows[picker.selectedIndex];
    const mal = show.mal || fallbackLinks.byAnilist[show.aniList]?.malId;
    report.value = [
      'Seriendaten · ' + show.title,
      'AniList-ID: ' + id(show.aniList),
      'MyAnimeList-ID: ' + id(mal),
      'Quelle im Plan: ' + show.source,
      'AniList-Wochendaten geladen: ' + ago(weekTime),
      'LiveChart-Datenstand: ' + ago(streamsDe?.statusUpdated || streamsDe?.generated),
      'Guckplan zuletzt geladen: ' + ago(dataStamps.get('sheet'))
    ].join('\n');
    status.textContent = '';
  };
  picker.onchange = draw;
  $('planDiagnosticCopy').onclick = async () => {
    const text = report.value;
    try {
      await navigator.clipboard.writeText(text);
      flashCopied($('planDiagnosticCopy'));
      if (dialog.open && report.value === text) status.textContent = 'Bericht kopiert.';
    } catch {
      if (!dialog.open || report.value !== text) return;
      report.focus();
      report.select();
      status.textContent = 'Bericht markiert. Du kannst ihn manuell kopieren.';
    }
  };
  draw();
  dialog.showModal();
});
let readinessRun = 0;
document.addEventListener('click', async event => {
  if (!event.target.closest('#planReadinessButton')) return;
  const run = ++readinessRun;
  const dialog = $('planReadinessDlg'),
    status = $('planReadinessStatus'),
    list = $('planReadinessList');
  const current = () => dialog.open && run === readinessRun;
  const first = new Date(),
    end = new Date(first);
  end.setDate(first.getDate() + 6);
  const from = isoDay(first),
    to = isoDay(end);
  const offsets = weekStart(1) <= end ? [0, 1] : [0];
  list.replaceChildren();
  status.textContent = 'Guckplan und Sendetermine werden geprüft …';
  dialog.showModal();
  const results = await Promise.allSettled(
    offsets.map(async offset => {
      const start = weekStart(offset),
        previous = new Date(start);
      previous.setDate(start.getDate() - 7);
      const needed = new Map();
      for (
        let d = new Date(previous);
        d < new Date(start.getFullYear(), start.getMonth(), start.getDate() + 7);
        d.setDate(d.getDate() + 1)
      )
        for (const tab of activeTabs(tabs, d)) needed.set(tab.gid, tab);
      const [items, plans] = await Promise.all([
        Promise.all([fetchWeek(previous), fetchWeek(start)]),
        Promise.all([...needed.values()].map(async tab => [tab.gid, await sheetFor(tab)]))
      ]);
      if (!current()) return [];
      if (!plans.length || ![...plans].some(([, plan]) => plan.people.length)) throw Error('Missing Guckplan');
      return render(items.flat(), start, new Map(plans), true, false, null, true)
        .filter(issue => !issue.date || (issue.date >= from && issue.date <= to))
        .map(issue => ({ ...issue, offset }));
    })
  );
  if (!current()) return;
  const issues = results.flatMap(result => (result.status === 'fulfilled' ? result.value : []));
  const seen = new Set();
  for (const { show, slot, date, reason, offset } of issues) {
    const title = show.english || show.romaji;
    const key = JSON.stringify([show.romaji || title, date, reason]);
    if (seen.has(key)) continue;
    seen.add(key);
    const row = document.createElement('li');
    const label = document.createElement('b');
    label.textContent = title;
    const detail = document.createElement('span');
    detail.textContent = (date ? shortDate(date) + ' · ' : '') + reason;
    row.append(label, detail);
    if (canMove()) {
      const edit = document.createElement('button');
      edit.type = 'button';
      edit.className = 'pill';
      edit.textContent = 'Slot bearbeiten';
      edit.dataset.moveTitle = show.romaji || title;
      edit.dataset.moveName = title;
      edit.dataset.tag = slot?.tag || '';
      edit.dataset.time = slot?.time || '';
      edit.onclick = async () => {
        dialog.close();
        weekOffset = offset;
        setRange('week');
        await load();
        if (view === 'week' && weekOffset === offset) openMoveDialog(edit);
      };
      row.append(edit);
    }
    list.append(row);
  }
  status.textContent = results.every(result => result.status === 'rejected')
    ? 'Der Zeitraum konnte nicht geprüft werden.'
    : results.some(result => result.status === 'rejected') || !streamsDe
      ? 'Ein Teil der Daten konnte nicht geprüft werden.'
      : seen.size
        ? seen.size + ' Hinweise'
        : 'Für diesen Zeitraum sind keine offenen Punkte bekannt.';
});
// One baseline per person and week. Keep it until the user acknowledges the changes.
function scheduleInboxEntries(days) {
  return Object.fromEntries(
    days.flatMap(day =>
      day.rows.flatMap(row => {
        const title = row.show?.english || row.show?.romaji;
        if (!title || row.extra || row.fallback) return [];
        const key = norm(row.show.romaji || title);
        const at = row.watchAt ?? row.plannedAt;
        const time = !row.pause && Number.isFinite(at) ? clockHM.format(new Date(at)) : '';
        return [[key, { title, day: isoDay(day.date), time, paused: !!row.pause }]];
      })
    )
  );
}
let scheduleInboxRun = 0;
document.addEventListener('click', async event => {
  if (!event.target.closest('#scheduleInboxButton')) return;
  const run = ++scheduleInboxRun,
    person = soloPerson,
    start = weekStart(weekOffset);
  const dialog = $('scheduleInboxDlg'),
    status = $('scheduleInboxStatus');
  const list = $('scheduleInboxList'),
    read = $('scheduleInboxRead');
  const current = () => dialog.open && run === scheduleInboxRun;
  list.replaceChildren();
  read.hidden = true;
  status.textContent = 'Aktueller Guckplan wird geprüft …';
  dialog.showModal();
  try {
    await ready;
    const previous = new Date(start);
    previous.setDate(start.getDate() - 7);
    const end = new Date(start);
    end.setDate(start.getDate() + 6);
    const needed = new Map([previous, start, end].flatMap(day => activeTabs(tabs, day).map(tab => [tab.gid, tab])));
    const [airings, plans] = await Promise.all([
      Promise.all([downloadAirings(previous), downloadAirings(start)]),
      Promise.all([...needed.values()].map(async tab => [tab.gid, await loadPlan(tab, true, { fresh: true })]))
    ]);
    if (!current()) return;
    if (!plans.some(([, plan]) => plan.people.includes(person))) {
      status.textContent = 'Für ' + person + ' gibt es keinen Plan in dieser Woche.';
      return;
    }
    const entries = scheduleInboxEntries(
      render(airings.flat(), start, new Map(plans), true, false, null, false, person)
    );
    const key = 'scheduleInbox:v1:' + JSON.stringify([SHEET, person, isoDay(start)]);
    const prior = JSON.parse(localStorage.getItem(key) || 'null');
    const save = () => localStorage.setItem(key, JSON.stringify({ ...prior, ...entries }));
    if (!prior) {
      save();
      status.textContent = person + ' · Erster Vergleichspunkt gespeichert.';
      return;
    }
    for (const [id, row] of Object.entries(entries)) {
      const old = Object.hasOwn(prior, id) ? prior[id] : null;
      const change = !old
        ? 'Neu im Plan'
        : row.paused && !old.paused
          ? 'Pausiert'
          : !row.paused && old.paused
            ? 'Wieder im Plan'
            : row.day !== old.day || row.time !== old.time
              ? 'Verschoben'
              : '';
      if (!change) continue;
      const item = document.createElement('li');
      item.textContent = row.title + ' · ' + change + ' · ' + shortDate(row.day) + (row.time ? ' · ' + row.time : '');
      list.append(item);
    }
    status.textContent =
      person + ' · ' + (list.children.length ? list.children.length + ' Änderungen' : 'Keine Änderungen');
    read.hidden = !list.children.length;
    read.onclick = () => {
      try {
        save();
        list.replaceChildren();
        read.hidden = true;
        status.textContent = 'Änderungen als gelesen markiert.';
      } catch {
        status.textContent = 'Lesestand konnte nicht gespeichert werden.';
      }
    };
  } catch {
    if (current())
      status.textContent =
        'Planänderungen konnten gerade nicht geprüft werden. Der letzte Vergleichspunkt bleibt erhalten.';
  }
});
function drawMalSyncRecoveries() {
  const el = (tag, properties) => Object.assign(document.createElement(tag), properties);
  const jobs = recoverableMalSyncs().filter(q => q.source === accountKey(auth));
  $('malSyncRecoveries').hidden = !jobs.length && !$('malSyncRecoveryStatus').textContent;
  $('malSyncRecoveryList').replaceChildren(
    ...jobs.map(job => {
      const li = el('li', { className: 'failed' });
      li.append(el('b', { textContent: job.title }), el('small', { textContent: job.target }));
      const retry = el('button', { type: 'button', className: 'pill', textContent: 'MAL-Abgleich wiederholen' });
      retry.onclick = async () => {
        retry.disabled = discard.disabled = true;
        $('malSyncRecoveryStatus').textContent = 'Prüft beide Listen…';
        try {
          await recoverMalSync(job);
          $('malSyncRecoveryStatus').textContent = 'MAL-Abgleich abgeschlossen.';
        } catch (e) {
          $('malSyncRecoveryStatus').textContent = notSaved(e);
        }
        drawSyncHistory();
      };
      const discard = el('button', { type: 'button', className: 'pill', textContent: 'Verwerfen' });
      discard.onclick = () => {
        clearMalRecovery(job.key, job.at);
        $('malSyncRecoveryStatus').textContent = '';
        drawSyncHistory();
      };
      li.append(retry, discard);
      return li;
    })
  );
}
function drawSyncHistory() {
  drawMalSyncRecoveries();
  let list = stash.json(SYNC_LOG, []);
  const what = e =>
    e.kind === 'planDrop'
      ? e.ok
        ? 'Guckplan: Nein bestätigt'
        : 'Guckplan nicht bestätigt: ' + e.error
      : e.removed
        ? `Von der Liste genommen (${e.from === 'catchup' ? 'Catch-up' : 'Listen-Check'})`
        : e.ok
          ? [
              e.score !== undefined
                ? `Wertung ${e.score}`
                : e.status === 'DROPPED'
                  ? 'gedroppt'
                  : e.from !== e.to
                    ? `Folge ${e.from ?? 0} → ${e.to}`
                    : `Folge ${e.to}`,
              e.note
            ]
              .filter(Boolean)
              .join(' · ')
          : `Nicht gespeichert${e.to != null ? ` (Folge ${e.to})` : ''}: ${e.error}`;
  $('syncList').innerHTML = list.length
    ? list
        .map(
          e =>
            `<li class="${e.ok ? 'ok' : 'failed'}"><b>${e.ok ? '✓' : '✕'} ${esc(e.title)}</b><span>${esc(what(e))}</span><small>${esc(ago(e.at))}${e.account ? ' · ' + esc(e.account) : ''}</small></li>`
        )
        .join('')
    : '<li class="muted">Noch nichts gespeichert.</li>';
  const retry = $('syncPlanRetry');
  if (retry) retry.hidden = !recoverablePlanDrops().length;
}
// N24 Listen-Check: problems in an AniList list, each with a link to fix it there. Only "Nicht in deinem Guckplan"
// changes something, and only on request: a show on the list as watching although the Guckplan says "Nein" for
// you (left over from before 12 Nov, when ✓ in the group view could tick other people's shows into your list)
// can be taken off the connected list.
const HEALTH_QUERY = `query ($user: String) { MediaListCollection(userName: $user, type: ANIME, status_in: [CURRENT, REPEATING, PAUSED, COMPLETED, PLANNING]) {
  lists { entries { id status progress updatedAt media { id status episodes siteUrl synonyms title { romaji english } } } } } }`;
const HEALTH_STALE_DAYS = 90;
function listHealth(entries, planned, now = Date.now(), notMine = []) {
  const title = m => m.title.english || m.title.romaji;
  const stale = [],
    beyond = [],
    incomplete = [],
    missing = [],
    stray = [];
  // this season's Guckplan shows that aren't yours, but are on your list as watching (or paused)
  for (const e of entries) {
    if (!['CURRENT', 'REPEATING', 'PAUSED'].includes(e.status)) continue;
    const titles = [e.media.title.romaji, e.media.title.english, ...(e.media.synonyms || [])].filter(Boolean);
    const show = notMine.find(s => titleMatches([s.romaji, s.english], titles));
    if (show)
      stray.push({
        m: e.media,
        entry: e.id,
        text: `Bei Folge ${e.progress || 0} auf „${e.status === 'PAUSED' ? 'Pausiert' : 'Schaue ich'}“, im Guckplan steht bei dir „${show.votes?.[show.person] || 'Nein'}“`
      });
  }
  for (const { status, progress, updatedAt, media: m } of entries) {
    if (
      status === 'CURRENT' &&
      m.status === 'FINISHED' &&
      updatedAt &&
      now - updatedAt * 1000 > HEALTH_STALE_DAYS * 864e5
    )
      stale.push({
        m,
        text: `Seit ${Math.floor((now - updatedAt * 1000) / 864e5)} Tagen nicht weitergeschaut, bei Folge ${progress || 0}${m.episodes ? ' von ' + m.episodes : ''}`
      });
    if (m.episodes && progress > m.episodes)
      beyond.push({ m, text: `Fortschritt ${progress}, die Serie hat nur ${m.episodes} Folgen` });
    if (status === 'COMPLETED' && m.episodes && (progress || 0) < m.episodes)
      incomplete.push({ m, text: `Abgeschlossen, aber nur ${progress || 0} von ${m.episodes} Folgen abgehakt` });
  }
  const onList = new Set(
    entries
      .flatMap(e => [e.media.title.romaji, e.media.title.english, ...(e.media.synonyms || [])])
      .filter(Boolean)
      .map(norm)
  );
  for (const show of planned)
    if (![show.romaji, show.english].some(t => t && onList.has(norm(t))))
      missing.push({ show, text: 'Im Guckplan, aber nicht auf der Liste' });
  return [
    ['Vergessen?', 'Noch auf „Schaue ich“, obwohl die Serie längst fertig ist', stale],
    ['Mehr Folgen als die Serie hat', '', beyond],
    ['Unvollständig abgeschlossen', '', incomplete],
    ['Fehlt auf der Liste', 'Serien aus deinem Guckplan dieser Season', missing],
    [
      'Nicht in deinem Guckplan',
      'Auf der Liste, obwohl du sie laut Guckplan nicht schaust. Bis zum 12. Nov. konnte ein ✓ in der Gruppenansicht fremde Serien in deine Liste schreiben.',
      stray
    ]
  ].map(([name, note, items]) => ({
    name,
    note,
    items: items.sort((a, b) =>
      (a.m ? title(a.m) : a.show.english || a.show.romaji).localeCompare(
        b.m ? title(b.m) : b.show.english || b.show.romaji
      )
    )
  }));
}
async function drawHealth() {
  const person = ownPerson();
  const anilistName =
    auth && auth.provider !== 'mal'
      ? auth.name
      : (profileList[person] || []).find(a => (a?.provider || 'anilist') === 'anilist')?.name;
  $('healthList').innerHTML = '';
  if (!anilistName) {
    $('healthIntro').textContent =
      'Melde dich mit AniList an (oder trag unter „Wer ist wer“ ein AniList-Konto ein), dann wird die Liste geprüft.';
    return;
  }
  $('healthIntro').textContent = `Prüfe die AniList-Liste von ${anilistName} …`;
  try {
    const entries = (await anilist(HEALTH_QUERY, { user: anilistName })).MediaListCollection.lists.flatMap(
      l => l.entries
    );
    const sheet = lastWeekRender ? [...lastWeekRender[2].values()].find(s => s?.people?.includes(person)) : null;
    const mine = sheet && person ? new Set(picks(sheet, person).keys()) : new Set();
    const planned = [...mine].filter(s => !s.hidden);
    // the season's shows this person doesn't watch (an empty or "Default" vote counts as not watching)
    const notMine =
      sheet && person
        ? sheet.shows.filter(s => !s.hidden && !mine.has(s) && !watchesAlone(s, person)).map(s => ({ ...s, person }))
        : [];
    const groups = listHealth(entries, planned, Date.now(), notMine),
      found = groups.reduce((n, g) => n + g.items.length, 0);
    const canRemove = !!auth && auth.provider !== 'mal' && auth.name.toLowerCase() === anilistName.toLowerCase();
    $('healthIntro').textContent = found
      ? `${entries.length} Einträge von ${anilistName} geprüft · ${found} ${found === 1 ? 'Hinweis' : 'Hinweise'}. Ändern geht auf AniList.`
      : `${entries.length} Einträge von ${anilistName} geprüft: alles in Ordnung ✓`;
    $('healthList').innerHTML = groups
      .filter(g => g.items.length)
      .map(
        g =>
          `<section><h3>${esc(g.name)} <span>${g.items.length}</span></h3>${g.note ? `<p class="muted">${esc(g.note)}</p>` : ''}<ul class="data-list">${g.items
            .map(i =>
              i.m
                ? `<li${i.entry ? ` data-stray="${i.entry}" data-media="${i.m.id}"` : ''}><a href="${safeUrl(i.m.siteUrl)}" target="_blank" rel="noopener"><b>${esc(i.m.title.english || i.m.title.romaji)}</b></a><span>${esc(i.text)}</span>${i.entry && canRemove ? '<span class="repair-actions"><button type="button" class="pill" data-stray-remove>Von meiner Liste nehmen</button></span>' : ''}</li>`
                : `<li><b>${esc(i.show.english || i.show.romaji)}</b><span>${esc(i.text)}</span></li>`
            )
            .join('')}</ul></section>`
      )
      .join('');
  } catch (e) {
    $('healthIntro').textContent = failText(e, 'Die Liste konnte nicht geladen werden');
  }
}
$('healthList').addEventListener('click', async event => {
  const button = event.target.closest('[data-stray-remove]');
  if (!button) return;
  const row = button.closest('[data-stray]'),
    title = row.querySelector('b').textContent;
  if (
    !(await askConfirm(
      `„${title}“ von deiner AniList-Liste nehmen? Der Eintrag mit deinem Fortschritt wird gelöscht.`,
      'Entfernen'
    ))
  )
    return;
  button.disabled = true;
  try {
    await anilistAsMe('mutation ($id: Int) { DeleteMediaListEntry(id: $id) { deleted } }', {
      id: Number(row.dataset.stray)
    });
    const mediaId = Number(row.dataset.media);
    knownEntries.delete(mediaId);
    myProgress.delete(mediaId);
    rememberEntryWrite(mediaId);
    notOnList.add(mediaId);
    invalidateAccount(auth);
    logSync({ mediaId, title, account: 'AniList ' + auth.name, ok: true, removed: true });
    row.querySelector('.repair-actions').textContent = '✓ Von der Liste genommen';
    if (view === 'catchup') load(true);
  } catch (e) {
    button.disabled = false;
    button
      .closest('.repair-actions')
      .append(Object.assign(document.createElement('small'), { textContent: ' ' + failText(e, 'Nicht gelöscht') }));
  }
});
$('accountCheckButton').onclick = () => {
  showSettings(false);
  $('accountCheckDlg').showModal();
  checkListConnection();
};
$('accountCheckRetry').onclick = checkListConnection;
// U57 Stream-Links kopieren: the day's links as text, e.g. for Discord
$('list').addEventListener('click', async event => {
  const button = event.target.closest('[data-copy-links]');
  if (!button) return;
  let rows = [];
  try {
    rows = JSON.parse(button.dataset.copyLinks);
  } catch {}
  const text = rows.map(([title, url]) => `${title}: ${url}`).join('\n');
  if (!text) return;
  try {
    await navigator.clipboard.writeText(text);
    notice(rows.length === 1 ? 'Stream-Link kopiert' : `${rows.length} Stream-Links kopiert`);
  } catch {
    // no clipboard access: show the links selected in the site's dialog to copy by hand
    const dlg = document.createElement('dialog');
    dlg.className = 'dlg ask-dlg';
    dlg.innerHTML =
      '<form method="dialog"><p class="ask-text">Zum Kopieren markieren:</p><textarea readonly rows="6"></textarea><div class="dlg-row dlg-foot"><button class="pill primary">Fertig</button></div></form>';
    dlg.querySelector('textarea').value = text;
    dlg.addEventListener('close', () => dlg.remove());
    document.body.append(dlg);
    dlg.showModal();
    dlg.querySelector('textarea').select();
  }
});
// Awards-Merkzettel: a show or episode noted for the season's Awards (localStorage "awards-notes", this browser
// only; awards.html lists them above the ballot). The season is the one the day belongs to.
$('list').addEventListener('click', event => {
  const button = event.target.closest('[data-awards-note]');
  if (!button) return;
  const { day, shows } = JSON.parse(button.dataset.awardsNote);
  const [year, month] = day.split('-').map(Number);
  const season = ['Winter', 'Frühling', 'Sommer', 'Herbst'][Math.floor((month - 1) / 3)] + ' ' + year;
  $('awardsNoteShow').replaceChildren(...shows.map(([title, ep], i) => new Option(`${title} · Folge ${ep}`, i)));
  $('awardsNoteText').value = '';
  $('awardsNoteStatus').textContent = '';
  $('awardsNoteSeason').textContent = season;
  $('awardsNoteSave').onclick = () => {
    const [title, ep] = shows[$('awardsNoteShow').selectedIndex];
    let notes = [];
    try {
      notes = JSON.parse(localStorage.getItem('awards-notes')) || [];
      if (!Array.isArray(notes)) notes = [];
      notes.push({ season, title, ep, note: $('awardsNoteText').value.trim().slice(0, 120), at: Date.now() });
      localStorage.setItem('awards-notes', JSON.stringify(notes.slice(-200)));
    } catch {
      $('awardsNoteStatus').textContent = 'Speichern ist in diesem Browser gerade nicht möglich.';
      return;
    }
    $('awardsNoteDlg').close();
    notice('Gemerkt: steht bei den Awards über dem Stimmzettel');
  };
  $('awardsNoteDlg').showModal();
});
// U45 Falschen Link melden: to the votes helper (workers/season-votes, POST /reports), for the repair queue
$('list').addEventListener('click', event => {
  const button = event.target.closest('[data-link-report]');
  if (!button) return;
  const shows = JSON.parse(button.dataset.linkReport);
  const showPick = $('linkReportShow'),
    linkPick = $('linkReportLink');
  showPick.replaceChildren(...shows.map((s, i) => new Option(s.title, i)));
  const drawLinks = () =>
    linkPick.replaceChildren(...shows[showPick.selectedIndex].links.map((l, i) => new Option(l.label, i)));
  showPick.onchange = drawLinks;
  drawLinks();
  $('linkReportSuggestion').value = '';
  $('linkReportNote').value = '';
  $('linkReportStatus').textContent = '';
  $('linkReportSend').disabled = false;
  $('linkReportSend').onclick = async () => {
    const show = shows[showPick.selectedIndex],
      link = show.links[linkPick.selectedIndex];
    const suggestion = $('linkReportSuggestion').value.trim(),
      status = $('linkReportStatus');
    if (suggestion && !/^https:\/\/\S+$/.test(suggestion)) {
      status.textContent = 'Der richtige Link muss mit https:// beginnen.';
      return;
    }
    const api = await votesApi();
    if (!api) {
      status.textContent = 'Melden ist hier noch nicht eingerichtet.';
      return;
    }
    $('linkReportSend').disabled = true;
    status.textContent = 'Wird gesendet …';
    try {
      const res = await fetch(api + '/reports', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          anilistId: show.aniList,
          title: show.title,
          service: link.label,
          url: link.url,
          suggestion,
          note: $('linkReportNote').value.trim()
        })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Fehler ' + res.status);
      status.textContent = data.duplicate ? 'Das wurde schon gemeldet. Danke!' : 'Gemeldet. Danke!';
      setTimeout(() => $('linkReportDlg').close(), 1200);
    } catch (e) {
      status.textContent = failText(e, 'Nicht gesendet');
      $('linkReportSend').disabled = false;
    }
  };
  $('linkReportDlg').showModal();
});
// N55 Link-Meldungen: the open reports for the plan owner (the browser with the GitHub key). A proposed link
// is checked against the service's own site; "Übernehmen" saves it to link-fixes.json (applied on top of the
// generated links, so the next link build doesn't undo it) and closes every open report for the same link.
const SERVICE_SITES = [
  [/crunchyroll/i, /(^|\.)crunchyroll\.com$/],
  [/netflix/i, /(^|\.)netflix\.com$/],
  [/prime|amazon/i, /(^|\.)(primevideo\.com|amazon\.[a-z.]+)$/],
  [/youtube/i, /(^|\.)(youtube\.com|youtu\.be)$/],
  [/disney/i, /(^|\.)disneyplus\.com$/],
  [/^adn|animation digital/i, /(^|\.)animationdigitalnetwork\.[a-z]+$/],
  [/hidive/i, /(^|\.)hidive\.com$/],
  [/akiba/i, /(^|\.)akibapass\.de$/],
  [/aniworld/i, /(^|\.)aniworld\.to$/],
  [/subsplease/i, /(^|\.)subsplease\.org$/],
  [/nyaa/i, /(^|\.)nyaa\.si$/]
];
function checkSuggestion(report) {
  if (!report.suggestion) return { ok: false, text: 'Kein richtiger Link vorgeschlagen' };
  let host;
  try {
    host = new URL(report.suggestion).hostname.toLowerCase();
  } catch {
    return { ok: false, text: 'Kein gültiger Link' };
  }
  if (report.suggestion === report.url) return { ok: false, text: 'Gleicher Link wie der gemeldete' };
  const site = SERVICE_SITES.find(([name]) => name.test(report.service));
  if (!site) return { ok: true, text: 'Dienst unbekannt, Seite ' + host + ' bitte selbst prüfen' };
  return site[1].test(host)
    ? { ok: true, text: 'Passt zu ' + report.service + ' (' + host + ')' }
    : { ok: false, text: 'Andere Seite als ' + report.service + ': ' + host };
}
const groupHeaders = () => memberHeaders();
let repairReports = [];
async function loadRepairQueue() {
  const list = $('repairList');
  list.innerHTML = '<li class="muted">Lädt …</li>';
  const api = await votesApi();
  if (!api) {
    list.innerHTML = '<li class="muted">Meldungen sind hier nicht eingerichtet.</li>';
    return;
  }
  try {
    const res = await fetch(api + '/reports?status=pending', { headers: groupHeaders(), cache: 'no-store' });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Fehler ' + res.status);
    repairReports = data.reports || [];
    drawRepairQueue();
  } catch (e) {
    list.innerHTML = html`<li class="muted">Nicht geladen: ${e.message}</li>`;
  }
}
function drawRepairQueue() {
  updateMaintenanceAlert();
  $('repairCount').textContent = repairReports.length ? `${repairReports.length} offen` : '';
  $('repairList').innerHTML = repairReports.length
    ? repairReports
        .map(r => {
          const check = checkSuggestion(r);
          return `<li data-report="${esc(r.id)}"><b>${esc(r.title)} · ${esc(r.service)}</b>
      <span>Gemeldet: <a href="${safeUrl(r.url)}" target="_blank" rel="noopener">${esc(r.url)}</a></span>
      ${r.suggestion ? `<span>Vorschlag: <a href="${safeUrl(r.suggestion)}" target="_blank" rel="noopener">${esc(r.suggestion)}</a></span>` : ''}
      ${r.note ? `<span>Notiz: ${esc(r.note)}</span>` : ''}
      <small class="${check.ok ? 'ok' : 'warn'}">${check.ok ? '✓' : '⚠'} ${esc(check.text)} · ${esc(ago(r.at))}</small>
      <span class="repair-actions">${r.suggestion ? `<button type="button" class="pill${check.ok ? ' primary' : ''}" data-repair="take">Übernehmen</button>` : ''}<button type="button" class="pill" data-repair="fixed">Erledigt</button><button type="button" class="pill" data-repair="rejected">Ablehnen</button></span></li>`;
        })
        .join('')
    : '<li class="muted">Keine offenen Meldungen.</li>';
}
async function saveLinkFix(report) {
  const api = 'https://api.github.com/repos/RyoTsushigawa/anime-schedule/contents/link-fixes.json';
  for (let attempt = 0; attempt < 3; attempt++) {
    const current = await githubCall(api + '?ref=main&_=' + Date.now());
    const meta = current.ok ? await current.json() : null;
    let file = { fixes: [] };
    try {
      if (meta?.content) file = JSON.parse(decodeURIComponent(escape(atob(meta.content.replace(/\s/g, '')))));
    } catch {}
    const fixes = (file.fixes || []).filter(
      f => !(f.anilistId === report.anilistId && (f.from === report.url || f.service === report.service))
    );
    fixes.push({
      anilistId: report.anilistId,
      title: report.title,
      service: report.service,
      from: report.url,
      to: report.suggestion,
      report: report.id,
      at: new Date().toISOString()
    });
    const content = btoa(
      unescape(encodeURIComponent(JSON.stringify({ updated: new Date().toISOString(), fixes }, null, 1) + '\n'))
    );
    const res = await githubCall(api, {
      method: 'PUT',
      body: JSON.stringify({
        message: 'Link-Korrektur: ' + report.title,
        content,
        branch: 'main',
        ...(meta?.sha && { sha: meta.sha })
      })
    });
    if (res.ok) {
      linkFixes = fixes;
      return;
    }
    if (res.status !== 409 && res.status !== 422) throw new Error(githubRefused(res.status));
  }
  throw new Error('GitHub: die Datei wurde gleichzeitig geändert, bitte nochmal versuchen');
}
async function resolveReports(reports, status, resolution) {
  const api = await votesApi();
  for (const r of reports) {
    const res = await fetch(api + '/reports/resolve', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...groupHeaders() },
      body: JSON.stringify({ id: r.id, status, resolution })
    });
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Fehler ' + res.status);
  }
}
$('repairList').addEventListener('click', async event => {
  const button = event.target.closest('[data-repair]');
  if (!button) return;
  const report = repairReports.find(r => r.id === button.closest('[data-report]').dataset.report);
  if (!report) return;
  const action = button.dataset.repair,
    status = $('repairStatus');
  // every open report about the same link goes with it
  const same = repairReports.filter(
    r =>
      r.anilistId === report.anilistId &&
      r.url === report.url &&
      (action !== 'take' || !r.suggestion || r.suggestion === report.suggestion)
  );
  button
    .closest('li')
    .querySelectorAll('button')
    .forEach(b => {
      b.disabled = true;
    });
  status.textContent = 'Wird gespeichert …';
  try {
    if (action === 'take') await saveLinkFix(report);
    await resolveReports(
      action === 'take' ? same : [report],
      action === 'take' ? 'fixed' : action,
      action === 'take' ? 'Übernommen: ' + report.suggestion : action === 'fixed' ? 'Von Hand behoben' : 'Abgelehnt'
    );
    const done = new Set((action === 'take' ? same : [report]).map(r => r.id));
    repairReports = repairReports.filter(r => !done.has(r.id));
    status.textContent =
      action === 'take'
        ? 'Übernommen. Der Link gilt für alle nach dem nächsten Laden.'
        : action === 'fixed'
          ? 'Als erledigt markiert.'
          : 'Abgelehnt.';
    drawRepairQueue();
    if (action === 'take' && lastWeekRender && view === 'week') redraw();
  } catch (e) {
    status.textContent = notSaved(e);
    button
      .closest('li')
      .querySelectorAll('button')
      .forEach(b => {
        b.disabled = false;
      });
  }
});
$('repairButton').onclick = () => {
  showSettings(false);
  $('repairStatus').textContent = '';
  $('repairDlg').showModal();
  loadRepairQueue();
};
$('repairReload').onclick = loadRepairQueue;
