// Who is acting on the Awards and the Börse: the votes helper checks it (workers/season-votes, verifiedPerson).
// A person with an AniList account in "Wer ist wer" (wrapped-profiles.json) is confirmed by their AniList login in
// this browser (connected on the main page); a person without one uses a PIN, set the first time and kept for
// this browser (like the group code was). MaRyo's two accounts are two people.
const Identity = (() => {
  const ACCOUNT_PERSON = { ryotsushigawa: 'Ryo', milkyway95: 'Marvin' };
  const SHARED_COLUMN = { MaRyo: ['Marvin', 'Ryo'] };
  // Account names are namespaced: a matching username on MAL and AniList is not proof of identity.
  let byAccount = new Map(),
    reloadOnLogin = false;
  const keyOf = a => (a.provider === 'mal' ? 'mal' : 'anilist') + ':' + String(a.name || '').toLowerCase();
  const PROFILES_CACHE = 'site.wrappedProfiles.v1',
    PROFILES_TTL = 10 * 60000;
  const profiles = (() => {
    try {
      const saved = JSON.parse(sessionStorage.getItem(PROFILES_CACHE) || 'null');
      if (saved && Date.now() - saved.at < PROFILES_TTL && saved.data && typeof saved.data === 'object')
        return Promise.resolve(saved.data);
    } catch {}
    return fetch('wrapped-profiles.json')
      .then(r => (r.ok ? r.json() : {}))
      .then(data => {
        if (data && typeof data === 'object' && Object.keys(data).length) {
          try {
            sessionStorage.setItem(PROFILES_CACHE, JSON.stringify({ at: Date.now(), data }));
          } catch {}
        }
        return data || {};
      })
      .catch(() => ({}));
  })();
  const ready = profiles.then(data => {
    for (const [person, accounts] of Object.entries(data || {}))
      for (const a of accounts || []) {
        if (!a?.name || !['anilist', 'mal'].includes(a.provider)) continue;
        const who =
          ACCOUNT_PERSON[a.name.toLowerCase()] && (a.provider === 'anilist' || a.provider === 'mal')
            ? ACCOUNT_PERSON[a.name.toLowerCase()]
            : SHARED_COLUMN[person]
              ? null
              : person;
        if (who) byAccount.set(keyOf(a), who);
      }
  });
  const logins = () => {
    const all = [];
    try {
      all.push(...(JSON.parse(localStorage.getItem('anilistAccounts')) || []));
    } catch {}
    try {
      all.push(...(JSON.parse(localStorage.getItem('malAccounts')) || []));
    } catch {}
    return all.filter(a => a?.token && a?.name && (!a.expires || a.expires > Date.now()));
  };
  const accountsOf = person => [...byAccount].filter(([, p]) => p === person).map(([a]) => a);
  const loginFor = person => logins().find(a => byAccount.get(keyOf(a)) === person) || null;
  const myPeople = () => [
    ...new Set([...logins().map(a => byAccount.get(keyOf(a))), discordLogin()?.person].filter(Boolean))
  ];
  // Discord login: Discord sends the browser back to the main page (the address set in the bot's Discord
  // application) with a code; the votes helper turns it into its own token (workers/season-votes discordLogin)
  const DISCORD_URL =
    'https://discord.com/oauth2/authorize?client_id=1556008897955762296&response_type=code&scope=identify&prompt=none&redirect_uri=' +
    encodeURIComponent('https://ryotsushigawa.github.io/anime-schedule/');
  function discordSignIn() {
    const state = [...crypto.getRandomValues(new Uint8Array(16))].map(b => b.toString(16).padStart(2, '0')).join('');
    try {
      sessionStorage.setItem('discordState', JSON.stringify({ state, back: location.href }));
    } catch {}
    location.assign(DISCORD_URL + '&state=' + state);
  }
  const discordSignOut = () => stash.drop('discordLogin');
  const discordButton = () => {
    const b = Object.assign(document.createElement('button'), {
      type: 'button',
      className: 'pill',
      textContent: 'Mit Discord anmelden'
    });
    b.onclick = discordSignIn;
    return b;
  };
  (async () => {
    const params = new URLSearchParams(location.search),
      saved = (() => {
        try {
          return JSON.parse(sessionStorage.getItem('discordState'));
        } catch {
          return null;
        }
      })();
    if (!params.has('state') || !saved || params.get('state') !== saved.state) return;
    try {
      sessionStorage.removeItem('discordState');
    } catch {}
    history.replaceState(null, '', location.pathname + location.hash);
    if (!params.get('code')) return; // cancelled on Discord
    try {
      const api = (await config()).previewVotesUrl.replace(/\/$/, '');
      const res = await fetch(api + '/discord/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: params.get('code') })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.token) throw new Error(data.error || 'HTTP ' + res.status);
      stash.set(
        'discordLogin',
        JSON.stringify({ token: data.token, person: data.person, name: data.name, expires: data.expires })
      );
      location.replace(String(saved.back || '').startsWith(location.origin) ? saved.back : location.href);
    } catch (e) {
      askConfirm('Discord-Anmeldung fehlgeschlagen: ' + e.message, 'OK', false);
    }
  })();
  // where to connect a list: on the Plan its own account menu (closing the dialog in the way), elsewhere the Plan
  const connectLink = (planText, otherText) => {
    const account = document.getElementById('accountButton');
    const a = Object.assign(document.createElement('a'), { href: './', textContent: account ? planText : otherText });
    if (account)
      a.onclick = e => {
        e.preventDefault();
        a.closest('dialog')?.close();
        setTimeout(() => account.click()); // after this click, which would close the menu again
      };
    else Object.assign(a, { target: '_blank', rel: 'noopener' });
    return a;
  };
  const pinKey = person => 'personPin:' + person;
  const pinOf = person => {
    try {
      return localStorage.getItem(pinKey(person)) || '';
    } catch {
      return '';
    }
  };
  function headers(person) {
    const login = loginFor(person);
    if (login) return { [login.provider === 'mal' ? 'X-MAL-Token' : 'X-AniList-Token']: login.token };
    const discord = discordLogin();
    if (discord?.person === person) return { 'X-Discord-Token': discord.token };
    const pin = !accountsOf(person).length && pinOf(person);
    return pin ? { 'X-Person': person, 'X-Person-Pin': pin } : {}; // the helper checks a PIN only with its name
  }
  // an account missing in "Wer ist wer": the helper refuses it (before the profiles are there, nobody is)
  const unknown = a => byAccount.size > 0 && !byAccount.has(keyOf(a));
  const canAct = person =>
    !!(loginFor(person) || discordLogin()?.person === person || (!accountsOf(person).length && pinOf(person)));
  // the line under the person choice: confirmed, connect AniList, or the PIN field
  function draw(box, person, onChange) {
    box.replaceChildren();
    if (!person) return;
    const login = loginFor(person),
      accounts = accountsOf(person);
    const line = text => Object.assign(document.createElement('span'), { textContent: text });
    if (login) {
      box.className = 'identity-box ok';
      box.append(
        line(`✓ ${person}, bestätigt über ${login.provider === 'mal' ? 'MyAnimeList' : 'AniList'} (${login.name})`)
      );
      return;
    }
    const discord = discordLogin();
    if (discord?.person === person) {
      box.className = 'identity-box ok';
      box.append(line(`✓ ${person}, bestätigt über Discord (${discord.name})`));
      return;
    }
    if (accounts.length) {
      box.className = 'identity-box need';
      // one short line (Visual language, signed out): who, which list, where to connect; Discord as the button
      const names = accounts
        .map(k => (k.startsWith('mal:') ? 'MyAnimeList ' : 'AniList ') + k.replace(/^\w+:/, ''))
        .join(', ');
      const a = connectLink('oben rechts unter „Person und Konten“ verbinden', 'auf der Hauptseite verbinden');
      const text = line(`Nicht angemeldet: ${person} hat ${names} hinterlegt, `);
      text.append(a, '.');
      box.append(text, discordButton());
      // A2: a login in the Plan's tab (same browser) shows up here as a storage event: reload once by itself
      if (!reloadOnLogin) {
        reloadOnLogin = true;
        addEventListener('storage', e => {
          if (e.key === 'anilistAccounts' || e.key === 'malAccounts') location.reload();
        });
      }
      return;
    }
    box.className = 'identity-box pin';
    const has = pinOf(person);
    const input = Object.assign(document.createElement('input'), {
      type: 'password',
      className: 'pill',
      placeholder: 'PIN',
      autocomplete: 'off',
      maxLength: 32
    });
    input.setAttribute('aria-label', 'PIN für ' + person);
    const save = Object.assign(document.createElement('button'), {
      type: 'button',
      className: 'pill',
      textContent: has ? 'PIN ändern' : 'PIN merken'
    });
    // a saved PIN shows only "PIN ändern"; the field comes when it is wanted
    input.hidden = !!has;
    save.onclick = () => {
      if (input.hidden) {
        input.hidden = false;
        save.textContent = 'PIN merken';
        input.focus();
        return;
      }
      if (!/^\S{4,32}$/.test(input.value)) {
        hint.textContent = 'Mindestens 4 Zeichen, ohne Leerzeichen.';
        return;
      }
      try {
        localStorage.setItem(pinKey(person), input.value);
      } catch {}
      input.value = '';
      draw(box, person, onChange);
      onChange?.();
    };
    input.onkeydown = e => {
      if (e.key === 'Enter') save.click();
    };
    const hint = line(
      has
        ? `✓ PIN für ${person} ist in diesem Browser gemerkt.`
        : `${person} hat kein zugeordnetes Listen-Konto: mit einer PIN bestätigen. Beim ersten Mal legst du sie fest; vergessen? Ryo kann sie zurücksetzen.`
    );
    box.append(hint, input, save, discordButton());
    // the owner (signed in with an account here; the votes helper checks it) resets a forgotten PIN
    if (myPeople().includes('Ryo')) {
      const reset = Object.assign(document.createElement('button'), {
        type: 'button',
        className: 'pill',
        textContent: 'PIN zurücksetzen'
      });
      reset.onclick = async () => {
        if (
          !(await askConfirm(
            `Die PIN von ${person} zurücksetzen? Die nächste PIN legt ${person} dann neu fest.`,
            'Zurücksetzen'
          ))
        )
          return;
        try {
          const api = (await config()).previewVotesUrl.replace(/\/$/, '');
          const res = await fetch(api + '/identity/pin-reset', {
            method: 'POST',
            headers: headersAs(PLAN_OWNER, { 'Content-Type': 'application/json' }),
            body: JSON.stringify({ person })
          });
          hint.textContent = res.ok
            ? `PIN von ${person} zurückgesetzt.`
            : 'Nicht zurückgesetzt: ' + ((await res.json().catch(() => ({}))).error || res.status);
        } catch (e) {
          hint.textContent = failText(e, 'Nicht zurückgesetzt');
        }
      };
      box.append(reset);
    }
  }
  // signed out on this device: connect AniList/MAL on the main page, or (without a list account) name and PIN
  // short: one line and a button that unfolds the form (the Plan's dialogs, where it would crowd out the dialog itself)
  function askSignIn(box, retry, short) {
    if (!box || box.querySelector('.sign-in')) return;
    box.className = 'identity-box need';
    box.replaceChildren();
    if (short) {
      const line = Object.assign(document.createElement('span'), {
        className: 'sign-in-short',
        textContent: 'Nicht angemeldet.'
      });
      const open = Object.assign(document.createElement('button'), {
        type: 'button',
        className: 'pill',
        textContent: 'Anmelden'
      });
      open.onclick = () => {
        box.replaceChildren();
        askSignIn(box, retry);
        box.querySelector('input, button')?.focus();
      };
      line.append(open);
      box.append(line);
      return;
    }
    const form = Object.assign(document.createElement('span'), { className: 'sign-in' });
    const home = connectLink(
      'oben rechts unter „Person und Konten“ AniList oder MyAnimeList verbinden',
      'auf der Hauptseite AniList oder MyAnimeList verbinden'
    );
    const field = (placeholder, type) => {
      const i = Object.assign(document.createElement('input'), {
        type,
        className: 'pill',
        placeholder,
        autocomplete: 'off'
      });
      i.setAttribute('aria-label', placeholder);
      return i;
    };
    const name = field('Name', 'text'),
      pin = field('PIN', 'password');
    const save = Object.assign(document.createElement('button'), {
      type: 'button',
      className: 'pill primary',
      textContent: 'Anmelden'
    });
    save.onclick = () => {
      if (!name.value.trim() || !/^\S{4,32}$/.test(pin.value)) {
        text.replaceChildren('Name und PIN (mindestens 4 Zeichen) angeben, oder ', home, '.');
        return;
      }
      // one PIN person per browser: a mistyped name must not stay the one that goes along (common.js memberLogin)
      try {
        for (const k of Object.keys(localStorage)) if (k.startsWith('personPin:')) localStorage.removeItem(k);
        localStorage.setItem(pinKey(name.value.trim()), pin.value);
      } catch {}
      box.replaceChildren();
      retry?.();
    };
    pin.onkeydown = e => {
      if (e.key === 'Enter') save.click();
    };
    // one text line (the link inside it), then the fields: the pages lay out .sign-in > span as a whole line
    const text = document.createElement('span');
    text.append('Nicht angemeldet: mit Discord, ', home, ', oder ohne Listen-Konto mit Name und PIN.');
    form.append(text, discordButton(), name, pin, save);
    box.append(form);
  }
  return {
    ready,
    profiles,
    headers,
    unknown,
    canAct,
    myPeople,
    draw,
    accountsOf,
    askSignIn,
    discordSignIn,
    discordSignOut
  };
})();
