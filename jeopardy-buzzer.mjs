// The Jeopardy buzzer in the browser: the players' big button (#buzz). The connection is room-connection.mjs.
import { isOf, numberOf, sameName } from './jeopardy-core.mjs';
import { colorOf, drawMirror } from './jeopardy-view.mjs';
import { connectBuzzer, signedIn } from './room-connection.mjs';
import { addSound, hasSound, playSound, soundButton, soundsReady, wakeSounds } from './game-sounds.mjs';
export { connectBuzzer, signedIn } from './room-connection.mjs';

// ---------------------------------------------------------------- time to answer, the same on the host's screen
export const FUNNY_SECONDS = 45, // "Lustigste Antwort gewinnt": to write one
  ANSWER_SECONDS = 7, // after a press; spoken, so the host decides whether it was in time
  FINAL_SECONDS = 30; // the final and estimation questions, from the moment the question is out; the helper takes nothing later
// counts from when this device first heard of it, so clocks that differ don't matter
export function countdown() {
  let about = '',
    ends = 0,
    all = 0;
  return {
    hear({ phase, round, seconds, final }) {
      const now = final ? final.key + final.step : phase === 'taken' ? 'buzz' + round : '',
        ms = final ? final.left : seconds * 1000;
      if (now === about) return;
      about = now;
      all = Math.ceil(ms / 1000);
      ends = now && ms >= 0 ? performance.now() + ms : 0;
    },
    // milliseconds left (below 0: over), null without a limit
    left: () => (ends ? ends - performance.now() : null),
    seconds: () => all
  };
}
// a row of lamps that go out one by one, and the seconds
export function showTime(el, left, all = 0) {
  el.hidden = left == null;
  if (left == null) return;
  const now = Math.max(0, Math.ceil(left / 1000)),
    lamps = document.createElement('span');
  lamps.className = 'lamps';
  for (let i = 0; i < all; i++) lamps.append(document.createElement('i'));
  [...lamps.children].forEach((lamp, i) => lamp.classList.toggle('lit', i < now));
  el.replaceChildren(
    lamps,
    Object.assign(document.createElement('b'), { textContent: left > 0 ? now : 'Zeit ist um' })
  );
  el.setAttribute('aria-label', left > 0 ? `Noch ${now} s` : 'Zeit ist um');
  el.classList.toggle('low', left <= 3000);
}

// the own buzzer sounds of who joined (Taler-Shop), fetched ahead so they play at once
const buzzesAsked = new Set();
export async function loadBuzzes(people = []) {
  const api = (await config()).previewVotesUrl.replace(/\/$/, '');
  for (const person of people) {
    if (buzzesAsked.has(person)) continue;
    buzzesAsked.add(person);
    try {
      const res = await fetch(api + '/shop/sound?person=' + encodeURIComponent(person), {
        headers: headersAs(signedIn())
      });
      if (res.ok) await addSound('buzz:' + person, await res.arrayBuffer());
    } catch {} // then the usual sound
  }
}
export const buzzOf = person => (hasSound('buzz:' + person) ? 'buzz:' + person : 'buzz');

// ---------------------------------------------------------------- the player's button
const EARLY_MS = 500; // pressed before it was free: this long nothing counts, so hammering doesn't win
let line = null,
  room = null,
  view = null, // the host's screen as last heard
  me = '',
  why = '',
  round = -1,
  freeSince = 0,
  lockedUntil = 0,
  pressed = false,
  final = null, // Final Jeopardy as last heard; stays on screen while the line is down, so nothing typed is lost
  time = countdown(),
  tick = 0,
  asked = ''; // the final's step the form was last built for

function drawFinal() {
  $('finalForm').hidden = !final;
  $('buzzer').hidden = $('buzzTime').hidden = $('buzzText').hidden = $('buzzHelp').hidden = !!final;
  if (!final) return;
  const { key, step, guess, funny, own, category, q, max, mine, choices, off = [final.yours], team } = final,
    voting = step === 'vote',
    betting = step === 'wager',
    sent = betting ? mine.wager : mine.answer,
    over = time.left() <= 0 && time.left() != null;
  $('finalAsk').hidden = !!view?.clue; // stands above already
  $('finalHead').textContent = guess ? 'Schätzfrage' : funny ? 'Lustigste Antwort gewinnt' : 'Final Jeopardy';
  $('finalAsk').textContent = betting
    ? category || 'Die Kategorie sagt die Spielleitung.'
    : q || 'Die Frage siehst du im Stream.';
  $('finalField').hidden = $('finalSend').hidden =
    voting || step === 'done' || over || own || max == null || (betting && !max);
  drawVotes(voting ? choices : [], i => own || max == null || off.includes(i), mine.vote);
  if (asked !== key + step) {
    asked = key + step;
    $('finalInput').type = betting ? 'number' : 'text';
    if (betting) Object.assign($('finalInput'), { min: 0, max, step: 1, inputMode: 'numeric' });
    else Object.assign($('finalInput'), { maxLength: 200, inputMode: guess ? 'decimal' : 'text' });
    $('finalInput').value = sent ?? '';
    $('finalLabel').textContent = betting
      ? `${team ? 'Euer' : 'Dein'} Einsatz (0 bis ${max})`
      : guess
        ? 'Deine Schätzung'
        : team
          ? 'Eure Antwort'
          : 'Deine Antwort';
  }
  showTime($('finalTime'), step === 'answer' && !own && max != null ? time.left() : null, time.seconds());
  const stake = mine.wager == null ? '' : `${team ? 'Euer' : 'Dein'} Einsatz: ${mine.wager}. `;
  const together = team && !over && step !== 'done' ? ` Für ${team} zählt, was zuletzt abgegeben wurde.` : '';
  $('finalNote').textContent =
    (max == null
      ? 'Du stehst nicht in der Punkteliste. Sag der Spielleitung kurz Bescheid.'
      : own
        ? view?.scores?.some(p => p.members && isOf(p, me)) && !funny
          ? 'Diese Frage kommt aus deinem Team, hier schätzt ihr nicht mit.'
          : `Das ist deine Frage, hier ${funny ? 'schreibst und stimmst' : 'schätzt'} du nicht mit.`
        : voting
          ? voteNote(final)
          : step === 'done'
            ? `${stake}${mine.answer ? `Deine ${guess ? 'Schätzung' : 'Antwort'}: ${mine.answer}. ` : ''}Jetzt wird aufgedeckt.`
            : over
              ? `${stake}${mine.answer ? `Deine ${guess ? 'Schätzung' : 'Antwort'}: ${mine.answer}.` : ''}`
              : betting && !max
                ? 'Du hast keine Punkte zum Setzen. Mitraten darfst du trotzdem.'
                : sent != null
                  ? betting
                    ? `${sent} gesetzt. Ändern geht, bis die Frage kommt.`
                    : `${stake}„${sent}“ ist abgegeben. Ändern geht, bis aufgedeckt wird.`
                  : betting
                    ? `Nur du siehst deinen Einsatz. Sobald die Frage kommt, hast du ${FINAL_SECONDS} Sekunden für die Antwort.`
                    : `${stake}Nur du siehst ${guess ? 'deine Schätzung' : 'deine Antwort'}, bis aufgedeckt wird.`) +
    together;
}
// the funniest answer: everyone's, mixed and without names
function drawVotes(choices, off, picked) {
  $('finalVotes').hidden = !choices.length;
  $('finalVotes').replaceChildren(
    ...choices.map((text, i) => {
      const button = Object.assign(document.createElement('button'), {
        type: 'button',
        className: `pill${i === picked ? ' primary' : ''}`,
        textContent: text,
        disabled: off(i),
        onclick: () => {
          if (!line.send({ t: 'vote', pick: i }))
            $('finalNote').textContent = 'Gerade keine Verbindung. Gleich nochmal abstimmen.';
        }
      });
      button.setAttribute('aria-pressed', String(i === picked));
      return button;
    })
  );
}
const voteNote = ({ choices, yours, mine, off = [] }) =>
  !choices.length
    ? 'Es gibt keine Antwort zum Abstimmen.'
    : `${mine.answer && yours < 0 ? 'Deine Antwort war die richtige und ist deshalb raus. ' : ''}${
        mine.vote != null
          ? 'Deine Stimme zählt. Ändern geht, bis aufgelöst wird.'
          : choices.length === 1 && yours === 0
            ? 'Außer dir hat niemand etwas geschrieben.'
            : `Tipp auf die lustigste Antwort. Für ${off.length > 1 ? 'die aus deinem Team' : 'deine eigene'} kannst du nicht stimmen.`
      }`;
$('finalForm').onsubmit = e => {
  e.preventDefault();
  const value = $('finalInput').value.trim();
  if (!value) return $('finalInput').focus();
  if (final.guess && numberOf(value) == null) {
    $('finalNote').textContent = 'Bitte nur eine Zahl, z. B. 24 oder 1.200.';
    return;
  }
  const gone = line.send(final.step === 'wager' ? { t: 'bet', wager: Number(value) } : { t: 'answer', text: value });
  $('finalNote').textContent = gone ? 'Wird abgegeben …' : 'Gerade keine Verbindung. Gleich nochmal abgeben.';
};

// the time is up: what is typed so far goes in by itself
function handIn() {
  const value = $('finalInput').value.trim();
  if (final?.guess && numberOf(value) == null) return;
  if (final?.team && final.mine.answer != null) return; // what the team handed in stays
  if (final?.step === 'answer' && !final.own && final.max != null && value && value !== final.mine.answer)
    line.send({ t: 'answer', text: value });
}
// whoever is last picks someone here, between two questions; the host's page checks it
let picking = false;
function drawSabotage() {
  const { note, by = [], targets = [] } = (room?.host && view?.sabotage) || {},
    // in teams nobody of the own one
    others = targets.filter(n => !sameName(n, me) && !view.scores.some(p => isOf(p, me) && isOf(p, n))),
    may = by.some(n => sameName(n, me)) && others.length > 0,
    button = (text, onclick, extra = '') =>
      Object.assign(document.createElement('button'), {
        type: 'button',
        className: 'pill' + extra,
        textContent: text,
        onclick
      });
  if (!may) picking = false;
  const pick = on => () => {
    picking = on;
    drawSabotage();
  };
  $('sabotage').hidden = !note && !may;
  $('sabotage').replaceChildren(
    ...(note ? [note] : []),
    ...(!may
      ? []
      : !picking
        ? [button('Buzzer-Sabotage', pick(true))]
        : [
            'Wen sperrst du für die nächste Buzzer-Frage?',
            ...others.map(target =>
              button(target, () => {
                line.send({ t: 'sabotage', target });
                pick(false)();
              })
            ),
            button('Abbrechen', pick(false))
          ])
  );
}
function draw() {
  if (room || why) final = (room?.host && room.phase === 'final' && room.final) || null;
  drawFinal();
  drawSabotage();
  drawMirror(room ? room.host && view : why ? null : view, me);
  const place = view?.scores?.findIndex(p => isOf(p, me)) ?? -1;
  $('viewBuzz').style.setProperty('--me', place < 0 ? 'var(--accent)' : colorOf(place));
  // had a try and was wrong, alone or with the team
  const guessed = view?.clue?.guessed || [],
    outNow = guessed.some(n => sameName(n, me));
  const left = time.left();
  clearTimeout(tick);
  if (left > 0)
    tick = setTimeout(
      () => {
        if (time.left() <= 0) handIn();
        draw();
      },
      (left % 1000) + 10
    );
  const first = room?.phase === 'taken' ? room.order[0] : null,
    mine = room?.phase === 'taken' && room.order.find(o => o.person === me);
  const double = view?.scene === 'double' && view.clue,
    alone = double && double.worth !== '' && view.scores[view.who], // until there is a stake, who plays it may still change
    over = first && ['solution', 'none'].includes(view?.scene);
  const [state, label, text] = !room
    ? ['wait', why ? 'Nicht verbunden' : 'Verbinde …', why]
    : !room.host
      ? ['wait', 'Gleich geht’s los', 'Die Spielleitung ist noch nicht da.']
      : view?.end
        ? ['wait', 'Ergebnis', '']
        : room.phase === 'open' && room.out.includes(me)
          ? outNow
            ? [
                'wait',
                'Schon geraten',
                view.scores[place]?.members ? 'Euer Team setzt diese Frage aus.' : 'Du setzt diese Frage aus.'
              ]
            : ['wait', 'Gesperrt', 'Bei dieser Frage bist du raus.']
          : room.phase === 'open'
            ? pressed
              ? ['sent', 'Gedrückt', '']
              : performance.now() < lockedUntil
                ? ['early', 'Zu früh', '']
                : ['free', 'Buzzer!', guessed.length ? 'Die Frage ist wieder frei.' : 'Antippen oder Leertaste']
            : over && first.person === me
              ? view.scores[place]?.state === 'on'
                ? ['won', 'Richtig!', '']
                : ['wait', 'Aufgelöst', '']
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
                    : double
                      ? alone && isOf(alone, me)
                        ? ['won', 'Du bist dran!', alone.members ? 'Nur euer Team antwortet.' : 'Nur du antwortest.']
                        : ['wait', 'Daily Double', alone ? `Nur ${alone.name} antwortet.` : 'Erst wird gesetzt.']
                      : ['wait', 'Warten', 'Sobald die Frage vorgelesen ist, leuchtet der Knopf.'];
  $('buzzer').dataset.state = state;
  $('buzzer').textContent = label;
  $('buzzText').textContent = text;
  showTime($('buzzTime'), state === 'won' && !over && left > 0 ? left : null, time.seconds());
  showTime($('mirrorTime'), first && view?.scene === 'buzz' ? left : null, time.seconds());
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
$('buzzFull').onclick = () => {
  if (document.fullscreenElement) document.exitFullscreen();
  else document.documentElement.requestFullscreen?.().catch(() => {});
};
addEventListener('keydown', e => {
  if (!line || (e.key !== ' ' && e.key !== 'Enter') || typingIn(e) || e.target.closest?.('a, button:not(#buzzer)'))
    return;
  e.preventDefault();
  if (!e.repeat) press();
});

soundButton($('buzzSound'));
// a browser plays nothing before the page was touched
for (const type of ['pointerup', 'keydown']) addEventListener(type, () => line && wakeSounds());
// the host sees who leaves the page while a question is open
const tellAway = () => line?.send({ t: 'away', away: document.hidden });
document.addEventListener('visibilitychange', tellAway);

export function startBuzzer() {
  room = view = null;
  why = asked = '';
  final = null;
  round = -1;
  time = countdown();
  line = connectBuzzer('player', {
    box: $('buzzWho'),
    state(next, person) {
      if (next.t === 'view') {
        view = next.view;
        return draw();
      }
      if (next.phase === 'open' && next.round !== round) {
        round = next.round;
        freeSince = performance.now() - next.age;
        pressed = false;
      }
      if (next.phase !== 'open') pressed = false;
      loadBuzzes(next.people);
      if (room && room.phase !== 'taken' && next.phase === 'taken' && soundsReady())
        playSound(buzzOf(next.order[0]?.person));
      if (!room) tellAway(); // also after a lost line
      room = next;
      time.hear(next);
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
  clearTimeout(tick);
  line?.close();
  line = null;
}
