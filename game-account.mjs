import { dailyKeys, validProgress } from './game-progress.mjs';
import { berlinDay } from './cover-core.mjs';

const day = berlinDay();
const slots = Object.entries(dailyKeys(day));
const byKey = new Map(slots.map(([slot, key]) => [key, slot]));
const read = (key, fallback = null) => {
  try {
    return JSON.parse(localStorage.getItem(key)) ?? fallback;
  } catch {
    return fallback;
  }
};
const write = (key, value) => {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
};
const tabKey = 'dailyPlayer';
let verified = false;
let saving;
let person = '';
let api = '';
let busy = false;
let conflict = false;
let ready = false;
const records = new Map();
const pending = new Set();
const browser = typeof document !== 'undefined' && typeof window !== 'undefined';
const banner = browser && document.createElement('div');
const note = browser && document.createElement('small');
if (browser) {
  note.setAttribute('role', 'status');
  banner.append(note);
  document.querySelector('main')?.prepend(banner);
}
const message = text => {
  note.textContent = (person ? person + ' · ' : '') + text;
};
const action = (label, fn) => {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'pill';
  b.textContent = label;
  b.onclick = fn;
  banner.append(' ', b);
  return b;
};
const retry = browser && action('Neu laden', () => location.reload());
if (browser) retry.hidden = true;
const cacheKey = slot => 'dailyCache:v1:' + encodeURIComponent(person) + ':' + slot;
const unconfirmed = key => 'unconfirmed:' + encodeURIComponent(person) + ':' + key;
function scoped(key) {
  const personal = ['synopsisHistoryV1', 'dailyShares'].includes(key) || /^titleGameStats:v2:.*:daily$/.test(key);
  return person && personal ? 'player:' + encodeURIComponent(person) + ':' + key : key;
}
// Statistics and archive from before the daily games knew who is playing: go on from there, not from zero.
const carried = key => key === 'synopsisHistoryV1' || key.startsWith('titleGameStats:');

export function gameRead(key, fallback = null) {
  const slot = byKey.get(key);
  if (person && !slot && /^(titleGame:v2:[^:]+:daily:|scoreDuel:)/.test(key)) return fallback;
  if (person && slot && !verified) return read(unconfirmed(key), fallback);
  if (!person || !slot) return read(scoped(key)) ?? (carried(key) ? read(key, fallback) : fallback);
  return records.get(slot)?.value ?? fallback;
}

function cache(slot) {
  const record = records.get(slot);
  const local = read(cacheKey(slot));
  if (local?.day === day && local.revision > record.revision) return;
  if (!write(cacheKey(slot), { ...record, day, dirty: pending.has(slot) })) {
    message('Browser-Speicher nicht verfügbar.');
  }
}

export function gameWrite(key, value) {
  const slot = byKey.get(key);
  if (person && !slot && /^(titleGame:v2:[^:]+:daily:|scoreDuel:)/.test(key)) {
    message('Neuer Spieltag. Bitte neu laden.');
    retry.hidden = false;
    return false;
  }
  if (person && slot && !verified) return write(unconfirmed(key), value);
  if (!person || !slot) return write(scoped(key), value);
  if (berlinDay() !== day || !validProgress(slot, day, value)) {
    message('Spielstand nicht übernommen. Bitte neu laden.');
    retry.hidden = false;
    return false;
  }
  records.set(slot, { revision: records.get(slot)?.revision || 0, value: structuredClone(value) });
  pending.add(slot);
  cache(slot);
  if (!busy) saving = flush();
  return true;
}

async function request(change = {}) {
  const headers = Identity.headers(person);
  if (!Identity.canAct(person) || !Object.keys(headers).length) throw new Error('Anmeldung abgelaufen');
  const body = JSON.stringify({ person, day, ...change });
  const reply = await fetch(api + '/daily-progress', {
    method: 'POST',
    cache: 'no-store',
    signal: AbortSignal.timeout(10000),
    keepalive: new Blob([body]).size < 48000,
    headers: memberHeaders({ ...headers, 'Content-Type': 'application/json' }),
    body
  });
  const result = await reply.json();
  if (reply.status === 409) conflict = true;
  if (!reply.ok || result.person !== person || result.day !== day) throw new Error('Nicht abgeglichen');
  return result;
}

function failed() {
  retry.hidden = false;
  if (!verified) message('Konto nicht bestätigt. Neue Runden bleiben lokal.');
  else if (conflict) message('Abweichender Spielstand oder neuer Tag. Bitte neu laden.');
  else message('Konto nicht erreichbar. Speichern im Konto ausstehend.');
}

async function flush() {
  if (busy || !ready || conflict) return;
  busy = true;
  try {
    while (pending.size) {
      message('Speichert …');
      const [slot] = pending;
      const snapshot = records.get(slot);
      const result = await request({ slot, ...snapshot });
      if (!Number.isInteger(result.revision)) throw new Error('Bestätigung fehlt');
      const current = records.get(slot);
      current.revision = result.revision;
      if (current === snapshot) pending.delete(slot);
      cache(slot);
    }
    message('Tagesrätsel im Konto gespeichert');
    retry.hidden = true;
  } catch {
    failed();
  } finally {
    busy = false;
  }
}

// An unowned browser save is never silently attributed to the next login.
function offerImport() {
  const labels = {
    normal: 'Titel (einfach)',
    hard: 'Titel (schwer)',
    extreme: 'Titel (extrem)',
    quiz: 'Anime-Quiz',
    cover: 'Cover',
    synopsis: 'Inhalt',
    duel: 'Score-Duell'
  };
  const legacy = [];
  for (const [slot, key] of slots) {
    const source = validProgress(slot, day, read(unconfirmed(key))) ? unconfirmed(key) : key;
    if (!records.has(slot) && validProgress(slot, day, read(source))) legacy.push([slot, key, source]);
  }
  if (!legacy.length) return;
  const button = action('Lokale Runden übernehmen', async () => {
    const items = legacy.filter(([slot]) => !records.has(slot));
    const names = items.map(([s]) => labels[s]).join(', ');
    if (!items.length || !confirm('Diese lokalen Tagesrunden für ' + person + ' übernehmen? ' + names)) return;
    button.disabled = true;
    for (const [slot, key, source] of items) {
      const value = read(source);
      if (validProgress(slot, day, value)) gameWrite(key, value);
    }
    await saving;
    if (!pending.size) location.reload();
  });
}

async function connect() {
  if (typeof Identity === 'undefined') return;
  await Identity.ready;
  const people = Identity.myPeople();
  const pin = memberLogin()?.['X-Person'];
  if (pin && !people.includes(pin) && Identity.canAct(pin)) people.push(pin);
  if (!people.length) return message('Tagesrätsel nur in diesem Browser · Anmeldung über den Guckplan');
  if (people.length === 1) person = people[0];
  else {
    try {
      person = people.find(p => sessionStorage.getItem(tabKey) === p) || '';
    } catch {}
    for (const name of people) {
      action(name, () => {
        try {
          sessionStorage.setItem(tabKey, name);
          location.reload();
        } catch {
          message('Auswahl nicht speicherbar');
        }
      });
    }
    if (!person) return message('Lokaler Modus · Für den Abgleich Person auswählen');
  }
  message('Lädt Tagesrätsel …');
  api = await votesApi();
  if (!api) throw new Error('Abgleich nicht eingerichtet');
  const { games } = await request();
  verified = true;
  // Only expose cached account data after server verification (including PIN users).
  for (const [slot] of slots) {
    const saved = read(cacheKey(slot));
    if (saved?.day !== day || !validProgress(slot, day, saved.value)) continue;
    records.set(slot, { revision: saved.revision, value: saved.value });
    if (saved.dirty) pending.add(slot);
  }
  let changed = false;
  for (const [slot] of slots) {
    const remote = games[slot];
    const local = records.get(slot);
    if (!remote) continue;
    if (!validProgress(slot, day, remote.value)) throw new Error('Ungültige Runde');
    if (local && pending.has(slot) && local.revision === remote.revision) continue;
    if (pending.has(slot) && JSON.stringify(local.value) !== JSON.stringify(remote.value)) {
      // Preserve the divergent device copy without sending it over the newer account version.
      write(cacheKey(slot) + ':conflict', { day, ...local });
      changed = true;
    }
    pending.delete(slot);
    records.set(slot, remote);
    cache(slot);
  }
  ready = true;
  message(changed ? 'Spielstand vom Konto übernommen. Lokale Runde weicht ab.' : 'Tagesrätsel abgeglichen');
  offerImport();
  if (pending.size && !busy) saving = flush();
  window.addEventListener('online', () => {
    if (pending.size && !busy) saving = flush();
  });
}

if (browser) {
  window.addEventListener('storage', e => {
    if (verified && !pending.size && slots.some(([slot]) => e.key === cacheKey(slot))) {
      message('Spielstand in anderem Tab geändert. Zum Übernehmen neu laden.');
      retry.hidden = false;
    }
    if (!e.key || /^(anilistAccounts|malAccounts|discordLogin|personPin:)/.test(e.key)) location.reload();
  });
  window.addEventListener('pageshow', e => {
    if (e.persisted) location.reload();
  });
  await connect().catch(failed);
}
