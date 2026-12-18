// Tarotkarten (tarot.html): Ryo gives anyone a card of his choice with its own picture (stored on the votes helper,
// /tarot). The picture is made smaller in the browser before it is sent. Everyone else sees nothing to change here.
import { TAROT, RESERVED, peopleOf } from './profil-core.mjs';

const esc = s =>
  String(s ?? '').replace(
    /[&<>"']/g,
    c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]
  );
const ROMAN = [
  '0',
  'I',
  'II',
  'III',
  'IV',
  'V',
  'VI',
  'VII',
  'VIII',
  'IX',
  'X',
  'XI',
  'XII',
  'XIII',
  'XIV',
  'XV',
  'XVI',
  'XVII',
  'XVIII',
  'XIX',
  'XX',
  'XXI'
];
const CARDS = [...TAROT].sort((a, b) => a.no - b.no);
let api = '',
  owner = 'Ryo',
  cards = {};
// the cards built into the site (profil.mjs): shown until a card of one's own replaces them
const BUILT_IN = { Ryo: 'tarot/star-shadow/04.jpg', Marvin: 'tarot/matcha/18.jpg' };

async function request(path, body) {
  const res = await fetch(api + path, {
    method: body ? 'POST' : 'GET',
    cache: 'no-store',
    ...(!body && { signal: AbortSignal.timeout(15000) }),
    headers: memberHeaders({ ...(body && { 'Content-Type': 'application/json', ...Identity.headers(owner) }) }),
    ...(body && { body: JSON.stringify({ person: owner, ...body }) })
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'HTTP ' + res.status);
  return data;
}
// a picture, at most 600 px wide, as compact WebP (supports transparency; falls back to PNG/JPEG)
function shrink(file) {
  return new Promise((resolve, reject) => {
    const img = new Image(),
      url = URL.createObjectURL(file);
    img.onload = () => {
      const w = Math.min(600, img.naturalWidth),
        h = Math.round((img.naturalHeight * w) / img.naturalWidth);
      const canvas = Object.assign(document.createElement('canvas'), { width: w, height: h });
      canvas.getContext('2d').drawImage(img, 0, 0, w, h);
      URL.revokeObjectURL(url);
      const webp = canvas.toDataURL('image/webp', 0.86);
      resolve(
        webp.startsWith('data:image/webp')
          ? webp
          : canvas.toDataURL(file.type === 'image/png' ? 'image/png' : 'image/jpeg', 0.88)
      );
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Das Bild lässt sich nicht lesen.'));
    };
    img.src = url;
  });
}

function row(person) {
  const own = cards[person];
  const li = document.createElement('li');
  li.className = 'tc-row';
  const fixed = !own && RESERVED[person] && TAROT.find(c => c.id === RESERVED[person]);
  li.innerHTML = `<div class="tc-pic">${own ? `<img src="${api}/tarot/image?p=${encodeURIComponent(person)}&v=${encodeURIComponent(own.at)}" alt="" loading="lazy" decoding="async">` : BUILT_IN[person] ? `<img src="${BUILT_IN[person]}" alt="" loading="lazy" decoding="async">` : '<span>aus den Daten</span>'}</div>
    <div class="tc-fields">
      <h2><a href="profil.html?p=${encodeURIComponent(person)}">${esc(person)}</a> <small>${own ? 'eigene Karte' : fixed ? 'fest eingebaut: ' + esc(fixed.name) : 'Karte aus den Daten'}</small></h2>
      <label>Karte<select name="card">${own ? '' : '<option value="" selected disabled>Karte wählen …</option>'}${CARDS.map(c => `<option value="${c.id}"${own?.card === c.id ? ' selected' : ''}>${ROMAN[c.no]} · ${esc(c.name)}</option>`).join('')}</select></label>
      <label>Bild<input type="file" name="image" accept="image/jpeg,image/png,image/webp"></label>
      <label>Quelle <small>(wer es gezeichnet hat)</small><input name="credit" maxlength="120" value="${esc(own?.credit || '')}" placeholder="Art: … · Werk"></label>
      <label>Link <small>(optional)</small><input name="link" maxlength="300" value="${esc(own?.link || '')}" placeholder="https://…"></label>
      <div class="tc-actions"><span class="tc-msg" role="status"></span>${own ? '<button type="button" class="club-button" data-act="remove">Entfernen</button>' : ''}<button type="button" class="club-button club-button-primary" data-act="save">Speichern</button></div>
    </div>`;
  const msg = li.querySelector('.tc-msg'),
    file = li.querySelector('input[type=file]');
  let picked = null,
    saving = false;
  file.addEventListener('change', async () => {
    picked = null;
    if (!file.files[0]) return;
    try {
      picked = await shrink(file.files[0]);
      li.querySelector('.tc-pic').innerHTML = `<img src="${picked}" alt="">`;
      msg.textContent = '';
    } catch (e) {
      msg.textContent = e.message;
    }
  });
  li.addEventListener('click', async e => {
    const act = e.target.closest('button')?.dataset.act;
    if (!act || saving) return;
    if (!Identity.canAct(owner)) {
      msg.textContent = 'Erst oben als ' + owner + ' bestätigen.';
      return;
    }
    if (
      act === 'remove' &&
      !(await askConfirm(
        `Die eigene Karte von ${person} entfernen? Dann bestimmt die Seite sie wieder aus den Daten.`,
        'Entfernen'
      ))
    )
      return;
    const buttons = [...li.querySelectorAll('.tc-actions button')];
    saving = true;
    buttons.forEach(b => {
      b.disabled = true;
    });
    msg.textContent = 'Speichere …';
    try {
      if (act === 'remove') {
        await request('/tarot', { target: person, action: 'remove' });
        delete cards[person];
      } else {
        const get = n => li.querySelector(`[name=${n}]`).value.trim();
        if (!get('card')) {
          msg.textContent = 'Bitte eine Karte wählen.';
          return;
        }
        if (!picked && !own) {
          msg.textContent = 'Bitte ein Bild wählen.';
          return;
        }
        const out = await request('/tarot', {
          target: person,
          card: get('card'),
          credit: get('credit'),
          link: get('link'),
          ...(picked && { image: picked })
        });
        cards[person] = out.card;
      }
      li.replaceWith(row(person));
    } catch (err) {
      msg.textContent = 'Nicht gespeichert: ' + err.message;
    } finally {
      saving = false;
      buttons.forEach(b => {
        b.disabled = false;
      });
    }
  });
  return li;
}

async function start() {
  const [settings] = await Promise.all([config(), Identity.ready]);
  api = (settings.previewVotesUrl || '').replace(/\/$/, '');
  if (!api) {
    $('tcStatus').textContent = 'Der Votes-Helfer ist nicht eingerichtet.';
    return;
  }
  if (!isMember()) {
    Identity.askSignIn($('tcWho'), start);
    $('tcStatus').textContent = '';
    return;
  }
  const planPromise = guckplanTabs()
    .catch(() => [])
    .then(tabs =>
      loadPlan(tabFor(tabs.length ? tabs : [FALLBACK_TAB], Date.now()), false, {
        skipCatalog: true,
        skipColors: true
      }).catch(() => ({ columns: [] }))
    );
  const profilesPromise =
    Identity.profiles ||
    fetch('wrapped-profiles.json')
      .then(r => (r.ok ? r.json() : {}))
      .catch(() => ({}));
  const [plan, profiles, list] = await Promise.all([planPromise, profilesPromise, request('/tarot')]);
  owner = list.owner || owner;
  cards = list.cards || {};
  Identity.draw($('tcWho'), owner, () => start());
  const people = peopleOf(
    (plan.columns || []).filter(c => !c.hidden).map(c => c.name),
    profiles
  );
  for (const p of Object.keys(cards)) if (!people.includes(p)) people.push(p);
  $('tcList').replaceChildren(...people.map(row));
  $('tcStatus').textContent =
    Identity.myPeople().includes(owner) || Identity.canAct(owner)
      ? ''
      : `Nur ${owner} kann hier Karten vergeben (oben bestätigen).`;
}
// W12: a load error in the page's words, with the shared retry
const failed = e => {
  $('tcStatus').textContent = failText(e, 'Die Tarotkarten konnten nicht geladen werden');
  retrySoon($('tcStatus'), () => start().catch(failed));
};
showLoading($('tcStatus'), 'cards');
start().catch(failed);
