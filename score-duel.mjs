import { anilist, BLOCKED, blockedTitle } from './game-data.mjs';
import { berlinDay, buildPairs, dayPages, isRight, shareText } from './score-duel-core.mjs';
import { showGameReward } from './game-rewards.mjs';
import { showNextGame } from './next-game.mjs';
const day = berlinDay(),
  KEY = 'scoreDuel:' + day;
let pairs = [],
  picks = [],
  position = 0;
const message = text => {
  $('duelStatus').textContent = text;
  $('duelStatus').title = blockedTitle(text);
};
// The day's pairs are kept with the picks: AniList's popularity order shifts a little during the day.
const load = () => {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || 'null');
    return Array.isArray(s?.pairs) && Array.isArray(s.picks) ? s : null;
  } catch {
    return null;
  }
};
const persist = () => {
  stash.set(KEY, JSON.stringify({ pairs, picks }));
};
const right = () => pairs.filter((p, i) => isRight(p, picks[i])).length;

async function start() {
  $('duelRetry').hidden = true;
  message('Anime werden geladen …');
  try {
    const saved = load();
    if (saved) pairs = saved.pairs;
    else {
      // shortcut: two players on one day can get slightly different pairs if AniList's popularity order shifts between their visits
      const catalog = [];
      for (const page of dayPages(day))
        catalog.push(
          ...((
            await anilist(
              'query ($page: Int) { Page(page: $page, perPage: 50) { media(type: ANIME, sort: POPULARITY_DESC, isAdult: false, format_in: [TV, MOVIE, ONA, OVA]) { id averageScore title { english romaji } coverImage { large extraLarge } } } }',
              { page }
            )
          ).Page?.media || [])
        );
      pairs = buildPairs(catalog, day);
    }
    if (pairs.length < 5) throw new Error('few');
    picks = saved?.picks.slice(0, pairs.length) || [];
    position = Math.min(picks.length, pairs.length - 1);
    message('');
    if (picks.length >= pairs.length) finish();
    else {
      $('duelPlay').hidden = false;
      render();
    }
  } catch (error) {
    message(error?.message === BLOCKED ? BLOCKED : 'Die Anime konnten nicht geladen werden. Bitte nochmal versuchen.');
    $('duelRetry').hidden = false;
    console.warn('Score-Duell:', error);
  }
}
function render() {
  const pair = pairs[position],
    done = picks.length > position;
  $('duelProgress').textContent = 'Runde ' + (position + 1) + ' von ' + pairs.length;
  $('duelScore').textContent = right() + ' richtig';
  $('duelPair').replaceChildren(
    ...pair.map((show, i) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className =
        'duel-pick' + (done ? (isRight(pair, show.id) ? ' right' : show.id === picks[position] ? ' wrong' : '') : '');
      btn.disabled = done;
      const img = Object.assign(document.createElement('img'), {
        src: show.image,
        alt: '',
        width: 200,
        height: 280,
        draggable: false
      });
      const name = Object.assign(document.createElement('span'), { textContent: show.name });
      btn.append(img, name);
      if (done) btn.append(Object.assign(document.createElement('b'), { textContent: show.score + ' %' }));
      else {
        btn.title = 'Taste ' + (i + 1);
        btn.addEventListener('click', () => choose(show.id));
      }
      return btn;
    })
  );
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
function renderReview() {
  const list = $('duelReviewList');
  list.replaceChildren();
  pairs.forEach((pair, i) => {
    const picked = pair.find(show => show.id === picks[i]);
    const winner = pair.reduce((best, show) => (show.score > best.score ? show : best), pair[0]);
    const card = document.createElement('article');
    card.className = 'duel-review-pair';
    const heading = document.createElement('b');
    heading.textContent = 'Runde ' + (i + 1);
    const choices = document.createElement('div');
    choices.className = 'duel-review-choices';
    pair.forEach(show => {
      const item = document.createElement('div');
      item.className =
        'duel-review-choice' + (show.id === picked?.id ? ' picked' : '') + (show.id === winner.id ? ' higher' : '');
      const img = Object.assign(document.createElement('img'), { src: show.image, alt: '', loading: 'lazy' });
      const name = Object.assign(document.createElement('span'), { textContent: show.name });
      const score = Object.assign(document.createElement('b'), { textContent: show.score + ' %' });
      let noteText = '';
      if (show.id === picked?.id) noteText = isRight(pair, picks[i]) ? 'Dein Tipp · richtig' : 'Dein Tipp';
      else if (show.id === winner.id) noteText = 'Höherer Score';
      const note = Object.assign(document.createElement('small'), { textContent: noteText });
      item.append(img, name, score, note);
      choices.append(item);
    });
    card.append(heading, choices);
    list.append(card);
  });
}
function finish() {
  $('duelPlay').hidden = true;
  $('duelResult').hidden = false;
  $('duelFinal').textContent = right() + ' / ' + pairs.length + ' richtig';
  $('duelRow').textContent = shareText(pairs, picks, day).split('\n')[1];
  renderReview();
  message('Morgen gibt es zehn neue Duelle.');
  showGameReward($('duelTaler'), 'duel', { day, score: right() });
  showNextGame($('duelNextGame'), shareText(pairs, picks, day), 'duel');
}
$('duelRetry').addEventListener('click', start);
$('duelNext').addEventListener('click', next);
$('duelShare').addEventListener('click', async () => {
  try {
    if ((await shareOrCopy(shareText(pairs, picks, day))) === 'copied') flashCopied($('duelShare'));
  } catch {
    message('Kopieren nicht möglich.');
  }
});
document.addEventListener('keydown', e => {
  if (e.altKey || e.ctrlKey || e.metaKey || $('duelPlay').hidden || e.target.closest('input,textarea,select')) return;
  if (picks.length <= position && (e.key === '1' || e.key === '2')) choose(pairs[position][Number(e.key) - 1].id);
  else if (picks.length > position && e.key === 'Enter') next();
});
start();
