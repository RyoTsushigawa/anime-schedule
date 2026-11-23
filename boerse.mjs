// Anime-Börse (boerse.html): play money for the season's real anime, traded the whole season at the day's close.
// Prices: boerse-prices.json (tools/boerse-prices.mjs, daily). Accounts and trades: the votes helper
// (workers/season-votes, /stocks). Rules: boerse-core.mjs.
import { CASH, FEE, PRICE, OPEN_HOUR, CLOSE_HOUR, tradingWindow, berlinDay, marketOpen, latestPrices, pendingSum, accountValue, entryPrices } from './boerse-core.mjs';

const BALLOT_PEOPLE = { MaRyo: ['Marvin', 'Ryo'] };
const voters = names => names.flatMap(name => BALLOT_PEOPLE[name] || [name]);
const LIST_TOP = 10;
let showAll = false;
let voteApi = '', tabs = [], titles = [], people = [], state = null, priced = { days: [], shows: {} }, prices = new Map(), request = 0, personRequest = 0;
const seasonName = () => $('stockSeason').selectedOptions[0]?.textContent || '';
const day = v => new Date(typeof v === 'string' ? v + 'T12:00:00' : v).toLocaleDateString('de-DE', { day: 'numeric', month: 'short' });
const taler = n => (Math.round(n * 100) / 100).toLocaleString('de-DE', { maximumFractionDigits: 2 });
const pct = n => (n > 0 ? '+' : '') + n.toLocaleString('de-DE', { maximumFractionDigits: 1 }) + ' %';
const cls = n => n > 0 ? 'up' : n < 0 ? 'down' : '';

// only for yourself: your AniList login or your PIN goes along (identity.js)
async function call(path, body, person = '') {
  const code = savedGroupCode();
  const res = await fetch(voteApi + path, { method: body ? 'POST' : 'GET', cache: 'no-store',
    headers: { ...(code && { 'X-Group-Code': code }), ...(person && Identity.headers(person)), ...(body && { 'Content-Type': 'application/json' }) }, ...(body && { body: JSON.stringify(body) }) });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && /Gruppencode/.test(data.error || '')) { Identity.askGroupCode($('stockIdentity'), () => loadSeason()); throw new Error('Gruppencode fehlt: oben einmal eingeben.'); }
  if (!res.ok) throw new Error(data.error || 'Fehler ' + res.status);
  return data;
}

// a line chart as SVG (the area under it), with the dates and the low and high underneath as text
export function chart(values, { width = 600, height = 170, labels = [], spark = false } = {}) {
  if (!values.length) return '<p class="boerse-hint">Noch keine Kurse.</p>';
  const v = values.length === 1 ? [values[0], values[0]] : values;
  const min = Math.min(...v), max = Math.max(...v), pad = spark ? 2 : 6, span = max - min || 1;
  const x = i => pad + i * (width - 2 * pad) / (v.length - 1), y = n => height - pad - (n - min) * (height - 2 * pad) / span;
  const line = v.map((n, i) => `${x(i).toFixed(1)},${y(n).toFixed(1)}`).join(' ');
  const trend = cls(v[v.length - 1] - v[0]) || 'flat';
  const svg = `<svg class="boerse-svg ${trend}${spark ? ' spark' : ''}" viewBox="0 0 ${width} ${height}" preserveAspectRatio="none" role="img" aria-label="Verlauf von ${taler(v[0])} auf ${taler(v[v.length - 1])}">
    <polygon points="${x(0)},${height} ${line} ${x(v.length - 1)},${height}" class="area"/><polyline points="${line}" class="line"/></svg>`;
  if (spark) return svg;
  return svg + `<div class="boerse-axis"><span>${esc(labels[0] || '')}</span><span>Tief ${taler(min)} · Hoch ${taler(max)}</span><span>${esc(labels[labels.length - 1] || '')}</span></div>`;
}
// the portfolio's value day by day: trades replayed against each day's close
function valueHistory(account) {
  const trades = account?.trades || [];
  return priced.days.map((d, i) => {
    let cash = CASH; const held = {};
    for (const t of trades) if (t.day <= d) { cash += -t.qty * t.price - t.fee; held[t.title] = (held[t.title] || 0) + t.qty; }
    for (const p of account?.payouts || []) if (p.day <= d) cash += p.amount;
    return cash + Object.entries(held).reduce((n, [title, c]) => n + c * (priced.shows[title]?.closes?.[i] ?? PRICE), 0);
  });
}
const change = title => { const c = priced.shows[title]?.closes || []; return c.length > 1 ? (c[c.length - 1] / c[c.length - 2] - 1) * 100 : 0; };
const haltedToday = title => priced.shows[title]?.halted === berlinDay();

function draw() {
  // the season's dates and the opening hours (8–24) decide, also when the helper can't be reached
  const win = tradingWindow(seasonName()), running = win && (state ? state.open : win.open), hours = marketOpen();
  const open = !!state?.open && !!state?.account && hours, ordering = !!state?.open && !!state?.account;
  const close = priced.days.length ? ' · Schlusskurs vom ' + day(priced.days[priced.days.length - 1]) : '';
  $('stockWindow').textContent = !win ? '' : !running ? (Date.now() < win.from ? `Handel öffnet am ${day(win.from)}` : 'Die Season ist vorbei · Endstand')
    : hours ? `Börse geöffnet bis ${CLOSE_HOUR}:00${close}` : `Börse geschlossen · öffnet um ${OPEN_HOUR}:00${close}`;
  const a = state?.account || { cash: CASH, pending: [], holdings: {}, trades: [] };
  const value = accountValue(a, prices);
  $('stockWallet').hidden = !state?.account;
  $('stockCash').textContent = taler(a.cash ?? CASH);
  $('stockPending').textContent = taler(pendingSum(a));
  $('stockValue').textContent = taler(value);
  $('stockGain').textContent = (value >= CASH ? '+' : '') + taler(value - CASH);
  $('stockGain').className = cls(value - CASH);
  // the depot's value from the close before the first trade on; shown once there are two days to compare
  const firstTrade = (a.trades || []).map(t => t.day).sort()[0];
  const from = firstTrade ? priced.days.findIndex(d => d >= firstTrade) : -1, start = Math.max(0, from - 1);
  const history = valueHistory(a).slice(start);
  $('stockChartBox').hidden = from < 0 || history.length < 2;
  if (!$('stockChartBox').hidden) $('stockChart').innerHTML = chart(history, { labels: priced.days.slice(start).map(day) });
  const holdings = a.holdings || {};
  const entriesByTitle = entryPrices(holdings, a.trades || []);
  const sorted = [...titles].sort((x, y) => Math.abs(holdings[y] || 0) - Math.abs(holdings[x] || 0) || (prices.get(y) ?? PRICE) - (prices.get(x) ?? PRICE) || x.localeCompare(y, 'de'));
  // a shorter list: what you hold or have an order on, then the 10 most valuable; the rest behind "Alle … zeigen",
  // and the search finds any show
  const q = $('stockSearch').value.trim().toLocaleLowerCase('de');
  const mine = t => holdings[t] || (a.orders || []).some(o => o.title === t);
  const listed = q ? sorted.filter(t => t.toLocaleLowerCase('de').includes(q)) : showAll ? sorted : [...sorted.filter(mine), ...sorted.filter(t => !mine(t)).slice(0, LIST_TOP)];
  $('stockMore').hidden = !!q || sorted.length <= LIST_TOP + sorted.filter(mine).length;
  $('stockMore').textContent = showAll ? 'Weniger zeigen' : `Alle ${sorted.length} Kurse zeigen`;
  $('stockSearch').hidden = sorted.length <= LIST_TOP;
  $('stockList').innerHTML = listed.map(title => {
    const s = priced.shows[title] || {}, price = prices.get(title) ?? PRICE, have = holdings[title] || 0, ch = change(title), halt = haltedToday(title);
    const entry = entriesByTitle.get(title);
    const gain = entry == null ? null : Math.round((price - entry) * have * 100) / 100;
    const gainPct = entry > 0 ? Math.round(gain / (entry * Math.abs(have)) * 1000) / 10 : null;
    const meta = [s.ratings ? `${s.ratings} ${s.ratings === 1 ? 'Bewertung' : 'Bewertungen'}` : '', s.drops ? `<b class="down">${s.drops}× gedroppt</b>` : ''].filter(Boolean).join(' · ');
    return `<div class="boerse-row${have ? ' owned' : ''}${have < 0 ? ' short' : ''}" data-title="${esc(title)}">
      <button type="button" class="boerse-title" data-chart>${esc(title)}${meta || halt ? `<small>${meta}${halt ? (meta ? ' · ' : '') + '<b class="down">ausgesetzt</b>' : ''}</small>` : ''}</button>
      <span class="boerse-spark" data-chart>${chart(s.closes || [PRICE], { width: 90, height: 28, spark: true })}</span>
      <span class="boerse-price">${taler(price)}<small class="${cls(ch)}">${pct(Math.round(ch * 10) / 10)}</small>${entry != null ? `<small class="boerse-entry" title="Durchschnittlicher Einstiegskurs je Aktie, ohne Gebühren">Ø ${have < 0 ? 'Short' : 'Kauf'} ${taler(entry)}</small><small class="boerse-position-change ${cls(gain)}" title="Wertentwicklung deiner Position, ohne Gebühren">${gain > 0 ? '+' : ''}${taler(gain)} Taler${gainPct == null ? '' : ` · ${pct(gainPct)}`}</small>` : ''}</span>
      <span class="boerse-have">${have ? `<b title="${have < 0 ? 'Leerverkauf' : 'Deine Aktien'}">${have}</b>` : ''}${open ? `<button type="button" class="pill" data-trade="buy"${halt ? ' disabled' : ''}>Kaufen</button><button type="button" class="pill" data-trade="sell"${halt ? ' disabled' : ''} title="${have > 0 ? 'Verkaufen' : 'Leerverkauf: auf fallenden Kurs setzen'}">Verkaufen</button>` : ''}${ordering ? `<button type="button" class="pill" data-trade="limit" title="Kaufen oder verkaufen, sobald ein Schlusskurs dein Limit erreicht">Limit</button>` : ''}</span>
    </div>`;
  }).join('') || `<p class="boerse-hint">${q ? 'Keine Serie mit „' + esc(q) + '“.' : 'Für diese Season gibt es noch keine Kurse.'}</p>`;
  $('stockQty').closest('label').hidden = !open;
  const trades = state?.account?.trades || [], payouts = state?.account?.payouts || [];
  $('stockTradesBox').hidden = !trades.length && !payouts.length;
  // orders, Sunday dividends and the Awards bonus in one list, newest first
  const entries = [...trades.map(t => ({ day: t.day, html: `${t.qty > 0 ? 'Kauf' : 'Verkauf'} ${Math.abs(t.qty)}× ${esc(t.title)} zu ${taler(t.price)} <small>(+${t.fee} Gebühr${t.limit ? ` · Limit ${taler(t.limit)}` : ''})</small>` })),
    ...payouts.map(p => ({ day: p.day, html: p.kind === 'awards' ? `Awards-Bonus: ${p.hits} ${p.hits === 1 ? 'Treffer' : 'Treffer'} mit deinen 12 Punkten <b class="up">+${taler(p.amount)}</b>`
      : p.kind === 'quiz' ? `Anime-Quiz: ${p.score} von 5 richtig <b class="up">+${taler(p.amount)}</b>`
      : p.kind === 'cover' ? `Cover-Rätsel: ${p.score} von 5 richtig <b class="up">+${taler(p.amount)}</b>`
      : p.kind === 'wordle' ? `Daily Wordle (${p.level === 'extreme' ? 'Extrem' : 'Schwer'}) <b class="up">+${taler(p.amount)}</b>`
      : p.kind === 'vote' ? `Season Preview: ${p.count || 1} ${p.count > 1 ? 'neue Stimmen' : 'neue Stimme'} <b class="up">+${taler(p.amount)}</b>`
      : `Dividende ${Math.abs(p.shares)}× ${esc(p.title)} <b class="${cls(p.amount)}">${p.amount > 0 ? '+' : ''}${taler(p.amount)}</b>${p.shares < 0 ? ' <small>(Leerverkauf zahlt)</small>' : ''}` }))]
    .sort((a, b) => b.day.localeCompare(a.day));
  $('stockTrades').innerHTML = entries.map(e => `<li><span>${day(e.day)}</span> ${e.html}</li>`).join('');
  // open limit orders (with "Streichen") and the ones that couldn't be carried out
  const orders = state?.account?.orders || [], failed = (state?.account?.orderLog || []).filter(o => o.status === 'failed').slice(-3).reverse();
  $('stockOrdersBox').hidden = !orders.length && !failed.length;
  $('stockOrders').innerHTML = orders.map(o => `<li><span>${o.qty > 0 ? 'Kauf' : 'Verkauf'} ${Math.abs(o.qty)}× <b>${esc(o.title)}</b> bei ${o.qty > 0 ? '≤' : '≥'} ${taler(o.limit)}</span>
      <small>seit ${day(o.placed)} · jetzt ${taler(prices.get(o.title) ?? PRICE)}</small><button type="button" class="pill" data-cancel="${esc(o.id)}">Streichen</button></li>`).join('')
    + failed.map(o => `<li class="failed"><span>${o.qty > 0 ? 'Kauf' : 'Verkauf'} ${Math.abs(o.qty)}× <b>${esc(o.title)}</b> zu ${taler(o.price)}</span><small>${day(o.day)} nicht ausgeführt: ${esc(o.reason || '')}</small></li>`).join('');
  const board = state?.ranking || [];
  $('stockBoard').hidden = !board.length;
  const held = new Map((state?.portfolios || []).map(p => [p.person, p.holdings]));
  $('stockRanking').innerHTML = board.map(r => `<li><b>${esc(r.person)}</b><span>${taler(r.value)} Taler <small class="${cls(r.value - CASH)}">${pct(Math.round((r.value / CASH - 1) * 1000) / 10)}</small></span>
    ${held.has(r.person) ? `<small class="boerse-holdings">${Object.entries(held.get(r.person)).sort((x, y) => Math.abs(y[1]) - Math.abs(x[1])).map(([t, c]) => `${c}× ${esc(t)}`).join(' · ')}</small>` : ''}</li>`).join('');
}
function openChart(title) {
  const s = priced.shows[title] || {};
  $('stockDlgTitle').textContent = title;
  $('stockDlgChart').innerHTML = chart(s.closes || [PRICE], { labels: priced.days.slice(-(s.closes || []).length).map(day) });
  const closes = s.closes || [PRICE];
  $('stockDlgFacts').innerHTML = [
    ['Kurs', taler(closes[closes.length - 1])], ['Heute', pct(Math.round(change(title) * 10) / 10)],
    ['Seit Start', pct(Math.round((closes[closes.length - 1] / closes[0] - 1) * 1000) / 10)],
    ['Hoch / Tief', `${taler(Math.max(...closes))} / ${taler(Math.min(...closes))}`],
    ['AniList-Wertung', s.score ? s.score + ' %' : '–'], ['AniList-Mitglieder', s.members ? s.members.toLocaleString('de-DE') : '–'],
    ['Eure Bewertungen', s.ratings || 0], ['Drops', s.drops || 0],
  ].map(([k, v]) => `<li><small>${k}</small><b>${esc(String(v))}</b></li>`).join('');
  $('stockDlg').showModal();
}
$('stockList').addEventListener('click', async e => {
  const row = e.target.closest('[data-title]');
  if (!row) return;
  const title = row.dataset.title;
  if (e.target.closest('[data-chart]')) { openChart(title); return; }
  const b = e.target.closest('[data-trade]');
  if (!b || !state?.open) return;
  if (b.dataset.trade === 'limit') { openOrder(title); return; }
  const qty = Math.max(1, Math.min(50, Math.round(Number($('stockQty').value) || 1))) * (b.dataset.trade === 'sell' ? -1 : 1);
  const price = prices.get(title) ?? PRICE;
  const short = qty < 0 && (state.account?.holdings?.[title] || 0) + qty < 0;
  if (short && !confirm(`Leerverkauf: Du verkaufst ${-qty}× ${title}, die du nicht (alle) hast. Fällt der Kurs, gewinnst du; steigt er, verlierst du. Weiter?`)) return;
  row.querySelectorAll('button[data-trade]').forEach(x => { x.disabled = true; });
  say('Order wird ausgeführt …', true);
  const turn = request, personTurn = personRequest;
  try {
    const r = await call('/stocks/trade', { season: seasonName(), person: $('stockPerson').value, title, qty }, $('stockPerson').value);
    if (turn !== request || personTurn !== personRequest) return;
    state = { ...state, account: r.account };
    say(`${qty > 0 ? 'Gekauft' : 'Verkauft'}: ${Math.abs(qty)}× ${title} zu ${taler(r.price ?? price)} (+${FEE} Taler Gebühr)${qty < 0 ? '. Das Geld ist ab morgen verfügbar.' : '.'}`);
    loadPerson(false);
  } catch (err) { if (turn !== request || personTurn !== personRequest) return; say('Nicht ausgeführt: ' + err.message); draw(); }
});

// Limit-Order dialog: buy when the close falls to the limit, sell when it rises to it
let orderTitle = '';
function drawOrderHint() {
  const price = prices.get(orderTitle) ?? PRICE, buy = $('stockOrderSide').value === 'buy', limit = Number($('stockOrderLimit').value);
  const qty = Math.max(1, Math.min(50, Math.round(Number($('stockOrderQty').value) || 1)));
  const reached = limit > 0 && (buy ? price <= limit : price >= limit);
  $('stockOrderHint').textContent = !(limit > 0) ? '' : reached ? `Der Kurs (${taler(price)}) erreicht das Limit schon: ${buy ? 'kauf' : 'verkauf'} einfach direkt.`
    : `Wird beim ersten Schlusskurs ${buy ? 'von höchstens' : 'von mindestens'} ${taler(limit)} ausgeführt: ${qty}× für etwa ${taler(qty * limit)} Taler (+${FEE} Gebühr).`;
  $('stockOrderPlace').disabled = !(limit > 0) || reached;
}
function openOrder(title) {
  orderTitle = title;
  const price = prices.get(title) ?? PRICE;
  $('stockOrderTitle').textContent = 'Limit-Order · ' + title;
  $('stockOrderNow').textContent = `Aktueller Kurs: ${taler(price)} Taler. Ausgeführt wird zum Schlusskurs des Tages, an dem das Limit erreicht wird.`;
  $('stockOrderSide').value = 'buy';
  $('stockOrderLimit').value = String(Math.max(1, Math.floor(price * 0.95)));
  $('stockOrderQty').value = $('stockQty').value || '1';
  drawOrderHint();
  $('stockOrderDlg').showModal();
}
$('stockOrderSide').onchange = () => {
  const price = prices.get(orderTitle) ?? PRICE;
  $('stockOrderLimit').value = String($('stockOrderSide').value === 'buy' ? Math.max(1, Math.floor(price * 0.95)) : Math.ceil(price * 1.05));
  drawOrderHint();
};
$('stockOrderLimit').oninput = $('stockOrderQty').oninput = drawOrderHint;
$('stockOrderForm').addEventListener('submit', async e => {
  if (e.submitter?.value !== 'place') return;
  e.preventDefault();
  const qty = Math.max(1, Math.min(50, Math.round(Number($('stockOrderQty').value) || 1))) * ($('stockOrderSide').value === 'sell' ? -1 : 1);
  const limit = Math.round(Number($('stockOrderLimit').value) * 100) / 100;
  $('stockOrderPlace').disabled = true;
  const turn = request, personTurn = personRequest;
  try {
    const r = await call('/stocks/order', { season: seasonName(), person: $('stockPerson').value, title: orderTitle, qty, limit }, $('stockPerson').value);
    if (turn !== request || personTurn !== personRequest) return;
    state = { ...state, account: r.account };
    $('stockOrderDlg').close();
    say(`Limit-Order aufgegeben: ${qty > 0 ? 'Kauf' : 'Verkauf'} ${Math.abs(qty)}× ${orderTitle} bei ${qty > 0 ? '≤' : '≥'} ${taler(limit)}.`);
    draw();
  } catch (err) { if (turn !== request || personTurn !== personRequest) return; $('stockOrderHint').textContent = 'Nicht aufgegeben: ' + err.message; $('stockOrderPlace').disabled = false; }
});
$('stockOrders').addEventListener('click', async e => {
  const b = e.target.closest('[data-cancel]');
  if (!b) return;
  b.disabled = true;
  const turn = request, personTurn = personRequest;
  try {
    const r = await call('/stocks/order/cancel', { season: seasonName(), person: $('stockPerson').value, id: b.dataset.cancel }, $('stockPerson').value);
    if (turn !== request || personTurn !== personRequest) return;
    state = { ...state, account: r.account };
    say('Limit-Order gestrichen.');
    draw();
  } catch (err) { if (turn !== request || personTurn !== personRequest) return; say('Nicht gestrichen: ' + err.message); b.disabled = false; }
});

// what happened to an order shows at the bottom edge of the screen, wherever you are in the list (U: "nothing
// happens" when it was far below), and goes away after a few seconds; a failure stays a little longer
let sayTimer = 0;
function say(text, keep = false) {
  const box = $('stockMsg');
  box.textContent = text;
  box.classList.toggle('failed', /^Nicht /.test(text));
  clearTimeout(sayTimer);
  if (text && !keep) sayTimer = setTimeout(() => { box.textContent = ''; }, /^Nicht /.test(text) ? 9000 : 5000);
}
async function loadPerson(clear = true) {
  const seasonTurn = request, turn = ++personRequest, person = $('stockPerson').value, season = seasonName();
  const current = () => seasonTurn === request && turn === personRequest;
  if (clear) { state = null; draw(); }
  Identity.draw($('stockIdentity'), person, () => loadPerson());
  // your own account only when you are confirmed; otherwise prices and the ranking
  const mine = Identity.canAct(person);
  try {
    const result = await call('/stocks?season=' + encodeURIComponent(season) + (mine ? '&person=' + encodeURIComponent(person) : ''), null, mine ? person : '');
    if (!current()) return;
    state = result;
    $('stockStatus').textContent = mine ? '' : 'Bestätige oben, dass du ' + person + ' bist, um dein Depot zu sehen und zu handeln.';
  } catch (err) {
    if (!current()) return;
    const publicState = mine ? await call('/stocks?season=' + encodeURIComponent(season)).catch(() => null) : null;
    if (!current()) return;
    state = publicState;
    // a network hiccup (common on phones): "try again in a minute", not the browser's "Failed to fetch"
    $('stockStatus').textContent = mine && !passing(err) ? 'Nicht bestätigt: ' + err.message : failText(err, 'Die Börse ist gerade nicht erreichbar');
  }
  if (clear) say('');
  draw();
}
async function loadSeason() {
  const turn = ++request;
  const tab = tabs[$('stockSeason').selectedIndex];
  $('stockStatus').textContent = 'Lade Kurse …';
  $('stockPerson').disabled = true;
  state = null;
  titles = [];
  draw();
  try {
    const [plan, file] = await Promise.all([loadPlan(tab), fetch('boerse-prices.json', { cache: 'no-cache' }).then(r => r.ok ? r.json() : {}).catch(() => ({}))]);
    if (turn !== request) return;
    priced = file.seasons?.[seasonName()] || { days: [], shows: {} };
    prices = latestPrices(priced);
    titles = [...new Set([...plan.shows.filter(s => !s.hidden).map(s => s.english || s.romaji).filter(Boolean)].filter(t => priced.shows[t] || !Object.keys(priced.shows).length))];
    const wanted = $('stockPerson').value;
    people = voters(plan.people);
    $('stockPerson').replaceChildren(...people.map(p => new Option(p, p)));
    await Identity.ready;
    if (people.includes(wanted)) $('stockPerson').value = wanted;
    else { const me = Identity.myPeople().find(p => people.includes(p)); if (me) $('stockPerson').value = me; }
    $('stockPerson').disabled = false;
    await loadPerson();
  } catch { if (turn === request) $('stockStatus').textContent = 'Der Guckplan konnte nicht geladen werden.'; }
}
$('stockPerson').onchange = () => loadPerson();
// opening and closing at 8 and midnight show without a reload
let wasOpen = marketOpen();
setInterval(() => { if (marketOpen() !== wasOpen) { wasOpen = marketOpen(); draw(); } }, 30000);
$('stockSeason').onchange = loadSeason;
$('stockSearch').oninput = () => draw();
$('stockMore').onclick = () => { showAll = !showAll; draw(); };

(async () => {
  voteApi = await votesApi();
  if (!voteApi) { $('stockStatus').textContent = 'Die Börse ist hier nicht eingerichtet.'; return; }
  try { tabs = await guckplanTabs(); } catch { tabs = []; }
  if (!tabs.length) tabs = [FALLBACK_TAB];
  const names = tabs.map(t => t.name.replace(/^Guckplan\s+/i, ''));
  const now = Date.now();
  // the newest season that is trading, else the current one
  let pick = names.indexOf(new URLSearchParams(location.search).get('season'));
  if (pick < 0) pick = names.findIndex(n => tradingWindow(n, now)?.open);
  if (pick < 0) pick = tabs.indexOf(tabFor(tabs, now));
  $('stockSeason').replaceChildren(...names.map((n, i) => new Option(n, String(i))));
  $('stockSeason').selectedIndex = Math.max(0, pick);
  $('stockSeason').disabled = false;
  loadSeason();
})();

