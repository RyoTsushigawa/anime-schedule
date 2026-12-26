// Manga: AniList's catalog with search and filters, plus the saved and the last read titles of this browser.
// Reading happens at the provider AniList names; the page itself holds no chapters. Chapters read go to the
// AniList or MAL account connected on the Plan.
(() => {
  const FIELDS =
    'id idMal title{romaji english}coverImage{large}chapters status countryOfOrigin siteUrl externalLinks{site url type language}';
  const VARS =
    '$page:Int,$ids:[Int],$malIds:[Int],$onList:Boolean,$search:String,$country:CountryCode,$genres:[String],$sites:[Int],$status:MediaStatus,$sort:[MediaSort]';
  const FILTER =
    'type:MANGA,isAdult:false,format_not:NOVEL,id_in:$ids,idMal_in:$malIds,onList:$onList,search:$search,countryOfOrigin:$country,genre_in:$genres,licensedById_in:$sites,status:$status,sort:$sort';
  // genre_in wants every genre given, not any of them
  // the genres and providers are asked once, with the first page; an AniList account's own entries come with the titles
  const query = (genres, own) =>
    `query(${VARS}){Page(page:$page,perPage:30){pageInfo{hasNextPage}media(${FILTER}){${FIELDS}${own ? ' mediaListEntry{progress status}' : ''}}}${genres ? 'GenreCollection ExternalLinkSourceCollection(mediaType:MANGA,type:STREAMING){id language}' : ''}}`;
  const SAVE =
    'mutation($id:Int,$progress:Int,$status:MediaListStatus){SaveMediaListEntry(mediaId:$id,progress:$progress,status:$status){progress status}}';
  const ENTRY = 'query($id:Int){Media(id:$id){mediaListEntry{progress status}}}';
  const STATUS = {
    RELEASING: 'Laufend',
    FINISHED: 'Abgeschlossen',
    HIATUS: 'Pausiert',
    CANCELLED: 'Abgebrochen',
    NOT_YET_RELEASED: 'Angekündigt'
  };
  const LIST = {
    CURRENT: 'Lese ich',
    REPEATING: 'Lese ich nochmal',
    COMPLETED: 'Durchgelesen',
    PLANNING: 'Geplant',
    PAUSED: 'Pausiert',
    DROPPED: 'Abgebrochen'
  };
  const KIND = { JP: 'Manga', KR: 'Manhwa', CN: 'Manhua', TW: 'Manhua' };
  const LANGUAGE = {
    German: 'Deutsch',
    English: 'Englisch',
    Japanese: 'Japanisch',
    Korean: 'Koreanisch',
    Chinese: 'Chinesisch',
    French: 'Französisch',
    Spanish: 'Spanisch',
    Portuguese: 'Portugiesisch',
    Indonesian: 'Indonesisch'
  };
  const VIEWS = { mangaAll: 'all', mangaSaved: 'saved', mangaRecent: 'recent', mangaMine: 'mine' };
  const MOST = 100000;
  const SAVED = 'mangaSaved',
    RECENT = 'mangaRecent';
  const idsIn = key => {
    const ids = stash.json(key, []);
    return Array.isArray(ids) ? ids.filter(Number.isInteger) : [];
  };
  const savedIds = () => idsIn(SAVED);
  // newest first; no more than one page of titles
  const remember = id => stash.set(RECENT, JSON.stringify([id, ...idsIn(RECENT).filter(x => x !== id)].slice(0, 30)));

  const accounts = [...stash.json('anilistAccounts', []), ...stash.json('malAccounts', [])].filter(
    a => a?.token && a.name && (!a.expires || a.expires > Date.now())
  );
  const isMal = a => a?.provider === 'mal',
    service = a => (isMal(a) ? 'MAL' : 'AniList'),
    keyOf = a => (isMal(a) ? 'mal' : 'anilist') + ':' + a.name,
    byKey = key => accounts.find(a => keyOf(a) === key);
  // the account chosen here, else the one active on the Plan
  const planProvider = stash.get('listProvider') || 'anilist';
  let account =
    byKey(stash.get('mangaAccount')) ||
    byKey(planProvider + ':' + stash.get(planProvider === 'mal' ? 'malActive' : 'anilistActive')) ||
    accounts[0];
  // the other account, while the Plan's Listen-Abgleich is on
  const partner = () => {
    const pair = stash.json('listSyncPairs', {})[keyOf(account)],
      other = pair?.enabled && byKey(pair.target);
    return other && isMal(other) !== isMal(account) ? other : null;
  };

  let view = 'all',
    page = 1,
    run = 0,
    genres = [], // the chosen ones: a title has all of them
    sources = [], // AniList's providers, each with its language
    malEntries = null, // the MAL account's whole list, read once
    typing;
  const shown = new Map(); // the titles on the page, each with its list entry

  // the provider's page: the chosen language, German, English, then whatever there is
  const readLink = links => {
    const at = (links || []).filter(l => l.type === 'STREAMING' && /^https:\/\//i.test(l.url));
    const wanted = [$('mangaLanguage').value, 'German', 'English'];
    return wanted.map(w => at.find(l => w && l.language === w)).find(Boolean) || at[0];
  };
  const nameOf = m => m.title.english || m.title.romaji;
  // the number of chapters is only certain once a title has ended
  const lastOf = m => (m.status === 'FINISHED' && m.chapters) || 0;
  const saveButton = id => {
    const on = savedIds().includes(id);
    return html`<button type="button" class="pill" data-save="${id}" aria-pressed="${on}">
      ${on ? '✓ Gemerkt' : 'Merken'}
    </button>`;
  };
  // all chapters are read, but the list doesn't say so yet (the title ended after its last chapter was entered)
  const unfinished = m => lastOf(m) > 0 && m.entry?.progress >= lastOf(m) && m.entry.status !== 'COMPLETED';
  const tracker = m => {
    if (!account || (isMal(account) && !(m.idMal && malEntries))) return '';
    const read = m.entry?.progress || 0,
      last = lastOf(m),
      done = unfinished(m),
      full = last && read >= last && !done ? html` disabled` : '';
    return html`<div class="manga-track">
      <label
        >Kapitel
        <input
          type="number"
          class="manga-count"
          data-read="${m.id}"
          value="${read}"
          min="0"
          max="${last ? Math.max(last, read) : MOST}"
          step="1"
          inputmode="numeric"
          title="Gelesene Kapitel"
      /></label>
      <button
        type="button"
        class="pill"
        data-next="${m.id}"
        title="${done ? 'Als durchgelesen' : 'Ein Kapitel mehr'} auf ${service(account)} eintragen"
        ${full}
      >
        ${done ? 'Durchgelesen' : '+1'}
      </button>
      ${m.entry ? html`<small>${LIST[m.entry.status] || ''}</small>` : ''}
    </div>`;
  };
  // a provider that isn't German says so on the button
  const readLabel = l =>
    l.language && l.language !== 'German' ? `Lesen · ${LANGUAGE[l.language] || l.language}` : 'Lesen';
  const card = m => {
    const read = readLink(m.externalLinks),
      facts = [KIND[m.countryOfOrigin], m.chapters && m.chapters + ' Kapitel', STATUS[m.status]];
    return html`<li data-id="${m.id}">
      <img src="${m.coverImage?.large || 'cover-fallback.svg'}" alt="" width="76" height="108" loading="lazy" />
      <div class="manga-info">
        <a class="manga-title" href="${m.siteUrl}" target="_blank" rel="noopener noreferrer">${nameOf(m)}</a>
        <small>${facts.filter(Boolean).join(' · ')}</small>${tracker(m)}
        <div class="manga-actions">
          ${read
            ? html`<a
                class="pill"
                data-open="${m.id}"
                href="${read.url}"
                target="_blank"
                rel="noopener noreferrer"
                title="Lesen bei ${read.site}"
                >${readLabel(read)}</a
              >`
            : ''}${saveButton(m.id)}
        </div>
      </div>
    </li>`;
  };

  function drawAccount(note = '') {
    const box = $('mangaAccount');
    $('mangaMine').hidden = !account;
    if (!account) {
      box.textContent =
        'Nicht angemeldet: auf der Hauptseite AniList oder MyAnimeList verbinden, um gelesene Kapitel einzutragen.';
      return;
    }
    const label = a => `${service(a)} · ${a.name}`,
      options = accounts.map(
        a => html`<option value="${keyOf(a)}" ${a === account ? html` selected` : ''}>${label(a)}</option>`
      ),
      who =
        accounts.length > 1
          ? html`<select id="mangaWho" class="pill" aria-label="Konto">
              ${options}
            </select>`
          : html`<b>${label(account)}</b>`,
      other = partner();
    box.innerHTML = String(
      html`Kapitel eintragen auf ${who}${other ? ` und ${label(other)}` : ''}<span id="mangaNote" role="status"
          >${note}</span
        >`
    );
  }

  function drawGenres() {
    $('mangaGenres').innerHTML = genres
      .map(g =>
        String(html`<button type="button" class="pill" data-genre="${g}" title="${g} entfernen">${g} ×</button>`)
      )
      .join('');
    for (const o of $('mangaGenre').options) o.disabled = genres.includes(o.value);
    $('mangaGenre').options[0].text = genres.length ? 'Weiteres wählen' : 'Alle';
    $('mangaGenre').value = '';
  }

  async function load(next = false) {
    clearTimeout(typing);
    const mine = ++run,
      box = $('mangaState'),
      ids = view === 'recent' ? idsIn(RECENT) : savedIds(),
      wanted = next ? page + 1 : 1;
    $('mangaMore').hidden = true;
    if (!next) {
      $('mangaList').innerHTML = '';
      shown.clear();
    }
    if (['saved', 'recent'].includes(view) && !ids.length) {
      box.textContent =
        view === 'saved'
          ? 'Noch nichts gemerkt. „Merken“ bei einem Titel legt ihn hier ab.'
          : 'Noch nichts gelesen. Titel, bei denen du „Lesen“ öffnest oder Kapitel einträgst, stehen dann hier.';
      return;
    }
    showLoading(box, 'tiles', 'Lade Titel …');
    const search = $('mangaSearch').value.trim(),
      vars = { page: wanted, sort: [$('mangaSort').value] };
    if (['saved', 'recent'].includes(view)) vars.ids = ids;
    if (search) vars.search = search;
    for (const [key, field] of [
      ['country', 'mangaCountry'],
      ['status', 'mangaStatus']
    ])
      if ($(field).value) vars[key] = $(field).value;
    if (genres.length) vars.genres = genres;
    const language = $('mangaLanguage').value;
    if (language) vars.sites = sources.filter(s => s.language === language).map(s => s.id);
    try {
      if (isMal(account) && !malEntries) {
        const entries = await MAL.mangaList(account).catch(e => {
          if (mine !== run) return null;
          if (view === 'mine') throw e;
          drawAccount(failText(e, 'MAL-Liste nicht geladen')); // the catalog still works without it
          return null;
        });
        if (mine !== run) return;
        malEntries = entries;
        if (entries) drawAccount();
      }
      if (view === 'mine' && !isMal(account)) vars.onList = true;
      if (view === 'mine' && isMal(account)) {
        if (!malEntries.size) {
          box.textContent = 'Auf deiner MAL-Liste steht noch kein Manga.';
          return;
        }
        vars.malIds = [...malEntries.keys()];
      }
      const own = !!account && !isMal(account),
        data = await anilist(query($('mangaGenre').length < 2, own), vars, own ? account.token : undefined);
      if (mine !== run) return; // a newer search has started
      page = wanted;
      if (view === 'recent') data.Page.media.sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id));
      for (const m of data.Page.media) {
        m.entry = (own ? m.mediaListEntry : malEntries?.get(m.idMal)) || null;
        shown.set(m.id, m);
      }
      $('mangaList').insertAdjacentHTML('beforeend', data.Page.media.map(m => String(card(m))).join(''));
      for (const g of data.GenreCollection || []) if (g !== 'Hentai') $('mangaGenre').add(new Option(g, g));
      if (data.ExternalLinkSourceCollection) {
        sources = data.ExternalLinkSourceCollection;
        $('mangaLanguage').disabled = false;
      }
      $('mangaMore').hidden = !data.Page.pageInfo.hasNextPage;
      box.textContent = $('mangaList').children.length ? '' : 'Keine Titel gefunden.';
    } catch (e) {
      if (mine !== run) return;
      box.textContent = failText(e, 'Titel nicht geladen');
      retrySoon(box, () => mine === run && load(next));
    }
  }

  const saveTo = async (to, m, entry) => {
    if (!isMal(to)) return (await anilist(SAVE, { id: m.id, ...entry }, to.token, { retries: 0 })).SaveMediaListEntry;
    if (!m.idMal) throw new Error('MAL kennt diesen Titel nicht');
    return MAL.saveManga(to, m.idMal, entry);
  };
  // the linked account may be ahead (the two lists were never compared): then its entry stays, as on the Plan
  async function saveToPartner(to, m, entry, own) {
    if (isMal(to) && !m.idMal) throw new Error('MAL kennt diesen Titel nicht');
    const theirs = isMal(to)
      ? await MAL.mangaOf(to, m.idMal)
      : (await anilist(ENTRY, { id: m.id }, to.token)).Media?.mediaListEntry;
    const ahead =
      theirs &&
      (theirs.progress > Math.max(own, entry.progress) ||
        (theirs.status === 'COMPLETED' && theirs.progress >= entry.progress && entry.progress > own));
    if (ahead) return `${service(to)} ist schon weiter (Kapitel ${theirs.progress}); der Stand dort bleibt.`;
    await saveTo(to, m, entry);
    return '';
  }
  async function track(m, progress, refocus) {
    const to = account,
      other = partner(),
      last = lastOf(m),
      own = m.entry?.progress || 0,
      box = () => $('mangaList').querySelector(`[data-id="${m.id}"] .manga-track`),
      redraw = () => {
        if (to !== account || !box()) return;
        box().outerHTML = String(tracker(shown.get(m.id)));
        // the button pressed by keyboard was switched off meanwhile: go on from the same place
        if (refocus && document.activeElement === document.body)
          (box().querySelector('[data-next]:enabled') || box().querySelector('input')).focus();
      };
    if (
      !Number.isInteger(progress) ||
      progress < 0 ||
      progress > (last ? Math.max(last, own) : MOST) ||
      (progress === m.entry?.progress && !unfinished(m))
    ) {
      redraw();
      return;
    }
    const again = m.entry?.status === 'REPEATING',
      entry = { progress, status: last && progress >= last ? 'COMPLETED' : again ? 'REPEATING' : 'CURRENT' };
    for (const el of box().querySelectorAll('input, button')) el.disabled = true;
    $('mangaNote').textContent = 'Speichert …';
    let note;
    try {
      const saved = await saveTo(to, m, entry);
      m.entry = saved;
      if (to === account) {
        // the list may have been drawn again meanwhile
        if (shown.has(m.id)) shown.get(m.id).entry = saved;
        if (isMal(to)) malEntries?.set(m.idMal, saved);
      }
      remember(m.id);
      note = `Gespeichert: ${nameOf(m)}, Kapitel ${saved.progress}.`;
      if (other)
        try {
          note = `${note} ${await saveToPartner(other, m, entry, own)}`.trim();
        } catch (e) {
          note = failText(e, `Auf ${service(to)} gespeichert, auf ${service(other)} nicht`);
        }
    } catch (e) {
      note = failText(e, 'Nicht gespeichert');
    }
    redraw();
    if (to === account) $('mangaNote').textContent = note;
  }

  for (const [id, name] of Object.entries(VIEWS))
    $(id).onclick = () => {
      view = name;
      for (const other of Object.keys(VIEWS)) $(other).setAttribute('aria-pressed', other === id);
      $('mangaSort').disabled = name === 'recent'; // always the newest first
      load();
    };
  $('mangaMore').onclick = () => load(true);
  for (const id of ['mangaCountry', 'mangaLanguage', 'mangaStatus', 'mangaSort']) $(id).onchange = () => load();
  $('mangaGenre').onchange = e => {
    if (e.target.value) genres.push(e.target.value);
    drawGenres();
    load();
  };
  $('mangaGenres').onclick = e => {
    const genre = e.target.closest('[data-genre]')?.dataset.genre;
    if (!genre) return;
    genres = genres.filter(g => g !== genre);
    drawGenres();
    $('mangaGenre').focus();
    load();
  };
  $('mangaSearch').oninput = () => {
    clearTimeout(typing);
    typing = setTimeout(load, 500);
  };
  $('mangaAccount').onchange = e => {
    account = byKey(e.target.value);
    malEntries = null;
    stash.set('mangaAccount', keyOf(account));
    drawAccount();
    load();
  };
  $('mangaList').onchange = e => {
    const m = shown.get(Number(e.target.dataset.read));
    if (m) track(m, e.target.valueAsNumber);
  };
  $('mangaList').onclick = e => {
    const next = shown.get(Number(e.target.closest('[data-next]')?.dataset.next));
    if (next) track(next, (next.entry?.progress || 0) + (unfinished(next) ? 0 : 1), e.detail === 0);
    const opened = e.target.closest('[data-open]');
    if (opened) remember(Number(opened.dataset.open));
    const button = e.target.closest('[data-save]');
    if (!button) return;
    const id = Number(button.dataset.save),
      ids = savedIds();
    stash.set(SAVED, JSON.stringify(ids.includes(id) ? ids.filter(x => x !== id) : [...ids, id]));
    // in the Merkliste a removed title stays until the next load, so a slip can be undone
    button.outerHTML = saveButton(id);
    $('mangaList').querySelector(`[data-save="${id}"]`).focus();
  };
  // a MAL login in use is extended (mal.js): keep the new end, as the Plan does
  addEventListener('mal-session-renewed', () => {
    const ends = new Map(accounts.map(a => [a.token, a.expires]));
    const all = stash.json('malAccounts', []).map(a => ({ ...a, expires: ends.get(a.token) || a.expires }));
    stash.set('malAccounts', JSON.stringify(all));
  });
  drawAccount();
  load();
})();
