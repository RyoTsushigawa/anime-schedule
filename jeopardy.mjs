// Jeopardy page: the library of boards (IndexedDB, this browser), the editor and the host's game screen.
// Built for a game night in Discord: the host shares this tab, reads the clue, reveals the answer and
// gives points. Signed in, one's own boards and running games are saved online and shared between one's devices
// (jeopardy-sync.mjs); with the buzzer on, the players' devices get what the host's screen shows (jeopardy-view.mjs).
import { boardChoices, boardYear, coverCategory, readJokes, YEAR_VALUES, yearBoard } from './jeopardy-year.mjs';
import { photo } from './jeopardy-photos.mjs';
import {
  DEFAULT_VALUES,
  newGame,
  normalizeGame,
  newId,
  rowCount,
  clueKey,
  addCategory,
  removeCategory,
  moveCategory,
  addRow,
  removeRow,
  setRowValue,
  fillState,
  newPlay,
  peopleOf,
  isOf,
  everyone,
  withMembers,
  award,
  mark,
  undo,
  secondRound,
  startSecond,
  randomDoubles,
  withDoubles,
  resultFor,
  partsFound,
  partNames,
  partOwner,
  solvers,
  chooser,
  markPart,
  maxWager,
  clampWager,
  remaining,
  standings,
  victory,
  emptyClue,
  groupCategories,
  authorBonus,
  numberOf,
  judgeGuesses,
  judgeVotes,
  sameName,
  saboteurs,
  credits,
  isHint,
  whyOf
} from './jeopardy-core.mjs';
import {
  cropPicture,
  drawBoard,
  drawBulbs,
  drawBuzzed,
  drawEnd,
  drawIntro,
  drawSolved,
  docLook,
  drawPodiums,
  drawTurn,
  growFrom,
  light,
  paintClue,
  paintHead,
  tileAt
} from './jeopardy-view.mjs';
import { saveCertificate } from './certificate.mjs';
import { playSound, soundButton } from './game-sounds.mjs';
import {
  ANSWER_SECONDS,
  buzzOf,
  loadBuzzes,
  FINAL_SECONDS,
  FUNNY_SECONDS,
  connectBuzzer,
  countdown,
  showTime,
  signedIn,
  startBuzzer,
  stopBuzzer
} from './jeopardy-buzzer.mjs';
import { boardSync } from './jeopardy-sync.mjs';
import { isOwner, giveCup, openAsk, askedBy, loadAsked, askedDone } from './jeopardy-questions.mjs';

const h = (tag, props = {}, ...children) => {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') el.className = v;
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (v !== false && v != null) el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...children.flat().filter(c => c != null && c !== false));
  return el;
};

// ---------------------------------------------------------------- storage
const DB = 'jeopardy',
  STORE = 'games';
let dbp;
const db = () =>
  (dbp ||= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'id' });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  }));
const tx = async (mode, fn) => {
  const d = await db();
  return new Promise((resolve, reject) => {
    const t = d.transaction(STORE, mode),
      store = t.objectStore(STORE),
      req = fn(store);
    t.oncomplete = () => resolve(req?.result);
    t.onerror = t.onabort = () => reject(t.error || new Error('Speichern fehlgeschlagen'));
  });
};
const listGames = async () =>
  ((await tx('readonly', s => s.getAll())) || []).map(normalizeGame).sort((a, b) => b.updated - a.updated);
const getGame = async id => {
  const g = await tx('readonly', s => s.get(id));
  return g ? normalizeGame(g) : null;
};
const storeGame = game => tx('readwrite', s => s.put(game));
const deleteGame = id => tx('readwrite', s => s.delete(id));
async function putGame(game) {
  await storeGame(game);
  sync.changed(game.id);
}

const local = {
  get(key, fallback) {
    try {
      const v = JSON.parse(localStorage.getItem(key));
      return v ?? fallback;
    } catch {
      return fallback;
    }
  },
  set(key, value) {
    stash.set(key, JSON.stringify(value));
  },
  drop(key) {
    stash.drop(key);
  }
};
const playKey = id => `jeopardyPlay:${id}`;

// ---------------------------------------------------------------- online: backup, and the same boards on every own device
async function boardsCall(path, init = {}) {
  const res = await fetch((await helperUrl()) + '/jeopardy/boards' + path, {
    cache: 'no-store',
    signal: AbortSignal.timeout(60000),
    ...init,
    headers: headersAs(signedIn(), init.headers)
  });
  if (!res.ok)
    throw Object.assign(new Error((await res.json().catch(() => ({}))).error || 'Fehler ' + res.status), {
      status: res.status
    });
  return res;
}
const sync = boardSync({
  store: {
    getGame,
    putGame: storeGame,
    deleteGame,
    ids: async () => (await listGames()).map(g => g.id),
    getPlay: id => local.get(playKey(id), null),
    setPlay: (id, value) => (value ? local.set(playKey(id), value) : local.drop(playKey(id))),
    meta: () => local.get('jeopardySync', {}),
    setMeta: all => local.set('jeopardySync', all)
  },
  call: async (query, body) => {
    const json = body && {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    };
    return (await boardsCall(query, json || {})).json();
  },
  sendPicture: (hash, body) =>
    boardsCall('/picture?hash=' + hash, {
      method: 'POST',
      headers: { 'Content-Type': 'application/octet-stream' },
      body
    }),
  loadPicture: async hash => new Uint8Array(await (await boardsCall('/picture?hash=' + hash)).arrayBuffer()),
  who: () => signedIn(),
  told(id, problem) {
    const text = !problem
      ? ''
      : problem === 'conflict'
        ? 'Auf einem anderen Gerät ging es mit diesem Board weiter. Dein Stand hier bleibt: In der Liste stehen danach beide.'
        : passing(problem)
          ? 'Die Online-Sicherung antwortet gerade nicht. In diesem Browser ist alles gespeichert, der Rest folgt beim nächsten Mal.'
          : failText(problem, 'Nur in diesem Browser gespeichert');
    for (const [view, box, now] of [
      ['viewEdit', 'editSync', edit],
      ['viewPlay', 'playSync', game]
    ])
      if (!$(view).hidden && now?.id === id) {
        $(box).textContent = text;
        $(box).hidden = !text;
      }
  }
});
let look = {}, // the running comparison with what lies online; look.off stops it
  lookedAt = 0;
async function compare() {
  look.off = true;
  const mine = (look = {}),
    notes = [];
  $('libSyncWho').replaceChildren();
  $('libSyncWho').className = '';
  $('libBackups').hidden = true;
  await Identity.ready;
  if (mine.off) return;
  if (!signedIn()) {
    $('libSync').textContent = 'Ohne Anmeldung liegen die Boards nur in diesem Browser.';
    return Identity.askSignIn($('libSyncWho'), compare, true);
  }
  $('libSync').textContent = 'Wird mit deinen anderen Geräten abgeglichen …';
  try {
    await sync.settle(mine, (text, passing) => {
      if (!passing) notes.push(text);
      else if (!mine.off) $('libSync').textContent = text;
    });
    lookedAt = Date.now();
    if (!mine.off)
      $('libSync').textContent = sync.online().some(b => !b.deleted)
        ? `Online gesichert, nur für dich sichtbar. Letzter Abgleich ${clockHM.format(lookedAt)}.`
        : 'Online liegt noch kein Board von dir. Hast du auf einem anderen Gerät eins, öffne diese Seite dort einmal angemeldet.';
  } catch (e) {
    if (!mine.off) $('libSync').textContent = failText(e, 'Nicht alles online gesichert');
  }
  if (mine.off) return;
  $('libBackups').hidden = !sync.online().some(b => b.versions.length);
  if (notes.length) libMessage(notes.join('\n'));
  await drawLibrary();
}
// the newest state of a board before it opens; without an answer in time the one of this browser is used
async function newest(id) {
  await Identity.ready;
  if (!signedIn()) return '';
  const mine = (look = {}),
    notes = [];
  const done = sync.settle(mine, (text, passing) => passing || notes.push(text), id).catch(() => {});
  await Promise.race([done, new Promise(r => setTimeout(r, 4000))]);
  mine.off = true;
  return notes.join('\n');
}
document.addEventListener('visibilitychange', async () => {
  if (document.visibilityState === 'hidden') return sync.flush();
  if (Date.now() - lookedAt < 60000 || !signedIn()) return;
  if (!$('viewLibrary').hidden) return compare();
  const now = !$('viewEdit').hidden ? edit : !$('viewPlay').hidden && !open ? game : null;
  if (!now) return;
  lookedAt = Date.now();
  // went on elsewhere while this page lay in the background: show that state (what only this device has stays, settle)
  if ((await sync.behind(now.id).catch(() => false)) && !open && !document.querySelector('dialog[open]')) route();
});
const dateTime = at => new Date(at).toLocaleString('de-DE', { dateStyle: 'medium', timeStyle: 'short' });
$('libBackups').onclick = () => {
  $('backupMsg').textContent = '';
  $('backupList').replaceChildren(
    ...sync
      .online()
      .filter(b => b.versions.length)
      .sort((a, b) => b.updated - a.updated)
      .map(b => {
        const versions = h(
          'select',
          { class: 'pill', 'aria-label': `Stand von „${b.title}“` },
          b.versions.map(v => new Option(dateTime(v.updated), v.rev))
        );
        const restore = async e => {
          e.target.disabled = true;
          $('backupMsg').textContent = 'Wird geholt …';
          const { updated } = b.versions.find(v => v.rev === +versions.value);
          try {
            const back = await sync.restore(
              b.id,
              versions.value,
              b.deleted ? b.title : `${b.title} (Stand vom ${dateTime(updated)})`
            );
            sync.changed(back.id);
            $('backupMsg').textContent = `„${back.title}“ steht jetzt in der Liste.`;
            drawLibrary();
          } catch (err) {
            $('backupMsg').textContent = failText(err, 'Nicht wiederhergestellt');
          }
          e.target.disabled = false;
        };
        return h(
          'li',
          {},
          h('b', {}, b.title, b.deleted ? h('small', {}, ' gelöscht') : ''),
          h(
            'div',
            { class: 'jeo-actions' },
            versions,
            h('button', { class: 'pill', type: 'button', onclick: restore }, 'Wiederherstellen')
          )
        );
      })
  );
  $('backupDlg').showModal();
};

// ---------------------------------------------------------------- images: scaled down so a board with pictures stays small
async function imageData(blob) {
  if (!blob || !/^image\//.test(blob.type)) throw new Error('Das ist kein Bild.');
  if (blob.type === 'image/gif' && blob.size < 3e6) return readAsDataUrl(blob); // keep animated GIFs
  const pic = await loadPicture(blob);
  const scale = pic.vector
    ? 1200 / Math.max(pic.width, pic.height)
    : Math.min(1, 1600 / Math.max(pic.width, pic.height));
  if (scale === 1 && blob.size < 400e3 && /^image\/(png|jpeg|webp)$/.test(blob.type)) {
    pic.close();
    return readAsDataUrl(blob);
  }
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(pic.width * scale);
  canvas.height = Math.round(pic.height * scale);
  canvas.getContext('2d').drawImage(pic.source, 0, 0, canvas.width, canvas.height);
  pic.close();
  return canvasData(canvas);
}
// A picture by its address: a data: link is the picture itself, everything else the votes helper fetches (other
// sites don't let this page read theirs)
async function linkedImage(text) {
  let url;
  try {
    url = new URL(text.trim());
    if (/(^|\.)google\./.test(url.hostname) && url.searchParams.get('imgurl'))
      url = new URL(url.searchParams.get('imgurl'));
  } catch {}
  const inline = /^data:(image\/[\w.+-]+);base64,(.+)$/s.exec(url?.href || '');
  if (inline) return new Blob([Uint8Array.from(atob(inline[2]), c => c.charCodeAt(0))], { type: inline[1] });
  if (!/^https?:$/.test(url?.protocol)) throw new Error('Das ist kein Link zu einem Bild.');
  await Identity.ready;
  const api = await helperUrl();
  const res = await fetch(`${api}/jeopardy/image?url=${encodeURIComponent(url.href)}`, {
    headers: headersAs(signedIn()),
    signal: AbortSignal.timeout(30000)
  });
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Fehler ' + res.status);
  return res.blob();
}
async function canvasData(canvas) {
  const out = await new Promise(r => canvas.toBlob(r, 'image/webp', 0.85));
  if (out && out.type === 'image/webp') return readAsDataUrl(out);
  return canvas.toDataURL(canvas.width * canvas.height < 1e6 ? 'image/png' : 'image/jpeg', 0.88);
}
// A drawable picture: ImageBitmap where the browser can, otherwise an <img> (SVG, some BMPs)
async function loadPicture(blob) {
  try {
    const bitmap = await createImageBitmap(blob);
    return { source: bitmap, width: bitmap.width, height: bitmap.height, close: () => bitmap.close?.() };
  } catch {
    const url = URL.createObjectURL(blob),
      img = new Image();
    try {
      img.src = url;
      await img.decode();
      const width = img.naturalWidth || 1200,
        height = img.naturalHeight || 900; // an SVG without a size of its own
      return { source: img, width, height, vector: /svg/.test(blob.type), close: () => URL.revokeObjectURL(url) };
    } catch (e) {
      URL.revokeObjectURL(url);
      throw e;
    }
  }
}
// The pictures of one PowerPoint slide (question or answer) as one image, laid out as on the slide and cropped as
// there. Returns { src, broken } (broken: pictures the browser couldn't read).
async function slidePicture(parts) {
  if (parts.length === 1 && !parts[0].crop) {
    try {
      return { src: await imageData(new Blob([parts[0].bytes], { type: parts[0].type })), broken: 0 };
    } catch {
      return { src: '', broken: 1 };
    }
  }
  const loaded = [];
  let broken = 0;
  for (const part of parts) {
    try {
      const pic = await loadPicture(new Blob([part.bytes], { type: part.type }));
      const [l, t, r, b] = (part.crop || [0, 0, 0, 0]).map(v => Math.min(0.95, Math.max(0, v)));
      const sw = Math.max(1, pic.width * (1 - l - r)),
        sh = Math.max(1, pic.height * (1 - t - b));
      loaded.push({ pic, sx: pic.width * l, sy: pic.height * t, sw, sh, box: part.box });
    } catch {
      broken++;
    }
  }
  if (!loaded.length) return { src: '', broken };
  // where each goes: its place on the slide, or side by side when PowerPoint didn't say
  if (loaded.some(x => !x.box)) {
    let x = 0;
    for (const p of loaded) {
      const w = (1000 * p.sw) / p.sh;
      p.box = { x, y: 0, w, h: 1000 };
      x += w + 40;
    }
  }
  const minX = Math.min(...loaded.map(p => p.box.x)),
    minY = Math.min(...loaded.map(p => p.box.y));
  const W = Math.max(...loaded.map(p => p.box.x + p.box.w)) - minX,
    H = Math.max(...loaded.map(p => p.box.y + p.box.h)) - minY;
  // as sharp as the sharpest photo allows (SVGs are sharp at any size)
  const sharp = loaded.every(p => p.pic.vector)
    ? Infinity
    : Math.max(...loaded.filter(p => !p.pic.vector).map(p => p.sw / p.box.w));
  const scale = Math.min(1600 / Math.max(W, H), sharp);
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(W * scale));
  canvas.height = Math.max(1, Math.round(H * scale));
  const ctx = canvas.getContext('2d');
  for (const p of loaded) {
    ctx.drawImage(
      p.pic.source,
      p.sx,
      p.sy,
      p.sw,
      p.sh,
      (p.box.x - minX) * scale,
      (p.box.y - minY) * scale,
      p.box.w * scale,
      p.box.h * scale
    );
    p.pic.close();
  }
  return { src: await canvasData(canvas), broken };
}
const readAsDataUrl = blob =>
  new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });

function download(name, text) {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const a = h('a', { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
const fileName = title =>
  `${
    title
      .replace(/[^\p{L}\p{N} _-]+/gu, '')
      .trim()
      .replace(/\s+/g, '-') || 'jeopardy'
  }.jeopardy.json`;

// ---------------------------------------------------------------- routing: #edit=<id>, #play=<id>, otherwise the library
const views = ['viewLibrary', 'viewEdit', 'viewPlay', 'viewBuzz', 'viewAsk'];
const show = id =>
  views.forEach(v => {
    $(v).hidden = v !== id;
  });
let routes = 0;
async function route() {
  const turn = ++routes;
  look.off = true;
  if (saveTimer) await saveEdit();
  sync.flush();
  if (turn !== routes) return;
  closeClue(true);
  stopBuzzer();
  dropHost();
  if (location.hash === '#buzz') {
    show('viewBuzz');
    document.title = 'Buzzer · Jeopardy';
    return startBuzzer();
  }
  if (location.hash === '#fragen') {
    show('viewAsk');
    document.title = 'Fragen einreichen · Jeopardy';
    return openAsk();
  }
  const [, mode, id] = location.hash.match(/^#(edit|play)=(.+)$/) || [];
  let note = '';
  if (id) {
    libMessage('Neuester Stand wird geholt …');
    note = await newest(decodeURIComponent(id));
    if (turn !== routes) return;
    libMessage(note);
  }
  const game = id ? await getGame(decodeURIComponent(id)).catch(() => null) : null;
  if (game) {
    sync.open(game.id);
    if (mode === 'edit') openEditor(game);
    else openPlay(game);
    const box = $(mode === 'edit' ? 'editSync' : 'playSync');
    box.textContent = note;
    box.hidden = !note;
    return;
  }
  if (id && !game) history.replaceState(null, '', location.pathname);
  return openLibrary();
}
addEventListener('hashchange', route);
const go = (mode, id) => {
  location.hash = mode ? `${mode}=${encodeURIComponent(id)}` : '';
};

// ---------------------------------------------------------------- library
const libMessage = (text, error = false) => {
  $('libStatus').textContent = text;
  $('libStatus').classList.toggle('error', error);
};
async function openLibrary() {
  show('viewLibrary');
  document.title = 'Jeopardy · Simulcast-Plan';
  await drawLibrary();
  compare();
}
async function drawLibrary() {
  let games;
  try {
    games = await listGames();
  } catch {
    libMessage(
      'Dieser Browser erlaubt keinen Speicher für die Seite (privates Fenster?). Boards können dann nicht gespeichert werden.',
      true
    );
    games = [];
  }
  const list = $('libList');
  // W27: with no board yet, the drop area is the empty state (one dashed box instead of two)
  $('libDrop').textContent = games.length
    ? 'Oder eine .pptx- bzw. Board-Datei hierher ziehen'
    : 'Noch kein Board. Leg eins an, lies deine PowerPoint ein oder zieh eine .pptx- bzw. Board-Datei hierher.';
  $('libDrop').classList.toggle('jeo-drop-empty', !games.length);
  if (!games.length) {
    list.replaceChildren();
    return;
  }
  list.replaceChildren(
    ...games.map(g => {
      const { total, filled } = fillState(g),
        saved = local.get(playKey(g.id), null);
      return h(
        'li',
        {},
        h('b', {}, g.title),
        h(
          'small',
          {},
          `${g.categories.length} Kategorien · ${rowCount(g)} Zeilen · ${filled}/${total} Felder fertig${g.final ? ' · Final Jeopardy' : ''}${saved ? ' · Spiel läuft' : ''}`
        ),
        h(
          'small',
          {},
          `Geändert ${new Date(g.updated).toLocaleString('de-DE', { dateStyle: 'medium', timeStyle: 'short' })}`
        ),
        h(
          'div',
          { class: 'jeo-actions' },
          h(
            'button',
            { class: 'pill primary', type: 'button', onclick: () => go('play', g.id) },
            saved ? 'Weiterspielen' : 'Spielen'
          ),
          h('button', { class: 'pill', type: 'button', onclick: () => go('edit', g.id) }, 'Bearbeiten'),
          h(
            'button',
            {
              class: 'pill',
              type: 'button',
              onclick: async () => {
                const copy = normalizeGame({
                  ...structuredClone(g),
                  id: newId(),
                  title: `${g.title} (Kopie)`,
                  updated: Date.now()
                });
                await putGame(copy);
                openLibrary();
              }
            },
            'Duplizieren'
          ),
          h(
            'button',
            { class: 'pill', type: 'button', onclick: () => download(fileName(g.title), JSON.stringify(g)) },
            'Exportieren'
          ),
          h(
            'button',
            {
              class: 'pill danger',
              type: 'button',
              onclick: async () => {
                if (
                  !(await askConfirm(
                    sync.online().some(b => b.id === g.id && !b.deleted)
                      ? `„${g.title}“ löschen? Es verschwindet auch auf deinen anderen Geräten und bleibt 30 Tage unter „Sicherungen“.`
                      : `„${g.title}“ löschen? Das kann nicht rückgängig gemacht werden (außer du hast es exportiert).`,
                    'Löschen'
                  ))
                )
                  return;
                sync.removed(g.id);
                await deleteGame(g.id);
                local.drop(playKey(g.id));
                libMessage(`„${g.title}“ gelöscht.`);
                openLibrary();
              }
            },
            'Löschen'
          )
        )
      );
    })
  );
}

$('libNew').onclick = async () => {
  const game = newGame();
  try {
    await putGame(game);
  } catch {
    return libMessage('Speichern geht in diesem Browser nicht.', true);
  }
  go('edit', game.id);
};
// a filled board from the group's own year or one season; straight to the game, so the host hasn't seen the answers either
// with the boards that come finished (jeopardy-jokes.json, boards), only for reading aloud: no pictures
const READY = [['weihnachtsfahrt', 'Weihnachtsfahrt zu zweit']];
$('libYearOf').replaceChildren(
  ...boardChoices().map(c => new Option(c.label, c.value)),
  ...READY.map(([value, label]) => new Option(label, value))
);
// values: those of the first board when this is round 2, so it gets as many rows; five when the plan has too little for more
// before: the first board, whose shows and categories don't come again
async function buildYear(value, say, values = YEAR_VALUES, before = null) {
  say('Das Board wird gebaut …');
  const res = await fetch('chronicle-lite.json', { cache: 'no-cache' });
  if (!res.ok) throw new Error('HTTP ' + res.status);
  // without one of these there are other categories instead
  const extra = file =>
    fetch(file, { cache: 'no-cache' })
      .then(r => (r.ok ? r.json() : null))
      .catch(() => null);
  const chronicle = await res.json(),
    [jokes, scores] = await Promise.all(['jeopardy-jokes.json', 'quiz-scores.json'].map(extra)),
    more = { jokes, rated: scores?.items, before },
    seed = newId();
  let board = values.length > DEFAULT_VALUES.length && yearBoard(chronicle, boardYear(), seed, value, values, more);
  if (!board) board = yearBoard(chronicle, boardYear(), seed, value, (values = DEFAULT_VALUES), more);
  if (!board) throw new Error('Dafür stehen noch zu wenige Serien im Guckplan.');
  say('Die Cover werden geladen …');
  const loads = src =>
    Object.assign(new Image(), { src })
      .decode()
      .then(
        () => true,
        () => false
      );
  const covers = await coverCategory(
    board.covers,
    (q, v) => anilist(q, v, undefined, { retries: 1 }),
    loads,
    values,
    board.photos,
    photo
  ).catch(() => null);
  if (covers) board.categories.push(covers);
  const game = normalizeGame(board);
  await putGame(game);
  say('');
  return { game, covers: !!covers };
}
$('libYear').onclick = async () => {
  $('libYear').disabled = true;
  try {
    const value = $('libYearOf').value;
    if (READY.some(([key]) => key === value)) {
      const res = await fetch('jeopardy-jokes.json', { cache: 'no-cache' });
      if (!res.ok) throw new Error('Keine Verbindung.');
      const ready = normalizeGame(readJokes((await res.json()).boards[value]));
      await putGame(ready);
      return go('play', ready.id);
    }
    const { game, covers } = await buildYear(value, libMessage);
    if (!covers) {
      await openLibrary();
      return libMessage(
        `„${game.title}“ steht in der Liste, aber ohne Cover: AniList antwortet gerade nicht. Spiel es so, oder bau es später nochmal.`
      );
    }
    go('play', game.id);
  } catch (err) {
    libMessage(`Das Board ließ sich nicht bauen: ${err.message}`, true);
  } finally {
    $('libYear').disabled = false;
  }
};
$('libPptx').onchange = e => {
  const f = e.target.files[0];
  e.target.value = '';
  if (f) importFile(f);
};
$('libJson').onchange = e => {
  const f = e.target.files[0];
  e.target.value = '';
  if (f) importFile(f);
};

async function importFile(file) {
  if (/\.pptx$/i.test(file.name) || file.type.includes('presentationml')) return importPptx(file);
  if (/\.ppt$/i.test(file.name))
    return libMessage(
      'Alte .ppt-Dateien gehen nicht: in PowerPoint „Speichern unter“ → .pptx, dann hier einlesen.',
      true
    );
  if (/\.json$/i.test(file.name) || file.type === 'application/json') return importJson(file);
  libMessage('Bitte eine .pptx- oder .json-Datei wählen.', true);
}

async function importJson(file) {
  try {
    const data = JSON.parse(await file.text());
    const list = Array.isArray(data) ? data : [data];
    if (!list.every(g => g && Array.isArray(g.categories))) throw new Error('Das ist keine Board-Datei.');
    const existing = new Set((await listGames()).map(g => g.id));
    for (const raw of list) {
      const g = normalizeGame(raw);
      if (existing.has(g.id)) g.id = newId(); // never overwrite a board here with a file of the same board
      g.updated = Date.now();
      await putGame(g);
    }
    libMessage(list.length === 1 ? `„${normalizeGame(list[0]).title}“ geöffnet.` : `${list.length} Boards geöffnet.`);
    openLibrary();
  } catch (err) {
    libMessage(`Die Datei ließ sich nicht öffnen: ${err.message}`, true);
  }
}

async function importPptx(file) {
  libMessage(`„${file.name}“ wird gelesen … (${(file.size / 1e6).toFixed(1)} MB)`);
  try {
    const { parsePptx } = await import('./jeopardy-pptx.mjs');
    const result = await parsePptx(await file.arrayBuffer());
    if (!result.games.length) throw new Error(result.notes[0] || 'Keine Fragen gefunden.');
    let first = null,
      broken = 0;
    const still = new Set(); // fields whose animated GIF is too big to keep moving (imageData, slidePicture)
    for (const raw of result.games) {
      for (const cat of raw.categories)
        for (const clue of cat.clues)
          for (const k of ['qImg', 'aImg', 'hintImg']) {
            if (!(k in clue)) continue;
            const m = clue[k];
            clue[k] = '';
            if (m?.parts) {
              const out = await slidePicture(m.parts);
              clue[k] = out.src;
              broken += out.broken;
              const one = m.parts.length === 1 && !m.parts[0].crop;
              if (m.parts.some(x => x.type === 'image/gif' && !(one && x.bytes.length < 3e6)))
                still.add(`${cat.name} ${clue.value}`);
            }
          }
      if (raw.final)
        for (const k of ['qImg', 'aImg']) {
          const m = raw.final[k];
          raw.final[k] = '';
          if (m?.parts) {
            const out = await slidePicture(m.parts);
            raw.final[k] = out.src;
            broken += out.broken;
          }
        }
      const g = normalizeGame({ ...raw, id: newId(), updated: Date.now() });
      await putGame(g);
      first ||= g;
    }
    const notes = [...result.notes];
    if (broken) notes.push(`${broken} Bild(er) ließen sich nicht lesen.`);
    if (still.size)
      notes.push(
        `GIFs stehen hier still: ${[...still].join(', ')}. Ein GIF unter 3 MB, im Feld einzeln eingefügt, bewegt sich.`
      );
    local.set('jeopardyImportNote', {
      id: first.id,
      text: [
        `Aus ${result.slides} Folien gelesen. Bitte kurz prüfen: Kategorien, Fragen und Antworten sind geraten.`,
        ...notes
      ].join('\n')
    });
    go('edit', first.id);
  } catch (err) {
    libMessage(`Die PowerPoint ließ sich nicht einlesen: ${err.message}`, true);
  }
}

// drag & drop anywhere on the library
let dragDepth = 0;
addEventListener('dragenter', e => {
  if ($('viewLibrary').hidden || !e.dataTransfer?.types.includes('Files')) return;
  dragDepth++;
  document.body.classList.add('jeo-dragging');
});
addEventListener('dragleave', () => {
  if (--dragDepth <= 0) {
    dragDepth = 0;
    document.body.classList.remove('jeo-dragging');
  }
});
addEventListener('dragover', e => {
  if (!$('viewLibrary').hidden && e.dataTransfer?.types.includes('Files')) e.preventDefault();
});
addEventListener('drop', e => {
  dragDepth = 0;
  document.body.classList.remove('jeo-dragging');
  if ($('viewLibrary').hidden || !e.dataTransfer?.files.length) return;
  e.preventDefault();
  importFile(e.dataTransfer.files[0]);
});

// ---------------------------------------------------------------- editor
let edit = null,
  saveTimer = 0;
const saved = text => {
  $('editSaved').textContent = text;
};
async function saveEdit() {
  clearTimeout(saveTimer);
  saveTimer = 0;
  try {
    await putGame(edit);
    saved('Gespeichert');
  } catch {
    saved('Nicht gespeichert! Speicher voll? Bilder verkleinern oder exportieren.');
  }
}
function changed(redraw = false) {
  edit.updated = Date.now();
  saved('Speichert …');
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveEdit, 400);
  if (redraw) drawEditBoard();
  editHint();
}
addEventListener('beforeunload', () => {
  if (saveTimer && edit) putGame(edit);
});

function openEditor(game) {
  edit = game;
  show('viewEdit');
  document.title = `${game.title} bearbeiten · Jeopardy`;
  $('editTitle').value = game.title;
  saved('');
  drawEditBoard();
  drawFinalEdit();
  editHint();
}
function editHint() {
  const { total, filled } = fillState(edit),
    note = local.get('jeopardyImportNote', null);
  const parts = [];
  if (note?.id === edit.id) parts.push(note.text);
  parts.push(
    filled === total
      ? `Alle ${total} Felder haben Frage und Antwort.`
      : `${filled} von ${total} Feldern fertig. Feld anklicken zum Bearbeiten; leere Felder bleiben im Spiel leer.`
  );
  $('editHint').textContent = parts.join('\n');
  $('editHint').style.whiteSpace = 'pre-line';
}
$('editTitle').oninput = e => {
  edit.title = e.target.value.trim() || 'Jeopardy';
  changed();
};
$('editBack').onclick = () => {
  local.drop('jeopardyImportNote');
  go();
};
$('editPlay').onclick = async () => {
  await saveEdit();
  local.drop('jeopardyImportNote');
  go('play', edit.id);
};
$('editExport').onclick = () => download(fileName(edit.title), JSON.stringify(edit));
$('editAddCat').onclick = () => {
  if (edit.categories.length >= 12) return;
  addCategory(edit);
  changed(true);
};
$('editAddRow').onclick = () => {
  if (rowCount(edit) >= 10) return;
  addRow(edit);
  changed(true);
};

function drawEditBoard() {
  const board = $('editBoard'),
    rows = rowCount(edit),
    cols = edit.categories.length;
  board.style.setProperty('--cols', cols);
  const cells = [h('div', {})];
  edit.categories.forEach((cat, c) => {
    const name = h('textarea', {
      rows: 2,
      maxlength: 60,
      'aria-label': `Name der Kategorie ${c + 1}`,
      placeholder: 'Kategorie'
    });
    name.value = cat.name;
    name.oninput = () => {
      cat.name = name.value;
      changed();
    };
    cells.push(
      h(
        'div',
        { class: 'jeo-cat' },
        name,
        h(
          'div',
          { class: 'jeo-col-tools' },
          h(
            'button',
            {
              type: 'button',
              title: 'Nach links',
              'aria-label': 'Kategorie nach links',
              disabled: c === 0,
              onclick: () => {
                moveCategory(edit, c, -1);
                changed(true);
              }
            },
            '◀'
          ),
          h(
            'button',
            {
              type: 'button',
              title: 'Nach rechts',
              'aria-label': 'Kategorie nach rechts',
              disabled: c === cols - 1,
              onclick: () => {
                moveCategory(edit, c, 1);
                changed(true);
              }
            },
            '▶'
          ),
          h(
            'button',
            {
              type: 'button',
              title: 'Kategorie löschen',
              'aria-label': 'Kategorie löschen',
              disabled: cols < 2,
              onclick: async () => {
                if (
                  cat.clues.some(k => k.q || k.a || k.qImg) &&
                  !(await askConfirm(`Kategorie „${cat.name}“ mit ihren Fragen löschen?`, 'Löschen'))
                )
                  return;
                removeCategory(edit, c);
                changed(true);
              }
            },
            '✕'
          )
        )
      )
    );
  });
  for (let r = 0; r < rows; r++) {
    const value = h('input', {
      type: 'number',
      step: 50,
      min: 0,
      inputmode: 'numeric',
      'aria-label': `Punkte in Zeile ${r + 1}`
    });
    value.value = edit.categories[0].clues[r].value;
    value.onchange = () => {
      setRowValue(edit, r, Math.max(0, Math.round(+value.value || 0)));
      changed(true);
    };
    cells.push(
      h(
        'div',
        { class: 'jeo-row-head' },
        value,
        h(
          'div',
          { class: 'jeo-row-tools' },
          h(
            'button',
            {
              type: 'button',
              title: 'Zeile löschen',
              'aria-label': `Zeile ${r + 1} löschen`,
              disabled: rows < 2,
              onclick: async () => {
                if (
                  edit.categories.some(cat => cat.clues[r].q || cat.clues[r].a) &&
                  !(await askConfirm('Diese Zeile mit allen ihren Fragen löschen?', 'Löschen'))
                )
                  return;
                removeRow(edit, r);
                changed(true);
              }
            },
            '✕'
          )
        )
      )
    );
    edit.categories.forEach((cat, c) => {
      const k = cat.clues[r],
        done = (k.q || k.qImg) && (k.a || k.aImg),
        empty = !k.q && !k.a && !k.qImg && !k.aImg;
      cells.push(
        h(
          'button',
          {
            type: 'button',
            class: `jeo-tile${empty ? ' empty' : done ? '' : ' half'}`,
            'aria-label': `${cat.name || 'Kategorie'} für ${k.value} bearbeiten`,
            onclick: () => openClueEditor(c, r)
          },
          empty
            ? `+ ${k.value}`
            : [
                h('span', { class: 'q' }, k.q || (k.qImg ? '(Bild)' : '— Frage fehlt —')),
                h('span', { class: 'a' }, k.a || (k.aImg ? '(Bild)' : '— Antwort fehlt —')),
                (k.dd || k.value !== edit.categories[0].clues[r].value || k.qImg || k.aImg) &&
                  h(
                    'span',
                    { class: 'tags' },
                    k.dd && h('span', {}, 'Daily Double'),
                    (k.qImg || k.aImg) && h('span', {}, 'Bild'),
                    k.value !== edit.categories[0].clues[r].value && h('span', {}, `${k.value} Punkte`)
                  )
              ]
        )
      );
    });
  }
  board.replaceChildren(...cells);
}

// One image slot: preview, choose, paste (a picture or a link to one), remove
function imageField(el, get, set) {
  const input = h('input', { type: 'file', accept: 'image/*', hidden: true });
  const link = h('input', {
    type: 'text',
    placeholder: 'Bild oder Link einfügen (Strg+V)',
    'aria-label': 'Bild oder Link einfügen'
  });
  const status = h('span', { role: 'status' });
  const draw = () => {
    const src = get() || '';
    link.value = status.textContent = '';
    el.replaceChildren(
      src ? h('img', { src, alt: '' }) : h('span', {}, 'Kein Bild'),
      h('label', { class: 'pill' }, src ? 'Anderes Bild' : 'Bild hinzufügen', input),
      link,
      src &&
        h(
          'button',
          {
            type: 'button',
            class: 'pill',
            onclick: () => {
              set('');
              draw();
            }
          },
          'Bild entfernen'
        ),
      status
    );
  };
  const take = async from => {
    const spot = at,
      board = edit;
    status.textContent = 'Lädt …';
    try {
      const src = await imageData(await from);
      if (edit !== board) return;
      const now = at; // a link takes a moment: the picture belongs to the field it was added to
      at = spot;
      set(src);
      at = now;
      draw();
    } catch (e) {
      if (at === spot) status.textContent = e.name === 'TimeoutError' ? 'Der Link antwortet nicht.' : e.message;
    }
  };
  const takeLink = () => {
    const text = link.value;
    link.value = '';
    if (text.trim()) take(linkedImage(text));
  };
  link.onchange = takeLink;
  link.onkeydown = e => {
    if (e.key !== 'Enter') return;
    e.preventDefault(); // Enter would close the dialog
    takeLink();
  };
  input.onchange = () => {
    const f = input.files[0];
    input.value = '';
    if (f) take(f);
  };
  el.onpaste = e => {
    const f = [...(e.clipboardData?.files || [])].find(f => f.type.startsWith('image/'));
    const text = e.clipboardData?.getData('text');
    if (!f && !text) return;
    e.preventDefault();
    take(f || linkedImage(text));
  };
  el.tabIndex = -1;
  draw();
  return { draw, take };
}

let at = null;
const dlgImages = {
  qImg: imageField(
    document.querySelector('#clueDlg [data-img="qImg"]'),
    () => at && edit.categories[at[0]].clues[at[1]].qImg,
    v => {
      edit.categories[at[0]].clues[at[1]].qImg = v;
      delete edit.categories[at[0]].clues[at[1]].crop; // one's own picture is shown whole
      changed(true);
    }
  ),
  hintImg: imageField(
    document.querySelector('#clueDlg [data-img="hintImg"]'),
    () => at && edit.categories[at[0]].clues[at[1]].hintImg,
    v => {
      edit.categories[at[0]].clues[at[1]].hintImg = v;
      changed(true);
    }
  ),
  aImg: imageField(
    document.querySelector('#clueDlg [data-img="aImg"]'),
    () => at && edit.categories[at[0]].clues[at[1]].aImg,
    v => {
      edit.categories[at[0]].clues[at[1]].aImg = v;
      changed(true);
    }
  ),
  bg: imageField(
    document.querySelector('#clueDlg [data-img="bg"]'),
    () => at && edit.categories[at[0]].bg,
    v => {
      edit.categories[at[0]].bg = v;
      changed(true);
    }
  ),
  fakeImg: imageField(
    document.querySelector('#clueDlg [data-img="fakeImg"]'),
    () => at && edit.categories[at[0]].clues[at[1]].fakeImg,
    v => {
      edit.categories[at[0]].clues[at[1]].fakeImg = v;
      changed(true);
    }
  )
};
// the explained answer: up to four rows, the words of the question and why they fit; an emptied row is gone
const MOST_WHY = 4;
function whyField(box, item, done) {
  const note = h('span', { class: 'jeo-muted' }, 'Kommen nach der Antwort nacheinander, der wichtigste zuletzt.'),
    rows = h('div', { class: 'jeo-why-rows' }),
    add = h('button', { class: 'pill', type: 'button' });
  const count = () => {
    const n = rows.children.length;
    note.hidden = !n;
    add.hidden = n >= MOST_WHY;
    add.textContent = n ? '+ Noch ein Hinweis' : '+ Hinweise für die Auflösung erklären';
  };
  const save = () => {
    const why = whyOf({ why: [...rows.children].map(row => [...row.querySelectorAll('textarea')].map(t => t.value)) });
    delete item().why;
    Object.assign(item(), why);
    done();
  };
  const addRow = ([words, because] = ['', '']) => {
    const field = (label, value, hint) =>
      h('label', {}, label, h('textarea', { rows: 1, placeholder: hint, oninput: save }, value));
    rows.append(
      h(
        'div',
        {},
        field('Stelle aus der Frage', words, 'Kann leer bleiben'),
        field('Erklärung', because, 'Warum passt das zur Antwort?')
      )
    );
    count();
  };
  add.onclick = () => {
    addRow();
    rows.lastChild.querySelector('textarea').focus();
  };
  box.append(note, rows, add);
  return {
    draw() {
      rows.replaceChildren();
      (item()?.why || []).forEach(addRow);
      count();
    }
  };
}
const dlgWhy = whyField(
  $('dlgWhy'),
  () => current(),
  () => changed(true)
);
// paste a picture straight into the question/answer box
for (const [id, slot] of [
  ['dlgQ', 'qImg'],
  ['dlgA', 'aImg'],
  ['dlgHint', 'hintImg'],
  ['dlgFake', 'fakeImg']
])
  $(id).addEventListener('paste', e => {
    const f = [...(e.clipboardData?.files || [])].find(f => f.type.startsWith('image/'));
    if (f) {
      e.preventDefault();
      dlgImages[slot].take(f);
    }
  });
function openClueEditor(c, r) {
  at = [c, r];
  const k = edit.categories[c].clues[r];
  $('clueDlgHead').textContent = `${edit.categories[c].name || `Kategorie ${c + 1}`} · ${k.value}`;
  $('dlgQ').value = k.q;
  $('dlgA').value = k.a;
  $('dlgValue').value = k.value;
  dlgWhy.draw();
  drawPartsEdit(!!k.parts);
  $('dlgDD').checked = k.dd;
  dlgImages.qImg.draw();
  dlgImages.aImg.draw();
  $('dlgBgFor').textContent = `Hintergrund für alle Felder von „${edit.categories[c].name || `Kategorie ${c + 1}`}“`;
  dlgImages.bg.draw();
  $('dlgBig').checked = !!k.big;
  drawFakeEdit(!!(k.fake || k.fakeImg));
  drawHintEdit(!!(k.hint || k.hintImg));
  const flat = c * rowCount(edit) + r,
    last = edit.categories.length * rowCount(edit) - 1;
  $('dlgPrev').disabled = flat === 0;
  $('dlgNext').disabled = flat === last;
  if (!$('clueDlg').open) $('clueDlg').showModal();
  $('dlgQ').focus();
}
const current = () => edit.categories[at[0]].clues[at[1]];
$('dlgQ').oninput = () => {
  current().q = $('dlgQ').value;
  changed(true);
};
$('dlgA').oninput = () => {
  current().a = $('dlgA').value;
  changed(true);
};
// the step in between, only there when wanted; a deck read in earlier may have it in the place of the answer
function drawHintEdit(on) {
  const k = current();
  $('dlgHintBox').hidden = !on;
  $('dlgHintAdd').hidden = on;
  $('dlgHintAdd').textContent = isHint(k.a) ? 'Das ist ein Tipp, nicht die Antwort' : '+ Tipp für halbe Punkte';
  $('dlgHint').value = k.hint || '';
  dlgImages.hintImg.draw();
}
$('dlgHintAdd').onclick = () => {
  const k = current(),
    moved = isHint(k.a);
  if (moved) {
    Object.assign(k, { hint: k.a, hintImg: k.aImg, a: '', aImg: '' });
    $('dlgA').value = '';
    dlgImages.aImg.draw();
    changed(true);
  }
  drawHintEdit(true);
  $(moved ? 'dlgA' : 'dlgHint').focus();
};
$('dlgHint').oninput = () => {
  current().hint = $('dlgHint').value;
  changed(true);
};
$('dlgValue').onchange = () => {
  current().value = Math.max(0, Math.round(+$('dlgValue').value || 0));
  changed(true);
};
$('dlgBig').onchange = () => {
  current().big = $('dlgBig').checked;
  changed(true);
};
function drawFakeEdit(on) {
  $('dlgFakeBox').hidden = !on;
  $('dlgFakeAdd').hidden = on;
  $('dlgFake').value = current().fake || '';
  dlgImages.fakeImg.draw();
}
$('dlgFakeAdd').onclick = () => {
  drawFakeEdit(true);
  $('dlgFake').focus();
};
$('dlgFake').oninput = () => {
  current().fake = $('dlgFake').value;
  changed(true);
};
function drawPartsEdit(on) {
  $('dlgPartsBox').hidden = !on;
  $('dlgPartsAdd').hidden = on;
  $('dlgParts').value = (current().parts || []).join('\n');
}
$('dlgPartsAdd').onclick = () => {
  drawPartsEdit(true);
  // the answer usually has the names already; a "(series)" on a line of its own belongs to the name above
  $('dlgParts').value = current().a.replace(/\n\s*(?=\()/g, ' ');
  $('dlgParts').oninput();
  $('dlgParts').focus();
};
$('dlgParts').oninput = () => {
  const names = partNames($('dlgParts').value.split('\n'));
  if (names.length > 1) current().parts = names;
  else delete current().parts;
  changed(true);
};
$('dlgDD').onchange = () => {
  current().dd = $('dlgDD').checked;
  changed(true);
};
$('dlgClear').onclick = async () => {
  if (!(await askConfirm('Frage, Antwort und Bilder dieses Feldes leeren?', 'Leeren'))) return;
  const v = current().value;
  edit.categories[at[0]].clues[at[1]] = emptyClue(v);
  changed(true);
  openClueEditor(...at);
};
const step = by => {
  const rows = rowCount(edit),
    flat = at[0] * rows + at[1] + by;
  if (flat < 0 || flat >= edit.categories.length * rows) return;
  openClueEditor(Math.floor(flat / rows), flat % rows);
};
$('dlgPrev').onclick = () => step(-1);
$('dlgNext').onclick = () => step(1);
$('clueDlg').addEventListener('keydown', e => {
  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
    e.preventDefault();
    step(1);
  }
});

// Final Jeopardy fields
const finalImages = {
  qImg: imageField(
    document.querySelector('[data-img="finalQImg"]'),
    () => edit?.final?.qImg,
    v => {
      edit.final.qImg = v;
      changed();
    }
  ),
  aImg: imageField(
    document.querySelector('[data-img="finalAImg"]'),
    () => edit?.final?.aImg,
    v => {
      edit.final.aImg = v;
      changed();
    }
  )
};
const finalWhy = whyField(
  $('finalWhy'),
  () => edit?.final,
  () => changed()
);
let finalDraft = null; // what was typed before Final Jeopardy was switched off, back when switched on again
function drawFinalEdit() {
  $('finalOn').checked = !!edit.final;
  $('finalFields').hidden = !edit.final;
  const f = edit.final || { category: '', q: '', a: '' };
  $('finalCategory').value = f.category;
  $('finalQ').value = f.q;
  $('finalA').value = f.a;
  finalImages.qImg.draw();
  finalImages.aImg.draw();
  finalWhy.draw();
}
$('finalOn').onchange = () => {
  if ($('finalOn').checked) edit.final = finalDraft || { category: '', q: '', a: '', qImg: '', aImg: '' };
  else {
    finalDraft = edit.final;
    edit.final = null;
  }
  changed();
  drawFinalEdit();
};
for (const [id, k] of [
  ['finalCategory', 'category'],
  ['finalQ', 'q'],
  ['finalA', 'a']
])
  $(id).oninput = () => {
    if (edit.final) {
      edit.final[k] = $(id).value;
      changed();
    }
  };

// ---------------------------------------------------------------- play
let game = null,
  play = null,
  second = null; // the board of round 2, if one was chosen
function savePlay() {
  play.at = Date.now();
  local.set(playKey(game.id), play);
  sync.changed(game.id);
}

function openPlay(g) {
  game = g;
  show('viewPlay');
  document.title = `${g.title} · Jeopardy`;
  const saved = local.get(playKey(g.id), null);
  if (saved?.players?.length && saved.gameId === g.id) play = saved;
  else play = null;
  if (play && play.inProgress) return startStage();
  drawSetup(saved);
}

function drawSetup(saved) {
  $('playSetup').hidden = false;
  $('playStage').hidden = true;
  $('setupTitle').textContent = game.title;
  const teams = saved?.players?.some(p => p.members) ? saved.players : null,
    names = saved?.players?.flatMap(peopleOf) || local.get('jeopardyNames', ['', '']);
  $('setupTeams').checked = !!teams; // everyone for themselves unless chosen for this game
  $('setupTeamNames').replaceChildren();
  (teams?.map(p => p.name) || local.get('jeopardyTeams', ['', ''])).forEach(name => addTeamRow(name));
  $('setupPlayers').replaceChildren();
  (names.length ? names : ['', '']).forEach(name => addPlayerRow(name));
  if (teams) teamPicks().forEach((pick, i) => (pick.value = everyone(saved)[i].i));
  drawTeams();
  $('setupNegative').checked = saved ? saved.negative !== false : local.get('jeopardyNegative', true);
  $('setupDoubles').value = saved ? saved.random || '' : local.get('jeopardyDoubles', '');
  $('setupResume').hidden = !saved?.players?.length;
  $('setupBuzz').checked = !!(saved ? saved.buzzer : local.get('jeopardyBuzzer', false));
  drawAsked();
  drawSecond();
  seen.clear();
  hostBuzzer($('setupBuzz').checked);
  $('setupPlayers').querySelector('input')?.focus();
}
// round 2: another board of this browser, or a new one from the Guckplan
async function drawSecond(chosen = '') {
  const own = game.id,
    boards = (await listGames().catch(() => [])).filter(g => g.id !== own);
  if (game.id !== own) return;
  const group = (label, options) => (options.length ? h('optgroup', { label }, options) : '');
  $('setupSecond').replaceChildren(
    new Option('keine', ''),
    group(
      'Deine Boards',
      boards.map(g => new Option(g.title, g.id))
    ),
    group(
      'Neu aus eurem Guckplan',
      boardChoices().map(c => new Option(c.label, 'year:' + c.value))
    )
  );
  $('setupSecond').value = chosen;
}
// "Fragen von euch": only the owner hosts them (the helper checks it), and only who sent some is shown here
async function drawAsked() {
  $('setupAsk').checked = false;
  $('setupAskRow').hidden = $('setupStatus').hidden = true;
  const counts = Object.entries(await askedBy().catch(() => ({})));
  $('setupAskRow').hidden = !counts.length || game.categories.length >= 12;
  $('setupAskText').textContent =
    `(${counts.map(([name, n]) => `${name} ${n}`).join(', ')}; erst am Spieleabend anhaken, geöffnete Fragen sind verbraucht)`;
}
// Teams: names, and in each player's row the team they are in
const teamPicks = () => [...$('setupPlayers').querySelectorAll('select')],
  teamInputs = () => [...$('setupTeamNames').querySelectorAll('input')],
  teamNames = () => teamInputs().map((input, i) => input.value.trim() || `Team ${i + 1}`);
function addTeamRow(name = '') {
  const input = h('input', { type: 'text', maxlength: 30, value: name, oninput: drawTeams }),
    remove = e => {
      if (teamInputs().length < 3) return;
      const gone = teamInputs().indexOf(input);
      e.target.closest('div').remove();
      for (const pick of teamPicks()) if (+pick.value >= gone) pick.value = Math.max(0, pick.value - 1);
      drawTeams();
    };
  $('setupTeamNames').append(
    h(
      'div',
      {},
      input,
      h('button', { type: 'button', 'aria-label': 'Team entfernen', title: 'Team entfernen', onclick: remove }, '✕')
    )
  );
  return input;
}
function drawTeams() {
  $('setupTeamBox').hidden = !$('setupTeams').checked;
  teamInputs().forEach((input, i) => {
    input.placeholder = `Team ${i + 1}`;
    input.setAttribute('aria-label', `Name von Team ${i + 1}`);
  });
  for (const pick of teamPicks()) {
    const now = Math.min(pick.value, teamInputs().length - 1);
    pick.replaceChildren(...teamNames().map((name, i) => new Option(name, i)));
    pick.value = now;
    pick.hidden = !$('setupTeams').checked;
  }
}
// the one with the fewest people so far
function smallestTeam() {
  const picks = teamPicks(),
    sizes = teamInputs().map((_, i) => picks.filter(p => +p.value === i).length);
  return sizes.indexOf(Math.min(...sizes));
}
$('setupTeams').onchange = drawTeams;
$('setupTeamAdd').onclick = () => {
  if (teamInputs().length >= 6) return;
  addTeamRow().focus();
  drawTeams();
};
$('setupTeamDraw').onclick = () => {
  const picks = teamPicks()
    .map(pick => [Math.random(), pick])
    .sort((a, b) => a[0] - b[0]);
  picks.forEach(([, pick], i) => (pick.value = i % teamInputs().length));
};
function addPlayerRow(name = '') {
  const n = $('setupPlayers').children.length + 1;
  const input = h('input', {
    type: 'text',
    maxlength: 30,
    placeholder: `Spieler ${n}`,
    'aria-label': `Name von Spieler ${n}`,
    value: name
  });
  input.onkeydown = e => {
    if (e.key === 'Enter') {
      e.preventDefault();
      $('setupStart').click();
    }
  };
  const team = h('select', { class: 'pill', 'aria-label': `Team von Spieler ${n}` }),
    size = smallestTeam();
  team.replaceChildren(...teamNames().map((name, i) => new Option(name, i)));
  team.value = size;
  team.hidden = !$('setupTeams').checked;
  $('setupPlayers').append(
    h(
      'div',
      {},
      input,
      team,
      h(
        'button',
        {
          type: 'button',
          'aria-label': 'Entfernen',
          title: 'Entfernen',
          onclick: e => {
            if ($('setupPlayers').children.length > 1) e.target.closest('div').remove();
          }
        },
        '✕'
      )
    )
  );
  return input;
}
$('setupAdd').onclick = () => {
  if ($('setupPlayers').children.length < 12) addPlayerRow().focus();
};
$('setupBack').onclick = () => go();
$('setupContinue').onclick = () => {
  play = local.get(playKey(game.id), null);
  play.inProgress = true;
  play.buzzer = $('setupBuzz').checked;
  savePlay();
  startStage();
};
const setupMessage = text => {
  $('setupStatus').hidden = !text;
  $('setupStatus').textContent = text;
};
$('setupStart').onclick = async () => {
  let extra = null,
    round2 = $('setupSecond').value;
  if (round2.startsWith('year:')) {
    $('setupStart').disabled = true;
    try {
      const built = await buildYear(
        round2.slice(5),
        setupMessage,
        game.categories[0].clues.map(k => k.value),
        game
      );
      round2 = built.game.id;
      await drawSecond(round2);
      if (!built.covers)
        return setupMessage(
          `„${built.game.title}“ ist als zweite Runde gewählt, aber ohne Cover: AniList antwortet gerade nicht. Mit „Los geht's“ spielst du es so.`
        );
    } catch (e) {
      return setupMessage(`Das Board für Runde 2 ließ sich nicht bauen: ${e.message}`);
    } finally {
      $('setupStart').disabled = false;
    }
    if ($('playSetup').hidden || $('viewPlay').hidden) return; // left in the meantime
  }
  if ($('setupAsk').checked) {
    $('setupStart').disabled = true;
    try {
      const values = game.categories[0].clues.map(k => k.value);
      extra = groupCategories(await loadAsked(), values, 12 - game.categories.length);
    } catch (e) {
      return setupMessage(failText(e, 'Eure Fragen ließen sich nicht laden') + ' Ohne Haken geht es ohne sie los.');
    } finally {
      $('setupStart').disabled = false;
    }
    if ($('playSetup').hidden || $('viewPlay').hidden) return; // left in the meantime
  }
  const names = [...$('setupPlayers').querySelectorAll('input')].map((i, n) => i.value.trim() || `Spieler ${n + 1}`);
  local.set('jeopardyNames', names);
  let teams = null;
  if ($('setupTeams').checked) {
    const of = teamPicks().map(pick => +pick.value);
    teams = teamNames()
      .map((name, t) => ({ name, members: names.filter((_, i) => of[i] === t) }))
      .filter(t => t.members.length);
    if (teams.length < 2) return setupMessage('Es braucht mindestens zwei Teams mit Leuten.');
    if (teams.some((t, i) => teams.findIndex(x => sameName(x.name, t.name)) < i))
      return setupMessage('Zwei Teams heißen gleich. Gib ihnen verschiedene Namen.');
    local.set(
      'jeopardyTeams',
      teamInputs().map(input => input.value.trim())
    );
  }
  local.set('jeopardyNegative', $('setupNegative').checked);
  play = newPlay(game, teams || names);
  if (extra) {
    play.extra = extra;
    // fields left over in the last column are not part of the game
    extra.forEach((cat, c) =>
      cat.clues.forEach((k, r) => {
        if (!k.q) play.used[clueKey(game.categories.length + c, r)] = true;
      })
    );
  }
  if (round2) play.second = round2;
  play.random = $('setupDoubles').value;
  local.set('jeopardyDoubles', play.random);
  if (play.random) play.doubles = randomDoubles(game, +play.random);
  play.negative = $('setupNegative').checked;
  play.buzzer = $('setupBuzz').checked;
  local.set('jeopardyBuzzer', play.buzzer);
  play.inProgress = true;
  savePlay();
  startStage();
};

async function startStage() {
  const now = play;
  second = play.second ? await getGame(play.second).catch(() => null) : null;
  if (play !== now || $('viewPlay').hidden) return; // left in the meantime
  if (play.round === 2 && !second) {
    play.inProgress = false;
    savePlay();
    drawSetup(play);
    return setupMessage('Das Board der zweiten Runde ist auf diesem Gerät nicht mehr da.');
  }
  $('playSetup').hidden = true;
  $('playStage').hidden = false;
  if (play.round === 2) game = secondRound(game, second);
  if (play.doubles) game = withDoubles(game, play.doubles);
  if (play.round !== 2 && play.extra) game = { ...game, categories: [...game.categories, ...play.extra] };
  introduce();
  drawTitle();
  drawPlayBoard();
  drawScores();
  hostBuzzer(!!play.buzzer);
  keepAwake();
}
// The categories of a round one by one, once, before its first field. intro: which one is on, null: none
let intro = null;
function introduce() {
  const round = play.round || 1,
    fresh = play.introduced !== round && !alreadyPlayed();
  intro = fresh ? 0 : null;
  drawIntroNow();
}
// fields are used up from the start where "Fragen von euch" has fewer questions than the board has rows
const alreadyPlayed = () => play.log.some(e => !/^1:/.test(e.key)) || bulbs()[0] > 0;
function drawIntroNow() {
  $('playIntro').hidden = intro == null;
  if (intro != null)
    drawIntro(
      $('playIntro'),
      introView(),
      () => nextIntro(1),
      () => nextIntro(Infinity)
    );
}
const introView = () => {
  const { name, how } = game.categories[intro];
  return { i: intro, n: game.categories.length, name, how };
};
function nextIntro(by) {
  intro = Math.max(0, intro + by);
  if (intro >= game.categories.length) {
    intro = null;
    play.introduced = play.round || 1;
    savePlay();
  }
  drawIntroNow();
  showPlayers();
}
const drawTitle = () => {
  $('playTitle').textContent = game.title + (second ? ` · Runde ${play.round || 1}` : '');
};
$('playNext').onclick = async () => {
  const left = remaining(game, play);
  if (
    left &&
    !(await askConfirm(
      `In Runde 1 ${left === 1 ? 'ist noch ein Feld' : `sind noch ${left} Felder`} offen. Danach kommt ihr nicht mehr zurück.`,
      'Runde 2 starten'
    ))
  )
    return;
  if (play.round === 2) return;
  startSecond(play);
  game = secondRound(game, second);
  if (play.random) {
    play.doubles = randomDoubles(game, +play.random);
    game = withDoubles(game, play.doubles);
  }
  introduce();
  savePlay();
  drawTitle();
  drawPlayBoard();
  drawScores();
};
// Q35: the screen stays on while a board is played (it goes off by itself when the tab is hidden)
let wake = null;
async function keepAwake() {
  const on =
    (!$('viewBuzz').hidden || (!$('viewPlay').hidden && !$('playStage').hidden)) &&
    document.visibilityState === 'visible';
  if (on && !wake && navigator.wakeLock) {
    wake = await navigator.wakeLock.request('screen').catch(() => null);
    if (wake)
      wake.onrelease = () => {
        wake = null;
      };
  } else if (!on && wake) wake.release().catch(() => {});
}
// ---------------------------------------------------------------- buzzer, the host's side (jeopardy-buzzer.mjs has the players')
let host = null, // the connection while the buzzer is on
  room = null, // the helper's last state
  denied = '',
  time = countdown(), // how long there is to answer
  tick = 0,
  rung = false,
  tried = []; // who already answered the open clue wrongly
const seen = new Set(); // joined names already put into the setup once
const winner = () => (room?.phase === 'taken' && room.order[0]?.person) || '';
const usesBuzzer = () =>
  host && open?.kind === 'clue' && !open.dd && !secretRound() && !['wager', 'fake'].includes(open.phase);
function dropHost() {
  host?.close();
  host = room = null;
  denied = '';
}
function hostBuzzer(on) {
  if (!on) dropHost();
  else
    host ||= connectBuzzer('host', {
      box: $('setupBuzzWho'),
      state(next) {
        if (next.t === 'away') return noteAway(next.person, next.away);
        if (next.t === 'sabotage') return sabotage(next.person, next.target);
        const first = !room;
        loadBuzzes(next.people);
        if (open && !winner() && next.phase === 'taken') playSound(buzzOf(next.order[0]?.person));
        room = next;
        noteBuzz();
        time.hear(next);
        denied = '';
        // after a reload or a lost line no clue is open here: a round left open would run on
        if (first && !open && room.phase !== 'closed') lockBuzzer();
        if (first) shown = ''; // whatever the helper still has may be from another game
        showPlayers();
        drawBuzz();
        if (open && secretRound()) heardFinal();
      },
      lost(why) {
        room = null;
        denied = why;
        drawBuzz();
      }
    });
  drawBuzz();
}
// for the credits: who pressed first and second
function noteBuzz() {
  if (!open || !winner() || play.buzzes?.[room.round]) return;
  (play.buzzes ||= {})[room.round] = room.order
    .slice(0, 2)
    .map(({ person, ms }) => ({ name: everyone(play).find(p => sameName(p.name, person))?.name || person, ms }));
  savePlay();
}
// Buzzer-Sabotage: counts for the next question with the buzzer, not for a Daily Double, an estimate or the like.
// play.sabotage: { by, target, key: the question it hit }
const planned = () => (play?.sabotage && !play.sabotage.key ? play.sabotage : null);
const playerOf = name => play.players.findIndex(p => isOf(p, name));
// in a team everyone of it may, the first one counts
const mayBlock = () => {
  const last = planned() || open ? [] : saboteurs(play);
  return joined().filter(n => last.includes(play.players[playerOf(n)].name));
};
function sabotage(by, target) {
  if (!play || $('playStage').hidden) return;
  const name = mayBlock().find(n => sameName(n, by)),
    hit = joined().find(n => sameName(n, target));
  if (!name || !hit || playerOf(name) === playerOf(hit)) return;
  play.sabotage = { by: name, target: hit };
  (play.sabotaged ||= []).push(play.players[playerOf(name)].name);
  savePlay();
  playSound('hit');
  drawBuzz();
  showPlayers();
}
const sabotageNote = () => {
  const s = planned();
  return s ? `${s.by} sperrt ${s.target} für die nächste Buzzer-Frage.` : '';
};
// who can't press at all on this question: whoever sent it, and whom a sabotage hit
// (in teams the whole team of the one who sent it: they could tell each other)
const teamWith = name => (playerOf(name) < 0 ? [name] : peopleOf(play.players[playerOf(name)]));
const barred = () => [
  ...(open.clue.by ? teamWith(open.clue.by) : []),
  ...(play.sabotage?.key === open.key ? [play.sabotage.target] : [])
];
// the open question comes from this player or team; writing something funny the others of the team may do too
const isOwn = p => isOf(p, open.clue.by) && !(open.clue.funny && p.members?.length > 1);
// shown at once; the helper's answer follows a moment later
const setBuzzer = (phase, message) => {
  if (room) room = { ...room, phase, order: [] };
  host?.send(message);
  drawBuzz();
};
const freeBuzzer = () =>
  setBuzzer('open', {
    t: 'open',
    out: tried,
    // several names to find take longer, there the host keeps the time
    seconds: open.clue.parts ? 0 : ANSWER_SECONDS
  });
const lockBuzzer = () => setBuzzer('closed', { t: 'close' });
function drawBuzz() {
  const people = room?.people || [];
  const text = !room
    ? denied || 'Buzzer verbindet …'
    : people.length
      ? `Buzzer: ${people.join(', ')}`
      : 'Buzzer: noch niemand da';
  $('setupBuzzInfo').hidden = !host;
  $('setupBuzzText').textContent = text;
  if (host && !$('playSetup').hidden)
    for (const name of people) {
      if (seen.has(name)) continue;
      seen.add(name);
      const rows = [...$('setupPlayers').querySelectorAll('input')];
      if (rows.some(i => sameName(i.value, name))) continue;
      const free = rows.find(i => !i.value.trim()) || (rows.length < 12 && addPlayerRow());
      if (free) free.value = name;
    }
  if (!play || $('playStage').hidden) return;
  $('playBuzz').hidden = !host;
  // someone came late; not offered when nobody matches, because then the rows are teams
  const late = people.some(listed) && everyone(play).length < 12 ? people.filter(n => !listed(n)) : [],
    teams = play.players.filter(p => p.members);
  toggles.forEach(b => b.classList.toggle('note', late.length > 0 || !!denied)); // something for the host to look at
  $('playBuzz').replaceChildren(
    h('span', { class: 'jeo-muted' }, text),
    ...late.flatMap(name =>
      (teams.length ? teams : [null]).map(team =>
        h(
          'button',
          {
            type: 'button',
            class: 'pill',
            onclick: () => {
              if (team) team.members.push(name);
              else play.players.push({ name, score: 0 });
              savePlay();
              drawScores();
              drawBuzz();
            }
          },
          team ? `${name} zu ${team.name}` : `${name} mitspielen lassen`
        )
      )
    ),
    ...(planned()
      ? [
          h('span', {}, sabotageNote()),
          h(
            'button',
            {
              type: 'button',
              class: 'pill',
              onclick: () => {
                const { name } = play.players[playerOf(play.sabotage.by)];
                play.sabotaged = play.sabotaged.filter(n => n !== name);
                play.sabotage = null;
                savePlay();
                drawBuzz();
                showPlayers();
              }
            },
            'Sabotage zurücknehmen'
          )
        ]
      : [])
  );
  if (!open) return;
  const on = usesBuzzer(),
    phase = room?.phase,
    first = winner(),
    asking = open.phase === 'q';
  $('clueBuzzOpen').hidden = !on || !asking;
  $('clueReveal').classList.toggle('primary', !on);
  $('clueBuzzInfo').textContent = !on
    ? ''
    : !room
      ? text
      : first
        ? room.order
            .slice(1)
            .map(o => `${o.person} +${((o.ms - room.order[0].ms) / 1000).toFixed(2).replace('.', ',')} s`)
            .join(' · ')
        : !asking
          ? ''
          : phase === 'open'
            ? 'Buzzer ist frei …'
            : people.length && !people.some(n => !tried.includes(n))
              ? 'Alle hatten einen Versuch.'
              : 'Erst vorlesen, dann freigeben.';
  if (on) {
    $('clueBuzzOpen').textContent =
      phase === 'open' ? 'Buzzer sperren (B)' : first ? 'Nochmal freigeben (B)' : 'Buzzer freigeben (B)';
    $('clueBuzzOpen').classList.toggle('primary', !first);
    $('clueBuzzOpen').disabled = !room;
    drawAward();
  }
  showPlayers();
}
// ---------------------------------------------------------------- the same screen on the players' devices (#buzz)
let shown = '', // the last one sent
  showTimer = 0;
const pictures = new Map(); // picture -> its address at the helper ('' while on its way there)
const helperUrl = async () => (await config()).previewVotesUrl.replace(/\/$/, '');
function pictureUrl(src, crop = 0) {
  if (!src) return '';
  const key = crop + src;
  if (!pictures.has(key)) {
    pictures.set(key, '');
    (async () => {
      const whole = await linkedImage(src),
        blob = crop ? await cropPicture(whole, src, crop) : whole,
        api = await helperUrl();
      const res = await fetch(api + '/jeopardy/picture', {
        method: 'POST',
        headers: headersAs(signedIn(), { 'Content-Type': blob.type }),
        body: blob
      });
      if (!res.ok) throw new Error('Fehler ' + res.status);
      pictures.set(key, `${api}/jeopardy/picture?id=${(await res.json()).id}`);
      showPlayers();
    })().catch(() => {
      pictures.delete(key); // tried again with the next thing that changes
      if (open) $('clueOwn').textContent = 'Ein Bild kam bei den anderen nicht an. Teile dafür kurz dein Fenster.';
    });
  }
  return pictures.get(key);
}
function playersView() {
  if (!play || $('viewPlay').hidden || $('playStage').hidden) return null;
  let clue = null;
  if (open) {
    const { qImg, crop, hintImg, aImg, fakeImg } = open.clue;
    // on their way already, so they are there at once when shown; until then nobody else has their address
    [fakeImg, hintImg, aImg, open.bg].forEach(src => pictureUrl(src));
    pictureUrl(qImg, crop);
    const v =
      open.phase === 'wager' ? { q: open.dd ? 'Daily Double!' : open.category, answer: false, a: '' } : clueView();
    const found = open.phase !== 'wager' ? foundNames() : [];
    clue = {
      ...v,
      img: pictureUrl(v.img, v.crop),
      crop: 0,
      aImg: pictureUrl(v.aImg),
      bg: pictureUrl(v.bg),
      head: headLine(),
      ...headParts(),
      at: open.kind === 'clue' ? open.key : '',
      buzzed: buzzed(),
      guessed: guessed(),
      said: [
        // the answers to vote for stand on everyone's own buttons
        ...($('clueSaid').hidden || (open.clue.funny && finalStep() === 'vote')
          ? []
          : [...$('clueSaid').children].map(line => line.textContent)),
        ...(found.length ? [`Erkannt: ${found.join(', ')}`] : [])
      ]
    };
  }
  const end = $('endDlg').open ? endView() : null;
  // the same for a page still open in its older version
  if (end)
    clue = {
      q: endHead(),
      answer: false,
      a: '',
      head: 'Ergebnis',
      said: credits(play).map(c => `${c.title}: ${c.who}${c.text && ` (${c.text})`}`)
    };
  return {
    sabotage: clue ? null : { note: sabotageNote(), by: mayBlock(), targets: joined() },
    title: $('playTitle').textContent,
    cats: game.categories.map(cat => cat.name),
    tiles: game.categories.map((cat, c) => cat.clues.map((k, r) => (play.used[clueKey(c, r)] ? null : k.value))),
    values: game.categories.map((cat, c) => cat.clues.map((k, r) => (leftOver(k, c, r) ? 0 : k.value))),
    won: game.categories.map((cat, c) => cat.clues.map((_, r) => wonAt(clueKey(c, r)))),
    ...scene(),
    turn: picking(),
    bulbs: bulbs(),
    intro: intro == null ? null : introView(),
    scores: podiums(),
    clue,
    end
  };
}
// ---------------------------------------------------------------- the studio: which light, who stands in it
// the open field is only told once it is answered
const wonAt = key => (open?.key === key && open.phase !== 'a' ? [] : solvers(play, key));
const rightNow = () =>
  play.players.flatMap((_, i) =>
    (open.clue.parts ? open.phase === 'a' && partsFound(play, open.key, i) : resultFor(play, pointsKey(), i) > 0)
      ? [i]
      : []
  );
// whose turn it is to pick; nobody once the board is empty
const picking = () => (remaining(game, play) ? chooser(play) : null);
const topValue = () => Math.max(0, ...game.categories.flatMap(cat => cat.clues.map(k => k.value)));
function scene() {
  if ($('endDlg').open) return { scene: 'end' };
  if (!open) return intro == null ? { scene: 'board' } : { scene: 'intro', who: intro };
  if (open.kind === 'final') return { scene: 'final' };
  const right = rightNow(),
    first = usesBuzzer() ? playerOf(winner()) : -1,
    gold = open.value >= 1000 && open.value === topValue();
  if (open.phase === 'wager') return { scene: 'double', who: chooser(play) ?? undefined };
  if (open.phase === 'a' || right.length) return { scene: right.length ? 'solution' : 'none', who: right[0], gold };
  if (open.dd) return { scene: 'double', who: open.player };
  if (first >= 0 && !resultFor(play, pointsKey(), first)) return { scene: 'buzz', who: first, gold };
  return { scene: usesBuzzer() && room?.phase === 'open' ? 'free' : 'question', gold };
}
// a field without a question at the end of "Fragen von euch"
const leftOver = (k, c, r) => !k.q && !k.qImg && !k.a && !k.aImg && !!play.used[clueKey(c, r)];
const bulbs = () => {
  const left = remaining(game, play),
    all = game.categories.reduce((n, cat, c) => n + cat.clues.filter((k, r) => !leftOver(k, c, r)).length, 0);
  return [all - left - (open?.kind === 'clue' && !['solution', 'none'].includes(scene().scene) ? 1 : 0), all];
};
// who had their try, not who can't take part at all: that would tell whose question it is
const guessed = () => (open && usesBuzzer() ? tried.filter(n => !barred().includes(n)) : []);
function buzzed() {
  if (scene().scene !== 'buzz') return { name: '', text: '' };
  const first = room.order[0],
    team = play.players[playerOf(first.person)];
  return {
    name: first.person,
    text: `${team.members ? `für ${team.name}, ` : ''}nach ${(first.ms / 1000).toFixed(2).replace('.', ',')} s`
  };
}
const gotNow = i =>
  play.log
    .filter(e => (e.key === open.key || e.key === open.key + 'h') && e.player === i && !e.bonus && e.result > 0)
    .reduce((n, e) => n + e.delta, 0);
const solvedNow = () =>
  open.phase === 'a' ? rightNow().map(i => ({ name: play.players[i].name, i, got: gotNow(i) })) : [];
function podiums() {
  const { scene: now, who } = scene(),
    right = open && open.phase !== 'wager' ? rightNow() : [],
    out = guessed(),
    turn = picking();
  return play.players.map((p, i) => {
    const entry = open && play.log.findLast(e => e.key === pointsKey() && e.player === i && !e.bonus),
      ready = field => onPhone(field).some(n => sameName(n, p.name)),
      there = joined().some(n => isOf(p, n));
    let state = '',
      sub = '';
    if (now === 'board' && i === turn) [state, sub] = ['turn', 'wählt'];
    else if (open?.kind === 'final') {
      if (entry) [state, sub] = [entry.result > 0 ? 'on' : 'off', `${Math.abs(entry.delta)} gesetzt`];
      else if (open.phase === 'wager')
        sub = ready('bet') ? 'hat gesetzt' : there && maxWager(p.score, game, true) ? 'setzt noch' : '';
      else if (!play.final.entries && open.phase === 'q') {
        sub = ready('answered') ? 'abgegeben' : there ? 'schreibt noch' : '';
        if (ready('answered')) state = 'turn';
      }
    } else if (open && open.phase !== 'wager') {
      if (isOwn(p) && authorShown()) sub = 'eigene Frage';
      if (right.includes(i)) {
        [state, sub] = ['on', `richtig, +${gotNow(i).toLocaleString('de-DE')}`];
      } else if (now === 'buzz' || now === 'double') state = i === who ? 'on' : 'off';
      else if (entry?.result < 0) state = 'off';
      if (out.some(n => isOf(p, n)) && !right.includes(i)) [state, sub] = ['off', 'schon geraten'];
      else if (now === 'free' && !sub) sub = 'Buzzer frei';
    } else if (now === 'double' && i === who) state = 'on';
    return { name: p.name, score: p.score, members: p.members, state, sub };
  });
}
function drawStudio() {
  if (!play || $('playStage').hidden) return;
  const now = scene(),
    stage = $('playStage'),
    turn = picking();
  light(stage, now);
  stage.classList.toggle('asking', !!open);
  stage.classList.toggle('covered', !!open || intro != null);
  // ✓ and ✗ of everyone; with the buzzer only of the one who pressed, until the host opens the Regie
  stage.classList.toggle(
    'judging',
    !!open && open.phase !== 'wager' && (!usesBuzzer() || open.kind === 'final' || now.scene === 'none')
  );
  // nothing left to pick: the next step is in the Regie
  stage.classList.toggle('empty', !open && !remaining(game, play));
  $('playBoard').inert = !!open || intro != null;
  drawTurn($('playTurn'), open || intro != null || turn == null ? null : { name: play.players[turn].name, i: turn });
  drawBulbs($('playBulbs'), ...bulbs());
  drawPodiums($('playScores'), podiums(), hostPodium);
  if (!open) return;
  drawBuzzed($('clueBuzzText'), buzzed());
  drawSolved($('clueBody'), solvedNow());
}
// after everything is drawn, and only when something changed
function showPlayers() {
  drawStudio();
  clearTimeout(showTimer);
  if (!host) return;
  showTimer = setTimeout(() => {
    const view = playersView(),
      text = JSON.stringify(view);
    if (text !== shown && host?.send({ t: 'view', view })) shown = text;
  }, 30);
}

// Who left the page while the question was open, and for how long. Only a hint: it may have been a message.
const gone = new Map(); // person -> since when, whether a clue is open or not
const awayFrom = since =>
  Math.max(0, (open.answeredAt ?? performance.now()) - Math.max(since, open.askedAt ?? Infinity));
function noteAway(person, away) {
  const since = gone.get(person);
  if (away) gone.set(person, since ?? performance.now());
  else if (since != null) {
    gone.delete(person);
    if (open) (open.left ||= {})[person] = (open.left[person] || 0) + awayFrom(since);
  }
  drawAway();
}
function drawAway() {
  if (!open) return;
  if (open.phase === 'q') open.askedAt ??= performance.now();
  if (open.phase === 'a') open.answeredAt ??= performance.now();
  const names = [...new Set([...Object.keys(open.left || {}), ...gone.keys()])].filter(listed),
    lines = names.flatMap(name => {
      const now = gone.has(name) && open.phase === 'q',
        ms = (open.left?.[name] || 0) + (gone.has(name) ? awayFrom(gone.get(name)) : 0);
      return now ? `${name} (gerade weg)` : ms > 0 ? `${name} (${Math.max(1, Math.round(ms / 1000))} s)` : [];
    });
  $('clueAway').textContent = lines.length ? `Seite verlassen: ${lines.join(', ')}` : '';
}
// The time to answer: after a press the host decides (the answer may have come in time), in the final and with an
// estimation question it closes by itself
function drawTime() {
  clearTimeout(tick);
  const isFinal = !!open && !!secretRound(),
    person = open && usesBuzzer() && winner(),
    runs =
      open?.phase === 'q' &&
      (isFinal
        ? room?.phase === 'final' && finalStep() === 'answer'
        : person && !resultFor(play, pointsKey(), playerOf(person))),
    left = runs ? time.left() : null;
  showTime($('clueTime'), left, time.seconds());
  if (left == null || left > 0) rung = false;
  if (left == null) return;
  if (left <= 0 && !rung) {
    rung = true;
    playSound('time');
  }
  if (left > 0) tick = setTimeout(drawTime, (left % 1000) + 10);
  // a moment for what the phones hand in at the end
  else if (isFinal && left > -1500) tick = setTimeout(drawTime, 1510 + left);
  // an estimate typed in here by the host may take longer: then the host closes it
  else if (
    isFinal &&
    joined().length &&
    (!open.clue.guess || everyone(play).every(p => isOwn(play.players[p.i]) || joined().some(n => sameName(n, p.name))))
  )
    $('clueReveal').click();
}
$('setupBuzz').onchange = () => hostBuzzer($('setupBuzz').checked);
$('setupBuzzCopy').onclick = async () => {
  const link = location.origin + location.pathname + '#buzz';
  try {
    await navigator.clipboard.writeText(link);
    flashCopied($('setupBuzzCopy'));
  } catch {
    $('setupBuzzText').textContent = link;
  }
};
$('clueBuzzOpen').onclick = () => (room?.phase === 'open' ? lockBuzzer() : freeBuzzer());

document.addEventListener('visibilitychange', keepAwake);
addEventListener('hashchange', () => setTimeout(keepAwake));
function drawPlayBoard() {
  drawBoard(
    $('playBoard'),
    game.categories.map(cat => cat.name),
    game.categories.map((cat, c) =>
      cat.clues.map((k, r) => ({
        value: leftOver(k, c, r) ? 0 : k.value,
        used: !!play.used[clueKey(c, r)],
        won: wonAt(clueKey(c, r))
      }))
    ),
    play.players.map(p => p.name),
    openClue
  );
  showPlayers();
  const left = remaining(game, play);
  // the final comes after the last round
  const more = !!second && play.round !== 2;
  $('playNext').hidden = !more;
  $('playNext').classList.toggle('primary', !left);
  $('playFinal').hidden = !game.final || more;
  $('playFinal').classList.toggle('primary', !left && !play.final?.done);
  $('playEnd').classList.toggle('primary', !left && !more && (!game.final || !!play.final?.done));
  $('playUndo').disabled = !play.log.length;
}
function drawScores() {
  showPlayers();
  if (open) drawAward();
}
// what the host has on a podium: points to correct by hand, right and wrong
function hostPodium(el, i) {
  const pts = el.querySelector('.pts');
  pts.type = 'button';
  pts.title = 'Punkte von Hand ändern';
  pts.after(h('span', { class: 'jeo-award' }));
  pts.onclick = () => {
    const p = play.players[i],
      input = h('input', { type: 'number', step: 100, value: p.score, 'aria-label': `Punkte von ${p.name}` });
    input.onkeydown = e => {
      if (e.key === 'Enter') input.blur();
      if (e.key === 'Escape') {
        input.value = p.score;
        input.blur();
      }
    };
    input.onblur = () => {
      const v = Math.round(+input.value);
      input.replaceWith(pts);
      if (Number.isFinite(v) && v !== p.score) {
        award(play, 'manual', i, v - p.score, 0);
        savePlay();
      }
      drawScores();
      drawPlayBoard();
    };
    pts.replaceWith(input);
    input.select();
  };
}
// The host's own controls, folded away at the edge; open or not stays as it was the last time
const toggles = [...document.querySelectorAll('.jeo-regie-toggle')];
function drawRegie(on) {
  document.body.classList.toggle('jeo-regie-open', on);
  for (const b of toggles) {
    b.textContent = on ? 'Regie schließen' : 'Regie';
    b.setAttribute('aria-expanded', String(on));
  }
}
for (const b of toggles)
  b.onclick = () => {
    const on = !document.body.classList.contains('jeo-regie-open');
    local.set('jeopardyRegie', on);
    drawRegie(on);
  };
drawRegie(local.get('jeopardyRegie', false));
// the space bar belongs to the question, not to the button clicked last
$('viewPlay').addEventListener('click', e => e.detail && e.target.closest('.jeo-regie button')?.blur());
$('playUndo').onclick = () => {
  const last = undo(play);
  if (last) {
    savePlay();
    drawScores();
    drawPlayBoard();
  }
};
$('playQuit').onclick = () => {
  if (play) {
    play.inProgress = false;
    savePlay();
  }
  if (document.fullscreenElement) document.exitFullscreen?.();
  go();
};
$('playFull').onclick = () => {
  if (document.fullscreenElement) document.exitFullscreen();
  else
    $('viewPlay') // not only the board: the clue lies over it
      .requestFullscreen?.()
      .catch(() => {});
};
soundButton($('playSound'));
$('playEnd').onclick = showEnd;
$('playFinal').onclick = openFinal;

// The clue screen. phase: 'wager' (Daily Double / Final), 'fake' (a fake-out before the question), 'q' (question shown), 'a' (answer shown)
let open = null;
const firstPhase = k => (k.fake || k.fakeImg ? 'fake' : 'q');
function openClue(c, r) {
  const k = game.categories[c].clues[r],
    key = clueKey(c, r),
    scored = play.log.some(e => e.key === key);
  if (k.id && !play.used[key]) askedDone(k.id);
  play.used[key] = true;
  savePlay();
  open = {
    kind: 'clue',
    key,
    clue: k,
    category: game.categories[c].name,
    bg: game.categories[c].bg,
    how: game.categories[c].how,
    value: k.value,
    phase: scored ? 'q' : k.dd ? 'wager' : firstPhase(k),
    dd: k.dd,
    player: null,
    wager: 0
  };
  // a Daily Double already played: the same person and bet as before
  if (k.dd && open.phase === 'q') {
    const e = play.log.find(e => e.key === key);
    if (e) {
      open.player = e.player;
      open.wager = Math.abs(e.delta);
    }
  }
  // the hint was already shown: still half the points
  if (play.hints?.[key]) Object.assign(open, play.hints[key], { hinted: true, phase: 'q' });
  // a planned sabotage hits the first question with the buzzer
  if (planned() && host && !k.dd && !secretRound()) {
    play.sabotage.key = key;
    savePlay();
  }
  tried = barred(); // whoever sent the question knows the answer
  // opened again after a reload: a wrong answer still counts as the one try
  if (!k.parts)
    tried.push(...everyone(play).flatMap(({ name, i }) => (resultFor(play, pointsKey(), i) < 0 ? [name] : [])));
  lockBuzzer();
  $('clue').hidden = false;
  drawClue();
  growFrom($('clue'), tileAt($('playBoard'), key));
  if (secretRound()) {
    savePlay(); // its key: after a reload the helper still has what was handed in
    tellFinal();
  }
  drawPlayBoard();
}
function openFinal() {
  if (!game.final) return;
  $('playFinal').blur(); // the space bar belongs to the final now
  play.final ||= { wagers: {}, done: false };
  play.final.key ||= newId();
  savePlay(); // after a reload the helper still has the stakes
  open = {
    kind: 'final',
    key: 'final',
    clue: game.final,
    category: game.final.category,
    // with stakes from the phones there is no way back: they have seen the question
    phase: play.final.done ? 'a' : play.final.asked && host ? 'q' : 'wager'
  };
  $('clue').hidden = false;
  drawClue();
  tellFinal();
}
// With the buzzer on, everyone enters stake and answer on their own device. The helper keeps them until the final is
// closed: this screen is shared, so it only learns who is ready. An estimation question works the same, without a stake,
// and so does "Lustigste Antwort gewinnt", with a vote in between; without the buzzer the host marks its winner by hand.
const secretRound = () =>
  open.kind === 'final'
    ? play.final
    : (open.clue.guess || (open.clue.funny && host)) &&
      ((play.guesses ||= {})[open.key] ||= { key: newId(), typed: {} });
const finalStep = () =>
  open.phase === 'wager'
    ? 'wager'
    : open.phase !== 'q' || secretRound().closed
      ? 'done'
      : secretRound().voting
        ? 'vote'
        : 'answer';
const tellFinal = () =>
  host?.send({
    t: 'final',
    key: secretRound().key,
    step: finalStep(),
    guess: !!open.clue.guess,
    funny: !!open.clue.funny,
    // not before the answers are in: the helper takes it out of them
    a: open.clue.funny && finalStep() !== 'answer' ? open.clue.a : '',
    seconds: open.clue.funny ? FUNNY_SECONDS : FINAL_SECONDS,
    category: open.category.slice(0, 200),
    q: open.phase === 'wager' ? '' : open.clue.q.slice(0, 1000),
    players: everyone(play).map(({ name, i }) => {
      const p = play.players[i],
        team = p.members && { team: p.name };
      return open.kind === 'clue'
        ? { name, ...team, max: 0, own: isOwn(p) || sameName(name, open.clue.by) }
        : { name, ...(team && { ...team, shared: true }), max: maxWager(p.score, game, true) };
    })
  });
const onPhone = field => (room?.phase === 'final' && room.final?.[field]) || [];
const listed = name => playerOf(name) >= 0;
const joined = () => (host && room?.people.filter(listed)) || [];
function heardFinal() {
  const f = secretRound();
  // reloaded, or the line was down: the helper hears again where this game is
  if (room.phase !== 'final' || room.final.key !== f.key || room.final.step !== finalStep()) return tellFinal();
  if (open.clue.funny) {
    if (finalStep() === 'vote') f.choices = room.final.choices;
    else if (finalStep() === 'done') f.result ??= room.final.choices;
    savePlay();
    return f.result && !f.judged ? judgeFunny() : drawSaid();
  }
  if (room.final.entries && !f.entries) {
    f.entries = room.final.entries;
    if (open.clue.guess) return judgeGuess(true);
    play.players.forEach((p, i) => {
      const bet = entryOf(p)?.wager;
      if (bet != null && !resultFor(play, 'final', i))
        play.final.wagers[i] = clampWager(bet, maxWager(p.score, game, true));
    });
    savePlay();
  }
  if (open.phase === 'wager') open.drawRows?.();
  else drawSaid();
}
const entryIn = (f, p) => Object.entries(f?.entries || {}).find(([name]) => sameName(name, p.name))?.[1];
const entryOf = p => entryIn(play.final, p);
// everyone's estimate, from their own device or typed in here (typed: by place in everyone()); the author's own, or
// their team's, never counts
const guesses = () => {
  const f = secretRound();
  return everyone(play)
    .map((p, n) => ({ ...p, text: entryIn(f, p)?.answer || f.typed[n] || '' }))
    .filter(g => !isOwn(play.players[g.i]));
};
// teams: only one is left to answer the others' question, so being closest is not enough (no points for free)
const aloneTeam = () => play.players.some(p => p.members) && play.players.filter(p => !isOwn(p)).length < 2;
// whoever is closest gets the points; again only when estimates came in late, so corrections by hand stay
function judgeGuess(again = false) {
  const f = secretRound(),
    { list, winners, close } = judgeGuesses(open.clue.a, guesses()),
    alone = aloneTeam(),
    worst = list.at(-1),
    right = Math.abs(numberOf(open.clue.a));
  if (worst)
    (play.estimates ||= {})[f.key] = {
      name: worst.name,
      text: worst.text,
      answer: open.clue.a,
      off: worst.off / (right || 1)
    };
  open.phase = 'a';
  if (!f.judged || again)
    play.players.forEach((_, i) => {
      const has = resultFor(play, open.key, i),
        gets = winners.includes(i) && (close || !alone) ? 1 : 0;
      if (has !== gets) mark(play, open.key, i, has || 1, open.value, false);
    });
  f.judged = true;
  savePlay();
  drawClue();
  drawScores();
}
// the half points for whoever sent it: the host decides, the rule only suggests
function decideGuess(yes) {
  secretRound().decided = yes;
  authorBonus(play, open.key, playerOf(open.clue.by), Math.round(open.value / 2), yes);
  savePlay();
  drawClue();
  drawScores();
}
function drawGuess() {
  const box = $('clueGuess'),
    f = secretRound(),
    k = open.clue;
  box.hidden = !k.guess || (open.phase === 'q' && f.closed);
  if (box.hidden) return;
  if (open.phase === 'a') {
    const { list, year, close } = judgeGuesses(k.a, guesses()),
      chosen = f.decided ?? close,
      right = numberOf(k.a);
    $('clueSaid').hidden = false;
    $('clueSaid').replaceChildren(
      ...list.map(g =>
        h(
          'div',
          {},
          h('small', {}, `${g.name}: `),
          h('b', {}, g.text),
          h('small', {}, ` · ${offText(g.off, right, year)}`)
        )
      )
    );
    if (list.length && !close && aloneTeam())
      $('clueSaid').append(h('small', {}, 'Nur ein Team durfte schätzen, und das war zu weit weg: keine Punkte.'));
    // a ready board's estimate: nobody asked it
    if (!k.by) return void (box.hidden = true);
    const pick = (yes, text) =>
      h(
        'button',
        {
          type: 'button',
          class: `pill${chosen === yes ? ' primary' : ''}`,
          'aria-pressed': f.decided === yes,
          onclick: () => decideGuess(yes)
        },
        text
      );
    box.replaceChildren(
      h('span', {}, 'Halbe Punkte für die Person, die gefragt hat?'),
      pick(true, `Ja, +${Math.round(open.value / 2)}`),
      pick(false, 'Nein'),
      h(
        'small',
        {},
        f.decided == null
          ? `Vorschlag: ${close ? 'ja' : 'nein'} (Leertaste). Danach steht da, von wem die Frage war.`
          : ''
      )
    );
    return;
  }
  // built once per question: someone else handing in must not empty what the host is typing
  if (box.dataset.key !== f.key || !box.querySelector('input')) {
    box.dataset.key = f.key;
    box.replaceChildren(
      ...everyone(play).map((p, i) => {
        const input = h('input', { inputmode: 'decimal', maxlength: 20, 'aria-label': `Schätzung von ${p.name}` });
        input.value = f.typed[i] || '';
        input.oninput = () => {
          f.typed[i] = input.value.trim();
          savePlay();
          drawGuess();
        };
        return h('label', {}, h('b', {}, p.name), input, h('small', {}));
      })
    );
  }
  const ready = onPhone('answered'),
    here = joined(),
    has = (names, p) => names.some(n => sameName(n, p.name));
  const own = p => isOwn(play.players[p.i]),
    waiting = everyone(play).some(p => !own(p) && has(here, p) && !has(ready, p));
  everyone(play).forEach((p, i) => {
    if (!box.children[i]) return; // came to a team while the question was open
    const [input, state] = box.children[i].querySelectorAll('input, small');
    // whoever sent it can't hand in; shown as last, so the screen doesn't tell who it is
    const done = has(ready, p) || (own(p) && has(here, p) && !waiting);
    input.hidden = done;
    state.textContent = done
      ? 'abgegeben'
      : f.typed[i] && numberOf(f.typed[i]) == null
        ? 'nur eine Zahl'
        : has(here, p)
          ? 'schätzt noch'
          : '';
  });
}
// the answer with the most votes gets the points; a tie is the host's, before any name is shown
function judgeFunny() {
  const f = secretRound(),
    { tied, half } = judgeVotes(f.result.map(c => c.votes));
  if (tied.length > 1 && f.winner == null) return drawSaid();
  f.winner ??= tied[0] ?? -1;
  if (!f.judged) {
    const won = f.result[f.winner];
    for (const { by, votes } of f.result)
      for (const p of everyone(play))
        if (by.some(n => sameName(n, p.name))) (play.votes ||= {})[p.name] = (play.votes[p.name] || 0) + votes;
    play.players.forEach((p, i) => {
      // the same joke from several people: they share the points
      const wrote = won?.by.filter(n => isOf(p, n)).length;
      if (wrote) mark(play, open.key, i, 1, Math.round(open.value / won.by.length) * wrote, false);
    });
    authorBonus(
      play,
      open.key,
      playerOf(open.clue.by),
      Math.round(open.value / 2),
      // a team doesn't get the half on top of its own win
      half(f.winner) && !won.by.some(n => playerOf(n) === playerOf(open.clue.by))
    );
    f.judged = true;
  }
  open.phase = 'a';
  savePlay();
  drawClue();
  drawScores();
}
function drawFunny() {
  const f = secretRound(),
    step = finalStep(),
    small = text => h('small', {}, text),
    // only how many: names of who is missing would tell whose question it is
    count = (field, word) => {
      const all = joined().filter(n => !sameName(n, open.clue.by));
      return small(`${onPhone(field).filter(n => all.includes(n)).length} von ${all.length} haben ${word}`);
    },
    tied = step === 'done' && f.result && f.winner == null ? judgeVotes(f.result.map(c => c.votes)).tied : [],
    tie = tied.length > 1;
  $('clueReveal').hidden = open.phase !== 'q' || tie;
  $('clueReveal').textContent =
    step === 'answer'
      ? joined().length
        ? 'Abgabe beenden, dann abstimmen (Leertaste)'
        : 'Antwort zeigen (Leertaste)'
      : step === 'vote'
        ? 'Abstimmung beenden (Leertaste)'
        : 'Ergebnis zeigen (Leertaste)';
  $('clueSaid').hidden = false;
  $('clueSaid').replaceChildren(
    ...(step === 'answer'
      ? [count('answered', 'abgegeben')]
      : step === 'vote'
        ? [
            ...(f.choices || []).map(text => h('b', {}, `„${text}“`)),
            f.choices && !f.choices.length
              ? small('Es gibt keine Antwort zum Abstimmen.')
              : count('voted', 'abgestimmt')
          ]
        : (f.result || [])
            .map((c, i) => ({ ...c, i }))
            .sort((a, b) => (b.i === f.winner) - (a.i === f.winner) || b.votes - a.votes)
            .map(c =>
              h(
                'div',
                {},
                f.judged && small(`${c.by.join(' und ')}: `),
                h('b', {}, `„${c.text}“`),
                small(` · ${c.votes} ${c.votes === 1 ? 'Stimme' : 'Stimmen'}${c.i === f.winner ? ', gewinnt' : ''}`)
              )
            ))
  );
  $('clueGuess').hidden = !tie;
  if (tie)
    $('clueGuess').replaceChildren(
      h('span', {}, 'Gleichstand! Die Spielleitung entscheidet:'),
      ...tied.map(i =>
        h(
          'button',
          {
            type: 'button',
            class: 'pill',
            onclick: () => {
              f.winner = i;
              judgeFunny();
            }
          },
          f.result[i].text
        )
      )
    );
}
const offText = (off, right, year) =>
  !off
    ? 'genau richtig'
    : year
      ? `${off} ${off === 1 ? 'Jahr' : 'Jahre'} daneben`
      : right
        ? `${((off / Math.abs(right)) * 100).toLocaleString('de-DE', { maximumFractionDigits: 1 })} % daneben`
        : 'daneben';
// the one with the fewest points first, like on TV
const toReveal = () =>
  play.players
    .map((p, i) => ({ p, i }))
    .filter(({ p, i }) => entryOf(p) && !play.final.shown?.includes(i))
    .sort((a, b) => a.p.score - b.p.score)[0];
function drawSaid() {
  const box = $('clueSaid'),
    f = open.kind === 'final' && open.phase !== 'wager' && play.final;
  box.hidden = !f;
  $('clueReveal').textContent = open.clue.guess
    ? 'Auflösen (Leertaste)'
    : linesLeft()
      ? 'Nächste Zeile zeigen (Leertaste)'
      : 'Antwort zeigen (Leertaste)';
  drawGuess();
  drawTime();
  showPlayers();
  if (open.clue.funny && secretRound()) return drawFunny();
  if (!f) return;
  const next = toReveal();
  if (f.entries && next) $('clueReveal').textContent = `Antwort von ${next.p.name} aufdecken (Leertaste)`;
  else if (f.entries) $('clueReveal').textContent = 'Lösung zeigen (Leertaste)';
  else if (!f.closed && joined().length) $('clueReveal').textContent = 'Abgabe beenden (Leertaste)';
  const there = onPhone('answered').filter(n => play.players.some(p => sameName(p.name, n))),
    missing = play.players.filter(p => joined().some(n => isOf(p, n)) && !there.some(n => sameName(n, p.name)));
  box.replaceChildren(
    ...(f.entries
      ? (f.shown || []).map(i => {
          const p = play.players[i];
          return h('div', {}, h('small', {}, `${p.name}: `), h('b', {}, entryOf(p).answer || 'keine Antwort'));
        })
      : [
          there.length && h('small', {}, `Abgegeben: ${there.join(', ')}`),
          missing.length && h('small', {}, `Schreibt noch: ${missing.map(p => p.name).join(', ')}`)
        ].filter(Boolean))
  );
}
function closeClue(silent) {
  if ($('clue').hidden) return;
  $('clue').hidden = true;
  open = null;
  namesFor = null;
  $('playScores')
    .querySelectorAll('.jeo-award')
    .forEach(slot => slot.replaceChildren()); // they belong to the question
  drawNames();
  lockBuzzer();
  if (!silent) {
    drawPlayBoard();
    drawScores();
    $('playBoard').querySelector('.jeo-tile:not(.used)')?.focus({ preventScroll: true });
  }
}
$('clueClose').onclick = () => closeClue();
$('clueReveal').onclick = () => {
  if (open?.phase === 'fake') {
    open.phase = 'q';
    return drawClue();
  }
  if (open?.phase === 'q' && open.clue.funny && secretRound()) {
    const f = secretRound();
    if (f.result) return judgeFunny();
    if (!room || (f.voting && !f.choices)) return; // on their way here
    // nobody on the page: straight to the answer, the points by hand
    if (f.voting || !joined().length) f.closed = true;
    f.voting = true;
    savePlay();
    tellFinal();
    return drawSaid();
  }
  if (open?.phase === 'q' && open.clue.guess) {
    const f = secretRound(),
      again = f.closed;
    f.closed = true;
    savePlay();
    tellFinal();
    drawGuess();
    // with a line the estimates come back in a moment (heardFinal)
    if (!room || f.entries || (again && f.judged)) judgeGuess();
    return;
  }
  if (open?.phase === 'q') {
    const next = open.kind === 'final' && toReveal();
    if (open.kind === 'final' && play.final.closed && !play.final.entries && room) return; // on their way here
    if (next || (open.kind === 'final' && !play.final.closed && joined().length)) {
      if (next) (play.final.shown ||= []).push(next.i);
      else {
        play.final.closed = true;
        tellFinal();
      }
      savePlay();
      return drawSaid();
    }
    if (linesLeft()) {
      open.lines = (open.lines || 1) + 1;
      return drawClue();
    }
    open.phase = 'a';
    if (open.kind === 'final') tellFinal();
    if (room?.phase === 'open') lockBuzzer();
    drawClue();
  }
};

// what the open clue is worth now, and where its points are noted: after the hint everyone gets a second try
const worth = () => Math.round((open.dd ? open.wager : open.value) / (open.hinted ? 2 : 1));
const share = () => Math.round(worth() / open.clue.parts.length);
const pointsKey = () => open.key + (open.hinted ? 'h' : '');
const hintLeft = () => open?.phase === 'q' && !open.hinted && !!(open.clue.hint || open.clue.hintImg);
$('clueHintShow').onclick = () => {
  if (!hintLeft()) return;
  open.hinted = true;
  (play.hints ||= {})[open.key] = { player: open.player, wager: open.wager };
  savePlay();
  tried = barred();
  lockBuzzer(); // freed again once everyone sees it, like after the question
  drawClue();
};

// a fake-out stands in for the clue until the real question comes
const shownClue = () =>
  open.phase === 'fake'
    ? { q: open.clue.fake || '', qImg: open.clue.fakeImg, a: '', ask: open.clue.ask }
    : linesLeft()
      ? {
          ...open.clue,
          q: open.clue.q
            .split('\n')
            .slice(0, open.lines || 1)
            .join('\n')
        }
      : open.clue;
// a question that appears line by line, until all are there or someone has it right
const linesLeft = () =>
  open.phase === 'q' &&
  open.clue.steps &&
  (open.lines || 1) < open.clue.q.split('\n').length &&
  !play.players.some((_, i) => resultFor(play, pointsKey(), i) > 0);
// what the clue shows right now, and nothing that is still to come (the players' devices get the same)
function clueView() {
  const o = open,
    k = shownClue(),
    answer = o.phase === 'a',
    bg = (!k.big && o.bg) || '',
    // the hint's picture takes the place of the question's
    hintImg = o.hinted && k.hintImg,
    answerImg = answer ? k.aImg || (!o.hinted && k.hintImg) || '' : '',
    // on a background of its own the picture stands to the left of the text, and the answer's takes its place
    // a part of a cover opens up to the whole one
    whole = answer && k.crop > 0,
    swap = whole ? answerImg || k.qImg : (bg || k.big) && answerImg;
  return {
    q: k.q,
    img: swap || hintImg || k.qImg || '',
    crop: swap || hintImg ? 0 : k.crop || 0,
    hint: (o.hinted && k.hint) || '',
    answer,
    a: answer ? k.a : '',
    aImg: swap ? '' : answerImg,
    bg,
    ask: answer ? '' : k.ask || '',
    why: (answer && k.why) || [],
    whole,
    cat: o.category,
    // only the ready boards say how a category is played; one's own keep their plain text
    look: o.how && o.clue.why ? docLook(o.category) : '',
    solved: solvedNow(),
    big: !!k.big
  };
}

// the head of the open question: { cat, worth, notes }
function headParts() {
  const o = open,
    k = shownClue(),
    isFinal = o.kind === 'final';
  return {
    cat: isFinal ? 'Final Jeopardy' : o.category,
    worth: isFinal ? '' : (o.dd ? o.wager || '' : worth()).toLocaleString('de-DE'),
    notes: [
      isFinal && o.category,
      o.dd && 'Daily Double',
      o.hinted && 'halbe Punkte',
      !isFinal && play.sabotage?.key === o.key && `${play.sabotage.by} sperrt ${play.sabotage.target}`,
      k.parts && o.phase !== 'wager' && `${partsFound(play, o.key)} von ${k.parts.length} erkannt, je ${share()}`,
      k.guess && 'Schätzfrage',
      k.funny && 'Lustigste Antwort gewinnt',
      k.by && authorShown() && `Frage von ${k.by}`
    ].filter(Boolean)
  };
}
const headLine = () => {
  const { cat, worth, notes } = headParts();
  return [cat, worth, ...notes].filter(Boolean).join(' · ');
};
function drawClue() {
  const o = open,
    fake = o.phase === 'fake';
  paintHead($('clueHead'), headParts());
  const wager = o.phase === 'wager';
  $('clueWager').hidden = !wager;
  $('clueBody').hidden = wager;
  $('clueReveal').hidden = o.phase !== 'q' && !fake; // the same words on the button: everyone can see it
  $('clueHintShow').hidden = !hintLeft();
  $('clueOwn').textContent = '';
  drawAway();
  drawBuzz();
  drawSaid();
  if (wager) {
    drawAward(); // still those of the question before
    return drawWager();
  }
  paintClue($('clueBody'), clueView());
  drawAward();
}
function drawWager() {
  const box = $('clueWager'),
    o = open;
  if (o.kind === 'clue') {
    const who = h(
      'select',
      { 'aria-label': 'Wer setzt?' },
      play.players.map((p, i) => h('option', { value: i, selected: i === chooser(play) }, `${p.name} (${p.score})`))
    );
    const bet = h('input', {
      type: 'number',
      min: 0,
      step: 100,
      inputmode: 'numeric',
      placeholder: 0,
      'aria-label': 'Einsatz'
    });
    const limit = h('small', {});
    const upd = () => {
      const max = maxWager(play.players[+who.value].score, game);
      limit.textContent = `0 bis ${max}`;
      bet.max = max;
    };
    who.onchange = upd;
    upd();
    const go = () => {
      const max = maxWager(play.players[+who.value].score, game);
      o.player = +who.value;
      o.wager = clampWager(bet.value, max);
      o.phase = firstPhase(o.clue);
      drawClue();
    };
    const step = by => () => (bet.value = clampWager(+bet.value + by, +bet.max));
    bet.onkeydown = e => {
      if (e.key === 'Enter') {
        e.preventDefault();
        go();
      }
    };
    box.replaceChildren(
      h('h3', {}, 'Daily Double!'),
      h(
        'p',
        { class: 'jeo-muted' },
        `Wer das Feld gewählt hat, setzt. Nur ${play.players[0].members ? 'dieses Team' : 'diese Person'} antwortet.`
      ),
      h(
        'div',
        { class: 'jeo-wager-row' },
        h('label', {}, 'Wer ', who),
        h('button', { type: 'button', class: 'round', 'aria-label': '100 weniger', onclick: step(-100) }, '−'),
        bet,
        h('button', { type: 'button', class: 'round', 'aria-label': '100 mehr', onclick: step(100) }, '+'),
        limit
      ),
      h('button', { type: 'button', class: 'pill primary', onclick: go }, 'Frage zeigen')
    );
    setTimeout(() => bet.focus(), 0);
  } else {
    const inputs = play.players.map((p, i) => {
      const max = maxWager(p.score, game, true);
      const input = h('input', {
        type: 'number',
        min: 0,
        max,
        step: 100,
        inputmode: 'numeric',
        'aria-label': `Einsatz von ${p.name}`,
        value: play.final.wagers[i] ?? ''
      });
      const state = h('small', {});
      return {
        i,
        max,
        input,
        state,
        p,
        row: h('label', { class: 'jeo-wager-row' }, h('b', {}, p.name), input, state)
      };
    });
    o.drawRows = () => {
      for (const { p, max, input, state } of inputs) {
        input.hidden = onPhone('bet').some(n => sameName(n, p.name));
        state.textContent = !max
          ? 'keine Punkte zum Setzen'
          : input.hidden
            ? 'hat gesetzt'
            : `0 bis ${max}${joined().some(n => isOf(p, n)) ? ', setzt noch am eigenen Gerät' : ''}`;
      }
    };
    o.drawRows();
    box.replaceChildren(
      h('h3', {}, 'Final Jeopardy'),
      game.final.category && h('p', { class: 'jeo-clue-text' }, game.final.category),
      h(
        'p',
        { class: 'jeo-muted' },
        host
          ? 'Wer auf der Buzzer-Seite ist, setzt dort heimlich selbst. Für alle anderen trägst du den Einsatz hier ein. Mit der Frage laufen ' +
              FINAL_SECONDS +
              ' Sekunden für die Antwort.'
          : 'Alle schreiben ihren Einsatz heimlich auf (z. B. per Discord-DM an dich) und du trägst ihn hier ein.'
      ),
      h('div', { class: 'jeo-stakes' }, ...inputs.map(x => x.row)),
      h(
        'button',
        {
          type: 'button',
          class: 'pill primary',
          onclick: () => {
            for (const x of inputs) play.final.wagers[x.i] = clampWager(x.input.value, x.max);
            play.final.asked = true;
            savePlay();
            open.phase = 'q';
            drawClue();
            tellFinal();
          }
        },
        'Frage zeigen'
      )
    );
  }
}

// who sent a question stays secret until it is answered: it would tell who knows the answer
const authorShown = () =>
  open.clue.guess
    ? secretRound().decided != null
    : open.phase === 'a' || play.players.some((_, i) => resultFor(play, open.key, i) > 0);
// The names to tick. Until the answer is shown they are only in the host's own window, so a shared screen gives
// nothing away; the big screen shows the ones already found.
let namesWindow = null,
  namesFor = null; // who gets the next name: whoever buzzed, or picked by hand
const namesOpen = () => !!namesWindow && !namesWindow.closed;
function openNames() {
  namesWindow = window.open('', 'jeopardyNamen', 'popup,width=440,height=560');
  if (!namesWindow)
    return ($('clueOwn').textContent =
      'Der Browser hat das Fenster blockiert. Bitte Pop-ups für diese Seite erlauben.');
  const doc = namesWindow.document;
  doc.title = 'Namensliste';
  doc.documentElement.lang = 'de';
  for (const a of document.documentElement.attributes) doc.documentElement.setAttribute(a.name, a.value);
  doc.documentElement.style.cssText = document.documentElement.style.cssText;
  doc.head.replaceChildren(
    ...[...document.querySelectorAll('link[rel=stylesheet]')].map(l => h('link', { rel: 'stylesheet', href: l.href }))
  );
  doc.body.className = 'jeo-names-window';
  // the keys of the game (B, T, space bar) work from here too
  doc.onkeydown = e => {
    if (e.target.closest?.('button') && (e.key === ' ' || e.key === 'Enter')) return;
    e.preventDefault();
    const { key, code, shiftKey, repeat } = e;
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key, code, shiftKey, repeat, bubbles: true }));
  };
  drawNames();
}
addEventListener('pagehide', () => namesWindow?.close());
function nameButtons() {
  const o = open,
    first = playerOf(winner());
  const who = o.dd ? o.player : usesBuzzer() && first >= 0 ? first : namesFor;
  return [
    h('b', {}, headLine()),
    h(
      'div',
      {},
      play.players.map((p, i) =>
        h(
          'button',
          {
            type: 'button',
            class: `pill${i === who ? ' primary' : ''}`,
            'aria-pressed': String(i === who),
            disabled: i !== who && (o.dd || (usesBuzzer() && first >= 0)),
            onclick: () => {
              namesFor = i;
              drawNames();
            }
          },
          p.name
        )
      )
    ),
    h(
      'small',
      { class: 'jeo-muted' },
      who == null ? 'Erst antippen, wer es erkannt hat.' : `Namen abhaken für ${play.players[who].name}:`
    ),
    h(
      'div',
      {},
      o.clue.parts.map((name, part) => {
        const owner = partOwner(play, o.key, part);
        return h(
          'button',
          {
            type: 'button',
            class: `pill${owner != null ? ' on' : ''}`,
            'aria-pressed': String(owner != null),
            title: owner != null ? 'Haken zurücknehmen' : false,
            disabled: owner == null && who == null,
            onclick: () => {
              markPart(play, o.key, part, who, share(), o.hinted);
              tried = barred(); // the next name is open to everyone again
              if (room?.phase === 'open' && partsFound(play, o.key) >= o.clue.parts.length) lockBuzzer();
              savePlay();
              drawClue();
              drawScores();
            }
          },
          name,
          owner != null && h('small', {}, `✓ ${play.players[owner].name}`)
        );
      })
    )
  ];
}
const foundNames = () =>
  (open?.clue.parts || [])
    .map((name, i) => [name, partOwner(play, open.key, i)])
    .filter(([, owner]) => owner != null)
    .map(([name, owner]) => `${name} (${play.players[owner].name})`);
function drawNames() {
  showPlayers();
  const parts = open?.phase !== 'wager' && open?.clue.parts,
    inline = open?.phase === 'a';
  if (namesOpen())
    namesWindow.document.body.replaceChildren(
      h(
        'div',
        { class: 'jeo-names' },
        ...(parts
          ? nameButtons()
          : [h('p', { class: 'jeo-muted' }, 'Hier stehen die Namen, sobald ein Feld mit Namensliste offen ist.')])
      )
    );
  $('clueNames').hidden = !parts;
  if (!parts) return $('clueNames').replaceChildren();
  const found = foundNames();
  $('clueNames').replaceChildren(
    ...(inline
      ? nameButtons().slice(1)
      : [
          found.length ? h('small', {}, `Erkannt: ${found.join(', ')}`) : '',
          namesOpen()
            ? ''
            : h('button', { type: 'button', class: 'pill', onclick: openNames }, 'Namensliste nur für dich öffnen (N)')
        ])
  );
}

function drawAward() {
  drawNames();
  drawTime();
  const o = open,
    slots = [...$('playScores').querySelectorAll('.jeo-award')],
    parts = o.clue.parts, // the right ones are ticked by name (drawNames), only wrong ones here
    last = parts && play.log.findLast(e => !e.bonus);
  slots.forEach(slot => slot.replaceChildren());
  // several marks on one clue: the last one can be taken back
  $('clueBack').hidden = o.phase === 'wager' || !last || last.key !== pointsKey();
  if (['wager', 'fake'].includes(o.phase) || (o.phase !== 'a' && secretRound())) return;
  const who = o.kind === 'clue' && o.dd && o.player != null ? [o.player] : play.players.map((_, i) => i);
  for (const i of who) {
    const p = play.players[i],
      state = parts ? 0 : resultFor(play, pointsKey(), i);
    const amount = o.kind === 'final' ? play.final.wagers[i] || 0 : parts ? share() : worth();
    const negative = o.clue.guess || o.clue.funny ? false : play.negative || o.dd || o.kind === 'final';
    const own = isOwn(p);
    // a stake from someone's own device is told once their answer is judged
    const secret = o.kind === 'final' && !state && entryOf(p)?.wager != null;
    const set = sign => {
      // possible without the buzzer; the button itself can't be off, that would give it away
      if (own) {
        $('clueOwn').textContent = p.members
          ? `Die Frage kommt aus ${p.name}, sie zählt für dieses Team nicht.`
          : `Das ist ${p.name}s eigene Frage, sie zählt für ${p.name} nicht.`;
        return;
      }
      if (parts) {
        award(play, pointsKey(), i, negative ? -amount : 0, sign);
        tried = barred(); // a wrong name only sits out one try
      } else mark(play, pointsKey(), i, sign, amount, negative);
      if (o.clue.by && !o.clue.guess && !o.clue.funny)
        authorBonus(play, o.key, playerOf(o.clue.by), Math.round(amount / 2));
      if (o.kind === 'final') play.final.done = play.players.every((_, j) => resultFor(play, 'final', j) !== 0);
      savePlay();
      // the one who buzzed was wrong: the others get their chance right away
      const first = usesBuzzer() && o.phase === 'q' && winner();
      if (first && sign < 0 && resultFor(play, pointsKey(), i) < 0) {
        tried.push(...teamWith(first)); // one try per team
        if (room.people.some(n => !tried.includes(n))) freeBuzzer();
        else lockBuzzer();
      }
      if (o.clue.by || parts) drawClue();
      else drawAward();
      drawScores();
    };
    slots[i]?.append(
      ...[
        !parts &&
          h(
            'button',
            {
              type: 'button',
              class: `ok${state > 0 ? ' on' : ''}`,
              disabled: own && authorShown(),
              'aria-label': `${p.name} richtig${secret ? '' : ` (+${amount})`}`,
              title: secret ? 'Richtig' : `Richtig: +${amount}`,
              onclick: () => set(1)
            },
            '✓'
          ),
        h(
          'button',
          {
            type: 'button',
            class: `no${state < 0 ? ' on' : ''}`,
            disabled: own && authorShown(),
            'aria-label': `${p.name} falsch`,
            title: secret ? 'Falsch' : negative ? `Falsch: −${amount}` : 'Falsch (kostet nichts)',
            onclick: () => set(-1)
          },
          '✗'
        )
      ].filter(Boolean)
    );
  }
}
$('clueBack').onclick = () => {
  undo(play);
  savePlay();
  drawClue();
  drawScores();
};

addEventListener('keydown', e => {
  // the stake of a Daily Double has the focus at once; Escape still leads back to the board as its button says
  const back = e.key === 'Escape' && open?.dd && open.phase === 'wager';
  if ($('viewPlay').hidden || $('playStage').hidden || (typingIn(e) && !back) || $('endDlg').open) return;
  if (e.key.toLowerCase() === 'r' && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey) {
    e.preventDefault();
    toggles[0].click();
    return;
  }
  if (intro != null) {
    const by = { ' ': 1, Enter: 1, ArrowRight: 1, ArrowLeft: -1, Escape: Infinity }[e.key];
    if (!by || (e.target.closest?.('button') && [' ', 'Enter'].includes(e.key))) return;
    e.preventDefault();
    if (!e.repeat) nextIntro(by);
    return;
  }
  if (open) {
    if (e.key === 'Escape') {
      e.preventDefault();
      closeClue();
      return;
    }
    if (
      (e.key === ' ' || e.key === 'Enter') &&
      ['q', 'fake'].includes(open.phase) &&
      !e.target.closest?.('button:not(#clueReveal)')
    ) {
      e.preventDefault();
      if (!e.repeat) $('clueReveal').click(); // held down, it would run past a fake-out to the answer
      return;
    }
    if (e.key === ' ' && open.phase === 'a' && open.clue.guess && open.clue.by && !e.target.closest?.('button')) {
      e.preventDefault();
      if (!e.repeat && secretRound().decided == null) $('clueGuess').querySelector('.primary').click();
      return;
    }
    if (e.key.toLowerCase() === 't' && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey && hintLeft()) {
      e.preventDefault();
      $('clueHintShow').click();
      return;
    }
    if (e.key.toLowerCase() === 'n' && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey && open.clue.parts) {
      e.preventDefault();
      if (open.phase === 'q') openNames();
      return;
    }
    if (
      e.key.toLowerCase() === 'b' &&
      !e.repeat &&
      !e.ctrlKey &&
      !e.metaKey &&
      !e.altKey &&
      usesBuzzer() &&
      open.phase === 'q'
    ) {
      e.preventDefault();
      $('clueBuzzOpen').click();
      return;
    }
    const d = e.code?.match(/^(?:Digit|Numpad)([1-9])$/)?.[1];
    if (d && open.phase !== 'wager' && (open.phase === 'a' || open.kind === 'clue')) {
      const slot = $('playScores')
        .querySelectorAll('.jeo-award')
        [+d - 1]?.querySelector(e.shiftKey ? '.no' : '.ok');
      if (slot) {
        e.preventDefault();
        slot.click();
      }
    }
    return;
  }
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  // Q36: F full screen; + and - change the points of the team that was scored last, by 100
  if (e.key === 'f' || e.key === 'F') {
    e.preventDefault();
    $('playFull').click();
  } else if ((e.key === '+' || e.key === '-') && play?.players?.length) {
    e.preventDefault();
    award(play, 'manual', play.log.findLast(e => !e.bonus)?.player ?? 0, e.key === '+' ? 100 : -100, 0);
    savePlay();
    drawScores();
    drawPlayBoard();
  }
});

const endHead = () => {
  const won = victory(game, play),
    over = game.final ? play.final?.done : !remaining(game, play),
    shared = won?.title.startsWith('Geteilter');
  if (!won) return 'Zwischenstand';
  return over
    ? `${won.person} ${shared ? 'gewinnen' : 'gewinnt'}!`
    : `${won.person} ${shared ? 'liegen' : 'liegt'} vorn`;
};
// The Wanderpokal is never given by itself: a trial run must not move it. play.cup: the id it was given under
async function drawCup() {
  const won = victory(game, play),
    given = !!play.cup;
  $('endCupRow').hidden = true;
  if ((!won && !given) || !(await isOwner())) return;
  $('endCupText').textContent = given
    ? 'Der Wanderpokal ist für dieses Spiel vergeben.'
    : 'Wanderpokal, nicht bei Proberunden:';
  $('endCup').textContent = given ? 'Zurücknehmen' : `An ${won.person} überreichen`;
  $('endCupRow').hidden = false;
}
$('endCup').onclick = async () => {
  const list = standings(play),
    cup = play.cup || newId();
  $('endCup').disabled = true;
  try {
    await giveCup({
      id: cup,
      names: play.cup ? [] : list.filter(p => p.score === list[0].score).flatMap(peopleOf),
      points: list[0].score,
      title: game.title
    });
    play.cup = play.cup ? '' : cup;
    savePlay();
    $('endMsg').textContent = play.cup ? 'Überreicht. Zu sehen auf der Profilkarte und im Museum.' : 'Zurückgenommen.';
    if (play.cup) playSound('applause');
  } catch (e) {
    $('endMsg').textContent = failText(e, 'Der Pokal wurde nicht gespeichert');
  } finally {
    $('endCup').disabled = false;
  }
  drawCup();
};
$('endDlg').addEventListener('close', showPlayers);
const endView = () => ({
  head: endHead(),
  list: standings(play).map(p => ({ name: withMembers(p), score: p.score, i: p.index })),
  credits: credits(play)
});
function showEnd() {
  drawEnd($('endStage'), endView());
  light($('endDlg'), { scene: 'end' });
  $('endMsg').textContent = '';
  $('endCertificate').hidden = !victory(game, play);
  drawCup();
  $('endDlg').showModal();
  showPlayers();
  playSound('applause');
}
$('endCertificate').onclick = async () => {
  try {
    await saveCertificate(victory(game, play));
  } catch {
    $('endMsg').textContent = 'Die Urkunde konnte nicht erstellt werden. Bitte nochmal versuchen.';
  }
};
$('endCopy').onclick = async () => {
  const medals = ['🥇', '🥈', '🥉'],
    list = standings(play),
    place = p => list.findIndex(x => x.score === p.score); // the same points, the same place
  const text =
    `**Jeopardy: ${game.title}**\n` +
    list
      .map(p => `${medals[place(p)] || `${place(p) + 1}.`} ${withMembers(p)}: ${p.score.toLocaleString('de-DE')}`)
      .concat(credits(play).map(c => `-# ${c.title}: ${c.who}${c.text && ` (${c.text})`}`))
      .join('\n');
  try {
    await navigator.clipboard.writeText(text);
    flashCopied($('endCopy'));
    $('endMsg').textContent = 'Kopiert. Einfach in Discord einfügen.';
  } catch {
    $('endMsg').textContent = text;
  }
};

route();
