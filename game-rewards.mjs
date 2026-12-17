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
    '<button type="button" class="pill"></button><span role="status"></span><div class="identity-box"></div>';
  box.append(form);
  const select = form.querySelector('select'),
    claim = form.querySelector('button');
  const message = form.querySelector('[role=status]'),
    identity = form.querySelector('.identity-box');
  claim.hidden = true;
  claim.textContent = `+${amount} Taler gutschreiben`;
  async function draw(auto = false) {
    if (!form.isConnected) return;
    const api = await votesApi();
    if (!form.isConnected) return;
    if (!api) {
      box.hidden = true;
      return;
    }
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
    const me = signedIn.find(person => people.includes(person));
    if (!people.length) {
      message.textContent = 'Börsenkonten konnten nicht geladen werden.';
      return;
    }
    select.replaceChildren(...people.map(person => new Option(person, person)));
    if (people.includes(prior)) select.value = prior;
    else if (me) select.value = me;
    select.closest('label').hidden = people.length < 2;
    claim.hidden = false;
    Identity.draw(identity, select.value, () => draw());
    if (auto && me && Identity.canAct(me)) claim.click();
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
        headers: memberHeaders({ 'Content-Type': 'application/json', ...Identity.headers(person) }),
        body: JSON.stringify({ ...result, person })
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok && !(response.status === 409 && /schon gutgeschrieben/.test(data.error || '')))
        throw new Error(data.error || 'Fehler ' + response.status);
      form.querySelector('label').hidden = claim.hidden = true;
      identity.replaceChildren();
      try {
        localStorage.setItem(receiptKey(kind, result, person), String(response.ok ? data.earned : 0));
        localStorage.setItem(receiptOwner(kind, result), person);
      } catch {}
      window.dispatchEvent(new Event('game-reward-confirmed'));
      message.textContent = response.ok
        ? `+${data.earned} Taler auf dem Börsenkonto von ${person}.`
        : `Heute schon gutgeschrieben (${person}).`;
    } catch (error) {
      message.textContent = notSaved(error, 'Nicht gutgeschrieben');
    } finally {
      claim.disabled = select.disabled = false;
    }
  };
  select.onchange = () => {
    message.textContent = '';
    draw();
  };
  draw(true).catch(error => {
    message.textContent = notSaved(error, 'Börsenkonto nicht verfügbar');
  });
}
