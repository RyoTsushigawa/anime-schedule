// Deploy as a Cloudflare Worker with a SESSIONS KV binding. No secrets belong in this file.
const APP = 'https://ryotsushigawa.github.io/anime-schedule/';
const ORIGIN = new URL(APP).origin;
const LIFE = 30 * 86400; // seconds a session lasts after its last renewal
const RENEW_EVERY = 86400000;
// Raised with every change; the daily Wartung check compares the live helper's X-Helper-Version with this file to spot an
// old copy on Cloudflare
const HELPER_VERSION = '4';
// Each "+ MAL" stores a login state (a storage write; Cloudflare's free plan allows 1,000 a day). One
// visitor gets 10 starts per 10 minutes, so nobody can use up the day's writes and block everyone's login.
const recent = new Map();
function tooMany(ip, now = Date.now()) {
  if (!ip) return false;
  const times = (recent.get(ip) || []).filter(t => t > now - 600000);
  times.push(now);
  recent.set(ip, times);
  if (recent.size > 5000) recent.clear();
  return times.length > 10;
}
const random = () => Array.from(crypto.getRandomValues(new Uint8Array(32)), n => n.toString(16).padStart(2, '0')).join('');
const hash = async text => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))), n => n.toString(16).padStart(2, '0')).join('');
const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } });
const redirect = (url, cookie) => new Response(null, { status: 302, headers: { Location: url, 'Cache-Control': 'no-store', ...(cookie ? { 'Set-Cookie': cookie } : {}) } });

// Limit bytes as they arrive, including chunked requests without Content-Length.
async function boundedText(request, limit) {
  const size = request.headers.get('Content-Length');
  if (size !== null && Number(size) > limit) return null;
  if (!request.body) return '';
  const reader = request.body.getReader(), decoder = new TextDecoder();
  let bytes = 0, text = '';
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return text + decoder.decode();
      bytes += value.byteLength;
      if (bytes > limit) {
        await reader.cancel();
        return null;
      }
      text += decoder.decode(value, { stream: true });
    }
  } finally { reader.releaseLock(); }
}

const MAX_JSON = 8192;
async function readJson(request) {
  const text = await boundedText(request, MAX_JSON);
  if (text === null) throw Object.assign(new Error('Request too large.'), { bodyStatus: 413 });
  try { return JSON.parse(text); }
  catch { throw Object.assign(new Error('Invalid JSON.'), { bodyStatus: 400 }); }
}

async function token(env, params, callback) {
  const body = new URLSearchParams({ client_id: env.MAL_CLIENT_ID, client_secret: env.MAL_CLIENT_SECRET, ...params });
  if (callback) body.set('redirect_uri', callback);
  const response = await fetch('https://myanimelist.net/v1/oauth2/token', {
    method: 'POST', body, signal: AbortSignal.timeout(15000),
  });
  const value = await response.json();
  if (!response.ok || !value.access_token) throw new Error('MyAnimeList login could not be renewed. Connect again.');
  return { access: value.access_token, refresh: value.refresh_token, expires: Date.now() + Number(value.expires_in || 3600) * 1000 };
}
async function handle(request, env) {
  if (!env.SESSIONS || !env.MAL_CLIENT_ID || !env.MAL_CLIENT_SECRET) return json({ error: 'MyAnimeList setup is not complete.' }, 503);
  const url = new URL(request.url), path = url.pathname;
  const callback = url.origin + '/auth/callback';
  if (path === '/auth/start' && request.method === 'GET') {
    if (tooMany(request.headers.get('CF-Connecting-IP'))) return json({ error: 'Too many login attempts. Wait a few minutes, then connect again from the schedule.' }, 429);
    const state = random(), verifier = random();
    await env.SESSIONS.put('state:' + await hash(state), JSON.stringify({ verifier }), { expirationTtl: 1200 });
    const auth = new URL('https://myanimelist.net/v1/oauth2/authorize');
    auth.search = new URLSearchParams({ response_type: 'code', client_id: env.MAL_CLIENT_ID,
      redirect_uri: callback, state, code_challenge: verifier, code_challenge_method: 'plain' });
    return redirect(auth.href, `__Host-mal-state=${state}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=1200`);
  }
  if (path === '/auth/callback' && request.method === 'GET') {
    const state = url.searchParams.get('state') || '';
    const cookie = request.headers.get('Cookie')?.match(/(?:^|;\s*)__Host-mal-state=([^;]+)/)?.[1];
    if (!/^[a-f0-9]{64}$/.test(state) || cookie !== state) return json({ error: 'Login verification failed. Start again from the schedule.' }, 400);
    const key = 'state:' + await hash(state), saved = await env.SESSIONS.get(key, 'json');
    if (!saved || !url.searchParams.get('code')) return json({ error: 'Login expired or cancelled. Start again from the schedule.' }, 400);
    await env.SESSIONS.delete(key);
    const tokens = await token(env, { grant_type: 'authorization_code', code: url.searchParams.get('code'), code_verifier: saved.verifier }, callback);
    const session = random(), exchange = random();
    await env.SESSIONS.put('session:' + await hash(session), JSON.stringify(tokens), { expirationTtl: LIFE });
    await env.SESSIONS.put('exchange:' + await hash(exchange), session, { expirationTtl: 60 });
    // A one-use, short-lived code returns to the page. MAL access/refresh tokens never do.
    return redirect(APP + '#mal_login=' + exchange, '__Host-mal-state=; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=0');
  }
  if (path === '/auth/exchange' && request.method === 'POST') {
    const { code } = (await readJson(request)) || {};
    if (typeof code !== 'string' || !/^[a-f0-9]{64}$/.test(code)) return json({ error: 'Invalid login code.' }, 400);
    const key = 'exchange:' + await hash(code), session = await env.SESSIONS.get(key);
    if (!session) return json({ error: 'Login code expired. Connect again.' }, 401);
    await env.SESSIONS.delete(key);
    return json({ session });
  }
  const bearer = request.headers.get('Authorization')?.match(/^Bearer ([a-f0-9]{64})$/)?.[1];
  if (!bearer) return json({ error: 'Connect MyAnimeList first.' }, 401);
  const sessionKey = 'session:' + await hash(bearer);
  const session = await env.SESSIONS.get(sessionKey, 'json');
  if (!session) return json({ error: 'MyAnimeList session expired. Connect again.' }, 401);
  if (path === '/logout' && request.method === 'POST') {
    await env.SESSIONS.delete(sessionKey);
    return json({ loggedOut: true });
  }
  let endpoint, method = request.method, body;
  if (path === '/me' && method === 'GET') endpoint = '/users/@me?fields=id,name,picture';
  else if (path === '/list' && method === 'GET') {
    const offset = Number(url.searchParams.get('offset') || 0);
    if (!Number.isInteger(offset) || offset < 0 || offset > 100000) return json({ error: 'Invalid list offset.' }, 400);
    endpoint = '/users/@me/animelist?' + new URLSearchParams({ limit: '1000', offset: String(offset), nsfw: 'true',
      fields: 'list_status,num_episodes,status,start_date,end_date,alternative_titles,broadcast,mean' });
  } else if (path === '/mangalist' && method === 'GET') {
    const offset = Number(url.searchParams.get('offset') || 0);
    if (!Number.isInteger(offset) || offset < 0 || offset > 100000) return json({ error: 'Invalid list offset.' }, 400);
    endpoint = '/users/@me/mangalist?' + new URLSearchParams({ limit: '1000', offset: String(offset), nsfw: 'true', fields: 'list_status' });
  } else if (/^\/manga\/[1-9]\d*$/.test(path) && method === 'GET') {
    endpoint = path + '?fields=my_list_status';
  } else if (/^\/manga\/[1-9]\d*$/.test(path) && method === 'PUT') {
    // Manga (manga.html): only how far someone has read, no score and no delete
    const data = await readJson(request);
    if (!data || typeof data !== 'object' || Object.keys(data).sort().join() !== 'is_rereading,num_chapters_read,status') return json({ error: 'Invalid list fields.' }, 400);
    if (!['reading', 'completed'].includes(data.status)) return json({ error: 'Invalid status.' }, 400);
    if (!Number.isInteger(data.num_chapters_read) || data.num_chapters_read < 0 || data.num_chapters_read > 100000) return json({ error: 'Invalid chapter count.' }, 400);
    if (typeof data.is_rereading !== 'boolean') return json({ error: 'Invalid reread value.' }, 400);
    endpoint = '/manga/' + path.split('/').at(-1) + '/my_list_status';
    body = new URLSearchParams(Object.entries(data).map(([key, value]) => [key, String(value)]));
    method = 'PATCH';
  } else if (/^\/anime\/[1-9]\d*$/.test(path) && ['GET', 'PUT', 'DELETE'].includes(method)) {
    const id = path.split('/').at(-1);
    endpoint = '/anime/' + id + (method === 'GET' ? '?fields=my_list_status,status,num_episodes,start_date,end_date,alternative_titles' : '/my_list_status');
    if (method === 'PUT') {
      const data = await readJson(request);
      const fields = ['status', 'score', 'num_watched_episodes', 'is_rewatching'];
      if (!data || typeof data !== 'object' || Object.keys(data).some(k => !fields.includes(k))) return json({ error: 'Invalid list fields.' }, 400);
      if (data.status !== undefined && !['watching', 'completed', 'on_hold', 'dropped', 'plan_to_watch'].includes(data.status)) return json({ error: 'Invalid status.' }, 400);
      if (data.score !== undefined && (!Number.isInteger(data.score) || data.score < 0 || data.score > 10)) return json({ error: 'Scores must be whole numbers from 0 to 10.' }, 400);
      if (data.num_watched_episodes !== undefined && (!Number.isInteger(data.num_watched_episodes) || data.num_watched_episodes < 0 || data.num_watched_episodes > 100000)) return json({ error: 'Invalid episode count.' }, 400);
      if (data.is_rewatching !== undefined && typeof data.is_rewatching !== 'boolean') return json({ error: 'Invalid rewatch value.' }, 400);
      if (!Object.keys(data).length) return json({ error: 'No list change supplied.' }, 400);
      body = new URLSearchParams(Object.entries(data).map(([key, value]) => [key, String(value)]));
      method = 'PATCH';
    }
  } else return json({ error: 'Unknown action.' }, 404);
  // A session in use stays: at most once a day its 30 days start again, so it ends only after 30 days
  // without a visit. (Once a day keeps the storage writes few.) X-Session-Expires tells the page.
  let write = false;
  if (session.expires < Date.now() + 60000) {
    Object.assign(session, await token(env, { grant_type: 'refresh_token', refresh_token: session.refresh }));
    write = true;
  }
  if (!(Date.now() - (session.renewed || 0) < RENEW_EVERY)) { session.renewed = Date.now(); write = true; }
  if (write) await env.SESSIONS.put(sessionKey, JSON.stringify(session), { expirationTtl: LIFE });
  const upstream = await fetch('https://api.myanimelist.net/v2' + endpoint, { method, body,
    headers: { Authorization: 'Bearer ' + session.access }, signal: AbortSignal.timeout(15000) });
  if (!upstream.ok) return json({ error: upstream.status === 401 ? 'MyAnimeList login expired. Connect again.' : 'MyAnimeList did not accept the request.' }, upstream.status);
  const answer = json(method === 'DELETE' ? { deleted: true } : await upstream.json());
  answer.headers.set('X-Session-Expires', String(session.renewed + LIFE * 1000));
  return answer;
}
export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin');
    const path = new URL(request.url).pathname;
    const loginNavigation = ['/auth/start', '/auth/callback'].includes(path) && request.method === 'GET';
    if (!loginNavigation && origin !== ORIGIN) return json({ error: 'This helper only serves the schedule site.' }, 403);
    if (origin && origin !== ORIGIN) return json({ error: 'Origin not allowed.' }, 403);
    const headers = { 'Access-Control-Allow-Origin': ORIGIN, 'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization', 'Access-Control-Expose-Headers': 'X-Session-Expires', Vary: 'Origin', 'Cache-Control': 'no-store' };
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });
    let response;
    try { response = await handle(request, env); }
    catch (error) { response = error.bodyStatus ? json({ error: error.message }, error.bodyStatus) : json({ error: 'MyAnimeList is unavailable, or login has expired. Please try connecting again.' }, 502); }
    const result = new Response(response.body, response);
    for (const [key, value] of Object.entries(headers)) result.headers.set(key, value);
    result.headers.set('X-Helper-Version', HELPER_VERSION);
    return result;
  },
};
