// Main page: "Anime hinzufügen" (Mehr › Plan), only with Bearbeitungsrechte. The delays helper (v31) checks the
// sign-in (the owner or a person in moves.json "editors"), has the votes helper write the new row into the Guckplan tab of the show's
// start and keeps the show in moves.json "addedShows": an AniList show by its id (planIds asks AniList for it before
// the next German run knows it), a show AniList doesn't have with a weekly schedule of its own (addedAirings).
let addShowPick = null,
  addShowVote = 'Ja';
// a show without AniList: a stand-in id below zero (never sent to AniList or a list), the same on every device
const addedId = title => -1 - ([...title].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) % 1e9);
// Episode n of a show of its own airs at start + (n - 1) weeks, at its time on the device clock (German times,
// like the Plan's); an upload the morning run saw on YouTube (airings.json "uploads") counts instead.
function addedTimes(s, uploads = sharedUploads) {
  if (s.anilist || !/^\d{4}-\d{2}-\d{2}$/.test(s.start || '')) return [];
  const [y, mo, d] = s.start.split('-').map(Number),
    [h, mi] = String(s.time || '00:00')
      .split(':')
      .map(Number);
  const seen = new Map((uploads?.[s.title] || []).map(([ep, at]) => [ep, at * 1000]));
  return Array.from({ length: s.episodes || 0 }, (_, i) => seen.get(i + 1) ?? +new Date(y, mo - 1, d + i * 7, h, mi));
}
function addedMedia(s, times = addedTimes(s), now = Date.now()) {
  const next = times.findIndex(at => at > now),
    [y, mo, d] = s.start.split('-').map(Number);
  return {
    // with an AniList page (anilistId) it is that show: ✓ goes to the list as usual, otherwise only this browser
    id: s.anilistId || addedId(s.title),
    ...(s.malId && { idMal: s.malId }),
    isAdult: false,
    episodes: s.episodes,
    status: next < 0 ? 'FINISHED' : 'RELEASING',
    startDate: { year: y, month: mo, day: d },
    nextAiringEpisode: next < 0 ? null : { episode: next + 1, airingAt: Math.floor(times[next] / 1000) },
    title: { romaji: s.title, english: s.english || s.title },
    synonyms: [],
    siteUrl: s.anilistId
      ? `https://anilist.co/anime/${s.anilistId}`
      : s.malId
        ? `https://myanimelist.net/anime/${s.malId}`
        : s.link || '',
    coverImage: { medium: coverFor(s.anilistId) },
    externalLinks: s.link ? [{ site: /youtu/i.test(s.link) ? 'YouTube' : 'Link', url: s.link }] : []
  };
}
function addedAirings(start) {
  const from = +start,
    to = from + 7 * 86400000,
    items = [];
  for (const s of addedShows) {
    const times = addedTimes(s);
    if (!times.length) continue;
    const media = addedMedia(s, times);
    times.forEach((at, i) => {
      if (at >= from && at < to) items.push({ airingAt: Math.floor(at / 1000), episode: i + 1, media });
    });
  }
  return items;
}
// Seen episodes of a show of its own: no list has it, so this browser keeps them, per person
const addedProgressKey = person => 'addedProgress:v1:' + person;
function addedProgress(person, id) {
  const n = Number(stash.json(addedProgressKey(person), {})?.[id]);
  return Number.isSafeInteger(n) && n > 0 ? n : 0;
}
const addedWatchButton = (id, episode, person = ownPerson()) =>
  `<button type="button" class="watch${addedProgress(person, id) >= episode ? ' done' : ''}" data-added-watch="${id}" data-added-episode="${episode}" title="Bis Folge ${episode} gesehen (in diesem Browser)" aria-label="Bis Folge ${episode} gesehen">✓</button>`;
// Catch-up: the shows of its own this person watches in the Guckplan, like the plan's shows missing from a list
function addedEntries(plan, person) {
  if (!plan?.shows || !person) return [];
  const mine = [...picks(plan, person).keys(), ...plan.shows.filter(show => watchesAlone(show, person))];
  return addedShows
    .filter(
      s => !s.anilist && s.start && mine.some(show => titleMatches([show.romaji, show.english], [s.title, s.english]))
    )
    .map(s => {
      const media = addedMedia(s);
      // a show with an AniList page: progress from the list (loadCatchupContent puts the list's in)
      return media.id > 0
        ? { media, progress: myProgress.get(media.id) || 0, missing: !knownEntries.has(media.id) }
        : { media, progress: addedProgress(person, media.id), missing: false };
    });
}
$('list').addEventListener('click', e => {
  const button = e.target.closest('[data-added-watch]');
  if (!button) return;
  e.stopImmediatePropagation();
  const person = isLocalList() && listView() ? localListPerson() : ownPerson(),
    id = button.dataset.addedWatch,
    episode = Number(button.dataset.addedEpisode);
  if (!person) return notice('Erst oben deinen Namen wählen.');
  const saved = stash.json(addedProgressKey(person), {}) || {};
  // a second click on the last ticked episode takes it back
  saved[id] = saved[id] === episode ? episode - 1 : episode;
  stash.set(addedProgressKey(person), JSON.stringify(saved));
  load(true);
});
let sharedUploads = null;
sharedAirings().then(f => {
  if (!f?.uploads) return;
  sharedUploads = f.uploads; // kept even when moves.json (addedShows) comes later
  if (addedShows.some(s => f.uploads[s.title])) safeLoad(true);
});

const ADD_SEARCH = `query ($s: String) { Page(perPage: 6) { media(search: $s, type: ANIME, isAdult: false, sort: SEARCH_MATCH) {
  id format status episodes title { romaji english } coverImage { medium } startDate { year month day }
  nextAiringEpisode { episode airingAt } } } }`;
const addShowDay = d =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const addShowHM = d => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
function addShowStep(form) {
  $('addShowSearch').hidden = form;
  $('addShowForm').hidden = !form;
  $('addShowBack').hidden = !form;
  $('addShowSave').hidden = !form;
  $('addShowStatus').textContent = '';
}
function addShowOpen() {
  addShowPick = null;
  const tab = tabFor(tabs, Date.now() + 14 * 86400000);
  $('addShowIntro').textContent =
    `Kommt als neue Zeile in den ${tab?.name || 'Guckplan'}. Abstimmen geht danach wie immer.`;
  $('addShowQuery').value = '';
  for (const id of ['addShowLink', 'addShowAniList', 'addShowMal', 'addShowEpisodes']) $(id).value = $(id).defaultValue;
  $('addShowResults').innerHTML = '';
  $('addShowVoteLabel').textContent = `Deine Stimme (${ownPerson() || 'du'})`;
  addShowStep(false);
  $('miscMenu').hidden = true;
  $('addShowDlg').showModal();
  $('addShowQuery').focus();
}
function addShowFill(m) {
  addShowPick = m;
  const first = m?.nextAiringEpisode?.episode === 1 ? new Date(m.nextAiringEpisode.airingAt * 1000) : null;
  const sd = m?.startDate;
  const start = first || (sd?.year && sd.month && sd.day ? new Date(sd.year, sd.month - 1, sd.day, 20) : new Date());
  $('addShowFormIntro').textContent = m
    ? 'Von AniList. Tag und Uhrzeit sind der Termin im Guckplan; passe sie an, wenn ihr anders schaut.'
    : 'Nicht auf AniList: die Seite plant die Folgen selbst, jede Woche zur angegebenen Zeit. Mit einem YouTube-Link zählt der echte Upload (der Morgenlauf schaut nach).';
  $('addShowName').value = m ? m.title.romaji || m.title.english : $('addShowQuery').value.trim();
  $('addShowName').readOnly = !!m;
  $('addShowLinkBox').hidden = !!m;
  $('addShowEpisodesBox').hidden = !!m;
  $('addShowPages').hidden = !!m;
  $('addShowStart').value = addShowDay(start);
  $('addShowTime').value = first ? addShowHM(first) : '20:00';
  $('addShowWo').value = m ? 'C' : 'Y';
  addShowStep(true);
  $('addShowName').focus();
}
let addSearchTimer = 0;
$('addShowQuery').oninput = () => {
  clearTimeout(addSearchTimer);
  const s = $('addShowQuery').value.trim();
  if (s.length < 3) return ($('addShowResults').innerHTML = '');
  addSearchTimer = setTimeout(async () => {
    $('addShowStatus').textContent = 'Suche auf AniList …';
    try {
      const found = (await anilist(ADD_SEARCH, { s }, undefined, { retries: 1, timeout: 12000 })).Page.media;
      if ($('addShowQuery').value.trim() !== s) return;
      $('addShowResults').innerHTML = found.length
        ? found
            .map((m, i) => {
              const sd = m.startDate,
                when = m.nextAiringEpisode
                  ? 'ab ' + shortDayDate(new Date(m.nextAiringEpisode.airingAt * 1000))
                  : sd?.year
                    ? String(sd.year)
                    : 'ohne Termin';
              return `<button type="button" class="add-show-hit" role="option" data-hit="${i}"><img src="${m.coverImage?.medium ? safeUrl(m.coverImage.medium) : 'cover-fallback.svg'}" alt="" loading="lazy"><span><b>${esc(m.title.english || m.title.romaji)}</b><small class="muted">${esc([m.format, when, m.status === 'FINISHED' ? 'beendet' : ''].filter(Boolean).join(' · '))}</small></span></button>`;
            })
            .join('')
        : '<p class="muted">Nichts gefunden.</p>';
      $('addShowResults')
        .querySelectorAll('[data-hit]')
        .forEach(b => (b.onclick = () => addShowFill(found[+b.dataset.hit])));
      $('addShowStatus').textContent = '';
    } catch {
      $('addShowStatus').textContent =
        'AniList antwortet gerade nicht. Versuch es gleich nochmal oder trag die Serie von Hand ein.';
    }
  }, 400);
};
$('addShowManual').onclick = () => addShowFill(null);
$('addShowBack').onclick = () => addShowStep(false);
$('addShowVote').onclick = e => {
  const b = e.target.closest('[data-vote]');
  if (!b) return;
  addShowVote = b.dataset.vote;
  $('addShowVote')
    .querySelectorAll('[data-vote]')
    .forEach(x => x.setAttribute('aria-pressed', String(x === b)));
};
$('addShowSave').onclick = async () => {
  const say = t => ($('addShowStatus').textContent = t);
  const title = $('addShowName').value.trim(),
    start = $('addShowStart').value,
    time = $('addShowTime').value,
    // a show picked from AniList hides these fields: what was typed there before doesn't count
    byHand = id => (addShowPick ? '' : $(id).value.trim()),
    link = byHand('addShowLink'),
    anilistId = Number(/anilist\.co\/anime\/(\d+)/.exec(byHand('addShowAniList'))?.[1]) || 0,
    malId = Number(/myanimelist\.net\/anime\/(\d+)/.exec(byHand('addShowMal'))?.[1]) || 0,
    episodes = Number($('addShowEpisodes').value);
  if (!title || !/^\d{4}-\d{2}-\d{2}$/.test(start) || !/^\d{2}:\d{2}$/.test(time))
    return say('Titel, erste Folge und Uhrzeit fehlen noch.');
  if (!addShowPick && !(episodes >= 1 && episodes <= 60)) return say('Folgen: eine Zahl von 1 bis 60.');
  if (link && !/^https:\/\//.test(link)) return say('Der Link muss mit https:// anfangen.');
  if (byHand('addShowAniList') && !anilistId) return say('AniList-Link: so wie https://anilist.co/anime/12345.');
  if (byHand('addShowMal') && !malId) return say('MAL-Link: so wie https://myanimelist.net/anime/12345.');
  const [y, mo, d] = start.split('-').map(Number),
    date = new Date(y, mo - 1, d);
  const tab = tabFor(tabs, +date);
  if (!tab?.gid || !/^Guckplan /i.test(tab.name)) return say('Für dieses Datum gibt es noch keinen Guckplan-Tab.');
  const english = addShowPick ? addShowPick.title.english || '' : '';
  const person = ownPerson();
  const body = {
    addShow: {
      gid: String(tab.gid),
      row: {
        romaji: title,
        english,
        start: `${String(d).padStart(2, '0')}.${String(mo).padStart(2, '0')}.${y}`,
        wo: $('addShowWo').value,
        tag: DAY_TAGS[(date.getDay() + 6) % 7],
        time
      },
      ...(person && { vote: { person, value: addShowVote } }),
      added: addShowPick
        ? { title, ...(english && { english }), anilist: addShowPick.id }
        : {
            title,
            ...(link && { link }),
            ...(anilistId && { anilistId }),
            ...(malId && { malId }),
            start,
            time,
            episodes
          }
    }
  };
  $('addShowSave').disabled = true;
  say('Wird eingetragen …');
  try {
    const res = await fetch(delaysUrl, {
      method: 'POST',
      headers: headersAs(planPerson, { 'Content-Type': 'application/json' }),
      body: JSON.stringify(body)
    });
    const file = await res.json().catch(() => ({}));
    if (!res.ok) {
      if (Number(res.headers.get('X-Helper-Version')) < 31)
        throw new Error('der Speicher-Dienst kann das noch nicht (Version 31 nötig)');
      throw new Error(file.error || `Speicher-Dienst antwortet ${res.status}`);
    }
    keepOwnSave(file);
    applyMovesSnapshot(file);
    invalidatePlanCache(String(tab.gid));
    sheets.clear();
    $('addShowDlg').close();
    notice(`„${title}“ steht jetzt im ${tab.name}.`);
    safeLoad(true);
  } catch (e) {
    say(`Nicht eingetragen: ${e.message}.`);
  } finally {
    $('addShowSave').disabled = false;
  }
};
$('addShowButton').onclick = addShowOpen;
