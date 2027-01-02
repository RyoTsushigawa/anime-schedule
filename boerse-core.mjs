// @ts-check
// Anime-Börse: the rules, without the page, shared by the page, the daily price job (tools/boerse-prices.mjs)
// and the tests. Trading runs the whole season; prices move once a day from AniList and the group's ratings.
// CARRY: at most this much cash goes along into the next season; the rest stays as the Tresor
export const CARRY = 1000;
export const CASH = 1000,
  PRICE = 100,
  FEE = 1,
  SHORT_LIMIT = 1000,
  HALT = 0.07;
const SEASON_MONTH = { Winter: 0, Frühling: 3, Sommer: 6, Herbst: 9 };
const DAYS = 14 * 86400000;
// midnight German time on the 1st of a month: summer time (UTC+2) from April to October, else UTC+1
export const berlinMonthStart = (year, month) => {
  const y = year + Math.floor(month / 12),
    m = ((month % 12) + 12) % 12;
  return Date.UTC(y, m, 1) - (m >= 3 && m <= 9 ? 7200000 : 3600000);
};
export function seasonStart(season) {
  const [name, year] = String(season).split(' ');
  if (!(name in SEASON_MONTH) || !/^\d{4}$/.test(year || '')) return null;
  return berlinMonthStart(Number(year), SEASON_MONTH[name]);
}
// trading: from 14 days before the season starts (the listing at 100) until a week after the next season starts
// (ratings of the last episodes still move the price before the buyback; the Awards close then too)
export function tradingWindow(season, now = Date.now()) {
  const start = seasonStart(season);
  if (start === null) return null;
  const [name, year] = String(season).split(' ');
  const from = start - DAYS,
    to = berlinMonthStart(Number(year), SEASON_MONTH[name] + 3) + 7 * 86400000;
  return { from, to, open: now >= from && now < to };
}
// the season the calendar is in (1 Jan, Apr, Jul, Oct, Berlin), though the next one is listed two weeks earlier
export function inSeason(season, now = Date.now()) {
  const win = tradingWindow(season, now);
  return !!win && win.from + DAYS <= now && now < win.to - 7 * 86400000;
}
// from Winter 2027 on, shows whose Guckplan row is hidden are traded too (Herbst 2026 was nearly over by then)
export const tradesHidden = season => (seasonStart(season) ?? 0) >= seasonStart('Winter 2027');
// opening hours: 8:00 to 24:00 German time, every day; the day's close is set after midnight
export const OPEN_HOUR = 8,
  CLOSE_HOUR = 24;
export const berlinHour = (time = Date.now()) =>
  Number(
    new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Berlin', hour: '2-digit', hourCycle: 'h23' }).format(
      new Date(time)
    )
  );
export const marketOpen = (time = Date.now()) => {
  const h = berlinHour(time);
  return h >= OPEN_HOUR && h < CLOSE_HOUR;
};
export const berlinDay = (time = Date.now()) =>
  new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Berlin' }).format(new Date(time));
export const prevDay = day => {
  const d = new Date(day + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
};
export const nextDay = day => {
  const d = new Date(day + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
};

// A drop clearly costs value, the earlier the more: dropped after the first episode counts as 0/100, at the very
// end as 40/100 (and never more than the score the person gave). Unknown length: a season of 12 episodes.
export const watchedShare = r => {
  const total = r.episodes > 0 ? r.episodes : Math.max(12, r.progress || 0);
  return Math.min(1, Math.max(0, ((r.progress || 0) - 1) / Math.max(1, total - 1)));
};
export function dropValue(r) {
  const value = Math.round(40 * watchedShare(r));
  return r.score > 0 ? Math.min(r.score, value) : value;
}
// the group's view of a show (0–100) and how many gave one, drops as above
export function groupScore(ratings) {
  const values = ratings
    .map(r => (r.status === 'DROPPED' ? dropValue(r) : r.score > 0 ? r.score : null))
    .filter(v => v !== null);
  return values.length
    ? { score: values.reduce((a, b) => a + b, 0) / values.length, count: values.length }
    : { score: null, count: 0 };
}
// the group's price alone (score × 2; nobody rated it: 100), as before the daily market

// What a share "should" be worth today: AniList's community score (70 counts as par) blended with the group's
// own ratings (60 counts as par), the group weighing more the more of you rated it (up to 75 %)
// The group's Troddl reviews (the average of those whose author watched the show, from the first review on) nudge
// it: 70 is neutral, every 4 points above or below
// move it by 1 %, at most ±5 % (90 → +5 %, 50 → −5 %).
export const troddlEffect = rating =>
  Number.isFinite(rating) ? Math.max(-0.05, Math.min(0.05, (rating - 70) / 400)) : 0;
export function fairValue({ community = null, group = null, groupCount = 0, troddl = null }) {
  const c = community ? community / 70 : 1;
  const g = groupCount ? group / 60 : c;
  const w = Math.min(0.75, 0.25 + 0.1 * groupCount);
  return PRICE * ((1 - w) * c + w * g) * (1 + troddlEffect(troddl));
}
// the same small noise for everyone: ±1.5 % from the day and the show
export function noise(seed) {
  let h = 2166136261;
  for (const ch of seed) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return (((h >>> 0) % 3001) / 1000 - 1.5) / 100;
}
// One day's close: a third of the way towards the fair value, AniList momentum (members gained, trending),
// a shock for every new drop in the group (the earlier, the harder), and the noise. Never below 1.
// demand: the day's net shares bought (minus sold) at the current price, 0.3 % each, at most ±5 % a day
export const DEMAND_STEP = 0.003,
  DEMAND_MAX = 0.05;
export const demandEffect = flow => Math.max(-DEMAND_MAX, Math.min(DEMAND_MAX, (Number(flow) || 0) * DEMAND_STEP));
export function nextClose(args) {
  return closeParts(args).close;
}
// The same close split into what moved it, in Taler from the day before (the Börse shows it under the graph):
// pull towards the fair value, AniList momentum, new drops, demand, noise (which also takes the rounding)
export function closeParts({
  prev,
  fair,
  popNow = 0,
  popBefore = 0,
  trending = 0,
  newDrops = [],
  seed = '',
  flow = 0
}) {
  const growth = popBefore > 0 ? popNow / popBefore - 1 : 0;
  const momentum = Math.max(-0.03, Math.min(0.03, growth * 3 + Math.min(trending, 200) / 10000));
  const toFair = (fair - prev) / 3,
    push = (fair * momentum) / 3;
  let price = prev + toFair + push;
  const beforeDrops = price;
  for (const d of newDrops) price *= 1 - (0.06 + 0.14 * (1 - watchedShare(d)));
  const drops = price - beforeDrops,
    demand = price * demandEffect(flow);
  price += demand;
  price *= 1 + noise(seed);
  const close = Math.max(1, Math.round(price * 100) / 100);
  const r = v => Math.round(v * 100) / 100;
  const parts = { fair: r(fair), toFair: r(toFair), momentum: r(push), drops: r(drops), demand: r(demand) };
  parts.noise = r(close - prev - parts.toFair - parts.momentum - parts.drops - parts.demand);
  return { close, parts };
}
// circuit breaker: a fall of 7 % or more at a day's close halts trading in that show the next trading day;
// selling shares you own still works then (no buying, no short sale), and it doesn't push the next close
export const halted = (close, prev) => prev > 0 && close <= prev * (1 - HALT);
export const HALTED =
  'Handel ausgesetzt: Kurs um 7 % oder mehr gefallen (Circuit Breaker). Eigene Aktien verkaufen geht.';

// accounts (the votes helper keeps them): unsettled money becomes cash from its day on (T+1)
export function settle(account, today) {
  const ready = (account.pending || []).filter(p => p.on <= today);
  return {
    ...account,
    cash: Math.round(((account.cash ?? CASH) + ready.reduce((n, p) => n + p.amount, 0)) * 100) / 100,
    pending: (account.pending || []).filter(p => p.on > today)
  };
}
export const pendingSum = account => (account.pending || []).reduce((n, p) => n + p.amount, 0);
export const betsLockedSum = account =>
  (account.bets || []).reduce((n, b) => n + (b.status === 'open' ? b.stake || 0 : 0), 0);
export const holdingsValue = (holdings, prices) =>
  Object.entries(holdings || {}).reduce((n, [t, c]) => n + c * (prices.get(t) ?? PRICE), 0);
export const accountValue = (account, prices) =>
  (account.cash ?? CASH) + pendingSum(account) + betsLockedSum(account) + holdingsValue(account.holdings, prices);
// the portfolio's value day by day: trades, payouts and settled bet stakes replayed against each day's close
export function valueHistory(account, season) {
  const { trades = [], bets = [], payouts = [] } = account,
    { days } = season;
  const at = (d, i) => {
    let cash = CASH + (account.carriedCash ?? account.carried ?? 0);
    const held = { ...account.carriedShares };
    for (const t of trades)
      if (t.day <= d) {
        cash += -t.qty * t.price - t.fee;
        held[t.title] = (held[t.title] || 0) + t.qty;
      }
    for (const p of payouts) if (p.day <= d) cash += p.amount;
    for (const b of bets) if (b.settledDay && b.settledDay <= d) cash -= b.stake;
    return (
      cash + Object.entries(held).reduce((n, [title, c]) => n + c * (season.shows[title]?.closes?.[i] ?? PRICE), 0)
    );
  };
  // the account keeps only its last 60 payouts: what the older ones brought is spread evenly over the days before them
  const missing = accountValue(account, latestPrices(season)) - at('9999', days.length - 1),
    oldest = payouts.map(p => p.day).sort()[0] ?? '9999',
    before = days.filter(d => d < oldest).length + 1;
  return days.map((d, i) => at(d, i) + missing * Math.min(1, (i + 1) / before));
}
export const shortExposure = (holdings, prices) =>
  Object.entries(holdings || {}).reduce((n, [t, c]) => n + (c < 0 ? -c * (prices.get(t) ?? PRICE) : 0), 0);
// a trade, checked as the votes helper does: buy (qty > 0) from settled cash plus the fee; sell (qty < 0) gives
// money the next day minus the fee; selling more than you hold is a short sale, up to 1000 Taler in shorts
export function trade(account, { title, qty, price, today, halt = false }, prices) {
  if (!Number.isInteger(qty) || qty === 0 || Math.abs(qty) > 50) throw new Error('Ungültige Anzahl.');
  const a = settle(account, today);
  const holdings = { ...(a.holdings || {}) };
  const after = (holdings[title] || 0) + qty;
  if (halt && (qty > 0 || after < 0)) throw new Error(HALTED);
  if (qty > 0) {
    const cost = qty * price + FEE;
    if (cost > a.cash + 1e-9)
      throw new Error('Nicht genug verfügbare Taler (Verkäufe werden erst am nächsten Tag gutgeschrieben).');
    a.cash = Math.round((a.cash - cost) * 100) / 100;
  } else {
    const amount = Math.round((-qty * price - FEE) * 100) / 100;
    a.pending = [...a.pending, { amount, on: nextDay(today) }];
  }
  if (after) holdings[title] = after;
  else delete holdings[title];
  // only a trade that opens or grows a short: rising prices alone can lift the shorts over the limit
  if (qty < 0 && after < 0 && shortExposure(holdings, new Map([...prices, [title, price]])) > SHORT_LIMIT + 1e-9)
    throw new Error('Leerverkäufe höchstens bis 1000 Taler.');
  a.holdings = holdings;
  a.trades = [...(a.trades || []), { day: today, title, qty, price, fee: FEE }].slice(-200);
  return a;
}
// everyone's value, best first
export const ranking = (accounts, prices) =>
  accounts
    .map(a => ({ person: a.person, value: Math.round(accountValue(a, prices) * 100) / 100 }))
    .sort((a, b) => b.value - a.value || a.person.localeCompare(b.person, 'de'));
// the latest close per show from boerse-prices.json for one season
export const latestPrices = season =>
  new Map(Object.entries(season?.shows || {}).map(([t, s]) => [t, s.closes?.[s.closes.length - 1] ?? PRICE]));
// Dividends: every Sunday's close pays a share of the price, by how much the group likes the show (its own
// ratings, 0–100): 80+ 2 %, 70+ 1.5 %, 60+ 1 %, 50+ 0.5 %, else nothing. Short sellers pay it.
export function dividendRate(group, count = 1) {
  if (!count || group == null) return 0;
  return group >= 80 ? 0.02 : group >= 70 ? 0.015 : group >= 60 ? 0.01 : group >= 50 ? 0.005 : 0;
}
export const isSunday = day => new Date(day + 'T12:00:00Z').getUTCDay() === 0;
// the Awards bonus: Taler per category whose winner got your 12 points (paid at "Auflösen")
export const AWARD_BONUS = 20,
  AWARD_BONUS_CAP = 400;

// Season bets (Season Club), placed at the start of the season, one tip each: the big bet on a show's AniList score
// at the end of the season and a small one on its score after 3 weeks (frozen then). Bets from before (trend and
// combo bets, daily close bets) still settle as placed.
// a small gamble, not a money press: at most 3 shows per person and season, modest stakes
export const BET_MIN = 10,
  BET_MAX = 200,
  BET_EARLY_MAX = 50,
  BET_SHOWS = 3,
  BET_LIMIT = 15,
  BET_COMBO_MAX_LEGS = 3,
  BET_COMBO_MAX_ODDS = 15;
export const BET_EARLY_WINDOW_DAYS = 7,
  BET_FREEZE_DAYS = 21,
  BET_WINDOW_DAYS = BET_FREEZE_DAYS;
export const BET_TRENDS = {
  up_big: { label: 'Steigt stark (+3 oder mehr)', odds: 3.2 },
  up: { label: 'Steigt (+1 oder mehr)', odds: 2.0 },
  flat: { label: 'Bleibt stabil (−1 bis +1)', odds: 2.2 },
  down: { label: 'Fällt (−1 oder mehr)', odds: 2.0 },
  down_big: { label: 'Stürzt ab (−3 oder mehr)', odds: 3.2 }
};
export const BET_TARGETS = {
  over: { 70: 1.6, 75: 1.9, 80: 2.6, 85: 4.0 },
  under: { 60: 3.4, 65: 2.2, 70: 1.8, 75: 1.6 }
};
export const BET_TARGET_OPTIONS = [
  { kind: 'over', target: 70, label: 'Mindestens 70 %', odds: 1.6 },
  { kind: 'over', target: 75, label: 'Mindestens 75 %', odds: 1.9 },
  { kind: 'over', target: 80, label: 'Mindestens 80 %', odds: 2.6 },
  { kind: 'over', target: 85, label: 'Mindestens 85 %', odds: 4.0 },
  { kind: 'under', target: 75, label: 'Unter 75 %', odds: 1.6 },
  { kind: 'under', target: 70, label: 'Unter 70 %', odds: 1.8 },
  { kind: 'under', target: 65, label: 'Unter 65 %', odds: 2.2 },
  { kind: 'under', target: 60, label: 'Unter 60 %', odds: 3.4 }
];
export function earlyFreezeDay(season) {
  const start = seasonStart(season);
  return start === null ? null : berlinDay(start + BET_FREEZE_DAYS * 86400000);
}
export function betWindow(season, now = Date.now()) {
  const start = seasonStart(season);
  if (start === null) return null;
  const earlyClose = start + BET_EARLY_WINDOW_DAYS * 86400000;
  const freezeAt = start + BET_FREEZE_DAYS * 86400000;
  return {
    start,
    earlyClose,
    earlyOpen: now < earlyClose,
    freezeAt,
    freezeDay: berlinDay(freezeAt),
    frozen: now >= freezeAt,
    // both bets are made in the season's first week
    close: earlyClose,
    open: now < earlyClose
  };
}
export function betLegOdds(leg) {
  if (!leg || typeof leg !== 'object') return null;
  if (leg.kind === 'trend') return BET_TRENDS[leg.pick]?.odds ?? null;
  if (leg.kind === 'over' || leg.kind === 'under') return BET_TARGETS[leg.kind]?.[Number(leg.target)] ?? null;
  return null;
}
export function betComboOdds(legs) {
  if (!Array.isArray(legs) || !legs.length || legs.length > BET_COMBO_MAX_LEGS) return null;
  let total = 1;
  for (const leg of legs) {
    const o = betLegOdds(leg);
    if (!o) return null;
    total *= o;
  }
  return Math.min(BET_COMBO_MAX_ODDS, Math.round(total * 100) / 100);
}
export function evaluateBetLeg(leg, { startScore, endScore }) {
  if (!(endScore > 0)) return 'void';
  if (leg.kind === 'over') return endScore >= Number(leg.target) ? 'won' : 'lost';
  if (leg.kind === 'under') return endScore < Number(leg.target) ? 'won' : 'lost';
  if (leg.kind === 'trend') {
    if (!(startScore > 0)) return 'void';
    const delta = endScore - startScore;
    if (leg.pick === 'up_big') return delta >= 3 ? 'won' : 'lost';
    if (leg.pick === 'up') return delta >= 1 ? 'won' : 'lost';
    if (leg.pick === 'flat') return Math.abs(delta) <= 1 ? 'won' : 'lost';
    if (leg.pick === 'down') return delta <= -1 ? 'won' : 'lost';
    if (leg.pick === 'down_big') return delta <= -3 ? 'won' : 'lost';
  }
  return 'void';
}

// Weighted entry price per share for positions still open. A partial exit leaves the
// entry price alone, and a trade crossing zero opens a new position at its own price.
export function entryPrices(holdings, trades) {
  const positions = new Map(Object.entries(holdings).map(([title, qty]) => [title, { qty, price: null }]));
  // The server retains only the most recent trades. Start with any older position
  // implied by the current holdings, with its cost unknown.
  for (const trade of trades) {
    const position = positions.get(trade.title);
    if (position) position.qty -= trade.qty;
  }
  for (const trade of trades) {
    const position = positions.get(trade.title);
    if (!position) continue;
    const before = position.qty;
    position.qty += trade.qty;
    if (!position.qty) position.price = null;
    else if (!before || Math.sign(position.qty) !== Math.sign(before)) position.price = trade.price;
    else if (Math.sign(trade.qty) === Math.sign(before) && position.price != null) {
      position.price = (Math.abs(before) * position.price + Math.abs(trade.qty) * trade.price) / Math.abs(position.qty);
    }
  }
  return new Map(
    [...positions].filter(([, position]) => position.price != null).map(([title, position]) => [title, position.price])
  );
}
