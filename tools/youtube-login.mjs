// PC only, once: logs in to the YouTube account that should own the trailer playlists and shows the three
// values for the GitHub secrets YOUTUBE_CLIENT_ID, YOUTUBE_CLIENT_SECRET and YOUTUBE_REFRESH_TOKEN.
//
//   node youtube-login.mjs            (inside the tools folder)
//   node youtube-login.mjs --sheets   the key for the Season Preview voting: only Google Sheets, nothing else
//                                     → GitHub secret SEASON_GOOGLE_REFRESH_TOKEN
//
// Needs tools/youtube-client.json: Google Cloud → APIs & Services → Credentials → your OAuth client
// (type "Desktop app") → Download JSON, saved under that name. Both files stay on the PC; never paste
// their contents anywhere except into the GitHub secrets.
import http from 'node:http';
import { exec } from 'node:child_process';
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = name => join(dirname(fileURLToPath(import.meta.url)), name);
const sheets = process.argv.includes('--sheets');
let raw;
try { raw = JSON.parse(await readFile(here('youtube-client.json'), 'utf8')); }
catch { console.log('No tools/youtube-client.json. Download the OAuth client (Desktop app) as JSON from Google Cloud and save it under that name.'); process.exit(1); }
const { client_id, client_secret } = raw.installed || raw.web || raw;
if (!client_id || !client_secret) { console.log('youtube-client.json has no client_id/client_secret. Is it the OAuth client JSON?'); process.exit(1); }

const state = Math.random().toString(36).slice(2);
const server = http.createServer();
await new Promise(r => server.listen(0, '127.0.0.1', r));
const redirect = `http://127.0.0.1:${server.address().port}`;
const url = 'https://accounts.google.com/o/oauth2/v2/auth?' + new URLSearchParams({
  client_id, redirect_uri: redirect, response_type: 'code', state,
  scope: sheets ? 'https://www.googleapis.com/auth/spreadsheets' : 'https://www.googleapis.com/auth/youtube.force-ssl', access_type: 'offline', prompt: 'consent' });

console.log(sheets ? 'A browser window opens. Log in with the Google account that owns the Guckplan sheet.' : 'A browser window opens. Log in with the YouTube account that should own the playlists.');
console.log('If Google warns "Google hasn\'t verified this app": Advanced → Go to … (unsafe). It is your own app.');
console.log('If no window opens, copy this address into the browser:\n' + url + '\n');
exec(process.platform === 'win32' ? `start "" "${url}"` : `xdg-open "${url}"`);

server.on('request', async (req, res) => {
  const q = new URL(req.url, redirect).searchParams;
  if (!q.get('code') && !q.get('error')) { res.end(); return; }
  const done = text => { res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end(text); server.close(); };
  if (q.get('state') !== state || q.get('error')) { done('Abgebrochen: ' + (q.get('error') || 'falscher Zustand')); console.log('Login cancelled.'); process.exitCode = 1; return; }
  const tok = await (await fetch('https://oauth2.googleapis.com/token', { method: 'POST', body: new URLSearchParams({
    code: q.get('code'), client_id, client_secret, redirect_uri: redirect, grant_type: 'authorization_code' }) })).json();
  if (!tok.refresh_token) { done('Kein Schlüssel erhalten, siehe Konsole.'); console.log('Google gave no refresh token:', tok.error || '', tok.error_description || ''); process.exitCode = 1; return; }
  if (sheets) {
    await writeFile(here('sheets-refresh-token.txt'), tok.refresh_token + '\n');
    done('Fertig. Dieses Fenster kann zu, weiter geht es in der Konsole.');
    console.log('Saved in tools\\sheets-refresh-token.txt. On GitHub (Settings → Secrets and variables → Actions) add it as');
    console.log('  SEASON_GOOGLE_REFRESH_TOKEN');
    console.log('Copy it with: powershell -command "Set-Clipboard (Get-Content sheets-refresh-token.txt -Raw).Trim()"');
    return;
  }
  const me = await (await fetch('https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true', { headers: { Authorization: `Bearer ${tok.access_token}` } })).json().catch(() => ({}));
  await writeFile(here('youtube-refresh-token.txt'), tok.refresh_token + '\n');
  done('Fertig. Dieses Fenster kann zu, weiter geht es in der Konsole.');
  console.log(`Logged in as YouTube channel: ${me.items?.[0]?.snippet?.title || '(no channel found: create one on YouTube first, then run this again)'}\n`);
  console.log('Now on GitHub: anime-schedule → Settings → Secrets and variables → Actions → New repository secret, three times:\n');
  console.log(`  YOUTUBE_CLIENT_ID       ${client_id}`);
  console.log(`  YOUTUBE_CLIENT_SECRET   ${client_secret}`);
  console.log(`  YOUTUBE_REFRESH_TOKEN   (the line in tools\\youtube-refresh-token.txt)\n`);
  console.log('Then run the workflow "Trailer playlists" once (Actions → Trailer playlists → Run workflow).');
});
