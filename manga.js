// Manga: AniList's catalog with search and filters, and a list of saved titles in this browser.
// Reading happens at the provider AniList names; the page itself holds no chapters. Chapters read go to the
// AniList or MAL account connected on the Plan.
(() => {
  const FIELDS =
    'id idMal title{romaji english}coverImage{large}chapters status countryOfOrigin siteUrl externalLinks{site url type language}';
  const VARS =
    '$page:Int,$ids:[Int],$malIds:[Int],$onList:Boolean,$search:String,$country:CountryCode,$genre:String,$status:MediaStatus,$sort:[MediaSort]';
  const FILTER =
    'type:MANGA,isAdult:false,format_not:NOVEL,id_in:$ids,idMal_in:$malIds,onList:$onList,search:$search,countryOfOrigin:$country,genre:$genre,status:$status,sort:$sort';
  // the genres are asked once, with the first page; an AniList account's own entries come with the titles
  const query = (genres, own) =>
    `query(${VARS}){Page(page:$page,perPage:30){pageInfo{hasNextPage}media(${FILTER}){${FIELDS}${own ? ' mediaListEntry{progress status}' : ''}}}${genres ? 'GenreCollection' : ''}}`;
  const SAVE =
    'mutation($id:Int,$progress:Int,$status:MediaListStatus){SaveMediaListEntry(mediaId:$id,progress:$progress,status:$status){progress status}}';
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
  const VIEWS = { mangaAll: 'all', mangaSaved: 'saved', mangaMine: 'mine' };
  const MOST = 100000;
  const SAVED = 'mangaSaved';
  const savedIds = () => {
    const ids = stash.json(SAVED, []);
    return Array.isArray(ids) ? ids.filter(Number.isInteger) : [];
  };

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
    malEntries = null, // the MAL account's whole list, read once
    typing;
  const shown = new Map(); // the titles on the page, each with its list entry

  // the provider's page: German first, then English, then whatever there is
  const readLink = links => {
    const at = (links || []).filter(l => l.type === 'STREAMING' && /^https:\/\//i.test(l.url));
    return at.find(l => l.language === 'German') || at.find(l => l.language === 'English') || at[0];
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
  const tracker = m => {
    if (!account || (isMal(account) && !(m.idMal && malEntries))) return '';
    const read = m.entry?.progress || 0,
      last = lastOf(m),
      full = last && read >= last ? html` disabled` : '';
    return html`<div class="manga-track">
      <label
        >Kapitel
        <input
          type="number"
          class="manga-count"
          data-read="${m.id}"
          value="${read}"
          min="0"
          max="${last || MOST}"
          step="1"
          inputmode="numeric"
          title="Gelesene Kapitel"
      /></label>
      <button
        type="button"
        class="pill"
        data-next="${m.id}"
        title="Ein Kapitel mehr auf ${service(account)} eintragen"
        ${full}
      >
        +1
      </button>
      ${m.entry ? html`<small>${LIST[m.entry.status] || ''}</small>` : ''}
    </div>`;
  };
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
                href="${read.url}"
                target="_blank"
                rel="noopener noreferrer"
                title="Lesen bei ${read.site}"
                >Lesen</a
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

  async function load(next = false) {
    clearTimeout(typing);
    const mine = ++run,
      box = $('mangaState'),
      ids = savedIds(),
      wanted = next ? page + 1 : 1;
    $('mangaMore').hidden = true;
    if (!next) {
      $('mangaList').innerHTML = '';
      shown.clear();
    }
    if (view === 'saved' && !ids.length) {
      box.textContent = 'Noch nichts gemerkt. „Merken“ bei einem Titel legt ihn hier ab.';
      return;
    }
    showLoading(box, 'tiles', 'Lade Titel …');
    const search = $('mangaSearch').value.trim(),
      vars = { page: wanted, sort: [$('mangaSort').value] };
    if (view === 'saved') vars.ids = ids;
    if (search) vars.search = search;
    for (const [key, field] of [
      ['country', 'mangaCountry'],
      ['genre', 'mangaGenre'],
      ['status', 'mangaStatus']
    ])
      if ($(field).value) vars[key] = $(field).value;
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
      for (const m of data.Page.media) {
        m.entry = (own ? m.mediaListEntry : malEntries?.get(m.idMal)) || null;
        shown.set(m.id, m);
      }
      $('mangaList').insertAdjacentHTML('beforeend', data.Page.media.map(m => String(card(m))).join(''));
      for (const g of data.GenreCollection || []) if (g !== 'Hentai') $('mangaGenre').add(new Option(g, g));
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
  async function track(m, progress) {
    const to = account,
      other = partner(),
      last = lastOf(m),
      box = () => $('mangaList').querySelector(`[data-id="${m.id}"] .manga-track`),
      redraw = () => {
        if (to === account && box()) box().outerHTML = String(tracker(shown.get(m.id)));
      };
    if (!Number.isInteger(progress) || progress < 0 || progress > (last || MOST) || progress === m.entry?.progress) {
      redraw();
      return;
    }
    const again = m.entry?.status === 'REPEATING',
      entry = { progress, status: last && progress === last ? 'COMPLETED' : again ? 'REPEATING' : 'CURRENT' };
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
      note = `Gespeichert: ${nameOf(m)}, Kapitel ${saved.progress}.`;
      if (other)
        await saveTo(other, m, entry).catch(e => {
          note = failText(e, `Auf ${service(to)} gespeichert, auf ${service(other)} nicht`);
        });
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
      load();
    };
  $('mangaMore').onclick = () => load(true);
  for (const id of ['mangaCountry', 'mangaGenre', 'mangaStatus', 'mangaSort']) $(id).onchange = () => load();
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
    if (next) track(next, (next.entry?.progress || 0) + 1);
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
