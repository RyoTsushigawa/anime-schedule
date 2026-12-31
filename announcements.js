'use strict';
// The bell in the Plan's header: Ankündigungen (curated by Ryo, votes helper /announcements) and
// personal Benachrichtigungen (gaps in your Guckplan column, deadlines you switched on, results). What each person
// gets is up to them: ⚙ in the panel, saved per person (/notify-prefs), so it is the same on all their devices.
// The rules: notify-core.js. A dot on the bell when there is something this browser hasn't opened yet.
// Only Ryo (confirmed by his AniList/MAL login) sees "+ Neu", edit and delete for Ankündigungen.
(() => {
  const OWNER = 'Ryo',
    OWNER_ACCOUNT = 'ryotsushigawa',
    SHARED = { MaRyo: ['Ryo', 'Marvin'] };
  // next to the Pinnwand pin (Plan), before the links (Profile), else at the end of the header bar (every other page)
  const home =
    document.querySelector('.header-board') ||
    document.querySelector('header .tool-links') ||
    document.querySelector('header .bar');
  if (!home || typeof NotifyCore === 'undefined') return;
  const N = NotifyCore;
  const get = key => {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  };
  const put = (key, value) => {
    try {
      localStorage.setItem(key, value);
    } catch {}
  };
  const esc = s =>
    String(s ?? '').replace(
      /[&<>"']/g,
      c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]
    );
  // Escaping an attribute is not enough: reject executable URL schemes, including cached announcements.
  function announcementLink(value, label, className = '') {
    if (typeof value !== 'string' || !value.trim()) return '';
    try {
      const url = new URL(value, location.href);
      if (url.protocol !== 'https:' || url.username || url.password) return '';
      return `<a${className ? ' class="' + esc(className) + '"' : ''} href="${esc(url.href)}">${esc(label)}</a>`;
    } catch {
      return '';
    }
  }
  const seen = () => {
    try {
      return new Set(JSON.parse(get('ann.seen') || '[]'));
    } catch {
      return new Set();
    }
  };
  function ownerLogin() {
    for (const [key, provider] of [
      ['anilistAccounts', 'anilist'],
      ['malAccounts', 'mal']
    ]) {
      let list = [];
      try {
        list = JSON.parse(get(key) || '[]') || [];
      } catch {}
      const a = list.find(
        x => x?.token && String(x.name || '').toLowerCase() === OWNER_ACCOUNT && (!x.expires || x.expires > Date.now())
      );
      if (a) return { [provider === 'mal' ? 'X-MAL-Token' : 'X-AniList-Token']: a.token };
    }
    return null;
  }
  // who is here: a confirmed login (Identity), else the chosen person with a PIN in this session
  function me() {
    if (typeof Identity === 'undefined') return ownerLogin() ? OWNER : '';
    const mine = Identity.myPeople();
    if (mine.length) return mine[0];
    const own = get('ownPerson') || '';
    return own && Identity.canAct(own) ? own : '';
  }
  const headersFor = person =>
    typeof Identity !== 'undefined' && person ? Identity.headers(person) : person === OWNER ? ownerLogin() || {} : {};

  const bell = document.createElement('button');
  bell.type = 'button';
  bell.className = 'header-nav-link header-ann';
  bell.hidden = true;
  bell.setAttribute('aria-haspopup', 'dialog');
  bell.setAttribute('aria-expanded', 'false');
  bell.innerHTML =
    '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/></svg><i class="header-ann-dot" hidden></i>';
  if (home.matches('.bar')) home.append(bell);
  else home.before(bell);
  const pop = document.createElement('div');
  pop.className = 'ann-pop';
  pop.hidden = true;
  pop.setAttribute('role', 'dialog');
  pop.setAttribute('aria-label', 'Benachrichtigungen');
  document.body.append(pop);
  let api = '',
    announcements = [],
    personal = [],
    owner = null,
    person = '',
    prefs = N.merge(null),
    savedPrefs = false;
  let view = 'list',
    editing = null,
    message = '';

  const visible = () => [...personal, ...N.curated(prefs, announcements, !!owner)];
  const day = d =>
    d ? new Date(d + 'T12:00:00Z').toLocaleDateString('de-DE', { day: 'numeric', month: 'short' }) : '';
  function mark() {
    const fresh = visible().filter(a => !seen().has(a.id));
    bell.querySelector('.header-ann-dot').hidden = !fresh.length;
    bell.title = fresh.length ? 'Benachrichtigungen: etwas Neues' : 'Benachrichtigungen';
    bell.setAttribute('aria-label', bell.title);
    bell.hidden = !visible().length && !owner && !person;
  }
  async function helper(path, extra = {}) {
    const res = await fetch(api + path, {
      headers: memberHeaders(extra),
      cache: 'no-store',
      signal: AbortSignal.timeout(10000)
    });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return res.json();
  }
  const opt = p =>
    p.then(
      v => v,
      () => null
    );
  const seasonNames = ['Winter', 'Frühling', 'Sommer', 'Herbst'];
  const monthStart = (name, year, plus = 0) => {
    const m = seasonNames.indexOf(name) * 3 + plus;
    return Date.UTC(year + Math.floor(m / 12), m % 12, 1) - (m % 12 >= 3 && m % 12 <= 9 ? 7200000 : 3600000);
  };
  function seasonsAround(now) {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Europe/Berlin',
      year: 'numeric',
      month: 'numeric'
    }).formatToParts(new Date(now));
    const y = Number(parts.find(p => p.type === 'year').value),
      m = Number(parts.find(p => p.type === 'month').value) - 1,
      i = Math.floor(m / 3);
    const cur = seasonNames[i] + ' ' + y,
      next = i < 3 ? seasonNames[i + 1] + ' ' + y : 'Winter ' + (y + 1),
      prev = i ? seasonNames[i - 1] + ' ' + y : 'Herbst ' + (y - 1);
    const [nn, ny] = next.split(' ');
    return { cur, next, prev, nextStart: monthStart(nn, Number(ny)) };
  }
  // the Guckplan gaps: worked out where the Plan is loaded (common.js), remembered here
  async function loadGaps(who) {
    const key = 'notify.gaps:' + who;
    // the Guckplan is big: worked out at most every 6 hours (the Plan has it loaded anyway)
    let kept = null;
    try {
      kept = JSON.parse(get(key) || 'null');
    } catch {}
    if (kept?.at && Date.now() - kept.at < 6 * 3600000) return kept;
    if (typeof guckplanTabs === 'function' && typeof loadPlan === 'function' && typeof tabFor === 'function') {
      try {
        const tabs = await guckplanTabs(),
          now = Date.now();
        // the season that has started (or starts within 3 days)
        const tab = tabs.find(t => t.start <= now + 3 * 86400000) || tabFor(tabs, now);
        const plan = await loadPlan(tab, false, { skipCatalog: true, skipColors: true }),
          cols = (plan.columns || []).map(c => c.name);
        const column = Object.entries(SHARED).find(([c, ps]) => ps.includes(who) && cols.includes(c))?.[0] || who;
        const g = {
          season: typeof tabSeason === 'function' ? tabSeason(tab) : tab.name.replace(/^Guckplan\s+/i, ''),
          start: tab.start,
          missing: N.gaps(plan, column),
          at: Date.now()
        };
        put(key, JSON.stringify(g));
        return g;
      } catch {}
    }
    try {
      return JSON.parse(get(key) || 'null');
    } catch {
      return null;
    }
  }
  async function loadPersonal(gifts, letters) {
    personal = [];
    if (!person) return;
    const on = k => !!prefs.on[k],
      now = Date.now(),
      s = seasonsAround(now),
      hdr = headersFor(person),
      q = n => encodeURIComponent(n),
      asked = {},
      awardsOf = season => (asked[season] ??= opt(helper('/awards?season=' + q(season))));
    const want = {
      draft: on('dl.draft') || on('draftResult'),
      jar: on('dl.jar'),
      nextStocks: on('dl.bets'),
      awards: on('dl.awards'),
      stocks: on('dl.boerse') || on('boerse.orders') || on('boerse.halted') || on('boerse.bets'),
      board: on('board'),
      lastAwards: on('awards')
    };
    const readBoardCached = () => {
      let c = null;
      try {
        c = JSON.parse(get('board.cache') || 'null');
      } catch {}
      if (c && typeof c.at === 'number' && now - c.at < 5 * 60000 && Array.isArray(c.data?.notes))
        return Promise.resolve(c.data);
      return opt(
        helper('/board').then(data => {
          if (Array.isArray(data?.notes)) put('board.cache', JSON.stringify({ at: Date.now(), data }));
          return data;
        })
      );
    };
    const [gaps, draft, jar, nextStocks, awards, stocks, board, lastAwards, prices, trailerWatch] = await Promise.all([
      on('gaps') ? loadGaps(person) : null,
      want.draft ? opt(helper('/club?kind=draft&season=' + q(s.next) + '&person=' + q(person), hdr)) : null,
      want.jar ? opt(helper('/club?kind=jar&season=' + q(s.next))) : null,
      want.nextStocks || on('boerse.bets')
        ? opt(helper('/stocks?season=' + q(s.next) + '&person=' + q(person), hdr))
        : null,
      // they close a week after the next season starts, so until then it is the season before
      want.awards ? awardsOf(seasonsAround(now - 7 * 86400000).cur) : null,
      want.stocks || on('boerse.season')
        ? opt(helper('/stocks?season=' + q(s.cur) + '&person=' + q(person), hdr))
        : null,
      want.board ? readBoardCached() : null,
      want.lastAwards ? awardsOf(s.prev) : null,
      on('boerse.halted')
        ? opt(fetch('boerse-prices.json', { cache: 'no-cache' }).then(r => (r.ok ? r.json() : null)))
        : null,
      on('trailer') ? opt(fetch('trailer-watch.json', { cache: 'no-cache' }).then(r => (r.ok ? r.json() : null))) : null
    ]);
    const today = N.berlinDay(now),
      catalog = new Map();
    const halted = Object.entries(prices?.seasons?.[s.cur]?.shows || {})
      .filter(([, x]) => x.halted === today)
      .map(([t]) => t);
    // seasons.json: shows that joined the season late, and the Club's anime by AniList id for the draft result
    let seasonLists = null;
    if (on('gaps') || (draft?.rounds?.length && on('draftResult'))) {
      try {
        seasonLists = await (await fetch('seasons.json', { cache: 'no-cache' })).json();
        for (const list of Object.values(seasonLists.seasons || {}))
          for (const x of list) {
            const id = Number(String(x.cover || '').match(/\/bx?(\d+)-/)?.[1]);
            if (id) catalog.set(id, x.english || x.romaji);
          }
      } catch {}
    }
    // the bets of the coming season are in its account: they count for "Season-Wette ausgewertet" too
    const stocksForBets = nextStocks?.account?.bets?.length
      ? {
          ...stocks,
          account: { ...(stocks?.account || {}), bets: [...(stocks?.account?.bets || []), ...nextStocks.account.bets] }
        }
      : stocks;
    personal = N.personal(
      prefs,
      {
        person,
        gaps,
        gifts,
        letters,
        catalog: seasonLists,
        trailerWatch,
        draft,
        jar,
        next: s.next,
        nextStart: s.nextStart,
        nextStocks,
        awards,
        // the Season Preview pays Taler for votes until 4 weeks into a season: the next such end
        previewUntil: on('dl.preview')
          ? [
              monthStart(...s.cur.split(' ').map((v, i) => (i ? Number(v) : v))) + 28 * 86400000,
              s.nextStart + 28 * 86400000
            ].find(t => t > now)
          : 0,
        stocks: stocksForBets && { ...stocksForBets, season: s.cur },
        currentStocks: stocks && { ...stocks, season: s.cur },
        halted,
        board: board?.notes || [],
        lastAwards,
        title: id => catalog.get(id) || 'Anime #' + id
      },
      now
    );
  }
  // what the bell found is kept 20 minutes in this browser: opening pages doesn't ask the helper again and again
  const CACHE = 'notify.cache',
    FRESH = 20 * 60000;
  async function load(force = false) {
    if (!isMember()) {
      bell.hidden = true;
      return;
    }
    if (typeof Identity !== 'undefined') await Identity.ready.catch(() => {});
    if (!force) {
      let c = null;
      try {
        c = JSON.parse(get(CACHE) || 'null');
      } catch {}
      if (c && Date.now() - c.at < FRESH && c.who === (ownerLogin() ? OWNER + '*' : '') + me()) {
        owner = ownerLogin();
        person = me();
        prefs = N.merge(c.prefs);
        announcements = c.announcements || [];
        personal = c.personal || [];
        if (!api) api = c.api || '';
        mark();
        showBar();
        if (!pop.hidden) draw();
        return;
      }
    }
    if (!api) {
      api = 'https://anime-season-preview-votes.shigeruhagano.workers.dev';
      try {
        const c =
          typeof config === 'function'
            ? await config()
            : await (await fetch('config.json', { cache: 'no-cache' })).json();
        if (/^https:\/\//.test(c?.previewVotesUrl || '')) api = c.previewVotesUrl.replace(/\/$/, '');
      } catch {}
    }
    if (typeof Identity !== 'undefined') await Identity.ready.catch(() => {});
    owner = ownerLogin();
    person = me();
    const [prefsRes, annRes] = await Promise.all([
      person ? opt(helper('/notify-prefs?person=' + encodeURIComponent(person), headersFor(person))) : null,
      opt(helper('/announcements' + (owner ? '?person=' + OWNER : ''), owner || {}))
    ]);
    if (person) {
      prefs = N.merge(prefsRes?.prefs);
      savedPrefs = !!prefsRes?.prefs;
    }
    announcements = Array.isArray(annRes?.items) ? annRes.items : [];
    await loadPersonal(prefsRes?.gifts, prefsRes?.letters).catch(() => {
      personal = [];
    });
    put(
      CACHE,
      JSON.stringify({ at: Date.now(), who: (owner ? OWNER + '*' : '') + person, api, prefs, announcements, personal })
    );
    mark();
    showBar();
    if (!pop.hidden) draw();
  }
  // a new announcement once as a bar under the header, on whichever page someone opens first; "Ansehen" or ✕ and
  // it does not come back (it stays in the bell). Only what started in the last week, so newcomers aren't flooded.
  const BAR = 'ann.bar';
  function showBar() {
    document.querySelector('.ann-bar')?.remove();
    let gone = new Set();
    try {
      gone = new Set(JSON.parse(get(BAR) || '[]'));
    } catch {}
    const today = N.berlinDay(Date.now()),
      week = N.berlinDay(Date.now() - 6 * 86400000);
    const a = N.curated(prefs, announcements, !!owner).find(
      x =>
        !gone.has(x.id) &&
        (!x.from || x.from <= today) &&
        (!x.until || x.until >= today) &&
        (x.from || String(x.at || '').slice(0, 10)) >= week
    );
    const header = document.querySelector('body > header');
    if (!a || !header) return;
    const bar = document.createElement('div');
    bar.className = 'ann-bar';
    bar.setAttribute('role', 'status');
    bar.innerHTML = `<div><small class="ann-kind">${a.from === today ? 'Ab heute' : a.kind === 'feature' ? 'Neues Feature' : 'Neu'}</small><span class="ann-bar-text"><b>${esc(a.title)}</b>${a.text ? `<span>${esc(a.text)}</span>` : ''}</span>${announcementLink(a.link, 'Ansehen', 'pill')}<button type="button" class="icon" aria-label="Ausblenden">✕</button></div>`;
    const close = () => {
      put(BAR, JSON.stringify([...gone, a.id].slice(-100)));
      bar.remove();
    };
    bar.querySelector('button').addEventListener('click', close);
    bar.querySelector('a')?.addEventListener('click', close);
    header.after(bar);
  }
  const forget = () => {
    try {
      localStorage.removeItem(CACHE);
    } catch {}
  };
  function listView() {
    const old = seen(),
      items = visible();
    const form = editing
      ? `<form class="ann-form">
      <input name="title" maxlength="80" required placeholder="Titel" value="${esc(editing.title)}">
      <textarea name="text" maxlength="280" rows="3" placeholder="Kurzer Text (optional)">${esc(editing.text)}</textarea>
      <div class="ann-row"><label>ab <input name="from" type="date" value="${esc(editing.from)}"></label><label>bis <input name="until" type="date" value="${esc(editing.until)}"></label></div>
      <div class="ann-row"><input name="link" placeholder="Link, z. B. season-club.html" value="${esc(editing.link)}">
        <select name="kind" aria-label="Art"><option value="news">Ankündigung</option><option value="feature"${editing.kind === 'feature' ? ' selected' : ''}>Neues Feature</option></select>
        <select name="audience" aria-label="Für wen"><option value="all">für alle</option><option value="editors"${editing.audience === 'editors' ? ' selected' : ''}>nur Guckplan-Bearbeiter</option></select></div>
      <div class="ann-row"><button type="button" class="pill" data-cancel>Abbrechen</button><button class="pill primary">Speichern</button></div></form>`
      : '';
    const label = a =>
      a.cat === 'deadline'
        ? 'Frist'
        : a.cat === 'event'
          ? 'Termin'
          : a.cat === 'gaps'
            ? 'Guckplan'
            : a.cat === 'result'
              ? 'Ergebnis'
              : a.cat === 'social'
                ? 'Pinnwand'
                : a.kind === 'feature'
                  ? 'Neues Feature'
                  : '';
    return `${form}${
      items
        .map(
          a => `<article class="ann-item${old.has(a.id) ? '' : ' new'}">
        ${label(a) ? `<small class="ann-kind">${label(a)}</small>` : ''}<b>${esc(a.title)}</b>${a.text ? `<p>${esc(a.text)}</p>` : ''}
        <div class="ann-meta">${a.audience === 'editors' ? '<span class="ann-tag">nur Guckplan-Bearbeiter</span>' : ''}${a.from || a.until ? `<span>${[a.from && 'ab ' + day(a.from), a.until && 'bis ' + day(a.until)].filter(Boolean).join(' · ')}</span>` : ''}${announcementLink(a.link, 'Öffnen →')}
        ${owner && !a.cat ? `<span class="ann-own"><button type="button" data-edit="${esc(a.id)}" aria-label="Bearbeiten">✎</button><button type="button" data-del="${esc(a.id)}" aria-label="Löschen">✕</button></span>` : ''}</div></article>`
        )
        .join('') ||
      (editing
        ? ''
        : `<p class="ann-empty">Gerade nichts Neues.${person ? '' : ' Persönliche Erinnerungen gibt es, sobald du auf diesem Gerät als du bestätigt bist (AniList, MyAnimeList oder PIN, z. B. in der Börse).'}</p>`)
    }`;
  }
  function settingsView() {
    if (!person)
      return '<p class="ann-empty">Einstellungen gibt es, sobald du auf diesem Gerät als du bestätigt bist (AniList, MyAnimeList oder PIN).</p>';
    return `<form class="ann-settings"><p class="ann-hint">Für ${esc(person)}, auf allen deinen Geräten. Fristen sind aus, bis du sie einschaltest.</p>
      ${N.GROUPS.map(
        ([title, list]) =>
          `<fieldset><legend>${title}</legend>${list
            .map(
              ([key, text]) => `<div class="ann-set">
        <label><input type="checkbox" name="${key}"${prefs.on[key] ? ' checked' : ''}> ${esc(text)}</label>
        ${key.startsWith('dl.') ? `<select name="t:${key}" aria-label="Wann: ${esc(text)}"${prefs.on[key] ? '' : ' disabled'}>${N.TIMING.map(([v, t]) => `<option value="${v}"${(prefs.timing[key] || 'before') === v ? ' selected' : ''}>${t}</option>`).join('')}</select>` : ''}</div>`
            )
            .join('')}</fieldset>`
      ).join('')}
      <div class="ann-row"><button type="button" class="pill" data-back>Zurück</button><button class="pill primary">Speichern</button></div></form>`;
  }
  function draw() {
    pop.innerHTML = `<h3>${view === 'settings' ? 'Einstellungen' : 'Benachrichtigungen'}<span>${view === 'list' && owner && !editing ? '<button type="button" class="pill" data-new>+ Neu</button>' : ''}${view === 'list' ? '<button type="button" class="pill ann-gear" data-settings aria-label="Einstellungen" title="Was du bekommen willst">⚙</button>' : ''}</span></h3>
      ${view === 'settings' ? settingsView() : listView()}${message ? `<p class="ann-msg">${esc(message)}</p>` : ''}`;
    place();
  }
  function place() {
    const r = bell.getBoundingClientRect(),
      w = Math.min(400, innerWidth - 24);
    pop.style.width = w + 'px';
    pop.style.left = Math.max(12, Math.min(r.right - w, innerWidth - w - 12)) + scrollX + 'px';
    pop.style.top = r.bottom + 8 + scrollY + 'px';
  }
  function open(on) {
    pop.hidden = !on;
    bell.setAttribute('aria-expanded', String(on));
    if (on) {
      message = '';
      view = 'list';
      draw();
      put('ann.seen', JSON.stringify([...new Set([...seen(), ...visible().map(a => a.id)])].slice(-300)));
      mark();
    } else editing = null;
  }
  async function send(body) {
    const res = await fetch(api + '/announcements', {
      method: 'POST',
      headers: memberHeaders({ 'Content-Type': 'application/json', ...(owner || {}) }),
      body: JSON.stringify({ person: OWNER, ...body })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'HTTP ' + res.status);
    announcements = data.items || announcements;
    forget();
  }
  bell.addEventListener('click', () => open(pop.hidden));
  // (composedPath: a button inside the panel may already be replaced by the time the click gets here)
  document.addEventListener('click', e => {
    const path = e.composedPath();
    if (!pop.hidden && !path.includes(pop) && !path.includes(bell)) open(false);
  });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && !pop.hidden) {
      open(false);
      bell.focus();
    }
  });
  addEventListener('resize', () => {
    if (!pop.hidden) place();
  });
  pop.addEventListener('change', e => {
    const box = e.target.closest('input[type=checkbox]');
    if (box) {
      const sel = pop.querySelector(`[name="t:${box.name}"]`);
      if (sel) sel.disabled = !box.checked;
    }
  });
  pop.addEventListener('click', async e => {
    const t = e.target.closest('button');
    if (!t) return;
    if (t.dataset.settings !== undefined) {
      view = 'settings';
      message = '';
      draw();
    } else if (t.dataset.back !== undefined) {
      view = 'list';
      message = '';
      draw();
    } else if (t.dataset.new !== undefined) {
      editing = { audience: 'all', kind: 'news' };
      draw();
      pop.querySelector('[name=title]').focus();
    } else if (t.dataset.cancel !== undefined) {
      editing = null;
      draw();
    } else if (t.dataset.edit) {
      editing = { ...announcements.find(a => a.id === t.dataset.edit) };
      draw();
    } else if (t.dataset.del && (await askConfirm('Diese Ankündigung löschen?', 'Löschen'))) {
      try {
        await send({ action: 'delete', id: t.dataset.del });
        message = 'Gelöscht.';
      } catch (err) {
        message = 'Nicht gelöscht: ' + err.message;
      }
      draw();
    }
  });
  pop.addEventListener('submit', async e => {
    e.preventDefault();
    if (e.target.classList.contains('ann-settings')) {
      const f = new FormData(e.target),
        next = { on: {}, timing: {} };
      for (const [, list] of N.GROUPS)
        for (const [key] of list) {
          next.on[key] = f.has(key);
          if (key.startsWith('dl.')) next.timing[key] = String(f.get('t:' + key) || prefs.timing[key] || 'before');
        }
      try {
        const res = await fetch(api + '/notify-prefs', {
          method: 'POST',
          headers: memberHeaders({ 'Content-Type': 'application/json', ...headersFor(person) }),
          body: JSON.stringify({ person, prefs: next })
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || 'HTTP ' + res.status);
        prefs = N.merge(data.prefs);
        savedPrefs = true;
        message = 'Gespeichert.';
        view = 'list';
        forget();
        await load(true);
      } catch (err) {
        message = 'Nicht gespeichert: ' + err.message;
      }
      draw();
      return;
    }
    const f = new FormData(e.target),
      item = Object.fromEntries([...f].map(([k, v]) => [k, String(v).trim()]));
    try {
      await send({ action: 'save', id: editing?.id || '', item });
      editing = null;
      message = 'Gespeichert.';
      mark();
    } catch (err) {
      message = 'Nicht gespeichert: ' + err.message;
    }
    draw();
  });
  load();
  setInterval(() => {
    if (!document.hidden) load();
  }, 30 * 60000);
  addEventListener('storage', e => {
    if (['previewGroupCode', 'anilistAccounts', 'malAccounts', 'ownPerson'].includes(e.key)) {
      forget();
      load(true);
    }
  });
})();
