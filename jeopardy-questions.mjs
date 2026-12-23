// Jeopardy "Fragen von euch": the page where everyone writes their own secret questions (#fragen), and what the
// host's game loads from the votes helper (/jeopardy/questions).
import { numberOf } from './jeopardy-core.mjs';
import { signedIn } from './jeopardy-buzzer.mjs';

async function call(path, body, signedOut, who = signedIn()) {
  const api = (await config()).previewVotesUrl.replace(/\/$/, '');
  return helperCall(api, '/jeopardy/questions' + path, body, headersAs(who), signedOut);
}

// ---------------------------------------------------------------- the host (only the owner)
const isOwner = async () => {
  await Identity.ready;
  return ownerHere();
};
// who sent how many, never what: { Marvin: 2 }
export const askedBy = async () =>
  (await isOwner()) ? (await call('?person=' + PLAN_OWNER, null, null, PLAN_OWNER)).counts : {};
export const loadAsked = async () => (await call('/board', null, null, PLAN_OWNER)).questions;
// opened, so used up; if this fails the question only comes back another evening
export const askedDone = id => call('/done', { id }, null, PLAN_OWNER).catch(() => {});

// ---------------------------------------------------------------- everyone's own page
const COUNT = 2;
let person = '';
const status = (text, error = false) => {
  $('askStatus').textContent = text;
  $('askStatus').classList.toggle('error', error);
};
const signIn = () => {
  $('askForm').hidden = true;
  $('askWho').replaceChildren();
  Identity.askSignIn($('askWho'), openAsk);
  return 'Bitte erst anmelden.';
};
function field(name, maxLength, rows, value) {
  const label = document.createElement('label'),
    box = Object.assign(document.createElement('textarea'), { name, maxLength, rows, value });
  label.append(name, box);
  return label;
}
function guessBox(checked) {
  const label = Object.assign(document.createElement('label'), { className: 'jeo-check' });
  label.append(
    Object.assign(document.createElement('input'), { type: 'checkbox', checked }),
    ' Schätzfrage ',
    Object.assign(document.createElement('span'), { textContent: '(die Antwort ist nur eine Zahl)' })
  );
  return label;
}
export async function openAsk() {
  $('askForm').hidden = true;
  $('askCounts').textContent = '';
  status('Lädt …');
  await Identity.ready;
  person = signedIn();
  if (!person) return status(signIn());
  $('askWho').replaceChildren();
  try {
    const { mine, counts } = await call('?person=' + encodeURIComponent(person), null, signIn);
    $('askList').replaceChildren(
      ...Array.from({ length: COUNT }, (_, i) => {
        const set = document.createElement('fieldset');
        set.append(
          Object.assign(document.createElement('legend'), { textContent: `Frage ${i + 1}` }),
          field('Frage', 300, 3, mine[i]?.q || ''),
          field('Antwort', 200, 2, mine[i]?.a || ''),
          guessBox(!!mine[i]?.guess)
        );
        return set;
      })
    );
    $('askForm').hidden = false;
    status(`Angemeldet als ${person}.`);
    const others = Object.keys(counts).filter(name => name !== person);
    $('askCounts').textContent = others.length ? `Schon eingereicht haben: ${others.join(', ')}.` : '';
  } catch (e) {
    status(failText(e, 'Nicht geladen'), true);
  }
}
$('askForm').onsubmit = async e => {
  e.preventDefault();
  const questions = [...$('askList').children]
    .map(set => {
      const [q, a] = [...set.querySelectorAll('textarea')].map(t => t.value.trim());
      return { q, a, ...(set.querySelector('input').checked && { guess: true }) };
    })
    .filter(x => x.q || x.a);
  if (questions.some(x => !x.q || !x.a)) return status('Zu jeder Frage gehört eine Antwort.', true);
  if (questions.some(x => x.guess && numberOf(x.a) == null))
    return status('Bei einer Schätzfrage gehört in die Antwort nur eine Zahl, z. B. 24 oder 1.200.', true);
  $('askSave').disabled = true;
  status('Speichert …');
  try {
    const { saved } = await call('', { person, questions }, signIn);
    status(
      saved
        ? `Gespeichert: ${saved === 1 ? 'eine Frage' : saved + ' Fragen'}. Du kannst sie bis zum Spieleabend noch ändern.`
        : 'Gespeichert: keine Frage eingereicht.'
    );
  } catch (err) {
    status(failText(err, 'Nicht gespeichert'), true);
  } finally {
    $('askSave').disabled = false;
  }
};
