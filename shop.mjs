// Taler-Shop (shop.html): frames, an own title and a name in a gradient for the profile card, paid from the shop
// balance (everything earned by taking part, over all seasons; the Börse stays apart). Catalog: shop-core.mjs.
import { ITEMS, TITLE_MAX } from './shop-core.mjs';
import { SHARED_COLUMNS, peopleOf } from './profil-core.mjs';

const esc = s =>
  String(s ?? '').replace(
    /[&<>"']/g,
    c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]
  );
const taler = n => Math.floor(n).toLocaleString('de-DE');
const coin = '<span class="sh-coin" aria-hidden="true">T</span>';
let api = '',
  person = '',
  state = null;

async function request(path, body) {
  const res = await fetch(api + path, {
    method: body ? 'POST' : 'GET',
    cache: 'no-store',
    ...(!body && { signal: AbortSignal.timeout(15000) }),
    headers: memberHeaders({ ...(body && { 'Content-Type': 'application/json', ...Identity.headers(person) }) }),
    ...(body && { body: JSON.stringify({ person, ...body }) })
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'HTTP ' + res.status);
  return data;
}
const preview = item =>
  item.kind === 'frame'
    ? `<div class="sh-frame ${item.id}"><i></i></div>`
    : item.kind === 'title'
      ? `<span class="sh-banner">${esc(state.wearing.title || 'Dein Titel')}</span>`
      : `<span class="sh-glow">${esc(person || 'Dein Name')}</span>`;

function draw(message = '') {
  const own = id => state.owned.includes(id),
    w = state.wearing;
  const card = item => {
    const has = own(item.id),
      worn = item.kind === 'frame' ? w.frame === item.id : item.kind === 'name' ? w.gradient : !!w.title;
    let action;
    if (!has)
      action = `<button type="button" class="pill sh-buy" data-buy="${item.id}"${state.balance < item.price ? ' disabled' : ''}>${coin}${taler(item.price)}</button>`;
    else if (item.kind === 'title')
      action = `<form class="sh-title" data-title><input name="t" maxlength="${TITLE_MAX}" value="${esc(w.title || '')}" placeholder="z. B. Isekai-Truck-Fahrer" aria-label="Eigener Titel"><button class="pill" type="submit">Tragen</button></form>`;
    else
      action = `<button type="button" class="pill sh-wear${worn ? ' on' : ''}" data-wear="${item.id}">${worn ? '✓ Getragen' : 'Tragen'}</button>`;
    return `<li class="sh-item${has ? ' owned' : ''}"><div class="sh-prev">${preview(item)}</div><b>${esc(item.name)}</b><small>${esc(item.text)}</small>${action}</li>`;
  };
  const group = (kind, head, sub) =>
    `<h2 class="sh-h">${head} <small>${sub}</small></h2><ul class="sh-grid">${ITEMS.filter(i => i.kind === kind)
      .map(card)
      .join('')}</ul>`;
  // V47: signed out, the offer shows too; buying waits for the sign-in above
  const top = state.guest
    ? '<p class="sh-msg">Das ist das Angebot. Kaufen und Tragen gehen, sobald du oben angemeldet bist.</p>'
    : `<div class="sh-top"><span class="sh-coin big" aria-hidden="true">T</span><div><b>${taler(state.balance)} Taler</b>
      <small>${esc(person)} · verdient mit Spielen, Guckplan-Stimmen, Troddl, Club und Awards (${taler(state.earned)}), davon ausgegeben ${taler(state.spent)}. Die Börse bleibt davon unberührt.</small></div>
      <a class="pill" href="profil.html?p=${encodeURIComponent(person)}">Zum Profil</a></div>`;
  $('shShop').innerHTML = `${top}
    ${message ? `<p class="sh-msg" role="status">${esc(message)}</p>` : ''}
    ${group('frame', 'Kartenrahmen', 'um deine Profilkarte; ohne Rahmen bleibt der Holo-Rand')}
    ${group('title', 'Eigener Titel', 'statt eines Titels aus der Liste')}
    ${group('name', 'Name', 'für deinen Namen auf der Karte')}
    <p class="sh-foot">Gekauftes bleibt für immer. Die Preise können sich ändern; was du hast, behältst du.</p>`;
}

let busy = false;
async function act(body, done) {
  if (busy) return;
  if (!Identity.canAct(person)) {
    Identity.draw($('shWho'), person, () => start());
    draw('Erst oben bestätigen, dass du ' + person + ' bist.');
    return;
  }
  busy = true;
  for (const b of $('shShop').querySelectorAll('button')) b.disabled = true;
  try {
    state = { ...state, ...(await request('/shop', body)) };
    draw(done);
  } catch (e) {
    draw('Nicht geklappt: ' + e.message);
  } finally {
    busy = false;
  }
}
document.addEventListener('click', async e => {
  const buy = e.target.closest('[data-buy]'),
    wear = e.target.closest('[data-wear]');
  if (buy && !busy) {
    const item = ITEMS.find(i => i.id === buy.dataset.buy);
    if (await askConfirm(`${item.name} für ${taler(item.price)} Taler kaufen?`, 'Kaufen'))
      act({ action: 'buy', item: item.id }, `${item.name} gekauft.`);
  }
  if (wear && !busy) {
    const item = ITEMS.find(i => i.id === wear.dataset.wear),
      on = wear.classList.contains('on');
    act(
      item.kind === 'frame' ? { action: 'wear', frame: on ? null : item.id } : { action: 'wear', gradient: !on },
      on ? 'Abgelegt.' : 'Wird jetzt getragen.'
    );
  }
});
document.addEventListener('submit', e => {
  if (!e.target.matches('[data-title]')) return;
  e.preventDefault();
  act({ action: 'wear', title: e.target.t.value.trim() || null }, 'Titel gespeichert.');
});

async function start() {
  const urlPerson = new URLSearchParams(location.search).get('p') || '';
  const hasCode = isMember();
  const [settings] = await Promise.all([config(), Identity.ready]);
  api = (settings.previewVotesUrl || '').replace(/\/$/, '');
  if (!api) {
    $('shStatus').textContent = 'Der Votes-Helfer ist nicht eingerichtet.';
    return;
  }
  if (!hasCode && !isMember()) {
    Identity.askSignIn($('shWho'), start);
    $('shStatus').textContent = '';
    state = { guest: true, owned: [], wearing: {}, balance: 0, earned: 0, spent: 0 };
    draw();
    return;
  }
  let own = '';
  try {
    own = localStorage.getItem('ownPerson') || '';
  } catch {}
  person = urlPerson || Identity.myPeople()[0] || (SHARED_COLUMNS[own] ? '' : own);
  if (!person) {
    const profiles = Identity.profiles
      ? await Identity.profiles
      : await fetch('wrapped-profiles.json')
          .then(r => (r.ok ? r.json() : {}))
          .catch(() => ({}));
    const people = peopleOf(Object.keys(profiles), profiles);
    // W6/W16: the same name pills as on Profile, with a line that says what they are for
    $('shStatus').innerHTML =
      'Für wen kaufst du ein?<nav class="person-pills" aria-label="Person">' +
      people.map(p => `<a href="shop.html?p=${encodeURIComponent(p)}">${esc(p)}</a>`).join('') +
      '</nav>';
    return;
  }
  const back = document.querySelector('header .tool-back');
  if (back) back.href = 'profil.html?p=' + encodeURIComponent(person);
  state = await request('/shop?person=' + encodeURIComponent(person));
  if (!Identity.canAct(person)) Identity.draw($('shWho'), person, () => start());
  $('shStatus').textContent = '';
  draw();
}
// W12: a load error in the page's words, with the shared retry
const failed = e => {
  $('shStatus').textContent = failText(e, 'Der Taler-Shop konnte nicht geladen werden');
  retrySoon($('shStatus'), () => start().catch(failed));
};
showLoading($('shStatus'), 'tiles');
start().catch(failed);
