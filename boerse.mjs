// Anime-Börse (boerse.html): play money for the season's real anime, traded the whole season at the day's close,
// plus the Wettbüro for Season Score bets (startScore -> endScore, Over/Under, 2-3 leg combos) and Daily Close bets.
// Prices: boerse-prices.json (tools/boerse-prices.mjs, daily). Upcoming catalog: seasons.json.
// Accounts, trades and bets: the votes helper (workers/season-votes, /stocks). Rules: boerse-core.mjs.
import {
  CASH, FEE, PRICE, OPEN_HOUR, CLOSE_HOUR,
  BET_MIN, BET_MAX, BET_LIMIT, BET_COMBO_MAX_LEGS, DAILY_BET_MAX, DAILY_BET_PER_DAY, DAILY_BET_ODDS,
  BET_TRENDS, BET_TARGET_OPTIONS,
  tradingWindow, betWindow, berlinDay, marketOpen, latestPrices, pendingSum, betsLockedSum, accountValue, entryPrices,
  betLegOdds, betComboOdds,
} from './boerse-core.mjs';

const BALLOT_PEOPLE = { MaRyo: ['Marvin', 'Ryo'] };
const voters = names => names.flatMap(name => BALLOT_PEOPLE[name] || [name]);
const LIST_TOP = 10;
const SLUG_SEASON = { winter: 'Winter', spring: 'Frühling', summer: 'Sommer', fall: 'Herbst' };
let showAll = false;
let voteApi = '', seasonEntries = [], titles = [], showMediaIds = new Map(), people = [], state = null;
let priced = { days: [], shows: {} }, prices = new Map(), request = 0, personRequest = 0;
let betSlip = [], betPhase = 'early', dailyDir = 'up';

const currentEntry = () => seasonEntries[$('stockSeason').selectedIndex] || null;
const seasonName = () => $('stockSeason').selectedOptions[0]?.textContent || '';
const day = v => new Date(typeof v === 'string' ? v + 'T12:00:00' : v).toLocaleDateString('de-DE', { day: 'numeric', month: 'short' });
const taler = n => (Math.round(n * 100) / 100).toLocaleString('de-DE', { maximumFractionDigits: 2 });
const pct = n => (n > 0 ? '+' : '') + n.toLocaleString('de-DE', { maximumFractionDigits: 1 }) + ' %';
const cls = n => n > 0 ? 'up' : n < 0 ? 'down' : '';
const coverMediaId = cover => { const m = String(cover || '').match(/\/bx?(\d+)-/); return m ? Number(m[1]) : null; };
const seasonFromSlug = slug => { const m = String(slug || '').match(/^(winter|spring|summer|fall)-(20\d{2})$/); return m ? `${SLUG_SEASON[m[1]]} ${m[2]}` : ''; };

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
// the portfolio's value day by day: trades, payouts and settled bet stakes replayed against each day's close
function valueHistory(account) {
  const trades = account?.trades || [], bets = account?.bets || [];
  return priced.days.map((d, i) => {
    let cash = CASH; const held = {};
    for (const t of trades) if (t.day <= d) { cash += -t.qty * t.price - t.fee; held[t.title] = (held[t.title] || 0) + t.qty; }
    for (const p of account?.payouts || []) if (p.day <= d) cash += p.amount;
    for (const b of bets) if (b.settledDay && b.settledDay <= d) cash -= b.stake;
    return cash + Object.entries(held).reduce((n, [title, c]) => n + c * (priced.shows[title]?.closes?.[i] ?? PRICE), 0);
  });
}
const change = title => { const c = priced.shows[title]?.closes || []; return c.length > 1 ? (c[c.length - 1] / c[c.length - 2] - 1) * 100 : 0; };
const haltedToday = title => priced.shows[title]?.halted === berlinDay();

function legDescription(leg) {
  if (leg.kind === 'trend') return BET_TRENDS[leg.pick]?.label || leg.pick;
  if (leg.kind === 'over') return `Mindestens ${leg.target} %`;
  if (leg.kind === 'under') return `Unter ${leg.target} %`;
  return leg.pick || '';
}
function liveScoreNote(leg, phase) {
  const s = priced.shows[leg.title] || (leg.mediaId ? Object.values(priced.shows).find(x => x.id === leg.mediaId) : null);
  if (!s) return '';
  const early = s.earlyScore ?? s.startScore;
  if (phase === 'early') {
    if (early != null) return ` (3-Wochen-Score ${early}%)`;
    if (s.score != null) return ` (aktuell ${s.score}%)`;
    return '';
  }
  if (leg.kind === 'trend' && early != null && s.score != null) {
    const diff = s.score - early;
    return ` (3W ${early}% → jetzt ${s.score}%, ${diff > 0 ? '+' : ''}${diff})`;
  }
  if (s.score != null) return ` (aktuell ${s.score}%)`;
  return '';
}
function syncScorePickOptions() {
  const marketEl = $('betScoreMarket');
  if (betPhase === 'early') {
    marketEl.value = 'target';
    marketEl.hidden = true;
  } else {
    marketEl.hidden = false;
  }
  const market = marketEl.value;
  if (market === 'target') {
    $('betScorePick').replaceChildren(...BET_TARGET_OPTIONS.map(o => new Option(`${o.label} (${taler(o.odds)}×)`, `${o.kind}:${o.target}`)));
  } else {
    $('betScorePick').replaceChildren(...Object.entries(BET_TRENDS).map(([k, v]) => new Option(`${v.label} (${taler(v.odds)}×)`, `trend:${k}`)));
  }
}
function syncScoreShowOptions() {
  const q = $('betScoreSearch').value.trim().toLocaleLowerCase('de');
  const prev = $('betScoreShow').value;
  const list = q ? titles.filter(t => t.toLocaleLowerCase('de').includes(q)) : titles;
  $('betScoreShow').replaceChildren(...list.map(t => {
    const s = priced.shows[t];
    const early = s?.earlyScore ?? s?.startScore;
    const hint = early != null ? ` (3W ${early}%)` : s?.score != null ? ` (${s.score}%)` : '';
    return new Option(t + hint, t);
  }));
  if (list.includes(prev)) $('betScoreShow').value = prev;
  $('betLegAdd').disabled = !list.length || betSlip.length >= BET_COMBO_MAX_LEGS;
}
function drawSlip() {
  const box = $('betSlipBox');
  box.hidden = !betSlip.length;
  if (!betSlip.length) return;
  const odds = betComboOdds(betSlip);
  const stake = Math.max(BET_MIN, Math.min(BET_MAX, Math.round(Number($('betScoreStake').value) || BET_MIN)));
  const potential = Math.round(stake * odds * 100) / 100;
  $('betSlipList').innerHTML = betSlip.map((leg, i) => `<li>
    <span><b>${esc(leg.title)}</b> · ${esc(legDescription(leg))}</span>
    <b>${taler(betLegOdds(leg))}×</b>
    <button type="button" class="pill" data-slip-remove="${i}" aria-label="Tipp entfernen">✕</button>
  </li>`).join('');
  const phaseLabel = betPhase === 'early' ? 'Ersteindruck (3 Wochen)' : 'Season-Ende';
  $('betSlipCalc').textContent = `${phaseLabel} · ${betSlip.length > 1 ? `Kombi ${taler(odds)}×` : `Quote ${taler(odds)}×`} → möglicher Gewinn: ${taler(potential)} Taler`;
  const cash = state?.account?.cash ?? 0;
  $('betScorePlace').disabled = !state?.account || stake < BET_MIN || stake > BET_MAX || cash < stake;
}
function drawDailyHint() {
  const stake = Math.max(BET_MIN, Math.min(DAILY_BET_MAX, Math.round(Number($('betDailyStake').value) || BET_MIN)));
  const title = $('betDailyShow').value;
  const price = prices.get(title) ?? PRICE;
  const today = berlinDay();
  const used = (state?.account?.bets || []).filter(b => b.type === 'daily' && b.placed === today).length;
  const left = Math.max(0, DAILY_BET_PER_DAY - used);
  const pot = Math.round(stake * DAILY_BET_ODDS * 100) / 100;
  $('betDailyHint').textContent = !title ? '' : `Aktueller Schlusskurs: ${taler(price)} · Möglicher Gewinn: ${taler(pot)} Taler · Heute noch ${left} von ${DAILY_BET_PER_DAY} Tages-Wetten frei.`;
  $('betDailyPlace').disabled = !state?.account || !title || !left || (state.account.cash ?? 0) < stake || stake < BET_MIN || stake > DAILY_BET_MAX;
}
function drawBets() {
  const entry = currentEntry(), bw = betWindow(seasonName());
  const earlyOpen = state?.betting ? !!state.betting.earlyOpen : !!bw?.earlyOpen;
  const endOpen = state?.betting ? !!state.betting.open : !!bw?.open;
  const hasAcc = !!state?.account;
  const upcomingOpen = seasonEntries.find(e => e.name !== seasonName() && betWindow(e.name)?.open && !tradingWindow(e.name)?.open);
  const nextBtn = $('stockNextSeasonBtn');
  if (upcomingOpen) {
    nextBtn.hidden = false;
    nextBtn.textContent = `Season-Wetten für ${upcomingOpen.name} →`;
    nextBtn.onclick = () => {
      const idx = seasonEntries.indexOf(upcomingOpen);
      if (idx >= 0) { $('stockSeason').selectedIndex = idx; loadSeason(); }
    };
  } else nextBtn.hidden = true;

  const canDaily = !!state?.open && hasAcc && marketOpen() && titles.length > 0;
  const canScore = (earlyOpen || endOpen) && hasAcc && titles.length > 0;
  if (canScore) {
    if (betPhase === 'early' && !earlyOpen && endOpen) { betPhase = 'end'; betSlip = []; }
    if (betPhase === 'end' && !endOpen && earlyOpen) { betPhase = 'early'; betSlip = []; }
  }
  const myBets = (state?.account?.bets || []).slice().reverse();
  $('stockBetBox').hidden = !canDaily && !canScore && !myBets.length && !upcomingOpen && !(state?.betCount > 0);
  if ($('stockBetBox').hidden) return;

  const openGroup = state?.betCount || 0;
  $('stockBetBadge').textContent = openGroup ? `${openGroup} offene ${openGroup === 1 ? 'Wette' : 'Wetten'} in der Gruppe` : '';
  const openMine = (state?.account?.bets || []).filter(b => b.status === 'open' && b.type === 'score').length;
  $('stockBetNote').textContent = (earlyOpen || endOpen) && bw
    ? `Ersteindruck-Wetten bis ${day(bw.earlyClose - 1)} (Score eingefroren ab ${day(bw.freezeDay)}) · Season-Ende-Wetten bis ${day(bw.close - 1)}${hasAcc ? ` · ${openMine}/${BET_LIMIT} offen` : ''}.`
    : entry?.upcoming ? '' : `Season-Wetten für ${seasonName()} sind geschlossen (3-Wochen-Score eingefroren ab ${bw ? day(bw.freezeDay) : 'Woche 3'}).`;

  // Daily close bet card
  $('stockDailyCard').hidden = !canDaily;
  if (canDaily) {
    const prev = $('betDailyShow').value;
    const avail = titles.filter(t => !haltedToday(t));
    $('betDailyShow').replaceChildren(...avail.map(t => new Option(`${t} (${taler(prices.get(t) ?? PRICE)})`, t)));
    if (avail.includes(prev)) $('betDailyShow').value = prev;
    for (const b of document.querySelectorAll('[data-daily-dir]')) b.setAttribute('aria-pressed', String(b.dataset.dailyDir === dailyDir));
    drawDailyHint();
  }

  // Season score bet card
  $('stockSeasonCard').hidden = !canScore;
  if (canScore) {
    for (const b of document.querySelectorAll('[data-bet-phase]')) {
      const p = b.dataset.betPhase;
      b.disabled = p === 'early' ? !earlyOpen : !endOpen;
      b.setAttribute('aria-pressed', String(p === betPhase));
    }
    $('betPhaseHint').textContent = betPhase === 'early'
      ? `Wette 1 (Ersteindruck): Auf welchen AniList-Score landet der Anime nach 3 Wochen (eingefroren ab ${bw ? day(bw.freezeDay) : 'Woche 3'})? Wird nach 3 Wochen direkt ausgewertet. 1–3 Serien als Einzel- oder Kombi-Wette (bis 15×).`
      : `Wette 2 (Season-Ende): Wie steht der Anime am Ende der Season – als Verlauf vom eingefrorenen 3-Wochen-Score zum End-Score oder als Ziel-Score am Season-Ende? 1–3 Serien als Einzel- oder Kombi-Wette (bis 15×).`;
    syncScorePickOptions();
    syncScoreShowOptions();
    drawSlip();
  }

  // My bets list
  $('stockMyBetsBox').hidden = !myBets.length;
  $('stockMyBets').innerHTML = myBets.map(b => {
    const statusLabel = b.status === 'won' ? `<b class="up">Gewonnen +${taler(b.payout)} Taler</b>`
      : b.status === 'lost' ? `<b class="down">Verloren (−${taler(b.stake)})</b>`
      : b.status === 'void' ? `<b>Erstattet (${taler(b.payout)})</b>`
      : `<span>Offen · mögl. ${taler(b.potential)} Taler</span>`;
    if (b.type === 'daily') {
      const dir = b.pick === 'up' ? 'Höher ↑' : 'Tiefer ↓';
      const detail = b.status === 'open' ? `Basis: ${taler(b.refClose)} · Auswertung zum nächsten Schlusskurs`
        : `Basis ${taler(b.refClose)} → Schluss ${taler(b.resultClose ?? b.refClose)}`;
      return `<li class="${esc(b.status)}">
        <div class="boerse-bet-top"><b>Tages-Wette · ${esc(b.title)} (${dir})</b>${statusLabel}</div>
        <small class="boerse-hint">${day(b.placed)} · Einsatz ${taler(b.stake)} Taler · Quote ${taler(b.odds)}× · ${esc(detail)}</small>
      </li>`;
    }
    const isEarly = b.phase === 'early';
    const phaseTag = isEarly ? '3-Wochen-Wette' : 'Season-Ende';
    const kindLabel = (b.legs?.length || 0) > 1 ? `${phaseTag} · ${b.legs.length}er-Kombi` : phaseTag;
    const legHtml = (b.legs || []).map(l => {
      const res = l.outcome === 'won' ? ' <b class="up">✓</b>' : l.outcome === 'lost' ? ' <b class="down">✕</b>' : l.outcome === 'void' ? ' (ungültig)' : liveScoreNote(l, b.phase);
      const endInfo = isEarly
        ? (l.earlyScore != null ? ` (3W: ${l.earlyScore}%)` : '')
        : (l.startScore != null && l.endScore != null ? ` (${l.startScore}% → ${l.endScore}%)` : l.endScore != null ? ` (Ende: ${l.endScore}%)` : '');
      return `<li><b>${esc(l.title)}</b>: ${esc(legDescription(l))}${esc(endInfo)}${res}</li>`;
    }).join('');
    return `<li class="${esc(b.status)}">
      <div class="boerse-bet-top"><b>${kindLabel} · ${taler(b.stake)} Taler @ ${taler(b.effectiveOdds || b.odds)}×</b>${statusLabel}</div>
      <ul class="boerse-bet-legs">${legHtml}</ul>
      <small class="boerse-hint">Abgegeben am ${day(b.placed)}${b.settledDay ? ` · ausgewertet ${day(b.settledDay)}` : isEarly ? ' · Auswertung nach 3 Wochen' : ' · Auswertung am Season-Ende'}</small>
    </li>`;
  }).join('');
}

function payoutHtml(p) {
  if (p.kind === 'awards') return `Awards-Bonus: ${p.hits} Treffer mit deinen 12 Punkten <b class="up">+${taler(p.amount)}</b>`;
  if (p.kind === 'quiz') return `Anime-Quiz: ${p.score} von 5 richtig <b class="up">+${taler(p.amount)}</b>`;
  if (p.kind === 'cover') return `Cover-Rätsel: ${p.score} von 5 richtig <b class="up">+${taler(p.amount)}</b>`;
  if (p.kind === 'wordle') return `Daily Wordle (${p.level === 'extreme' ? 'Extrem' : p.level === 'hard' ? 'Schwer' : 'Normal'}) <b class="up">+${taler(p.amount)}</b>`;
  if (p.kind === 'synopsis') return `Inhalts-Rätsel (${p.tries === 1 ? '1. Versuch' : `${p.tries || '?'} Versuche`}) <b class="up">+${taler(p.amount)}</b>`;
  if (p.kind === 'vote') return `Season Preview: ${p.count || 1} ${p.count > 1 ? 'neue Stimmen' : 'neue Stimme'} <b class="up">+${taler(p.amount)}</b>`;
  if (p.kind === 'troddl') return `Troddl-Review geschrieben <b class="up">+${taler(p.amount)}</b>`;
  if (p.kind === 'club_jar') return `Season Club: Prediction Jar <b class="up">+${taler(p.amount)}</b>`;
  if (p.kind === 'club_draft') return `Season Club: 4er-Draft <b class="up">+${taler(p.amount)}</b>`;
  const betLabel = p.betType === 'daily' ? 'Tages-Wette' : p.betType === 'early' ? '3-Wochen-Wette' : 'Season-Ende-Wette';
  if (p.kind === 'bet') return `Wette gewonnen (${betLabel}) <b class="up">+${taler(p.amount)}</b>`;
  if (p.kind === 'bet_refund') return `Wette erstattet (${betLabel}) <b>+${taler(p.amount)}</b>`;
  return `Dividende ${Math.abs(p.shares)}× ${esc(p.title)} <b class="${cls(p.amount)}">${p.amount > 0 ? '+' : ''}${taler(p.amount)}</b>${p.shares < 0 ? ' <small>(Leerverkauf zahlt)</small>' : ''}`;
}

function draw() {
  const entry = currentEntry();
  const win = tradingWindow(seasonName()), running = win && (state ? state.open : win.open), hours = marketOpen();
  const bw = state?.betting || betWindow(seasonName());
  const open = !!state?.open && !!state?.account && hours, ordering = !!state?.open && !!state?.account;
  const close = priced.days.length ? ' · Schlusskurs vom ' + day(priced.days[priced.days.length - 1]) : '';
  $('stockWindow').textContent = !win ? ''
    : !running ? (Date.now() < win.from
      ? `Handel öffnet am ${day(win.from)}` + (bw?.open ? ` · Season-Wetten jetzt offen!` : '')
      : 'Die Season ist vorbei · Endstand')
    : hours ? `Börse geöffnet bis ${CLOSE_HOUR}:00${close}` : `Börse geschlossen · öffnet um ${OPEN_HOUR}:00${close}`;
  const a = state?.account || { cash: CASH, pending: [], holdings: {}, trades: [], bets: [] };
  const locked = betsLockedSum(a);
  const value = accountValue(a, prices);
  $('stockWallet').hidden = !state?.account;
  $('stockCash').textContent = taler(a.cash ?? CASH);
  $('stockPending').textContent = taler(pendingSum(a));
  $('stockLockedBox').hidden = locked <= 0;
  $('stockLocked').textContent = taler(locked);
  $('stockValue').textContent = taler(value);
  $('stockGain').textContent = (value >= CASH ? '+' : '') + taler(value - CASH);
  $('stockGain').className = cls(value - CASH);
  // the depot's value from the close before the first trade on; shown once there are two days to compare
  const firstTrade = (a.trades || []).map(t => t.day).sort()[0];
  const from = firstTrade ? priced.days.findIndex(d => d >= firstTrade) : -1, start = Math.max(0, from - 1);
  const history = valueHistory(a).slice(start);
  $('stockChartBox').hidden = from < 0 || history.length < 2;
  if (!$('stockChartBox').hidden) $('stockChart').innerHTML = chart(history, { labels: priced.days.slice(start).map(day) });

  drawBets();

  const upcomingOnly = !!entry?.upcoming && !priced.days.length;
  $('stockListHead').hidden = upcomingOnly;
  $('stockList').hidden = upcomingOnly;
  if (upcomingOnly) {
    $('stockMore').hidden = true;
  } else {
    const holdings = a.holdings || {};
    const entriesByTitle = entryPrices(holdings, a.trades || []);
    const sorted = [...titles].sort((x, y) => Math.abs(holdings[y] || 0) - Math.abs(holdings[x] || 0) || (prices.get(y) ?? PRICE) - (prices.get(x) ?? PRICE) || x.localeCompare(y, 'de'));
    const q = $('stockSearch').value.trim().toLocaleLowerCase('de');
    const mine = t => holdings[t] || (a.orders || []).some(o => o.title === t);
    const listed = q ? sorted.filter(t => t.toLocaleLowerCase('de').includes(q)) : showAll ? sorted : [...sorted.filter(mine), ...sorted.filter(t => !mine(t)).slice(0, LIST_TOP)];
    $('stockMore').hidden = !!q || sorted.length <= LIST_TOP + sorted.filter(mine).length;
    $('stockMore').textContent = showAll ? 'Weniger zeigen' : `Alle ${sorted.length} Kurse zeigen`;
    $('stockSearch').hidden = sorted.length <= LIST_TOP;
    $('stockList').innerHTML = listed.map(title => {
      const s = priced.shows[title] || {}, price = prices.get(title) ?? PRICE, have = holdings[title] || 0, ch = change(title), halt = haltedToday(title);
      const entryP = entriesByTitle.get(title);
      const gain = entryP == null ? null : Math.round((price - entryP) * have * 100) / 100;
      const gainPct = entryP > 0 ? Math.round(gain / (entryP * Math.abs(have)) * 1000) / 10 : null;
      const meta = [s.ratings ? `${s.ratings} ${s.ratings === 1 ? 'Bewertung' : 'Bewertungen'}` : '', s.drops ? `<b class="down">${s.drops}× gedroppt</b>` : ''].filter(Boolean).join(' · ');
      return `<div class="boerse-row${have ? ' owned' : ''}${have < 0 ? ' short' : ''}" data-title="${esc(title)}">
        <button type="button" class="boerse-title" data-chart>${esc(title)}${meta || halt ? `<small>${meta}${halt ? (meta ? ' · ' : '') + '<b class="down">ausgesetzt</b>' : ''}</small>` : ''}</button>
        <span class="boerse-spark" data-chart>${chart(s.closes || [PRICE], { width: 90, height: 28, spark: true })}</span>
        <span class="boerse-price">${taler(price)}<small class="${cls(ch)}">${pct(Math.round(ch * 10) / 10)}</small>${entryP != null ? `<small class="boerse-entry" title="Durchschnittlicher Einstiegskurs je Aktie, ohne Gebühren">Ø ${have < 0 ? 'Short' : 'Kauf'} ${taler(entryP)}</small><small class="boerse-position-change ${cls(gain)}" title="Wertentwicklung deiner Position, ohne Gebühren">${gain > 0 ? '+' : ''}${taler(gain)} Taler${gainPct == null ? '' : ` · ${pct(gainPct)}`}</small>` : ''}</span>
        <span class="boerse-have">${have ? `<b title="${have < 0 ? 'Leerverkauf' : 'Deine Aktien'}">${have}</b>` : ''}${open ? `<button type="button" class="pill" data-trade="buy"${halt ? ' disabled' : ''}>Kaufen</button><button type="button" class="pill" data-trade="sell"${halt ? ' disabled' : ''} title="${have > 0 ? 'Verkaufen' : 'Leerverkauf: auf fallenden Kurs setzen'}">Verkaufen</button>` : ''}${ordering ? `<button type="button" class="pill" data-trade="limit" title="Kaufen oder verkaufen, sobald ein Schlusskurs dein Limit erreicht">Limit</button>` : ''}</span>
      </div>`;
    }).join('') || `<p class="boerse-hint">${q ? 'Keine Serie mit „' + esc(q) + '“.' : 'Für diese Season gibt es noch keine Kurse.'}</p>`;
    $('stockQty').closest('label').hidden = !open;
  }

  const trades = state?.account?.trades || [], payouts = state?.account?.payouts || [];
  const betEntries = (state?.account?.bets || []).map(b => ({
    day: b.placed,
    html: `Wette gesetzt (${b.type === 'daily' ? `Tages-Wette ${esc(b.title)} ${b.pick === 'up' ? '↑' : '↓'}` : (b.legs?.length > 1 ? `${b.phase === 'early' ? '3-Wochen' : 'Season-Ende'} ${b.legs.length}er-Kombi` : `${b.phase === 'early' ? '3-Wochen-Wette' : 'Season-Ende-Wette'} ${esc(b.legs?.[0]?.title || '')}`)}) <b class="down">−${taler(b.stake)}</b> <small>(${taler(b.odds)}×)</small>`,
  }));
  $('stockTradesBox').hidden = !trades.length && !payouts.length && !betEntries.length;
  const entries = [
    ...trades.map(t => ({ day: t.day, html: `${t.qty > 0 ? 'Kauf' : 'Verkauf'} ${Math.abs(t.qty)}× ${esc(t.title)} zu ${taler(t.price)} <small>(+${t.fee} Gebühr${t.limit ? ` · Limit ${taler(t.limit)}` : ''})</small>` })),
    ...betEntries,
    ...payouts.map(p => ({ day: p.day, html: payoutHtml(p) })),
  ].sort((a, b) => b.day.localeCompare(a.day));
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
    ['AniList-Wertung', s.score ? ((s.earlyScore ?? s.startScore) != null && (s.earlyScore ?? s.startScore) !== s.score ? `${s.score} % (3W ${s.earlyScore ?? s.startScore} %)` : s.score + ' %') : '–'],
    ['AniList-Mitglieder', s.members ? s.members.toLocaleString('de-DE') : '–'],
    ['Eure Bewertungen', s.ratings || 0], ['Drops', s.drops || 0],
  ].map(([k, v]) => `<li><small>${k}</small><b>${esc(String(v))}</b></li>`).join('');
  $('stockDlg').showModal();
}

// Betting interactions
$('betScoreMarket').onchange = syncScorePickOptions;
$('betScoreSearch').oninput = syncScoreShowOptions;
$('betScoreStake').oninput = drawSlip;
$('betDailyShow').onchange = $('betDailyStake').oninput = drawDailyHint;
document.querySelectorAll('[data-bet-phase]').forEach(btn => {
  btn.onclick = () => {
    const next = btn.dataset.betPhase;
    if (next === betPhase || btn.disabled) return;
    betPhase = next;
    betSlip = [];
    drawBets();
  };
});
document.querySelectorAll('[data-daily-dir]').forEach(btn => {
  btn.onclick = () => {
    dailyDir = btn.dataset.dailyDir;
    for (const b of document.querySelectorAll('[data-daily-dir]')) b.setAttribute('aria-pressed', String(b.dataset.dailyDir === dailyDir));
    drawDailyHint();
  };
});
document.querySelectorAll('[data-quick-stake]').forEach(btn => {
  btn.onclick = () => { $('betScoreStake').value = btn.dataset.quickStake; drawSlip(); };
});
$('betLegAdd').onclick = () => {
  const title = $('betScoreShow').value;
  if (!title) return;
  if (betSlip.length >= BET_COMBO_MAX_LEGS) { say(`Höchstens ${BET_COMBO_MAX_LEGS} Serien pro Kombi-Wette.`); return; }
  if (betSlip.some(l => l.title === title)) { say('Diese Serie ist schon auf dem Wettschein.'); return; }
  const mediaId = priced.shows[title]?.id || showMediaIds.get(title) || null;
  const [kind, val] = ($('betScorePick').value || '').split(':');
  const leg = kind === 'trend'
    ? { title, ...(mediaId && { mediaId }), kind, pick: val }
    : { title, ...(mediaId && { mediaId }), kind, target: Number(val) };
  if (!betLegOdds(leg)) return;
  betSlip.push(leg);
  syncScoreShowOptions();
  drawSlip();
};
$('betSlipList').addEventListener('click', e => {
  const btn = e.target.closest('[data-slip-remove]');
  if (!btn) return;
  betSlip.splice(Number(btn.dataset.slipRemove), 1);
  syncScoreShowOptions();
  drawSlip();
});
$('betScorePlace').onclick = async () => {
  if (!betSlip.length) return;
  const stake = Math.round(Number($('betScoreStake').value) || 0);
  $('betScorePlace').disabled = true;
  say('Wettschein wird abgegeben …', true);
  const turn = request, personTurn = personRequest;
  try {
    const r = await call('/stocks/bet', { season: seasonName(), person: $('stockPerson').value, type: 'score', phase: betPhase, stake, legs: betSlip }, $('stockPerson').value);
    if (turn !== request || personTurn !== personRequest) return;
    state = { ...state, account: r.account, betCount: (state?.betCount || 0) + 1 };
    betSlip = [];
    say(`Wette platziert: ${taler(r.bet.stake)} Taler @ ${taler(r.bet.odds)}× (möglicher Gewinn ${taler(r.bet.potential)} Taler).`);
    loadPerson(false);
  } catch (err) { if (turn !== request || personTurn !== personRequest) return; say('Nicht gewettet: ' + err.message); draw(); }
};
$('betDailyPlace').onclick = async () => {
  const title = $('betDailyShow').value;
  const stake = Math.round(Number($('betDailyStake').value) || 0);
  if (!title) return;
  $('betDailyPlace').disabled = true;
  say('Tages-Wette wird platziert …', true);
  const turn = request, personTurn = personRequest;
  try {
    const r = await call('/stocks/bet', { season: seasonName(), person: $('stockPerson').value, type: 'daily', stake, title, pick: dailyDir }, $('stockPerson').value);
    if (turn !== request || personTurn !== personRequest) return;
    state = { ...state, account: r.account, betCount: (state?.betCount || 0) + 1 };
    say(`Tages-Wette platziert: ${title} ${dailyDir === 'up' ? 'Höher ↑' : 'Tiefer ↓'} (${taler(r.bet.stake)} Taler @ ${taler(r.bet.odds)}×).`);
    loadPerson(false);
  } catch (err) { if (turn !== request || personTurn !== personRequest) return; say('Nicht gewettet: ' + err.message); draw(); }
};
syncScorePickOptions();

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
  const mine = Identity.canAct(person);
  try {
    const result = await call('/stocks?season=' + encodeURIComponent(season) + (mine ? '&person=' + encodeURIComponent(person) : ''), null, mine ? person : '');
    if (!current()) return;
    state = result;
    $('stockStatus').textContent = mine ? '' : 'Bestätige oben, dass du ' + person + ' bist, um dein Depot zu sehen, zu handeln und zu wetten.';
  } catch (err) {
    if (!current()) return;
    const publicState = mine ? await call('/stocks?season=' + encodeURIComponent(season)).catch(() => null) : null;
    if (!current()) return;
    state = publicState;
    $('stockStatus').textContent = mine && !passing(err) ? 'Nicht bestätigt: ' + err.message : failText(err, 'Die Börse ist gerade nicht erreichbar');
  }
  if (clear) say('');
  draw();
}
async function loadSeason() {
  const turn = ++request;
  const entry = currentEntry();
  $('stockStatus').textContent = entry?.upcoming ? 'Lade nächste Season …' : 'Lade Kurse …';
  $('stockPerson').disabled = true;
  state = null;
  titles = [];
  showMediaIds = new Map();
  betSlip = [];
  $('betScoreSearch').value = '';
  draw();
  try {
    const planTab = entry?.tab || seasonEntries.find(e => e.tab)?.tab || FALLBACK_TAB;
    const [plan, file] = await Promise.all([
      loadPlan(planTab),
      fetch('boerse-prices.json', { cache: 'no-cache' }).then(r => r.ok ? r.json() : {}).catch(() => ({})),
    ]);
    if (turn !== request) return;
    priced = file.seasons?.[seasonName()] || { days: [], shows: {} };
    prices = latestPrices(priced);
    if (entry?.upcoming) {
      const seen = new Set();
      for (const s of entry.shows || []) {
        if (s.short) continue;
        const t = (s.english || s.romaji || '').trim();
        if (!t || seen.has(t)) continue;
        seen.add(t);
        const id = coverMediaId(s.cover);
        if (id) showMediaIds.set(t, id);
      }
      titles = [...seen].sort((a, b) => a.localeCompare(b, 'de'));
    } else {
      titles = [...new Set([...plan.shows.filter(s => !s.hidden).map(s => s.english || s.romaji).filter(Boolean)].filter(t => priced.shows[t] || !Object.keys(priced.shows).length))];
    }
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
let wasOpen = marketOpen();
setInterval(() => { if (marketOpen() !== wasOpen) { wasOpen = marketOpen(); draw(); } }, 30000);
$('stockSeason').onchange = loadSeason;
$('stockSearch').oninput = () => draw();
$('stockMore').onclick = () => { showAll = !showAll; draw(); };

(async () => {
  voteApi = await votesApi();
  if (!voteApi) { $('stockStatus').textContent = 'Die Börse ist hier nicht eingerichtet.'; return; }
  const [rawTabs, catalog] = await Promise.all([
    guckplanTabs().catch(() => []),
    fetch('seasons.json', { cache: 'no-cache' }).then(r => r.ok ? r.json() : {}).catch(() => ({})),
  ]);
  const tabs = rawTabs.length ? rawTabs : [FALLBACK_TAB];
  const entries = tabs.map(tab => ({ name: tab.name.replace(/^Guckplan\s+/i, ''), tab, upcoming: false }));
  const haveNames = new Set(entries.map(e => e.name));
  const now = Date.now();
  // Upcoming seasons from seasons.json whose Season-Bet window is already open (e.g. Winter 2027)
  const upcoming = Object.entries(catalog.seasons || {})
    .map(([slug, shows]) => ({ name: seasonFromSlug(slug), slug, shows, upcoming: true }))
    .filter(e => e.name && !haveNames.has(e.name) && Array.isArray(e.shows) && e.shows.length && betWindow(e.name, now)?.open);
  seasonEntries = [...entries, ...upcoming];
  const names = seasonEntries.map(e => e.name);
  let pick = names.indexOf(new URLSearchParams(location.search).get('season'));
  if (pick < 0) pick = names.findIndex(n => tradingWindow(n, now)?.open);
  if (pick < 0) { const active = tabFor(tabs, now); pick = entries.findIndex(e => e.tab === active); }
  $('stockSeason').replaceChildren(...names.map((n, i) => new Option(n, String(i))));
  $('stockSeason').selectedIndex = Math.max(0, pick);
  $('stockSeason').disabled = false;
  loadSeason();
})();
