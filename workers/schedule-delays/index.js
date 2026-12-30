// Cloudflare Worker: lets every visitor of the schedule add or remove a "Verspätung" without the
// GitHub key. It keeps the key secret and only ever changes the "delays" and "absent" lists in moves.json,
// and only with checked values (a show, whole minutes, a short reason, a day from yesterday to a week ahead;
// for absences: names, days from yesterday to about a year ahead, optionally "from"/"until" a time and a
// short reason (v21: typed freely, one line up to 60 characters, no links; escaped in Discord, no pings);
// weekly absences as rules in "absentRules": a name, weekdays, a start, an optional end and exceptions;
// v22: absences for single episodes in "absentShows": [{ day, person, show, title }], one person and day at a time).
// v30 (Bearbeitungsrechte): moving and skipping shows ("moves" in moves.json) needs a sign-in with Discord, AniList or
// MyAnimeList (never a PIN), checked by the votes helper: the owner (OWNER) or a person in moves.json "editors"
// ({ person, at }). Only the owner changes "editors" and the delay reasons. No GitHub key or editor link in a browser.
// v31 "Anime hinzufügen": from the owner or an editor, a new show goes into a Guckplan tab (the votes helper writes
// the row, over the service binding VOTES) and into moves.json "addedShows", which the Plan reads for the show's
// airings (an AniList id, or a weekly schedule of its own for shows AniList doesn't have).
// v35: the bot's "Zeiten beibehalten" after an absence (`botPauses`), the same entry as the switch on a day in the Plan.
// v36: a show's official release time, noted in the Plan by the owner or an editor (`release`): one entry per show in
// moves.json "releases" ({ id, title, offset in seconds after the Japanese time, service, by, at }).
// The reason must be one from moves.json "reasons" (edited on the site with the GitHub key; the bot
// picks its random reason there too): nothing typed, so no names or jokes about real people. Without a
// list there, REASONS (the same as DELAY_REASONS in app.js) counts and is written in.
// Not uploaded to the site; it runs on Cloudflare (free plan). Setup in README.md, "Verspätungen für alle".
// Deployed by .github/workflows/schedule-delays-deploy.yml when this folder changes on main (secrets stay on Cloudflare).
// Secrets (Settings → Variables and Secrets, type Secret):
//   GITHUB_TOKEN     fine-grained token for RyoTsushigawa/anime-schedule, Contents: Read and write (required)
//   DISCORD_WEBHOOK  a channel's webhook address: every saved or removed delay or absence is posted there (optional)
//   DISCORD_WEBHOOK_ABSENCE   the planning channel's webhook: absences for LATER days are posted there. An absence
//                    for today gets no message of its own: the daily post in the schedule channel is edited
//                    and lists it. Without this secret, later days go to DISCORD_WEBHOOK as before (optional)
//   DISCORD_TEST_WEBHOOK  the bot test channel's webhook: requests marked "test": true (tools/delay-e2e.mjs)
//                    are posted only there, never in the real channel; without it they aren't posted (optional)
// Cron triggers (wrangler.toml): "50 6,7 * * *" and "30 15 * * *" (v23: the afternoon
// LiveChart status). "50 6,7 * * *": At 08:50 German time it starts
// the daily Discord post on GitHub (GitHub's own timer is hours late or skips days). Uses GITHUB_TOKEN.
// At any other time it only starts a rehearsal that posts nothing (for testing: add a cron a few minutes ahead).
//   DISCORD_LINK_KEY  signs the bot's Discord list on its way to the votes helper; set by the deploy workflow,
//                    derived from the Cloudflare token like the votes helper's copy (optional)
//   BOT_KEY         a long random password (16+ characters, 32+ is better) the Discord bot signs its /delay requests
//                    with; the key itself never travels (optional)
// Raised with every change; the weekly delay check compares it with this file to spot an old copy on Cloudflare
const HELPER_VERSION = '36';
const REPO = 'RyoTsushigawa/anime-schedule';
const ORIGIN = 'https://ryotsushigawa.github.io';
const DAY = 86400000;
// Discord user pinged when the daily post could not be started
const OWNER_ID = '255387990136848385';
// the person who gives out the Bearbeitungsrechte (the votes helper's BOARD_OWNER)
const OWNER = 'Ryo';

const fromBase64 = s => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/\s/g, '')), c => c.charCodeAt(0)));
function toBase64(text) {
  let binary = '';
  for (const byte of new TextEncoder().encode(text)) binary += String.fromCharCode(byte);
  return btoa(binary);
}
const clean = (s, max) => typeof s === 'string' ? s.replace(/[\u0000-\u001f\u007f<>]/g, '').trim().slice(0, max) : '';
const CLOCK = /^([01]\d|2[0-3]):[0-5]\d$/;
const LINK = /https?:|www\.|discord\.gg|\]\(|[a-z0-9-]+\.(com|net|org|de|gg|io|ly|me|xyz|ru|co)\b/i;
// Room for a few weeks of absences at once; a delay is far smaller
const MAX_BODY = 65536;
// The bot's backup German run sends streams-de.json and seasons.json (together about 200 KB)
const MAX_BOT_BODY = 1500000;
// The backup run only replaces the PC's German data when that is older than this (the PC runs weekly)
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

const GERMAN_FRESH = 7 * DAY;
// The default reasons. Keep it the same as DELAY_REASONS in app.js (a test checks).
const REASONS = ['Verzögerungen im Betriebsablauf', 'Verspätung eines vorausfahrenden Zuschauers',
  'Reparatur am Gaming-Stuhl', 'Personen im Gleis (Küche)', 'Warten auf Anschlussreisende', 'Technische Störung am Monitor',
  'Signalstörung im WLAN', 'Kurzfristiger Personalausfall', 'Unwetter: Pizza noch im Ofen', 'Notarzteinsatz am Snackregal',
  'Weichenstörung in der Mikrowelle', 'Polizeieinsatz: Maus vermisst', 'Bauarbeiten am Discord-Server',
  'Tiere auf der Strecke (Katze auf der Tastatur)', 'Hohes Reiseaufkommen im Bad', 'Geänderte Wagenreihung',
  'Stellwerksstörung am Router', 'Verspätete Bereitstellung des Zuschauers', 'Unerwartete Updates (Windows)',
  'Ein Zuschauer steckt noch im Bus fest', 'Kopfhörer werden noch geladen', 'Wartung des Snackvorrats',
  'Probleme bei der Parkplatzsuche',
  // Internet
  'Baum in der Internetleitung', 'Bagger hat das Glasfaserkabel gefunden', 'Router wird neu gestartet (zum dritten Mal)',
  'Ping-Stau auf der Datenautobahn', 'Buffering im Gegenverkehr', 'Paketverlust zwischen Router und PC',
  'WLAN-Signal hängt im Treppenhaus fest', 'Discord-Update wird installiert', 'Discord-Stream ruckelt (Pixelbrei)',
  'Streamingdienst verlangt erneut das Passwort', 'Crunchyroll lädt nur in 240p', 'Bildschirmfreigabe zeigt nur Schwarz',
  'DNS-Störung im Stellwerk', 'Downloadgeschwindigkeit auf Bahn-WLAN-Niveau', 'Techniker ist informiert',
  'Mikrofon steht noch auf stumm', 'Solutions30 macht 30 Probleme',
  // Anime
  'Eine Isekai-Reise dauert länger als geplant', 'Ein Truck-kun ist auf der Strecke liegen geblieben',
  'Opening wird noch ein letztes Mal angehört', 'Filler-Folge im Betriebsablauf', 'Zoro sucht noch den Weg zum Bahnhof',
  'Ein Charakter hält noch seinen Power-up-Monolog',
  'Flashback auf der Strecke', 'Tsundere weigert sich zuzugeben, dass sie mitschauen will',
  'Training im Hyperbolischen Zeitraum dauert noch', 'Ein Zuschauer wurde von einem Stand angegriffen',
  'Beach-Folge: Zuschauer trocknen noch ab', 'Ein Zuschauer musste erst noch das Manga-Kapitel lesen',
  'Endlose Abspannszene: es kommt bestimmt noch was', 'Gruppenbild für die Season-Abschluss-Party',
  // Watchers
  'Ein Zuschauer ist am Schreibtisch eingeschlafen', 'Ein Zuschauer schaut noch die Folge von letzter Woche nach',
  'Uneinigkeit über Sub oder Dub', 'Abstimmung über die Snackauswahl läuft', 'Zuschauer im Gleisbett des Kühlschranks',
  'Ein Zuschauer sucht noch seine Lieblingsdecke', 'Verspätete Ankunft aus dem Homeoffice', 'Ein Zuschauer hat Spoiler gelesen und muss sich erholen',
  'Bereitstellung des Lieferdienstes verzögert sich', 'Ein Zuschauer ist im Gacha-Spiel hängen geblieben',
  'Haustier fordert Aufmerksamkeit', 'Zuschauer im falschen Discord-Kanal', 'Ein Zuschauer muss noch „nur kurz“ etwas erledigen', 'Escanor'];

// The bot never sends its key. It signs each request: X-Bot-Time (milliseconds) and X-Bot-Signature,
// HMAC-SHA256 of "<time>.<body>" with the key, in hex. A signature counts for 5 minutes and only
// once, so a copied request can't be used again or changed.
const usedSignatures = new Map();
async function hmacHex(key, text) {
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return [...new Uint8Array(await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(text)))].map(b => b.toString(16).padStart(2, '0')).join('');
}
async function signedByBot(request, text, key, now = Date.now()) {
  const time = request.headers.get('X-Bot-Time') || '', signature = request.headers.get('X-Bot-Signature') || '';
  if (!key || key.length < 16 || !/^\d{13}$/.test(time) || !/^[0-9a-f]{64}$/.test(signature)) return false;
  if (Math.abs(now - Number(time)) > 300000) return false;
  if (!sameKey(signature, await hmacHex(key, `${time}.${text}`))) return false;
  for (const [s, t] of usedSignatures) if (t < now - 600000) usedSignatures.delete(s);
  if (usedSignatures.has(signature)) return false;
  usedSignatures.set(signature, now);
  return true;
}

// Two signatures compared in constant time, so the right letters can't be guessed by timing
function sameKey(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

// A light brake against someone sending changes in a loop: at most 30 per 10 minutes from one
// address (per Cloudflare instance, kept only in memory, never saved). The bot has its key instead.
const recent = new Map();
function tooMany(ip, now = Date.now()) {
  if (!ip) return false;
  const times = (recent.get(ip) || []).filter(t => t > now - 600000);
  times.push(now);
  recent.set(ip, times);
  if (recent.size > 5000) recent.clear();
  return times.length > 30;
}

// A new delay, or the reason it's refused. A show is the page's key for it, or "@20:00" from the bot,
// which only knows the times of the day's plan. "at" is the planned start ("20:00"): from then on
// everything comes later (the bot's status reads it).
const reasonsIn = file => Array.isArray(file.reasons) && file.reasons.length && file.reasons.every(r => typeof r === 'string') ? file.reasons : REASONS;
function checked(add) {
  if (!add || typeof add !== 'object') return 'keine Verspätung';
  const day = Date.parse(add.day);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(add.day) || !(day > Date.now() - 2 * DAY && day < Date.now() + 8 * DAY)) return 'ungültiger Tag';
  const byTime = typeof add.show === 'string' && add.show[0] === '@' && CLOCK.test(add.show.slice(1));
  if (!byTime && !/^[a-z0-9]{1,120}$/.test(add.show)) return 'ungültige Serie';
  if (!Number.isInteger(add.minutes) || add.minutes < 1 || add.minutes > 99999) return 'ungültige Minutenzahl';
  const reason = clean(add.reason, 80), title = clean(add.title, 120);
  if (!reason) return 'Grund fehlt';
  // Everything ends up in the Discord channel: no links, so nobody can slip a fake one in there
  if (LINK.test(reason) || LINK.test(title)) return 'keine Links';
  const at = byTime ? add.show.slice(1) : CLOCK.test(add.at) ? add.at : undefined;
  return { id: /^[a-z0-9]{4,12}$/.test(add.id) ? add.id : Math.random().toString(36).slice(2, 10), day: add.day, show: add.show, title, minutes: add.minutes, reason, ...(at && { at }) };
}

// Absences ("Abwesenheiten"), sent by the site's calendar and the bot's /abwesend:
// { absent: [{ day, people, from?, until?, maybe? }], days: [...] } replaces everything stored for those days.
// from "21:00": away from then on; until "20:00": only there from then on; neither: the whole day;
// maybe: true (whole day only): "spontan da", not planned with but might turn up.
const NAME = /^[\p{L}\p{N} ._'-]{1,40}$/u;
function checkedAbsent(op) {
  const days = Array.isArray(op.days) ? [...new Set(op.days)] : [];
  const rules = op.rules !== undefined ? checkedRules(op.rules) : null;
  if (typeof rules === 'string') return rules;
  if ((!days.length && !rules) || days.length > 92) return 'ungültige Tage';
  for (const d of days) {
    const t = typeof d === 'string' ? Date.parse(d) : NaN;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || !(t > Date.now() - 2 * DAY && t < Date.now() + 400 * DAY)) return 'ungültiger Tag';
  }
  if (!Array.isArray(op.absent) || op.absent.length > 400) return 'ungültige Abwesenheiten';
  const absent = [];
  for (const x of op.absent) {
    if (!x || typeof x !== 'object' || !days.includes(x.day)) return 'Abwesenheit an einem anderen Tag';
    const people = Array.isArray(x.people) ? [...new Set(x.people.map(p => clean(p, 40)))] : [];
    if (!people.length || people.length > 30 || people.some(p => !NAME.test(p) || LINK.test(p))) return 'ungültiger Name';
    if ((x.from !== undefined && !CLOCK.test(x.from)) || (x.until !== undefined && !CLOCK.test(x.until)) || (x.from && x.until)) return 'ungültige Uhrzeit';
    if (x.maybe !== undefined && (x.maybe !== true || x.from || x.until)) return 'ungültiges „spontan da“';
    // v21: an optional reason, free text: one line, at most 60 characters, no links
    const reason = x.reason === undefined ? '' : typeof x.reason === 'string' ? clean(x.reason.replace(/[<>]/g, ''), 60) : null;
    if (reason === null || (reason && (LINK.test(reason) || /@(everyone|here)/i.test(reason)))) return 'ungültiger Grund';
    absent.push({ day: x.day, people, ...(x.from && { from: x.from }), ...(x.until && { until: x.until }), ...(x.maybe && { maybe: true }), ...(reason && { reason }) });
  }
  return { days, absent, rules };
}
// v22: away for single episodes ("Nur Folgen" on the site): { day, person, shows: [{ show, title }] } replaces that
// person's single-episode absences on that day (an empty list removes them).
function checkedShowAbsence(x) {
  if (!x || typeof x !== 'object') return 'ungültige Folgen';
  const t = typeof x.day === 'string' ? Date.parse(x.day) : NaN;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(x.day) || !(t > Date.now() - 2 * DAY && t < Date.now() + 400 * DAY)) return 'ungültiger Tag';
  const person = clean(x.person, 40);
  if (!NAME.test(person) || LINK.test(person)) return 'ungültiger Name';
  if (!Array.isArray(x.shows) || x.shows.length > 20) return 'ungültige Folgen';
  const shows = [];
  for (const s of x.shows) {
    const show = clean(s?.show, 120), title = clean(s?.title, 120);
    if (!show || LINK.test(show) || LINK.test(title)) return 'ungültige Folge';
    if (!shows.some(o => o.show === show)) shows.push({ show, title: title || show });
  }
  return { day: x.day, person, shows };
}
// Weekly absences ("Wiederkehrend" on the site), the whole list at once (it replaces "absentRules"):
// [{ id, person, weekdays: [0 = Mo … 6 = So], start, end?, from? | until? | maybe?, skip?: [days it doesn't apply] }]
// Rules that ended more than two days ago are dropped, like single days; so are past exceptions.
const ISO = /^\d{4}-\d{2}-\d{2}$/;
const isDay = d => typeof d === 'string' && ISO.test(d) && !Number.isNaN(Date.parse(d));
function checkedRules(list) {
  if (!Array.isArray(list) || list.length > 60) return 'ungültige Wiederholungen';
  const out = [], ids = new Set();
  for (const r of list) {
    if (!r || typeof r !== 'object' || typeof r.id !== 'string' || !/^[a-z0-9]{4,12}$/.test(r.id) || ids.has(r.id)) return 'ungültige Wiederholung';
    ids.add(r.id);
    const person = clean(r.person, 40);
    if (!NAME.test(person) || LINK.test(person)) return 'ungültiger Name';
    const weekdays = Array.isArray(r.weekdays) ? [...new Set(r.weekdays)].sort() : [];
    if (!weekdays.length || weekdays.some(w => !Number.isInteger(w) || w < 0 || w > 6)) return 'ungültige Wochentage';
    if (!isDay(r.start) || Date.parse(r.start) > Date.now() + 400 * DAY) return 'ungültiger Start';
    if (r.end !== undefined && (!isDay(r.end) || r.end < r.start)) return 'ungültiges Ende';
    if ((r.from !== undefined && !CLOCK.test(r.from)) || (r.until !== undefined && !CLOCK.test(r.until)) || (r.from && r.until)) return 'ungültige Uhrzeit';
    if (r.maybe !== undefined && (r.maybe !== true || r.from || r.until)) return 'ungültiges „spontan da“';
    if (r.skip !== undefined && (!Array.isArray(r.skip) || r.skip.length > 120 || r.skip.some(d => !isDay(d)))) return 'ungültige Ausnahmen';
    if (r.end && Date.parse(r.end) < Date.now() - 2 * DAY) continue;
    const skip = [...new Set(r.skip || [])].filter(d => Date.parse(d) > Date.now() - 2 * DAY).sort();
    out.push({ id: r.id, person, weekdays, start: r.start, ...(r.end && { end: r.end }), ...(r.from && { from: r.from }), ...(r.until && { until: r.until }), ...(r.maybe && { maybe: true }), ...(skip.length && { skip }) });
  }
  return out;
}
// What changed in the weekly absences, as lines for Discord. today: changed exceptions for today get no line
// (the daily post is edited and lists them)
const WD = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
function ruleLines(before, after, today) {
  const kind = r => r.maybe ? 'spontan da' : r.from ? `weg ab ${r.from}` : r.until ? `da ab ${r.until}` : '';
  const what = r => `jeden ${r.weekdays.map(w => WD[w]).join(', ')}${kind(r) ? ` (${kind(r)})` : ''}${r.start > today ? ` · ab ${shortDay(r.start)}` : ''} · ${r.end ? `bis ${shortDay(r.end)}` : 'bis auf Weiteres'}`;
  const core = r => JSON.stringify([r.person, r.weekdays, r.start, r.end, r.from, r.until, r.maybe]);
  const old = new Map((before || []).map(r => [r.id, r])), now = new Map(after.map(r => [r.id, r]));
  // one line per text, with every name it applies to
  const lines = new Map();
  const add = (word, rest, person) => { const key = `${word}|${rest}`; lines.set(key, [...lines.get(key) || [], person]); };
  for (const r of after) {
    const was = old.get(r.id);
    if (!was) { add('🔁 Abwesend', what(r), r.person); continue; }
    if (core(was) !== core(r)) { add('🔁 Geändert', what(r), r.person); continue; }
    const before = new Set(was.skip || []), skip = new Set(r.skip || []);
    for (const d of skip) if (!before.has(d) && d !== today) add('↩️ Doch da', shortDay(d), r.person);
    for (const d of before) if (!skip.has(d) && d !== today && Date.parse(d) > Date.now() - DAY) add('🙋 Abwesend', `${shortDay(d)}${kind(r) ? ` (${kind(r)})` : ''}`, r.person);
  }
  for (const r of before || []) if (!now.has(r.id)) add('↩️ Wiederholung beendet', `jeden ${r.weekdays.map(w => WD[w]).join(', ')}`, r.person);
  return [...lines].map(([key, people]) => { const [word, rest] = key.split('|'); return `${word}: ${[...new Set(people)].map(p => `**${escapeText(p)}**`).join(', ')} · ${rest}`; }).join('\n');
}
// What changed, as lines for Discord: "🙋 Abwesend: Sophie · Di 10.11.–Do 12.11. (weg ab 21:00)"
const shortDay = d => new Intl.DateTimeFormat('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit', timeZone: 'UTC' }).format(new Date(d + 'T12:00:00Z'));
function dayRanges(days) {
  const runs = [];
  for (const d of [...days].sort()) {
    const last = runs.at(-1);
    if (last && Date.parse(d) - Date.parse(last[1]) === DAY) last[1] = d; else runs.push([d, d]);
  }
  return runs.map(([a, b]) => a === b ? shortDay(a) : `${shortDay(a)}–${shortDay(b)}`).join(', ');
}
function absentLines(before, after) {
  const keys = list => new Set(list.flatMap(x => x.people.map(p => [p, [x.maybe ? 'spontan da' : x.from ? `weg ab ${x.from}` : x.until ? `da ab ${x.until}` : '', (x.reason || '').replace(/\|/g, '/')].filter(Boolean).join(', '), x.day].join('|'))));
  const was = keys(before), now = keys(after);
  const lines = (from, other, word) => {
    const groups = new Map();
    for (const k of from) if (!other.has(k)) {
      const [p, c, d] = k.split('|');
      groups.set(`${p}|${c}`, [...groups.get(`${p}|${c}`) || [], d]);
    }
    return [...groups].map(([g, days]) => { const [p, c] = g.split('|'); return `${word}: **${escapeText(p)}** · ${dayRanges(days)}${c ? ` (${escapeText(c)})` : ''}`; });
  };
  return [...lines(now, was, '🙋 Abwesend'), ...lines(was, now, '↩️ Doch da')].join('\n').slice(0, 1900);
}
const escapeText = s => String(s || '').replace(/[\\*_~`|>#@]/g, c => '\\' + c);

// One line in the Discord channel. Mentions are switched off, so a title or reason can't ping anyone.
const berlinDay = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin' }).format(new Date());
const dayLabel = d => d === berlinDay() ? '' : ` (${new Intl.DateTimeFormat('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit', timeZone: 'UTC' }).format(new Date(d + 'T12:00:00Z'))})`;
function discordLine(add, replaced, removed) {
  // Only how much later, no show or time ("ab 20:30" read like the new start). The reason stays on the site.
  if (add) return `⏰ Verspätung${replaced ? ' geändert' : ''}${dayLabel(add.day)}: **${add.minutes} Minuten**. Wir bitten um Entschuldigung.`;
  return `✅ Verspätung aufgehoben${dayLabel(removed.day)}.`;
}
// Posts one line; says how it went ("sent", "no webhook", "not a webhook address", "Discord 404", …),
// which a test request gets back (never the address itself). The delay is saved either way.
async function tellDiscord(env, text, test = false, pingUser = '', later = false) {
  const hook = String((test ? env.DISCORD_TEST_WEBHOOK : later && (env.DISCORD_WEBHOOK_ABSENCE || env.DISCORD_WEBHOOK_ABSENCES) || env.DISCORD_WEBHOOK) || '').trim();
  if (!hook) return 'no webhook';
  if (!/^https:\/\/((ptb|canary)\.)?(discord|discordapp)\.com\/api(\/v\d+)?\/webhooks\/\d+\/[\w-]+\/?$/.test(hook)) return 'not a webhook address';
  try {
    const res = await fetch(hook, { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content: text, allowed_mentions: pingUser ? { users: [pingUser] } : { parse: [] } }) });
    return res.ok ? 'sent' : `Discord ${res.status}`;
  } catch {
    return 'Discord not reachable';
  }
}

// 08:50 in Germany: start the daily Discord post (.github/workflows/discord-daily.yml waits for 09:00).
// The cron fires at 06:50 and 07:50 UTC; the one that is 08:50 in Germany (summer or winter) posts.
// At any other time it is a rehearsal ("dry_run"): GitHub only writes the message into the run's log.
// v23: the rehearsal goes out as discord-daily-rehearsal, which only the daily post listens to (the other morning jobs
// no longer start just to skip). The 15:30 UTC trigger starts the afternoon LiveChart status (livechart-status).
async function startDailyPost(env, cron = '') {
  const hour = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Berlin', hour: '2-digit', hourCycle: 'h23' }).format(new Date());
  const afternoon = cron === '30 15 * * *';
  const dryRun = !afternoon && hour !== '08';
  const eventType = afternoon ? 'livechart-status' : dryRun ? 'discord-daily-rehearsal' : 'discord-daily';
  let problem = '';
  try {
    const res = await fetch(`https://api.github.com/repos/${REPO}/dispatches`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.GITHUB_TOKEN}`, Accept: 'application/vnd.github+json', 'User-Agent': 'anime-schedule-delays', 'Content-Type': 'application/json' },
      body: JSON.stringify({ event_type: eventType, client_payload: { dry_run: dryRun } }),
    });
    if (!res.ok) problem = `GitHub ${res.status}: ${clean(String((await res.json().catch(() => ({})))?.message || ''), 120)}`;
  } catch (e) { problem = `GitHub not reachable: ${e.message}`; }
  if (problem) {
    console.log('Daily post not started:', problem);
    // into the logs (bot test) channel, with a ping for the owner
    await tellDiscord(env, `<@${OWNER_ID}> ⚠️ ${afternoon ? 'LiveChart-Lauf' : 'Tagespost'} nicht gestartet (${problem.replace(new RegExp(LINK.source, 'gi'), '…')})`, true, OWNER_ID);
  }
}

// A Verspätung from the page needs a sign-in: the votes helper checks it (AniList/MAL/Discord token or name + PIN)
const SIGN_IN_HEADERS = ['X-Group-Code', 'X-AniList-Token', 'X-MAL-Token', 'X-Discord-Token', 'X-Person', 'X-Person-Pin'];
async function signedIn(request, env, person) {
  if (!env.VOTES) return { status: 503, error: 'Anmeldeprüfung ist nicht eingerichtet' };
  const headers = { 'Content-Type': 'application/json', Origin: ORIGIN };
  for (const h of SIGN_IN_HEADERS) if (request.headers.get(h)) headers[h] = request.headers.get(h);
  if (!headers['X-AniList-Token'] && !headers['X-MAL-Token'] && !headers['X-Discord-Token'] && !headers['X-Person-Pin'])
    return { status: 401, error: 'Zum Eintragen bitte anmelden' };
  try {
    const res = await env.VOTES.fetch('https://votes.internal/identity/check', { method: 'POST', headers, body: JSON.stringify({ person: String(person || '') }) });
    if (res.ok) return null;
    const body = await res.json().catch(() => ({}));
    return { status: res.status >= 500 ? 502 : res.status === 400 ? 401 : res.status, error: body.error || 'Anmeldung nicht bestätigt' };
  } catch {
    return { status: 502, error: 'Anmeldeprüfung antwortet nicht' };
  }
}
// who last changed a move (shown on the Plan): a move as it was keeps its name, a new or changed one gets this
// editor's. The page's own "by" is never trusted.
function stampMoves(list, old, name) {
  const key = m => { const { by, ...rest } = m; return JSON.stringify(rest); };
  const before = new Map((Array.isArray(old) ? old : []).filter(m => m && typeof m === 'object').map(m => [key(m), m.by]));
  return list.map(m => {
    const { by, ...rest } = m, kept = before.has(key(m)) ? before.get(key(m)) : String(name || 'Bearbeiter').slice(0, 40);
    return kept ? { ...rest, by: kept } : rest;
  });
}
// Who is signed in (Discord, AniList or MyAnimeList; a PIN never counts here): { person } or { status, error }
async function loginPerson(request, env) {
  if (!env.VOTES) return { status: 503, error: 'Anmeldeprüfung ist nicht eingerichtet' };
  const headers = { 'Content-Type': 'application/json', Origin: ORIGIN };
  for (const h of SIGN_IN_HEADERS) if (h !== 'X-Person' && h !== 'X-Person-Pin' && request.headers.get(h)) headers[h] = request.headers.get(h);
  if (!headers['X-AniList-Token'] && !headers['X-MAL-Token'] && !headers['X-Discord-Token'])
    return { status: 401, error: 'Bitte mit Discord, AniList oder MyAnimeList anmelden' };
  try {
    const res = await env.VOTES.fetch('https://votes.internal/identity/check', { method: 'POST', headers, body: JSON.stringify({ login: true }) });
    const body = await res.json().catch(() => ({}));
    if (res.ok && typeof body.person === 'string' && body.person) return { person: body.person };
    return { status: res.status >= 500 ? 502 : res.status === 400 ? 401 : res.status, error: body.error || 'Anmeldung nicht bestätigt' };
  } catch {
    return { status: 502, error: 'Anmeldeprüfung antwortet nicht' };
  }
}
// v31: the show "Anime hinzufügen" keeps in moves.json "addedShows"; null when something doesn't fit
export function checkedAddedShow(a) {
  if (!a || typeof a !== 'object' || Array.isArray(a)) return null;
  const title = clean(a.title, 200), english = clean(a.english, 200);
  if (!title) return null;
  if (a.anilist !== undefined) return Number.isSafeInteger(a.anilist) && a.anilist > 0 ? { title, ...(english && { english }), anilist: a.anilist } : null;
  const link = clean(a.link, 300);
  if (link && !/^https:\/\/[^\s"'<>]+$/.test(link)) return null;
  if (!ISO.test(a.start || '') || !/^([01]\d|2[0-3]):[0-5]\d$/.test(a.time || '')) return null;
  if (!Number.isInteger(a.episodes) || a.episodes < 1 || a.episodes > 60) return null;
  const page = k => (a[k] === undefined ? 0 : Number.isSafeInteger(a[k]) && a[k] > 0 ? a[k] : -1);
  const anilistId = page('anilistId'), malId = page('malId');
  if (anilistId < 0 || malId < 0) return null;
  return { title, ...(english && { english }), ...(link && { link }), ...(anilistId && { anilistId }), ...(malId && { malId }), start: a.start, time: a.time, episodes: a.episodes };
}
const editorsOf = file => (Array.isArray(file.editors) ? file.editors : []).filter(e => e && typeof e.person === 'string');
const mayEdit = (file, person) => person === OWNER || editorsOf(file).some(e => e.person === person);
// the owner's new list of names: who stays keeps their date
function checkedEditors(list, old) {
  if (!Array.isArray(list) || list.length > 40) return 'ungültige Bearbeiter';
  const names = [...new Set(list.map(n => clean(n, 40)))];
  if (names.some(n => !n || n === OWNER)) return 'ungültiger Name';
  const at = new Map(old.map(e => [e.person, e.at]));
  return names.map(person => ({ person, at: at.get(person) || new Date().toISOString() }));
}
// The GitHub calls the site's own tools make (before v30 with a key in the owner's browser), each with who may make
// it: { method, path, body?, raw? } -> { who: 'owner' | 'editor', body? } or null. Only these paths, always on main.
const OWNER_FILES = /^contents\/(nicknames\.json|link-fixes\.json|trailer-watch\.json|\.github\/trailer-refresh\.txt|advent-review\.json)$/;
const NOCACHE = '(&_=[\\w.-]{1,40})?';
function githubRule(gh) {
  if (!gh || typeof gh !== 'object' || typeof gh.path !== 'string' || gh.path.length > 300) return null;
  const { method, path, body } = gh;
  const read = file => method === 'GET' && new RegExp(`^${file}\\?ref=main${NOCACHE}$`).test(path);
  if (read('contents/(nicknames\\.json|link-fixes\\.json|trailer-watch\\.json|\\.github/trailer-refresh\\.txt|advent-review\\.json|daily-post\\.json)')) return { who: 'owner' };
  if (method === 'PUT' && OWNER_FILES.test(path) && body && typeof body === 'object' && typeof body.content === 'string' && body.content.length < 60000)
    return { who: 'owner', body: { message: clean(body.message, 120) || 'Werkzeug', content: body.content, branch: 'main', ...(typeof body.sha === 'string' && /^[0-9a-f]{40}$/.test(body.sha) && { sha: body.sha }) } };
  if (method === 'GET' && /^actions\/workflows\/[\w-]{1,60}\.yml\/runs\?[\w=&.-]{0,160}$/.test(path)) return { who: 'owner' };
  if (method === 'POST' && /^actions\/runs\/\d{1,20}\/rerun$/.test(path)) return { who: 'owner', body: {} };
  if (method === 'POST' && /^actions\/workflows\/[\w-]{1,60}\.yml\/dispatches$/.test(path)) return { who: 'owner', body: { ref: 'main' } };
  if (method === 'POST' && path === 'dispatches' && body?.event_type === 'discord-daily') return { who: 'owner', body: { event_type: 'discord-daily', client_payload: { retry: true } } };
  // v32: the newest moves.json, when the page's own public read is used up (60 an hour), so a save never undoes another
  if (read('contents/moves\\.json')) return { who: 'editor' };
  // the day's change history (B10): moves.json's commits and its older versions
  if (method === 'GET' && /^commits\?path=moves\.json&per_page=100&since=[\w:.-]{1,30}&until=[\w:.-]{1,30}$/.test(path)) return { who: 'editor' };
  if (method === 'GET' && /^contents\/moves\.json\?ref=[0-9a-f]{40}$/.test(path)) return { who: 'editor' };
  return null;
}
function checkedReasons(list) {
  if (!Array.isArray(list) || !list.length || list.length > 300) return 'ungültige Gründe';
  const out = [...new Set(list.map(r => clean(r, 80)).filter(Boolean))];
  if (out.length !== list.length || out.some(r => LINK.test(r))) return 'ungültiger Grund';
  return out;
}
// The backup German run's two files, as build-streams.mjs writes them; null when one doesn't look like that
function checkedGermanData(data, now = Date.now()) {
  const streams = data?.['streams-de.json'], seasons = data?.['seasons.json'];
  const isObject = x => x && typeof x === 'object' && !Array.isArray(x);
  const recent = t => Number.isFinite(Date.parse(t)) && Math.abs(now - Date.parse(t)) < DAY;
  if (!isObject(streams) || !recent(streams.generated) || !isObject(streams.byAnilist) || !isObject(streams.release)) return null;
  if (!isObject(seasons) || !recent(seasons.generated) || !isObject(seasons.seasons)) return null;
  if (!Object.values(seasons.seasons).every(Array.isArray)) return null;
  return { streams, seasons };
}
const withStreams = file => Object.values(file?.byAnilist || {}).filter(s => Array.isArray(s) && s.length).length;
function checkedMoves(list) {
  if (!Array.isArray(list) || list.length > 400) return 'ungültige Verschiebungen';
  for (const m of list) {
    if (!m || typeof m !== 'object' || Array.isArray(m) || typeof m.show !== 'string' || m.show.length > 200) return 'ungültige Verschiebung';
    if (JSON.stringify(m).length > 4000) return 'Verschiebung zu groß';
    for (const k of ['week', 'day', 'tag', 'time']) if (m[k] !== undefined && m[k] !== null && (typeof m[k] !== 'string' || m[k].length > 40)) return 'ungültige Verschiebung';
  }
  return list;
}
// One show's own release time: up to a day before Japan and a week after it, or { id, remove: true }
function checkedRelease(r) {
  if (!Number.isSafeInteger(r?.id) || !r.id) return 'ungültige Serie';
  if (r.remove === true) return { id: r.id, remove: true };
  if (!Number.isSafeInteger(r.offset) || r.offset < -2 * 86400 || r.offset > 8 * 86400) return 'ungültige Release-Zeit';
  const title = clean(r.title, 200), service = clean(r.service, 40);
  if (!title || LINK.test(service)) return 'ungültige Release-Zeit';
  return { id: r.id, title, offset: r.offset, service };
}
export default {
  async scheduled(event, env, ctx) {
    ctx.waitUntil(startDailyPost(env, event.cron));
  },
  async fetch(request, env, ctx) {
    const cors = { 'Access-Control-Allow-Origin': ORIGIN, 'Access-Control-Allow-Methods': 'POST', 'Access-Control-Allow-Headers': ['Content-Type', ...SIGN_IN_HEADERS].join(', ') };
    const reply = (status, body) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'X-Helper-Version': HELPER_VERSION, 'Content-Type': 'application/json; charset=utf-8' } });
    if (request.method === 'OPTIONS') return new Response(null, { headers: cors });
    if (request.method !== 'POST') return reply(405, { error: 'nur POST' });
    // Only a request with plausible bot headers needs the larger German-data limit.
    const botHeaders = /^\d{13}$/.test(request.headers.get('X-Bot-Time') || '') && /^[0-9a-f]{64}$/.test(request.headers.get('X-Bot-Signature') || '');
    if (!botHeaders && request.headers.get('Origin') !== ORIGIN) return reply(403, { error: 'nur von der Seite aus' });
    let text;
    try { text = await boundedText(request, botHeaders ? MAX_BOT_BODY : MAX_BODY); } catch { return reply(400, { error: 'kein JSON' }); }
    if (text === null) return reply(413, { error: 'zu groß' });
    const fromBot = await signedByBot(request, text, env.BOT_KEY);
    if (!fromBot && new TextEncoder().encode(text).byteLength > MAX_BODY) return reply(413, { error: 'zu groß' });
    if (!fromBot && request.headers.get('Origin') !== ORIGIN) return reply(403, { error: 'nur von der Seite aus' });
    let op;
    try { op = JSON.parse(text); } catch { return reply(400, { error: 'kein JSON' }); }
    // reading through the helper (the day's history, Wartung) is no change: only changes count against the brake
    const reading = op?.gh?.method === 'GET';
    if (!fromBot && !reading && tooMany(request.headers.get('CF-Connecting-IP'))) return reply(429, { error: 'zu viele Änderungen, bitte später nochmal' });
    if (op?.gh !== undefined) {
      if (fromBot) return reply(403, { error: 'nicht vom Bot' });
      const rule = githubRule(op.gh);
      if (!rule) return reply(400, { error: 'diese GitHub-Anfrage ist nicht vorgesehen' });
      const who = await loginPerson(request, env);
      if (!who.person) return reply(who.status, { error: who.error });
      const headers = { Authorization: `Bearer ${env.GITHUB_TOKEN}`, Accept: op.gh.raw ? 'application/vnd.github.raw+json' : 'application/vnd.github+json', 'User-Agent': 'anime-schedule-delays' };
      if (who.person !== OWNER) {
        if (rule.who === 'owner') return reply(403, { error: 'Das darf nur ' + OWNER });
        const current = await fetch(`https://api.github.com/repos/${REPO}/contents/moves.json?ref=main&_=${Date.now()}`, { headers: { ...headers, Accept: 'application/vnd.github+json' }, cache: 'no-store' });
        if (!current.ok) return reply(502, { error: `GitHub antwortet ${current.status}` });
        if (!mayEdit(JSON.parse(fromBase64((await current.json()).content)), who.person)) return reply(403, { error: 'Keine Bearbeitungsrechte für ' + who.person });
      }
      const res = await fetch(`https://api.github.com/repos/${REPO}/${op.gh.path}`, { method: op.gh.method, headers: { ...headers, ...(rule.body && { 'Content-Type': 'application/json' }) },
        cache: 'no-store', ...(rule.body && { body: JSON.stringify(rule.body) }) });
      const answer = await res.text();
      return new Response(answer || '{}', { status: res.status === 204 ? 200 : res.status, headers: { ...cors, 'X-Helper-Version': HELPER_VERSION, 'Content-Type': 'application/json; charset=utf-8' } });
    }
    // the bot's "who is who on Discord" (people-ids.json on its host), for the site's Discord login: passed on to the
    // votes helper over the service binding VOTES, signed with DISCORD_LINK_KEY (both deploys derive it)
    // the same way for its Strichliste (/strich, v34): { tally: { op, … } }, see tallyBot in workers/season-votes
    if (op?.discordPeople !== undefined || op?.tally !== undefined) {
      if (!fromBot) return reply(403, { error: 'nur vom Bot' });
      if (!env.VOTES || !env.DISCORD_LINK_KEY) return reply(503, { error: 'Weitergabe an den Abstimmungs-Helper ist nicht eingerichtet' });
      const [path, body] = op.tally !== undefined ? ['strichliste/bot', JSON.stringify(op.tally)] : ['discord/people', JSON.stringify({ ids: op.discordPeople })], time = String(Date.now());
      try {
        const res = await env.VOTES.fetch('https://votes.internal/' + path, { method: 'POST', body,
          headers: { 'Content-Type': 'application/json', 'X-Link-Time': time, 'X-Link-Signature': await hmacHex(env.DISCORD_LINK_KEY, `${time}.${body}`) } });
        return reply(res.status, await res.json().catch(() => ({})));
      } catch {
        return reply(502, { error: 'Abstimmungs-Helper antwortet nicht' });
      }
    }
    // The bot's backup German run (bot/features/german-run.js), while the PC at home is off: only when the PC's data is
    // over a week old and the new data isn't much thinner (as build-streams.mjs itself guards)
    if (op?.germanData !== undefined) {
      if (!fromBot) return reply(403, { error: 'nur vom Bot' });
      const data = checkedGermanData(op.germanData);
      if (!data) return reply(400, { error: 'ungültige Stream-Daten' });
      const headers = { Authorization: `Bearer ${env.GITHUB_TOKEN}`, Accept: 'application/vnd.github+json', 'User-Agent': 'anime-schedule-delays' };
      const saved = [];
      for (const [name, json] of [['streams-de.json', data.streams], ['seasons.json', data.seasons]]) {
        const api = `https://api.github.com/repos/${REPO}/contents/${name}`;
        const current = await fetch(`${api}?ref=main&_=${Date.now()}`, { headers, cache: 'no-store' });
        if (!current.ok) return reply(502, { error: `GitHub antwortet ${current.status}`, saved });
        const meta = await current.json(), file = JSON.parse(fromBase64(meta.content));
        if (name === 'streams-de.json') {
          if (Date.now() - Date.parse(file.generated || 0) < GERMAN_FRESH) return reply(409, { error: 'die Daten vom PC sind noch aktuell', saved });
          if (withStreams(json) < withStreams(file) / 2) return reply(400, { error: 'zu wenige Streams, nichts gespeichert', saved });
        }
        const put = await fetch(api, { method: 'PUT', headers, body: JSON.stringify({
          message: `${name} (Ersatzlauf vom Bot)`, content: toBase64(JSON.stringify(json, null, name === 'streams-de.json' ? 1 : 0) + '\n'), branch: 'main', sha: meta.sha }) });
        if (!put.ok) return reply(502, { error: `GitHub antwortet ${put.status}`, saved });
        saved.push(name);
      }
      return reply(200, { saved });
    }
    // G8: one move from the bot's /verschieben, put on top of the file as it is now (nobody else's change is lost):
    // { botMove: { show, week, clearWeek?, entry? }, by }: the show's entries for week (and clearWeek, for an
    // "Immer" move that also ends this week's one) go, then entry (if any, the new place) is added
    // v35: { botPauses: { days, keep }, by }: "Zeiten beibehalten" on or off for these days
    if (op?.botMove !== undefined || op?.botPauses !== undefined) {
      if (!fromBot) return reply(403, { error: 'nur vom Bot' });
      const p = op.botPauses;
      if (p !== undefined && (!Array.isArray(p?.days) || !p.days.length || p.days.length > 31 || !p.days.every(d => typeof d === 'string' && ISO.test(d) && Number.isFinite(Date.parse(d))) || typeof p.keep !== 'boolean')) return reply(400, { error: 'ungültige Tage' });
      const m = p ? { show: '@pauses' } : op.botMove, weekOk = w => w === undefined || w === '' || ISO.test(w);
      if (!m || typeof m.show !== 'string' || !m.show || m.show.length > 200 || !weekOk(m.week) || !weekOk(m.clearWeek)) return reply(400, { error: 'ungültige Verschiebung' });
      if (m.entry !== undefined && (typeof checkedMoves([m.entry]) === 'string' || m.entry.show !== m.show || (m.entry.week || '') !== (m.week || ''))) return reply(400, { error: 'ungültige Verschiebung' });
      const by = clean(op.by, 40) || 'Discord';
      const api = `https://api.github.com/repos/${REPO}/contents/moves.json`;
      const headers = { Authorization: `Bearer ${env.GITHUB_TOKEN}`, Accept: 'application/vnd.github+json', 'User-Agent': 'anime-schedule-delays' };
      for (let attempt = 0; attempt < 5; attempt++) {
        const current = await fetch(`${api}?ref=main&_=${Date.now()}-${attempt}`, { headers, cache: 'no-store' });
        if (!current.ok) return reply(502, { error: `GitHub antwortet ${current.status}` });
        const meta = await current.json();
        const file = JSON.parse(fromBase64(meta.content));
        const list = Array.isArray(file.moves) ? file.moves : [];
        const monday = d => new Date(Date.parse(d) - ((new Date(d).getUTCDay() + 6) % 7) * DAY).toISOString().slice(0, 10);
        const week = m.week || '', kept = list.filter(x => p ? !(x?.show === '@pauses' && p.days.includes(x.day)) : !(x && x.show === m.show && ((x.week || '') === week || (m.clearWeek && x.week === m.clearWeek))));
        const next = { ...file, updated: new Date().toISOString(), moves: p?.keep ? [...kept, ...[...new Set(p.days)].map(day => ({ show: '@pauses', week: monday(day), day, by }))] : m.entry ? [...kept, { ...m.entry, by }] : kept };
        const put = await fetch(api, { method: 'PUT', headers, body: JSON.stringify({
          message: 'Move shows (' + by + ')', content: toBase64(JSON.stringify(next, null, 1) + '\n'), branch: 'main', sha: meta.sha }) });
        if (put.ok) return reply(200, next);
        if (put.status !== 409 && put.status !== 422) return reply(502, { error: `GitHub antwortet ${put.status}` });
        await new Promise(resolve => setTimeout(resolve, 150 * (attempt + 1)));
      }
      return reply(409, { error: 'gerade gleichzeitig gespeichert, bitte nochmal versuchen' });
    }
    // v31 "Anime hinzufügen": { addShow: { gid, row, vote?, added } } from the owner or an editor (signed in)
    if (op?.addShow !== undefined) {
      const add = op.addShow, added = checkedAddedShow(add?.added);
      if (!add || typeof add !== 'object' || !added || !/^\d{1,12}$/.test(String(add.gid || ''))) return reply(400, { error: 'ungültige Serie' });
      if (fromBot) return reply(403, { error: 'nicht vom Bot' });
      if (!env.VOTES || !env.DISCORD_LINK_KEY) return reply(503, { error: 'Weitergabe an den Abstimmungs-Helper ist nicht eingerichtet' });
      const who = await loginPerson(request, env);
      if (!who.person) return reply(who.status, { error: who.error });
      const api = `https://api.github.com/repos/${REPO}/contents/moves.json`;
      const headers = { Authorization: `Bearer ${env.GITHUB_TOKEN}`, Accept: 'application/vnd.github+json', 'User-Agent': 'anime-schedule-delays' };
      const read = async attempt => {
        const current = await fetch(`${api}?ref=main&_=${Date.now()}-${attempt}`, { headers, cache: 'no-store' });
        if (!current.ok) return null;
        const meta = await current.json();
        return { meta, file: JSON.parse(fromBase64(meta.content)) };
      };
      const first = await read(0);
      if (!first) return reply(502, { error: 'GitHub antwortet nicht' });
      if (!mayEdit(first.file, who.person)) return reply(403, { error: 'Keine Bearbeitungsrechte für ' + who.person });
      const by = who.person;
      const body = JSON.stringify({ gid: String(add.gid), row: add.row, ...(add.vote && { vote: add.vote }) }), time = String(Date.now());
      let res;
      try {
        res = await env.VOTES.fetch('https://votes.internal/plan/add', { method: 'POST', body,
          headers: { 'Content-Type': 'application/json', 'X-Link-Time': time, 'X-Link-Signature': await hmacHex(env.DISCORD_LINK_KEY, `${time}.${body}`) } });
      } catch {
        return reply(502, { error: 'Abstimmungs-Helper antwortet nicht' });
      }
      const sheet = await res.json().catch(() => ({}));
      if (!res.ok) return reply(res.status, sheet);
      const entry = { ...added, by: String(by).slice(0, 40), at: new Date().toISOString() };
      for (let attempt = 0; attempt < 5; attempt++) {
        const now = attempt ? await read(attempt) : first;
        if (!now) return reply(502, { error: 'GitHub antwortet nicht', sheet });
        const list = (Array.isArray(now.file.addedShows) ? now.file.addedShows : []).filter(x => x?.title !== entry.title);
        const next = { ...now.file, updated: new Date().toISOString(), addedShows: [...list, entry].slice(-100) };
        const put = await fetch(api, { method: 'PUT', headers, body: JSON.stringify({
          message: 'Add show (' + entry.by + ')', content: toBase64(JSON.stringify(next, null, 1) + '\n'), branch: 'main', sha: now.meta.sha }) });
        if (put.ok) return reply(200, { ...next, sheet });
        if (put.status !== 409 && put.status !== 422) return reply(502, { error: `GitHub antwortet ${put.status}`, sheet });
        await new Promise(resolve => setTimeout(resolve, 150 * (attempt + 1)));
      }
      return reply(409, { error: 'gerade gleichzeitig gespeichert, die Zeile steht aber im Sheet', sheet });
    }
    // Bearbeitungsrechte: moves from the owner or an editor, the editors list and the delay reasons from the owner;
    // each checked against the file as it is now (a right taken away a second ago counts)
    if (op?.moves !== undefined || op?.editors !== undefined || op?.reasons !== undefined || op?.release !== undefined) {
      if (fromBot) return reply(403, { error: 'nicht vom Bot' });
      const list = op.moves !== undefined ? checkedMoves(op.moves) : null;
      if (typeof list === 'string') return reply(400, { error: list });
      const reasons = op.reasons !== undefined ? checkedReasons(op.reasons) : null;
      if (typeof reasons === 'string') return reply(400, { error: reasons });
      const release = op.release !== undefined ? checkedRelease(op.release) : null;
      if (typeof release === 'string') return reply(400, { error: release });
      const who = await loginPerson(request, env);
      if (!who.person) return reply(who.status, { error: who.error });
      if ((op.editors !== undefined || reasons) && who.person !== OWNER) return reply(403, { error: 'Das darf nur ' + OWNER });
      const api = `https://api.github.com/repos/${REPO}/contents/moves.json`;
      const headers = { Authorization: `Bearer ${env.GITHUB_TOKEN}`, Accept: 'application/vnd.github+json', 'User-Agent': 'anime-schedule-delays' };
      for (let attempt = 0; attempt < 5; attempt++) {
        const current = await fetch(`${api}?ref=main&_=${Date.now()}-${attempt}`, { headers, cache: 'no-store' });
        if (!current.ok) return reply(502, { error: `GitHub antwortet ${current.status}` });
        const meta = await current.json();
        const file = JSON.parse(fromBase64(meta.content));
        if (!mayEdit(file, who.person)) return reply(403, { error: 'Keine Bearbeitungsrechte für ' + who.person });
        const editors = op.editors !== undefined ? checkedEditors(op.editors, editorsOf(file)) : editorsOf(file);
        if (typeof editors === 'string') return reply(400, { error: editors });
        const next = { ...file, updated: new Date().toISOString(), ...(list && { moves: stampMoves(list, file.moves, who.person) }), ...(reasons && { reasons }), editors };
        if (!editors.length) delete next.editors;
        if (release) {
          next.releases = (Array.isArray(file.releases) ? file.releases : []).filter(r => r?.id !== release.id)
            .concat(release.remove ? [] : { ...release, by: who.person, at: next.updated }).slice(-200);
          if (!next.releases.length) delete next.releases;
        }
        const what = release ? 'Release-Zeit' : reasons ? 'Verspätungsgründe' : op.editors !== undefined ? 'Bearbeiter' : 'Move shows';
        const put = await fetch(api, { method: 'PUT', headers, body: JSON.stringify({
          message: what + ' (' + who.person + ')', content: toBase64(JSON.stringify(next, null, 1) + '\n'), branch: 'main', sha: meta.sha }) });
        if (put.ok) return reply(200, next);
        if (put.status !== 409 && put.status !== 422) return reply(502, { error: `GitHub antwortet ${put.status}` });
        await new Promise(resolve => setTimeout(resolve, 150 * (attempt + 1)));
      }
      return reply(409, { error: 'gerade gleichzeitig gespeichert, bitte nochmal versuchen' });
    }
    const away = op?.absent !== undefined || op?.rules !== undefined ? checkedAbsent({ absent: [], days: [], ...op }) : null;
    if (typeof away === 'string') return reply(400, { error: away });
    const showsAway = !away && op?.absentShows !== undefined ? checkedShowAbsence(op.absentShows) : null;
    if (typeof showsAway === 'string') return reply(400, { error: showsAway });
    const add = !away && !showsAway && op?.add ? checked(op.add) : null;
    if (typeof add === 'string') return reply(400, { error: add });
    if (!away && !showsAway && !add && typeof op?.remove !== 'string') return reply(400, { error: 'nichts zu tun' });
    // Verspätung or Abwesend from the page needs a sign-in. A signed-in person may enter absences for others too
    // (not everyone in the group does it themselves)
    if (!fromBot) {
      const refused = await signedIn(request, env, op.by);
      if (refused) return reply(refused.status, { error: refused.error });
    }

    const api = `https://api.github.com/repos/${REPO}/contents/moves.json`;
    const headers = { Authorization: `Bearer ${env.GITHUB_TOKEN}`, Accept: 'application/vnd.github+json', 'User-Agent': 'anime-schedule-delays' };
    // Someone else saving at the same moment makes GitHub refuse the old sha: read again and retry
    for (let attempt = 0; attempt < 5; attempt++) {
      const current = await fetch(`${api}?ref=main&_=${Date.now()}-${attempt}`, { headers, cache: 'no-store' });
      if (!current.ok && current.status !== 404) return reply(502, { error: `GitHub antwortet ${current.status}` });
      const meta = current.ok ? await current.json() : null;
      const file = meta ? JSON.parse(fromBase64(meta.content)) : { moves: [] };
      if (showsAway) {
        const list = (Array.isArray(file.absentShows) ? file.absentShows : [])
          .filter(x => x && Date.parse(x.day) > Date.now() - 2 * DAY && !(x.day === showsAway.day && x.person === showsAway.person))
          .concat(showsAway.shows.map(s => ({ day: showsAway.day, person: showsAway.person, show: s.show, title: s.title })))
          .sort((a, b) => a.day.localeCompare(b.day));
        const next = { ...file, updated: new Date().toISOString(), moves: file.moves || [], absentShows: list };
        if (!list.length) delete next.absentShows;
        const put = await fetch(api, { method: 'PUT', headers, body: JSON.stringify({
          message: 'Abwesend (einzelne Folgen)', content: toBase64(JSON.stringify(next, null, 1) + '\n'), branch: 'main', ...(meta && { sha: meta.sha }) }) });
        if (put.ok) return reply(200, next);
        if (put.status !== 409 && put.status !== 422) return reply(502, { error: `GitHub antwortet ${put.status}` });
        await new Promise(resolve => setTimeout(resolve, 150 * (attempt + 1)));
        continue;
      }
      if (away) {
        const kept = (Array.isArray(file.absent) ? file.absent : []).filter(x => x && Date.parse(x.day) > Date.now() - 2 * DAY && Array.isArray(x.people));
        const absent = kept.filter(x => !away.days.includes(x.day)).concat(away.absent).sort((a, b) => a.day.localeCompare(b.day));
        const keptRules = Array.isArray(file.absentRules) ? file.absentRules : [];
        const rules = away.rules || keptRules.filter(r => r && (!r.end || Date.parse(r.end) > Date.now() - 2 * DAY));
        const next = { ...file, updated: new Date().toISOString(), moves: file.moves || [], absent, absentRules: rules };
        if (!absent.length) delete next.absent;
        if (!rules.length) delete next.absentRules;
        const put = await fetch(api, { method: 'PUT', headers, body: JSON.stringify({
          message: 'Abwesend', content: toBase64(JSON.stringify(next, null, 1) + '\n'), branch: 'main', ...(meta && { sha: meta.sha }) }) });
        if (put.ok) {
          const today = berlinDay();
          const ruleNews = away.rules ? ruleLines(keptRules, away.rules, today) : '';
          const news = [absentLines(kept.filter(x => away.days.includes(x.day)), away.absent), ruleNews].filter(Boolean).join('\n').slice(0, 1900);
          // today's absences get no message: the daily post is edited and lists them. Later days and weekly ones go to
          // the planning channel.
          const part = isToday => absentLines(kept.filter(x => away.days.includes(x.day) && (x.day === today) === isToday), away.absent.filter(x => (x.day === today) === isToday));
          if (news && op.test === true) {
            const outcome = await tellDiscord(env, news, true);
            return new Response(JSON.stringify(next), { status: 200, headers: { ...cors, 'X-Helper-Version': HELPER_VERSION, 'X-Test-Post': outcome, 'Content-Type': 'application/json; charset=utf-8' } });
          }
          if (news) {
            const forLater = [part(false), ruleNews].filter(Boolean).join('\n').slice(0, 1900);
            const post = forLater ? tellDiscord(env, forLater, false, '', true) : Promise.resolve();
            if (ctx?.waitUntil) ctx.waitUntil(post); else await post;
          }
          return reply(200, next);
        }
        if (put.status !== 409 && put.status !== 422) return reply(502, { error: `GitHub antwortet ${put.status}` });
        await new Promise(resolve => setTimeout(resolve, 150 * (attempt + 1)));
        continue;
      }
      if (add && !reasonsIn(file).includes(add.reason)) return reply(400, { error: 'Grund nicht auf der Liste' });
      let delays = (file.delays || []).filter(d => Date.parse(d.day) > Date.now() - 2 * DAY);
      let replaced = false, removed = null;
      if (add) {
        // Atomic replacement and retry safety: only this show is changed.
        replaced = delays.some(d => d.day === add.day && d.show === add.show && d.id !== add.id);
        delays = delays.filter(d => !(d.day === add.day && d.show === add.show));
        if (delays.filter(d => d.day === add.day).length >= 20) return reply(400, { error: 'zu viele Verspätungen an diesem Tag' });
        delays.push(add);
      } else {
        removed = delays.find(d => d.id === op.remove) || null;
        delays = delays.filter(d => d.id !== op.remove);
      }
      const next = { ...file, updated: new Date().toISOString(), moves: file.moves || [], delays };
      if (!delays.length) delete next.delays;
      // The bot picks its random reason from here
      next.reasons = reasonsIn(file);
      const put = await fetch(api, { method: 'PUT', headers, body: JSON.stringify({
        message: add ? 'Verspätung' : 'Verspätung entfernt', content: toBase64(JSON.stringify(next, null, 1) + '\n'), branch: 'main', ...(meta && { sha: meta.sha }) }) });
      if (put.ok) {
        // A page that replaces a delay sends the new one, then removes the old one: that removal
        // isn't news. The same delay sent again (a retry) isn't either.
        const repeat = add && !replaced && (file.delays || []).some(d => d.id === add.id);
        const quiet = repeat || (removed && delays.some(d => d.day === removed.day && d.show === removed.show)) || (!add && !removed);
        if (!quiet && op.test === true) {
          // A test waits for its post and says how it went
          const outcome = await tellDiscord(env, discordLine(add, replaced, removed), true);
          return new Response(JSON.stringify(next), { status: 200, headers: { ...cors, 'X-Helper-Version': HELPER_VERSION, 'X-Test-Post': outcome, 'Content-Type': 'application/json; charset=utf-8' } });
        }
        if (!quiet) {
          const post = tellDiscord(env, discordLine(add, replaced, removed));
          if (ctx?.waitUntil) ctx.waitUntil(post); else await post;
        }
        return reply(200, next);
      }
      if (put.status !== 409 && put.status !== 422) return reply(502, { error: `GitHub antwortet ${put.status}` });
      await new Promise(resolve => setTimeout(resolve, 150 * (attempt + 1)));
    }
    return reply(409, { error: 'gerade gleichzeitig gespeichert, bitte nochmal versuchen' });
  },
};
