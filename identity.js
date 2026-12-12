// Who is acting on the Awards and the Börse: the votes helper checks it (workers/season-votes, verifiedPerson).
// A person with an AniList account in "Wer ist wer" (wrapped-profiles.json) is confirmed by their AniList login in
// this browser (connected on the main page); a person without one uses a PIN, set the first time and kept for
// this browser (like the group code was). MaRyo's two accounts are two people.
const Identity = (() => {
  const ACCOUNT_PERSON = { ryotsushigawa: 'Ryo', milkyway95: 'Marvin' };
  const SHARED_COLUMN = { MaRyo: ['Marvin', 'Ryo'] };
  // Account names are namespaced: a matching username on MAL and AniList is not proof of identity.
  let byAccount = new Map();
  const keyOf = a => (a.provider === 'mal' ? 'mal' : 'anilist') + ':' + String(a.name || '').toLowerCase();
  const PROFILES_CACHE = 'site.wrappedProfiles.v1', PROFILES_TTL = 10 * 60000;
  const profiles = (() => {
    try {
      const saved = JSON.parse(sessionStorage.getItem(PROFILES_CACHE) || 'null');
      if (saved && Date.now() - saved.at < PROFILES_TTL && saved.data && typeof saved.data === 'object') return Promise.resolve(saved.data);
    } catch {}
    return fetch('wrapped-profiles.json').then(r => r.ok ? r.json() : {}).then(data => {
      if (data && typeof data === 'object' && Object.keys(data).length) {
        try { sessionStorage.setItem(PROFILES_CACHE, JSON.stringify({ at: Date.now(), data })); } catch {}
      }
      return data || {};
    }).catch(() => ({}));
  })();
  const ready = profiles.then(data => {
    for (const [person, accounts] of Object.entries(data || {})) for (const a of accounts || []) {
      if (!a?.name || !['anilist', 'mal'].includes(a.provider)) continue;
      const who = ACCOUNT_PERSON[a.name.toLowerCase()] && (a.provider === 'anilist' || a.provider === 'mal') ? ACCOUNT_PERSON[a.name.toLowerCase()] : (SHARED_COLUMN[person] ? null : person);
      if (who) byAccount.set(keyOf(a), who);
    }
  });
  const logins = () => {
    const all = [];
    try { all.push(...(JSON.parse(localStorage.getItem('anilistAccounts')) || [])); } catch {}
    try { all.push(...(JSON.parse(localStorage.getItem('malAccounts')) || [])); } catch {}
    return all.filter(a => a?.token && a?.name && (!a.expires || a.expires > Date.now()));
  };
  const accountsOf = person => [...byAccount].filter(([, p]) => p === person).map(([a]) => a);
  const loginFor = person => logins().find(a => byAccount.get(keyOf(a)) === person) || null;
  const myPeople = () => [...new Set(logins().map(a => byAccount.get(keyOf(a))).filter(Boolean))];
  const pinKey = person => 'personPin:' + person;
  const pinOf = person => { try { return localStorage.getItem(pinKey(person)) || ''; } catch { return ''; } };
  function headers(person) {
    const login = loginFor(person);
    if (login) return { [login.provider === 'mal' ? 'X-MAL-Token' : 'X-AniList-Token']: login.token };
    const pin = !accountsOf(person).length && pinOf(person);
    return pin ? { 'X-Person-Pin': pin } : {};
  }
  const canAct = person => !!(loginFor(person) || (!accountsOf(person).length && pinOf(person)));
  // the line under the person choice: confirmed, connect AniList, or the PIN field
  function draw(box, person, onChange) {
    box.replaceChildren();
    if (!person) return;
    const login = loginFor(person), accounts = accountsOf(person);
    const line = text => Object.assign(document.createElement('span'), { textContent: text });
    if (login) { box.className = 'identity-box ok'; box.append(line(`✓ ${person}, bestätigt über ${login.provider === 'mal' ? 'MyAnimeList' : 'AniList'} (${login.name})`)); return; }
    if (accounts.length) {
      box.className = 'identity-box need';
      box.append(line(`${person} verbindet ein hinterlegtes AniList- oder MyAnimeList-Konto. `));
      const a = Object.assign(document.createElement('a'), { href: './', textContent: 'Auf der Hauptseite das Konto verbinden', target: '_blank', rel: 'noopener' });
      box.append(a, line(` (${accounts.join(', ')}), dann diese Seite neu laden.`));
      return;
    }
    box.className = 'identity-box pin';
    const has = pinOf(person);
    const input = Object.assign(document.createElement('input'), { type: 'password', className: 'pill', placeholder: 'PIN', autocomplete: 'off', maxLength: 32 });
    input.setAttribute('aria-label', 'PIN für ' + person);
    const save = Object.assign(document.createElement('button'), { type: 'button', className: 'pill', textContent: has ? 'PIN ändern' : 'PIN merken' });
    // a saved PIN shows only "PIN ändern"; the field comes when it is wanted
    input.hidden = !!has;
    save.onclick = () => {
      if (input.hidden) { input.hidden = false; save.textContent = 'PIN merken'; input.focus(); return; }
      if (!/^\S{4,32}$/.test(input.value)) { hint.textContent = 'Mindestens 4 Zeichen, ohne Leerzeichen.'; return; }
      try { localStorage.setItem(pinKey(person), input.value); } catch {}
      input.value = ''; draw(box, person, onChange); onChange?.();
    };
    input.onkeydown = e => { if (e.key === 'Enter') save.click(); };
    const hint = line(has ? `✓ PIN für ${person} ist in diesem Browser gemerkt.` : `${person} hat kein zugeordnetes Listen-Konto: mit einer PIN bestätigen. Beim ersten Mal legst du sie fest; vergessen? Ryo kann sie zurücksetzen.`);
    box.append(hint, input, save);
    // the owner (the browser with the site's GitHub key) resets a forgotten PIN
    let key = ''; try { key = localStorage.getItem('movesKey') || ''; } catch {}
    if (key) {
      const reset = Object.assign(document.createElement('button'), { type: 'button', className: 'pill', textContent: 'PIN zurücksetzen' });
      reset.onclick = async () => {
        if (!confirm(`Die PIN von ${person} zurücksetzen? Die nächste PIN legt ${person} dann neu fest.`)) return;
        try {
          const api = (await config()).previewVotesUrl.replace(/\/$/, '');
          const res = await fetch(api + '/identity/pin-reset', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Owner-Key': key }, body: JSON.stringify({ person }) });
          hint.textContent = res.ok ? `PIN von ${person} zurückgesetzt.` : 'Nicht zurückgesetzt: ' + ((await res.json().catch(() => ({}))).error || res.status);
        } catch (e) { hint.textContent = failText(e, 'Nicht zurückgesetzt'); }
      };
      box.append(reset);
    }
  }
  // neither a list login nor the group code on this device: say how to sign in; the code field stays while it is phased out
  function askGroupCode(box, retry) {
    if (!box || box.querySelector('.group-code')) return;
    box.className = 'identity-box need';
    box.replaceChildren();
    const form = Object.assign(document.createElement('span'), { className: 'group-code' });
    const text = Object.assign(document.createElement('span'), { textContent: 'Nicht angemeldet: auf der Hauptseite AniList oder MyAnimeList verbinden, oder bis dahin den Gruppencode eingeben:' });
    const input = Object.assign(document.createElement('input'), { type: 'password', className: 'pill', placeholder: 'Gruppencode', autocomplete: 'off' });
    input.setAttribute('aria-label', 'Gruppencode');
    const save = Object.assign(document.createElement('button'), { type: 'button', className: 'pill primary', textContent: 'Speichern' });
    save.onclick = () => { const code = input.value.trim(); if (code.length < 16) { text.textContent = 'Der Gruppencode ist mindestens 16 Zeichen lang.'; return; } rememberGroupCode(code); box.replaceChildren(); retry?.(); };
    form.append(text, input, save);
    box.append(form);
  }
  return { ready, profiles, headers, canAct, myPeople, draw, accountsOf, askGroupCode };
})();
