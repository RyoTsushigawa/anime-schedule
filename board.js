'use strict';
// Pinnwand: short notes the whole group reads, stored by the votes helper (workers/season-votes, /board) with the
// group code. The pin in the header shows how many notes are up and opens them; posting needs who you are
// (AniList/MAL login or PIN, identity.js); the author and Ryo (the owner) can delete. Notes go at their "Gilt bis".
// The helper is asked on opening, else at most every five minutes (the badge, shared through board.cache).
(() => {
  const button = document.getElementById('boardButton'),
    dlg = document.getElementById('boardDlg'),
    body = document.getElementById('boardBody');
  if (!button || !dlg || !body) return;
  const CACHE_KEY = 'board.cache',
    CACHE_TTL = 5 * 60000;
  const UNTIL = [
    ['evening', 'heute Abend'],
    ['tomorrow', 'bis morgen'],
    ['week', 'eine Woche'],
    ['month', 'einen Monat']
  ];
  const board = {
    data: null,
    error: '',
    noCode: false,
    loading: false,
    draft: '',
    until: 'evening',
    sending: false,
    message: '',
    confirm: ''
  };
  const el = (tag, cls, text) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  };
  const readCache = () => {
    try {
      const c = JSON.parse(localStorage.getItem(CACHE_KEY) || 'null');
      return c && typeof c.at === 'number' && Array.isArray(c.data?.notes) ? c : null;
    } catch {
      return null;
    }
  };
  const writeCache = data => {
    stash.set(CACHE_KEY, JSON.stringify({ at: Date.now(), data }));
  };
  // the Hub (removed December 2026) kept its copies here; they only take space now
  try {
    for (const k of Object.keys(localStorage))
      if (k.startsWith('hub.') || k === 'groupAvatars.v2') localStorage.removeItem(k);
  } catch {}

  async function request(path, body, person) {
    if (!isMember()) {
      board.noCode = true;
      throw new Error('Nicht angemeldet');
    }
    const base = String((await config()).previewVotesUrl).replace(/\/$/, '');
    const res = await fetch(base + path, {
      method: body ? 'POST' : 'GET',
      cache: 'no-store',
      signal: AbortSignal.timeout(12000),
      headers: memberHeaders({
        ...(body && {
          'Content-Type': 'application/json',
          ...(person && typeof Identity !== 'undefined' ? Identity.headers(person) : {})
        })
      }),
      ...(body && { body: JSON.stringify({ ...body, person }) })
    });
    const data = await res.json().catch(() => ({}));
    if (res.status === 401 && !body) {
      board.noCode = true;
      throw new Error('Nicht angemeldet');
    }
    if (!res.ok) throw new Error(data.error || 'gerade nicht erreichbar');
    return data;
  }
  const active = data => (data?.notes || []).filter(n => Date.parse(n?.until) > Date.now());
  // notes this browser has seen in the open dialog: the count is coloured only while there are others ("1 neu")
  const SEEN_KEY = 'board.seen';
  const seenIds = () => {
    try {
      const ids = JSON.parse(localStorage.getItem(SEEN_KEY) || '[]');
      return Array.isArray(ids) ? ids : [];
    } catch {
      return [];
    }
  };
  function markSeen() {
    if (!board.data) return;
    stash.set(SEEN_KEY, JSON.stringify(active(board.data).map(n => n.id)));
  }
  function badge() {
    const notes = active(board.data);
    const count = notes.length;
    const seen = seenIds();
    const me = mine().concat(person() || []);
    const fresh = notes.filter(n => !seen.includes(n.id) && !me.includes(n.person)).length;
    let b = button.querySelector('.header-board-badge');
    if (!count) b?.remove();
    else {
      if (!b) {
        b = el('span', 'header-board-badge');
        b.setAttribute('aria-hidden', 'true');
        button.append(b);
      }
      b.textContent = fresh ? (fresh > 9 ? '9+' : fresh) + ' neu' : count > 9 ? '9+' : String(count);
      b.classList.toggle('read', !fresh);
    }
    button.title =
      (!count ? 'Pinnwand' : count === 1 ? 'Pinnwand: 1 Notiz' : 'Pinnwand: ' + count + ' Notizen') +
      (fresh ? `, ${fresh} neu` : '');
    button.setAttribute('aria-label', button.title);
  }
  function show(data) {
    board.data = data;
    board.error = '';
    board.noCode = false;
    if (dlg.open) markSeen();
    badge();
    if (dlg.open) draw();
  }
  function load(force) {
    if (board.loading) return;
    if (!isMember()) {
      board.noCode = true;
      board.data = null;
      badge();
      if (dlg.open) draw();
      return;
    }
    const cached = readCache();
    if (!force && cached && Date.now() - cached.at < CACHE_TTL) return show(cached.data);
    board.loading = true;
    request('/board')
      .then(
        d => {
          writeCache(d);
          show(d);
        },
        e => {
          board.error = e.message;
        }
      )
      .finally(() => {
        board.loading = false;
        badge();
        if (dlg.open) draw();
      });
  }
  // who posts from this browser: a connected account first, else the person chosen in the Plan
  const mine = () => (typeof Identity !== 'undefined' ? Identity.myPeople() : []);
  const person = () => mine()[0] || (typeof ownPerson === 'function' ? ownPerson() : '') || '';
  const color = name => (/^#[0-9a-f]{6}$/i.test(personColor?.get(name) || '') ? personColor.get(name) : '');
  const berlinDay = d => d.toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' });
  const days = (a, b) => Math.round((Date.parse(berlinDay(b)) - Date.parse(berlinDay(a))) / 86400000);
  function when(iso) {
    const t = new Date(iso);
    if (!Number.isFinite(t.getTime())) return '';
    const diff = days(t, new Date());
    if (diff === 0)
      return (
        'heute ' + t.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Berlin' })
      );
    if (diff === 1) return 'gestern';
    if (diff < 7) return t.toLocaleDateString('de-DE', { weekday: 'short', timeZone: 'Europe/Berlin' });
    return t.toLocaleDateString('de-DE', { day: 'numeric', month: 'short', timeZone: 'Europe/Berlin' });
  }
  function untilLabel(iso) {
    const t = new Date(iso);
    if (!Number.isFinite(t.getTime())) return '';
    const diff = days(new Date(), t);
    if (diff <= 0) return 'heute Abend';
    if (diff === 1) return 'bis morgen';
    if (diff < 7) return 'bis ' + t.toLocaleDateString('de-DE', { weekday: 'short', timeZone: 'Europe/Berlin' });
    return 'bis ' + t.toLocaleDateString('de-DE', { day: 'numeric', month: 'short', timeZone: 'Europe/Berlin' });
  }
  function draw() {
    const typing = document.activeElement?.classList?.contains('board-input');
    body.replaceChildren();
    if (board.noCode) {
      const box = el('div');
      body.append(box);
      if (typeof Identity !== 'undefined') Identity.askSignIn(box, () => load(true), true);
      return;
    }
    const me = person();
    body.append(composer(me));
    if (!board.data) {
      body.append(el('p', 'muted board-empty', board.error ? 'Die Pinnwand ist ' + board.error + '.' : 'Lädt …'));
      return;
    }
    const notes = active(board.data),
      owner = board.data.owner || '';
    if (!notes.length)
      body.append(
        el(
          'p',
          'muted board-empty',
          'Noch nichts angeheftet. Spät dran, Spieleabend, eine Erinnerung: hier sehen es alle.'
        )
      );
    const list = el('ul', 'board-list');
    for (const n of notes) {
      const li = el('li', 'board-note');
      const avatar = el(
        'span',
        'board-avatar',
        String(n.person || '?')
          .charAt(0)
          .toUpperCase()
      );
      const c = color(n.person);
      if (c) {
        avatar.style.setProperty('--p', c);
        avatar.style.setProperty('--p-text', accentText(...[1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16))));
      }
      avatar.setAttribute('aria-hidden', 'true');
      const meta = el('span', 'board-meta');
      meta.append(el('b', '', n.person), el('span', '', when(n.at)), el('span', 'board-until', untilLabel(n.until)));
      const own = mine();
      if (me && (n.person === me || own.includes(n.person) || me === owner)) {
        const del = el('button', 'board-del', board.confirm === n.id ? 'Wirklich löschen?' : 'Löschen');
        del.type = 'button';
        del.onclick = () => {
          if (board.confirm !== n.id) {
            board.confirm = n.id;
            return draw();
          }
          board.confirm = '';
          del.disabled = true;
          const as = own.includes(n.person) ? n.person : me;
          request('/board/delete', { id: n.id }, as)
            .then(
              () => {
                board.data = { ...board.data, notes: board.data.notes.filter(x => x.id !== n.id) };
                board.message = '';
                writeCache(board.data);
                badge();
              },
              e => {
                board.message = 'Nicht gelöscht: ' + e.message;
              }
            )
            .finally(draw);
        };
        meta.append(del);
      }
      li.append(avatar, meta, el('p', 'board-text', n.text));
      list.append(li);
    }
    if (notes.length) body.append(list);
    body.append(
      el('p', 'muted board-foot', 'Für die ganze Gruppe sichtbar · Notizen verschwinden nach „Gilt bis“ von selbst.')
    );
    if (typing) body.querySelector('.board-input')?.focus();
  }
  function composer(me) {
    const box = el('form', 'board-compose');
    if (!me) {
      box.append(
        el('p', 'muted', 'Wähle zuerst im Plan (Konto oder Solo), wer du bist, dann kannst du etwas anheften.')
      );
      return box;
    }
    const area = el('textarea', 'board-input');
    area.maxLength = 280;
    area.rows = 2;
    area.placeholder = 'Was sollen alle wissen?';
    area.value = board.draft;
    area.setAttribute('aria-label', 'Notiz für die Gruppe');
    const count = el('span', 'board-count');
    // characters left: only once it gets close
    const left = () => {
      const n = 280 - [...board.draft].length;
      count.textContent = n <= 40 ? n + ' Zeichen übrig' : '';
    };
    area.oninput = () => {
      board.draft = area.value;
      left();
    };
    left();
    const row = el('div', 'board-row');
    const label = el('label', '', 'Gilt bis ');
    const select = el('select', 'pill');
    for (const [v, t] of UNTIL) {
      const o = el('option', '', t);
      o.value = v;
      select.append(o);
    }
    select.value = board.until;
    select.onchange = () => {
      board.until = select.value;
    };
    label.append(select);
    const who = el('span', 'board-as', 'als ');
    who.append(el('b', '', me));
    const canAct = typeof Identity !== 'undefined' && Identity.canAct(me);
    const send = el('button', 'pill primary', board.sending ? 'Wird angeheftet …' : 'Anheften');
    send.type = 'submit';
    send.disabled = board.sending || !canAct;
    row.append(label, who, count, el('span', 'board-spacer'), send);
    box.append(area, row);
    if (!canAct && typeof Identity !== 'undefined') {
      const id = el('div', 'board-identity');
      Identity.draw(id, me, draw);
      box.append(id);
    }
    if (board.message) box.append(el('p', 'board-status', board.message));
    box.onsubmit = e => {
      e.preventDefault();
      const text = board.draft.trim();
      if (!text) return area.focus();
      board.sending = true;
      board.message = '';
      draw();
      request('/board', { text, until: board.until }, me)
        .then(
          d => {
            board.data = { ...(board.data || { notes: [] }), notes: [d.note, ...(board.data?.notes || [])] };
            writeCache(board.data);
            board.draft = '';
            badge();
          },
          err => {
            board.message = 'Nicht angeheftet: ' + err.message;
          }
        )
        .finally(() => {
          board.sending = false;
          draw();
        });
    };
    return box;
  }
  function open() {
    board.message = '';
    board.confirm = '';
    draw();
    dlg.showModal();
    markSeen();
    badge();
    load(true);
  }
  button.onclick = open;
  // links from notifications (notify-core.js) open it: ./#board
  if (location.hash === '#board') {
    history.replaceState(null, '', location.pathname + location.search);
    setTimeout(open);
  }
  load(false);
  addEventListener('storage', e => {
    if (e.key === 'previewGroupCode') load(true);
    else if (e.key === SEEN_KEY) badge();
    else if (e.key === CACHE_KEY) {
      const c = readCache();
      if (c) show(c.data);
    }
  });
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) load(false);
  });
})();
