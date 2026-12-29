// Strichliste (strichliste.html): what the group counts together, the same list as the bot's /strich. Stored by the votes
// helper (workers/season-votes, /strichliste). Everyone adds entries and strokes, only the owner removes a whole entry.
let api = '',
  data = null,
  busy = false,
  loadedAt = 0;
const thisYear = () => berlinIso().slice(0, 4);
const count = n => `${n} ${n === 1 ? 'Strich' : 'Striche'}`;
const typed = () => $('tallySearch').value.replace(/\s+/g, ' ').trim();
const me = () => $('tallyMe').value;

// who can act from this browser: every login here, else the name with a saved PIN
function people() {
  const mine = Identity.myPeople();
  if (mine.length) return mine;
  try {
    return Object.keys(localStorage)
      .filter(k => k.startsWith('personPin:'))
      .map(k => k.slice(10));
  } catch {
    return [];
  }
}
function options(select, list) {
  const before = select.value;
  select.innerHTML = String(html`${list.map(([value, text]) => html`<option value="${value}">${text}</option>`)}`);
  if (list.some(([value]) => value === before)) select.value = before;
}
const call = (body, person) =>
  helperCall(api, '/strichliste', body, person ? Identity.headers(person) : {}, () => {
    Identity.askSignIn($('tallyIdentity'), load);
    return 'Nicht angemeldet: oben anmelden.';
  });

// strokes in bundles of five, the fifth across; the number stands beside them, so fifty are enough
function marks(n) {
  const lines = ['M3 2v14', 'M9 2v14', 'M15 2v14', 'M21 2v14', 'M1 14L23 4'];
  let out = '';
  for (let left = Math.min(n, 50); left > 0; left -= 5)
    out += `<svg viewBox="0 0 24 18" width="24" height="18"><path d="${lines.slice(0, left).join('')}"/></svg>`;
  return out;
}

function draw() {
  if (!data) return;
  const year = $('tallyYear').value,
    by = $('tallyBy').value,
    now = !year || year === thisYear(),
    search = typed().toLowerCase();
  const rows = data.items
    .map(x => ({
      name: x.name,
      strokes: x.strokes.filter(s => (!year || s.day.startsWith(year + '-')) && (!by || s.by === by))
    }))
    // an entry without a stroke this year can still be counted
    .filter(x => (x.strokes.length || (now && !by)) && x.name.toLowerCase().includes(search))
    .map(x => ({ ...x, last: x.strokes.reduce((day, s) => (s.day > day ? s.day : day), '') }));
  const byName = (a, b) => a.name.localeCompare(b.name, 'de'),
    byCount = (a, b) => b.strokes.length - a.strokes.length;
  rows.sort(
    {
      name: byName,
      new: (a, b) => b.last.localeCompare(a.last) || byCount(a, b) || byName(a, b),
      count: (a, b) => byCount(a, b) || byName(a, b)
    }[$('tallySort').value]
  );
  const line = x => {
    if (!x.strokes.length) return 'Dieses Jahr noch kein Strich';
    const who = new Map();
    for (const s of x.strokes) who.set(s.by, (who.get(s.by) || 0) + 1);
    const names = [...who].sort((a, b) => b[1] - a[1]).map(([name, n]) => `${name} ${n}`);
    return `${names.join(', ')} · zuletzt ${germanDate(new Date(x.last + 'T12:00:00'))}`;
  };
  $('tallyList').innerHTML = rows
    .map(
      x => `<li class="tally-item" data-name="${esc(x.name)}"><span class="tally-count">${x.strokes.length}</span>
<span class="tally-text"><b>${esc(x.name)}</b><span class="tally-marks" aria-hidden="true">${marks(x.strokes.length)}</span><small>${esc(line(x))}</small></span>
<span class="tally-actions">${now ? `<button type="button" class="pill" data-op="add" aria-label="Strich für ${esc(x.name)}"${busy ? ' disabled' : ''}>+ Strich</button>` : ''}${
        me() === data.owner
          ? `<button type="button" class="pill" data-op="remove" aria-label="${esc(x.name)} löschen"${busy ? ' disabled' : ''}>Löschen</button>`
          : ''
      }</span></li>`
    )
    .join('');
  if (!rows.length)
    $('tallyList').innerHTML = `<li class="tally-none">${
      search
        ? 'Nichts gefunden. Mit „Neu anlegen“ kommt es auf die Liste.'
        : data.items.length
          ? 'Keine Striche in dieser Auswahl.'
          : 'Noch kein Strich. Tipp oben ein, was ihr zählen wollt.'
    }</li>`;
  $('tallyNew').disabled = busy || !search || data.items.some(x => x.name.toLowerCase() === search);
}

function show(answer) {
  data = answer;
  loadedAt = Date.now();
  const all = data.items.flatMap(x => x.strokes),
    years = [...new Set([thisYear(), ...all.map(s => s.day.slice(0, 4))])].sort().reverse();
  const first = !$('tallyYear').options.length;
  options($('tallyYear'), [...years.map(y => [y, y]), ['', 'Alle Jahre']]);
  if (first) $('tallyYear').value = thisYear();
  options($('tallyBy'), [
    ['', 'Allen'],
    ...[...new Set(all.map(s => s.by))].sort((a, b) => a.localeCompare(b, 'de')).map(p => [p, p])
  ]);
  $('tallyForm').hidden = $('tallyFilters').hidden = false;
  draw();
}

async function act(body, done) {
  if (busy) return;
  const person = me(),
    row = document.activeElement?.closest('.tally-item')?.dataset.name;
  busy = true;
  draw();
  try {
    const answer = await call({ ...body, person }, person);
    if (body.op === 'add') $('tallySearch').value = '';
    show(answer);
    $('tallyStatus').textContent = done(answer);
    if (body.op === 'add') {
      const undo = Object.assign(document.createElement('button'), {
        type: 'button',
        className: 'pill',
        textContent: '↩ Rückgängig'
      });
      undo.onclick = () => act({ op: 'undo', id: answer.id }, a => `Strich für „${a.name}“ zurückgenommen.`);
      $('tallyStatus').append(undo);
    }
  } catch (e) {
    $('tallyStatus').textContent = 'Nicht gespeichert: ' + e.message;
  } finally {
    busy = false;
    draw();
    // the rows are new: the keyboard stays on the one it was on
    if (row)
      [...document.querySelectorAll('.tally-item')]
        .find(li => li.dataset.name === row)
        ?.querySelector('[data-op=add]')
        ?.focus({ preventScroll: true });
  }
}
const add = was =>
  act({ op: 'add', was }, a => {
    const item = a.items.find(x => x.name === a.name);
    return `„${a.name}“: ${count(item.strokes.filter(s => s.day.startsWith(thisYear() + '-')).length)} in diesem Jahr.`;
  });

async function load() {
  try {
    api ||= (await config()).previewVotesUrl.replace(/\/$/, '');
    await Identity.ready;
    const mine = people();
    options(
      $('tallyMe'),
      mine.map(p => [p, p])
    );
    $('tallyMeBox').hidden = mine.length < 2;
    if (!mine.length) {
      $('tallyStatus').textContent = '';
      return Identity.askSignIn($('tallyIdentity'), load);
    }
    $('tallyIdentity').replaceChildren();
    $('tallyIdentity').className = '';
    const answer = await call(null, me());
    $('tallyStatus').textContent = '';
    show(answer);
  } catch (e) {
    $('tallyStatus').textContent = failText(e, 'Strichliste nicht geladen');
    retrySoon($('tallyStatus'), load);
  }
}

$('tallyList').onclick = async e => {
  const button = e.target.closest('[data-op]');
  if (!button) return;
  const { name } = button.closest('.tally-item').dataset;
  if (button.dataset.op === 'add') return add(name);
  if (
    await askConfirm(
      `„${name}“ mit allen Strichen von der Liste nehmen? Nur du kannst es zurückholen: Leg es dann einfach neu an.`,
      'Löschen'
    )
  )
    act({ op: 'remove', was: name }, a => `„${a.name}“ wird nicht mehr gezählt.`);
};
$('tallyForm').onsubmit = e => {
  e.preventDefault();
  if (!$('tallyNew').disabled) add(typed());
};
$('tallySearch').oninput = draw;
for (const id of ['tallyMe', 'tallyYear', 'tallyBy', 'tallySort']) $(id).onchange = draw;
// strokes made in Discord meanwhile: asked again when you come back to the tab, five minutes later at the earliest
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && data && !busy && Date.now() - loadedAt > 5 * 60000) load();
});
load();
