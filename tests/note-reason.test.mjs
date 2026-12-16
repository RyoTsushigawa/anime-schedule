import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
// Pause rows: LiveChart's English timetable notes in a few German words (app.js noteReason)
const src = readFileSync(new URL('../app.js', import.meta.url), 'utf8');
const code = src.slice(src.indexOf('const NOTE_REASONS'), src.indexOf('const reasonHtml'));
const noteReason = new Function('shortDayDate', code + 'return noteReason;')(() => 'Mi, 16. Dez.');
const say = text => noteReason({ text, at: 0 });

test('LiveChart notes become short German reasons', () => {
  assert.equal(say('There will be no episode today, next week, or the following week.'), '3 Wochen keine Folge');
  assert.equal(say('There will be no episode today or next week.'), '2 Wochen keine Folge');
  assert.equal(say('There will be no broadcast today due to sports coverage.'), 'diese Woche keine Folge: Sportübertragung');
  assert.equal(say('There will be no episode today due to unrelated special programming.'), 'diese Woche keine Folge: Sonderprogramm');
  assert.equal(say("Today's broadcast is a winter break special."), 'Sonderprogramm');
  assert.equal(say('Episode 7 is a recap of episodes 1 - 6.'), 'Recap der Folgen 1–6');
  // an unknown reason stays as LiveChart wrote it
  assert.equal(say('Delayed due to a typhoon.'), 'a typhoon');
});
