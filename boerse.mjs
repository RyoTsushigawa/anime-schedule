// Anime-Börse (boerse.html): play money for the season's real anime, traded the whole season at the day's close,
// with your season bets listed (they are placed in the Season Club: season-club.html, tab Wetten).
// Prices: boerse-prices.json (tools/boerse-prices.mjs, daily). Upcoming catalog: seasons.json.
// Accounts, trades and bets: the votes helper (workers/season-votes, /stocks). Rules: boerse-core.mjs.
import {
  CASH,
  CARRY,
  FEE,
  PRICE,
  OPEN_HOUR,
  CLOSE_HOUR,
  BET_TRENDS,
  tradingWindow,
  tradesHidden,
  seasonStart,
  inSeason,
  betWindow,
  berlinDay,
  marketOpen,
  latestPrices,
  pendingSum,
  betsLockedSum,
  accountValue,
  entryPrices
} from './boerse-core.mjs';

const BALLOT_PEOPLE = { MaRyo: ['Marvin', 'Ryo'] };
const voters = names => names.flatMap(name => BALLOT_PEOPLE[name] || [name]);
const LIST_TOP = 10;
const SLUG_SEASON = { winter: 'Winter', spring: 'Frühling', summer: 'Sommer', fall: 'Herbst' };
let showAll = false;
let voteApi = '',
  seasonEntries = [],
  titles = [],
  showMediaIds = new Map(),
  people = [],
  state = null;
let priced = { days: [], shows: {} },
  prices = new Map(),
  request = 0,
  personRequest = 0;

const currentEntry = () => seasonEntries[$('stockSeason').selectedIndex] || null;
const seasonName = () => $('stockSeason').selectedOptions[0]?.textContent || '';
const day = v => germanDate(new Date(typeof v === 'string' ? v + 'T12:00:00' : v));
// "|| 0" turns -0 into 0; a real minus sign like everywhere else on the page
const number = (n, options) => (n || 0).toLocaleString('de-DE', options).replace('-', '−');
const taler = n => number(Math.round(n * 100) / 100, { maximumFractionDigits: 2 });
const kurs = n => number(n, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const pct = n => (n > 0 ? '+' : '') + number(Math.round(n * 10) / 10, { maximumFractionDigits: 1 }) + ' %';
const cls = n => (n > 0 ? 'up' : n < 0 ? 'down' : '');
const coverMediaId = cover => {
  const m = String(cover || '').match(/\/bx?(\d+)-/);
  return m ? Number(m[1]) : null;
};
const seasonFromSlug = slug => {
  const m = String(slug || '').match(/^(winter|spring|summer|fall)-(20\d{2})$/);
  return m ? `${SLUG_SEASON[m[1]]} ${m[2]}` : '';
};

// only for yourself: your AniList login or your PIN goes along (identity.js)
// V51: a read gives up after 15 seconds; a write is left alone (one that timed out may still have been saved)
async function call(path, body, person = '') {
  return helperCall(voteApi, path, body, person ? Identity.headers(person) : {}, () => {
    Identity.askSignIn($('stockIdentity'), () => loadSeason());
    return 'Nicht angemeldet: oben anmelden.';
  });
}

// a line chart as SVG (the area under it), with the dates and the low and high underneath as text
export function chart(values, { width = 600, height = 170, labels = [], spark = false, change } = {}) {
  if (!values.length) return '<p class="boerse-hint">Noch keine Kurse.</p>';
  const v = values.length === 1 ? [values[0], values[0]] : values;
  const min = Math.min(...v),
    max = Math.max(...v),
    pad = spark ? 2 : 6,
    span = max - min || 1;
  const x = i => pad + (i * (width - 2 * pad)) / (v.length - 1),
    y = n => height - pad - ((n - min) * (height - 2 * pad)) / span;
  const line = v.map((n, i) => `${x(i).toFixed(1)},${y(n).toFixed(1)}`).join(' ');
  // W31: a row's small curve takes the colour of the day's change shown next to it
  const trend = cls(change ?? v[v.length - 1] - v[0]) || 'flat';
  const svg = `<svg class="boerse-svg ${trend}${spark ? ' spark' : ''}" viewBox="0 0 ${width} ${height}" preserveAspectRatio="none" role="img" aria-label="Verlauf von ${taler(v[0])} auf ${taler(v[v.length - 1])}">
    <polygon points="${x(0)},${height} ${line} ${x(v.length - 1)},${height}" class="area"/><polyline points="${line}" class="line"/></svg>`;
  if (spark) return svg;
  return (
    svg +
    `<div class="boerse-axis"><span>${esc(labels[0] || '')}</span><span>Tief ${taler(min)} · Hoch ${taler(max)}</span><span>${esc(labels[labels.length - 1] || '')}</span></div>`
  );
}
// the portfolio's value day by day: trades, payouts and settled bet stakes replayed against each day's close
function valueHistory(account) {
  const trades = account?.trades || [],
    bets = account?.bets || [];
  return priced.days.map((d, i) => {
    let cash = CASH + (account?.carried || 0);
    const held = {};
    for (const t of trades)
      if (t.day <= d) {
        cash += -t.qty * t.price - t.fee;
        held[t.title] = (held[t.title] || 0) + t.qty;
      }
    for (const p of account?.payouts || []) if (p.day <= d) cash += p.amount;
    for (const b of bets) if (b.settledDay && b.settledDay <= d) cash -= b.stake;
    return (
      cash + Object.entries(held).reduce((n, [title, c]) => n + c * (priced.shows[title]?.closes?.[i] ?? PRICE), 0)
    );
  });
}
const change = title => {
  const c = priced.shows[title]?.closes || [];
  return c.length > 1 ? (c[c.length - 1] / c[c.length - 2] - 1) * 100 : 0;
};
const haltedToday = title => priced.shows[title]?.halted === berlinDay();

function legDescription(leg) {
  if (leg.kind === 'trend') return BET_TRENDS[leg.pick]?.label || leg.pick;
  if (leg.kind === 'over') return `Mindestens ${leg.target} %`;
  if (leg.kind === 'under') return `Unter ${leg.target} %`;
  return leg.pick || '';
}
function liveScoreNote(leg, phase) {
  const s =
    priced.shows[leg.title] || (leg.mediaId ? Object.values(priced.shows).find(x => x.id === leg.mediaId) : null);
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
function drawBets() {
  // season bets are placed in the Season Club; here you see yours, with the stakes they hold
  const myBets = (state?.account?.bets || []).slice().reverse();
  const openGroup = state?.betCount || 0;
  const clubOpen = seasonEntries.find(e => betWindow(e.name)?.open);
  $('stockBetBox').hidden = !myBets.length && !openGroup && !clubOpen;
  if ($('stockBetBox').hidden) return;
  $('stockBetBadge').textContent = openGroup
    ? `${openGroup} offene ${openGroup === 1 ? 'Wette' : 'Wetten'} in der Gruppe`
    : '';
  $('stockBetNote').textContent = clubOpen
    ? `Season-Wetten für ${clubOpen.name} gibt es im Season Club, bis ${day(betWindow(clubOpen.name).close - 1).replace(/\.$/, '')}. Der Einsatz kommt von deinem Börsen-Konto.`
    : 'Season-Wetten werden in der ersten Woche jeder Season im Season Club abgegeben.';
  // without own bets the box is just a pointer to the Season Club: one line
  const compact = !myBets.length;
  $('stockBetBox').classList.toggle('compact', compact);
  $('stockBetNote').hidden = compact;
  if (compact)
    $('stockBetBadge').textContent = [$('stockBetNote').textContent, $('stockBetBadge').textContent]
      .filter(Boolean)
      .join(' · ');

  // My bets list
  $('stockMyBetsBox').hidden = !myBets.length;
  $('stockMyBetsCount').textContent = myBets.length;
  $('stockMyBets').innerHTML = myBets
    .map(b => {
      const statusLabel =
        b.status === 'won'
          ? `<b class="up">Gewonnen +${taler(b.payout)} Taler</b>`
          : b.status === 'lost'
            ? `<b class="down">Verloren (−${taler(b.stake)})</b>`
            : b.status === 'void'
              ? `<b>Erstattet (${taler(b.payout)})</b>`
              : `<span>Offen · mögl. ${taler(b.potential)} Taler</span>`;
      if (b.type === 'daily') {
        const dir = b.pick === 'up' ? 'Höher ↑' : 'Tiefer ↓';
        const detail =
          b.status === 'open'
            ? `Basis: ${taler(b.refClose)} · Auswertung zum nächsten Schlusskurs`
            : `Basis ${taler(b.refClose)} → Schluss ${taler(b.resultClose ?? b.refClose)}`;
        return `<li class="${esc(b.status)}">
        <div class="boerse-bet-top"><b>Tages-Wette · ${esc(b.title)} (${dir})</b>${statusLabel}</div>
        <small class="boerse-hint">${day(b.placed)} · Einsatz ${taler(b.stake)} Taler · Quote ${taler(b.odds)}× · ${esc(detail)}</small>
      </li>`;
      }
      const isEarly = b.phase === 'early';
      const phaseTag = isEarly ? '3-Wochen-Wette' : 'Season-Ende';
      const kindLabel = (b.legs?.length || 0) > 1 ? `${phaseTag} · ${b.legs.length}er-Kombi` : phaseTag;
      const legHtml = (b.legs || [])
        .map(l => {
          const res =
            l.outcome === 'won'
              ? ' <b class="up">✓</b>'
              : l.outcome === 'lost'
                ? ' <b class="down">✕</b>'
                : l.outcome === 'void'
                  ? ' (ungültig)'
                  : liveScoreNote(l, b.phase);
          const endInfo = isEarly
            ? l.earlyScore != null
              ? ` (3W: ${l.earlyScore}%)`
              : ''
            : l.startScore != null && l.endScore != null
              ? ` (${l.startScore}% → ${l.endScore}%)`
              : l.endScore != null
                ? ` (Ende: ${l.endScore}%)`
                : '';
          return `<li><b>${esc(l.title)}</b>: ${esc(legDescription(l))}${esc(endInfo)}${res}</li>`;
        })
        .join('');
      return `<li class="${esc(b.status)}">
      <div class="boerse-bet-top"><b>${kindLabel} · ${taler(b.stake)} Taler @ ${taler(b.effectiveOdds || b.odds)}×</b>${statusLabel}</div>
      <ul class="boerse-bet-legs">${legHtml}</ul>
      <small class="boerse-hint">Abgegeben am ${day(b.placed)}${b.settledDay ? ` · ausgewertet ${day(b.settledDay)}` : isEarly ? ' · Auswertung nach 3 Wochen' : ' · Auswertung am Season-Ende'}</small>
    </li>`;
    })
    .join('');
}

function payoutHtml(p) {
  if (p.kind === 'game_compensation')
    return `Nachzahlung Tagesrätsel (${esc(p.day || '')}) <b class="up">+${taler(p.amount)}</b>`;
  if (p.kind === 'awards')
    return `Awards-Bonus: ${p.hits} Treffer mit deinen 12 Punkten <b class="up">+${taler(p.amount)}</b>`;
  if (p.kind === 'quiz') return `Anime-Quiz: ${p.score} von 5 richtig <b class="up">+${taler(p.amount)}</b>`;
  if (p.kind === 'cover') return `Cover-Rätsel: ${p.score} von 5 richtig <b class="up">+${taler(p.amount)}</b>`;
  if (p.kind === 'wordle')
    return `Titel-Rätsel (${p.level === 'extreme' ? 'Extrem' : p.level === 'hard' ? 'Schwer' : 'Normal'}) <b class="up">+${taler(p.amount)}</b>`;
  if (p.kind === 'duel') return `Score-Duell: ${p.score} von 10 richtig <b class="up">+${taler(p.amount)}</b>`;
  if (p.kind === 'synopsis')
    return `Inhalts-Rätsel (${p.tries === 1 ? '1. Versuch' : `${p.tries || '?'} Versuche`}) <b class="up">+${taler(p.amount)}</b>`;
  if (p.kind === 'vote')
    return `Season Preview: ${p.count || 1} ${p.count > 1 ? 'neue Stimmen' : 'neue Stimme'} <b class="up">+${taler(p.amount)}</b>`;
  if (p.kind === 'advent')
    return `Adventskalender: Türchen ${p.door || '?'} beantwortet <b class="up">+${taler(p.amount)}</b>`;
  if (p.kind === 'troddl') return `Troddl-Review geschrieben <b class="up">+${taler(p.amount)}</b>`;
  if (p.kind === 'gift')
    return `Gutschrift von ${esc(p.from || '')}: „${esc(p.text || '')}“ <b class="up">+${taler(p.amount)}</b>`;
  if (p.kind === 'award_dividend')
    return `Award-Dividende: ${esc((p.titles || []).join(', '))} <b class="up">+${taler(p.amount)}</b>`;
  if (p.kind === 'club_jar_hits')
    return `Prediction Jar: ${p.hits} von 4 richtig <b class="up">+${taler(p.amount)}</b>`;
  if (p.kind === 'club_jar') return `Season Club: Prediction Jar <b class="up">+${taler(p.amount)}</b>`;
  if (p.kind === 'club_draft') return `Season Club: 4er-Draft <b class="up">+${taler(p.amount)}</b>`;
  const betLabel =
    p.betType === 'daily' ? 'Tages-Wette' : p.betType === 'early' ? '3-Wochen-Wette' : 'Season-Ende-Wette';
  if (p.kind === 'bet') return `Wette gewonnen (${betLabel}) <b class="up">+${taler(p.amount)}</b>`;
  if (p.kind === 'bet_refund') return `Wette erstattet (${betLabel}) <b>+${taler(p.amount)}</b>`;
  return `Dividende ${Math.abs(p.shares)}× ${esc(p.title)} <b class="${cls(p.amount)}">${p.amount > 0 ? '+' : ''}${taler(p.amount)}</b>${p.shares < 0 ? ' <small>(Leerverkauf zahlt)</small>' : ''}`;
}

function draw() {
  const entry = currentEntry();
  const win = tradingWindow(seasonName()),
    running = win && (state ? state.open : win.open),
    hours = marketOpen();
  const bw = state?.betting || betWindow(seasonName());
  const open = !!state?.open && !!state?.account && hours,
    ordering = !!state?.open && !!state?.account;
  const close = priced.days.length ? ' · Schlusskurs vom ' + day(priced.days[priced.days.length - 1]) : '';
  $('stockWindow').textContent = !win
    ? ''
    : !running
      ? Date.now() < win.from
        ? `Handel öffnet am ${day(win.from)}` + (bw?.open ? ` · Season-Wetten jetzt offen!` : '')
        : 'Die Season ist vorbei · Endstand'
      : hours
        ? `Börse geöffnet bis ${CLOSE_HOUR}:00${close}`
        : `Börse geschlossen · öffnet um ${OPEN_HOUR}:00${close}`;
  // the week after a season change: the season before still trades until its buyback, one click away
  const before =
    inSeason(seasonName()) &&
    seasonEntries.find(
      e =>
        e.name !== seasonName() &&
        !inSeason(e.name) &&
        tradingWindow(e.name)?.open &&
        seasonStart(e.name) < seasonStart(seasonName())
    );
  if (before) {
    const link = document.createElement('a');
    link.href = '?season=' + encodeURIComponent(before.name);
    link.textContent = `${before.name} läuft noch bis ${day(tradingWindow(before.name).to - 1)}`;
    $('stockWindow').append(' · ', link);
  }
  const a = state?.account || { cash: CASH, pending: [], holdings: {}, trades: [], bets: [] };
  const locked = betsLockedSum(a);
  const value = accountValue(a, prices);
  $('stockWallet').hidden = !state?.account;
  $('stockCash').textContent = taler(a.cash ?? CASH);
  $('stockPending').textContent = taler(pendingSum(a));
  $('stockLockedBox').hidden = locked <= 0;
  $('stockLocked').textContent = taler(locked);
  $('stockValue').textContent = taler(value);
  // the season's profit: from what it started with (1000 + the carry from the season before), without game Taler
  const mine = (state?.ranking || []).find(r => r.person === $('stockPerson').value);
  const gain = mine?.profit ?? value - CASH - (a.carried || 0) - (a.earned || 0);
  $('stockGain').textContent = (gain >= 0 ? '+' : '') + taler(gain);
  $('stockGain').className = cls(gain);
  const all = (state?.allTime || []).find(r => r.person === $('stockPerson').value);
  $('stockTresorBox').hidden = !(all?.tresor > 0);
  $('stockTresor').textContent = taler(all?.tresor || 0);
  $('stockCarryNote').hidden = !a.carried;
  drawGifts();
  const moved = Object.entries(a.carriedShares || {});
  $('stockCarryNote').textContent = a.carried
    ? `Start dieser Season: 1.000 Taler neu + ${taler(a.carriedCash ?? a.carried)} Übertrag aus ${a.carriedFrom}${moved.length ? ` + weiterlaufende Aktien: ${moved.map(([t, c]) => `${c}× ${t}`).join(', ')}` : ''}.`
    : '';
  // last two weeks of trading: what will go along into the next season and what stays as the Tresor
  const ending = !!state?.account && win?.open && Date.now() >= win.to - 14 * 86400000;
  const money = Math.max(0, (a.cash ?? CASH) + pendingSum(a));
  $('stockCarryNext').hidden = !ending;
  $('stockCarryNext').textContent = ending
    ? `Handelsende am ${day(win.to - 1)}: bis zu ${taler(CARRY)} Bargeld gehen mit in die nächste Season, der Rest kommt in den Tresor. Stand jetzt: ${taler(Math.min(CARRY, money))} mit, ${taler(Math.max(0, money - CARRY))} Tresor (Aktien, die nicht weiterlaufen, werden vorher noch zurückgekauft).`
    : '';
  // the depot's value from the close before the first trade on; shown once there are two days to compare
  const firstTrade = (a.trades || []).map(t => t.day).sort()[0];
  const from = firstTrade ? priced.days.findIndex(d => d >= firstTrade) : -1,
    start = Math.max(0, from - 1);
  const history = valueHistory(a).slice(start);
  $('stockChartBox').hidden = from < 0 || history.length < 2;
  if (!$('stockChartBox').hidden)
    $('stockChart').innerHTML = chart(history, { labels: priced.days.slice(start).map(day) });

  drawBets();

  const upcomingOnly = !!entry?.upcoming && !priced.days.length;
  $('stockListHead').hidden = upcomingOnly;
  $('stockList').hidden = upcomingOnly;
  if (upcomingOnly) {
    $('stockMore').hidden = true;
  } else {
    const holdings = a.holdings || {};
    const entriesByTitle = entryPrices(holdings, a.trades || []);
    // Q28: sorted by holding (default), price, today's change or name; "Nur meine" keeps your shows only
    const by = $('stockSort').value;
    const order =
      by === 'price'
        ? (x, y) => (prices.get(y) ?? PRICE) - (prices.get(x) ?? PRICE)
        : by === 'change'
          ? (x, y) => change(y) - change(x)
          : by === 'name'
            ? () => 0
            : (x, y) =>
                Math.abs(holdings[y] || 0) - Math.abs(holdings[x] || 0) ||
                (prices.get(y) ?? PRICE) - (prices.get(x) ?? PRICE);
    const sorted = [...titles].sort((x, y) => order(x, y) || x.localeCompare(y, 'de'));
    const q = $('stockSearch').value.trim().toLocaleLowerCase('de');
    const mine = t => holdings[t] || (a.orders || []).some(o => o.title === t);
    const onlyMine = $('stockMine').getAttribute('aria-pressed') === 'true';
    const listed = q
      ? sorted.filter(t => t.toLocaleLowerCase('de').includes(q))
      : onlyMine
        ? sorted.filter(mine)
        : showAll || by
          ? sorted.slice(0, showAll ? Infinity : LIST_TOP + sorted.filter(mine).length)
          : [...sorted.filter(mine), ...sorted.filter(t => !mine(t)).slice(0, LIST_TOP)];
    $('stockMore').hidden = !!q || onlyMine || sorted.length <= LIST_TOP + sorted.filter(mine).length;
    $('stockMore').textContent = showAll ? 'Weniger zeigen' : `Alle ${sorted.length} Kurse zeigen`;
    $('stockSearch').hidden = sorted.length <= LIST_TOP;
    $('stockList').innerHTML =
      listed
        .map(title => {
          const s = priced.shows[title] || {},
            price = prices.get(title) ?? PRICE,
            have = holdings[title] || 0,
            ch = change(title),
            halt = haltedToday(title),
            collect = new Set(state?.account?.collect || []);
          const entryP = entriesByTitle.get(title);
          const gain = entryP == null ? null : Math.round((price - entryP) * have * 100) / 100;
          const gainPct = entryP > 0 ? Math.round((gain / (entryP * Math.abs(have))) * 1000) / 10 : null;
          const meta = [
            s.ratings ? `${s.ratings} ${s.ratings === 1 ? 'Bewertung' : 'Bewertungen'}` : '',
            s.drops ? `<b class="down">${s.drops}× gedroppt</b>` : ''
          ]
            .filter(Boolean)
            .join(' · ');
          return `<div class="boerse-row${have ? ' owned' : ''}${have < 0 ? ' short' : ''}" data-title="${esc(title)}">
        <button type="button" class="boerse-title" data-chart title="${esc(title)}"><span class="boerse-name">${esc(title)}</span>${meta || halt ? `<small>${meta}${halt ? (meta ? ' · ' : '') + '<b class="down">ausgesetzt</b>' : ''}</small>` : ''}</button>
        <span class="boerse-spark" data-chart>${chart(s.closes || [PRICE], { width: 90, height: 28, spark: true, change: Math.round(ch * 10) / 10 })}</span>
        <span class="boerse-price">${kurs(price)}<small class="${cls(ch)}">${pct(Math.round(ch * 10) / 10)}</small>${entryP != null ? `<small class="boerse-entry" title="Durchschnittlicher Einstiegskurs je Aktie, ohne Gebühren">Ø ${have < 0 ? 'Short' : 'Kauf'} ${kurs(entryP)}</small><small class="boerse-position-change ${cls(gain)}" title="Wertentwicklung deiner Position, ohne Gebühren">${gain > 0 ? '+' : ''}${taler(gain)} Taler${gainPct == null ? '' : ` · ${pct(gainPct)}`}</small>` : ''}</span>
        <span class="boerse-have">${have > 0 && state?.open ? `<button type="button" class="boerse-keep" data-keep aria-pressed="${collect.has(title)}" title="${collect.has(title) ? 'Sammlerstück: bleibt am Season-Ende als Andenken (Klick: wieder normal)' : 'Als Sammlerstück behalten: am Season-Ende nicht zurückgekauft, sondern auf deinem Profil'}">${collect.has(title) ? '♥' : '♡'}</button>` : ''}${have ? `<b title="${have < 0 ? 'Leerverkauf' : 'Deine Aktien'}">${taler(have)}</b>` : ''}${open ? `<button type="button" class="pill" data-trade="buy"${halt ? ' disabled' : ''}>Kaufen</button><button type="button" class="pill" data-trade="sell"${halt && have <= 0 ? ' disabled' : ''} title="${have > 0 ? 'Verkaufen' : 'Leerverkauf: auf fallenden Kurs setzen'}">Verkaufen</button>` : ''}${ordering ? `<button type="button" class="pill" data-trade="limit" title="Kaufen oder verkaufen, sobald ein Schlusskurs dein Limit erreicht">Limit</button>` : ''}</span>
      </div>`;
        })
        .join('') ||
      `<p class="boerse-hint">${q ? 'Keine Serie mit „' + esc(q) + '“.' : 'Für diese Season gibt es noch keine Kurse.'}</p>`;
    $('stockQty').closest('label').hidden = !open;
    const sellable = Object.entries(holdings).filter(([t, c]) => c > 0 && !(state?.account?.collect || []).includes(t));
    $('stockSellAll').hidden = !open || !sellable.length;
  }

  const trades = state?.account?.trades || [],
    payouts = state?.account?.payouts || [];
  const betEntries = (state?.account?.bets || []).map(b => ({
    day: b.placed,
    html: `Wette gesetzt (${b.type === 'daily' ? `Tages-Wette ${esc(b.title)} ${b.pick === 'up' ? '↑' : '↓'}` : b.legs?.length > 1 ? `${b.phase === 'early' ? '3-Wochen' : 'Season-Ende'} ${b.legs.length}er-Kombi` : `${b.phase === 'early' ? '3-Wochen-Wette' : 'Season-Ende-Wette'} ${esc(b.legs?.[0]?.title || '')}`}) <b class="down">−${taler(b.stake)}</b> <small>(${taler(b.odds)}×)</small>`
  }));
  $('stockTradesBox').hidden = !trades.length && !payouts.length && !betEntries.length;
  const entries = [
    ...trades.map(t => ({
      day: t.day,
      html: `${t.qty > 0 ? 'Kauf' : 'Verkauf'} ${Math.abs(t.qty)}× ${esc(t.title)} zu ${taler(t.price)} <small>(+${t.fee} Gebühr${t.limit ? ` · Limit ${taler(t.limit)}` : ''})</small>`
    })),
    ...betEntries,
    ...payouts.map(p => ({ day: p.day, html: payoutHtml(p) }))
  ].sort((a, b) => b.day.localeCompare(a.day));
  $('stockTrades').innerHTML = entries.map(e => `<li><span>${day(e.day)}</span> ${e.html}</li>`).join('');
  // open limit orders (with "Streichen") and the ones that couldn't be carried out
  const orders = state?.account?.orders || [],
    failed = (state?.account?.orderLog || [])
      .filter(o => o.status === 'failed')
      .slice(-3)
      .reverse();
  $('stockOrdersBox').hidden = !orders.length && !failed.length;
  $('stockOrders').innerHTML =
    orders
      .map(
        o => `<li><span>${o.qty > 0 ? 'Kauf' : 'Verkauf'} ${Math.abs(o.qty)}× <b>${esc(o.title)}</b> bei ${o.qty > 0 ? '≤' : '≥'} ${taler(o.limit)}</span>
      <small>seit ${day(o.placed)} · jetzt ${taler(prices.get(o.title) ?? PRICE)}</small><button type="button" class="pill" data-cancel="${esc(o.id)}">Streichen</button></li>`
      )
      .join('') +
    failed
      .map(
        o =>
          `<li class="failed"><span>${o.qty > 0 ? 'Kauf' : 'Verkauf'} ${Math.abs(o.qty)}× <b>${esc(o.title)}</b> zu ${taler(o.price)}</span><small>${day(o.day)} nicht ausgeführt: ${esc(o.reason || '')}</small></li>`
      )
      .join('');
  const board = state?.ranking || [];
  $('stockBoard').hidden = !board.length;
  const held = new Map((state?.portfolios || []).map(p => [p.person, p.holdings]));
  // ranked by trading profit; the account's whole value (with Taler from games) in small print
  $('stockRanking').innerHTML = board
    .map(r => {
      const profit = r.profit ?? r.value - CASH;
      return `<li><b><a class="boerse-who" href="profil.html?p=${encodeURIComponent(r.person)}">${esc(r.person)}</a></b><span>${profit >= 0 ? '+' : '−'}${taler(Math.abs(profit))} Taler <small class="${cls(profit)}">${pct(Math.round((profit / (CASH + (r.carried || 0))) * 1000) / 10)}</small></span>
    <small class="boerse-hint">Konto ${taler(r.value)} Taler${r.stocks != null ? ` · Aktien ${taler(r.stocks)} · Bargeld ${taler(r.cash)}` : ''}${r.earned ? ` · davon ${taler(r.earned)} aus Spielen` : ''}</small>
    ${
      held.has(r.person)
        ? `<small class="boerse-holdings">${Object.entries(held.get(r.person))
            .sort((x, y) => Math.abs(y[1]) - Math.abs(x[1]))
            .map(([t, c]) => `${c}× ${esc(t)}`)
            .join(' · ')}</small>`
        : ''
    }</li>`;
    })
    .join('');
  const allTime = state?.allTime || [];
  $('stockAllTime').innerHTML = allTime
    .map(
      r => `<li><b><a class="boerse-who" href="profil.html?p=${encodeURIComponent(r.person)}">${esc(r.person)}</a></b><span>${r.profit >= 0 ? '+' : '−'}${taler(Math.abs(r.profit))} Taler</span>
    <small class="boerse-hint">${r.seasons} ${r.seasons === 1 ? 'Season' : 'Seasons'}${r.tresor > 0 ? ` · Tresor ${taler(r.tresor)}` : ''}</small></li>`
    )
    .join('');
}

// What moved the last close (tools/boerse-prices.mjs keeps its parts as `why`, closeParts in boerse-core.mjs)
function whyHtml(s, closes) {
  const w = s.why;
  if (!w || w.day !== priced.days.at(-1) || closes.length < 2) return '';
  const signed = n => `<b class="${cls(n)}">${n > 0 ? '+' : n < 0 ? '−' : '±'}${taler(Math.abs(n))}</b>`;
  const rows = [
    [
      `Richtung fairer Wert (${taler(w.fair)})`,
      w.toFair,
      'AniList-Wertung, eure Bewertungen und Troddl; der Kurs geht jeden Tag ein Drittel des Weges dorthin'
    ],
    ['AniList-Schwung', w.momentum, 'neue Mitglieder und Trending, höchstens ±3 %'],
    [
      w.newDrops?.length ? 'Drop: ' + w.newDrops.join(', ') : 'Neue Drops',
      w.drops,
      'je früher gedroppt, desto stärker'
    ],
    ['Nachfrage', w.demand, 'gekaufte minus verkaufte Aktien des Tages, 0,3 % je Aktie, höchstens ±5 %'],
    ['Zufall', w.noise, '±1,5 % für alle gleich, mit Rundung']
  ];
  const change = closes.at(-1) - closes.at(-2);
  return `<h3>Was den Kurs am ${day(w.day)} bewegt hat</h3><table>${rows.map(([k, v, tip]) => `<tr title="${esc(tip)}"><td>${esc(k)}</td><td>${signed(v)}</td></tr>`).join('')}<tr class="sum"><td>Zusammen</td><td>${signed(Math.round(change * 100) / 100)}</td></tr></table>`;
}

function openChart(title) {
  const s = priced.shows[title] || {};
  $('stockDlgTitle').textContent = title;
  $('stockDlgChart').innerHTML = chart(s.closes || [PRICE], {
    labels: priced.days.slice(-(s.closes || []).length).map(day)
  });
  const closes = s.closes || [PRICE];
  $('stockDlgFacts').innerHTML = [
    ['Kurs', kurs(closes[closes.length - 1])],
    ['Heute', pct(Math.round(change(title) * 10) / 10)],
    ['Seit Start', pct(Math.round((closes[closes.length - 1] / closes[0] - 1) * 1000) / 10)],
    ['Hoch / Tief', `${kurs(Math.max(...closes))} / ${kurs(Math.min(...closes))}`],
    [
      'AniList-Wertung',
      s.score
        ? (s.earlyScore ?? s.startScore) != null && (s.earlyScore ?? s.startScore) !== s.score
          ? `${s.score} % (3W ${s.earlyScore ?? s.startScore} %)`
          : s.score + ' %'
        : '–'
    ],
    ['AniList-Mitglieder', s.members ? s.members.toLocaleString('de-DE') : '–'],
    ['Eure Bewertungen', s.ratings || 0],
    ['Drops', s.drops || 0]
  ]
    .map(([k, v]) => `<li><small>${k}</small><b>${esc(String(v))}</b></li>`)
    .join('');
  $('stockDlgWhy').innerHTML = whyHtml(s, closes);
  $('stockDlg').showModal();
}

$('stockList').addEventListener('click', async e => {
  const row = e.target.closest('[data-title]');
  if (!row) return;
  const title = row.dataset.title;
  if (e.target.closest('[data-chart]')) {
    openChart(title);
    return;
  }
  if (e.target.closest('[data-keep]')) {
    const on = !(state?.account?.collect || []).includes(title);
    try {
      const r = await call(
        '/stocks/collect',
        { season: seasonName(), person: $('stockPerson').value, title, on },
        $('stockPerson').value
      );
      state = { ...state, account: r.account };
      say(
        on
          ? `${title} ist jetzt ein Sammlerstück: am Season-Ende bleibt es dir als Andenken (auf deinem Profil).`
          : `${title} ist wieder eine normale Aktie.`
      );
      draw();
    } catch (err) {
      say('Nicht geändert: ' + err.message);
    }
    return;
  }
  const b = e.target.closest('[data-trade]');
  if (!b || !state?.open) return;
  if (b.dataset.trade === 'limit') {
    openOrder(title);
    return;
  }
  const price = prices.get(title) ?? PRICE;
  // Q29: Max buys what the cash allows with the fee, and sells everything held
  const max = $('stockMax').getAttribute('aria-pressed') === 'true';
  const most =
    b.dataset.trade === 'sell'
      ? Math.max(0, state.account?.holdings?.[title] || 0)
      : Math.floor(((state.account?.cash ?? CASH) - FEE) / price);
  if (max && most < 1) {
    say(b.dataset.trade === 'sell' ? `Du hältst keine ${title}.` : 'Dein Bargeld reicht für keine Aktie.');
    return;
  }
  const qty =
    Math.max(1, Math.min(50, max ? most : Math.round(Number($('stockQty').value) || 1))) *
    (b.dataset.trade === 'sell' ? -1 : 1);
  const short = qty < 0 && (state.account?.holdings?.[title] || 0) + qty < 0;
  if (
    short &&
    !(await askConfirm(
      `Leerverkauf: Du verkaufst ${-qty}× ${title}, die du nicht (alle) hast. Fällt der Kurs, gewinnst du; steigt er, verlierst du. Weiter?`,
      'Leerverkaufen'
    ))
  )
    return;
  row.querySelectorAll('button[data-trade]').forEach(x => {
    x.disabled = true;
  });
  say('Order wird ausgeführt …', true);
  const turn = request,
    personTurn = personRequest;
  try {
    const r = await call(
      '/stocks/trade',
      { season: seasonName(), person: $('stockPerson').value, title, qty },
      $('stockPerson').value
    );
    if (turn !== request || personTurn !== personRequest) return;
    state = { ...state, account: r.account };
    say(
      `${qty > 0 ? 'Gekauft' : 'Verkauft'}: ${Math.abs(qty)}× ${title} zu ${taler(r.price ?? price)} (+${FEE} Taler Gebühr)${qty < 0 ? '. Das Geld ist ab morgen verfügbar.' : '.'}`
    );
    loadPerson(false);
  } catch (err) {
    if (turn !== request || personTurn !== personRequest) return;
    say('Nicht ausgeführt: ' + err.message);
    draw();
  }
});

// Limit-Order dialog: buy when the close falls to the limit, sell when it rises to it
let orderTitle = '';
function drawOrderHint() {
  const price = prices.get(orderTitle) ?? PRICE,
    buy = $('stockOrderSide').value === 'buy',
    limit = Number($('stockOrderLimit').value);
  const qty = Math.max(1, Math.min(50, Math.round(Number($('stockOrderQty').value) || 1)));
  const reached = limit > 0 && (buy ? price <= limit : price >= limit);
  $('stockOrderHint').textContent = !(limit > 0)
    ? ''
    : reached
      ? `Der Kurs (${taler(price)}) erreicht das Limit schon: ${buy ? 'kauf' : 'verkauf'} einfach direkt.`
      : `Wird beim ersten Schlusskurs ${buy ? 'von höchstens' : 'von mindestens'} ${taler(limit)} ausgeführt: ${qty}× für etwa ${taler(qty * limit)} Taler (+${FEE} Gebühr).`;
  $('stockOrderPlace').disabled = !(limit > 0) || reached;
}
function openOrder(title) {
  orderTitle = title;
  const price = prices.get(title) ?? PRICE;
  $('stockOrderTitle').textContent = 'Limit-Order · ' + title;
  $('stockOrderNow').textContent =
    `Aktueller Kurs: ${taler(price)} Taler. Ausgeführt wird zum Schlusskurs des Tages, an dem das Limit erreicht wird.`;
  $('stockOrderSide').value = 'buy';
  $('stockOrderLimit').value = String(Math.max(1, Math.floor(price * 0.95)));
  $('stockOrderQty').value = $('stockQty').value || '1';
  drawOrderHint();
  $('stockOrderDlg').showModal();
}
$('stockOrderSide').onchange = () => {
  const price = prices.get(orderTitle) ?? PRICE;
  $('stockOrderLimit').value = String(
    $('stockOrderSide').value === 'buy' ? Math.max(1, Math.floor(price * 0.95)) : Math.ceil(price * 1.05)
  );
  drawOrderHint();
};
$('stockOrderLimit').oninput = $('stockOrderQty').oninput = drawOrderHint;
$('stockOrderForm').addEventListener('submit', async e => {
  if (e.submitter?.value !== 'place') return;
  e.preventDefault();
  const qty =
    Math.max(1, Math.min(50, Math.round(Number($('stockOrderQty').value) || 1))) *
    ($('stockOrderSide').value === 'sell' ? -1 : 1);
  const limit = Math.round(Number($('stockOrderLimit').value) * 100) / 100;
  $('stockOrderPlace').disabled = true;
  const turn = request,
    personTurn = personRequest;
  try {
    const r = await call(
      '/stocks/order',
      { season: seasonName(), person: $('stockPerson').value, title: orderTitle, qty, limit },
      $('stockPerson').value
    );
    if (turn !== request || personTurn !== personRequest) return;
    state = { ...state, account: r.account };
    $('stockOrderDlg').close();
    say(
      `Limit-Order aufgegeben: ${qty > 0 ? 'Kauf' : 'Verkauf'} ${Math.abs(qty)}× ${orderTitle} bei ${qty > 0 ? '≤' : '≥'} ${taler(limit)}.`
    );
    draw();
  } catch (err) {
    if (turn !== request || personTurn !== personRequest) return;
    $('stockOrderHint').textContent = 'Nicht aufgegeben: ' + err.message;
    $('stockOrderPlace').disabled = false;
  }
});
$('stockOrders').addEventListener('click', async e => {
  const b = e.target.closest('[data-cancel]');
  if (!b) return;
  b.disabled = true;
  const turn = request,
    personTurn = personRequest;
  try {
    const r = await call(
      '/stocks/order/cancel',
      { season: seasonName(), person: $('stockPerson').value, id: b.dataset.cancel },
      $('stockPerson').value
    );
    if (turn !== request || personTurn !== personRequest) return;
    state = { ...state, account: r.account };
    say('Limit-Order gestrichen.');
    draw();
  } catch (err) {
    if (turn !== request || personTurn !== personRequest) return;
    say('Nicht gestrichen: ' + err.message);
    b.disabled = false;
  }
});

let sayTimer = 0;
function say(text, keep = false) {
  const box = $('stockMsg');
  box.textContent = text;
  box.classList.toggle('failed', /^Nicht /.test(text));
  clearTimeout(sayTimer);
  if (text && !keep)
    sayTimer = setTimeout(
      () => {
        box.textContent = '';
      },
      /^Nicht /.test(text) ? 9000 : 5000
    );
}
async function loadPerson(clear = true) {
  const seasonTurn = request,
    turn = ++personRequest,
    person = $('stockPerson').value,
    season = seasonName();
  const current = () => seasonTurn === request && turn === personRequest;
  if (clear) {
    state = null;
    draw();
  }
  Identity.draw($('stockIdentity'), person, () => loadPerson());
  const mine = Identity.canAct(person);
  try {
    const result = await call(
      '/stocks?all=1&season=' + encodeURIComponent(season) + (mine ? '&person=' + encodeURIComponent(person) : ''),
      null,
      mine ? person : ''
    );
    if (!current()) return;
    state = result;
    $('stockStatus').textContent = mine
      ? ''
      : 'Bestätige oben, dass du ' + person + ' bist, um dein Depot zu sehen, zu handeln und zu wetten.';
  } catch (err) {
    if (!current()) return;
    const publicState = mine ? await call('/stocks?season=' + encodeURIComponent(season)).catch(() => null) : null;
    if (!current()) return;
    state = publicState;
    $('stockStatus').textContent =
      mine && !passing(err)
        ? 'Nicht bestätigt: ' + err.message
        : failText(err, 'Die Börse ist gerade nicht erreichbar');
    if (passing(err)) retrySoon($('stockStatus'), () => loadPerson(false));
  }
  if (clear) say('');
  draw();
}
async function loadSeason() {
  const turn = ++request;
  const entry = currentEntry();
  showLoading($('stockStatus'), 'boerse', entry?.upcoming ? 'Lade nächste Season …' : 'Lade Kurse …');
  $('stockPerson').disabled = true;
  state = null;
  titles = [];
  showMediaIds = new Map();
  draw();
  try {
    const planTab = entry?.tab || seasonEntries.find(e => e.tab)?.tab || FALLBACK_TAB;
    const [plan, file] = await Promise.all([
      loadPlan(planTab),
      fetch('boerse-prices.json', { cache: 'no-cache' })
        .then(r => (r.ok ? r.json() : {}))
        .catch(() => ({}))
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
      titles = [
        ...new Set(
          [
            ...plan.shows
              .filter(s => !s.hidden || tradesHidden(seasonName()))
              .map(s => s.english || s.romaji)
              .filter(Boolean)
          ].filter(t => priced.shows[t] || !Object.keys(priced.shows).length)
        )
      ];
    }
    const wanted = $('stockPerson').value;
    people = voters(plan.people);
    $('stockPerson').replaceChildren(...people.map(p => new Option(p, p)));
    await Identity.ready;
    if (people.includes(wanted)) $('stockPerson').value = wanted;
    else {
      const me = ownPersonIn(people);
      if (me) $('stockPerson').value = me;
    }
    $('stockPerson').disabled = false;
    await loadPerson();
  } catch {
    if (turn !== request) return;
    $('stockStatus').textContent = 'Der Guckplan konnte nicht geladen werden.';
    retrySoon($('stockStatus'), () => turn === request && loadSeason());
  }
}
$('stockPerson').onchange = () => loadPerson();
// Gutschriften: only the owner's verified account gets the planned list (state.gifts), and with it this box
function drawGifts() {
  const box = $('stockGiftBox'),
    gifts = state?.gifts;
  box.hidden = !Array.isArray(gifts);
  if (box.hidden) return;
  const to = $('stockGiftTo'),
    keep = to.value;
  to.replaceChildren(new Option('Alle', '*'), ...people.map(p => new Option(p, p)));
  if (keep) to.value = keep;
  $('stockGiftList').innerHTML = gifts
    .map(
      g =>
        `<li><span>${new Date(g.on + 'T12:00:00').toLocaleDateString('de-DE', { day: 'numeric', month: 'short', year: 'numeric' })}${g.yearly ? ' (jährlich)' : ''}: ${g.amount} Taler an ${g.to === '*' ? 'alle' : esc(g.to)}, „${esc(g.text)}“</span><button type="button" class="pill" data-edit="${esc(g.id)}">Bearbeiten</button><button type="button" class="pill" data-gift="${esc(g.id)}">Löschen</button></li>`
    )
    .join('');
  const paid = state.giftsPaid || [];
  $('stockGiftPlannedHead').hidden = !gifts.length;
  $('stockGiftPaidHead').hidden = !paid.length;
  $('stockGiftPaid').innerHTML = paid
    .map(
      g =>
        `<li><span>${day(g.day)}: ${g.amount} Taler an ${g.to === '*' ? `alle (${g.people})` : esc(g.to)}, „${esc(g.text)}“</span></li>`
    )
    .join('');
}
// editing a planned gift: the form takes its values, "Speichern" replaces it (same id)
let giftEdit = '';
function giftEditing(g) {
  giftEdit = g?.id || '';
  $('stockGiftTo').value = g?.to || '*';
  $('stockGiftAmount').value = g?.amount ?? 50;
  $('stockGiftText').value = g?.text || '';
  $('stockGiftOn').value = g?.on || '';
  $('stockGiftOn').required = !!g;
  $('stockGiftYearly').checked = !!g?.yearly;
  $('stockGiftSubmit').textContent = g ? 'Speichern' : 'Gutschreiben';
  $('stockGiftCancel').hidden = !g;
}
$('stockGiftCancel').onclick = () => giftEditing(null);
async function giftCall(body) {
  const person = $('stockPerson').value;
  const r = await call('/stocks/gift', { person, ...body }, person);
  state = { ...state, gifts: r.gifts, ...(r.giftsPaid && { giftsPaid: r.giftsPaid }) };
  return r;
}
$('stockGiftForm').onsubmit = async e => {
  e.preventDefault();
  const amount = Math.round(Number($('stockGiftAmount').value)),
    text = $('stockGiftText').value.trim(),
    on = $('stockGiftOn').value,
    to = $('stockGiftTo').value;
  try {
    const r = await giftCall({
      to,
      amount,
      text,
      on,
      yearly: $('stockGiftYearly').checked,
      ...(giftEdit && { id: giftEdit })
    });
    say(
      r.paid.length
        ? `Gutgeschrieben: ${amount} Taler an ${r.paid.join(', ')}.`
        : `${giftEdit ? 'Geändert' : 'Geplant'} für den ${day(on)}.`
    );
    giftEditing(null);
    await loadPerson(false);
  } catch (err) {
    say('Nicht gutgeschrieben: ' + err.message);
  }
};
$('stockGiftList').onclick = async e => {
  const edit = e.target.closest('[data-edit]');
  if (edit) {
    giftEditing(state.gifts.find(g => g.id === edit.dataset.edit));
    $('stockGiftText').focus();
    return;
  }
  const b = e.target.closest('[data-gift]');
  if (!b) return;
  if (b.dataset.gift === giftEdit) giftEditing(null);
  try {
    await giftCall({ action: 'delete', id: b.dataset.gift });
    drawGifts();
  } catch (err) {
    say('Nicht gelöscht: ' + err.message);
  }
};
let wasOpen = marketOpen();
setInterval(() => {
  if (marketOpen() !== wasOpen) {
    wasOpen = marketOpen();
    draw();
  }
}, 30000);
$('stockSeason').onchange = loadSeason;
$('stockSearch').oninput = () => draw();
try {
  $('stockSort').value = localStorage.getItem('boerseSort') || '';
} catch {}
$('stockSort').onchange = () => {
  stash.set('boerseSort', $('stockSort').value);
  draw();
};
$('stockMyBetsBox').open = stash.get('boerseBetsOpen') !== '0';
$('stockMyBetsBox').ontoggle = () => stash.set('boerseBetsOpen', $('stockMyBetsBox').open ? '1' : '0');
$('stockMine').onclick = () => {
  $('stockMine').setAttribute('aria-pressed', String($('stockMine').getAttribute('aria-pressed') !== 'true'));
  draw();
};
$('stockMax').onclick = () => {
  const on = $('stockMax').getAttribute('aria-pressed') !== 'true';
  $('stockMax').setAttribute('aria-pressed', String(on));
  $('stockQty').disabled = on;
};
$('stockMore').onclick = () => {
  showAll = !showAll;
  draw();
};
// "Alles verkaufen": at the turn of the season, or whenever; Sammlerstücke stay
$('stockSellAll').onclick = async () => {
  const keep = state?.account?.collect || [];
  const list = Object.entries(state?.account?.holdings || {}).filter(([t, c]) => c > 0 && !keep.includes(t));
  if (
    !list.length ||
    !(await askConfirm(
      `Alle ${list.length} Serien zum heutigen Schlusskurs verkaufen (${list.length} Taler Gebühr)?${keep.length ? ` Deine Sammlerstücke (${keep.length}) bleiben.` : ''}`,
      'Alles verkaufen'
    ))
  )
    return;
  $('stockSellAll').disabled = true;
  try {
    const r = await call(
      '/stocks/sell-all',
      { season: seasonName(), person: $('stockPerson').value },
      $('stockPerson').value
    );
    state = { ...state, account: r.account };
    say(
      `Verkauft: ${r.sold.map(x => `${x.qty}× ${x.title}`).join(', ')}. Das Geld ist ab morgen verfügbar.${r.skipped.length ? ` Ohne Kurs, nicht verkauft: ${r.skipped.join(', ')}.` : ''}`
    );
    loadPerson(false);
  } catch (err) {
    say('Nicht verkauft: ' + err.message);
  } finally {
    $('stockSellAll').disabled = false;
    draw();
  }
};

(async () => {
  showLoading($('stockStatus'), 'boerse');
  voteApi = await votesApi();
  if (!voteApi) {
    $('stockStatus').textContent = 'Die Börse ist hier nicht eingerichtet.';
    return;
  }
  const [rawTabs, catalog] = await Promise.all([
    guckplanTabs().catch(() => []),
    fetch('seasons.json', { cache: 'no-cache' })
      .then(r => (r.ok ? r.json() : {}))
      .catch(() => ({}))
  ]);
  const tabs = rawTabs.length ? rawTabs : [FALLBACK_TAB];
  // the Börse opened with Herbst 2026: older Guckpläne have no market
  const entries = tabs
    .map(tab => ({ name: tabSeason(tab), tab, upcoming: false }))
    .filter(e => !(seasonStart(e.name) < seasonStart('Herbst 2026')));
  const haveNames = new Set(entries.map(e => e.name));
  const now = Date.now();
  // Upcoming seasons from seasons.json whose Season-Bet window is already open (e.g. Winter 2027)
  const upcoming = Object.entries(catalog.seasons || {})
    .map(([slug, shows]) => ({ name: seasonFromSlug(slug), slug, shows, upcoming: true }))
    .filter(
      e => e.name && !haveNames.has(e.name) && Array.isArray(e.shows) && e.shows.length && betWindow(e.name, now)?.open
    );
  seasonEntries = [...entries, ...upcoming];
  const names = seasonEntries.map(e => e.name);
  let pick = names.indexOf(new URLSearchParams(location.search).get('season'));
  // the calendar season first, like the games' Taler: Winter only once it has started, though it is listed earlier
  if (pick < 0) pick = names.findIndex(n => inSeason(n, now));
  if (pick < 0) pick = names.findIndex(n => tradingWindow(n, now)?.open);
  if (pick < 0) {
    const active = tabFor(tabs, now);
    pick = entries.findIndex(e => e.tab === active);
  }
  $('stockSeason').replaceChildren(...names.map((n, i) => new Option(n, String(i))));
  $('stockSeason').selectedIndex = Math.max(0, pick);
  pickSeason($('stockSeason'));
  $('stockSeason').disabled = false;
  loadSeason();
})();
