// The Troddlrating on the plan: hovering (or focusing) a show's name shows the group's review score in a small card,
// so the lists stay as they are. On a phone (no hover) the first tap on a reviewed show's name opens the card,
// a second tap goes to AniList as before. Data: the votes helper (/troddl), only with the group code on this device.
import { scoreClass, summarize, reviewCount } from './troddl-core.mjs';

const CACHE = 'troddlCache',
  FRESH = 5 * 60 * 1000;
let shows = null,
  loading = null,
  card = null,
  showTimer = 0,
  hideTimer = 0,
  current = null;

async function load() {
  try {
    const c = JSON.parse(sessionStorage.getItem(CACHE) || 'null');
    if (c && Date.now() - c.at < FRESH) return summarize(c.reviews);
  } catch {}
  const api = (await globalThis.config?.())?.previewVotesUrl;
  if (!globalThis.isMember?.() || typeof api !== 'string' || !/^https:\/\//.test(api)) return new Map();
  const res = await fetch(api.replace(/\/$/, '') + '/troddl', { cache: 'no-store', headers: memberHeaders() });
  if (!res.ok) return new Map();
  const { reviews = [] } = await res.json();
  try {
    sessionStorage.setItem(CACHE, JSON.stringify({ at: Date.now(), reviews }));
  } catch {}
  return summarize(reviews);
}
const ensure = () =>
  (loading ??= load()
    .catch(() => new Map())
    .then(m => (shows = m)));
const mediaOf = a => Number(a?.href?.match(/anilist\.co\/anime\/(\d+)/)?.[1]) || 0;

function hide() {
  clearTimeout(showTimer);
  if (card) card.hidden = true;
  if (current?.dataset.troddlTitle != null) {
    current.title = current.dataset.troddlTitle;
    delete current.dataset.troddlTitle;
  }
  current = null;
}
function show(a, s) {
  if (!card) {
    card = Object.assign(document.createElement('div'), { className: 'troddl-card', hidden: true });
    card.setAttribute('role', 'tooltip');
    card.onmouseenter = () => clearTimeout(hideTimer);
    card.onmouseleave = () => {
      hideTimer = setTimeout(hide, 200);
    };
    document.body.append(card);
  }
  if (current && current !== a) hide();
  current = a;
  // the browser's own tooltip would cover the card
  if (a.hasAttribute('title')) {
    a.dataset.troddlTitle = a.title;
    a.removeAttribute('title');
  }
  const r = s.latest,
    text = r.text.length > 150 ? r.text.slice(0, 150).trimEnd() + ' …' : r.text;
  card.innerHTML = `<div class="troddl-card-head"><span class="troddl-score ${scoreClass(s.rating)}">${s.rating ?? 'tbd'}</span>
    <span><b>${s.rating == null ? 'Noch kein Troddlrating' : 'Troddlrating'}</b><small>${reviewCount(s.count)}${s.rating == null ? ' · ab 2 Reviews' : ''}</small></span><img src="troddl-icon.png" alt=""></div>
    <q>${esc(text)}</q><small>${esc(r.pen)} · ${r.score}</small>
    <span class="troddl-card-links">${touch() ? `<a href="${esc(a.href)}" target="_blank" rel="noopener">Auf AniList</a>` : ''}<a href="troddl.html#m=${s.mediaId}" target="_blank" rel="noopener">Alle Reviews →</a></span>`;
  card.hidden = false;
  const box = a.getBoundingClientRect(),
    w = card.offsetWidth,
    h = card.offsetHeight;
  const left = Math.max(12, Math.min(box.left, innerWidth - w - 12));
  const top = box.bottom + 6 + h > innerHeight - 8 ? box.top - h - 6 : box.bottom + 6;
  card.style.left = left + 'px';
  card.style.top = Math.max(8, top) + 'px';
}
function over(e) {
  if (touch()) return; // phones: taps decide (see below), not the emulated hover
  const a = e.target.closest?.('#list a[href*="anilist.co/anime/"]');
  if (!a) return;
  clearTimeout(hideTimer);
  clearTimeout(showTimer);
  showTimer = setTimeout(async () => {
    await ensure();
    const s = shows?.get(mediaOf(a));
    if (s && a.isConnected && (a.matches(':hover') || a === document.activeElement)) show(a, s);
  }, 250);
}
function out(e) {
  if (touch()) return;
  const a = e.target.closest?.('#list a[href*="anilist.co/anime/"]');
  if (!a || a.contains(e.relatedTarget)) return;
  clearTimeout(showTimer);
  hideTimer = setTimeout(hide, 200);
}
// phones: no hover, so a tap opens the card first (the reviews are loaded ahead, a tap must decide at once)
const touch = () => matchMedia('(hover: none)').matches;
document.addEventListener(
  'click',
  e => {
    if (!touch()) return;
    const a = e.target.closest?.('#list a[href*="anilist.co/anime/"]');
    if (!a) {
      if (card && !card.hidden && !card.contains(e.target)) hide();
      return;
    }
    if (a === current && card && !card.hidden) return; // second tap: on to AniList
    const s = shows?.get(mediaOf(a));
    if (!s) return;
    e.preventDefault();
    show(a, s);
  },
  true
);
if (touch()) setTimeout(ensure, 1500);
document.addEventListener('mouseover', over);
document.addEventListener('mouseout', out);
document.addEventListener('focusin', over);
document.addEventListener('focusout', out);
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') hide();
});
addEventListener('scroll', hide, { passive: true });
