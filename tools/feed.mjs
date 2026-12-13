// feed.xml: the running plans' title list as RSS (for a friend's media server), one item per show, no votes.
//   node tools/feed.mjs      (after tools/chronicle-archive.mjs, in the Morgenlauf)
import { readFile, writeFile, readdir } from 'node:fs/promises';

const SITE = 'https://ryotsushigawa.github.io/anime-schedule/';
const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function feed(seasons) {
  const items = seasons.filter(s => s.status === 'laufend' && s.catalog?.shows?.length).flatMap(s => s.catalog.shows.map(show =>
    `<item><title>${esc(show.title)}</title>${show.alt ? `<description>${esc(show.alt)}</description>` : ''}<category>${esc(s.name)}</category>` +
    `<guid isPermaLink="false">${esc(s.key + ':' + show.title)}</guid>${show.start ? `<pubDate>${new Date(show.start + 'T12:00:00Z').toUTCString()}</pubDate>` : ''}</item>`));
  return `<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0"><channel><title>Simulcast-Plan</title><link>${SITE}</link>` +
    `<description>Alle Titel der laufenden Guckpläne</description>\n${items.join('\n')}\n</channel></rss>\n`;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const files = (await readdir('chronicle')).filter(f => f.endsWith('.json'));
  const seasons = await Promise.all(files.map(async f => JSON.parse(await readFile('chronicle/' + f, 'utf8'))));
  await writeFile('feed.xml', feed(seasons.sort((a, b) => a.start.localeCompare(b.start))));
}
