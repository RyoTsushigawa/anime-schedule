// For the votes helper tests: "Wer ist wer" on the site and AniList's "who is this login?", without the network.
// A login token "tok-<name>" belongs to the AniList account <name>.
export const PROFILES = { MaRyo: [{ provider: 'anilist', name: 'RyoTsushigawa' }, { provider: 'anilist', name: 'MilkyWay95' }], Terra: [{ provider: 'anilist', name: 'TerraAni' }] };
const real = globalThis.fetch;
globalThis.fetch = async (url, init = {}) => {
  const u = String(url);
  if (/wrapped-profiles\.json/.test(u)) return new Response(JSON.stringify(PROFILES));
  // the Guckplan: Matthias has no list account, Sophie's column is hidden
  if (/chronicle\/[a-z]+-\d{4}\.json/.test(u)) return new Response(JSON.stringify({ plan: { people: ['MaRyo', 'Terra', 'Matthias', 'Sophie'], hiddenPeople: ['Sophie'] } }));
  if (/anilist-ids\.json/.test(u)) return new Response(JSON.stringify({ ids: { 101: 'RyoTsushigawa', 102: 'MilkyWay95', 103: 'TerraAni' } }));
  // Discord: the code "code-<id>-<username>" is that account's login
  if (u === 'https://discord.com/api/v10/oauth2/token') {
    const code = new URLSearchParams(String(init.body)).get('code') || '';
    return code.startsWith('code-') ? new Response(JSON.stringify({ access_token: 'dc-' + code.slice(5) })) : new Response(JSON.stringify({ error: 'invalid_grant' }), { status: 400 });
  }
  if (u === 'https://discord.com/api/v10/users/@me') {
    const [id, username] = String(new Headers(init.headers).get('Authorization')).slice(10).split('-');
    return new Response(JSON.stringify({ id, username }));
  }
  if (u === 'https://graphql.anilist.co') {
    // like AniList: requests from Cloudflare are turned away, so the helper must not ask it about sequels
    // (those come from the site's season-sequels.json)
    const payload = JSON.parse(init.body || '{}');
    if (payload.query?.includes('relations')) return new Response(JSON.stringify({ errors: [{ message: 'Forbidden' }] }), { status: 403 });
    const auth = String(new Headers(init.headers).get('Authorization') || '');
    const name = auth.startsWith('Bearer tok-') ? auth.slice(11) : null;
    return new Response(JSON.stringify(name ? { data: { Viewer: { name } } } : { errors: [{ message: 'Invalid token' }] }), { status: name ? 200 : 400 });
  }
  if (u === 'https://api.github.com/repos/RyoTsushigawa/anime-schedule') {
    // "owner-key-ends": a key with an end date, which GitHub names in a header
    const key = String(new Headers(init.headers).get('Authorization')), ok = key === 'Bearer owner-key' || key === 'Bearer owner-key-ends';
    return new Response(JSON.stringify(ok ? { permissions: { push: true } } : {}), { status: ok ? 200 : 401,
      headers: key === 'Bearer owner-key-ends' ? { 'github-authentication-token-expiration': '2026-12-25 00:00:00 UTC' } : {} });
  }
  return real(url, init);
};
