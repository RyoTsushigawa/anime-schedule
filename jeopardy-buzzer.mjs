// The Jeopardy buzzer in the browser: the connection to the helper (workers/season-votes/buzzer.js), used by the host's
// game (jeopardy.mjs) and by the players' big button (#buzz).

export const signedIn = () => {
  const mine = Identity.myPeople();
  // several logins in one browser: the person chosen on the Plan
  return ownPersonIn(mine) || mine[0] || memberLogin()?.['X-Person'] || '';
};

// role 'host' or 'player'. box: where the sign-in goes. state(room): each new state; lost(why): not connected (why: a
// reason that needs the person, '' while it tries again by itself).
export function connectBuzzer(role, { box, state, lost }) {
  let ws = null,
    ended = false,
    wait = 1000,
    timer = 0,
    alive = 0,
    answered = true;
  const drop = () => {
    clearTimeout(timer);
    timer = 0;
    clearInterval(alive);
    const old = ws;
    ws = null;
    old?.close();
  };
  const again = () => {
    drop();
    if (ended) return;
    lost('');
    timer = setTimeout(open, wait);
    wait = Math.min(wait * 2, 15000);
  };
  const stop = why => {
    drop();
    lost(why);
  };
  const askAgain = why => {
    stop(why);
    box.replaceChildren();
    Identity.askSignIn(box, open);
  };
  async function open() {
    drop();
    await Identity.ready;
    const api = (await config()).previewVotesUrl.replace(/\/$/, '');
    if (ended || ws) return;
    const person = signedIn();
    if (!person) return askAgain('Bitte erst anmelden.');
    box.replaceChildren();
    const mine = (ws = new WebSocket(api.replace(/^http/, 'ws') + '/buzzer'));
    answered = true;
    ws.onopen = () => mine.send(JSON.stringify({ t: 'hello', role, person, headers: headersAs(person) }));
    ws.onmessage = e => {
      if (ws !== mine) return;
      answered = true;
      if (e.data === 'pong') return;
      const m = JSON.parse(e.data);
      if (m.t === 'denied') return askAgain(m.error);
      wait = 1000;
      state(m, person);
    };
    ws.onclose = e => {
      if (ws !== mine) return;
      if (e.code === 4001) stop('Die Spielleitung läuft jetzt in einem anderen Fenster.');
      else again();
    };
    // a dead line doesn't always report itself; the helper answers this without waking up
    alive = setInterval(() => {
      if (!answered) return again();
      answered = false;
      if (mine.readyState === 1) mine.send('ping');
    }, 20000);
  }
  // a phone coming back from the lock screen connects at once instead of after the wait
  const back = () => {
    if (document.visibilityState === 'visible' && timer) {
      wait = 1000;
      open();
    }
  };
  document.addEventListener('visibilitychange', back);
  open();
  return {
    // false: no line right now, nothing was sent
    send(message) {
      if (ws?.readyState !== 1) return false;
      ws.send(JSON.stringify(message));
      return true;
    },
    close() {
      ended = true;
      document.removeEventListener('visibilitychange', back);
      drop();
    }
  };
}

// ---------------------------------------------------------------- the player's button
const EARLY_MS = 500; // pressed before it was free: this long nothing counts, so hammering doesn't win
let line = null,
  room = null,
  me = '',
  why = '',
  round = -1,
  freeSince = 0,
  lockedUntil = 0,
  pressed = false;

function draw() {
  const first = room?.phase === 'taken' ? room.order[0] : null,
    mine = room?.phase === 'taken' && room.order.find(o => o.person === me);
  const [state, label, text] = !room
    ? ['wait', why ? 'Nicht verbunden' : 'Verbinde …', why]
    : !room.host
      ? ['wait', 'Gleich geht’s los', 'Die Spielleitung ist noch nicht da.']
      : room.phase === 'open' && room.out.includes(me)
        ? ['wait', 'Gesperrt', 'Bei dieser Frage bist du raus.']
        : room.phase === 'open'
          ? pressed
            ? ['sent', 'Gedrückt', '']
            : performance.now() < lockedUntil
              ? ['early', 'Zu früh', '']
              : ['free', 'Buzzer!', '']
          : first?.person === me
            ? ['won', 'Du bist dran!', `Nach ${(first.ms / 1000).toFixed(2).replace('.', ',')} s`]
            : first
              ? [
                  'lost',
                  first.person,
                  mine
                    ? `war ${((mine.ms - first.ms) / 1000).toFixed(2).replace('.', ',')} s schneller als du`
                    : 'war zuerst dran'
                ]
              : performance.now() < lockedUntil
                ? ['early', 'Zu früh', '']
                : ['wait', 'Warten …', 'Sobald die Frage vorgelesen ist, leuchtet der Knopf.'];
  $('buzzer').dataset.state = state;
  $('buzzer').textContent = label;
  $('buzzText').textContent = text;
}
function press() {
  if (!room?.host || pressed) return;
  const now = performance.now();
  if (room.phase === 'closed') {
    lockedUntil = now + EARLY_MS;
    setTimeout(draw, EARLY_MS + 10);
  } else if (room.phase === 'open' && now >= lockedUntil && !room.out.includes(me))
    pressed = line.send({ t: 'buzz', round: room.round, ms: now - freeSince });
  draw();
}
$('buzzer').addEventListener('pointerdown', e => e.button === 0 && press());
// a click without a pointer: a screen reader or another aid
$('buzzer').addEventListener('click', e => e.detail === 0 && press());
$('buzzer').addEventListener('contextmenu', e => e.preventDefault());
addEventListener('keydown', e => {
  if (!line || (e.key !== ' ' && e.key !== 'Enter') || typingIn(e) || e.target.closest?.('a, button:not(#buzzer)'))
    return;
  e.preventDefault();
  if (!e.repeat) press();
});

export function startBuzzer() {
  room = null;
  why = '';
  round = -1;
  line = connectBuzzer('player', {
    box: $('buzzWho'),
    state(next, person) {
      if (next.phase === 'open' && next.round !== round) {
        round = next.round;
        freeSince = performance.now() - next.age;
        pressed = false;
      }
      if (next.phase !== 'open') pressed = false;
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
export function stopBuzzer() {
  line?.close();
  line = null;
}
