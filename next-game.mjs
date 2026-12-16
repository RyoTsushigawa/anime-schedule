// The next of today's five puzzles that is not finished yet, read from what each game keeps in this browser.
// Shared by the Spiele overview and the end screen of every game ("Zum nächsten Rätsel").
const read = key => { try { return JSON.parse(localStorage.getItem(key)); } catch { return null; } };
const berlinDay = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin' }).format(new Date());

export function nextGame() {
  const today = berlinDay();
  const wordle = ['normal', 'hard', 'extreme'].map(level => [level, read(`titleGame:v2:${level}:daily:${level}:daily:${today}`)]);
  const playing = wordle.find(([, g]) => g?.guesses?.length && !g.done);
  const cover = read('animeCoverQuizV2'), syn = read('synopsisPuzzleV1'), quiz = read('animeQuizV1'), duel = read('scoreDuel:' + today);
  const duelPicks = Array.isArray(duel?.picks) ? duel.picks.length : 0;
  const games = [
    playing ? { href: `games.html?daily=${playing[0]}#board`, label: 'Titel-Rätsel', resume: true, detail: `${playing[1].guesses.length}/6 Versuche` }
      : !wordle.some(([, g]) => g?.done) && { href: 'games.html?daily=normal#board', label: 'Titel-Rätsel' },
    !(cover?.day === today && cover.answers?.length >= (Number(cover.total) || 5)) && { href: 'cover-game.html', label: 'Cover-Rätsel', resume: cover?.day === today && !!cover.answers?.length },
    !(syn?.day === today && syn.done === true) && { href: 'synopsis.html', label: 'Inhalts-Rätsel', resume: syn?.day === today && !!syn.tries?.length },
    !(quiz?.day === today && quiz.done === true) && { href: 'trivia.html', label: 'Anime-Quiz', resume: quiz?.day === today && !!quiz.answers?.length },
    !(duelPicks >= (duel?.pairs?.length || 10)) && { href: 'score-duel.html', label: 'Score-Duell', resume: !!duelPicks },
  ];
  return games.find(Boolean) || null;
}

// Fills a link with the next puzzle (or the way back to the overview) and keeps it current:
// coming back to the tab, or another tab finishing a game, redraws it without a manual reload.
export function showNextGame(link) {
  const draw = () => {
    const next = nextGame();
    link.href = next ? next.href : 'games.html';
    link.textContent = next ? `Zum nächsten Rätsel: ${next.label} →` : 'Alle fünf gespielt ✓ · Zur Übersicht';
    link.hidden = false;
  };
  draw();
  if (link.dataset.live) return;
  link.dataset.live = '1';
  for (const event of ['pageshow', 'focus', 'storage']) addEventListener(event, draw);
}
