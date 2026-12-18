// For the tool pages (Higher / Lower): light or dark as chosen on the main page
// ("theme" in this browser; dark until something is chosen, like there; "auto" follows the device).
// With data-accent on the script tag, the page also takes the main page's accent colour.
(() => {
  try {
    const root = document.documentElement,
      theme = localStorage.getItem('theme');
    if (theme === 'light' || theme === 'dark') root.dataset.theme = theme;
    // N85 Lesbarkeit, as chosen on the main page
    const size = localStorage.getItem('textsize'),
      contrast = localStorage.getItem('contrast');
    if (size === 'large' || size === 'xl') root.dataset.textsize = size;
    if (contrast === 'high') root.dataset.contrast = 'high';
    else if (theme === null) root.dataset.theme = 'dark';
    if (!document.currentScript?.hasAttribute('data-accent')) return;
    const c = localStorage.getItem('accentNow') || localStorage.getItem('accent');
    if (!/^#[0-9a-f]{6}$/i.test(c || '')) return;
    const [r, g, b] = [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16));
    const lin = v => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
    const l = 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
    root.style.setProperty('--accent', c);
    root.style.setProperty('--accent-text', (l + 0.05) / 0.0556 > 1.05 / (l + 0.05) ? '#111' : '#fff');
    root.style.setProperty('--today', `color-mix(in srgb, ${c} 14%, var(--bg))`);
  } catch {}
})();

// A3: pages with data-refresh (Börse, Awards, Season Club, Troddl, Tier-Liste, Profil, Shop) load again when the tab
// comes back after an hour or on a new day (Berlin), so a tab left open overnight doesn't show yesterday's prices.
// Not while a dialog is open, a field has the focus or the Season Club has an unsaved draft.
if (document.currentScript?.hasAttribute('data-refresh')) {
  const day = () => new Date().toLocaleDateString('de-DE', { timeZone: 'Europe/Berlin' });
  let hiddenAt = 0,
    hiddenDay = '';
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      hiddenAt = Date.now();
      hiddenDay = day();
      return;
    }
    if (!hiddenAt || (Date.now() - hiddenAt < 3600000 && day() === hiddenDay)) return;
    const busy =
      document.querySelector('dialog[open]') ||
      document.activeElement?.matches?.('input, textarea, select, [contenteditable]') ||
      (typeof draftDirty !== 'undefined' && draftDirty); // season-club.js
    if (!busy) location.reload();
  });
}

// W5 (18 Dec): the phone's address bar in the page's own background, light or dark (data-own on the tag keeps a page's own, as Wrapped does)
const paintBar = () => {
  const bg = [document.body, document.documentElement]
    .map(el => el && getComputedStyle(el).backgroundColor)
    .find(c => c && !/^(transparent|rgba\(0, 0, 0, 0\))$/.test(c));
  if (!bg) return;
  let meta = document.querySelector('meta[name="theme-color"]');
  if (meta?.hasAttribute('data-own')) return;
  if (!meta) document.head.append((meta = Object.assign(document.createElement('meta'), { name: 'theme-color' })));
  meta.content = bg;
};
addEventListener('load', paintBar);
window.matchMedia?.('(prefers-color-scheme: dark)').addEventListener?.('change', paintBar);
// Back online after an error: press the page's own "Nochmal versuchen", as the person would
addEventListener('online', () => {
  for (const b of document.querySelectorAll('button'))
    if (b.offsetParent && !b.disabled && b.textContent.trim() === 'Nochmal versuchen') b.click();
});
// Ctrl/⌘ + Enter in a field: the main action (.pill.primary) of the nearest part around it, like the Plan's dialogs
document.addEventListener('keydown', e => {
  if (
    e.key !== 'Enter' ||
    !(e.ctrlKey || e.metaKey) ||
    e.defaultPrevented ||
    !e.target.closest?.('input, textarea, select')
  )
    return;
  for (let el = e.target.parentElement; el; el = el.parentElement) {
    const go = [...el.querySelectorAll('.pill.primary')].find(b => b.offsetParent && !b.disabled);
    if (go) {
      e.preventDefault();
      go.click();
      return;
    }
  }
});
// Q38: "?" shows this page's keys, which the page lists in <template id="toolKeys"> as <div><dt>…</dt><dd>…</dd></div>
document.addEventListener('keydown', e => {
  const keys = document.getElementById('toolKeys');
  if (e.key !== '?' || !keys || e.ctrlKey || e.metaKey || e.altKey || document.querySelector('dialog[open]')) return;
  if (typingIn(e)) return;
  e.preventDefault();
  const dlg = document.createElement('dialog');
  dlg.className = 'dlg tool-keys-dlg';
  dlg.innerHTML =
    '<form method="dialog"><h2>Tastenkürzel</h2><dl class="tool-keys"></dl><div class="dlg-row dlg-foot"><button class="pill primary">OK</button></div></form>';
  dlg.querySelector('dl').append(keys.content.cloneNode(true));
  // S16: the error report from the Plan's help, here too
  if (typeof errorReport === 'function') {
    const row = Object.assign(document.createElement('p'), { className: 'tool-keys-report muted' });
    const copy = Object.assign(document.createElement('button'), {
      type: 'button',
      className: 'pill',
      textContent: 'Fehlerbericht kopieren'
    });
    copy.onclick = () =>
      navigator.clipboard.writeText(errorReport()).then(
        () => flashCopied(copy),
        () => {}
      );
    row.append('Läuft etwas nicht? ', copy);
    dlg.querySelector('dl').after(row);
  }
  dlg.addEventListener('close', () => dlg.remove());
  dlg.addEventListener('click', ev => ev.target === dlg && dlg.close());
  document.body.append(dlg);
  dlg.showModal();
});
// V52: offline, a tool page says so in one line instead of only showing load errors; it goes when the network is back
const offlineNote = () => {
  let note = document.getElementById('offlineNote');
  if (navigator.onLine !== false) {
    note?.remove();
    return;
  }
  if (note || !document.body) return;
  note = Object.assign(document.createElement('p'), {
    id: 'offlineNote',
    className: 'offline-note',
    textContent: 'Du bist offline. Neues lädt, sobald du wieder online bist.'
  });
  note.setAttribute('role', 'status');
  document.body.prepend(note);
};
addEventListener('offline', offlineNote);
addEventListener('online', offlineNote);
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', offlineNote);
else offlineNote();
