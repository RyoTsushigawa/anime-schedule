// Main page, part 3: AniList/MAL lists and accounts, the menus, theme, accent and settings.
// when each list was last loaded from AniList / MyAnimeList (shown next to Catch-up's refresh button)
const listLoadedAt = new Map();
// Purge old public AniList list snapshots left by earlier app versions.
// Only profiles with a currently connected account may retain a local cache.
try {
  const linked = new Set(
    accounts.filter(a => a?.token && (a.provider || 'anilist') === 'anilist' && a.name).map(a => a.name.toLowerCase())
  );
  for (const key of Object.keys(localStorage))
    if (key.startsWith('list:') && !linked.has(key.slice(5))) {
      stash.drop(key);
    }
} catch {}

let catchupSnapshot = null;
function catchupRefreshMessage(before, after) {
  if (!before || !after || before.scope !== after.scope) return 'Liste aktualisiert.';
  let added = 0,
    removed = 0,
    watched = 0;
  for (const [id, row] of after.rows) {
    const old = before.rows.get(id);
    const overlap = old ? Math.max(0, Math.min(row.out, old.out) - Math.max(row.first, old.first) + 1) : 0;
    added += row.out - row.first + 1 - overlap;
  }
  for (const [id, row] of before.rows) {
    const next = after.rows.get(id);
    const overlap = next ? Math.max(0, Math.min(row.out, next.out) - Math.max(row.first, next.first) + 1) : 0;
    const gone = row.out - row.first + 1 - overlap;
    removed += gone;
    watched += Math.min(gone, Math.max(0, Math.min(row.out, after.progress.get(id) || 0) - row.first + 1));
  }
  const text = [
    added && `${added} ${added === 1 ? 'neue Folge' : 'neue Folgen'}`,
    watched && `${watched} ${watched === 1 ? 'Folge' : 'Folgen'} laut ${after.provider} gesehen`,
    removed > watched &&
      `${removed - watched} ${removed - watched === 1 ? 'weitere Folge entfallen' : 'weitere Folgen entfallen'}`
  ].filter(Boolean);
  return text.length ? text.join(' · ') + '.' : 'Liste aktualisiert · keine Änderung.';
}
async function anilistList(user, fresh = false, publicOnly = false) {
  if (!publicOnly && auth?.provider === 'mal' && user.toLowerCase() === auth.name.toLowerCase()) {
    const result = await MAL.list(auth, fresh);
    if (fresh && result.stale)
      throw new Error('MyAnimeList ist gerade nicht erreichbar; die gespeicherte Liste bleibt erhalten.');
    setNote(
      'list:' + user.toLowerCase(),
      result.stale ? `MyAnimeList antwortet nicht: Liste vom ${savedAt(result.stale)}.` : null
    );
    listLoadedAt.set(
      user.toLowerCase(),
      result.stale || result.time || listLoadedAt.get(user.toLowerCase()) || Date.now()
    );
    return result.entries.filter(e => ['CURRENT', 'REPEATING'].includes(e.status));
  }
  const key = 'list:' + user.toLowerCase();
  // Never display an older public snapshot of somebody else's AniList: a user may
  // have switched to Private or blocked us since that snapshot was saved.
  const own =
    !publicOnly &&
    auth &&
    (auth.provider || 'anilist') === 'anilist' &&
    auth.name?.toLowerCase() === user.toLowerCase();
  if (!own) {
    stash.drop(key);
    listLoadedAt.delete(user.toLowerCase());
  }
  let saved = null;
  if (own)
    try {
      saved = JSON.parse(localStorage.getItem(key));
    } catch {}
  if (
    !fresh &&
    own &&
    !saved?.outdated &&
    Array.isArray(saved?.entries) &&
    Number.isFinite(saved.time) &&
    Date.now() - saved.time >= 0 &&
    Date.now() - saved.time < LIST_CACHE_MS
  ) {
    setNote(key, null);
    listLoadedAt.set(user.toLowerCase(), saved.time);
    return fixTitles(saved.entries);
  }
  try {
    const readVersion = scoreVersion;
    const loadedFor = auth;
    const data = await anilist(LIST_QUERY, { user }, own ? auth.token : undefined);
    if (!Array.isArray(data?.MediaListCollection?.lists))
      throw new Error('AniList-Liste nicht verfügbar (möglicherweise privat oder blockiert).');
    const entries = data.MediaListCollection.lists.flatMap(l => l.entries || []);
    if (own && auth === loadedFor) {
      for (const entry of entries) {
        const { id } = entry.media,
          known = knownEntries.get(id);
        entry.score = readScore(id, entry.score, readVersion);
        if (known && freshWrite(id, readVersion)) entry.progress = known.progress;
      }
      stash.set(key, JSON.stringify({ time: Date.now(), entries }));
    }
    setNote(key, null);
    listLoadedAt.set(user.toLowerCase(), Date.now());
    return entries;
  } catch (e) {
    // A privacy denial is NOT a temporary outage. Never use even an own stale
    // snapshot when authorization is denied. Expired tokens need reconnection.
    if (
      [401, 403, 404].includes(e.status) ||
      /private|privat|blocked|blockiert|forbidden|access denied|not authorized|not found|not exist/i.test(
        e.message || ''
      )
    ) {
      stash.drop(key);
      listLoadedAt.delete(user.toLowerCase());
      throw e;
    }
    if (fresh || !own || !Array.isArray(saved?.entries)) throw e;
    setNote(key, `${unreachable('AniList')}: Eigene Liste vom ${savedAt(saved.time)}.`);
    listLoadedAt.set(user.toLowerCase(), saved.time);
    return fixTitles(saved.entries);
  }
}
$('refreshCatchup').onclick = async () => {
  const button = $('refreshCatchup');
  if (button.disabled || !listView()) return;
  const user = listUser(),
    friend = friendList.value,
    account = auth,
    selectedView = view;
  const before = selectedView === 'catchup' ? catchupSnapshot : null;
  if (!user) return;
  if (isLocalList()) {
    await loadCatchup(true);
    return;
  }
  const stillSelected = () =>
    auth === account && view === selectedView && listView() && listUser() === user && friendList.value === friend;
  button.disabled = true;
  button.setAttribute('aria-busy', 'true');
  button.textContent = 'Lädt …';
  try {
    await anilistList(user, true, !!friend);
    if (!stillSelected()) return;
    planShowsCache.time = 0;
    if (!friend && account && account.name.toLowerCase() === user.toLowerCase()) {
      await loadMe();
      if (!stillSelected()) return;
    }
    const refreshed = await loadCatchup(true);
    if (stillSelected() && (selectedView !== 'catchup' || refreshed)) notice(catchupRefreshMessage(before, refreshed));
  } catch (error) {
    if (stillSelected()) {
      const time = listLoadedAt.get(user.toLowerCase());
      notice(
        'Liste konnte nicht aktualisiert werden. ' +
          (time ? `Weiterhin sichtbar: Stand ${savedAt(time)}. ` : '') +
          error.message
      );
    }
  } finally {
    button.disabled = false;
    button.removeAttribute('aria-busy');
    button.innerHTML =
      '<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><use href="icons.svg#refresh"/></svg>';
  }
};
async function anilistAsMe(query, variables = {}, account = auth, options = {}) {
  if (!account || account.provider === 'mal') throw new Error('Dafür brauchst du ein AniList-Konto.');
  try {
    return await anilist(query, variables, account.token, options);
  } catch (e) {
    if (e.status === 401 && auth === account) disconnect();
    throw e;
  }
}
let accountCheckRun = 0;
async function checkListConnection() {
  const run = ++accountCheckRun,
    account = auth;
  const results = $('accountCheckResults'),
    retry = $('accountCheckRetry');
  const current = () => run === accountCheckRun && $('accountCheckDlg').open && auth === account;
  const add = message => {
    const row = document.createElement('li');
    row.textContent = message;
    results.append(row);
    return row;
  };
  results.replaceChildren();
  retry.disabled = false;
  if (!account?.token || !account.name) {
    add('Kein Listen-Konto verbunden. Verbinde AniList oder MyAnimeList im Kontomenü.');
    return;
  }
  retry.disabled = true;
  const service = listService();
  const login = add(service + ': Anmeldung wird geprüft …');
  try {
    const profile =
      account.provider === 'mal'
        ? await MAL.profile(account)
        : (await anilist('query { Viewer { id name } }', {}, account.token, { retries: 0 })).Viewer;
    if (!current()) return;
    if (profile?.name?.toLowerCase() !== account.name.toLowerCase()) {
      login.textContent = service + ': Konto stimmt nicht überein. Bitte neu verbinden.';
      return;
    }
    login.textContent = service + ': Anmeldung gültig (' + profile.name + ').';
    await accountProfilesReady;
    if (!current()) return;
    const person = accountPerson();
    add(
      person
        ? 'Guckplan: Zuordnung zu ' + person + '.'
        : 'Guckplan: Keine feste Personenzuordnung. Prüfe „Wer ist wer“ in Anime Wrapped.'
    );
    const list = add('Listenzugriff wird geprüft …');
    try {
      if (account.provider === 'mal') {
        if (!(await MAL.probeList(account))) throw Error('Missing list');
      } else {
        const data = await anilist(
          'query ($id: Int) { Page(perPage: 1) { mediaList(userId: $id, type: ANIME) { id } } }',
          { id: profile.id },
          account.token,
          { retries: 0 }
        );
        if (!Array.isArray(data?.Page?.mediaList)) throw Error('Missing list');
      }
      if (current()) list.textContent = 'Listenzugriff: Lesen funktioniert.';
    } catch {
      if (current())
        list.textContent = 'Listenzugriff: Die aktuelle Liste konnte nicht gelesen werden. Versuche es erneut.';
    }
  } catch (error) {
    if (current())
      login.textContent =
        error.status === 401
          ? service + ': Anmeldung ungültig. Bitte neu verbinden.'
          : error.status === 403
            ? service +
              ': Zugriff verweigert. Das Konto muss nicht abgelaufen sein (Privatsphäre, Sperre oder API-Einschränkung).'
            : service + ': Anmeldung konnte gerade nicht geprüft werden. Versuche es erneut.';
  } finally {
    if (run === accountCheckRun) retry.disabled = false;
  }
}
function disconnect() {
  if (pendingChanges.size || scoreSaving || bulkSaving || undoing) {
    notice('Bitte warte, bis die aktuelle Listenänderung fertig ist.');
    return;
  }
  if (auth?.provider === 'mal') MAL.logout(auth).catch(() => {});
  accounts = accounts.filter(a => a !== auth);
  useAccount(accounts[0] || null);
}
function useAccount(account) {
  if (pendingChanges.size || scoreSaving || bulkSaving || undoing) {
    notice('Bitte warte, bis die aktuelle Listenänderung fertig ist.');
    return;
  }
  auth = account;
  myProgress.clear();
  $('catchupCount').hidden = true;
  $('catchupCount').textContent = '';
  catchupMinutes = 0;
  knownEntries.clear();
  scoreWrites.clear();
  entryWrites.clear();
  if (!account) stash.drop(OWN_ENTRIES);
  savedHere.clear();
  notOnList.clear();
  toScore = [];
  watchingShows = [];
  setScoreNav();
  planShowsCache.time = 0;
  selecting = false;
  $('markAllStart').hidden = true;
  saveAccounts();
  if (auth?.name) {
    $('anilistUser').value = auth.name;
    stash.set('anilistUser', auth.name);
  }
  updateConnect();
  if (auth) {
    const loadingFor = auth;
    accountLoading = true;
    syncSavingButtons();
    loadMe()
      .catch(e => {
        if (auth === loadingFor) notice(e.message);
      })
      .finally(() => {
        if (auth !== loadingFor) return;
        accountLoading = false;
        syncSavingButtons();
        load(true);
      });
  } else {
    accountLoading = false;
    syncSavingButtons();
    load(true);
  }
}
addEventListener('mal-session-renewed', () => {
  saveAccounts();
  updateConnect();
});
const connect = () => {
  location.href = `https://anilist.co/api/v2/oauth/authorize?client_id=${ANILIST_CLIENT_ID}&response_type=token`;
};
function avatarOf(account, className) {
  const span = document.createElement('span');
  if (className) span.className = className;
  span.textContent = (account?.name || '?').trim().charAt(0).toUpperCase();
  if (!account?.avatar) return span;
  const img = document.createElement('img');
  img.src = safeUrl(account.avatar).replace(/&amp;/g, '&');
  img.alt = '';
  if (className) img.className = className;
  img.onerror = () => img.replaceWith(span);
  return img;
}
const LOGIN_SOON_MS = 7 * 86400000;
const loginEnds = account => (account?.expires ? new Date(account.expires) : null);
const loginEndingSoon = account => !!account?.expires && account.expires - Date.now() < LOGIN_SOON_MS;
const loginDate = date =>
  new Intl.DateTimeFormat('de-DE', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    ...(date.getFullYear() !== new Date().getFullYear() && { year: 'numeric' })
  }).format(date);
const PERSON_ICON =
  '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><use href="icons.svg#person"/></svg>';
// Gegner-Scout: only in the menu while Rei's or Ryo's account is connected in this browser
function updateScoutLink() {
  const reiNames = new Set(
    (profileList.Rei || []).filter(a => a?.provider === 'anilist' && a.name).map(a => a.name.toLowerCase())
  );
  const link = $('scoutLink');
  if (link)
    link.hidden = !accounts.some(a => {
      if (!a.token) return false;
      const name = String(a.name || '').toLowerCase();
      return name === 'ryotsushigawa' || (a.provider !== 'mal' && reiNames.has(name));
    });
}
function updateConnect() {
  const discord = discordLogin();
  updateFriendOptions();
  updateScoutLink();
  const button = $('accountButton');
  button.classList.toggle('empty', !auth);
  if (auth) button.replaceChildren(avatarOf(auth));
  else button.innerHTML = PERSON_ICON;
  button.classList.toggle('expiring', loginEndingSoon(auth));
  button.title = auth?.name
    ? `${listService()}: ${auth.name}${loginEndingSoon(auth) ? ' · Login läuft bald ab' : ''}`
    : 'Person und Konten';
  button.setAttribute('aria-label', 'Person und Konten');
  $('anilistUser').readOnly = auth?.provider === 'mal';
  $('anilistUser').placeholder = auth?.provider === 'mal' ? 'MyAnimeList-Konto' : 'AniList-Name';
  const item = (text, onclick, { account = null, muted = false, current = false, label = null } = {}) => {
    const b = document.createElement('button');
    b.className = (muted ? 'muted' : '') + (current ? ' current' : '');
    if (account) {
      b.classList.add('account-choice');
      b.setAttribute('aria-pressed', String(current));
      const provider = account.provider === 'mal' ? 'MAL' : 'AniList';
      const name = document.createElement('span');
      name.className = 'account-name';
      name.textContent = account.name || 'Konto';
      const badge = document.createElement('span');
      badge.className = 'provider-badge';
      badge.textContent = provider;
      b.append(avatarOf(account, 'avatar'), name, badge);
      const linked = AccountLinks.get(account.provider || 'anilist', account.name);
      b.title = `${provider}: ${account.name || 'Konto'}${linked ? ` · Verknüpft mit ${linked.provider === 'mal' ? 'MAL' : 'AniList'} ${linked.name} (dieser Browser)` : ''}${loginEnds(account) ? ` · Login bis ${loginDate(loginEnds(account))}` : ''}`;
      b.setAttribute('aria-label', b.title);
    } else b.append(text);
    if (label) {
      b.setAttribute('aria-label', label);
      b.title = label;
    }
    b.onclick = onclick;
    return b;
  };
  const row = (...pills) => {
    const div = document.createElement('div');
    div.className = 'pill-row';
    div.append(...pills);
    return div;
  };
  $('accountSection').replaceChildren(
    ...accounts.map(a =>
      item(`${a.provider === 'mal' ? 'MAL' : 'AniList'} · ${a.name || 'Konto'}`, () => a !== auth && useAccount(a), {
        account: a,
        current: a === auth
      })
    ),
    row(
      item('+ AniList', connect, { muted: true, label: 'AniList verbinden' }),
      item('+ MAL', MAL.connect, { muted: true, label: 'MyAnimeList verbinden' }),
      // the Discord login confirms who you are for votes, Awards and Börse (identity.js); it is no list
      discord
        ? item(
            'Discord',
            async () =>
              (await askConfirm(`Von Discord (${discord.name}) abmelden?`, 'Abmelden')) &&
              (Identity.discordSignOut(), updateConnect()),
            {
              label: `Mit Discord als ${discord.person} angemeldet (${discord.name}); klicken zum Abmelden`
            }
          )
        : item('+ Discord', Identity.discordSignIn, { muted: true, label: 'Mit Discord anmelden' })
    ),
    ...(auth ? [row(item('Abmelden', disconnect, { muted: true }))] : []),
    ...accounts.filter(loginEndingSoon).map(a => {
      const line = document.createElement('div');
      line.className = 'login-ending';
      const text = document.createElement('span');
      text.textContent = `${accounts.length > 1 ? `${a.name || 'Konto'}: ` : ''}Login bis ${loginDate(loginEnds(a))}`;
      line.append(
        text,
        item('Erneuern', a.provider === 'mal' ? MAL.connect : connect, {
          muted: true,
          label: `${a.provider === 'mal' ? 'MyAnimeList' : 'AniList'}-Login von ${a.name || 'Konto'} erneuern`
        })
      );
      return line;
    })
  );
  updateSyncControls();
}
function showMenu(menu, button, open) {
  if (open) {
    for (const [other, trigger] of [
      ['miscMenu', 'miscButton'],
      ['settingsMenu', 'settingsButton'],
      ['accountMenu', 'accountButton'],
      ['people', 'groupButton']
    ]) {
      if (other === menu) continue;
      $(other).hidden = true;
      $(trigger).setAttribute('aria-expanded', 'false');
    }
  }
  $(menu).hidden = !open;
  $(button).setAttribute('aria-expanded', open);
}
const showSettings = open => showMenu('settingsMenu', 'settingsButton', open);
const MISC_ALERTS_CLEARED = 'miscAlertsCleared';
function syncMiscNotifications() {
  const btn = $('clearMiscNotifications');
  if (!btn) return;
  const tools = $('miscButton')?.closest('.misc-tools');
  const hasDot =
    $('miscButton').classList.contains('has-alert') ||
    (!!tools && !tools.classList.contains('alerts-cleared') && !!$('maintenanceAlert')?.textContent);
  btn.classList.toggle('has-any', hasDot);
}
if ($('clearMiscNotifications'))
  $('clearMiscNotifications').onclick = () => {
    if (typeof PATCH_NOTES !== 'undefined' && PATCH_NOTES[0]?.id) {
      stash.set('notesSeen', PATCH_NOTES[0].id);
    }
    const sig =
      typeof currentMaintenanceSig === 'function'
        ? currentMaintenanceSig()
        : $('maintenanceAlert')?.textContent || 'cleared';
    if (sig) stash.set(MISC_ALERTS_CLEARED, sig);
    $('miscButton').classList.remove('has-alert');
    $('miscButton').closest('.misc-tools')?.classList.add('alerts-cleared');
    syncMiscNotifications();
    if (typeof notice === 'function') notice('Benachrichtigungen entfernt.');
  };

$('miscButton').onclick = () => showMenu('miscMenu', 'miscButton', $('miscMenu').hidden);
$('miscMenu').addEventListener('click', e => {
  if (e.target.closest('a,button')) showMenu('miscMenu', 'miscButton', false);
});
$('settingsButton').onclick = () => showSettings($('settingsMenu').hidden);
$('accountButton').onclick = () => showMenu('accountMenu', 'accountButton', $('accountMenu').hidden);
$('list').addEventListener('click', e => {
  if (!e.target.closest('[data-connect]')) return;
  e.stopPropagation();
  scrollTo({ top: 0 });
  showMenu('accountMenu', 'accountButton', true);
});
document.addEventListener('click', e => {
  if (!e.target.closest('#miscMenu, #miscButton')) showMenu('miscMenu', 'miscButton', false);
  if (!e.target.closest('#settingsMenu, #settingsButton')) showSettings(false);
  if (!e.target.closest('#accountMenu, #accountButton')) showMenu('accountMenu', 'accountButton', false);
});
const systemDark = matchMedia('(prefers-color-scheme: dark)');
let theme = 'auto';
function setTheme(choice) {
  theme = choice === 'light' || choice === 'dark' ? choice : 'auto';
  if (theme === 'auto') delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = theme;
  const dark = theme === 'dark' || (theme === 'auto' && systemDark.matches);
  document.documentElement.toggleAttribute('data-dark', dark);
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#121216' : '#f6f6f8');
  stash.set('theme', theme);
  for (const b of document.querySelectorAll('[data-theme-choice]'))
    b.setAttribute('aria-pressed', b.dataset.themeChoice === theme);
}
theme = stash.get('theme') || 'auto';
setTheme(theme);
systemDark.addEventListener('change', () => setTheme(theme));
for (const b of document.querySelectorAll('[data-theme-choice]')) b.onclick = () => setTheme(b.dataset.themeChoice);
const choices = {
  time: 'release',
  sort: 'group',
  accent: 'person',
  density: 'comfortable',
  textsize: 'normal',
  contrast: 'normal',
  cardArt: 'on'
};
const CHOICE_OK = {
  time: v => ['release', 'watch', 'both'].includes(v),
  sort: v => ['group', 'oldest', 'behind', 'quick', 'next', 'az'].includes(v),
  accent: v => v === 'person' || /^#[0-9a-f]{6}$/i.test(v),
  density: v => ['comfortable', 'compact', 'text'].includes(v),
  textsize: v => ['normal', 'large', 'xl'].includes(v),
  contrast: v => ['normal', 'high'].includes(v),
  cardArt: v => ['on', 'off'].includes(v)
};
for (const name of Object.keys(choices))
  try {
    const v = localStorage.getItem(name);
    if (CHOICE_OK[name](v)) choices[name] = v;
  } catch {}
// The former global density is the fallback until a particular view gets its own choice.
let defaultDensity = choices.density;
const densityKeys = { week: 'densityWeek', catchup: 'densityCatchup', pace: 'densityPace', score: 'densityScore' };
const densityNames = { week: 'Zeitplan', catchup: 'Catch-up', pace: 'Other', score: 'Bewerten' };
function densityKey() {
  return densityKeys[view] || densityKeys.week;
}
function applyViewDensity() {
  const saved = stash.get(densityKey());
  setChoice('density', CHOICE_OK.density(saved) ? saved : defaultDensity, false);
  $('densityScope').textContent = 'Kartendichte · ' + (densityNames[view] || densityNames.week);
  $('densityScope').nextElementSibling.setAttribute('aria-label', $('densityScope').textContent);
}
function setChoice(name, value, persist = true) {
  choices[name] = value;
  for (const b of document.querySelectorAll(`[data-set="${name}"]`))
    b.setAttribute('aria-pressed', b.dataset.value === value);
  if (name === 'sort') $('catchupSort').value = value;
  if (persist) stash.set(name === 'density' ? densityKey() : name, value);
  if (name === 'accent') applyAccent();
  // N85 Lesbarkeit: text size and contrast, also read by tool-theme.js on the other pages
  if (name === 'textsize')
    value === 'normal'
      ? delete document.documentElement.dataset.textsize
      : (document.documentElement.dataset.textsize = value);
  if (name === 'contrast')
    value === 'high'
      ? (document.documentElement.dataset.contrast = 'high')
      : delete document.documentElement.dataset.contrast;
  if (name === 'cardArt') document.body.classList.toggle('no-card-art', value === 'off');
  if (name === 'density') {
    document.body.classList.toggle('dense', value === 'compact' || value === 'text');
    document.body.classList.toggle('text-only', value === 'text');
  }
}
function applyAccent() {
  const root = document.documentElement.style;
  const hex = c => (/^#[0-9a-f]{6}$/i.test(c || '') ? c : null);
  const known = choices.accent === 'person' ? hex(personColor.get(soloPerson)) : hex(choices.accent);
  let last = null;
  try {
    if (known) localStorage.setItem('accentNow', known);
    else last = hex(localStorage.getItem('accentNow'));
  } catch {}
  const c = known || last || '#f47521';
  const [r, g, b] = [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16));
  root.setProperty('--accent', c);
  root.setProperty('--accent-text', accentText(r, g, b));
  root.setProperty('--today', `color-mix(in srgb, ${c} 14%, var(--bg))`);
}
for (const name of Object.keys(choices)) if (name !== 'density') setChoice(name, choices[name]);
applyViewDensity();
for (const b of document.querySelectorAll('[data-set]'))
  b.onclick = () => {
    setChoice(b.dataset.set, b.dataset.value);
    if (b.dataset.set === 'time') redraw();
    else if (!['accent', 'density', 'textsize', 'contrast', 'cardArt'].includes(b.dataset.set)) load(true);
  };
// Q3: the same choice right in the Catch-up bar
$('catchupSort').onchange = () => {
  setChoice('sort', $('catchupSort').value);
  load(true);
};
// Q14: a setting changed in another tab of the Plan applies here too, without reloading
addEventListener('storage', e => {
  if (e.key === 'theme' && e.newValue) setTheme(e.newValue);
  if (e.key === 'density') {
    defaultDensity = CHOICE_OK.density(e.newValue) ? e.newValue : 'comfortable';
    applyViewDensity();
    return;
  }
  if (e.key === densityKey()) {
    applyViewDensity();
    return;
  }
  if (!(e.key in choices) || !CHOICE_OK[e.key](e.newValue) || choices[e.key] === e.newValue) return;
  setChoice(e.key, e.newValue);
  if (e.key === 'time') redraw();
  else if (e.key === 'sort') load(true);
});
for (const [id, cls] of [
  ['dropButtons', 'no-drop'],
  ['moveButtons', 'no-move']
]) {
  // Edit starts off on every load: a drag saves for everyone at once, so it must never be on by surprise
  $(id).checked = id === 'moveButtons' ? false : stash.get(id) !== '0';
  document.body.classList.toggle(cls, !$(id).checked);
  $(id).onchange = () => {
    if (id !== 'moveButtons') stash.set(id, $(id).checked ? '1' : '0');
    document.body.classList.toggle(cls, !$(id).checked);
    if (id === 'moveButtons') {
      syncMoveEditor();
      // Edit shows the whole group's plan (see render): redraw for and after it
      if (lastWeekRender && view === 'week') render(...lastWeekRender, false, true);
    }
  };
}
// Q16: Edit turns itself off after 10 minutes without anything done, so a tab left open can't be dragged by surprise
let editTouched = 0;
for (const type of ['pointerdown', 'keydown', 'dragstart'])
  addEventListener(type, () => (editTouched = Date.now()), true);
setInterval(() => {
  if (!$('moveButtons').checked || Date.now() - editTouched < 600000) return;
  if (document.querySelector('dialog[open], .move-dragging')) return;
  $('moveButtons').checked = false;
  $('moveButtons').dispatchEvent(new Event('change'));
  notice('Edit nach 10 Minuten ohne Änderung ausgeschaltet.');
}, 60000);
// Settings export/import: only display choices travel, never logins, the GitHub key or cached data.
const EXPORTED_SETTINGS = [
  'theme',
  'accent',
  'accentNow',
  'time',
  'sort',
  'density',
  'densityWeek',
  'densityCatchup',
  'densityPace',
  'densityScore',
  'textsize',
  'contrast',
  'cardArt',
  'servicePriority',
  'view',
  'mode',
  'soloPerson',
  'ownPerson',
  'people',
  'who',
  'personalShows',
  'behind',
  'hideWatched',
  'watchAwareDimming',
  'hideEmptyDays',
  'personInBar',
  'soloLaterButtons',
  'planScore',
  'markOnOpen',
  'dropButtons',
  'dropAlways',
  'moveButtons',
  'singleEpisodes',
  'primeChoices',
  'fallbackSources',
  'covers',
  'notListedOpen',
  'listProvider',
  'anilistUser',
  'recentSearches',
  'planDropSync'
];
{
  const select = $('servicePriority');
  select.replaceChildren(...SERVICES.filter(sv => sv.main).map(sv => new Option(sv.label, sv.label)));
  select.value = preferredService();
  select.onchange = () => {
    stash.set('servicePriority', select.value);
    load(true);
  };
}
$('settingsExport').onclick = () => {
  const settings = {};
  for (const key of EXPORTED_SETTINGS) {
    try {
      const v = localStorage.getItem(key);
      if (v != null) settings[key] = v;
    } catch {}
  }
  const blob = new Blob(
    [JSON.stringify({ app: 'anime-schedule', version: 1, exported: new Date().toISOString(), settings }, null, 1)],
    { type: 'application/json' }
  );
  const a = Object.assign(document.createElement('a'), {
    href: URL.createObjectURL(blob),
    download: 'anime-schedule-einstellungen.json'
  });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  notice('Einstellungen exportiert.');
};
// one click back to the default look: only how things are shown, never accounts, progress, people or plan edits
const DISPLAY_SETTINGS = [
  'theme',
  'accent',
  'accentNow',
  'time',
  'sort',
  'density',
  'densityWeek',
  'densityCatchup',
  'densityPace',
  'densityScore',
  'textsize',
  'contrast',
  'cardArt',
  'who',
  'behind',
  'hideWatched',
  'watchAwareDimming',
  'hideEmptyDays',
  'personInBar',
  'soloLaterButtons',
  'dropButtons',
  'dropAlways',
  'moveButtons',
  'singleEpisodes',
  'covers',
  'notListedOpen',
  'personalShows'
];
$('settingsReset').onclick = async () => {
  if (
    !(await askConfirm(
      'Anzeige auf den Anfang zurücksetzen? Konten, Fortschritt, Personen und Planänderungen bleiben.',
      'Zurücksetzen'
    ))
  )
    return;
  for (const key of DISPLAY_SETTINGS) stash.drop(key);
  location.reload();
};
// Restore only known settings. If storage fills up halfway through, undo the
// applied changes rather than silently leaving a mixture of configurations.
function restoreSettings(data, storage = localStorage) {
  if (
    data?.app !== 'anime-schedule' ||
    data.version !== 1 ||
    !data.settings ||
    typeof data.settings !== 'object' ||
    Array.isArray(data.settings)
  )
    throw new Error('keine unterstützte Einstellungsdatei');
  const take = Object.entries(data.settings).filter(
    ([k, v]) =>
      EXPORTED_SETTINGS.includes(k) &&
      typeof v === 'string' &&
      v.length < 4000 &&
      (k !== 'planDropSync' || ['0', '1'].includes(v)) &&
      (!/^density(?:Week|Catchup|Pace|Score)?$/.test(k) || ['comfortable', 'compact', 'text'].includes(v))
  );
  if (!take.length) throw new Error('nichts zu übernehmen');
  const before = new Map(take.map(([k]) => [k, storage.getItem(k)]));
  const applied = [];
  try {
    for (const [k, v] of take) {
      storage.setItem(k, v);
      applied.push(k);
    }
  } catch (error) {
    let rollbackFailed = false;
    for (const k of applied.reverse()) {
      try {
        const v = before.get(k);
        if (v === null) storage.removeItem(k);
        else storage.setItem(k, v);
      } catch {
        rollbackFailed = true;
      }
    }
    if (rollbackFailed) throw new Error('Speicherfehler: Einstellungen teilweise geändert. Bitte erneut prüfen.');
    throw error;
  }
  return take.length;
}
$('settingsImport').onclick = () => $('settingsFile').click();
$('settingsFile').onchange = async () => {
  const file = $('settingsFile').files[0];
  $('settingsFile').value = '';
  if (!file) return;
  try {
    if (file.size > 256 * 1024) throw new Error('Datei zu groß (maximal 256 KB)');
    const data = JSON.parse(await file.text());
    const count = restoreSettings(data);
    notice(`${count} Einstellungen übernommen. Die Seite lädt neu …`);
    setTimeout(() => location.reload(), 900);
  } catch (e) {
    notice(`Import fehlgeschlagen: ${e.message}.`);
  }
};
$('list').addEventListener('click', e => {
  const button = e.target.closest('[data-pause-shift]');
  if (!button) return;
  const date = button.dataset.pauseShift;
  if (!canMove()) return;
  const off = m => m.show === PAUSES_KEPT && m.day === date;
  const before = moves;
  const keep = pauseShiftEnabled(date);
  const next = keep
    ? [...before, { show: PAUSES_KEPT, week: isoDay(weekStart(weekOffset)), day: date }]
    : before.filter(m => !off(m));
  saveMoves(next)
    .then(() => {
      const label = keep ? 'Zeiten beibehalten' : 'Zeiten rücken vor';
      notice(label + '.', true);
      rememberScheduleEdit(before, next, label);
    })
    .catch(e => notice(notSaved(e, 'Zeiten nicht geändert')));
});
let editScope = 'week';
for (const b of document.querySelectorAll('[data-edit-scope]'))
  b.onclick = () => {
    editScope = b.dataset.editScope;
    for (const x of document.querySelectorAll('[data-edit-scope]')) x.setAttribute('aria-pressed', String(x === b));
  };
let dragMovesLoaded = false;
function syncMoveEditor() {
  $('editSchedule').hidden = $('moveToggle').hidden;
  const on = $('moveButtons').checked;
  editScopeBox.hidden = $('editSchedule').hidden || !on;
  $('editSchedule').textContent = 'Edit';
  $('editSchedule').setAttribute('aria-pressed', String(on));
  if (!$('editSchedule').hidden && on && !dragMovesLoaded && !document.querySelector('script[src="drag-moves.js"]')) {
    dragMovesLoaded = true;
    const s = document.createElement('script');
    s.src = 'drag-moves.js';
    s.defer = true;
    document.head.append(s);
  }
}
$('editSchedule').onclick = () => {
  $('moveButtons').checked = !$('moveButtons').checked;
  $('moveButtons').dispatchEvent(new Event('change'));
};
// U: the person (Solo) is usually picked once, so it lives at the top of the account menu; "Person in der Leiste"
// puts it back into the controls for those who switch often
{
  const select = $('soloPerson'),
    picker = $('groupButton').closest('.picker');
  const place = () => {
    const inBar = $('personInBar').checked;
    if (inBar) picker.before(select);
    else $('personSlot').append(select);
    document.body.classList.toggle('person-in-bar', inBar);
  };
  $('personInBar').checked = stash.get('personInBar') === '1';
  $('personInBar').onchange = () => {
    stash.set('personInBar', $('personInBar').checked ? '1' : '0');
    place();
  };
  place();
}
// U43 Gesehene ausblenden (own Solo view) and U53 Leere Tage ausblenden: body classes, the CSS hides the rows / days
for (const [id, cls] of [
  ['hideWatched', 'hide-watched'],
  ['watchAwareDimming', 'watch-aware-dimming'],
  ['hideEmptyDays', 'hide-empty-days'],
  ['dropAlways', 'drop-always']
]) {
  $(id).checked = stash.get(id) === '1';
  document.body.classList.toggle(cls, $(id).checked);
  $(id).onchange = () => {
    stash.set(id, $(id).checked ? '1' : '0');
    document.body.classList.toggle(cls, $(id).checked);
    if (id === 'hideWatched' && searching()) applySearch();
  };
}
// Drop-Button: one choice (off / on hover / always) over the two stored switches dropButtons and dropAlways
{
  const mode = () => (!$('dropButtons').checked ? 'off' : $('dropAlways').checked ? 'always' : 'hover');
  const show = () => {
    for (const b of document.querySelectorAll('[data-drop-mode]'))
      b.setAttribute('aria-pressed', b.dataset.dropMode === mode());
  };
  for (const b of document.querySelectorAll('[data-drop-mode]'))
    b.onclick = () => {
      for (const [id, on] of [
        ['dropButtons', b.dataset.dropMode !== 'off'],
        ['dropAlways', b.dataset.dropMode === 'always']
      ])
        if ($(id).checked !== on) {
          $(id).checked = on;
          $(id).dispatchEvent(new Event('change'));
        }
      show();
    };
  show();
}
$('behind').checked = stash.get('behind') === '1';
$('behind').onchange = () => {
  stash.set('behind', $('behind').checked ? '1' : '0');
  redraw();
};
function behindTag(m, episode) {
  if (!auth || !$('behind').checked || !myProgress.has(m.id)) return '';
  const n = episode - 1 - myProgress.get(m.id);
  return n > 0
    ? html`<button
        class="behind"
        data-behind="${m.title.english || m.title.romaji}"
        title="${n === 1 ? 'Eine frühere Folge' : `${n} frühere Folgen`} noch nicht gesehen: im Catch-up zeigen"
      >
        ${n} behind
      </button>`
    : '';
}
$('list').addEventListener('click', e => {
  const b = e.target.closest('.behind[data-behind]');
  if (!b) return;
  $('search').value = jumpSearch = b.dataset.behind;
  openSearch(true);
  $('viewCatchup').click();
});
$('who').checked = stash.get('who') !== '0';
// "Allein nachholen" on the cards: off unless chosen (what's already noted still shows in Catch-up)
$('soloLaterButtons').checked = stash.get('soloLaterButtons') === '1';
$('soloLaterButtons').onchange = () => {
  stash.set('soloLaterButtons', $('soloLaterButtons').checked ? '1' : '0');
  if (view === 'week') load(false);
};
$('personalShows').checked = stash.get('personalShows') !== '0';
$('personalShows').onchange = () => {
  stash.set('personalShows', $('personalShows').checked ? '1' : '0');
  if (view === 'week') load(true);
};
$('who').onchange = () => {
  stash.set('who', $('who').checked ? '1' : '0');
  redraw();
};
const hiddenAnchorSelector = '.hidden-by-search, [hidden], details:not([open])';
function scrollAnchor() {
  const below = document.querySelector('header').getBoundingClientRect().bottom;
  const rows = [...document.querySelectorAll('#list .row')].filter(
    r => !r.closest(hiddenAnchorSelector) && r.getBoundingClientRect().bottom > below
  );
  return {
    y: scrollY,
    candidates: rows
      .map(row => ({
        key: row.closest('[data-search]')?.dataset.search,
        day: row.closest('.day')?.dataset.date,
        episode: row.querySelector('.time')?.textContent,
        top: row.getBoundingClientRect().top
      }))
      .filter(r => r.key)
  };
}
function restoreAnchor(a) {
  const rows = [...document.querySelectorAll('#list .row')].filter(r => !r.closest(hiddenAnchorSelector));
  for (const saved of a.candidates || []) {
    const row = rows.find(
      r =>
        r.closest('[data-search]')?.dataset.search === saved.key &&
        r.closest('.day')?.dataset.date === saved.day &&
        (saved.day || r.querySelector('.time')?.textContent === saved.episode)
    );
    if (row) {
      scrollBy(0, row.getBoundingClientRect().top - saved.top);
      return;
    }
  }
  scrollTo(0, a.y);
}
function preserveListPosition() {
  const anchor = scrollAnchor();
  const focused = document.activeElement;
  const streamRow = focused?.matches('#list a.cr') ? focused.closest('.row[data-search]') : null;
  const focusStream = streamRow && { show: streamRow.dataset.search, href: focused.href };
  const focusMedia = focused?.closest('#list button[data-media]')
    ? {
        media: focused.dataset.media,
        ep: focused.dataset.ep,
        kind: ['watch', 'drop', 'score', 'move'].find(c => focused.classList.contains(c))
      }
    : null;
  const focusedRow = focused?.matches?.('#list .row') ? keyRows().indexOf(focused) : -1;
  // Counts in the summary change after ticking an episode. Use stable keys so
  // expanded Catch-up sections do not collapse when their totals change.
  const detailsKey = d =>
    d.dataset.catchupSeason
      ? 'season:' + d.dataset.catchupSeason
      : d.dataset.catchupOverflow
        ? 'overflow:' + d.dataset.catchupOverflow
        : d.id || d.querySelector('summary')?.textContent;
  const expanded = new Set([...document.querySelectorAll('#list details[open]')].map(detailsKey)),
    known = new Set([...document.querySelectorAll('#list details')].map(detailsKey));
  return () => {
    // only sections that were on screen keep their state: new ones (coming from the Zeitplan) open as rendered
    for (const d of document.querySelectorAll('#list details'))
      if (known.has(detailsKey(d))) d.open = expanded.has(detailsKey(d));
    if (focusStream && !focused.isConnected && !document.querySelector('dialog[open]')) {
      const next = [...document.querySelectorAll('#list .row[data-search] a.cr')].find(
        link =>
          link.href === focusStream.href &&
          link.closest('.row').dataset.search === focusStream.show &&
          !link.closest('.hidden-by-search, details:not([open])')
      );
      next?.focus({ preventScroll: true });
    }
    if (focusMedia && !focused.isConnected && !document.querySelector('dialog[open]')) {
      const next = [...document.querySelectorAll('#list button[data-media]')].find(
        b =>
          !b.disabled &&
          b.dataset.media === focusMedia.media &&
          b.dataset.ep === focusMedia.ep &&
          b.classList.contains(focusMedia.kind)
      );
      next?.focus({ preventScroll: true });
    }
    if (focusedRow >= 0 && !focused.isConnected && !document.querySelector('dialog[open]')) {
      const rows = keyRows();
      if (rows.length) selectRow(rows[Math.min(focusedRow, rows.length - 1)]);
    }
    restoreAnchor(anchor);
  };
}
