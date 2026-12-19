// Import public continuation reports for the Plan only. Never publish raw post text or credentials.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const SOURCE = 'Sugoi LITE';
const USERNAME = 'SugoiLITE';
const API = 'https://api.x.com/2/';
const MAX_PAGES = 2;
const PAGE_SIZE = 50;
const DAY_MS = 86400000;
const idValid = value => /^\d{1,19}$/.test(String(value || ''));
const normalize = value =>
  String(value || '')
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

export function titleIndex(airings, streams) {
  const index = new Map();
  const add = (id, name) => {
    const key = normalize(name);
    if (!idValid(id) || key.length < 4) return;
    if (!index.has(key)) index.set(key, new Set());
    index.get(key).add(String(id));
  };
  for (const [id, m] of Object.entries(airings?.media || {})) {
    for (const title of [m.title?.english, m.title?.romaji]) add(id, title);
  }
  for (const [id, s] of Object.entries(streams?.status || {})) {
    for (const title of s.titles || []) add(id, title);
  }
  return index;
}

function reportDate(id) {
  return new Date(Number((BigInt(id) >> 22n) + 1288834974657n)).toISOString().slice(0, 10);
}
const quoted = /"([^"\n]+)"|“([^”\n]+)”|「([^」\n]+)」|『([^』\n]+)』/gu;
const upcoming = /\b(?:will\s+(?:be\s+(?:receiving|getting|released|produced)|receive|get|return|air|premiere)|(?:is|are)\s+(?:currently\s+)?(?:getting|receiving|in\s+(?:development|production)|scheduled|confirmed|announced)|in development|in production|scheduled for|greenlit|production confirmed)\b|\b(?:season|part|cour)\s+\d+\s+(?:(?:has been|is|was)\s+)?(?:announced|confirmed)\b|\bsequel\s+(?:(?:has been|is|was)\s+)?(?:announced|confirmed)\b/i;
const uncertain = /\b(?:rumou?rs?|rumou?red|speculation|maybe|might|could|unconfirmed|not (?:officially )?(?:confirmed|announced|in development)|no (?:sequel|season|part|cour)|cancelled|canceled|denied|fake)\b/i;

export function extractReport(post, index) {
  if (!idValid(post?.id) || typeof post.text !== 'string' || !/\banime\b/i.test(post.text)) return null;
  let remainder = post.text;
  const ids = new Set();
  for (const match of post.text.matchAll(quoted)) {
    const found = index.get(normalize(match.slice(1).find(Boolean)));
    if (!found) continue;
    if (found.size !== 1) return null;
    ids.add([...found][0]);
    remainder = remainder.replace(match[0], ' ');
  }
  if (ids.size !== 1 || uncertain.test(remainder) || !upcoming.test(remainder)) return null;
  const ordinal = type =>
    remainder.match(new RegExp('\\b' + type + '\\s*([2-9]|[1-9]\\d)\\b', 'i'))?.[1] ||
    remainder.match(new RegExp('\\b([2-9]|[1-9]\\d)(?:nd|rd|th)\\s+' + type + '\\b', 'i'))?.[1];
  const cour = ordinal('cour'),
    season = ordinal('season'),
    part = ordinal('part');
  const label = cour ? 'Cour ' + cour : season ? 'Staffel ' + season : part ? 'Teil ' + part : /\bsequel\b/i.test(remainder) ? 'Fortsetzung' : '';
  if (!label) return null;
  const year = remainder.match(/\b(?:scheduled|planned|slated|set)\s+(?:for|in)\s+(?:[a-z]+\s+)?(20\d{2})\b/i)?.[1];
  return {
    id: [...ids][0],
    report: {
      source: SOURCE,
      reportedAt: reportDate(post.id),
      url: 'https://x.com/' + USERNAME + '/status/' + post.id,
      title: label + (year ? ' · ' + year : '') + ' laut ' + SOURCE + ' (noch nicht offiziell bestätigt)'
    }
  };
}

export function mergeReports(state, posts, index) {
  const reports = { ...(state.reports || {}) };
  const ordered = [...posts].filter(p => idValid(p?.id)).sort((a, b) => BigInt(a.id) < BigInt(b.id) ? -1 : BigInt(a.id) > BigInt(b.id) ? 1 : 0);
  let sinceId = idValid(state.sinceId) ? state.sinceId : '';
  for (const post of ordered) {
    if (!sinceId || BigInt(post.id) > BigInt(sinceId)) sinceId = post.id;
    const result = extractReport(post, index);
    if (!result) continue;
    const existing = reports[result.id];
    const previous = existing?.url?.match(/\/status\/(\d{1,19})$/)?.[1];
    if (existing && (existing.reportedAt > result.report.reportedAt || (previous && BigInt(previous) >= BigInt(post.id)))) continue;
    reports[result.id] = result.report;
  }
  return { ...state, reports, ...(sinceId && { sinceId }) };
}

async function xJson(path, token, fetcher) {
  const response = await fetcher(API + path, {
    headers: { Authorization: 'Bearer ' + token, Accept: 'application/json' },
    signal: AbortSignal.timeout(15000)
  });
  if (!response.ok) throw new Error('X API HTTP ' + response.status + '; report data left unchanged');
  const result = await response.json();
  if (result.errors?.length) throw new Error('X API returned an incomplete response; report data left unchanged');
  return result;
}

export async function collectReports(state, index, token, fetcher = fetch, now = Date.now()) {
  if (!token) throw new Error('Authorized X API credential not configured');
  let userId = state.sourceUserId;
  if (!idValid(userId)) {
    const user = (await xJson('users/by/username/' + USERNAME, token, fetcher)).data;
    if (!idValid(user?.id) || user.username?.toLowerCase() !== USERNAME.toLowerCase())
      throw new Error('X API did not confirm the expected source account');
    userId = user.id;
  }
  const query = new URLSearchParams({ max_results: String(PAGE_SIZE), exclude: 'replies,retweets' });
  if (idValid(state.sinceId)) query.set('since_id', state.sinceId);
  else query.set('start_time', new Date(now - 7 * DAY_MS).toISOString());
  const posts = [];
  for (let page = 0; page < MAX_PAGES; page++) {
    const data = await xJson('users/' + userId + '/tweets?' + query, token, fetcher);
    if (!Array.isArray(data.data) && data.meta?.result_count !== 0)
      throw new Error('X API timeline was incomplete; report data left unchanged');
    posts.push(...(data.data || []));
    if (!data.meta?.next_token) return mergeReports({ ...state, sourceUserId: userId }, posts, index);
    query.set('pagination_token', data.meta.next_token);
  }
  throw new Error('X report read cap reached; no cursor or report data changed');
}

const file = name => fileURLToPath(new URL('../' + name, import.meta.url));
export async function main() {
  const path = file('sequel-reports.json');
  const before = JSON.parse(readFileSync(path, 'utf8'));
  const index = titleIndex(
    JSON.parse(readFileSync(file('airings.json'), 'utf8')),
    JSON.parse(readFileSync(file('streams-de.json'), 'utf8'))
  );
  const after = await collectReports(before, index, process.env.SUGOI_X_BEARER_TOKEN);
  if (JSON.stringify(before) !== JSON.stringify(after)) {
    writeFileSync(path, JSON.stringify(after, null, 2) + '\n');
    console.log('Continuation reports and feed cursor updated');
  } else console.log('No new continuation reports');
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
