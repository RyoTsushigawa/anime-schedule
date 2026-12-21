// Main page: "Anime hinzufügen" (Mehr › Plan), only with Bearbeitungszugang. The delays helper (v29) checks the
// editor code or the owner's GitHub key, has the votes helper write the new row into the Guckplan tab of the show's
// start and keeps the show in moves.json "addedShows": an AniList show by its id (planIds asks AniList for it before
// the next German run knows it), a show AniList doesn't have with a weekly schedule of its own (addedAirings).
let addShowPick = null,
  addShowVote = 'Ja';
// a show without AniList: a stand-in id below zero (never sent to AniList or a list), the same on every device
const addedId = title => -1 - ([...title].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) % 1e9);
// Episode n of a show of its own airs at start + (n - 1) weeks, at its time on the device clock (German times,
// like the Plan's); an upload the morning run saw on YouTube (airings.json "uploads") counts instead.
function addedAirings(start, uploads = sharedUploads) {
  const from = +start,
    to = from + 7 * 86400000,
    items = [];
  for (const s of addedShows) {
    if (s.anilist || !/^\d{4}-\d{2}-\d{2}$/.test(s.start || '')) continue;
    const [y, mo, d] = s.start.split('-').map(Number),
      [h, mi] = String(s.time || '00:00')
        .split(':')
        .map(Number);
    const seen = new Map((uploads?.[s.title] || []).map(([ep, at]) => [ep, at * 1000]));
    const media = {
      id: addedId(s.title),
      isAdult: false,
      episodes: s.episodes,
      title: { romaji: s.title, english: s.english || s.title },
      synonyms: [],
      siteUrl: s.link || '',
      coverImage: { medium: '' },
      externalLinks: s.link ? [{ site: /youtu/i.test(s.link) ? 'YouTube' : 'Link', url: s.link }] : []
    };
    for (let ep = 1; ep <= s.episodes; ep++) {
      const at = seen.get(ep) ?? +new Date(y, mo - 1, d + (ep - 1) * 7, h, mi);
      if (at >= from && at < to) items.push({ airingAt: Math.floor(at / 1000), episode: ep, media });
    }
  }
  return items;
}
let sharedUploads = null;
sharedAirings().then(f => {
  if (!f?.uploads || !addedShows.some(s => f.uploads[s.title])) return;
  sharedUploads = f.uploads;
  safeLoad(true);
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
    link = $('addShowLink').value.trim(),
    episodes = Number($('addShowEpisodes').value);
  if (!title || !/^\d{4}-\d{2}-\d{2}$/.test(start) || !/^\d{2}:\d{2}$/.test(time))
    return say('Titel, erste Folge und Uhrzeit fehlen noch.');
  if (!addShowPick && !(episodes >= 1 && episodes <= 60)) return say('Folgen: eine Zahl von 1 bis 60.');
  if (link && !/^https:\/\//.test(link)) return say('Der Link muss mit https:// anfangen.');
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
        : { title, ...(link && { link }), start, time, episodes }
    },
    ...(!movesKey && { editor: editorCode })
  };
  $('addShowSave').disabled = true;
  say('Wird eingetragen …');
  try {
    const res = await fetch(delaysUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(movesKey && { 'X-Owner-Key': movesKey }) },
      body: JSON.stringify(body)
    });
    const file = await res.json().catch(() => ({}));
    if (!res.ok) {
      if (Number(res.headers.get('X-Helper-Version')) < 29)
        throw new Error('der Speicher-Dienst kann das noch nicht (Version 29 nötig)');
      throw new Error(file.error || `Speicher-Dienst antwortet ${res.status}`);
    }
    keepOwnSave(file);
    applyMovesSnapshot(file);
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
