// The Jeopardy buzzer in the browser: the players' big button (#buzz). The connection is room-connection.mjs.
import { connectBuzzer } from './room-connection.mjs';
export { connectBuzzer, signedIn } from './room-connection.mjs';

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
