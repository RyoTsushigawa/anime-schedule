// Taler-Shop (shop.html): frames, backgrounds, name styles, stickers and an own title for the profile card, paid from the shop
// balance (everything earned by taking part, over all seasons; plus the Tresor of closed Börse seasons). Catalog: shop-core.mjs.
// "Zum Benutzen": an own buzzer sound for Jeopardy, gifts, a day of the bot's status, letters from the "Amt"; the epitaphs are bought in the Museum.
import {
  ITEMS,
  TITLE_MAX,
  RENT,
  EPITAPH,
  GIFT_MESSAGE_MAX,
  LETTER,
  LETTERS,
  itemOf,
  rentDays,
  wornItem
} from './shop-core.mjs';
import { SHARED_COLUMNS, peopleOf } from './profil-core.mjs';
import { SOUND_SECONDS, base64, cutSound, readSound } from './shop-sound.mjs';
import { addSound, playSound } from './game-sounds.mjs';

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

const request = (path, body) => helperCall(api, path, { person, ...body }, Identity.headers(person));
// Tresor items take only what is left in the Tresor
const tooDear = item => (item.vault ? state.vaultLeft || 0 : state.balance) < item.price;
const preview = item =>
  item.kind === 'frame'
    ? `<div class="sh-frame ${item.id}"><i></i></div>`
    : item.kind === 'title'
      ? `<span class="sh-banner">${esc(state.wearing.title || 'Dein Titel')}</span>`
      : item.kind === 'bg'
        ? `<span class="sh-bg ${item.id}"></span>`
        : item.kind === 'sticker'
          ? `<svg class="pf-sticker" viewBox="0 0 64 64" aria-hidden="true"><use href="shop-stickers.svg#${item.id}"/></svg>`
          : `<span class="sh-name ${item.id === 'gradient' ? 'pf-glow' : item.id}">${esc(person || 'Dein Name')}</span>`;

// line icons for what is used instead of worn
const ICONS = {
  sound: 'M4 10v4h4l5 4V6L8 10zM16.5 9a4 4 0 0 1 0 6M19 6.5a8 8 0 0 1 0 11',
  gift: 'M4 11h16v9H4zM3 7h18v4H3zM12 7v13M12 7c-2-5-7-4-5-1 1 1 3 1 5 1zM12 7c2-5 7-4 5-1-1 1-3 1-5 1z',
  rent: 'M4 5h16v11H11l-5 4v-4H4zM8 9h8M8 12h5',
  letter: 'M6 3h9l4 4v14H6zM15 3v4h4M9 11h7M9 14h7M9 17h4',
  epitaph: 'M6 20V10a6 6 0 0 1 12 0v10M3.5 20h17M12 8v6M10 10h4'
};
const dayName = day =>
  new Date(day + 'T12:00:00Z').toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'short' });
const tool = (icon, name, text, action) =>
  `<li class="sh-item"><div class="sh-prev"><svg class="sh-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="${ICONS[icon]}"/></svg></div><b>${name}</b><small>${text}</small>${action}</li>`;
function tools(own) {
  const buzzer = itemOf('buzzer'),
    can = price => (state.balance < price ? ' disabled' : ''),
    price = n => `${coin}${taler(n)}`;
  return `<h2 class="sh-h">Zum Benutzen <small>nicht für die Karte, sondern für euch alle</small></h2><ul class="sh-grid">${[
    tool(
      'sound',
      buzzer.name,
      own('buzzer') && !state.sound ? 'Gehört dir. Noch ist der normale Ton eingestellt.' : esc(buzzer.text),
      own('buzzer')
        ? `<button type="button" class="pill" data-tool="sound">${state.sound ? 'Ton ändern' : 'Ton aussuchen'}</button>`
        : `<button type="button" class="pill sh-buy" data-buy="buzzer"${can(buzzer.price)}>${price(buzzer.price)}</button>`
    ),
    tool(
      'gift',
      'Verschenken',
      'Ein Artikel für jemand anderen, mit Nachricht',
      `<button type="button" class="pill" data-tool="gift"${can(Math.min(...ITEMS.map(i => i.price)))}>Aussuchen</button>`
    ),
    tool(
      'rent',
      'Bocchi mieten',
      'Einen Tag lang steht dein Spruch in Bocchis Status',
      `<button type="button" class="pill sh-buy" data-tool="rent"${state.guest ? ' disabled' : ''}>${price(RENT.price)}</button>`
    ),
    tool(
      'letter',
      'Amtliches Schreiben',
      'Ein Bescheid für jemand anderen, mit deinem Grund. Bei Einspruch richtet eine dritte Person',
      `<button type="button" class="pill sh-buy" data-tool="letter"${can(LETTER.price)}>${price(LETTER.price)}</button>`
    ),
    tool(
      'epitaph',
      'Grabrede',
      `Dein Nachruf auf einem Grab im Anime-Friedhof (${EPITAPH.price} Taler)`,
      '<a class="pill" href="museum.html#friedhof">Zum Friedhof</a>'
    )
  ].join('')}</ul>`;
}
const gifts = () =>
  state.gifts?.length
    ? `<h2 class="sh-h">Geschenke an dich</h2><ul class="sh-gifts">${state.gifts
        .slice(0, 5)
        .map(
          g =>
            `<li><b>${esc(itemOf(g.item)?.name || 'Ein Artikel')}</b> von ${esc(g.from)}${g.text ? `: „${esc(g.text)}“` : ''} <small>${esc(dayName(g.at.slice(0, 10)))}</small></li>`
        )
        .join('')}</ul>`
    : '';

const formOf = l => LETTERS.find(k => k.id === l.kind) || LETTERS[0];
const isParty = l => l.to === person || l.by === person;
const toOpen = l => l.status === 'sent' && l.to === person;
const toJudge = l => l.status === 'appeal' && !isParty(l) && !state.guest;
const VERDICT = { lifted: 'Aufgehoben', upheld: 'Rechtskräftig' };
const standing = l =>
  l.judge
    ? `${VERDICT[l.status]}, geurteilt hat ${l.judge}`
    : { sent: 'Noch ungeöffnet', accepted: 'Eingesehen', appeal: 'Einspruch läuft' }[l.status];
function letters() {
  const all = state.letters || [],
    waiting = all.filter(l => toOpen(l) || toJudge(l)),
    rest = all.filter(l => !waiting.includes(l)).slice(0, 8);
  const mail = l =>
    `<div class="sh-mail"><span>${
      toOpen(l)
        ? `<b>Du hast Post vom Amt.</b> Beantragt von ${esc(l.by)}.`
        : `<b>Ein Fall wartet auf ein Urteil.</b> ${esc(l.to)} wehrt sich gegen ein Schreiben von ${esc(l.by)}.`
    }</span><button type="button" class="pill primary" data-letter="${esc(l.id)}">${toOpen(l) ? 'Öffnen' : 'Richten'}</button></div>`;
  return (
    waiting.map(mail).join('') +
    (rest.length
      ? `<h2 class="sh-h">Amtsblatt <small>Schreiben mit Einspruch sehen alle, die übrigen nur die Beteiligten</small></h2><ul class="sh-gifts sh-gazette">${rest
          .map(
            l =>
              `<li><span><b>${esc(formOf(l).name)}</b> an ${esc(l.to)} von ${esc(l.by)} <small>${esc(standing(l))}</small></span><button type="button" class="pill" data-letter="${esc(l.id)}">Lesen</button></li>`
          )
          .join('')}</ul>`
      : '')
  );
}

function draw(message = '') {
  const own = id => state.owned.includes(id),
    w = state.wearing;
  const card = item => {
    const has = own(item.id),
      worn = wornItem(w, item.kind) === item.id;
    let action;
    if (!has)
      action = `<button type="button" class="pill sh-buy" data-buy="${item.id}"${tooDear(item) ? ' disabled' : ''}>${coin}${taler(item.price)}</button>`;
    else if (item.kind === 'title')
      action = `<form class="sh-title" data-title><input name="t" maxlength="${TITLE_MAX}" value="${esc(w.title || '')}" placeholder="z. B. Isekai-Truck-Fahrer" aria-label="Eigener Titel"><button class="pill" type="submit">Tragen</button></form>`;
    else
      action = `<button type="button" class="pill sh-wear${worn ? ' on' : ''}" data-wear="${item.id}">${worn ? '✓ Getragen' : 'Tragen'}</button>`;
    return `<li class="sh-item${has ? ' owned' : ''}"><div class="sh-prev">${preview(item)}</div><b>${esc(item.name)}</b><small>${esc(item.text)}</small>${action}</li>`;
  };
  const section = (items, head, sub) =>
    `<h2 class="sh-h">${head} <small>${sub}</small></h2><ul class="sh-grid">${items.map(card).join('')}</ul>`;
  const group = (kind, head, sub) =>
    section(
      ITEMS.filter(i => i.kind === kind && !i.vault),
      head,
      sub
    );
  // V47: signed out, the offer shows too; buying waits for the sign-in above
  const top = state.guest
    ? '<p class="sh-msg">Das ist das Angebot. Kaufen und Tragen gehen, sobald du oben angemeldet bist.</p>'
    : `<div class="sh-top"><span class="sh-coin big" aria-hidden="true">T</span><div><b>${taler(state.balance)} Taler</b>
      <small>${esc(person)} · verdient mit Spielen, Guckplan-Stimmen, Troddl, Club und Awards (${taler(state.earned)})${state.vault > 0 ? `, dazu ${taler(state.vault)} aus dem Börsen-Tresor` : ''}, davon ausgegeben ${taler(state.spent)}.${state.vault > 0 ? ` Im Tresor sind noch ${taler(state.vaultLeft)}.` : ''} Die laufende Börse und die Gesamtwertung bleiben davon unberührt.</small></div>
      <a class="pill" href="profil.html?p=${encodeURIComponent(person)}">Zum Profil</a></div>`;
  $('shShop').innerHTML = `${top}
    ${message ? `<p class="sh-msg" role="status">${esc(message)}</p>` : ''}
    ${letters()}
    ${gifts()}
    ${tools(own)}
    ${section(
      ITEMS.filter(i => i.vault),
      'Aus dem Tresor',
      'nur mit Geld, das beim Season-Ende der Börse übrig bleibt'
    )}
    ${group('frame', 'Kartenrahmen', 'um deine Profilkarte; ohne Rahmen bleibt der Holo-Rand')}
    ${group('bg', 'Kartenhintergrund', 'das Innere deiner Profilkarte')}
    ${group('sticker', 'Sticker', 'klebt an deinem Foto')}
    ${group('title', 'Eigener Titel', 'statt eines Titels aus der Liste')}
    ${group('name', 'Name', 'für deinen Namen auf der Karte')}
    <p class="sh-foot">Gekauftes bleibt für immer. Die Preise können sich ändern; was du hast, behältst du.</p>`;
}

// a dialog with a form; submit(form) does the work and returns the line shown afterwards, its error stays in the dialog
function openDialog(title, body, ok, submit) {
  const dlg = document.createElement('dialog');
  dlg.className = 'dlg sh-dlg';
  dlg.setAttribute('aria-label', title);
  dlg.innerHTML = `<form><h2>${title}</h2>${body}<p class="sh-error" role="alert" hidden></p>
    <div class="dlg-row dlg-foot"><button type="submit" class="pill primary">${ok}</button><button type="button" value="cancel" class="pill">Abbrechen</button></div></form>`;
  const form = dlg.querySelector('form'),
    save = dlg.querySelector('[type=submit]'),
    error = dlg.querySelector('.sh-error');
  dlg.fail = e => {
    error.hidden = !e;
    error.textContent = e?.message || '';
  };
  dlg.run = async work => {
    if (save.disabled) return;
    save.disabled = true;
    dlg.fail(null);
    try {
      const done = await work();
      dlg.close();
      draw(done);
    } catch (e) {
      dlg.fail(e);
    } finally {
      save.disabled = false;
    }
  };
  form.onsubmit = e => {
    e.preventDefault();
    dlg.run(() => submit(form));
  };
  dlg.querySelector('[value=cancel]').onclick = () => dlg.close();
  dlg.onclose = () => dlg.remove();
  document.body.append(dlg);
  dlg.showModal();
  return dlg;
}
const post = async (body, path = '/shop') => (state = { ...state, ...(await request(path, body)) });

function openGift() {
  const kinds = {
    buzzer: 'Buzzer',
    frame: 'Rahmen',
    bg: 'Hintergrund',
    sticker: 'Sticker',
    title: 'Titel',
    name: 'Name'
  };
  openDialog(
    'Verschenken',
    `<label>Für wen<select name="to" required><option value="">Bitte wählen</option>${(state.people || [])
      .filter(p => p !== person)
      .map(p => `<option>${esc(p)}</option>`)
      .join('')}</select></label>
    <label>Was<select name="item">${Object.entries(kinds)
      .map(
        ([kind, head]) =>
          `<optgroup label="${head}">${ITEMS.filter(i => i.kind === kind)
            .map(
              i =>
                `<option value="${i.id}"${tooDear(i) ? ' disabled' : ''}>${esc(i.name)} (${taler(i.price)}${i.vault ? ' aus dem Tresor' : ''})</option>`
            )
            .join('')}</optgroup>`
      )
      .join('')}</select></label>
    <label>Nachricht<input name="text" maxlength="${GIFT_MESSAGE_MAX}" placeholder="z. B. Frohe Weihnachten" autocomplete="off"></label>
    <p class="muted">Du zahlst den Preis. Das Geschenk mit deiner Nachricht steht dann im Taler-Shop der Person und in ihrer Glocke.</p>`,
    'Kaufen und verschenken',
    async form => {
      const to = form.to.value,
        item = form.item.value;
      await post({ action: 'gift', to, item, text: form.text.value });
      return `${itemOf(item).name} an ${to} verschenkt.`;
    }
  ).querySelector('select[name=item] option:not([disabled])').selected = true;
}
function openRent() {
  const taken = state.rented || [],
    free = rentDays(berlinIso()).filter(d => !taken.some(r => r.day === d));
  const dlg = openDialog(
    'Bocchi mieten',
    `<label>Tag<select name="day">${free.map(d => `<option value="${d}">${dayName(d)}</option>`).join('')}</select></label>
    <label>Dein Spruch<input name="text" maxlength="${RENT.max}" required autocomplete="off"></label>
    <p class="muted">Der Spruch steht den ganzen Tag vorn in Bocchis Status, dahinter wie immer der nächste Anime.</p>
    ${
      taken.length
        ? `<ul class="sh-gifts">${taken
            .map(
              r =>
                `<li><b>${dayName(r.day)}</b> ${esc(r.person)}: „${esc(r.text)}“${person === state.owner ? ` <button type="button" class="pill" data-day="${r.day}">Entfernen</button>` : ''}</li>`
            )
            .join('')}</ul>`
        : ''
    }`,
    `Für ${RENT.price} Taler mieten`,
    async form => {
      const day = form.day.value;
      await post({ action: 'rent', day, text: form.text.value });
      return `Am ${dayName(day)} gehört Bocchis Status dir.`;
    }
  );
  // the owner takes a saying out again
  dlg.addEventListener('click', e => {
    const day = e.target.closest('[data-day]')?.dataset.day;
    if (day)
      dlg.run(async () => {
        await post({ action: 'rent-clear', day });
        return `${dayName(day)} ist wieder frei, die Taler sind zurück.`;
      });
  });
}
function openNewLetter() {
  openDialog(
    'Amtliches Schreiben',
    `<label>An wen<select name="to" required><option value="">Bitte wählen</option>${(state.people || [])
      .filter(p => p !== person)
      .map(p => `<option>${esc(p)}</option>`)
      .join('')}</select></label>
    <label>Vordruck<select name="kind">${LETTERS.map(k => `<option value="${k.id}">${k.name}</option>`).join('')}</select></label>
    <label>Festgestellt wurde<input name="why" maxlength="${LETTER.max}" required placeholder="z. B. Hat beim Finale geschlafen" autocomplete="off"></label>
    <p class="muted">Die Person findet das Schreiben im Taler-Shop und in ihrer Glocke. Legt sie Einspruch ein, können alle es lesen, und wer zuerst richtet, entscheidet.</p>`,
    `Für ${LETTER.price} Taler zustellen`,
    async form => {
      const to = form.to.value;
      await post({ action: 'letter', to, kind: form.kind.value, why: form.why.value });
      return `Zugestellt. ${to} hat jetzt Post vom Amt.`;
    }
  );
}
function openLetter(id) {
  const l = state.letters.find(x => x.id === id),
    form = formOf(l),
    judging = toJudge(l),
    opening = toOpen(l);
  const answer = async (body, done) => {
    await post({ id, ...body });
    return done;
  };
  const dlg = openDialog(
    opening ? 'Post vom Amt' : judging ? 'Dein Urteil' : 'Amtsblatt',
    `<div class="sh-paper"><small>Taler-Shop, Amt für Zwischenmenschliches</small><h3>${esc(form.name)}</h3>
      <p>Guten Tag ${esc(l.to)},</p><p>${esc(form.intro)}</p><p><b>„${esc(l.why)}“</b></p><p>${esc(form.end)}</p>
      <p>Im Auftrag von ${esc(l.by)}</p><span class="sh-stamp">${VERDICT[l.status] || 'Amtlich'}</span></div>
    ${judging ? `<p class="muted">${esc(l.to)} hat Einspruch eingelegt. Dein Urteil ist endgültig, auch wenn es keinen Sinn ergibt.</p>` : opening ? '' : `<p class="muted">${esc(standing(l))}.</p>`}
    ${person === state.owner && !opening && !judging ? '<div class="dlg-row"><button type="button" class="pill" data-clear>Entfernen, Taler zurück</button></div>' : ''}`,
    opening ? 'Einspruch einlegen' : judging ? 'Einspruch stattgeben' : 'OK',
    () =>
      opening
        ? answer(
            { action: 'letter-appeal' },
            'Einspruch eingelegt. Jetzt muss jemand richten, der nicht beteiligt ist.'
          )
        : judging
          ? answer({ action: 'letter-judge', lift: true }, `${l.to} ist unschuldig. ${l.by} soll sich schämen.`)
          : ''
  );
  const second = dlg.querySelector('[value=cancel]');
  if (!opening && !judging) second.remove();
  else {
    second.textContent = opening ? 'Einsehen' : 'Bescheid bestätigen';
    second.onclick = () =>
      dlg.run(() =>
        opening
          ? answer({ action: 'letter-accept' }, 'Eingesehen. Das Amt ist verunsichert, das kommt sonst nie vor.')
          : answer({ action: 'letter-judge', lift: false }, `Der Bescheid gegen ${l.to} ist rechtskräftig.`)
      );
  }
  const clear = dlg.querySelector('[data-clear]');
  if (clear)
    clear.onclick = () => dlg.run(() => answer({ action: 'letter-clear' }, `Entfernt. ${l.by} hat die Taler zurück.`));
}
function openSound() {
  let sound = null;
  const dlg = openDialog(
      'Dein Buzzer-Ton',
      `<label>Tondatei<input type="file" name="file" accept="audio/*,video/mp4"></label>
    <label class="sh-from" hidden>Ab Sekunde<input type="range" name="from" min="0" step="0.1" value="0"><output>0,0</output></label>
    <p class="muted">Gespielt werden höchstens ${SOUND_SECONDS} Sekunden ab der gewählten Stelle, für alle im Spiel. Die Lautstärke wird angeglichen.</p>
    <div class="dlg-row"><button type="button" class="pill" data-play>Anhören</button>${state.sound ? '<button type="button" class="pill" data-usual>Wieder der normale Ton</button>' : ''}</div>`,
      'Speichern',
      async form => {
        if (!sound) throw new Error('Erst eine Datei wählen.');
        await post({ wav: base64(await cutSound(sound, Number(form.from.value))) }, '/shop/sound');
        return 'Dein Ton ist gespeichert.';
      }
    ),
    form = dlg.querySelector('form');
  form.file.onchange = async () => {
    dlg.fail(null);
    sound = null;
    try {
      if (form.file.files[0]) sound = await readSound(form.file.files[0]);
    } catch (e) {
      dlg.fail(e);
    }
    form.from.value = 0;
    form.from.max = sound ? Math.max(0, sound.duration - 0.5).toFixed(1) : 0;
    dlg.querySelector('.sh-from').hidden = !sound;
    form.from.oninput();
  };
  form.from.oninput = () =>
    (dlg.querySelector('output').textContent = Number(form.from.value).toFixed(1).replace('.', ','));
  let stop = () => {};
  dlg.querySelector('[data-play]').onclick = async () => {
    stop();
    dlg.fail(null);
    try {
      if (sound) await addSound('own', (await cutSound(sound, Number(form.from.value))).buffer);
      else if (state.sound) {
        const res = await fetch(api + '/shop/sound?person=' + encodeURIComponent(person), {
          headers: headersAs(person)
        });
        if (!res.ok) throw new Error('Der gespeicherte Ton lädt gerade nicht.');
        await addSound('own', await res.arrayBuffer());
      } else throw new Error('Erst eine Datei wählen.');
      stop = playSound('own', true);
    } catch (e) {
      dlg.fail(e);
    }
  };
  dlg.addEventListener('close', () => stop());
  const usual = dlg.querySelector('[data-usual]');
  if (usual)
    usual.onclick = () =>
      dlg.run(async () => {
        await post({ wav: null }, '/shop/sound');
        return 'Beim Buzzern kommt wieder der normale Ton.';
      });
}

let busy = false;
// false after asking for the sign-in
function mayAct() {
  if (Identity.canAct(person)) return true;
  Identity.draw($('shWho'), person, () => start());
  draw('Erst oben bestätigen, dass du ' + person + ' bist.');
  return false;
}
async function act(body, done) {
  if (busy || !mayAct()) return;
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
    wear = e.target.closest('[data-wear]'),
    use = e.target.closest('[data-tool]')?.dataset.tool,
    letter = e.target.closest('[data-letter]')?.dataset.letter;
  if (use && !busy && mayAct()) ({ gift: openGift, rent: openRent, sound: openSound, letter: openNewLetter })[use]();
  if (letter && !busy && mayAct()) openLetter(letter);
  if (buy && !busy) {
    const item = ITEMS.find(i => i.id === buy.dataset.buy);
    if (await askConfirm(`${item.name} für ${taler(item.price)} Taler kaufen?`, 'Kaufen'))
      act(
        { action: 'buy', item: item.id },
        `${item.name} gekauft.${item.id === 'buzzer' ? ' Jetzt noch einen Ton aussuchen.' : ''}`
      );
  }
  if (wear && !busy) {
    const item = ITEMS.find(i => i.id === wear.dataset.wear),
      on = wear.classList.contains('on');
    act({ action: 'wear', [item.kind]: on ? null : item.id }, on ? 'Abgelegt.' : 'Wird jetzt getragen.');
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
  // signed in as this person, the messages on their gifts come along
  const mine = Identity.canAct(person);
  state = await helperCall(
    api,
    `/shop?person=${encodeURIComponent(person)}${mine ? '&own=1' : ''}`,
    null,
    mine ? Identity.headers(person) : {}
  );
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
