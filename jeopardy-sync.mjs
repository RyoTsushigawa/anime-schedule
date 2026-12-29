// Jeopardy boards and running games between one person's devices, over the votes helper (/jeopardy/boards, boards.js).
// The browser keeps its own copy and works without the helper. Each board and each running game has a revision there; a
// device names the one it knows, so an older one never replaces a newer one. Changed on two devices: both stay, the one of
// this device as a board of its own. Nothing is asked again and again: only when a board or the list is opened, when the
// page comes back into view, and after changes.
// Pictures go separately, each once (by its hash), so a changed word doesn't send them all again.
import { newId } from './jeopardy-core.mjs';

const DATA = /^data:(image\/[\w.+-]+);base64,(.+)$/s;
const REF = /^pic:([0-9a-f]{64}):(image\/[\w.+-]+)$/;
const refs = new Map(), // picture -> its reference, and back
  pictures = new Map();

const when = () =>
  new Date().toLocaleString('de-DE', { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' });
const bytesOf = b64 => Uint8Array.from(atob(b64), c => c.charCodeAt(0));
function base64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(s);
}
async function refOf(src) {
  const [, type, b64] = DATA.exec(src) || [];
  if (!type) return src;
  if (!refs.has(src)) {
    const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytesOf(b64)));
    const ref = `pic:${[...hash].map(b => b.toString(16).padStart(2, '0')).join('')}:${type}`;
    refs.set(src, ref);
    pictures.set(ref, src);
  }
  return refs.get(src);
}
async function mapTexts(value, fn) {
  if (typeof value === 'string') return fn(value);
  if (!value || typeof value !== 'object') return value;
  const out = Array.isArray(value) ? [] : {};
  for (const [k, v] of Object.entries(value)) out[k] = await mapTexts(v, fn);
  return out;
}
// a few at a time, a board can have 60 pictures
async function each(list, fn) {
  const rest = [...list];
  await Promise.all(
    Array.from({ length: 4 }, async () => {
      while (rest.length) await fn(rest.shift());
    })
  );
}
// the board as it lies online: without its pictures, and without the time, so that equal boards are equal texts
const pack = async game => JSON.stringify(await mapTexts({ ...game, updated: 0 }, refOf));

// store: getGame, putGame, deleteGame, ids (this browser's boards), getPlay, setPlay (null: none), meta() and setMeta(all)
// call(query, body), sendPicture(hash, bytes), loadPicture(hash): the helper
// who(): the person signed in here, '' without one; told(id, problem): '' saved online, 'conflict', or the error
export function boardSync({ store, call, sendPicture, loadPicture, who, told = () => {}, wait = 5000 }) {
  const timers = new Map(),
    opened = new Map(), // board open here -> the revisions it was opened with
    stuck = new Set(); // changed elsewhere meanwhile: kept here until the list sorts it out
  let queue = Promise.resolve(),
    sent = false; // the list is older than what went online
  // one after another, also with other tabs of this browser
  const inTurn = fn => {
    const locked = () => (globalThis.navigator?.locks ? navigator.locks.request('jeopardySync', fn) : fn());
    return (queue = queue.then(locked, locked));
  };
  const known = id => store.meta()[id] || { who: who(), rev: 0, updated: null, playRev: 0, playAt: 0 };
  const note = (id, more) => {
    const all = store.meta();
    if (more) all[id] = { ...known(id), ...more };
    else delete all[id];
    store.setMeta(all);
  };
  const playAt = play => (play ? play.at || 1 : 0);
  const samePlay = (a, b) => JSON.stringify({ ...a, at: 0 }) === JSON.stringify({ ...b, at: 0 });

  async function sendBoard(id, base, game, say = () => {}) {
    const body = { id, base, title: game.title, updated: game.updated, text: await pack(game) };
    let done = await call('', body);
    let n = 0;
    await each(done.missing || [], async hash => {
      const src = [...pictures].find(([ref]) => ref.startsWith(`pic:${hash}:`))[1];
      say(`„${game.title}“ wird gesichert: Bild ${++n} von ${done.missing.length}`, true);
      await sendPicture(hash, bytesOf(DATA.exec(src)[2]));
    });
    if (done.missing) done = await call('', body);
    if (!done.rev) throw new Error('Ein Bild kam nicht an');
    note(id, { rev: done.rev, updated: game.updated });
    sent = true;
  }
  async function sendPlay(id, base, play) {
    const at = playAt(play),
      { rev } = await call('', { id, base, at, play: play ? JSON.stringify(play) : '' });
    note(id, { playRev: rev, playAt: at });
  }
  async function unpack(text, progress = () => {}) {
    const game = JSON.parse(text),
      need = new Set();
    await mapTexts(game, t => (REF.test(t) && !pictures.has(t) && need.add(t), t));
    let done = 0;
    await each(need, async ref => {
      progress(++done, need.size);
      const [, hash, type] = REF.exec(ref),
        src = `data:${type};base64,${base64(await loadPicture(hash))}`;
      refs.set(src, ref);
      pictures.set(ref, src);
    });
    return mapTexts(game, t => pictures.get(t) ?? t);
  }

  // One board: r is what lies online (undefined: nothing). Loads first and changes this browser at the end in one go,
  // unless a board was opened in the meantime (token.off).
  async function settle(id, r, token, say) {
    let m = known(id);
    if (m.who !== who()) return; // somebody else's, on a shared browser
    const game = await store.getGame(id),
      play = store.getPlay(id);
    if (m.gone) {
      const untouched = r && !r.deleted && r.rev === m.rev && r.play.rev === m.playRev;
      if (untouched) await call('', { id, base: r.rev, remove: true });
      note(id, null);
      if (untouched || !r || r.deleted) return;
      say(`„${r.title}“ wurde auf einem anderen Gerät noch geändert und ist deshalb wieder da.`);
      m = known(id);
    }
    if (!game) {
      if (!r || r.deleted) return note(id, null);
    } else {
      const dirty = game.updated !== m.updated,
        played = playAt(play) !== m.playAt;
      if (!r || r.deleted) {
        if (r && m.rev && !dirty && !played) {
          if (token.off) return;
          await store.deleteGame(id);
          store.setPlay(id, null);
          note(id, null);
          return say(`„${game.title}“ wurde auf einem anderen Gerät gelöscht.`);
        }
        await sendBoard(id, r?.rev || 0, game, say);
        if (play) await sendPlay(id, r?.play.rev || 0, play);
        return;
      }
    }
    const newer = !game || r.rev !== m.rev,
      newerPlay = r.play.rev !== m.playRev || !game;
    if (!newer && !newerPlay) {
      if (game.updated !== m.updated) await sendBoard(id, r.rev, game, say);
      if (playAt(play) !== m.playAt) await sendPlay(id, r.play.rev, play);
      return;
    }
    const mine = game && (await pack(game)), // also makes its pictures known, so only new ones are loaded
      theirs = newer && (await call('?id=' + encodeURIComponent(id))),
      boardClash = game && newer && game.updated !== m.updated && theirs.text !== mine;
    const playRead = (newerPlay || boardClash) && r.play.at ? await call(`?id=${encodeURIComponent(id)}&play`) : null,
      theirPlay = playRead && JSON.parse(playRead.text),
      played = playAt(play) !== m.playAt && !samePlay(play, theirPlay),
      playClash = game && newerPlay && played;
    const next = theirs && {
      ...(await unpack(theirs.text, (n, of) => say(`„${r.title}“ wird geladen: Bild ${n} von ${of}`, true))),
      updated: r.updated
    };
    // changed while this was loading: next time
    if (token.off || (await store.getGame(id))?.updated !== game?.updated || playAt(store.getPlay(id)) !== playAt(play))
      return;
    if (boardClash || playClash) {
      const copy = { ...game, id: newId(), title: `${game.title} (anderer Stand, ${when()})`, updated: Date.now() };
      await store.putGame(copy);
      if (play) store.setPlay(copy.id, { ...play, gameId: copy.id });
      say(
        `„${game.title}“ wurde auch auf einem anderen Gerät geändert oder weitergespielt. Beide Stände stehen in der Liste.`
      );
    }
    if (next) {
      await store.putGame(next);
      note(id, { rev: theirs.rev, updated: next.updated });
    }
    if (newerPlay || boardClash) {
      store.setPlay(id, theirPlay);
      note(id, { playRev: playRead?.rev ?? r.play.rev, playAt: playAt(theirPlay) });
    }
    // the copy, or what changed only here, still has to go online
    token.again ||= !!game;
  }

  let online = [];
  return {
    // what lies online, as of the last look; for the list of backups
    online: () => online,
    // all boards, or only this one. token.off stops it; say(text, passing)
    settle: (token = {}, say = () => {}, only) =>
      inTurn(async () => {
        for (let round = 0; round < 2; round++) {
          token.again = false;
          online = (await call('')).boards;
          sent = false;
          const there = new Map(online.map(b => [b.id, b]));
          let failed = null;
          for (const id of only
            ? [only]
            : new Set([...there.keys(), ...(await store.ids()), ...Object.keys(store.meta())])) {
            if (token.off) return;
            try {
              await settle(id, there.get(id), token, say);
              stuck.delete(id);
            } catch (e) {
              failed ||= e; // the other boards go on
            }
          }
          if (failed) throw failed;
          if (!token.again) break;
        }
        if (sent) online = (await call('')).boards;
      }),
    open: id => opened.set(id, known(id)),
    // a change here goes online after a few seconds; further ones in that time go along
    changed(id) {
      if (!timers.has(id))
        timers.set(
          id,
          setTimeout(() => this.push(id), wait)
        );
    },
    push(id) {
      clearTimeout(timers.get(id));
      timers.delete(id);
      return inTurn(async () => {
        const m = known(id);
        if (!who() || m.who !== who() || m.gone || stuck.has(id)) return;
        try {
          const at = opened.get(id) || m;
          if (at.rev !== m.rev || at.playRev !== m.playRev) throw Object.assign(new Error(), { status: 409 });
          const game = await store.getGame(id),
            play = store.getPlay(id);
          if (!game) return;
          if (game.updated !== m.updated) await sendBoard(id, m.rev, game);
          if (playAt(play) !== m.playAt) await sendPlay(id, m.playRev, play);
          if (opened.has(id)) opened.set(id, known(id));
          told(id, '');
        } catch (e) {
          if (e.status === 409) stuck.add(id);
          told(id, e.status === 409 ? 'conflict' : e);
        }
      });
    },
    flush() {
      return Promise.all([...timers.keys()].map(id => this.push(id)));
    },
    // did another device go on with this one? (nothing is changed here)
    async behind(id) {
      const r = (await call('')).boards.find(b => b.id === id),
        m = known(id);
      return !!r && !r.deleted && m.who === who() && (r.rev !== m.rev || r.play.rev !== m.playRev);
    },
    // deleted here: online too with the next look, unless another device changed it
    removed(id) {
      clearTimeout(timers.get(id));
      timers.delete(id);
      if (store.meta()[id]) note(id, { gone: true });
    },
    // an earlier version, or a deleted board, as a board of its own: nothing is replaced
    async restore(id, rev, title) {
      const { text } = await call(`?id=${encodeURIComponent(id)}&rev=${rev}`),
        game = { ...(await unpack(text)), id: newId(), title, updated: Date.now() };
      await store.putGame(game);
      return game;
    }
  };
}
