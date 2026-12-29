'use strict';
// Season Club, part 1 of 2: the seasons, the questions, which shows count, the team score and the bet rules,
// without the page; season-club.js (loaded after it) holds the page. Both share one global scope.
const seasons = { winter: 'Winter', spring: 'Frühling', summer: 'Sommer', fall: 'Herbst' };
const months = { winter: 0, spring: 3, summer: 6, fall: 9 };
const questions = [
  ['favorite', 'Wer wird euer Liebling?', 'Tippe auf den zukünftigen Season-Favoriten.'],
  ['surprise', 'Die große Überraschung', 'Welcher Anime wird besser als erwartet?'],
  ['disappointment', 'Die Enttäuschung', 'Welcher Hype hält am Ende nicht stand?'],
  ['underdog', 'Geheimtipp', 'Welchen Anime werden andere übersehen?']
];
const sequelTitle = title =>
  /(?:\b(?:season|staffel|part|cour|saison)\s*(?:[2-9]|1[0-9])\b|\b(?:[2-9](?:nd|rd|th)?|1[0-9](?:th)?)\s*(?:season|part|cour)\b|\b(?:second|third|fourth|fifth)\s+season\b|\b(?:II|III|IV|V)\s*$)/i.test(
    String(title || '')
  );
const idOf = x => Number(String(x.cover || '').match(/\/cover\/(?:small|medium|large)\/bx?(\d+)-/)?.[1]) || 0;
const cover = x => (/^https:\/\/s4\.anilist\.co\//.test(x?.cover || '') ? x.cover : '');
const label = x => x?.english || x?.romaji || 'Unbekannt';
function yearSeason(key) {
  const [s, y] = key.split('-');
  return seasons[s] + ' ' + y;
}
function seasonStart(key) {
  const [s, y] = key.split('-');
  return Date.UTC(Number(y), months[s], 1);
}
function seasonEnd(key) {
  const [s, y] = key.split('-');
  return Date.UTC(Number(y), months[s] + 3, 1);
}
function countdown(key, kind, now = Date.now()) {
  const start = seasonStart(key),
    end = seasonEnd(key);
  if (now >= end)
    return kind === 'jar'
      ? '✦ Die Jar ist geöffnet – eure Vorhersagen sind sichtbar!'
      : 'Die Season ist abgeschlossen · endgültiger Punktestand hängt von den AniList-Wertungen ab.';
  if (now >= start)
    return kind === 'jar'
      ? 'Versiegelt bis zum Ende der Season.'
      : 'Draft geschlossen · echte AniList-Wertungen laufen ein.';
  return (
    '✦ Einsendeschluss vor Season-Start: ' +
    new Date(start).toLocaleDateString('de-DE', { timeZone: 'UTC', day: 'numeric', month: 'short', year: 'numeric' })
  );
}
// a show only counts as started before the season when that is certain: LiveChart's precision 2 is just the month
// ("December 2026" is stored as 1 December, so the end of the month counts), 1 only the year or season
const startedBefore = (item, limit) => {
  const p = Number(item?.premiere) * 1000,
    precision = Number(item?.precision);
  if (!(p > 0) || precision === 1) return false;
  if (precision === 2) {
    const d = new Date(p + 12 * 3600000);
    return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1) <= limit;
  }
  return p < limit;
};
// the shows of a season that count: leftovers from the season before (second cours, shows that started in the
// autumn) and shows that surely started more than two weeks early don't; sequels by title or AniList are marked
function clubEntries(catalog, key, sequelIds = {}) {
  const [name, year] = key.split('-'),
    order = ['winter', 'spring', 'summer', 'fall'],
    i = order.indexOf(name);
  const before = new Set(
    (catalog[i ? order[i - 1] + '-' + year : 'fall-' + (Number(year) - 1)] || []).map(idOf).filter(Boolean)
  );
  const early = seasonStart(key) - 14 * 86400000;
  let entries = (catalog[key] || [])
    .map(x => ({ ...x, id: idOf(x) }))
    .filter(x => x.id && !before.has(x.id) && !startedBefore(x, early));
  entries = [...new Map(entries.map(x => [x.id, x])).values()].sort((a, b) => label(a).localeCompare(label(b), 'de'));
  const sequels = [
    ...entries.filter(x => sequelTitle(x.english) || sequelTitle(x.romaji)).map(x => x.id),
    ...(sequelIds[key] || [])
  ];
  return { entries, sequels };
}
// a draft team's score: the average AniList score of its picks that have one (0 when none has)
function teamScore(ids, scores) {
  const values = ids.map(id => scores.get(id)).filter(x => x > 0);
  return { count: values.length, avg: values.length ? values.reduce((a, b) => a + b, 0) / values.length : 0 };
}
// The targets and odds are the Börse's (boerse-core.mjs BET_TARGET_OPTIONS; a test keeps them equal).
const BET_TARGETS = [
  ['over', 70, 1.6],
  ['over', 75, 1.9],
  ['over', 80, 2.6],
  ['over', 85, 4],
  ['under', 75, 1.6],
  ['under', 70, 1.8],
  ['under', 65, 2.2],
  ['under', 60, 3.4]
];
const BET_LIMITS = { end: 200, early: 50 },
  BET_MIN = 10,
  BET_SHOWS = 3;
const taler = n => (Math.round(Number(n) * 100) / 100).toLocaleString('de-DE', { maximumFractionDigits: 2 });
const targetLabel = (kind, target) => (kind === 'over' ? 'Mindestens ' : 'Unter ') + target + ' %';
function betShowsOf(list) {
  const seen = new Map();
  for (const x of list || []) {
    if (x.short) continue;
    const title = String(x.english || x.romaji || '').trim(),
      id = idOf(x);
    if (title && !seen.has(title)) seen.set(title, { title, id });
  }
  return [...seen.values()].sort((a, b) => a.title.localeCompare(b.title, 'de'));
}
