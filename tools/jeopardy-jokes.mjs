// The written Jeopardy categories in jeopardy-jokes.json, once a season for the shows the group watched. Packed per season
// (base64), so nobody who wants to play reads the answers in passing.
//   node tools/jeopardy-jokes.mjs fall-2026            shows the season's categories (spoilers!)
//   node tools/jeopardy-jokes.mjs fall-2026 file.json  puts them in: [{ name, kind, how, clues: [[title, question, { why, fake }], … seven] }]
// title: as in the Guckplan (chronicle-lite.json), the easiest clue first, the last one for 1,000 points, each show once a
// category; kind: e.g. amt, brief, dialog, a board takes different ones; how: the category in one sentence;
// why: for the answer, [words of the question, why they fit]; fake (optional): a fake-out before the question. How to write them: docs/JEOPARDY_WITZE.md
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { readJokes } from '../jeopardy-year.mjs';

const path = fileURLToPath(new URL('../jeopardy-jokes.json', import.meta.url)),
  data = JSON.parse(await readFile(path, 'utf8')),
  [season, file] = process.argv.slice(2);
if (file) {
  const list = JSON.parse(await readFile(file, 'utf8'));
  data.seasons[season] = Buffer.from(JSON.stringify(list)).toString('base64');
  await writeFile(path, JSON.stringify(data, null, 1) + '\n');
} else if (data.seasons[season]) console.log(JSON.stringify(readJokes(data.seasons[season]), null, 1));
else console.log(`Nichts für ${season}. Vorhanden: ${Object.keys(data.seasons).join(', ')}`);
