import { anilist, BLOCKED } from './game-data.mjs';
import { MAL_IDS } from './cover-core.mjs';
import { berlinDay, buildPairs, isRight, shareText } from './score-duel-core.mjs';
const $ = id => document.getElementById(id);
const day = berlinDay(), KEY = 'scoreDuel:' + day;
let pairs = [], picks = [], position = 0;
const message = text => { $('duelStatus').textContent = text; };
const load = () => { try { const p = JSON.parse(localStorage.getItem(KEY) || '[]'); return Array.isArray(p) ? p : []; } catch { return []; } };
const persist = () => { try { localStorage.setItem(KEY, JSON.stringify(picks)); } catch {} };
const right = () => pairs.filter((p, i) => isRight(p, picks[i])).length;

async function start() {
  $('duelRetry').hidden = true;
  message('Serien werden geladen …');
  try {
    // the Guckplan's shows (streams-de.json: AniList IDs); a fixed list of well-known shows if that fails
    const ask = async (filter, ids, page) => (await anilist(`query ($ids: [Int], $page: Int) { Page(page: $page, perPage: 50) { pageInfo { hasNextPage } media(${filter}: $ids, type: ANIME) { id averageScore title { english romaji } coverImage { large extraLarge } } } }`, { ids, page })).Page || {};
    let catalog = [];
    try {
      const streams = await (await fetch('streams-de.json', { cache: 'no-cache' })).json();
      const ids = Object.keys(streams.status || {}).map(Number).filter(Boolean);
      for (let page = 1; ids.length && page <= 4; page++) {
        const part = await ask('id_in', ids, page);
        catalog.push(...(part.media || []));
        if (!part.pageInfo?.hasNextPage) break;
      }
    } catch {}
    if (catalog.filter(m => m.averageScore).length < 20) catalog = (await ask('idMal_in', MAL_IDS, 1)).media || [];
    pairs = buildPairs(catalog, day);
    if (pairs.length < 5) throw new Error('few');
    picks = load().slice(0, pairs.length);
    position = Math.min(picks.length, pairs.length - 1);
    message('');
    if (picks.length >= pairs.length) finish(); else { $('duelPlay').hidden = false; render(); }
  } catch (error) {
    message(error?.message === BLOCKED ? BLOCKED : 'Die Serien konnten nicht geladen werden. Bitte erneut versuchen.');
    $('duelRetry').hidden = false;
    console.warn('Score-Duell:', error);
  }
}
function render() {
  const pair = pairs[position], done = picks.length > position;
  $('duelProgress').textContent = 'Runde ' + (position + 1) + ' von ' + pairs.length;
  $('duelScore').textContent = right() + ' richtig';
  $('duelPair').replaceChildren(...pair.map((show, i) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'duel-pick' + (done ? (isRight(pair, show.id) ? ' right' : show.id === picks[position] ? ' wrong' : '') : '');
    btn.disabled = done;
    const img = Object.assign(document.createElement('img'), { src: show.image, alt: '', width: 200, height: 280, draggable: false });
    const name = Object.assign(document.createElement('span'), { textContent: show.name });
    btn.append(img, name);
    if (done) btn.append(Object.assign(document.createElement('b'), { textContent: show.score + ' %' }));
    else { btn.title = 'Taste ' + (i + 1); btn.addEventListener('click', () => choose(show.id)); }
    return btn;
  }));
  $('duelNext').hidden = !done;
  $('duelNext').textContent = position === pairs.length - 1 ? 'Ergebnis ansehen' : 'Weiter';
  message(done ? (isRight(pair, picks[position]) ? 'Richtig!' : 'Leider nicht.') : '');
}
function choose(id) {
  if (picks.length > position) return;
  picks[position] = id;
  persist();
  render();
}
function next() {
  if (picks.length <= position) return;
  if (position + 1 >= pairs.length) return finish();
  position++;
  render();
}
function finish() {
  $('duelPlay').hidden = true;
  $('duelResult').hidden = false;
  $('duelFinal').textContent = right() + ' / ' + pairs.length + ' richtig';
  $('duelRow').textContent = shareText(pairs, picks, day).split('\n')[1];
  message('Morgen gibt es zehn neue Duelle.');
}
$('duelRetry').addEventListener('click', start);
$('duelNext').addEventListener('click', next);
$('duelShare').addEventListener('click', async () => {
  try { await navigator.clipboard.writeText(shareText(pairs, picks, day)); $('duelShare').textContent = 'Kopiert!'; }
  catch { message('Kopieren nicht möglich.'); }
});
document.addEventListener('keydown', e => {
  if (e.altKey || e.ctrlKey || e.metaKey || $('duelPlay').hidden || e.target.closest('input,textarea,select')) return;
  if (picks.length <= position && (e.key === '1' || e.key === '2')) choose(pairs[position][Number(e.key) - 1].id);
  else if (picks.length > position && e.key === 'Enter') next();
});
start();
