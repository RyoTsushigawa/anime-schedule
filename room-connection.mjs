// The connection to a room of the votes helper: the Jeopardy buzzer (workers/season-votes/buzzer.js) and Wrapped's
// Publikumswette (bets.js). It signs in, comes back by itself after a lost line and hands on each new state.

export const signedIn = () => {
  const mine = Identity.myPeople();
  // several logins in one browser: the person chosen on the Plan
  return ownPersonIn(mine) || mine[0] || memberLogin()?.['X-Person'] || '';
};

// role 'host' or 'player'. box: where the sign-in goes. state(room): each new state; lost(why): not connected (why: a
// reason that needs the person, '' while it tries again by itself).
export function connectBuzzer(role, { box, state, lost, path = '/buzzer' }) {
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
    const mine = (ws = new WebSocket(api.replace(/^http/, 'ws') + path));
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
