// "Wer hat das bewertet?" in the Anime-Quiz (trivia-core.mjs): the anime at least four of the group scored on AniList,
// with each person's score (quiz-scores.json). From the public lists of the accounts in wrapped-profiles.json, read
// without a login, so a private list or entry never gets in. Never from Troddl: its reviews are pseudonymous.
// Once a week is enough, and the daily round then rarely changes during a day.
//   node tools/quiz-scores.mjs          when the file is a week old
//   node tools/quiz-scores.mjs --force  now
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { anilist } from './boerse-prices.mjs';
import { ACCOUNT_PERSON } from '../profil-core.mjs';
import { RATED_BY } from '../trivia-core.mjs';

const path = file => fileURLToPath(new URL('../' + file, import.meta.url));
const MAX = 400; // the most widely scored ones, so the page stays light
const QUERY = `query ($user: String) { MediaListCollection(userName: $user, type: ANIME) { lists { entries { score(format: POINT_100)
  media { id isAdult title { romaji english } coverImage { large } } } } } }`;

// lists: [{ person, entries }] → [{ id, title, cover, scores: { person: 1–100 } }]
export function ratedByGroup(lists) {
  const shows = new Map();
  for (const { person, entries } of lists) for (const { score, media: m } of entries) {
    const title = m?.title?.english || m?.title?.romaji;
    if (!(score > 0) || !title || m.isAdult) continue;
    if (!shows.has(m.id)) shows.set(m.id, { id: m.id, title, cover: m.coverImage?.large || '', scores: {} });
    shows.get(m.id).scores[person] = score;
  }
  const count = s => Object.keys(s.scores).length;
  return [...shows.values()].filter(s => count(s) >= RATED_BY).sort((a, b) => count(b) - count(a) || a.id - b.id).slice(0, MAX);
}
async function main() {
  const old = JSON.parse(await readFile(path('quiz-scores.json'), 'utf8'));
  if (!process.argv.includes('--force') && Date.now() - Date.parse(old.updated) < 6.5 * 864e5) return console.log('Noten fürs Quiz: noch aktuell.');
  const profiles = JSON.parse(await readFile(path('wrapped-profiles.json'), 'utf8')), lists = [];
  for (const [column, accounts] of Object.entries(profiles)) for (const { provider, name } of accounts) {
    if (provider !== 'anilist') continue;
    const person = ACCOUNT_PERSON['anilist:' + name.toLowerCase()] || column;
    try {
      const data = await anilist(QUERY, { user: name });
      lists.push({ person, entries: data.MediaListCollection.lists.flatMap(l => l.entries) });
    } catch (e) {
      // a private or renamed account is left out; anything else ends the run and the file stays as it was
      if (!/AniList 40[34]|private/i.test(e.message)) throw e;
      console.log(`${name}: ${e.message}`);
    }
  }
  const items = ratedByGroup(lists);
  console.log(`Noten fürs Quiz: ${lists.length} Listen, ${items.length} Anime mit mindestens ${RATED_BY} Noten.`);
  if (!items.length) throw new Error('keine gemeinsamen Noten, die Datei bleibt');
  await writeFile(path('quiz-scores.json'), JSON.stringify({ about: 'Written by tools/quiz-scores.mjs, read by the Anime-Quiz', updated: new Date().toISOString(), items }) + '\n');
}
if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
