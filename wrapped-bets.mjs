// Wrapped's Publikumswette in the browser: the host's line under the cards and the players' view (wrapped.html#tippen).
// The room is workers/season-votes/bets.js; the cards and their bets are in wrapped.js.
import { connectBuzzer as connect } from './room-connection.mjs';

const el = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
};
const list = names => (names.length < 2 ? names.join('') : names.slice(0, -1).join(', ') + ' und ' + names.at(-1));
const were = (names, one, many) => `${list(names)} ${names.length === 1 ? one : many}`;

// current(): the open bet of the card on screen {id,q,options,right,open}, null, or undefined while the cards still load;
// scored(): the points changed; restart(): the evening begins again
export function startHost({ box, current, scored, restart }) {
  let room = null,
    opened = null, // the answer that opened last, until the room has it: a lost line must not cost a point
    denied = '',
    points = '[]';
  const who = el('div', { className: 'identity-box' }),
    text = el('p', { role: 'status' }),
    last = el('p', { className: 'bet-last' }),
    copy = el('button', { type: 'button', className: 'quiet', textContent: 'Link kopieren' }),
    again = el('button', { type: 'button', className: 'quiet', textContent: 'Punkte auf null' });
  text.setAttribute('aria-live', 'polite');
  box.replaceChildren(who, last, text, el('div', { className: 'bet-buttons' }, copy, again));
  const link = location.origin + location.pathname + '#tippen';
  copy.onclick = async () => {
    try {
      await navigator.clipboard.writeText(link);
      flashCopied(copy);
    } catch {
      text.textContent = link;
    }
  };
  again.onclick = async () => {
    if (
      (await askConfirm(
        'Alle Punkte auf null setzen? Es geht dann von vorne los: erste Karte, alle Antworten wieder verdeckt.',
        'Auf null setzen'
      )) &&
      line.send({ t: 'reset' })
    )
      restart();
  };

  function draw() {
    const { people = [], picked = [], phase } = room || {};
    const missing = people.filter(p => !picked.includes(p));
    last.hidden = !room?.last;
    if (room?.last)
      last.textContent = room.last.right.length
        ? were(room.last.right, 'lag richtig.', 'lagen richtig.')
        : 'Niemand lag richtig.';
    text.textContent = !room
      ? denied || 'Publikumswette verbindet …'
      : current() === undefined
        ? 'Einen Moment, die Karten laden noch.'
        : !people.length
          ? 'Noch tippt niemand mit. Schick den anderen den Link.'
          : phase === 'ask'
            ? missing.length
              ? `Jetzt tippen! Es ${missing.length === 1 ? 'fehlt' : 'fehlen'} noch ${list(missing)}.`
              : 'Alle haben getippt.'
            : phase === 'locked'
              ? 'Tipps sind drin.'
              : `Dabei: ${list(people)}`;
    again.hidden = !room?.score.length;
  }
  // tells the room which question is open on this screen; the room ignores one it already has
  function sync() {
    draw();
    if (!room) return;
    const bet = current(),
      idle = room.phase === 'idle';
    if (bet === undefined) return;
    if (!bet || !bet.options.includes(bet.right) || room.done.includes(bet.id) || (!bet.open && room.id !== bet.id)) {
      if (!idle) line.send({ t: 'idle' });
    } else if (
      bet.open &&
      (idle || room.id !== bet.id || room.q !== bet.q || String(room.options) !== String(bet.options))
    )
      line.send({ t: 'ask', id: bet.id, q: bet.q, options: bet.options });
  }
  const line = connect('host', {
    box: who,
    path: '/bets',
    state(next) {
      room = next;
      denied = '';
      const now = JSON.stringify(room.score);
      if (now !== points) {
        points = now;
        scored();
      }
      if (opened && room.phase !== 'idle' && room.id === opened.id) line.send(opened);
      else opened = null;
      sync();
    },
    lost(why) {
      room = null;
      denied = why;
      draw();
    }
  });
  draw();
  return {
    sync,
    score: () => JSON.parse(points),
    lock: () => line.send({ t: 'lock' }),
    answer(bet) {
      const message = { t: 'answer', id: bet.id, right: bet.options.indexOf(bet.right) };
      opened ??= message;
      line.send(message);
    },
    close() {
      line.send({ t: 'idle' });
      line.close();
      box.replaceChildren();
    }
  };
}

export function startPlayer() {
  let room = null,
    me = '',
    why = '';
  // the phone stays on between two questions
  let wake = null;
  const keepAwake = async () => {
    if (document.visibilityState === 'visible' && (!wake || wake.released))
      wake = (await navigator.wakeLock?.request('screen').catch(() => null)) || null;
  };
  document.addEventListener('visibilitychange', keepAwake);
  keepAwake();

  function draw() {
    const asking = room?.host && room.phase !== 'idle',
      last = room?.last;
    $('betLast').hidden = !last;
    if (last) {
      const right = last.right.includes(me);
      $('betLast').textContent =
        `Aufgelöst: ${last.answer.replace(/[^.!?…]$/, '$&.')} ` +
        (right ? 'Du lagst richtig!' : last.guessed.includes(me) ? 'Du lagst daneben.' : 'Du hast nicht getippt.');
      $('betLast').classList.toggle('right', right);
    }
    const q = !room
      ? why || 'Verbinde …'
      : !room.host
        ? 'Gleich geht’s los. Die Leitung ist noch nicht da.'
        : asking
          ? room.q
          : 'Gleich kommt die nächste Frage.';
    if ($('betQ').textContent !== q) $('betQ').textContent = q;
    const locked = room?.phase === 'locked';
    // the same buttons stay while others tap, so the focus stays too
    const key = asking ? JSON.stringify([room.id, room.options]) : '';
    if ($('betOptions').dataset.key !== key) {
      $('betOptions').dataset.key = key;
      $('betOptions').replaceChildren(
        ...(asking ? room.options : []).map((option, choice) =>
          el('button', {
            type: 'button',
            className: 'bet-option',
            textContent: option,
            onclick() {
              if (line.send({ t: 'pick', id: room.id, choice })) {
                room.mine = choice;
                draw();
              }
            }
          })
        )
      );
    }
    [...$('betOptions').children].forEach((button, i) => {
      button.setAttribute('aria-pressed', String(room.mine === i));
      button.disabled = locked;
    });
    $('betNote').textContent = !room
      ? ''
      : (asking
          ? locked
            ? 'Wird aufgelöst … '
            : room.mine === null
              ? 'Tippe auf deine Antwort. '
              : 'Getippt. Bis zum Auflösen kannst du noch wechseln. '
          : '') + `${me}: ${room.points} ${room.points === 1 ? 'Punkt' : 'Punkte'}`;
  }
  const line = connect('player', {
    box: $('betWho'),
    path: '/bets',
    state(next, person) {
      room = next;
      me = person;
      draw();
    },
    lost(reason) {
      room = null;
      why = reason;
      draw();
    }
  });
  draw();
}
