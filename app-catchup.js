// Main page, part 5: Catch-up and Non-seasonal (open episodes, seasons, the − N + counter).
function dueAt(released, slot, show) {
  const monday = watchDay(new Date(released * 1000), slot?.tag, slot?.time);
  monday.setHours(0, 0, 0, 0);
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
  const mv = show && moveFor(show, monday);
  // Skipped episodes enter Catch-up once aired; their cancelled viewing slot
  // must not delay them. Already-watched episodes are filtered by progress.
  if (mv?.skip) return released;
  if (mv) slot = { tag: mv.tag, time: mv.time };
  let day = watchDay(new Date(released * 1000), slot?.tag, slot?.time);
  // moved for that week only, to a day before the release: watched on the release day (as in the Plan)
  if (mv?.week && day - monday >= 7 * 86400000) day = watchDay(new Date(released * 1000), '', slot?.time);
  const hm = parseTime(slot?.time);
  if (hm) day.setHours(hm[0] < NIGHT_UNTIL ? hm[0] + 24 : hm[0], hm[1], 0, 0);
  else day.setDate(day.getDate() + 1);
  return Math.max(released, day.getTime() / 1000);
}
// Shows the group sets out this week because too few watchers are there (Abwesend): like a manual skip,
// their episode belongs in Catch-up as soon as it airs. Read from the shown week's group schedule.
function catchupWeekTiming(plan) {
  const timing = { away: new Set(), watch: new Map(), group: new Map() };
  const currentTab = tabFor(tabs, watchEvening());
  // Read next week's real rendered schedule too when its airings are already cached.
  // Never extrapolate a deadline from a release or reuse the wrong season's sheet.
  for (const offset of [0, 1]) {
    const start = weekStart(offset);
    let snapshot = lastWeekRender && +lastWeekRender[1] === +start ? lastWeekRender : null;
    if (!snapshot && plan && (!offset || tabFor(tabs, start)?.gid === currentTab?.gid)) {
      const saved = savedWeek(start),
        previous = new Date(start);
      previous.setDate(previous.getDate() - 7);
      if (saved && currentTab)
        snapshot = [[...(savedWeek(previous)?.items || []), ...saved.items], start, new Map([[currentTab.gid, plan]])];
    }
    if (!snapshot) continue;
    try {
      for (const day of render(...snapshot, true))
        for (const r of day.rows) {
          if (!offset && r.pause && r.skipped && r.missing?.length && r.alId) timing.away.add(r.alId + ':' + r.episode);
          if (!r.pause && !r.slot?.alone && r.m?.id && Number.isFinite(r.watchAt))
            for (const ep of r.episodes || []) {
              const key = r.m.id + ':' + ep,
                at = r.watchAt / 1000;
              if (!offset) timing.watch.set(key, at);
              if (!timing.group.has(key)) timing.group.set(key, at);
            }
        }
    } catch {}
  }
  // episodes in blocks (Folgen aufteilen) wait for their own evening, also one the weeks above don't show
  for (const x of moves.filter(isBlock)) {
    const at = delayClock(new Date(x.day + 'T12:00:00'), x.time || '23:30') / 1000;
    for (let ep = x.first; ep <= x.last; ep++)
      for (const map of [timing.watch, timing.group])
        if (!map.has(x.media.id + ':' + ep)) map.set(x.media.id + ':' + ep, at);
  }
  return timing;
}
// A deadline is a real upcoming group slot, not the next episode's release date.
function catchupGroupDeadline(watch, id, out, now) {
  let earliest = 0;
  for (const [key, time] of watch) {
    const [media, episode] = key.split(':').map(Number);
    if (media === id && episode > out && time > now && (!earliest || time < earliest)) earliest = time;
  }
  return earliest;
}
// "Später": a sleeping show out of Catch-up for two weeks (this browser)
const IDLE_WEEKS = 3,
  LATER_MS = 14 * 86400000;
const catchupLater = () => {
  try {
    const all = JSON.parse(localStorage.getItem('catchupLater')) || {};
    return Object.fromEntries(Object.entries(all).filter(([, until]) => until > Date.now()));
  } catch {
    return {};
  }
};
const saveCatchupLater = all => {
  stash.set('catchupLater', JSON.stringify(all));
};
const idleTag = r =>
  r.idleWeeks >= IDLE_WEEKS
    ? `<span class="idle-tag" title="Zuletzt auf der Liste weitergeschaut vor ${r.idleWeeks} Wochen">seit ${r.idleWeeks} Wochen nicht weitergeschaut</span>`
    : '';
// U25: pinned shows stay at the top of Catch-up (own list, this browser)
const catchupPinned = () => {
  try {
    return new Set(JSON.parse(localStorage.getItem('catchupPinned') || '[]'));
  } catch {
    return new Set();
  }
};
const PIN_ICON =
  '<svg viewBox="0 0 24 24" width="13" height="13" aria-hidden="true"><path d="M9 3h6l-1 6 4 3v2h-5v7l-1 1-1-1v-7H6v-2l4-3z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg>';
const pinButton = (m, pinned) =>
  `<button type="button" class="pin-show${pinned ? ' on' : ''}" data-pin="${m.id}" aria-pressed="${pinned}" title="${pinned ? 'Nicht mehr oben halten' : 'Oben anheften'}" aria-label="${pinned ? 'Lösen' : 'Anheften'}">${PIN_ICON}</button>`;
const laterButton = r =>
  r.idleWeeks >= IDLE_WEEKS
    ? `<button type="button" class="inline-later" data-later="${r.m.id}" title="Zwei Wochen aus Catch-up ausblenden">Später</button>`
    : '';
const watchesAlone = (show, person) =>
  Boolean(person && !show.hidden && /^allein$/i.test(show.votes?.[person]?.trim() || ''));

const soloLaterKey = () => (auth?.name ? 'soloLater:v1:' + accountKey(auth) : '');
const soloLaterItems = () => (soloLaterKey() ? stash.json(soloLaterKey(), {}) : {});
function soloLaterButton(media, episodes, when, wo) {
  const episode = Math.max(...episodes);
  if (!Number.isSafeInteger(episode) || (myProgress.get(media.id) || 0) >= episode) return '';
  const saved = !!soloLaterItems()[media.id + ':' + episode];
  const data = { media: slimMedia(media), episode, at: +when, wo };
  return (
    '<button type="button" class="solo-later' +
    (saved ? ' on' : '') +
    '" data-solo-later="' +
    esc(JSON.stringify(data)) +
    '" data-list-owner="' +
    esc(soloLaterKey()) +
    '" aria-pressed="' +
    saved +
    '" title="Nur für deine eigene Liste im Catch-up merken">' +
    (saved ? 'Allein vorgemerkt' : 'Allein nachholen') +
    '</button>'
  );
}
$('list').addEventListener('click', event => {
  const button = event.target.closest('[data-solo-later]');
  if (!button || !soloLaterKey() || button.dataset.listOwner !== soloLaterKey()) return;
  const entry = JSON.parse(button.dataset.soloLater),
    items = soloLaterItems();
  const key = entry.media.id + ':' + entry.episode;
  if (items[key]) delete items[key];
  else items[key] = entry;
  for (const oldest of Object.keys(items).slice(0, -100)) delete items[oldest];
  stash.set(soloLaterKey(), JSON.stringify(items));
  if (!!soloLaterItems()[key] !== !!items[key]) {
    notice('Konnte nicht in diesem Browser gespeichert werden.');
    return;
  }
  notice(items[key] ? 'Für dein Catch-up vorgemerkt. Die Folge erscheint nach dem Release.' : 'Vormerkung entfernt.');
  redraw();
  updateCatchupCount();
});

// The Plan Catch-up reads: this season's, and from last season's plan each show that is not in it but still has
// episodes in the old season's last week or after it (a late finale, a show running on): those keep their old slot
async function catchupPlan(at = watchEvening()) {
  const tab = tabFor(tabs, at),
    plan = await sheetFor(tab);
  const before = tabs[tabs.indexOf(tab) + 1];
  if (!plan?.shows || !before) return plan;
  await streamsReady;
  const from = (tab.start - 7 * 86400000) / 1000;
  const late = Object.values(streamsDe?.status || {}).filter(status =>
    [...(status.airings || []), ...(status.next ? [status.next] : [])].some(airing => airing.at >= from)
  );
  const old = late.length ? await sheetFor(before).catch(() => null) : null;
  const kept = (old?.shows || []).filter(
    s =>
      late.some(status => titleMatches([s.romaji, s.english], status.titles || [])) &&
      !plan.shows.some(n => titleMatches([n.romaji, n.english], [s.romaji, s.english]))
  );
  if (!kept.length) return plan;
  // read their votes in the old plan: one that names another show ("TANK CHAIR") can't be looked up in the new one,
  // and would count as a yes for the show it stands in
  const picked = new Map(old.people.map(p => [p, picks(old, p, true)]));
  const settled = kept.map(s => ({
    ...s,
    votes: Object.fromEntries(
      old.people.map(p => [p, picked.get(p).has(s) ? 'Ja' : watchesAlone(s, p) ? 'Allein' : 'Nein'])
    )
  }));
  return { ...plan, shows: [...plan.shows, ...settled] };
}
// When each episode was released here (unix time, 0 unknown), in the list's own numbering (LiveChart's is German episode
// + lag). LiveChart only keeps the last six weeks, and after the finale it counts on to dubs and reruns under the same
// numbers: those dates are left out. The rest is worked out from the nearest date known.
function episodeDates(m, next = m.nextAiringEpisode) {
  const week = 7 * 86400;
  const { lag = 0, offset = 0 } = streamsDe?.release?.[m.id] || {};
  const status = streamsDe?.status?.[m.id];
  const time = d => (d?.year && d.month ? Date.UTC(d.year, d.month - 1, d.day || 1, 12) / 1000 : 0);
  const facts = status?.airingStatus;
  const start = time(m.startDate) || time(facts?.startDate),
    end = time(m.endDate) || time(facts?.endDate),
    over = (m.status || facts?.status) === 'FINISHED' && end;
  const dates = new Map();
  for (const { episode, at } of [...(status?.airings || []), ...(status?.next ? [status.next] : [])]) {
    if (!Number.isInteger(episode) || !Number.isFinite(at) || (over && !lag && at > end + offset + 3 * 86400)) continue;
    if (!(dates.get(episode - lag) <= at)) dates.set(episode - lag, at);
  }
  let known = [...dates].map(([episode, at]) => ({ episode, at })).sort((a, b) => a.episode - b.episode);
  // an episode dated after a later one: that is its rerun
  known = known.filter((a, i) => !known.slice(i + 1).some(b => b.at < a.at));
  const at = ep => {
    const exact = known.find(a => a.episode === ep);
    if (exact) return exact.at;
    const byNext = next ? next.airingAt + offset - (next.episode - lag - ep) * week : 0;
    const later = known.find(a => a.episode > ep),
      earlier = known.findLast(a => a.episode < ep);
    if (later) return Math.max(later.at - (later.episode - ep) * week, start);
    if (next && (ep >= next.episode - lag || !earlier)) return Math.max(byNext, start);
    if (earlier) return Math.min(earlier.at + (ep - earlier.episode) * week, byNext || Infinity);
    // over and no date left: evenly from the first to the last day (all on one day stays that day)
    return over && start && end >= start && m.episodes > 1
      ? start + (Math.min(ep - 1, m.episodes - 1) * (end - start)) / (m.episodes - 1)
      : 0;
  };
  return { known, at };
}
function catchupRows(entries, planShows, plan, person = soloPerson, personal = false) {
  const now = Date.now() / 1000;
  const { away, watch, group = watch } = catchupWeekTiming(plan);
  const week = 7 * 86400;
  const mySlots = plan && person ? [...picks(plan, person, true)] : [];
  const soloShows = plan?.shows.filter(show => watchesAlone(show, person)) || [];
  const recent = m => {
    const s = m.startDate;
    if (!s?.year) return m.status !== 'FINISHED';
    return new Date(s.year, (s.month || 1) - 1, s.day || 1) > Date.now() - 270 * 86400000;
  };
  const rows = [],
    ownPace = [];
  const list = [...entries, ...planShows];
  const present = new Set(list.map(entry => Number(entry.media.id)));
  const deferred = new Map(),
    soloQueue = [];
  if (personal)
    for (const item of Object.values(soloLaterItems())) {
      if (
        !item?.media?.title ||
        !Number.isSafeInteger(item.episode) ||
        !Number.isFinite(item.at) ||
        item.at > Date.now() ||
        knownEntries.get(item.media.id)?.status === 'DROPPED'
      )
        continue;
      const items = deferred.get(item.media.id) || [];
      items.push(item);
      deferred.set(item.media.id, items);
    }
  for (const [id, [item]] of deferred)
    if (!present.has(id))
      list.push({ media: item.media, progress: myProgress.get(id) || 0, missing: !knownEntries.has(id) });
  for (const { progress, media: m, missing, updatedAt } of list) {
    let next = m.nextAiringEpisode;
    const offset = streamsDe?.release?.[m.id]?.offset || 0;
    // a "next episode" that has aired since comes from saved data (a MAL list keeps AniList's in this browser):
    // move it on with the LiveChart schedule (also the same episode, later: a break), else a week per episode
    if (next && next.airingAt <= now) {
      const live = streamsDe?.status?.[m.id]?.next,
        weeks = Math.floor((now - next.airingAt) / week) + 1;
      next =
        live?.episode >= next.episode && live.at > now
          ? { episode: live.episode, airingAt: live.at - offset }
          : {
              episode: Math.min(next.episode + weeks, (m.episodes || Infinity) + 1),
              airingAt: next.airingAt + weeks * week
            };
    }
    const show = plan?.shows.find(s => titleMatches([s.romaji, s.english], mediaTitles(m)));
    const mine = mySlots.find(([s]) => titleMatches([s.romaji, s.english], mediaTitles(m)));
    const alone = !mine && soloShows.find(s => titleMatches([s.romaji, s.english], mediaTitles(m)));
    const slot = mine?.[1] || show;
    const lag = lagOf(m.id);
    const { known, at: released } = episodeDates(m, next);
    // without a next date: a finished show up to its last episode, one still running (AniList says FINISHED
    // only days after the finale) or on a break up to the latest episode out in Germany
    const outInGermany = Math.max(0, ...known.filter(airing => airing.at <= now).map(airing => airing.episode));
    let out = next
      ? next.episode - lag - 1
      : m.status === 'FINISHED'
        ? m.episodes
        : m.episodes > 0
          ? Math.min(outInGermany, m.episodes)
          : outInGermany;
    // aired episodes wait for their watch slot; after the Japanese finale a show behind Japan still waits for
    // its German release dates
    // slots are German times on this device's clock: compare as German wall time, also on a device elsewhere
    while (out > progress) {
      const key = m.id + ':' + out,
        aired = berlinWallNow(released(out) * 1000) / 1000;
      const due =
        alone || away.has(key)
          ? aired
          : watch.has(key)
            ? Math.max(aired, watch.get(key))
            : dueAt(aired, slot, mine?.[0] || show);
      if (due <= berlinWallNow() / 1000) break;
      out--;
    }
    const marked = (deferred.get(m.id) || [])
      .filter(item => item.episode > progress)
      .sort((a, b) => a.episode - b.episode);
    let saved = null;
    for (const item of marked) {
      if (item.episode <= Math.max(progress, out || 0) + 1) {
        saved = item;
        out = Math.max(out || 0, item.episode);
      } else soloQueue.push(item);
    }
    const soloLater = !!saved;
    if (!out || out <= progress) continue;
    const first = progress + 1;
    const since = released(first) || (soloLater ? saved.at / 1000 : 0);
    const nextAt = next ? released(out + 1) : 0;
    // Eingeschlafen (idea 113): on the list, but not continued for three weeks or more
    const idleWeeks = !missing && updatedAt ? Math.floor((now - updatedAt) / week) : 0;
    const row = {
      m,
      first,
      out,
      since,
      nextAt,
      groupDue: mine ? catchupGroupDeadline(group, m.id, out, berlinWallNow() / 1000) : 0,
      missing,
      progress,
      idleWeeks,
      soloLater,
      links: streamLinks(m, show?.wo || saved?.wo, m.title.english || m.title.romaji)
    };
    (soloLater || missing || alone || show || recent(m) ? rows : ownPace).push(row);
  }
  return { rows, ownPace, soloQueue };
}
// Group outstanding episodes by their original airing season in Berlin time.
// Finished series may not expose historical episode dates: use their start season.
function catchupSeasonKey(at, startDate) {
  let year, month;
  if (Number.isFinite(at) && at > 0) {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: 'Europe/Berlin',
      year: 'numeric',
      month: 'numeric'
    }).formatToParts(new Date(at * 1000));
    year = Number(parts.find(p => p.type === 'year')?.value);
    month = Number(parts.find(p => p.type === 'month')?.value);
  } else if (startDate?.year && startDate?.month) {
    year = Number(startDate.year);
    month = Number(startDate.month);
  }
  return year && month >= 1 && month <= 12 ? year + '-' + Math.floor((month - 1) / 3) : 'unknown';
}
// A show that starts in the last two weeks before a season belongs to that season, as in the Guckplan
// (30 December is Winter): its first episodes go there too. 'YYYY-Q', or '' for every other start.
function catchupEarlySeason(startDate) {
  const { year, month, day } = startDate || {};
  if (!year || !day || month % 3 || new Date(year, month, 0).getDate() - day >= 14) return '';
  return month === 12 ? year + 1 + '-0' : year + '-' + month / 3;
}
function catchupSeasonLabel(key) {
  if (key === 'unknown') return 'Season unbekannt';
  const [year, quarter] = key.split('-').map(Number);
  return ['Winter', 'Frühling', 'Sommer', 'Herbst'][quarter] + ' ' + year;
}
function catchupSeasonGroups(rows) {
  const groups = new Map();
  for (const row of rows) {
    const { at } = episodeDates(row.m);
    const early = catchupEarlySeason(row.m.startDate);
    let part = null;
    for (let ep = row.first; ep <= row.out; ep++) {
      const aired = catchupSeasonKey(at(ep), row.m.startDate);
      const key = early > aired ? early : aired;
      if (!part || part.key !== key) {
        if (part) part.nextAt = 0; // the next episode follows the newest part
        part = { ...row, key, first: ep, out: ep, since: at(ep) || row.since };
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(part);
      } else part.out = ep;
    }
  }
  return [...groups]
    .sort(([a], [b]) => (a === 'unknown' ? 1 : b === 'unknown' ? -1 : b.localeCompare(a)))
    .map(([key, entries]) => ({ key, label: catchupSeasonLabel(key), rows: entries }));
}
// Mark only the episodes belonging to this season, never later episodes from
// the same series. AniList/MAL progress is sequential, so older episodes below
// a later progress value are implicitly watched as well.
function showCatchupSeasonHeaders(groups, now = Date.now() / 1000) {
  return !(groups.length === 1 && groups[0].key === catchupSeasonKey(now));
}
function seasonWatchTargets(rows) {
  const byMedia = new Map();
  for (const r of rows) {
    const id = Number(r.m.id);
    if (!Number.isSafeInteger(id) || id <= 0 || r.out <= r.progress) continue;
    const prior = byMedia.get(id);
    if (!prior || r.out > prior.progress) byMedia.set(id, { mediaId: id, progress: r.out, add: !!r.missing });
  }
  return [...byMedia.values()];
}
function showCatchupCount(rows) {
  const count = rows.filter(r => !r.missing).reduce((sum, r) => sum + r.out - r.first + 1, 0);
  catchupMinutes = rows
    .filter(r => !r.missing)
    .reduce((sum, r) => sum + (r.out - r.first + 1) * (r.m.duration || 24), 0);
  // a guest's count would be the default person's: no badge until they pick a name or connect a list
  $('catchupCount').textContent = count || '';
  $('catchupCount').hidden = !count || (guest && !auth);
  $('catchupCount').title = count ? `${count} ${count === 1 ? 'Folge' : 'Folgen'} für Catch-up` : '';
  return count;
}
let catchupMinutes = 0;
function catchupTime() {
  const m = Math.round(catchupMinutes / 5) * 5;
  if (!m) return '';
  return (
    ' · ≈ ' +
    (m < 60 ? `${m} Min.` : `${Math.floor(m / 60)} Std.${m % 60 ? ' ' + String(m % 60).padStart(2, '0') : ''}`)
  );
}
// a line under the summary once the backlog grows: encouraging at 100, increasingly worried after
const CATCHUP_MOTTOS = [
  [100, 'Jede Reise beginnt mit einer Folge. Deine hat nur ein paar mehr.'],
  [150, 'Du schaffst das. Eine Folge nach der anderen.'],
  [200, 'Kein Druck. Aber vielleicht heute Abend eine Folge mehr?'],
  [300, 'Das ist kein Rückstand mehr, das ist ein Lebenswerk.'],
  [400, 'Wir machen uns langsam ein bisschen Sorgen um dich.'],
  [500, 'Fünfhundert Folgen. Hast du schon mal über Urlaub nachgedacht?'],
  [750, 'Ehrlich: Brauchst du Hilfe? Wir sind für dich da.'],
  [1000, 'Tausend Folgen. Die Liste guckt jetzt zurück.']
];
const catchupMotto = n => CATCHUP_MOTTOS.findLast(([at]) => n >= at)?.[1] || '';
let countingCatchup = null;
async function updateCatchupCount() {
  // the same list Catch-up opens with (the person's, listUser), so the badge and the view agree
  const who = () => (isLocalList() ? $('anilistUser').value.trim() : listUser());
  const user = who();
  if (!user || (countingCatchup?.user === user && countingCatchup.account === auth)) return;
  const job = { user, account: auth };
  countingCatchup = job;
  try {
    const entries = await anilistList(user);
    if (countingCatchup !== job || auth !== job.account || who() !== user) return;
    const plan = await catchupPlan();
    if (countingCatchup !== job || auth !== job.account || who() !== user) return;
    const { rows } = catchupRows(
      entries,
      await missingPlanShows(plan, entries),
      plan,
      soloPerson,
      auth?.name?.toLowerCase() === user.toLowerCase()
    );
    if (countingCatchup === job && auth === job.account && who() === user) showCatchupCount(rows);
  } catch {
  } finally {
    if (countingCatchup === job) countingCatchup = null;
  }
}
// Non-seasonal looks empty only once this person's list has actually been checked. It never leaves the row
// (the tabs must not jump between people or Solo/Gruppe); unknown/unavailable lists keep it looking normal.
let paceNavGeneration = 0;
function setPaceNav(count) {
  const empty = count === 0 && view !== 'pace';
  $('viewPace').classList.toggle('empty', empty);
  $('viewPace').title = empty
    ? 'Other: keine älteren Serien offen'
    : 'Ältere Serien, die du in deinem eigenen Tempo schaust';
}
async function refreshPaceNav() {
  const generation = ++paceNavGeneration;
  if (view !== 'week') return; // Catch-up's normal loader already has these rows.
  const person = soloPerson,
    account = auth;
  const friend = friendList.value;
  const user = listUser();
  const local = isLocalList();
  const current = () =>
    generation === paceNavGeneration &&
    view === 'week' &&
    soloPerson === person &&
    auth === account &&
    friendList.value === friend &&
    listUser() === user;
  setPaceNav(-1); // Loading or missing information is not "empty".
  if (!user || (!friend && account?.name?.toLowerCase() !== user.toLowerCase())) return;
  try {
    await ready;
    if (!current()) return;
    const entries = local
      ? (await localCatalog(localListPerson())).map(m => ({
          media: m,
          progress: localProgress(person, Number(m.id)),
          missing: false
        }))
      : await anilistList(user, false, !!friend);
    if (!current()) return;
    const plan = await catchupPlan();
    if (!current()) return;
    setPaceNav(catchupRows(entries, [], plan, person).ownPace.length);
  } catch {
    if (current()) setPaceNav(-1);
  }
}
let catchupGeneration = 0,
  guestPickedList = false;
async function loadCatchupContent(refresh = false) {
  const generation = ++catchupGeneration,
    account = auth;
  updateFallbackControls();
  // U: opened straight into Catch-up (the remembered view), the plan's people aren't known yet: without them a person
  // without AniList has no local list to pick, and the default AniList list was shown instead of theirs
  if (!localPlanPeople.length) {
    await ready;
    try {
      const people = (await sheetFor(tabFor(tabs, watchEvening())))?.people;
      if (people?.length && !localPlanPeople.length) fillPeople(people);
    } catch {}
    if (generation !== catchupGeneration) return;
  }
  const user = listUser(),
    friend = friendList.value;
  // a guest ("Nur ansehen") has no list yet: not MaRyo's (the first person) by default, only one they picked above
  if (guest && !auth && !guestPickedList) {
    friendList.value = '';
    $('tabName').textContent = view === 'pace' ? 'Other' : 'Catch-up';
    $('list').innerHTML =
      '<div class="status">Hier steht deine eigene Liste. Wähle zuerst deinen Namen oder verbinde ein Konto.<div class="status-actions"><button type="button" class="pill" id="guestPickName">Namen wählen</button><button type="button" class="pill" data-connect>Konto verbinden</button></div></div>';
    $('guestPickName').onclick = () => {
      // after this click: the menu closes on a click outside it
      setTimeout(() => {
        if ($('accountMenu').contains($('soloPerson')) && $('accountMenu').hidden) $('accountButton').click();
        $('soloPerson').focus();
      });
    };
    return;
  }
  const local = isLocalList(),
    person = local ? localListPerson() : soloPerson;
  const provider = local ? 'Lokal' : friend ? 'AniList' : listService();
  const shown = view;
  const current = () =>
    generation === catchupGeneration &&
    auth === account &&
    view === shown &&
    listUser() === user &&
    friendList.value === friend;
  const name = shown === 'pace' ? 'Other' : 'Catch-up';
  $('tabName').textContent = user
    ? name + ' · ' + (local ? person : user) + ' · ' + provider + (friend && !local ? ' · Nur lesen' : '')
    : name;
  if (!user) {
    $('list').innerHTML = '<div class="status">Kein AniList-Name eingetragen.</div>';
    return;
  }
  // A previously selected person's episode rows must never remain visible while
  // a different/public profile is being checked against updated privacy settings.
  const ownRequestedList = !friend && account?.name?.toLowerCase() === user.toLowerCase();
  // rows of the week's days ([data-date]) are not a list of yours to keep: coming from the Zeitplan, show the loading line
  if (!ownRequestedList || !document.querySelector('#list .row') || document.querySelector('#list [data-date]'))
    $('list').innerHTML = LOADING_HTML;
  await ready;
  if (!current()) return;
  let entries;
  try {
    entries = local ? [] : await anilistList(user, false, !!friend);
  } catch (e) {
    const accessDenied =
      [401, 403, 404].includes(e.status) ||
      /private|privat|blocked|blockiert|forbidden|access denied|not authorized|not found|not exist/i.test(
        e.message || ''
      );
    if (refresh && current() && ownRequestedList && !accessDenied && document.querySelector('#list .row')) {
      notice(
        `${name} konnte nicht aktualisiert werden: ${e.message}. Die eigene zuletzt geladene Liste bleibt sichtbar.`
      );
      return;
    }
    if (current() && accessDenied) {
      catchupSnapshot = null;
      $('list').innerHTML =
        '<div class="status">Die AniList-Liste ist privat, blockiert oder nicht zugänglich. Bisherige Einträge werden nicht angezeigt.</div>';
      return;
    }
    if (current())
      $('list').innerHTML = failed(
        navigator.onLine === false
          ? `Du bist offline, und die AniList-Liste von ${user} ist in diesem Browser noch nicht gespeichert.`
          : `Die AniList-Liste von ${user} konnte nicht geladen werden (${e.message}).`
      );
    return;
  }
  if (!current()) return;
  let plan = null;
  try {
    plan = await catchupPlan();
    if (!current()) return;
    setNote('catchup:plan', null);
  } catch (e) {
    if (!current()) return;
    setNote(
      'catchup:plan',
      `${unreachable('Google Sheets')}: ohne den Guckplan fehlen Guck-Slots und geplante Serien, die nicht auf der Liste sind.`
    );
  }
  let planShows = friend && !local ? [] : await missingPlanShows(plan, entries, local);
  if (!current()) return;
  if (local) {
    let extra = [];
    try {
      extra = await localCatalog(person);
      setNote('catchup:local', null);
    } catch {
      setNote('catchup:local', 'Zusätzliche lokale Serien konnten gerade nicht geladen werden.');
    }
    if (!current()) return;
    const byId = new Map([...planShows.map(x => x.media), ...extra].map(m => [Number(m.id), m]));
    localExportSeen.set(person, byId);
    entries = [...byId.values()].map(m => ({
      media: m,
      progress: localProgress(person, Number(m.id)),
      missing: false
    }));
    planShows = [];
  }
  const ownRemote = !friend && !local && auth?.name?.toLowerCase() === user.toLowerCase();
  // shows of their own ("Anime hinzufügen" without AniList): seen episodes are kept in this browser only
  if (local || ownRemote) {
    const added = addedEntries(plan, local ? person : ownPerson());
    for (const a of added) {
      const listed = entries.find(e => e.media.id === a.media.id);
      if (listed) Object.assign(a, { progress: listed.progress, missing: false });
    }
    const ids = new Set(added.map(a => a.media.id));
    entries = entries.filter(e => !ids.has(e.media.id));
    planShows = [...planShows.filter(e => !ids.has(e.media.id)), ...added];
  }
  const { rows, ownPace, soloQueue } = catchupRows(
    entries,
    planShows,
    plan,
    local ? person : friend ? friendList.selectedOptions[0]?.dataset.person : soloPerson,
    ownRemote
  );
  if (current()) setPaceNav(ownPace.length);
  const openEpisodes = showCatchupCount(rows);
  const snapshot =
    shown === 'catchup'
      ? {
          scope: JSON.stringify([user, provider, friend, person]),
          provider,
          rows: new Map(rows.map(({ m, first, out }) => [m.id, { first, out }])),
          progress: new Map(entries.map(({ media, progress }) => [media.id, progress]))
        }
      : null;
  // shows put on "Später" stay counted but out of the list, own list only
  const later = !friend ? catchupLater() : {};
  const laterRows = rows.filter(r => later[r.m.id] && !r.soloLater),
    laterCount = laterRows.length;
  for (let i = rows.length - 1; i >= 0; i--) if (later[rows[i].m.id] && !rows[i].soloLater) rows.splice(i, 1);
  const byTitle = (a, b) =>
    (a.m.title.english || a.m.title.romaji).localeCompare(b.m.title.english || b.m.title.romaji);
  const byGroupDeadline = (a, b) => (a.groupDue || Infinity) - (b.groupDue || Infinity) || a.since - b.since;
  const order =
    choices.sort === 'group'
      ? byGroupDeadline
      : choices.sort === 'az'
        ? byTitle
        : choices.sort === 'behind'
          ? (a, b) => b.out - b.first - (a.out - a.first) || a.since - b.since
          : choices.sort === 'quick'
            ? (a, b) => a.out - a.first - (b.out - b.first) || a.since - b.since
            : choices.sort === 'next'
              ? (a, b) => (a.nextAt || Infinity) - (b.nextAt || Infinity) || a.since - b.since
              : (a, b) => a.since - b.since;
  const pinned = !friend ? catchupPinned() : new Set();
  const pinnedFirst = (a, b) => pinned.has(b.m.id) - pinned.has(a.m.id) || order(a, b);
  rows.sort(pinnedFirst);
  const nextHint = (nextAt, out) =>
    choices.sort !== 'next' || !nextAt
      ? ''
      : `<span class="next-hint"> · ${nextAt * 1000 <= Date.now() ? `Folge ${out + 1} schon da` : 'neu ' + (new Date(nextAt * 1000).toDateString() === new Date().toDateString() ? 'heute' + savedAt(nextAt * 1000).slice(2) : savedAt(nextAt * 1000))}</span>`;
  const deadlineHint = groupDue =>
    groupDue
      ? ` <span class="catchup-tag" title="Offene Folgen vor dem nächsten geplanten Gruppentermin nachholen">Guckplan: ${esc(new Date(groupDue * 1000).toLocaleString('de-DE', { weekday: 'short', day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' }))}</span>`
      : '';
  const mine = local || (!friend && auth?.name && user.toLowerCase() === auth.name.toLowerCase());
  const canBulk = mine && !local;
  catchupTargets = canBulk && shown === 'catchup' ? seasonWatchTargets(rows) : [];
  catchupById = new Map(rows.map(r => [r.m.id, r]));
  const planIn = m =>
    canMove() && !selecting
      ? `<button class="plan-in" data-plan="${m.id}" title="Einplanen: diese Woche in den Plan" aria-label="Einplanen"><svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true"><rect x="3.5" y="5" width="17" height="15" rx="2" fill="none" stroke="currentColor" stroke-width="2"/><path d="M3.5 10h17M8 3v4M16 3v4M12 13v5M9.5 15.5h5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg></button>`
      : '';
  const selector = (m, ep) => {
    const checked = (catchupSelected.get(m.id) || 0) >= ep;
    return `<button class="watch${checked ? ' done' : ''}" data-select="${m.id}" data-select-ep="${ep}" aria-pressed="${checked}" aria-label="Bis Folge ${ep} auswählen" title="Bis Folge ${ep} auswählen (einschließlich früherer offener Folgen)">✓</button>`;
  };
  const check = (m, ep, missing) =>
    selecting
      ? selector(m, ep)
      : m.id < 0
        ? addedWatchButton(m.id, ep, local ? localListPerson() : ownPerson())
        : local
          ? localWatchButton(m.id, ep)
          : watchButton(m.id, ep, missing);
  const single = singleEpisodes;
  const title = m =>
    `<div class="title"><a href="${safeUrl(m.siteUrl)}" target="_blank" rel="noopener" title="${esc(m.title.english || m.title.romaji)}">${esc(m.title.english || m.title.romaji)}</a>${mine ? pinButton(m, pinned.has(m.id)) : ''}</div>`;
  const seen = (progress, m) => (m.episodes ? `${progress} von ${m.episodes} gesehen` : `${progress} gesehen`);
  const progressHint = (progress, m) =>
    Number.isSafeInteger(m.episodes) && m.episodes > 0
      ? `${seen(progress, m)} (${Math.round((Math.max(0, Math.min(progress, m.episodes)) / m.episodes) * 100)} %)`
      : '';
  const seenText = (progress, m, text = seen(progress, m)) => {
    const hint = progressHint(progress, m);
    if (!hint) return text;
    const pct = Math.round((Math.max(0, Math.min(progress, m.episodes)) / m.episodes) * 100);
    const peek = text === seen(progress, m) ? `${pct} %` : `${progress} / ${m.episodes} · ${pct} %`;
    return `<span class="ep-num" role="button" tabindex="0" aria-expanded="false" title="${esc(hint)}" data-ep-peek="${esc(peek)}">${text}</span>`;
  };
  const progressBar = (progress, m) =>
    Number.isSafeInteger(m.episodes) && m.episodes > 0
      ? (v =>
          `<div class="season-progress" role="progressbar" aria-label="${esc(seen(progress, m))}" aria-valuemin="0" aria-valuemax="${m.episodes}" aria-valuenow="${v}" title="${esc(seen(progress, m))} (${Math.round((v / m.episodes) * 100)} %)"><span data-css="width:${Math.round((v / m.episodes) * 100)}%"></span></div>`)(
          Math.max(0, Math.min(progress, m.episodes))
        )
      : '';
  // J3: the finale is marked here as in the week (episodeTags in app.js)
  const finaleTag = (m, ep) => (isFinale(m, [ep]) ? '<span class="ep-tag">Finale</span>' : '');
  const soloTag = active => (active ? ' <span class="catchup-tag">Allein nachholen</span>' : '');
  const idleHint = (m, idleWeeks) => idleTag({ idleWeeks }) + (mine ? ' ' + laterButton({ m, idleWeeks }) : '');
  // every row has the same slots after its streaming buttons, so these line up (a show added by hand has no Droppen)
  const dropSlot = m => (local ? '' : m.id < 0 ? '<div class="drop-space"></div>' : dropButton(m.id));
  const grouped = ({ m, first, out, nextAt, missing, links, progress, idleWeeks, soloLater, groupDue }) => `
    <div class="row catchup-single" ${artStyle(m)} ${searchKey(m.id, ...mediaTitles(m))}>
      <div class="time"><span class="time-day">Folge</span> ${first}</div>
      <img src="${safeUrl(m.coverImage.medium)}" alt="" loading="lazy">
      <div class="info">${title(m)}
        <div class="ep"><span class="catchup-count">${out - first + 1} offen</span> ${seenText(progress, m)}${finaleTag(m, out)}${nextHint(nextAt, out)}${deadlineHint(groupDue)}${idleHint(m, idleWeeks)}${soloTag(soloLater)}${episodeNumberWarning(m)}</div>${progressBar(progress, m)}
      </div>
      <div class="links">${linkButtons(links, m.id)}</div>
      ${mine ? dropSlot(m) + (selecting || (!auth && !local) ? check(m, out, missing) : stepper(m, first, out, missing)) : ''}${planIn(m)}
    </div>`;
  // Several open episodes: − / + choose how many to mark (Catch-up starts with all, Non-seasonal with one);
  // only the ✓ saves
  // On your own connected list − goes down to 0: then the ✓ becomes ✕ and takes the show off the list.
  const removable = !local;
  const stepper = (m, first, out, missing, count = out - first + 1, canGo = removable && m.id > 0) =>
    `<span class="ep-stepper" data-first="${first}" data-out="${out}"${canGo ? ' data-removable="1"' : ''}>` +
    `<button type="button" data-step="-1" aria-label="Eine Folge weniger" title="Eine Folge weniger"${count <= (canGo ? 0 : 1) ? ' disabled' : ''}>−</button>` +
    `<span class="ep-count" title="So viele Folgen markiert ✓ als gesehen">${count}</span>` +
    `<button type="button" data-step="1" aria-label="Eine Folge mehr" title="Eine Folge mehr"${count >= out - first + 1 ? ' disabled' : ''}>+</button></span>${check(m, first + count - 1, missing)}`;
  const perEpisode = ({ m, first, out, nextAt, missing, links, progress, idleWeeks, soloLater, groupDue }) => {
    const eps = Array.from({ length: out - first + 1 }, (_, i) => first + i);
    if (eps.length === 1)
      return grouped({ m, first, out, nextAt, missing, links, progress, idleWeeks, soloLater, groupDue });
    return `<div class="shared catchup-show" ${searchKey(m.id, ...mediaTitles(m))}>
      <div class="row show-head" ${artStyle(m)}>
        <img src="${safeUrl(m.coverImage.medium)}" alt="" loading="lazy">
        <div class="info">${title(m)}<div class="ep"><span class="catchup-count">${eps.length} offen</span> ${seenText(progress, m, `Folgen ${first}–${out}`)}${finaleTag(m, out)}${nextHint(nextAt, out)}${deadlineHint(groupDue)}${idleHint(m, idleWeeks)}${soloTag(soloLater)}${episodeNumberWarning(m)}</div>${progressBar(progress, m)}</div>
        <div class="links">${linkButtons(links, m.id)}</div>
        ${mine ? dropSlot(m) + (selecting ? '' : '<div class="stepper-space"></div>') + '<div class="watch-space"></div>' : ''}${planIn(m)}
      </div>${eps
        .map(
          ep => `
      <div class="row compact">
        <div class="time">Folge ${ep}</div>
        <div class="info">${finaleTag(m, ep)}</div>
        ${mine ? check(m, ep, missing) : ''}
      </div>`
        )
        .join('')}</div>`;
  };
  const paced = ({ m, first, out, progress, links }) => `
    <div class="row" ${artStyle(m)} ${searchKey(m.id, ...mediaTitles(m))}>
      <div class="time"><span class="time-day">Folge</span> ${first}</div>
      <img src="${safeUrl(m.coverImage.medium)}" alt="" loading="lazy">
      <div class="info">${title(m)}
        <div class="ep">${seenText(progress, m, `${progress} von ${m.episodes || out} gesehen`)}${episodeNumberWarning(m)}</div>${progressBar(progress, m)}
      </div>
      <div class="links">${linkButtons(links, m.id)}</div>
      ${mine ? dropSlot(m) + (selecting ? '<div class="watch-space"></div>' : auth || local ? stepper(m, first, out, false, 1) : check(m, first, false)) : ''}
    </div>`;
  if (!canBulk || shown === 'pace') selecting = false;
  const restore = preserveListPosition();
  if (shown === 'pace') {
    ownPace.sort(
      choices.sort === 'behind'
        ? (a, b) => b.out - b.first - (a.out - a.first)
        : choices.sort === 'quick'
          ? (a, b) => a.out - a.first - (b.out - b.first) || byTitle(a, b)
          : byTitle
    );
    // in a section like Catch-up's: the episode in its own column, not over the cover
    $('list').innerHTML = ownPace.length
      ? `<section class="day catchup-season-plain" aria-label="Other">${ownPace.map(paced).join('')}</section>`
      : '<div class="status happy"><img src="icon-192.png" alt="">Keine älteren Serien offen auf der Watching-Liste.</div>';
  } else {
    const top =
      !mine || !rows.length || !selecting
        ? ''
        : `<div class="catchup-bar"><button id="cancelMark" class="pill">Abbrechen</button><button id="selectAllCatchup" class="pill">Alle auswählen</button><button id="markAll" class="pill sure" title="Als gesehen markieren"${selectedCatchupTargets().length ? '' : ' disabled'}>${markAllLabel()}</button></div>`;
    const show = single || selecting ? perEpisode : grouped;
    const seasonGroups = catchupSeasonGroups(rows);
    // a split show counts with the episodes of that season only
    for (const g of seasonGroups) g.rows.sort(pinnedFirst);
    if (choices.sort === 'group') {
      const firstDue = group => Math.min(Infinity, ...group.rows.map(r => r.groupDue || Infinity));
      seasonGroups.sort((a, b) => firstDue(a) - firstDue(b));
    }
    catchupSeasonTargets = new Map(seasonGroups.map(g => [g.key, seasonWatchTargets(g.rows)]));
    const hideSeasonHeader = !showCatchupSeasonHeaders(seasonGroups);
    // Per-season shortcuts remain; episode selection can span seasons.
    $('markAllStart').hidden = !canBulk || !rows.length || selecting;
    const seasonBulkButton = group =>
      seasonGroups.length > 1 && canBulk && !selecting && catchupSeasonTargets.get(group.key)?.length
        ? `<button type="button" class="pill catchup-season-mark" data-mark-season="${group.key}" title="Alle offenen Folgen dieser Season als gesehen markieren">Season gesehen ✓</button>`
        : '';
    const newestSeason = seasonGroups.find(g => g.key !== 'unknown')?.key || seasonGroups[0]?.key;
    const seasonSection = group => {
      const entries = group.rows;
      const episodeCount = entries.reduce((sum, r) => sum + r.out - r.first + 1, 0);
      const seriesCount = new Set(entries.map(r => r.m.id)).size;
      const listed = entries.filter(r => !r.missing),
        notListed = entries.filter(r => r.missing);
      let unfolded = false,
        savedOpen = null;
      try {
        unfolded = localStorage.getItem('notListedOpen') === '1';
        savedOpen = localStorage.getItem('catchupSeasonOpen:' + group.key);
      } catch {}
      const urgent = choices.sort === 'group' && entries.some(r => r.groupDue);
      const open =
        selecting || searching() || (savedOpen === null ? group.key === newestSeason || urgent : savedOpen === '1');
      // Keep busy seasons immediately scannable: display eight shows first.
      // The remaining cards, their watch buttons and bulk targets stay in the DOM.
      const visible = listed.slice(0, 8),
        remaining = listed.slice(8);
      const listedHtml =
        visible.map(show).join('') +
        (remaining.length && !selecting
          ? `<details class="catchup-overflow" data-catchup-overflow="${group.key}"><summary>Weitere ${remaining.length} ${remaining.length === 1 ? 'Serie' : 'Serien'} anzeigen<i class="fold" aria-hidden="true"></i></summary>${remaining.map(show).join('')}</details>`
          : remaining.map(show).join(''));
      const content =
        listedHtml +
        (notListed.length
          ? `<details class="day not-listed"${unfolded || selecting || searching() ? ' open' : ''}><summary><h2 title="Noch nicht auf deiner ${listService()}-Liste">Nicht gelistet · ${notListed.length}<i class="fold" aria-hidden="true"></i></h2></summary>${notListed.map(show).join('')}</details>`
          : '');
      if (hideSeasonHeader)
        return `<section class="day catchup-season-plain" aria-label="Aktuelle Season">${content}</section>`;
      return `<details class="day catchup-season" data-catchup-season="${group.key}"${open ? ' open' : ''}>
   <summary><h2>${group.label}<i class="fold" aria-hidden="true"></i></h2><span class="catchup-season-count">${seriesCount} ${seriesCount === 1 ? 'Serie' : 'Serien'} · ${episodeCount} ${episodeCount === 1 ? 'Folge' : 'Folgen'}${seasonBulkButton(group)}</span></summary>
   ${content}
  </details>`;
    };
    $('list').innerHTML = rows.length
      ? top + seasonGroups.map(seasonSection).join('')
      : '<div class="status happy"><img src="icon-192.png" alt="">Alles aufgeholt.<button class="pill" data-back-to-week>Zum Zeitplan</button></div>';
    $('list')
      .querySelectorAll('.catchup-season')
      .forEach(section => {
        section.addEventListener('toggle', () => {
          stash.set('catchupSeasonOpen:' + section.dataset.catchupSeason, section.open ? '1' : '0');
        });
      });
    $('list')
      .querySelectorAll('.not-listed > summary')
      .forEach(summary =>
        summary.addEventListener('click', e => {
          stash.set('notListedOpen', e.currentTarget.parentElement.open ? '0' : '1');
        })
      );
  }
  $('list').insertAdjacentHTML(
    'afterbegin',
    notesHtml(['list:' + user.toLowerCase(), 'catchup:plan', 'catchup:missing', 'catchup:local'])
  );
  const listName = local ? person : friend ? friendList.selectedOptions[0].textContent : user;
  const planPerson =
    !friend && !local && shown === 'catchup' && person
      ? `<span class="catchup-count">Guckplan: ${esc(person)}</span>`
      : '';
  const readOnly = friend && !local ? '<span class="catchup-count">Nur lesen</span>' : '';
  if (shown === 'catchup') {
    if (soloQueue.length)
      $('list').insertAdjacentHTML(
        'afterbegin',
        '<section class="solo-queue"><h2>Allein nachholen</h2>' +
          soloQueue
            .map(
              ({ media: m, episode, at, wo }) =>
                '<div class="row" ' +
                searchKey(m.id, ...mediaTitles(m)) +
                '><div class="info">' +
                title(m) +
                '<div class="ep">Folge ' +
                episode +
                ' · einzeln vorgemerkt</div></div>' +
                '<div class="links">' +
                linkButtons(streamLinks(m, wo, m.title.english || m.title.romaji), m.id) +
                '</div>' +
                soloLaterButton(m, [episode], new Date(at), wo) +
                '</div>'
            )
            .join('') +
          '</section>'
      );
    const fromPlan = rows.filter(row => row.missing).length;
    const onList = rows.length - fromPlan;
    $('list').insertAdjacentHTML(
      'afterbegin',
      `<div class="catchup-summary${friend ? ' friend-summary' : ''}">
      <div class="friend-view"><strong>${esc(listName)}</strong>${readOnly}${planPerson}${!friend && !local && mine ? html`<span class="catchup-count">✓ → ${provider}</span>` : ''}</div>
      <span>${openEpisodes} ${openEpisodes === 1 ? 'Folge' : 'Folgen'} offen${catchupTime()}${onList ? ` · ${onList} ${onList === 1 ? 'Serie' : 'Serien'}` : ''}${fromPlan ? ` · ${fromPlan} aus dem Guckplan` : ''}${laterCount ? ` · <button type="button" class="inline-later" data-later-open aria-expanded="${catchupLaterOpen}" title="Zeigen, welche Serien auf „Später“ stehen">${laterCount} später</button>` : ''}</span>
      ${laterCount && catchupLaterOpen ? `<div class="later-list"><span class="muted">Auf „Später“:</span>${laterRows.map(r => `<span class="later-item">${esc(r.m.title.english || r.m.title.romaji)} <button type="button" class="pill" data-later-back="${r.m.id}">Zurückholen</button></span>`).join('')}${laterCount > 1 ? '<button type="button" class="pill" data-later-show>Alle zurückholen</button>' : ''}</div>` : ''}
      ${!friend && catchupMotto(openEpisodes) ? `<p class="catchup-motto">${catchupMotto(openEpisodes)}</p>` : ''}
      ${friend ? '<button type="button" class="pill" data-own-list>Eigene Liste</button>' : canMove() && !local && rows.some(r => !r.missing) ? '<button type="button" class="pill" id="autoPlanOpen" title="Offene Folgen auf die restlichen Abende dieser Woche verteilen">Automatisch einplanen</button>' : ''}
    </div>`
    );
  } else if (friend) {
    $('list').insertAdjacentHTML(
      'afterbegin',
      `<div class="friend-view"><strong>${esc(listName)}</strong>${readOnly}</div>`
    );
  }
  if (local) {
    $('list').insertAdjacentHTML(
      'afterbegin',
      '<div class="notice">Lokaler Fortschritt für ' +
        esc(person) +
        ': nur auf diesem Gerät, nicht synchronisiert.</div>'
    );
    $('list').insertAdjacentHTML(
      'afterbegin',
      '<form id="localAnimeAdd" class="local-anime-add"><input type="search" name="anime" required maxlength="160" placeholder="Anime-Titel oder AniList-Link" aria-label="Anime zum lokalen Tracker hinzufügen"><button type="submit" class="pill">Hinzufügen</button><button id="localExportOpen" type="button" class="pill" title="Lokale Liste als XML oder JSON exportieren">Exportieren</button></form>'
    );
  }
  if (!friend && !mine && !auth && document.querySelector('#list .row'))
    $('list').insertAdjacentHTML(
      'afterbegin',
      '<div class="notice">Zum Abhaken und Droppen: <button type="button" class="pill" data-connect>Konto verbinden</button></div>'
    );
  const times = [...document.querySelectorAll('.time')];
  document.body.style.setProperty('--time-width', Math.max(0, ...times.map(t => t.scrollWidth)) + 'px');
  applySearch();
  syncSavingButtons();
  restore();
  showListAge(local ? null : listLoadedAt.get(String(user || '').toLowerCase()), provider);
  resumeScroll();
  if (selecting) refreshCatchupSelection();
  if (revealMarkBar) {
    revealMarkBar = false;
    window.scrollTo({ top: 0 });
  }
  playEnter();
  catchupSnapshot = snapshot;
  return snapshot;
}
// "Stand 10:42" next to the refresh button: whether AniList changes made since then can be here yet
function showListAge(time, provider = listService()) {
  const age = $('listAge');
  age.hidden = !time;
  if (!time) return;
  const d = new Date(time),
    today = d.toDateString() === new Date().toDateString();
  age.textContent = 'Stand ' + (today ? clockHM.format(d) : savedAt(time));
  age.title = `Liste zuletzt von ${provider} geladen: ${d.toLocaleString('de-DE')}. Änderungen danach kommen mit ↻.`;
}
let planShowsCache = { key: '', time: 0, media: [] };
async function missingPlanShows(plan, entries, localMode = false) {
  if (!plan || !soloPerson) return [];
  const account = localMode ? null : auth,
    person = soloPerson;
  const current = () => (!localMode ? auth === account : true) && soloPerson === person;
  const listed = new Set(entries.map(e => e.media.id));
  const ids = new Set();
  const selected = new Set([
    ...picks(plan, person, true).keys(),
    ...plan.shows.filter(show => watchesAlone(show, person))
  ]);
  for (const show of selected) {
    const id =
      Object.entries(streamsDe?.status || {}).find(([, s]) =>
        titleMatches([show.romaji, show.english], s.titles)
      )?.[0] ?? addedShows.find(s => s.anilist && titleMatches([show.romaji, show.english], [s.title]))?.anilist;
    if (id && !listed.has(Number(id))) ids.add(Number(id));
  }
  if (!ids.size) return [];
  const key = [...ids].join() + (account ? ':' + (account.provider || 'anilist') + ':' + account.name : ':local');
  if (planShowsCache.key !== key || Date.now() - planShowsCache.time > LIST_CACHE_MS) {
    const query = `query ($ids: [Int]) { Page(perPage: 50) { media(id_in: $ids, type: ANIME) {
      id status episodes duration siteUrl synonyms title { romaji english } coverImage { medium }
      externalLinks { site url } nextAiringEpisode { episode airingAt } startDate { year month day } endDate { year month day } ${account ? 'mediaListEntry { progress status }' : ''}
    } } }`;
    try {
      const media = [],
        allIds = [...ids];
      for (let start = 0; start < allIds.length; start += 50) {
        const variables = { ids: allIds.slice(start, start + 50) };
        const data =
          account?.provider === 'mal'
            ? await anilist(query.replace('mediaListEntry { progress status }', 'idMal'), variables)
            : account
              ? await anilistAsMe(query, variables, account)
              : await anilist(query, variables);
        if (!current()) return [];
        if (account?.provider === 'mal')
          for (const m of data.Page.media) {
            if (!current()) return [];
            MAL.rememberMedia(m);
            m.mediaListEntry = await MAL.entry(account, m.id);
          }
        media.push(...data.Page.media);
      }
      if (!current()) return [];
      planShowsCache = { key, time: Date.now(), media };
      setNote('catchup:missing', null);
    } catch {
      if (!current()) return [];
      setNote(
        'catchup:missing',
        `${unreachable('AniList')}: geplante Serien, die nicht auf der AniList-Liste sind, konnten nicht geprüft werden.`
      );
      return [];
    }
  }
  if (!current()) return [];
  if (account)
    for (const m of planShowsCache.media) {
      if (m.mediaListEntry) {
        // this answer is up to 10 minutes old: a tick saved since stays
        if ((entryWrites.get(m.id)?.at || 0) <= planShowsCache.time)
          setOwnEntry(
            m.id,
            {
              progress: m.mediaListEntry.progress,
              status: m.mediaListEntry.status,
              score: knownEntries.get(m.id)?.score
            },
            scoreVersion
          );
      } else notOnList.add(m.id);
    }
  return planShowsCache.media
    .filter(m => !account || !['COMPLETED', 'DROPPED'].includes(m.mediaListEntry?.status))
    .map(m => ({ progress: m.mediaListEntry?.progress || 0, media: m, missing: true }));
}

$('list').addEventListener('click', e => {
  const pin = e.target.closest('[data-pin]');
  if (!pin) return;
  const all = catchupPinned(),
    id = Number(pin.dataset.pin);
  all.has(id) ? all.delete(id) : all.add(id);
  stash.set('catchupPinned', JSON.stringify([...all]));
  notice(all.has(id) ? 'Oben angeheftet' : 'Nicht mehr angeheftet');
  loadCatchupContent();
});
// "Später" on a sleeping show, and showing them again: all at once, or one (U50) from the list behind "N später"
let catchupLaterOpen = false;
$('list').addEventListener('click', e => {
  const later = e.target.closest('[data-later]'),
    back = e.target.closest('[data-later-show]'),
    one = e.target.closest('[data-later-back]'),
    open = e.target.closest('[data-later-open]');
  if (!later && !back && !one && !open) return;
  if (open) catchupLaterOpen = !catchupLaterOpen;
  else if (later) {
    const all = catchupLater();
    all[later.dataset.later] = Date.now() + LATER_MS;
    saveCatchupLater(all);
    notice('Für zwei Wochen aus Catch-up ausgeblendet');
  } else if (one) {
    const all = catchupLater();
    delete all[one.dataset.laterBack];
    saveCatchupLater(all);
    notice('Wieder in Catch-up');
  } else {
    saveCatchupLater({});
    catchupLaterOpen = false;
  }
  loadCatchupContent();
});
