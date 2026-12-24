import { gameRead, gameWrite } from './game-account.mjs';
import { MAL_IDS, BLUR, WORTH, berlinDay, buildRounds, scoreAnswers } from './cover-core.mjs';
import { anilist, BLOCKED, blockedTitle } from './game-data.mjs';
import { showGameReward } from './game-rewards.mjs';
import { showNextGame } from './next-game.mjs';
import { showVerdict } from './result-verdicts.mjs';

const storeKey = 'animeCoverQuizV2'; // V2: the shows come from the Guckplan
let rounds = [],
  answers = [],
  helps = [], // per cover: how often it was made sharper
  position = 0,
  revealed = false;
const day = berlinDay();
let practice = false,
  practiceSeed = '';
const newPracticeSeed = () => 'practice:' + Date.now() + ':' + Math.random().toString(36).slice(2);
function message(text) {
  $('coverStatus').textContent = text;
  $('coverStatus').title = blockedTitle(text);
}
function persist() {
  if (practice) return;
  // score, right answers and total too, for the overview on the Spiele page
  try {
    gameWrite(storeKey, {
      day,
      rounds,
      answers,
      helps,
      score: scoreAnswers(rounds, answers, helps),
      right: correct(),
      total: rounds.length
    });
  } catch {}
}
const correct = () => answers.filter((id, i) => id === rounds[i]?.target.id).length;
function loadAnswers() {
  try {
    const saved = gameRead(storeKey);
    if (saved?.day !== day || !Array.isArray(saved.answers)) return [];
    helps = Array.isArray(saved.helps) ? saved.helps.map(n => (n === 1 || n === 2 ? n : 0)) : [];
    return saved.answers.slice(0, rounds.length);
  } catch {
    return [];
  }
}
function imageReady(image) {
  return new Promise(resolve => {
    const probe = new Image();
    probe.onload = () => resolve(true);
    probe.onerror = () => resolve(false);
    probe.src = image;
  });
}
async function start() {
  $('coverRetry').hidden = true;
  $('coverPlay').hidden = true;
  $('coverResult').hidden = true;
  $('coverAgain').hidden = !practice;
  $('coverReward').hidden = true;
  // W26: one switch, Tagesrunde | Üben, like the Plan's segmented controls
  $('coverModeLabel').setAttribute('aria-pressed', String(!practice));
  $('coverMode').setAttribute('aria-pressed', String(practice));
  message('Cover werden geladen …');
  try {
    const prior = practice ? null : gameRead(storeKey);
    if (prior?.day === day && prior.rounds) {
      rounds = prior.rounds;
    } else {
      // the shows from your Guckplan (streams-de.json: AniList IDs); the fixed list if there are too few
      const ask = async (filter, ids, page) =>
        (
          await anilist(
            `query ($ids: [Int], $page: Int) { Page(page: $page, perPage: 50) { pageInfo { hasNextPage } media(${filter}: $ids, type: ANIME) { idMal title { english romaji } season seasonYear coverImage { large extraLarge } } } }`,
            { ids, page }
          )
        ).Page || {};
      let catalog = [];
      try {
        const streams = await (await fetch('streams-de.json', { cache: 'no-cache' })).json();
        const ids = Object.keys(streams.status || {})
          .map(Number)
          .filter(Boolean);
        for (let page = 1; ids.length && page <= 3; page++) {
          const part = await ask('id_in', ids, page);
          catalog.push(...(part.media || []));
          if (!part.pageInfo?.hasNextPage) break;
        }
      } catch {}
      if (catalog.filter(m => m.idMal).length < 8) catalog = (await ask('idMal_in', MAL_IDS, 1)).media || [];
      const available = await Promise.all(
        catalog.map(async item =>
          (await imageReady(item.coverImage?.extraLarge || item.coverImage?.large)) ? item : null
        )
      );
      rounds = buildRounds(available.filter(Boolean), practice ? practiceSeed : day);
    }
    if (rounds.length < 5) throw new Error('Zu wenige Anime-Cover erreichbar.');
    helps = [];
    answers = practice ? [] : loadAnswers();
    position = Math.min(answers.length, rounds.length - 1);
    revealed = answers.length > position;
    $('coverPlay').hidden = false;
    message('');
    if (answers.length >= rounds.length) finish();
    else render();
  } catch (error) {
    message(
      error?.message === BLOCKED
        ? BLOCKED
        : /zu viele/.test(error?.message)
          ? error.message
          : 'Die Cover konnten nicht geladen werden. Bitte nochmal versuchen.'
    );
    $('coverRetry').hidden = false;
    console.warn('Anime Cover Quiz:', error);
  }
}
function render() {
  // Reveal the final cover before showing the score, just like earlier rounds.
  if (answers.length >= rounds.length && !revealed) return finish();
  const round = rounds[position];
  $('coverProgress').textContent = 'Cover ' + (position + 1) + ' von ' + rounds.length;
  $('coverScore').textContent = scoreAnswers(rounds, answers, helps) + ' Punkte';
  $('coverArt').src = round.target.image;
  $('coverArt').alt = revealed ? 'Anime-Cover: ' + round.target.name : 'Verpixeltes Anime-Cover zum Erraten';
  $('coverArt').classList.toggle('revealed', revealed);
  const help = helps[position] || 0;
  $('coverArt').style.filter = revealed ? 'none' : `blur(${BLUR[help]}px)`;
  $('coverSharper').hidden = revealed || help >= WORTH.length - 1;
  $('coverSharper').textContent = `Etwas schärfer (noch ${WORTH[help + 1]} Punkte)`;
  $('coverReveal').hidden = !revealed;
  if (revealed) {
    const season =
      { WINTER: 'Winter', SPRING: 'Frühling', SUMMER: 'Sommer', FALL: 'Herbst' }[round.target.season] || '';
    $('coverReveal').textContent =
      'Gesucht: ' + round.target.name + (season && round.target.year ? ' · ' + season + ' ' + round.target.year : '');
  }
  $('coverChoices').replaceChildren();
  round.options.forEach((choice, i) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'cover-choice';
    btn.textContent = i + 1 + '. ' + choice.name;
    if (revealed) {
      btn.disabled = true;
      if (choice.id === round.target.id) btn.classList.add('right');
      else if (choice.id === answers[position]) btn.classList.add('wrong');
    } else {
      btn.addEventListener('click', () => choose(choice.id));
    }
    $('coverChoices').append(btn);
  });
  $('coverNext').hidden = !revealed;
  if (revealed) {
    const won = answers[position] === round.target.id;
    message(won ? (practice ? 'Richtig!' : `Richtig! +${WORTH[help]} Punkte`) : 'Auflösung: siehe oben.');
    $('coverNext').textContent = position === rounds.length - 1 ? 'Ergebnis ansehen' : 'Nächstes Cover';
  } else message('Welcher Anime ist das?');
}
function choose(id) {
  if (revealed || !rounds[position]) return;
  answers[position] = id;
  revealed = true;
  persist();
  render();
}
function sharper() {
  if (revealed || (helps[position] || 0) >= WORTH.length - 1) return;
  helps = rounds.map((_, i) => (helps[i] || 0) + (i === position ? 1 : 0));
  persist();
  render();
}
function next() {
  if (!revealed) return;
  if (position + 1 >= rounds.length) return finish();
  position++;
  revealed = answers.length > position;
  render();
}
function finish() {
  $('coverPlay').hidden = true;
  $('coverResult').hidden = false;
  $('coverResultTitle').textContent = practice ? 'Übungsrunde geschafft' : 'Geschafft!';
  $('coverAgain').hidden = !practice;
  const right = correct();
  $('coverFinal').textContent = right + ' / ' + rounds.length + ' richtig';
  $('coverFinalScore').textContent = scoreAnswers(rounds, answers, helps) + ' Punkte';
  showVerdict($('coverFinalScore'), right / rounds.length, (practice ? practiceSeed : day) + ':cover');
  if (practice) $('coverReward').hidden = true;
  else showGameReward($('coverReward'), 'cover', { day, score: right });
  showNextGame($('coverNextGame'), practice ? '' : shareText(), 'cover');
  message(practice ? 'Übung beendet. Tageswertung und Taler bleiben unverändert.' : 'Morgen gibt es fünf neue Cover.');
}
function shareText() {
  return (
    'Cover-Rätsel · ' +
    (practice ? 'Übung' : day) +
    '\n' +
    scoreAnswers(rounds, answers, helps) +
    ' / ' +
    rounds.length * 100 +
    ' Punkte\n' +
    answers.map((id, i) => (id !== rounds[i]?.target.id ? '⬛' : helps[i] ? '🟨' : '🟩')).join('') +
    '\n' +
    location.origin +
    location.pathname
  );
}
async function share() {
  const result = shareText();
  try {
    if ((await shareOrCopy(result)) === 'copied') flashCopied($('coverShare'));
  } catch {
    message('Teilen nicht möglich.');
  }
}
const pickMode = want => {
  if (practice === want) return;
  practice = want;
  practiceSeed = practice ? newPracticeSeed() : '';
  start();
};
$('coverModeLabel').addEventListener('click', () => pickMode(false));
$('coverMode').addEventListener('click', () => {
  if (practice) return;
  practice = true;
  practiceSeed = practice ? newPracticeSeed() : '';
  start();
});
$('coverAgain').addEventListener('click', () => {
  practiceSeed = newPracticeSeed();
  start();
});
$('coverRetry').addEventListener('click', start);
$('coverNext').addEventListener('click', next);
$('coverSharper').addEventListener('click', sharper);
$('coverShare').addEventListener('click', share);
document.addEventListener('keydown', e => {
  if (e.altKey || e.ctrlKey || e.metaKey || e.target.closest('input,textarea,select')) return;
  if (!revealed && /^[1-4]$/.test(e.key) && !$('coverPlay').hidden) {
    choose(rounds[position].options[Number(e.key) - 1].id);
  } else if (revealed && e.key === 'Enter') next();
});
start();
