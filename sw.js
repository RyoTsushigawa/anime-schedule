// Service worker for the home screen app. The page itself opens from the saved copy, so it appears right
// away, and is refreshed in the background for the next visit. A published version with a new CACHE name
// is fetched as a whole and offers "Reload" (app.js). Data files still come fresh, with the saved copy
// standing in when the network is slow or down. AniList, Google and LiveChart requests aren't touched:
// the page keeps its own copies.
const CACHE = 'schedule-v787';
const FILES = ['./', 'index.html', 'identity.js', 'member-mappings.js', 'return-links.js', 'notify-core.js', 'announcements.js', 'snow.js', 'profil.html', 'profil.css', 'shop.html', 'tarot.html', 'season-preview.html', 'season-preview.css', 'season-preview.js', 'season-trailers.json', 'services/crunchyroll.svg', 'services/netflix.svg', 'services/prime-video.svg', 'services/disney.svg', 'services/adn.svg', 'services/youtube.svg', 'services/akiba.svg', 'services/hidive.svg', 'services/aniworld.png', 'services/subsplease.png', 'services/nyaa.png', 'services/0neko.ico', 'icons.svg', 'style.css', 'fonts/barlow-400.woff2', 'fonts/barlow-500.woff2', 'fonts/barlow-600.woff2', 'fonts/barlow-700.woff2', 'fonts/barlow-condensed-600.woff2', 'flosse.png', 'welle.svg', 'meer.svg', 'chevron.svg', 'plan.css', 'frame-guard.js', 'early.js', 'tool-theme.js', 'common.js', 'mal.js', 'app.js', 'app-season.js', 'app-local.js', 'app-accounts.js', 'app-progress.js', 'app-catchup.js', 'app-moves.js', 'app-movedialog.js', 'app-split.js', 'app-discord.js', 'app-absence.js', 'app-dayedit.js', 'app-addshow.js', 'app-start.js', 'app-views.js', 'local-export.mjs', 'drag-moves.js', 'health-core.js', 'app-health.js', 'troddl-hover.mjs', 'streams-de.json', 'fallback-links.json', 'config.json', 'nicknames.json', 'manifest.webmanifest', 'icon-72.png'];

// GitHub Pages once served style.css, plan.css and early.js as empty 200s after a deploy: an empty answer is never
// saved, and a saved copy stands in for it, so one bad deploy can't stick in the offline copy
const empty = async response => response.ok && (await response.clone().blob()).size === 0;

self.addEventListener('install', event => {
  // 'reload' skips the browser's HTTP cache, so the offline copy is this version and not the one
  // before; each file on its own, so one that fails doesn't leave the app without any offline copy.
  event.waitUntil(caches.open(CACHE).then(cache =>
    Promise.all(FILES.map(f => fetch(new Request(f, { cache: 'reload' }))
      .then(async response => { if (response.ok && !(await empty(response))) await cache.put(f, response); }).catch(() => {})))));
  self.skipWaiting();
});

self.addEventListener('activate', event => {
  event.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => /^schedule-v\d+$/.test(k) && k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

const SLOW_NETWORK_MS = 1500;
// A tool page with no saved copy (none survives a new version) while offline: a short note instead of the
// browser's error page. style.css and tool-theme.js are in FILES, so it looks like the other pages.
const offlinePage = () => new Response(`<!doctype html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Offline · Simulcast-Plan</title><link rel="icon" href="icon-72.png"><link rel="stylesheet" href="style.css"><script src="tool-theme.js" data-accent></script></head>
<body><main class="offline-page"><div class="status-box">Gerade offline. Diese Seite braucht eine Verbindung, der Plan geht auch ohne. <a class="pill primary retry-soon" href="">Nochmal versuchen</a> <a class="pill" href="./">Zum Plan</a></div></main></body></html>`, { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
const SCOPE = new URL('./', location);
const TOOL_FILE = /\/(?:(?:season-preview|awards|awards-core|museum|planner|planner-core|season-club|season-club-core|tierlist|wordle-solver|wrapped|games|cover-game|score-duel|synopsis|trivia|jeopardy|boerse|advent|troddl|scout|profil|shop|tarot)\.(?:html|css|js)|game-guard\.js|identity\.js|[\w-]+\.mjs)$/;
const isPageFile = (request, url) => request.mode === 'navigate' || /\.(html|css|js|webmanifest|png)$/.test(url.pathname);

self.addEventListener('fetch', event => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== SCOPE.origin || !url.pathname.startsWith(SCOPE.pathname)) return;
  // Saved without the query, so "?v=2" can't leave an older copy behind and nothing from a login link is kept
  const key = url.origin + url.pathname;
  const pageFile = isPageFile(request, url);
  // Season Preview changes frequently; prefer the network for the page and its
  // dedicated UI assets. Offline users still get the saved version. The games too: their pages import
  // modules, and an older saved copy next to a newer one (or a stale module after a slow answer) stops
  // the game from starting at all, so they always come fresh together. So does everything such a page
  // loads (common.js too, known by the referrer): a fresh page script next to an older shared one breaks.
  let from = '';
  try { from = new URL(request.referrer).pathname; } catch {}
  const previewAsset = TOOL_FILE.test(url.pathname) || TOOL_FILE.test(from);
  const fresh = () => fetch(request, { cache: pageFile && !previewAsset ? 'default' : 'no-cache' }).then(async response => {
    if (await empty(response)) throw new Error('empty answer: the saved copy stands in');
    if (response.ok && !response.redirected) await (await caches.open(CACHE)).put(key, response.clone());
    return response;
  });
  const saved = caches.open(CACHE).then(cache => cache.match(key)); // asked first, so this visit gets the older copy
  const network = fresh();
  event.waitUntil(network.catch(() => {})); // finishes saving even after the page has its answer
  if (previewAsset) {
    event.respondWith(network.catch(async () => (await saved) || (request.mode === 'navigate' ? offlinePage() : Response.error())));
    return;
  }
  event.respondWith(saved.then(cached => {
    if (pageFile) {
      if (cached) return cached;
      return network.catch(async () => (request.mode === 'navigate' && await (await caches.open(CACHE)).match(new URL('./', location).href)) || Response.error());
    }
    if (!cached) return network.catch(() => Response.error());
    return Promise.race([
      network.catch(() => cached),
      new Promise(resolve => setTimeout(() => resolve(cached), SLOW_NETWORK_MS)),
    ]);
  }));
});

