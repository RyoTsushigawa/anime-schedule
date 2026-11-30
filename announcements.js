'use strict';
// Ankündigungen: the bell in the header of the Plan and the Hub. A short list Ryo curates by hand (votes helper,
// /announcements): what's coming (the draft opens, the season switch, a Guckplan to set up). A dot on the bell
// when there is something this browser hasn't opened yet. Only Ryo (confirmed by his AniList/MAL login) sees
// "+ Neu", edit and delete. "Nur Guckplan-Bearbeiter" items show only where the Plan has editing rights
// (the owner's key or an editor link): a display filter, nothing secret.
(() => {
  const OWNER = 'Ryo', OWNER_ACCOUNT = 'ryotsushigawa';
  const home = document.querySelector('.header-hub') || document.querySelector('header .tool-links');
  if (!home) return;
  const get = key => { try { return localStorage.getItem(key); } catch { return null; } };
  const code = () => { try { return sessionStorage.getItem('previewGroupCode') || localStorage.getItem('previewGroupCode') || ''; } catch { return ''; } };
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const seen = () => { try { return new Set(JSON.parse(get('ann.seen') || '[]')); } catch { return new Set(); } };
  const editor = () => !!(get('movesKey') || get('editorCode'));
  // Ryo's own login in this browser (AniList or MAL), for writing
  function ownerLogin() {
    for (const [key, provider] of [['anilistAccounts', 'anilist'], ['malAccounts', 'mal']]) {
      let list = []; try { list = JSON.parse(get(key) || '[]') || []; } catch {}
      const a = list.find(x => x?.token && String(x.name || '').toLowerCase() === OWNER_ACCOUNT && (!x.expires || x.expires > Date.now()));
      if (a) return { [provider === 'mal' ? 'X-MAL-Token' : 'X-AniList-Token']: a.token };
    }
    return null;
  }
  const bell = document.createElement('button');
  bell.type = 'button'; bell.className = 'header-nav-link header-ann'; bell.hidden = true;
  bell.setAttribute('aria-haspopup', 'dialog'); bell.setAttribute('aria-expanded', 'false');
  bell.innerHTML = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/></svg><i class="header-ann-dot" hidden></i>';
  home.before(bell);
  const pop = document.createElement('div');
  pop.className = 'ann-pop'; pop.hidden = true; pop.setAttribute('role', 'dialog'); pop.setAttribute('aria-label', 'Ankündigungen');
  document.body.append(pop);
  let api = '', items = [], owner = null, editing = null, message = '';

  const shown = () => items.filter(a => a.audience !== 'editors' || editor() || owner);
  const day = d => d ? new Date(d + 'T12:00:00Z').toLocaleDateString('de-DE', { day: 'numeric', month: 'short' }) : '';
  function mark() {
    const fresh = shown().filter(a => !seen().has(a.id));
    bell.querySelector('.header-ann-dot').hidden = !fresh.length;
    bell.title = fresh.length ? 'Ankündigungen: etwas Neues' : 'Ankündigungen';
    bell.setAttribute('aria-label', bell.title);
  }
  async function load() {
    if (!code()) { bell.hidden = true; return; }
    if (!api) {
      api = 'https://anime-season-preview-votes.shigeruhagano.workers.dev';
      try { const c = await (await fetch('config.json', { cache: 'no-cache' })).json(); if (/^https:\/\//.test(c?.previewVotesUrl || '')) api = c.previewVotesUrl.replace(/\/$/, ''); } catch {}
    }
    owner = ownerLogin();
    try {
      const res = await fetch(api + '/announcements' + (owner ? '?person=' + OWNER : ''), { headers: { 'X-Group-Code': code(), ...(owner || {}) }, cache: 'no-store', signal: AbortSignal.timeout(10000) });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const data = await res.json();
      items = Array.isArray(data.items) ? data.items : [];
      bell.hidden = !shown().length && !owner;
      mark();
      if (!pop.hidden) draw();
    } catch { bell.hidden = true; }
  }
  function draw() {
    const list = shown(), old = seen();
    const form = editing ? `<form class="ann-form">
      <input name="title" maxlength="80" required placeholder="Titel" value="${esc(editing.title)}">
      <textarea name="text" maxlength="280" rows="3" placeholder="Kurzer Text (optional)">${esc(editing.text)}</textarea>
      <div class="ann-row"><label>ab <input name="from" type="date" value="${esc(editing.from)}"></label><label>bis <input name="until" type="date" value="${esc(editing.until)}"></label></div>
      <div class="ann-row"><input name="link" placeholder="Link, z. B. season-club.html" value="${esc(editing.link)}">
        <select name="audience"><option value="all">für alle</option><option value="editors"${editing.audience === 'editors' ? ' selected' : ''}>nur Guckplan-Bearbeiter</option></select></div>
      <div class="ann-row"><button type="button" class="pill" data-cancel>Abbrechen</button><button class="pill primary">Speichern</button></div></form>` : '';
    pop.innerHTML = `<h3>Ankündigungen${owner && !editing ? '<button type="button" class="pill" data-new>+ Neu</button>' : ''}</h3>${form}
      ${list.map(a => `<article class="ann-item${old.has(a.id) ? '' : ' new'}">
        <b>${esc(a.title)}</b>${a.text ? `<p>${esc(a.text)}</p>` : ''}
        <div class="ann-meta">${a.audience === 'editors' ? '<span class="ann-tag">nur Guckplan-Bearbeiter</span>' : ''}${a.from || a.until ? `<span>${[a.from && 'ab ' + day(a.from), a.until && 'bis ' + day(a.until)].filter(Boolean).join(' · ')}</span>` : ''}${a.link ? `<a href="${esc(a.link)}">Öffnen →</a>` : ''}
        ${owner ? `<span class="ann-own"><button type="button" data-edit="${esc(a.id)}" aria-label="Bearbeiten">✎</button><button type="button" data-del="${esc(a.id)}" aria-label="Löschen">✕</button></span>` : ''}</div></article>`).join('')
      || (editing ? '' : '<p class="ann-empty">Gerade gibt es keine Ankündigungen.</p>')}
      ${message ? `<p class="ann-msg">${esc(message)}</p>` : ''}`;
    place();
  }
  function place() {
    const r = bell.getBoundingClientRect(), w = Math.min(380, innerWidth - 24);
    pop.style.width = w + 'px';
    pop.style.left = Math.max(12, Math.min(r.right - w, innerWidth - w - 12)) + scrollX + 'px';
    pop.style.top = r.bottom + 8 + scrollY + 'px';
  }
  function open(on) {
    pop.hidden = !on; bell.setAttribute('aria-expanded', String(on));
    if (on) { message = ''; draw(); try { localStorage.setItem('ann.seen', JSON.stringify([...new Set([...seen(), ...shown().map(a => a.id)])].slice(-100))); } catch {} mark(); }
    else editing = null;
  }
  async function send(body) {
    const res = await fetch(api + '/announcements', { method: 'POST', headers: { 'X-Group-Code': code(), 'Content-Type': 'application/json', ...(owner || {}) }, body: JSON.stringify({ person: OWNER, ...body }) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'HTTP ' + res.status);
    items = data.items || items;
  }
  bell.addEventListener('click', () => open(pop.hidden));
  // (composedPath: a button inside the panel may already be replaced by the time the click gets here)
  document.addEventListener('click', e => { const path = e.composedPath(); if (!pop.hidden && !path.includes(pop) && !path.includes(bell)) open(false); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !pop.hidden) { open(false); bell.focus(); } });
  addEventListener('resize', () => { if (!pop.hidden) place(); });
  pop.addEventListener('click', async e => {
    const t = e.target.closest('button');
    if (!t) return;
    if (t.dataset.new !== undefined) { editing = { audience: 'all' }; draw(); pop.querySelector('[name=title]').focus(); }
    else if (t.dataset.cancel !== undefined) { editing = null; draw(); }
    else if (t.dataset.edit) { editing = { ...items.find(a => a.id === t.dataset.edit) }; draw(); }
    else if (t.dataset.del && confirm('Diese Ankündigung löschen?')) {
      try { await send({ action: 'delete', id: t.dataset.del }); message = 'Gelöscht.'; } catch (err) { message = 'Nicht gelöscht: ' + err.message; }
      draw();
    }
  });
  pop.addEventListener('submit', async e => {
    e.preventDefault();
    const f = new FormData(e.target), item = Object.fromEntries([...f].map(([k, v]) => [k, String(v).trim()]));
    try { await send({ action: 'save', id: editing?.id || '', item }); editing = null; message = 'Gespeichert.'; mark(); } catch (err) { message = 'Nicht gespeichert: ' + err.message; }
    draw();
  });
  load();
  setInterval(load, 10 * 60000);
  addEventListener('storage', e => { if (e.key === 'previewGroupCode') load(); });
})();
