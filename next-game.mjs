// The next of today's five puzzles that is not finished yet, read from what each game keeps in this browser.
// Shared by the Spiele overview and the end screen of every game ("Zum nächsten Rätsel").
const read = key => {
  try {
    return JSON.parse(localStorage.getItem(key));
  } catch {
    return null;
  }
};
const berlinDay = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin' }).format(new Date());

export function nextGame() {
  const today = berlinDay();
  const wordle = ['normal', 'hard', 'extreme'].map(level => [
    level,
    read(`titleGame:v2:${level}:daily:${level}:daily:${today}`)
  ]);
  const playing = wordle.find(([, g]) => g?.guesses?.length && !g.done);
  const cover = read('animeCoverQuizV2'),
    syn = read('synopsisPuzzleV1'),
    quiz = read('animeQuizV1'),
    duel = read('scoreDuel:' + today);
  const duelPicks = Array.isArray(duel?.picks) ? duel.picks.length : 0;
  const games = [
    playing
      ? {
          href: `games.html?daily=${playing[0]}#board`,
          label: 'Titel-Rätsel',
          resume: true,
          detail: `${playing[1].guesses.length}/6 Versuche`
        }
      : !wordle.some(([, g]) => g?.done) && { href: 'games.html?daily=normal#board', label: 'Titel-Rätsel' },
    !(cover?.day === today && cover.answers?.length >= (Number(cover.total) || 5)) && {
      href: 'cover-game.html',
      label: 'Cover-Rätsel',
      resume: cover?.day === today && !!cover.answers?.length
    },
    !(syn?.day === today && syn.done === true) && {
      href: 'synopsis.html',
      label: 'Inhalts-Rätsel',
      resume: syn?.day === today && !!syn.tries?.length
    },
    !(quiz?.day === today && quiz.done === true) && {
      href: 'trivia.html',
      label: 'Anime-Quiz',
      resume: quiz?.day === today && !!quiz.answers?.length
    },
    !(duelPicks >= (duel?.pairs?.length || 10)) && {
      href: 'score-duel.html',
      label: 'Score-Duell',
      resume: !!duelPicks
    }
  ];
  return games.find(Boolean) || null;
}

// Fills a link with the next puzzle (or the way back to the overview) and keeps it current:
// coming back to the tab, or another tab finishing a game, redraws it without a manual reload.
// Q34: each finished daily game leaves its result text here (share, game), so after the last one all of today's
// results can be copied at once for Discord
const SHARES = 'dailyShares';
const ORDER = ['wordle-normal', 'wordle-hard', 'wordle-extreme', 'cover', 'synopsis', 'quiz', 'duel'];
export function todaysResults() {
  const saved = read(SHARES);
  if (saved?.day !== berlinDay()) return '';
  return ORDER.map(game => saved.texts?.[game])
    .filter(Boolean)
    .join('\n\n');
}
export function showNextGame(link, share = '', game = '') {
  if (share && game) {
    const saved = read(SHARES),
      day = berlinDay();
    const texts = saved?.day === day ? saved.texts || {} : {};
    try {
      localStorage.setItem(SHARES, JSON.stringify({ day, texts: { ...texts, [game]: share } }));
    } catch {}
  }
  const draw = () => {
    const next = nextGame();
    link.href = next ? next.href : 'games.html';
    link.textContent = next ? `Zum nächsten Rätsel: ${next.label} →` : 'Alle fünf gespielt ✓ · Zur Übersicht';
    link.hidden = false;
    let copy = link.nextElementSibling?.matches('.next-game-copy') ? link.nextElementSibling : null;
    if (!next && todaysResults() && !copy) {
      copy = Object.assign(document.createElement('button'), {
        type: 'button',
        className: 'pill next-game-copy',
        textContent: 'Alle Ergebnisse kopieren'
      });
      copy.onclick = async () => {
        try {
          await navigator.clipboard.writeText(todaysResults());
          if (typeof flashCopied === 'function') flashCopied(copy);
        } catch {}
      };
      link.after(copy);
    }
    if (copy) copy.hidden = !!next || !todaysResults();
  };
  draw();
  if (link.dataset.live) return;
  link.dataset.live = '1';
  for (const event of ['pageshow', 'focus', 'storage']) addEventListener(event, draw);
}
