export function gameTaler(kind, result) {
  if (kind === 'quiz' || kind === 'cover') {
    const { score } = result;
    if (!Number.isInteger(score) || score < 0 || score > 5) return null;
    return score === 5 ? 25 : score >= 3 ? 12 : 0;
  }
  if (kind === 'wordle' && result.mode === 'daily' && result.won === true) {
    return result.level === 'normal' ? 10 : result.level === 'hard' ? 20 : result.level === 'extreme' ? 35 : null;
  }
  // Score-Duell: 10 pairs
  if (kind === 'duel') {
    const { score } = result;
    if (!Number.isInteger(score) || score < 0 || score > 10) return null;
    return score === 10 ? 25 : score >= 6 ? 12 : 0;
  }
  if (kind === 'synopsis') {
    const { solved, tries } = result;
    if (typeof solved !== 'boolean' || !Number.isInteger(tries) || tries < 1 || tries > 2) return null;
    return !solved ? 0 : tries === 1 ? 20 : 12;
  }
  return null;
}

let roster;
const receiptKey = (kind, { day, level }, person) => `gameReceipt:${kind}:${level || ''}:${day}:${person}`;
const receiptOwner = (kind, { day, level }) => `gameReceiptOwner:${kind}:${level || ''}:${day}`;
export function rewardStatus(kind, result) {
  const amount = gameTaler(kind, result);
  if (!amount) return '';
  try {
    const people = typeof Identity === 'undefined' ? [] : Identity.myPeople();
    const last = localStorage.getItem(receiptOwner(kind, result));
    if (!people.length && last && typeof Identity !== 'undefined' && Identity.canAct(last)) people.push(last);
    for (const person of people) {
      const receipt = localStorage.getItem(receiptKey(kind, result, person));
      if (receipt !== null)
        return Number(receipt) ? `+${Number(receipt)} Taler gutgeschrieben` : 'Taler gutgeschrieben';
    }
  } catch {}
  return `${amount} Taler verfügbar`;
}
async function rewardPeople() {
  roster ||= guckplanTabs()
    .then(tabs => loadPlan(tabFor(tabs, Date.now())))
    .then(plan => plan.people.flatMap(person => (person === 'MaRyo' ? ['Marvin', 'Ryo'] : [person])))
    .catch(() => {
      roster = null;
      return [];
    });
  return roster;
}

export function showGameReward(box, kind, result, knownPeople = []) {
  if (!box) return;
  box.replaceChildren();
  const amount = gameTaler(kind, result);
  box.hidden = !amount;
  if (!amount) return;
  const form = document.createElement('div');
  form.innerHTML =
    '<label hidden>Börsenkonto <select class="pill"></select></label> ' +
    '<button type="button" class="pill"></button> <button type="button" class="pill retry" hidden>Nochmal versuchen</button>' +
    '<span role="status"></span><div class="identity-box"></div>';
  box.append(form);
  const select = form.querySelector('select'),
    claim = form.querySelector('button'),
    retry = form.querySelector('.retry');
  const message = form.querySelector('[role=status]'),
    identity = form.querySelector('.identity-box');
  claim.hidden = true;
  claim.textContent = `+${amount} Taler gutschreiben`;
  // The reward box stays visible when the helper can't be reached: say what failed and offer another try
  const unavailable = (text, auto = false) => {
    message.textContent = text;
    claim.hidden = true;
    retry.hidden = false;
    retry.onclick = () => {
      retry.hidden = true;
      message.textContent = '';
      draw(auto).catch(error => unavailable(failure(error, 'Börsenkonto nicht verfügbar'), auto));
    };
  };
  // notSaved turns passing problems into "try again in a minute"; keep the real error next to it
  const failure = (error, what) => {
    const text = notSaved(error, what);
    const detail = String(error?.message || error);
    return text.includes(detail) ? text : `${text} (${detail})`;
  };
  async function draw(auto = false) {
    if (!form.isConnected) return;
    const api = await votesApi();
    if (!form.isConnected) return;
    if (!api) {
      unavailable('Der Belohnungsdienst ist gerade nicht erreichbar.', auto);
      return;
    }
    retry.hidden = true;
    if (!isMember()) {
      claim.hidden = true;
      Identity.askSignIn(identity, () => draw(auto));
      return;
    }
    await Identity.ready;
    const signedIn = Identity.myPeople();
    const prior = select.value;
    const choices = knownPeople.length ? knownPeople : signedIn.length && auto ? signedIn : await rewardPeople();
    if (!form.isConnected) return;
    const people = [...new Set([...choices, ...signedIn])];
    const confirmed = people.filter(person => Identity.canAct(person));
    const me = signedIn.find(person => people.includes(person)) || (confirmed.length === 1 ? confirmed[0] : null);
    if (!people.length) {
      unavailable('Börsenkonten konnten nicht geladen werden.', auto);
      return;
    }
    select.replaceChildren(...people.map(person => new Option(person, person)));
    if (people.includes(prior)) select.value = prior;
    else if (me) select.value = me;
    select.closest('label').hidden = people.length < 2;
    claim.hidden = false;
    Identity.draw(identity, select.value, () => draw(auto));
    if (auto && me && select.value === me && Identity.canAct(me)) claim.click();
  }
  claim.onclick = async () => {
    if (!select.value) {
      await draw();
      return;
    }
    const person = select.value;
    claim.disabled = select.disabled = true;
    message.textContent = '';
    try {
      const api = await votesApi();
      const response = await fetch(api + '/stocks/earn/' + kind, {
        method: 'POST',
        cache: 'no-store',
        headers: memberHeaders({ 'Content-Type': 'application/json', 'X-Person': person, ...Identity.headers(person) }),
        body: JSON.stringify({ ...result, person })
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok && !(response.status === 409 && /schon gutgeschrieben/.test(data.error || '')))
        throw new Error(data.error || 'Fehler ' + response.status);
      if (response.ok && (!Number.isFinite(data.earned) || data.earned < 0))
        throw new Error('Ungültige Bestätigung der Gutschrift.');
      form.querySelector('label').hidden = claim.hidden = true;
      identity.replaceChildren();
      try {
        localStorage.setItem(receiptKey(kind, result, person), String(response.ok ? data.earned : 0));
        localStorage.setItem(receiptOwner(kind, result), person);
      } catch {}
      window.dispatchEvent(new Event('game-reward-confirmed'));
      message.textContent = response.ok
        ? `+${data.earned} Taler auf dem Börsenkonto von ${person}${data.season ? ` (${data.season})` : ''}.`
        : `Heute schon gutgeschrieben (${person}).`;
    } catch (error) {
      message.textContent = failure(error, 'Nicht gutgeschrieben');
    } finally {
      claim.disabled = select.disabled = false;
    }
  };
  select.onchange = () => {
    message.textContent = '';
    draw();
  };
  draw(true).catch(error => unavailable(failure(error, 'Börsenkonto nicht verfügbar'), true));
}
