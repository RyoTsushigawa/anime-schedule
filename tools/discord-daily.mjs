// Every morning at 09:00 German time: posts today's schedule to Discord, exactly as the Discord
// button on a day heading writes it. The page itself builds the message (Guckplan, AniList, moves,
// delays), so this opens the live site in a headless browser instead of copying its logic.
//
//   node tools/discord-daily.mjs            posts now: as the bot (DISCORD_BOT_TOKEN, with a "Heute raus" button) into
//                                           the channel of DISCORD_WEBHOOK, else through that webhook
//   node tools/discord-daily.mjs --dry-run  only prints the message
//   node tools/discord-daily.mjs --update   after a change to the plan (moves.json, nicknames.json): edits
//                                           today's post so it shows the current plan; no ping, except for a big change
//                                           (the whole evening moved, or two or more shows dropped: tools/day-change.mjs),
//                                           which gets one line, "Plan bearbeitet", that pings the weekday role
//   node tools/discord-daily.mjs --test-edit  posts a test line to DISCORD_WEBHOOK_LOGS and edits it (checks editing works)
//
// daily-post.json remembers today's post (date, Discord message id, channel, text), so --update can find it.
//
// Pinning (optional): with the bot's token in DISCORD_BOT_TOKEN the new post is pinned, the line Discord
// writes about it ("… pinned a message") is deleted, and yesterday's post is unpinned. A webhook can't pin,
// only a bot can; the bot's code isn't involved, only its token. The bot needs "Nachrichten anpinnen" and
// "Nachrichten verwalten" in the channel. Pinning never stops the post: a refusal is only logged.
//
// The Cloudflare helper starts the workflow at 08:50 German time (WAIT_FOR_NINE=true); the run then
// waits for 09:00. GitHub's own timer was too unreliable (hours late, or not at all).
import { chromium } from 'playwright';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { previewLine } from './discord-extras.mjs';
import { tabsFromHtml } from './sheet-backup.mjs';
import { seasonStart } from '../boerse-core.mjs';
import { bigChange } from './day-change.mjs';

const SITE = process.env.SITE_URL || 'https://ryotsushigawa.github.io/anime-schedule/';
const TZ = 'Europe/Berlin';
const POST_HOUR = 9;
// The weekday roles (@Montag … @Sonntag) pinged at the start of that day's post. Discord: Server
// settings → Roles → right-click the role → Copy Role ID (needs Developer Mode under Advanced).
// An empty ID just leaves the ping out.
const DAY_ROLES = {
  Montag: '1093452925554151474',
  Dienstag: '1093454291672502373',
  Mittwoch: '1093454347901349949',
  Donnerstag: '1093454380063260714',
  Freitag: '1093454416016842833',
  Samstag: '1093454437680427100',
  Sonntag: '1093454458316402788',
};
const dryRun = process.argv.includes('--dry-run');
const update = process.argv.includes('--update');
const webhook = process.env.DISCORD_WEBHOOK || '';
const POST_FILE = 'daily-post.json';
const WEEK_FILE = 'week-post.json';
function readRecordedPost() {
  try { return JSON.parse(readFileSync(POST_FILE, 'utf8')); }
  catch (error) {
    if (error.code === 'ENOENT') return null;
    throw new Error('Cannot verify the last Discord post from ' + POST_FILE, { cause: error });
  }
}
// A webhook can edit its own messages: .../webhooks/<id>/<token>/messages/<message id>
const editUrl = (hook, id) => { const u = new URL(hook); u.pathname = u.pathname.replace(/\/$/, '') + '/messages/' + id; return u.href; };
const send = async (url, method, content, mentions) => {
  const res = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ content, allowed_mentions: mentions }) });
  if (!res.ok) throw new Error(`Discord answered ${res.status}: ${(await res.text()).slice(0, 300)}`);
  return res.json();
};

const botToken = process.env.DISCORD_BOT_TOKEN || '';
const API = 'https://discord.com/api/v10';
async function bot(method, path) {
  const res = await fetch(API + path, { method, headers: { Authorization: `Bot ${botToken}`, 'User-Agent': 'DiscordBot (https://github.com/RyoTsushigawa/anime-schedule, 1)' } });
  if (!res.ok) throw new Error(`${method} ${path.replace(/\d{15,}/g, '…')}: Discord answered ${res.status} ${(await res.text()).slice(0, 160)}`);
  return res.status === 204 ? null : res.json();
}
// Pins a message and removes Discord's own "pinned a message" line. Says what happened, never throws.
async function pin(channel, id) {
  if (!botToken) return 'no bot token, not pinned';
  try {
    await bot('PUT', `/channels/${channel}/pins/${id}`);
    await new Promise(r => setTimeout(r, 1500));
    const recent = await bot('GET', `/channels/${channel}/messages?limit=10`);
    const note = recent.find(m => m.type === 6 && m.message_reference?.message_id === id);
    if (note) await bot('DELETE', `/channels/${channel}/messages/${note.id}`);
    return note ? 'pinned, pin notice removed' : 'pinned (no pin notice found)';
  } catch (e) { return 'not pinned: ' + e.message; }
}
// "Heute raus" (and "Später da", "Früher weg") under the post: only a message the bot itself sent can carry a button the bot answers
// (bot/features/absent-message.js, custom_id absmsg:daily:<day>). The bot posts into the webhook's channel;
// without its token, or when Discord refuses, the webhook posts as before (without the button).
// "Später da" / "Früher weg" answer with today's show times to pick from (absmsg:later / absmsg:early).
const awayButton = day => [{ type: 1, components: [['Heute raus', 'daily'], ['Später da', 'later'], ['Früher weg', 'early']]
  .map(([label, action]) => ({ type: 2, style: 2, label, custom_id: `absmsg:${action}:${day}` })) }];
async function botSend(method, path, body) {
  const res = await fetch(API + path, { method, headers: { Authorization: `Bot ${botToken}`, 'Content-Type': 'application/json', 'User-Agent': 'DiscordBot (https://github.com/RyoTsushigawa/anime-schedule, 1)' }, body: JSON.stringify(body) });
  if (!res.ok) throw new Error(`${method} ${path.replace(/\d{15,}/g, '…')}: Discord answered ${res.status} ${(await res.text()).slice(0, 160)}`);
  return res.json();
}
// Only once the bot host has fetched the current bot release (whose code answers the button) does the post
// go out as the bot with the button; until then the webhook posts as before. GitHub counts the zip's downloads,
// and a new release starts again at 0, so an un-updated bot never gets a button it can't answer.
async function botUpdated() {
  try {
    const res = await fetch('https://api.github.com/repos/RyoTsushigawa/anime-schedule/releases/tags/bot-latest', { headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'anime-schedule-daily-post', ...(process.env.GITHUB_TOKEN && { Authorization: 'Bearer ' + process.env.GITHUB_TOKEN }) }, signal: AbortSignal.timeout(15000) });
    const zip = res.ok ? (await res.json()).assets?.find(a => /^bot-update-[\w.-]+\.zip$/.test(a.name)) : null;
    return { ok: (zip?.download_count || 0) > 0, what: zip ? `${zip.name} downloaded ${zip.download_count}×` : 'no bot release found' };
  } catch (e) { return { ok: false, what: 'bot release not readable: ' + e.message }; }
}
async function webhookChannel() {
  const res = await fetch(webhook);
  if (!res.ok) throw new Error('webhook answered ' + res.status);
  return (await res.json()).channel_id;
}
async function unpin(channel, id) {
  if (!botToken || !channel || !id) return '';
  try { await bot('DELETE', `/channels/${channel}/pins/${id}`); return 'unpinned the previous post'; }
  catch (e) { return 'previous post not unpinned: ' + e.message; }
}

if (process.argv.includes('--test-edit')) {
  const logs = process.env.DISCORD_WEBHOOK_LOGS || '';
  if (!logs) { console.log('The secret DISCORD_WEBHOOK_LOGS is missing or empty.'); process.exit(1); }
  const first = await send(logs + (logs.includes('?') ? '&' : '?') + 'wait=true', 'POST', '🧪 Test (1/2): diese Nachricht wird gleich bearbeitet.', { parse: [] });
  await new Promise(r => setTimeout(r, 3000));
  await send(editUrl(logs, first.id), 'PATCH', '🧪 Test (2/2): bearbeitet. So aktualisiert sich der Tagespost, ohne neue Nachricht und ohne Ping.', { parse: [] });
  console.log('Posted a test line and edited it.');
  if (botToken) {
    console.log('Pin test: ' + await pin(first.channel_id, first.id));
    await new Promise(r => setTimeout(r, 8000));
    console.log('Pin test: ' + (await unpin(first.channel_id, first.id) || 'nothing to unpin'));
  } else console.log('Pin test skipped: no DISCORD_BOT_TOKEN.');
  process.exit(0);
}

const berlin = (d = new Date()) => {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', {
    timeZone: TZ, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', timeZoneName: 'shortOffset',
  }).formatToParts(d).map(x => [x.type, x.value]));
  return { ...p, offset: Number(/GMT([+-]\d+)/.exec(p.timeZoneName)?.[1] || 0) };
};

const waitForNine = process.env.WAIT_FOR_NINE === 'true';
const todayIso = (() => { const b = berlin(); return `${b.year}-${b.month}-${b.day}`; })();
const posted = readRecordedPost();
const recordedToday = posted?.date === todayIso && !!posted.id;
if (update && !recordedToday) {
  console.log("Today's post isn't out yet (or wasn't recorded); nothing to update.");
  process.exit(0);
}
if (!update && !dryRun && recordedToday) {
  console.log("Today's post is already recorded; nothing posted.");
  process.exit(0);
}
if (!dryRun && !webhook) {
  console.log('No DISCORD_WEBHOOK secret set; nothing posted.');
  process.exit(0);
}

const browser = await chromium.launch();
try {
  // bypassCSP: the page's security rules forbid code from outside, which would block the checks below
  const page = await browser.newPage({ timezoneId: TZ, locale: 'de-DE', bypassCSP: true });
  page.on('pageerror', e => console.log('page error:', e.message));
  // After a change the published copy lags a minute or more behind: the plan's own files come from this checkout.
  if (update) await page.route(u => u.href.startsWith(SITE) && /\/(moves|nicknames)\.json$/.test(u.pathname), r => {
    const file = new URL(r.request().url()).pathname.split('/').pop();
    return existsSync(file) ? r.fulfill({ path: file, contentType: 'application/json' }) : r.continue();
  });
  await page.goto(SITE, { waitUntil: 'load', timeout: 60_000 });
  // the page's own globals: everything loaded and this week's schedule drawn
  await page.waitForFunction(() => typeof ready !== 'undefined', null, { timeout: 60_000 });
  await page.evaluate(() => ready);
  await page.waitForFunction(() => lastWeekRender && lastWeekRender[1].getTime() === weekStart(0).getTime(),
    null, { timeout: 180_000, polling: 1000 });

  // a GitHub run can start early: wait for 09:00 so "Heute" and any late moves/delays are right
  const t = berlin();
  const wait = ((POST_HOUR - Number(t.hour)) * 3600 - Number(t.minute) * 60 - Number(t.second)) * 1000;
  if (!dryRun && waitForNine && wait > 0) {
    console.log(`Waiting ${Math.round(wait / 60000)} min until ${POST_HOUR}:00 German time.`);
    await page.waitForTimeout(wait);
    await page.evaluate(() => Promise.all([loadMoves(),
      fetch('nicknames.json', { cache: 'no-cache' }).then(r => r.json())
        .then(j => { if (typeof applyNickFile === 'function') applyNickFile(j); else { nicknames = cleanNicknames(j.names); emotes = cleanEmotes(j.emotes); } }).catch(() => {})]));
  }

  // same steps as the Discord button in app.js, nicknames (nicknames.json) included
  const today = await page.evaluate(async () => {
    await nicknamesReady;
    const day = discordDay(isoDay(new Date()));
    if (!day) return null;
    const fmt = ms => new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
    const shows = day.groups.map(g => ({
      time: fmt(g[0].watchAt - (g[0].delay || 0) * 60000),
      planned: fmt(g[0].plannedAt ?? g[0].watchAt),
      at: fmt(g[0].watchAt),
      name: [...new Set(g.map(r => nickOf(r)))].join(' / ')
    }));
    return { message: discordMessage(day), empty: !day.groups.length, shows };
  });
  if (!today) throw new Error('Today is missing from the rendered week.');
  // the whole week too, for the bot's weekday commands (/montag … /sonntag, opt-in there): the same text as the
  // Discord button, always "Am <Wochentag>" since a command is posted on any day. Written only when it changed.
  const weekTexts = await page.evaluate(() => {
    const out = {};
    for (let i = 0; i < 7; i++) {
      const d = new Date(lastWeekRender[1]); d.setDate(d.getDate() + i);
      const day = discordDay(isoDay(d));
      if (day) out[isoDay(d)] = discordMessage(day).replace(/^(Heute|Morgen)(?= steh)/, 'Am ' + dayName(d));
    }
    return out;
  }).catch(e => { console.log('Week texts skipped: ' + e.message); return null; });
  const saveWeek = () => {
    if (!weekTexts || !Object.keys(weekTexts).length) return;
    let before = null; try { before = JSON.parse(readFileSync(WEEK_FILE, 'utf8')).days; } catch {}
    if (JSON.stringify(before) === JSON.stringify(weekTexts)) return;
    writeFileSync(WEEK_FILE, JSON.stringify({ updated: new Date().toISOString(), days: weekTexts }, null, 1) + '\n');
    console.log('Week texts saved for the bot.');
  };
  let message = today.message;
  // Explicit opt-in only: see AGENTS.md. New daily-post content needs the user's specific agreement.
  // Before a new season: who still has open Season Preview votes. The Börse stays on the site.
  const extras = [];
  try {
    const tabs = tabsFromHtml(await page.evaluate(async () => (await fetch(SHEET + '/htmlview')).text()));
    for (const tab of tabs.filter(t => /^(Winter|Frühling|Sommer|Herbst) \d{4}$/.test(t.name))) {
      const days = (seasonStart(tab.name) - Date.now()) / 86400000;
      if (days > 0 && days <= 14) extras.push(previewLine(tab.name, await page.evaluate(gid => sheetRows(gid), tab.gid), Date.now(), SITE));
    }
  } catch (e) { console.log('Season Preview line skipped: ' + e.message); }
  const extra = extras.filter(Boolean).join('\n');
  // Discord takes 2000 characters; the schedule always comes first
  if (extra && message.length + extra.length < 1900) message += '\n\n' + extra;
  const weekday = new Intl.DateTimeFormat('de-DE', { timeZone: TZ, weekday: 'long' }).format(new Date());
  const role = DAY_ROLES[weekday];
  // nothing planned: the note goes out, but nobody is pinged for it
  if (role && !today.empty) message = `<@&${role}>\n\n${message}`;
  console.log(message);
  if (dryRun) {
    // the rest of the week too, as the Discord button would write it, to check the run reads the plan
    const week = await page.evaluate(() => [0, 1, 2, 3, 4, 5, 6].map(i => {
      const d = new Date(lastWeekRender[1]); d.setDate(d.getDate() + i);
      const day = discordDay(isoDay(d));
      return day ? `--- ${isoDay(d)} ---\n${discordMessage(day)}` : `--- ${isoDay(d)}: missing ---`;
    }));
    console.log('\nThis week (dry run only):\n' + week.join('\n'));
    if (update) console.log(posted.text === message ? '\nUpdate: the post is still right.' : '\nUpdate: the post would be edited.');
    if (update) { const t = berlin(); console.log('Big change: ' + (bigChange(posted.shows, today.shows, `${t.hour}:${t.minute}`) || 'none')); }
    process.exit(0);
  }

  saveWeek();
  if (update) {
    if (posted.text === message && JSON.stringify(posted.shows || null) === JSON.stringify(today.shows)) {
      console.log('The post is still right; nothing edited.');
      process.exit(0);
    }
    // an edit never pings, so nobody is notified twice
    if (posted.text !== message) {
      if (posted.via === 'bot') await botSend('PATCH', `/channels/${posted.channel}/messages/${posted.id}`, { content: message, allowed_mentions: { parse: [] } });
      else await send(editUrl(webhook, posted.id), 'PATCH', message, { parse: [] });
    }
    writeFileSync(POST_FILE, JSON.stringify({ ...posted, text: message, shows: today.shows, edited: new Date().toISOString() }, null, 1) + '\n');
    console.log(posted.text !== message ? "Edited today's post." : "Updated today's schedule metadata.");
    // a big change gets one short line that pings the weekday role (small ones only edit the post)
    const t = berlin(), change = role && !today.empty ? bigChange(posted.shows, today.shows, `${t.hour}:${t.minute}`) : null;
    if (change) {
      const line = `<@&${role}> Plan bearbeitet`; // the edited post above says what changed
      try {
        if (posted.via === 'bot') await botSend('POST', `/channels/${posted.channel}/messages`, { content: line, allowed_mentions: { roles: [role] } });
        else await send(webhook, 'POST', line, { roles: [role] });
        console.log('Pinged for a big change: ' + change);
      } catch (e) { console.log('Change ping failed: ' + e.message); }
    }
    process.exit(0);
  }

  // role pings (e.g. Sophie's) go through, @everyone/@here never
  let sent = null, via = 'webhook';
  const ready = botToken ? await botUpdated() : { ok: false, what: 'no bot token' };
  console.log('"Heute raus" button: ' + (ready.ok ? 'on' : 'off') + ' (' + ready.what + ')');
  if (ready.ok) try {
    sent = await botSend('POST', `/channels/${await webhookChannel()}/messages`, { content: message, allowed_mentions: { parse: ['roles', 'users'] }, components: awayButton(todayIso) });
    via = 'bot';
  } catch (e) { console.log('Bot post failed, the webhook posts instead (no "Heute raus" button): ' + e.message); }
  sent ||= await send(webhook + (webhook.includes('?') ? '&' : '?') + 'wait=true', 'POST', message, { parse: ['roles', 'users'] });
  writeFileSync(POST_FILE, JSON.stringify({ date: todayIso, id: sent.id, channel: sent.channel_id, via, text: message, shows: today.shows }, null, 1) + '\n');
  // the new post is pinned, the one from the day before is let go
  const pinned = await pin(sent.channel_id, sent.id);
  console.log('Pin: ' + pinned);
  if (pinned.startsWith('pinned') && posted?.id && posted.id !== sent.id) console.log('Pin: ' + await unpin(posted.channel || sent.channel_id, posted.id));
  console.log('Posted to Discord.');
} finally {
  await browser.close();
}


