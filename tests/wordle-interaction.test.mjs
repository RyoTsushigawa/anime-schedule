import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import {
  englishTitleWords,
  titleEntries,
  approvedDailyEntries,
  scoreGuess,
  hardHintError,
  hashWord,
  pickEntry,
  pickFreshEntry,
  pickEndlessEntry,
  ANIME_WORDS,
  characterDay,
  wordleName,
  characterMonth
} from '../games-logic.mjs';
import { showVerdict } from '../result-verdicts.mjs';

const game = readFileSync(new URL('../games.js', import.meta.url), 'utf8').replace(
  /^import .* from '\.\/(?:game-account|games-logic|game-rewards|next-game|result-verdicts)\.mjs';\s*/gm,
  ''
);
const nextGameCode = readFileSync(new URL('../next-game.mjs', import.meta.url), 'utf8')
  .replace(/^import .* from '\.\/(?:game-account|games-logic)\.mjs';\s*/gm, '')
  .replace(/^export /gm, '');
const nextGameModule = `var {nextGame,showNextGame}=(()=>{${nextGameCode}\nreturn {nextGame,showNextGame};})();`;
const html = readFileSync(new URL('../games.html', import.meta.url), 'utf8');
const daily = JSON.parse(readFileSync(new URL('../games-words.json', import.meta.url), 'utf8'));
const characters = JSON.parse(readFileSync(new URL('../games-characters.json', import.meta.url), 'utf8'));
const guesses = JSON.parse(readFileSync(new URL('../games-guesses.json', import.meta.url), 'utf8'));

test('the games overview reports each daily Wordle difficulty independently', async () => {
  const page = await openGame();
  try {
    page.run(`const todayKey=berlinDay();
      save('titleGame:v2:normal:daily:normal:daily:'+todayKey,{guesses:['FIRST'],done:false});
      save('titleGame:v2:hard:daily:hard:daily:'+todayKey,{guesses:['SECOND'],done:true,won:true});
      drawToday();`);
    const card = level => page.window.document.querySelector(`[href="?daily=${level}#board"]`);
    assert.match(card('normal').textContent, /1\/6 Versuche/);
    assert.match(card('hard').textContent, /Gelöst/);
    assert.match(card('extreme').textContent, /Noch offen/);
  } finally {
    page.close();
  }
});

async function openGame({
  mode = 'daily',
  difficulty = 'normal',
  accounts = ['Belly'],
  anilistDown = false,
  endless = null,
  day = '2026-12-15' // no first of the month: that day has its own puzzle
} = {}) {
  const dom = new JSDOM(html, { url: 'https://example.test/games.html', runScripts: 'outside-only' });
  const { window } = dom,
    ctx = dom.getInternalVMContext(),
    requests = [];
  vm.runInContext(
    `Date = class extends Date { constructor(...a) { super(...(a.length ? a : ['${day}T12:00:00Z'])); } };`,
    ctx
  );
  window.localStorage.setItem('titleGameMode', JSON.stringify(mode));
  window.localStorage.setItem('titleGameDifficulty', JSON.stringify(difficulty));
  Object.assign(window, {
    // This VM has its own guest storage. Login and device changes run in game-progress.test.mjs.
    gameRead: (key, fallback = null) => JSON.parse(window.localStorage.getItem(key)) ?? fallback,
    gameWrite: (key, value) => window.localStorage.setItem(key, JSON.stringify(value)),
    ANIME_WORDS,
    characterDay,
    wordleName,
    characterMonth,
    englishTitleWords,
    titleEntries,
    approvedDailyEntries,
    scoreGuess,
    hardHintError,
    hashWord,
    pickEntry,
    pickFreshEntry,
    pickEndlessEntry,
    showGameReward: () => {},
    rewardStatus: () => ''
  });
  window.fetch = async (url, options) => {
    requests.push({ url, options });
    let data;
    if (url === 'games-words.json') data = daily;
    else if (url === 'games-characters.json') data = characters;
    else if (url === 'games-guesses.json') data = guesses;
    else if (url === 'games-endless.json' && endless) data = endless;
    else if (url === 'seasons.json')
      data = JSON.parse(readFileSync(new URL('../seasons.json', import.meta.url), 'utf8'));
    else if (url === 'tabs.json') data = [];
    else if (url === 'config.json') data = {};
    else if (url === 'wrapped-profiles.json')
      data = Object.fromEntries(accounts.map((name, i) => ['Member' + i, [{ name, provider: 'anilist' }]]));
    else if (url === 'https://graphql.anilist.co' && anilistDown)
      throw new TypeError('NetworkError when attempting to fetch resource.');
    else if (url === 'https://graphql.anilist.co')
      data = {
        data: {
          MediaListCollection: {
            lists: [
              {
                entries: [
                  { media: { title: { english: 'Black Clover' } } },
                  { media: { title: { english: 'Dragon Quest' } } },
                  { media: { title: { english: 'Magic Knight' } } }
                ]
              }
            ]
          }
        }
      };
    else throw Error('Unexpected request: ' + url);
    return { ok: true, json: async () => data };
  };
  // Production loads common.js before games.js; keep the harness's public
  // GraphQL mock while exercising the same shared-client interface.
  window.anilist = async (query, variables = {}) => {
    const res = await window.fetch('https://graphql.anilist.co', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query, variables })
    });
    if (!res.ok) throw Object.assign(new Error('AniList HTTP ' + res.status), { status: res.status });
    const result = await res.json();
    if (result.errors?.length) throw new Error(result.errors[0].message);
    return result.data;
  };
  window.showVerdict = showVerdict;
  window.$ = id => window.document.getElementById(id);
  vm.runInContext(nextGameModule + game, ctx, { filename: 'games.js' });
  const ready = async () => {
    for (let i = 0; i < 40; i++) {
      await new Promise(resolve => setTimeout(resolve, 5));
      if (window.document.querySelector('#board .tile')) return;
    }
    throw Error('Wordle board did not load: ' + window.document.querySelector('#gameMsg').textContent);
  };
  await ready();
  return {
    window,
    ctx,
    requests,
    ready,
    run: code => vm.runInContext(code, ctx),
    close: () => window.close()
  };
}

test('an invalid made-up guess never consumes an attempt, then the real answer is accepted', async () => {
  const page = await openGame();
  try {
    const answer = page.run('puzzle.word');
    page.run("typing='Z'.repeat(puzzle.word.length); press('Enter')");
    assert.equal(page.run('state.guesses.length'), 0);
    assert.match(page.window.document.querySelector('#gameMsg').textContent, /echte englische Wörter/);
    page.run("typing=puzzle.word; press('Enter')");
    assert.equal(page.run('state.guesses.length'), 1);
    assert.equal(page.run('state.won'), true);
    assert.equal(page.window.document.querySelector('#gameAnswer b').textContent, answer);
  } finally {
    page.close();
  }
});

test('the physical keyboard still works after clicking an on-screen key', async () => {
  const page = await openGame();
  try {
    const key = page.window.document.querySelector('[data-key="A"]');
    key.click();
    assert.equal(page.run('typing'), 'A');
    assert.notEqual(page.window.document.activeElement, key, 'on-screen button releases keyboard focus');
    page.window.dispatchEvent(new page.window.KeyboardEvent('keydown', { key: 'B', bubbles: true }));
    assert.equal(page.run('typing'), 'AB');
  } finally {
    page.close();
  }
});

test('Endless gets another puzzle after winning and does not change daily stats', async () => {
  const page = await openGame({ mode: 'endless' });
  try {
    assert.equal(page.run('puzzle.number'), 1);
    page.run("typing=puzzle.word; press('Enter')");
    assert.equal(page.window.document.querySelector('#gameNextRound').hidden, false);
    page.window.document.querySelector('#gameNextRound').click();
    await page.ready();
    assert.equal(page.run('puzzle.number'), 2);
    assert.equal(page.run('state.done'), false);
    assert.equal(JSON.parse(page.window.localStorage.getItem('titleGame:v2:normal:endless:index')), 1);
    assert.equal(page.window.localStorage.getItem('titleGameStats:v2:normal:daily'), null);
  } finally {
    page.close();
  }
});

test('Hard Mode draws a title from the public AniList and sends no mutation request', async () => {
  const page = await openGame({ difficulty: 'hard' });
  try {
    assert.ok(['Black Clover', 'Dragon Quest', 'Magic Knight'].includes(page.run('puzzle.title')));
    assert.equal(page.run('puzzle.level'), 'hard');
    assert.ok(page.requests.some(x => x.url === 'wrapped-profiles.json'));
    const gql = page.requests.filter(x => x.url === 'https://graphql.anilist.co');
    assert.ok(gql.length);
    for (const call of gql) {
      const body = JSON.parse(call.options.body);
      assert.match(body.query, /MediaListCollection\(userName:\$user,type:ANIME\)/);
      assert.doesNotMatch(body.query, /mutation/i);
    }
  } finally {
    page.close();
  }
});

test('Hard Mode still gives a puzzle when AniList is unreachable, and says so', async () => {
  const page = await openGame({ difficulty: 'hard', anilistDown: true });
  try {
    assert.ok(page.run('puzzle && puzzle.word'));
    assert.equal(page.run('puzzle.level'), 'hard');
    assert.match(page.window.document.getElementById('gameMsg').textContent, /AniList ist von diesem Browser aus/);
    assert.notEqual(page.window.document.getElementById('gameHint').textContent, 'Nicht verfügbar');
  } finally {
    page.close();
  }
});

test('Hard Wordle offers two progressive hints without consuming guesses', async () => {
  const page = await openGame({ difficulty: 'hard' });
  try {
    const doc = page.window.document;
    const hintArea = doc.querySelector('#gameHardHints');
    const hintButton = doc.querySelector('#gameHintButton');
    const hintText = doc.querySelector('#gameHintText');
    assert.equal(hintArea.hidden, false);
    assert.equal(hintText.textContent, '');
    hintButton.click();
    assert.equal(page.run('state.hints'), 1);
    assert.match(hintText.textContent, /AniList von Belly/);
    assert.doesNotMatch(hintText.textContent, /Buchstabe/);
    assert.equal(page.run('state.guesses.length'), 0);
    hintButton.click();
    assert.equal(page.run('state.hints'), 2);
    const word = page.run('puzzle.word');
    const index = hashWord(page.run('puzzle.id') + ':hint') % word.length;
    assert.match(hintText.textContent, new RegExp('Buchstabe ' + (index + 1) + ' ist ' + word[index]));
    assert.equal(hintButton.hidden, true);
    assert.equal(page.run('state.guesses.length'), 0);
    await page.run('start()');
    assert.equal(page.run('state.hints'), 2);
    assert.equal(hintButton.hidden, true);
    assert.match(hintText.textContent, /Buchstabe/);
    page.run("typing=puzzle.word; press('Enter')");
    assert.equal(hintArea.hidden, true);
    assert.equal(page.run('state.won'), true);
  } finally {
    page.close();
  }
});

test('Normal Wordle never displays the Hard hint controls', async () => {
  const page = await openGame({ difficulty: 'normal' });
  try {
    assert.equal(page.window.document.querySelector('#gameHardHints').hidden, true);
    assert.equal(page.run('state.hints'), 0);
    page.window.document.querySelector('#gameHintButton').click();
    assert.equal(page.run('state.hints'), 0);
    assert.equal(page.window.document.querySelector('#gameHintText').textContent, '');
  } finally {
    page.close();
  }
});

test('Hard and Normal Wordle accept valid English words even when absent from anime titles', async () => {
  const hard = await openGame({ difficulty: 'hard' });
  try {
    const len = hard.run('puzzle.word.length');
    const pool = guesses.words[len].split(' ');
    const word = pool.find(
      w => w !== hard.run('puzzle.word') && !['BLACK', 'CLOVER', 'DRAGON', 'QUEST', 'MAGIC', 'KNIGHT'].includes(w)
    );
    assert.ok(word);
    hard.run(`typing=${JSON.stringify(word)}; press('Enter')`);
    assert.equal(hard.run('state.guesses.length'), 1);
    assert.equal(hard.run('allowed.has("ZZZZZ")'), false);
  } finally {
    hard.close();
  }
  const normal = await openGame();
  try {
    const len = normal.run('puzzle.word.length');
    const word = guesses.words[len]
      .split(' ')
      .find(w => w !== normal.run('puzzle.word') && normal.run(`allowed.has(${JSON.stringify(w)})`));
    assert.ok(word);
    normal.run(`typing=${JSON.stringify(word)}; press('Enter')`);
    assert.equal(normal.run('state.guesses.length'), 1);
    assert.equal(normal.run('allowed.has("ZZZZZ")'), false);
  } finally {
    normal.close();
  }
});

test('the guess list keeps its licence notice and only plain upper-case words', () => {
  assert.match(guesses.license, /Kevin Atkinson/);
  for (const [len, list] of Object.entries(guesses.words))
    for (const w of list.split(' ')) assert.match(w, new RegExp('^[A-Z]{' + len + '}$'));
});

test('Normal accepts a standard dictionary guess not present in anime titles', async () => {
  const page = await openGame({ mode: 'daily', difficulty: 'normal' });
  try {
    const len = page.run('puzzle.word.length');
    const dictionary = guesses.words[len].split(' ');
    assert.ok(dictionary.includes('AGENT') || dictionary.length > 0);
    assert.ok(page.run("allowed.has('AGENT')") || len !== 5);
    // A valid non-answer guess consumes one attempt, not a rejected-input toast.
    const guess = dictionary.find(
      w => page.run('allowed.has(' + JSON.stringify(w) + ')') && w !== page.run('puzzle.word')
    );
    page.run('typing=' + JSON.stringify(guess) + "; press('Enter')");
    assert.equal(page.run('state.guesses.length'), 1);
  } finally {
    page.close();
  }
});

test('Endless Normal draws from the expanded seasonal catalog', async () => {
  const page = await openGame({ mode: 'endless' });
  try {
    const pool = await page.run('normalEntries()');
    assert.ok(pool.pool.length > 50, 'seasonal catalog should contribute enough varied words');
  } finally {
    page.close();
  }
});

test('Hard mode also draws from the AniList Top 500, with its own first hint', async () => {
  const popular = ['MAGIC', 'TITAN', 'DEMON', 'SLAYER', 'GHOST'].map(word => ({
    word,
    title: word + ' Show',
    from: 'Top 500 auf AniList'
  }));
  const page = await openGame({ difficulty: 'hard', mode: 'endless', endless: { words: [], popular } });
  try {
    const pool = new Set([
      'BLACK',
      'CLOVER',
      'DRAGON',
      'QUEST',
      'MAGIC',
      'KNIGHT',
      'TITAN',
      'DEMON',
      'SLAYER',
      'GHOST'
    ]);
    const seen = new Set();
    for (let i = 0; i < 12; i++) {
      seen.add(page.run('puzzle.word'));
      if (popular.some(p => p.word === page.run('puzzle.word') && page.run('puzzle.from') === 'Top 500 auf AniList')) {
        page.run('state.hints=1');
        assert.equal(page.run('hardHintText()'), 'Aus den 500 beliebtesten Anime auf AniList.');
        return;
      }
      page.run("save(currentKey()+':index',roundNumber()+1)");
      await page.run('start()');
    }
    assert.fail('no Top 500 word in 12 rounds: ' + [...seen].join());
  } finally {
    page.close();
  }
});

test('Extrem: words from all anime (unchecked names left out), its own hints, the strict rules', async () => {
  const extreme = [
    ['DRAGON', 'Dragon Ball Super'],
    ['CASTLE', "Howl's Moving Castle"],
    ['KNIGHT', "Knight's & Magic"],
    ['NARUTO', 'Naruto', 0]
  ];
  const page = await openGame({ difficulty: 'extreme', endless: { words: [], popular: [], extreme } });
  try {
    assert.equal(page.run('puzzle.level'), 'extreme');
    assert.ok(['DRAGON', 'CASTLE', 'KNIGHT'].includes(page.run('puzzle.word')), page.run('puzzle.word'));
    assert.equal(
      page.run("extremePool.some(e=>e.word==='NARUTO')"),
      false,
      'a name AniList has not confirmed yet stays out'
    );
    assert.match(page.run("document.getElementById('gameNumber').textContent"), /^Extrem · Titel-Rätsel #/);
    page.run('state.hints=1');
    assert.match(page.run('hardHintText()'), /^Der Titel hat \d Wörter? und beginnt mit „[A-Z]“\.$/);
    page.run('state.hints=2');
    assert.match(page.run('hardHintText()'), /Buchstabe \d ist [A-Z]\./);
    assert.equal(page.run('strict(puzzle.level)'), true);
  } finally {
    page.close();
  }
});

test("Extrem: the word alone isn't solved; picking the right anime is; the wrong one loses", async () => {
  const extreme = [
    ['DRAGON', 'Dragon Ball Super'],
    ['CASTLE', "Howl's Moving Castle"],
    ['KNIGHT', "Knight's & Magic"],
    ['GHOST', 'Ghost in the Shell'],
    ['TITAN', 'Attack on Titan']
  ];
  for (const right of [true, false]) {
    const page = await openGame({
      difficulty: 'extreme',
      mode: 'endless',
      endless: { words: [], popular: [], extreme }
    });
    try {
      page.run("typing=puzzle.word; press('Enter')");
      assert.equal(page.run('state.done'), false, 'not solved by the word alone');
      assert.equal(page.run('state.wordFound'), true);
      const choices = page.run("[...document.querySelectorAll('[data-title-pick]')].map(b=>b.dataset.titlePick)");
      assert.equal(choices.length, 4);
      assert.ok(choices.includes(page.run('puzzle.title')));
      assert.ok(
        choices
          .filter(t => t !== page.run('puzzle.title'))
          .every(
            t =>
              !t
                .toUpperCase()
                .split(/[^A-Z]+/)
                .includes(page.run('puzzle.word'))
          ),
        'no other title has the word'
      );
      page.run("press('A')");
      assert.equal(page.run('typing'), '', 'no more typing once the word is found');
      const pick = right ? page.run('puzzle.title') : choices.find(t => t !== page.run('puzzle.title'));
      page.run(`document.querySelectorAll('[data-title-pick]')[${choices.indexOf(pick)}].click()`);
      assert.equal(page.run('state.done'), true);
      assert.equal(page.run('state.won'), right);
      assert.match(
        page.run("document.getElementById('gameAnswer').textContent"),
        right ? /^Richtig!/ : /^Das Wort stimmte, aber der Anime nicht/
      );
    } finally {
      page.close();
    }
  }
});

test('Extrem: four hints (two letters, then the title with the answer blanked) and "Auflösen", which counts as not solved', async () => {
  const extreme = [
    ['DRAGON', 'Dragon Ball Super'],
    ['CASTLE', "Howl's Moving Castle"],
    ['KNIGHT', "Knight's & Magic"]
  ];
  const page = await openGame({ difficulty: 'extreme', mode: 'endless', endless: { words: [], popular: [], extreme } });
  try {
    const $ = id => page.window.document.getElementById(id);
    for (let i = 1; i <= 4; i++) {
      $('gameHintButton').click();
      assert.equal(page.run('state.hints'), i);
    }
    assert.equal($('gameHintButton').hidden, true, 'no fifth hint');
    const text = $('gameHintText').textContent,
      word = page.run('puzzle.word');
    assert.equal((text.match(/Buchstabe \d ist [A-Z]\./g) || []).length, 2, text);
    const [a, b] = [...text.matchAll(/Buchstabe (\d)/g)].map(m => m[1]);
    assert.notEqual(a, b, 'two different letters');
    assert.match(text, new RegExp('Der Titel: „.*' + '_'.repeat(word.length)));
    assert.doesNotMatch(
      text.replace(/Buchstabe \d ist [A-Z]\./g, ''),
      new RegExp(word, 'i'),
      'the word itself never shows'
    );
    assert.equal(page.run('state.guesses.length'), 0, 'hints cost no guess');
    // Auflösen
    assert.equal($('gameSolveRow').hidden, false);
    page.window.confirm = () => true;
    page.window.askConfirm = async () => true;
    $('gameSolve').click();
    await new Promise(r => setTimeout(r));
    assert.equal(page.run('state.done'), true);
    assert.equal(page.run('state.won'), false);
    assert.match($('gameAnswer').textContent, new RegExp('^Aufgelöst\\. Gesucht war ' + word));
    assert.equal($('gameSolveRow').hidden, true);
  } finally {
    page.close();
  }
});
test('Schwer keeps two hints and has no "Auflösen"', async () => {
  const page = await openGame({ difficulty: 'hard' });
  try {
    const $ = id => page.window.document.getElementById(id);
    $('gameHintButton').click();
    $('gameHintButton').click();
    assert.equal($('gameHintButton').hidden, true);
    assert.equal($('gameSolveRow').hidden, true);
  } finally {
    page.close();
  }
});

test('anime loanwords the English list lacks (TANUKIS, NINJA, SENSEI) count as guesses', async () => {
  const extreme = [
    ['STRIKER', 'Detective Conan: The Eleventh Striker'],
    ['DRAGONS', 'Dragons Rioting']
  ];
  const page = await openGame({ difficulty: 'extreme', mode: 'endless', endless: { words: [], popular: [], extreme } });
  try {
    assert.equal(page.run('puzzle.word.length'), 7);
    assert.equal(page.run("allowed.has('TANUKIS')"), true);
    assert.equal(page.run("allowed.has('SAMURAI')"), true);
    page.run("typing='TANUKIS'; press('Enter')");
    assert.equal(page.run('state.guesses.length'), 1, 'the guess counted');
    assert.equal(page.run("extremePool.some(e=>e.word==='TANUKIS')"), false, 'only an answer where a title has it');
  } finally {
    page.close();
  }
});

test('the next-puzzle link follows what is finished today and redraws on return', async () => {
  const page = await openGame();
  try {
    const link = page.window.document.createElement('a');
    page.window.document.body.append(link);
    page.run(`var testLink=document.body.lastElementChild;showNextGame(testLink);`);
    assert.match(link.textContent, /Zum nächsten Rätsel: Titel-Rätsel/);
    page.run(`const d=berlinDay();
      save('titleGame:v2:normal:daily:normal:daily:'+d,{guesses:['FIRST'],done:true,won:true});
      save('animeCoverQuizV2',{day:d,answers:[1,2,3,4,5],total:5,score:300});`);
    page.window.dispatchEvent(new page.window.Event('focus'));
    assert.match(link.textContent, /Inhalts-Rätsel/);
    assert.equal(link.getAttribute('href'), 'synopsis.html');
    assert.match(page.window.document.querySelector('.games-continue').textContent, /Inhalts-Rätsel/);
    page.run(`const d2=berlinDay();
      save('synopsisPuzzleV1',{day:d2,tries:[1],solved:true,done:true});
      save('animeQuizV1',{day:d2,answers:[1,2,3,4,5],done:true});
      save('scoreDuel:'+d2,{pairs:new Array(10).fill(0),picks:new Array(10).fill(0)});`);
    page.window.dispatchEvent(new page.window.Event('focus'));
    assert.match(link.textContent, /Zur Übersicht/);
    assert.equal(link.getAttribute('href'), 'games.html');
  } finally {
    page.close();
  }
});

test('character lists: valid, distinct names, and an Extrem title never gives its name away', () => {
  const all = ['normal', 'hard', 'extreme'].flatMap(level => characters[level]);
  for (const { word, title } of all) assert.ok(/^[A-Z]{5,8}$/.test(word) && title, word);
  assert.equal(new Set(all.map(e => e.word)).size, all.length);
  for (const name of characters.guesses.split(' ')) assert.match(name, /^[A-Z]{5,8}$/);
  for (const { word, title } of characters.extreme) assert.ok(!title.toUpperCase().includes(word), word);
});

test('every first of the month asks for a main character, without AniList and with a new name each month', async () => {
  const seen = new Set();
  for (const difficulty of ['normal', 'hard', 'extreme'])
    for (const day of ['2027-01-01', '2027-02-01', '2028-01-01']) {
      const page = await openGame({ difficulty, day });
      try {
        const word = page.run('puzzle.word');
        assert.ok(characters[difficulty].some(e => e.word === word));
        seen.add(word);
        const number = { '2027-01-01': 1, '2027-02-01': 2, '2028-01-01': 13 }[day];
        const heading = page.window.document.getElementById('gameNumber').textContent;
        assert.ok(heading.endsWith('Main Character Wordle #' + number), heading);
        assert.match(page.window.document.getElementById('gamesToday').textContent, /Main Character Wordle/);
        assert.ok(!page.requests.some(r => String(r.url).includes('anilist')));
        assert.equal(page.run(`allowed.has(${JSON.stringify(word)})`), true);
      } finally {
        page.close();
      }
    }
  assert.equal(seen.size, 9);
});

test('the day before and after, and endless rounds on the first, stay the Titel-Rätsel', async () => {
  for (const [day, mode] of [
    ['2027-01-31', 'daily'],
    ['2027-02-02', 'daily'],
    ['2027-02-01', 'endless']
  ]) {
    const page = await openGame({ day, mode });
    try {
      assert.equal(page.run('puzzle.character'), false);
      assert.match(page.window.document.getElementById('gameDifficulty').textContent, /Guckplan/);
      assert.ok(!page.requests.some(r => r.url === 'games-characters.json'));
    } finally {
      page.close();
    }
  }
});

test('Main Character Wordle: hints hide the name, Extrem asks for the anime, the result says so', async () => {
  const hard = await openGame({ difficulty: 'hard', day: '2027-02-01' });
  try {
    hard.run("puzzle.title='The Melancholy of Haruhi Suzumiya'; puzzle.word='HARUHI'; state.hints=1");
    assert.equal(hard.run('hardHintText()'), 'Aus „The Melancholy of ______ Suzumiya“.');
  } finally {
    hard.close();
  }
  const page = await openGame({ difficulty: 'extreme', day: '2027-02-01' });
  try {
    page.run("typing=puzzle.word; press('Enter')");
    const choices = page.run("[...document.querySelectorAll('[data-title-pick]')].map(b=>b.dataset.titlePick)");
    assert.equal(choices.length, 4);
    assert.ok(choices.every(t => characters.extreme.some(e => e.title === t)));
    page.run("[...document.querySelectorAll('[data-title-pick]')].find(b=>b.dataset.titlePick===puzzle.title).click()");
    assert.equal(page.run('state.won'), true);
    assert.match(page.run('shareText()'), /^Main Character Wordle Extrem #2 · 1\/6 · Anime ✓/);
  } finally {
    page.close();
  }
});
