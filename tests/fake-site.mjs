// The fake services of the tests (AniList, Google Sheets, the MAL helper, the site's own files), shared by the
// jsdom harness (harness.mjs) and the browser test in tools/visual (K6). No node:test here, so Playwright can load it.
process.env.TZ = 'Europe/Berlin';
import { readFileSync } from 'node:fs';
import { slim, SLIMMED } from '../tools/slim.mjs';

// SLIM=1 (publish.mjs): the page as published, without comments (tools/slim.mjs)
export const read = file => { const text = readFileSync(new URL('../' + file, import.meta.url), 'utf8'); return process.env.SLIM && SLIMMED.includes(file) ? slim(file, text) : text; };
export const sec = (...utc) => Date.UTC(...utc) / 1000;

// Wednesday 28 Oct 2026, 12:00 in Berlin; the week runs Mon 26 Oct – Sun 1 Nov.
export const NOW = Date.UTC(2026, 9, 28, 11);

// The Guckplan: Alpha Wednesday 20:00 (both), Beta Saturday without a time (MaRyo only),
// Gamma Thursday 21:00 with no episode this week (LiveChart: break for sports coverage).
const CSV = [
  'Anime Titel,Eng Anime Titel,Wo,Tag,Uhrzeit,MaRyo,Belly',
  'Show Alpha,Alpha EN,C,Mi.,20:00,Ja,Ja',
  'Show Beta,Beta EN,C,Sa.,,Ja,Nein',
  'Show Gamma,Gamma EN,C,Do.,21:00,Ja,Ja',
].join('\n');
const media = (id, name) => ({
  id, idMal: id + 100, isAdult: false, siteUrl: `https://anilist.co/anime/${id}`, title: { romaji: `Show ${name}`, english: `${name} EN` },
  synonyms: [], coverImage: { medium: 'https://img.anili.st/x.png' }, externalLinks: [{ site: 'Crunchyroll', url: `https://www.crunchyroll.com/${id}` }],
  status: 'RELEASING', episodes: 12, startDate: { year: 2026, month: 10, day: 1 },
});
export const MEDIA = { 1: media(1, 'Alpha'), 2: media(2, 'Beta'), 3: media(3, 'Gamma'), 4: media(4, 'Delta') };
const AIRINGS = [
  { airingAt: sec(2026, 9, 21, 14), episode: 3, media: MEDIA[1] },
  { airingAt: sec(2026, 9, 28, 14), episode: 4, media: MEDIA[1] }, // Wed 15:00
  { airingAt: sec(2026, 9, 23, 16), episode: 1, media: MEDIA[2] },
  { airingAt: sec(2026, 9, 30, 16), episode: 2, media: MEDIA[2] }, // Fri 17:00 → watched Saturday
  { airingAt: sec(2026, 10, 2, 14), episode: 5, media: MEDIA[1] }, // next week
];
const STREAMS = {
  generated: new Date(NOW).toISOString(),
  byAnilist: { 1: [{ name: 'Crunchyroll', url: 'https://www.crunchyroll.com/alpha' }] },
  release: {},
  status: {
    1: { titles: ['Show Alpha', 'Alpha EN'], next: { episode: 5, at: sec(2026, 10, 4, 14) } },
    2: { titles: ['Show Beta', 'Beta EN'], next: { episode: 3, at: sec(2026, 10, 6, 16) } },
    3: { titles: ['Show Gamma', 'Gamma EN'], next: { episode: 5, at: sec(2026, 10, 5, 20) },
      notes: [{ at: sec(2026, 9, 29, 20), text: 'No broadcast today due to sports coverage.' }] },
  },
};

const json = (body, status = 200) => ({ ok: status < 300, status, json: async () => body, text: async () => JSON.stringify(body) });
const text = (body, status = 200) => ({ ok: status < 300, status, json: async () => JSON.parse(body), text: async () => body });

// opts.media: { id: fields } changes a show in the viewer's list (e.g. an older, finished one for Non-seasonal);
// opts.listNext: { id: next airing | null };
// opts.storage: localStorage to start with; opts.list: the viewer's AniList entries; opts.search: title → AniList's answer to a title search
// { mediaId: { progress, status } }; opts.fail: Set of 'anilist' | 'sheets' | 'site' | 'streams'.
// A different week or season: opts.now (the clock), opts.sheets ({ tabs: [[name, gid]], csv: { gid: text } }),
// opts.airings and opts.streams instead of the ones above.
// The fake AniList, Google Sheets, MAL helper and site files the page talks to (also for the browser test in
// tools/visual, K6): fetch answers as the real services would; list, calls and state show what was sent.
export function fakeSite(opts = {}) {
  const fail = opts.fail || new Set();
  const list = structuredClone(opts.list || {});
  const calls = [];
  const malList = structuredClone(opts.malList || {}), malCalls = [];
  const malNode = id => ({ id:id+100, title:MEDIA[id].title.romaji, status:opts.malMediaStatus?.[id] || 'currently_airing', num_episodes:opts.malNumEpisodes?.[id] ?? 12,
    start_date:'2026-10-01', main_picture:{medium:''} });
  const malStatus = e => ({ status:e.status || 'watching', num_episodes_watched:e.progress || 0, score:e.score || 0, is_rewatching:e.rewatching || false, finish_date:e.finish_date });
  const state = { offline: !!opts.offline };

  const anilist = body => {
    const { query, variables: v = {} } = JSON.parse(body);
    calls.push({ query, variables: v });
    if (query.includes('airingSchedules'))
      return { Page: { pageInfo: { hasNextPage: false }, airingSchedules: (opts.airings || AIRINGS).filter(a => a.airingAt > v.from && a.airingAt < v.to && (!v.ids || v.ids.includes(a.media.id))) } };
    if (query.includes('Viewer')) return { Viewer: { name: 'Tester', avatar: { medium: '' }, mediaListOptions: { scoreFormat: opts.scoreFormat || 'POINT_10_DECIMAL' } } };
    if (query.includes('SaveMediaListEntry')) {
      const entry = list[v.mediaId] || { progress: 0, status: 'PLANNING' };
      list[v.mediaId] = { score: 0, ...entry, ...(v.progress !== undefined && { progress: v.progress }), ...(v.status && { status: v.status }), ...(v.score !== undefined && { score: v.score }) };
      // Like AniList: the last episode ticked makes it Completed (with today's date)
      if (v.progress === MEDIA[v.mediaId].episodes) Object.assign(list[v.mediaId], { status: 'COMPLETED', completedAt: { year: 2026, month: 10, day: 28 } });
      return { SaveMediaListEntry: { id: 900 + v.mediaId, ...list[v.mediaId] } };
    }
    if (query.includes('DeleteMediaListEntry')) { delete list[v.id - 900]; return { DeleteMediaListEntry: { deleted: true } }; }
    if (query.includes('mediaListEntry { id } } }')) return { Media: { mediaListEntry: list[v.id] ? { id: 900 + Number(v.id) } : null } };
    if (query.includes('mediaListEntry { progress status score } } }'))
      return { Media: { mediaListEntry: list[v.id] ? { progress: list[v.id].progress, status: list[v.id].status, score: list[v.id].score || 0 } : null } };
    // opts.groupSeen: { accountName: { mediaId: progress | [progress, updatedAt seconds] } }, the group's AniList progress (seenByAll in app.js)
    if (query.includes('mediaList(userName: $user, mediaId_in')) return { Page: { mediaList: Object.entries(opts.groupSeen?.[v.user] || {}).map(([id, v]) => ({ mediaId: Number(id), progress: [v].flat()[0], updatedAt: [v].flat()[1] })) } };
    if (query.includes('mediaList(userId: $id')) return opts.accountCheckListUnavailable ? {} : { Page: { mediaList: [] } };
    if (query.includes('MediaListCollection')) {
      // No status filter (Wrapped) → the whole list, like AniList
      const wanted = query.includes('DROPPED, COMPLETED') ? ['DROPPED', 'COMPLETED'] : query.includes('DROPPED') ? ['DROPPED'] : query.includes('COMPLETED') ? ['COMPLETED'] : query.includes('CURRENT') ? ['CURRENT', 'REPEATING'] : ['CURRENT', 'REPEATING', 'COMPLETED', 'DROPPED', 'PAUSED', 'PLANNING'];
      const entries = Object.entries(list).filter(([, e]) => wanted.includes(e.status))
        .map(([id, e]) => ({ score: 0, ...e, media: { ...MEDIA[id], ...opts.media?.[id], nextAiringEpisode: opts.listNext?.[id] === null ? null : opts.listNext?.[id] || { episode: 5, airingAt: sec(2026, 10, 4, 14) } } }));
      return { MediaListCollection: { lists: [{ entries }] } };
    }
    if (query.includes('idMal_in')) return { Page: { media:(v.malIds || []).map(id => MEDIA[id-100]).filter(Boolean).map(m => ({...m,nextAiringEpisode:{episode:5,airingAt:sec(2026,10,4,14)}})) } };
    // opts.planNext: { episode, airingAt } as every looked-up show's next episode (default none)
    if (query.includes('id_in')) return { Page: { media: (v.ids || []).map(id => MEDIA[id] ? { ...MEDIA[id], ...opts.media?.[id] } : null).filter(Boolean).map(m => opts.planNext ? { ...m, nextAiringEpisode: opts.planNext } : m) } };
    if (query.includes('Media(id:')) return { Media: MEDIA[v.id] };
    if (query.includes('Media(search')) return { Media: opts.search?.[v.search] ?? null };
    // opts.lookup: the media AniList finds for the search box's "Nachschlagen" (N35)
    if (query.includes('search: Page')) return { search: { media: opts.lookup || [] }, nick: { media: (opts.lookup || []).filter(m => v.ids?.includes(m.id)) } };
    throw new Error('unexpected AniList query: ' + query.slice(0, 60));
  };
  const fetch = async (url, init = {}) => {
    url = String(url);
    const down = name => fail.has(name) ? Promise.reject(new TypeError('Failed to fetch')) : null;
    if (url.includes('anime-schedule-mal.shigeruhagano.workers.dev')) {
      if (fail.has('mal')) return Promise.reject(new TypeError('MAL is down'));
      const path = new URL(url).pathname, method = init.method || 'GET';
      malCalls.push({path,method,body:init.body,headers:init.headers});
      // opts.malRenewedUntil: the helper's X-Session-Expires on its answers (a renewed session)
      if (path === '/me') { const res = json({id:42,name:'MalTester',picture:opts.malAvatar || ''}); if (opts.malRenewedUntil) res.headers = { get: k => k.toLowerCase() === 'x-session-expires' ? String(opts.malRenewedUntil) : null }; return res; }
      if (path === '/auth/exchange') return json({session:'a'.repeat(64)});
      if (path === '/logout') return json({loggedOut:true});
      // opts.holdLists (may be set after the page opened): MAL's list never answers, like a stuck MyAnimeList
      if (path === '/list' && opts.holdLists) return new Promise(() => {});
      if (path === '/list') return json({data:Object.entries(malList).map(([id,e])=>({node:malNode(+id),list_status:malStatus(e)})),paging:{}});
      const id = Number(path.split('/').at(-1)) - 100;
      if (!MEDIA[id]) return json({error:'No matching show'},404);
      if (method === 'GET') return json({...malNode(id),...(malList[id] && {my_list_status:malStatus(malList[id])})});
      if (method === 'DELETE') {delete malList[id]; return json({deleted:true});}
      if (method === 'PUT') {
        const v = JSON.parse(init.body), before = malList[id] || {progress:0,status:'plan_to_watch',score:0};
        malList[id] = {...before,...(v.num_watched_episodes !== undefined && {progress:v.num_watched_episodes}),...(v.status && {status:v.status}),...(v.score !== undefined && {score:v.score}),...(v.is_rewatching !== undefined && {rewatching:v.is_rewatching})};
        return json(malStatus(malList[id]));
      }
    }
    if (url.includes('graphql.anilist.co')) {
      const failed = down('anilist'); if (failed) return failed;
      const res = json({ data: anilist(init.body) });
      // opts.rateLimit({ query, variables }) → { limit, remaining }: AniList's limit headers
      const h = opts.rateLimit?.(calls.at(-1));
      if (h) res.headers = { get: k => ({ 'x-ratelimit-limit': String(h.limit), 'x-ratelimit-remaining': String(h.remaining) })[k.toLowerCase()] ?? null };
      return res;
    }
    if (url.includes('docs.google.com')) {
      if(opts.blockSheetExports)throw new TypeError('NetworkError when attempting to fetch resource');
      if (fail.has('sheets')) return down('sheets');
      const tabs = opts.sheets?.tabs || [['Guckplan Herbst 2026', 111], ['Herbst 2026', 222]];
      if (url.includes('/htmlview')) return text(tabs.map(([name, gid]) => `{name: "${name}", pageUrl: "x?gid=${gid}"}`).join(' '));
      return text(opts.sheets?.csv?.[url.match(/gid=(\d+)/)?.[1]] ?? CSV);
    }
    // the morning's saved airing times (tools/airings.mjs): opts.airingsFile, none by default
    if (url.includes('airings.json')) return down('site') || (opts.airingsFile ? json(opts.airingsFile) : json({}, 404));
    if (url.includes('sequel-reports.json')) return down('site') || json(JSON.parse(read('sequel-reports.json')));
    if (url.includes('streams-de.json')) return down('streams') || down('site') || json(opts.streams || STREAMS);
    // opts.profiles: a different "Wer ist wer" list (person → accounts) instead of the real wrapped-profiles.json
    if (url.includes('wrapped-profiles.json')) return json(opts.profiles || JSON.parse(read('wrapped-profiles.json')));
    // opts.trailerWatch: the Season Preview's trailer-watch.json, none by default
    if (url.includes('trailer-watch.json')) return opts.trailerWatch ? json(opts.trailerWatch) : json({}, 404);
    // opts.seasons: the season lists (seasons.json) of a test
    if (opts.seasons && url.includes('seasons.json')) return json(opts.seasons);
    if (url.includes('fallback-links.json')) return down('site') || json({ byAnilist: {} });
    // N55: opts.linkFixes as the site's link-fixes.json; a PUT to GitHub is kept (decoded) in state.linkFixesSaved
    if (url.includes('api.github.com') && url.includes('link-fixes.json')) {
      if ((init.method || 'GET') === 'PUT') { state.linkFixesSaved = JSON.parse(decodeURIComponent(escape(atob(JSON.parse(init.body).content)))); return json({}); }
      return json({ sha: 'fix1', content: btoa(unescape(encodeURIComponent(JSON.stringify(state.linkFixesSaved || opts.linkFixes || { fixes: [] })))) });
    }
    if (url.includes('link-fixes.json')) return down('site') || json(opts.linkFixes || { fixes: [] });
    // B10: opts.movesHistory = { commits: GitHub's commit list for moves.json, versions: { sha: file } }
    if (url.includes('api.github.com') && url.includes('/commits?path=moves.json')) return json(opts.movesHistory?.commits || []);
    if (opts.movesHistory && url.includes('api.github.com') && url.includes('moves.json?ref=')) {
      const file = opts.movesHistory?.versions?.[url.split('ref=')[1]];
      return file ? json(file) : json({}, 404);
    }
    if (url.includes('moves.json') && !url.includes('api.github.com')) return down('site') || (opts.movesFile ? json(opts.movesFile) : json({}, 404));
    // The moves file on GitHub: reading gives a sha, a PUT is kept (decoded) in state.movesSaved
    if (url.includes('api.github.com') && url.includes('moves.json')) {
      if ((init.method || 'GET') === 'PUT') { state.movesMessage = JSON.parse(init.body).message; state.movesSaved = JSON.parse(decodeURIComponent(escape(atob(JSON.parse(init.body).content)))); return json({}); }
      const file = state.movesSaved || opts.githubFile || opts.movesFile || { moves: [] };
      return json({ sha: 'abc', content: btoa(unescape(encodeURIComponent(JSON.stringify(file)))) });
    }
    if (url.includes('sheets.googleapis.com')) {
      if(fail.has('sheets'))return down('sheets');
      if(opts.sheetApi && url.includes('/values/'))return json({values:opts.sheetApi.values});
      if(opts.sheetApi && url.includes('properties'))return json({sheets:[{properties:{title:'Guckplan Herbst 2026',sheetId:111}}]});
      return json(opts.sheetMetadata || {sheets:[{data:[{}]}]});
    }
    // opts.votes(url, init, json): the votes helper (config previewVotesUrl https://votes.test), e.g. the Pinnwand
    if (opts.votes && url.startsWith('https://votes.test/')) return opts.votes(url, init, json);
    if (url.includes('config.json')) return json(opts.config || (opts.wrapped ? {sheetsKey:'fake-key'} : {}));
    // The site's copy of the tab list (opts.tabsFile, as [[name, gid, catalogGid, start]]); none by default
    if (url.includes('tabs.json')) { state.tabsFileReads = (state.tabsFileReads || 0) + 1; return down('site') || (opts.tabsFile ? json(opts.tabsFile) : json({}, 404)); }
    // The delay helper (opts.config.delaysUrl): each POST is kept in state.delayPosts; it answers
    // with the file as it would be after an "add"
    if (opts.config?.delaysUrl && url === opts.config.delaysUrl) {
      if (opts.delaysDown) { state.delayTries = (state.delayTries || 0) + 1; throw new TypeError('Failed to fetch'); }
      const op = JSON.parse(init.body);
      // v30: the owner's GitHub calls go through the helper; here they reach the fake GitHub below
      if (op.gh) {
        (state.ghCalls ||= []).push(op.gh);
        if (opts.ghReply) { const r = opts.ghReply(op.gh); if (r) return r.__status ? json({ error: r.error }, r.__status) : json(r); }
        return fetch('https://api.github.com/repos/RyoTsushigawa/anime-schedule/' + op.gh.path, { method: op.gh.method, ...(op.gh.body && { body: JSON.stringify(op.gh.body) }), headers: op.gh.raw ? { Accept: 'application/vnd.github.raw+json' } : {} });
      }
      (state.delayPosts ||= []).push(op);
      // v30: the Plan, the editors and the delay reasons, as the helper saves them into moves.json
      if (!opts.movesReply && (op.moves || op.editors || op.reasons || op.release)) {
        if (fail.has('helper')) return json({ error: 'Speicher-Dienst antwortet 502' }, 502);
        const file = state.movesSaved || opts.githubFile || opts.movesFile || { moves: [] };
        const editors = op.editors ? op.editors.map(person => ({ person, at: new Date(NOW).toISOString() })) : file.editors;
        state.movesSaved = { ...file, updated: new Date(NOW).toISOString(), ...(op.moves && { moves: op.moves }), ...(op.reasons && { reasons: op.reasons }), ...(editors?.length ? { editors } : {}) };
        if (!editors?.length) delete state.movesSaved.editors;
        if (op.release) state.movesSaved.releases = [...(file.releases || []).filter(r => r.id !== op.release.id), ...(op.release.remove ? [] : [op.release])];
        state.movesMessage = (op.reasons ? 'Verspätungsgründe' : op.editors ? 'Bearbeiter' : 'Move shows') + ' (Ryo)';
        return json(state.movesSaved);
      }
      // the owner's page (harness opts.storage.movesKey): absences and delays land in moves.json like the helper writes them
      if (opts.ownerHelper && !opts.delaysReply && !(op.moves || op.editors || op.reasons)) {
        if (fail.has('helper')) return json({ error: 'Speicher-Dienst antwortet 502' }, 502);
        const file = { moves: [], ...(state.movesSaved || opts.githubFile || opts.movesFile) };
        const recent = x => x && Date.parse(x.day) > NOW - 2 * 86400000;
        let next = { ...file, updated: new Date(NOW).toISOString() };
        if (op.absentShows) {
          const a = op.absentShows;
          next.absentShows = (file.absentShows || []).filter(x => recent(x) && !(x.day === a.day && x.person === a.person))
            .concat(a.shows.map(x => ({ day: a.day, person: a.person, show: x.show, title: x.title }))).sort((x, y) => x.day.localeCompare(y.day));
          if (!next.absentShows.length) delete next.absentShows;
          state.movesMessage = 'Abwesend (einzelne Folgen)';
        } else if (op.absent !== undefined || op.rules !== undefined) {
          const days = op.days || [];
          next.absent = (file.absent || []).filter(x => recent(x) && !days.includes(x.day)).concat(op.absent || []).sort((x, y) => x.day.localeCompare(y.day));
          next.absentRules = op.rules || (file.absentRules || []).filter(r => !r.end || Date.parse(r.end) > NOW - 2 * 86400000);
          if (!next.absent.length) delete next.absent;
          if (!next.absentRules.length) delete next.absentRules;
          state.movesMessage = 'Abwesend';
        } else {
          let delays = (file.delays || []).filter(recent);
          delays = op.add ? delays.filter(d => !(d.day === op.add.day && d.show === op.add.show)).concat(op.add) : delays.filter(d => d.id !== op.remove);
          next.delays = delays;
          if (!delays.length) delete next.delays;
          state.movesMessage = op.add ? 'Verspätung' : 'Verspätung entfernt';
        }
        state.movesSaved = next;
        return json(next);
      }
      if (opts.movesReply && (op.moves || op.editors || op.reasons)) { const r = opts.movesReply(op); return r?.__status ? json({ error: r.error }, r.__status) : json(r); }
      // opts.delaysReply(op): a different answer (e.g. the helper's file after saving absences)
      // (an answer with __status: that HTTP status, e.g. an older helper's 400)
      if (opts.delaysReply) { const r = opts.delaysReply(op); return r?.__status ? json({ error: r.error }, r.__status) : json(r); }
      return json({ updated: new Date(NOW).toISOString(), moves: [], delays: op.add ? [op.add] : [], ...(op.remember && { reasons: [op.add.reason] }) });
    }
    throw new Error('unexpected fetch: ' + url);
  };
  return { fetch, list, calls, malList, malCalls, fail, state };
}
