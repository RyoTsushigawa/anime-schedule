// Gegner-Scout: reads the HVBerlin / nuLiga match reports ("Spielbericht", PDF from Apache FOP) and works out
// scorers, consistency, line-up effects and the course of the game. No library: the reports use the plain
// Helvetica fonts with WinAnsi text, so reading the page streams is enough. Runs in the browser and in Node.

// ---------- 1. PDF → positioned text ----------
const latin = new TextDecoder('latin1');
const CP1252 = {
  0x80: '€',
  0x82: '‚',
  0x84: '„',
  0x85: '…',
  0x8a: 'Š',
  0x8c: 'Œ',
  0x8e: 'Ž',
  0x91: '‘',
  0x92: '’',
  0x93: '“',
  0x94: '”',
  0x96: '–',
  0x97: '—',
  0x99: '™',
  0x9a: 'š',
  0x9c: 'œ',
  0x9e: 'ž',
  0x9f: 'Ÿ'
};
const winAnsi = codes => codes.map(c => CP1252[c] || String.fromCharCode(c)).join('');

// keeps what came out when the stream ends with a stray byte or two after the data
async function inflate(bytes) {
  let end = bytes.length;
  while (end && (bytes[end - 1] === 10 || bytes[end - 1] === 13)) end--;
  const reader = new Blob([bytes.subarray(0, end)])
    .stream()
    .pipeThrough(new DecompressionStream('deflate'))
    .getReader();
  const parts = [];
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      parts.push(value);
    }
  } catch (e) {
    if (!parts.length) throw e;
  }
  const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

// the page content streams, in file order (FOP writes them page by page)
async function contentStreams(bytes) {
  const text = latin.decode(bytes),
    out = [];
  const re = />>\s*stream\r?\n/g;
  let m;
  while ((m = re.exec(text))) {
    const start = m.index + m[0].length,
      end = text.indexOf('endstream', start);
    if (end < 0) break;
    re.lastIndex = end;
    // the stream's own dictionary: from its "obj" line to here
    const dict = text.slice(text.lastIndexOf(' obj', m.index), m.index);
    if (/\/(Type\s*\/(XObject|Metadata)|Subtype\s*\/(XML|Image)|N\s+\d)/.test(dict)) continue;
    m[1] = dict;
    let data = bytes.subarray(start, end);
    if (/\/FlateDecode/.test(m[1])) {
      try {
        data = await inflate(data);
      } catch {
        continue;
      }
    }
    const content = latin.decode(data);
    if (/\bBT\b/.test(content) && /T[Jj]\b/.test(content)) out.push(content);
  }
  return out;
}

function tokens(src) {
  const out = [];
  let i = 0;
  const n = src.length;
  while (i < n) {
    const c = src[i];
    if (/\s/.test(c)) {
      i++;
      continue;
    }
    if (c === '%') {
      while (i < n && src[i] !== '\n') i++;
      continue;
    }
    if (c === '(') {
      const codes = [];
      let depth = 1;
      i++;
      while (i < n && depth) {
        const ch = src[i];
        if (ch === '\\') {
          const e = src[i + 1];
          if (/[0-7]/.test(e)) {
            let o = '';
            i++;
            while (o.length < 3 && /[0-7]/.test(src[i])) o += src[i++];
            codes.push(parseInt(o, 8));
            continue;
          }
          const map = { n: 10, r: 13, t: 9, b: 8, f: 12 };
          if (e === '\n' || e === '\r') {
            i += 2;
            continue;
          }
          codes.push(map[e] ?? e.charCodeAt(0));
          i += 2;
          continue;
        }
        if (ch === '(') depth++;
        if (ch === ')' && !--depth) {
          i++;
          break;
        }
        codes.push(ch.charCodeAt(0));
        i++;
      }
      out.push({ s: winAnsi(codes) });
      continue;
    }
    if (c === '<' && src[i + 1] !== '<') {
      const end = src.indexOf('>', i);
      const hex = src.slice(i + 1, end).replace(/\s/g, '');
      const codes = [];
      for (let k = 0; k < hex.length; k += 2) codes.push(parseInt(hex.slice(k, k + 2).padEnd(2, '0'), 16));
      out.push({ s: winAnsi(codes) });
      i = end + 1;
      continue;
    }
    if (c === '[' || c === ']') {
      out.push({ op: c });
      i++;
      continue;
    }
    if (c === '<' || c === '>') {
      i += 2;
      out.push({ op: c + c });
      continue;
    }
    let j = i + 1;
    while (j < n && !/[\s()[\]<>/%]/.test(src[j])) j++;
    const word = src.slice(i, j);
    out.push(
      /^[+-]?(\d+\.?\d*|\.\d+)$/.test(word) ? { n: Number(word) } : word[0] === '/' ? { name: word } : { op: word }
    );
    i = j;
  }
  return out;
}

const mul = (a, b) => [
  a[0] * b[0] + a[1] * b[2],
  a[0] * b[1] + a[1] * b[3],
  a[2] * b[0] + a[3] * b[2],
  a[2] * b[1] + a[3] * b[3],
  a[4] * b[0] + a[5] * b[2] + b[4],
  a[4] * b[1] + a[5] * b[3] + b[5]
];
const ID = [1, 0, 0, 1, 0, 0];

// every text piece with its position on the page (x from the left, y from the top)
function pageItems(src, page) {
  const items = [];
  let ctm = ID,
    stack = [],
    tm = ID,
    tlm = ID,
    args = [],
    arr = null,
    leading = 0;
  const show = text => {
    if (!text.trim()) return;
    const m = mul(tm, ctm);
    items.push({ page, x: m[4], y: -m[5], text: text.trim() });
  };
  for (const t of tokens(src)) {
    if (arr) {
      if (t.op === ']') {
        args.push(arr);
        arr = null;
      } else arr.push(t);
      continue;
    }
    if (t.op === '[') {
      arr = [];
      continue;
    }
    if (!t.op || t.op === '<<' || t.op === '>>') {
      args.push(t);
      continue;
    }
    const num = args.map(a => a.n);
    switch (t.op) {
      case 'q':
        stack.push(ctm);
        break;
      case 'Q':
        ctm = stack.pop() || ID;
        break;
      case 'cm':
        ctm = mul(num.slice(-6), ctm);
        break;
      case 'BT':
        tm = tlm = ID;
        break;
      case 'Tm':
        tm = tlm = num.slice(-6);
        break;
      case 'Td':
        tm = tlm = mul([1, 0, 0, 1, num.at(-2), num.at(-1)], tlm);
        break;
      case 'TD':
        leading = -num.at(-1);
        tm = tlm = mul([1, 0, 0, 1, num.at(-2), num.at(-1)], tlm);
        break;
      case 'TL':
        leading = num.at(-1);
        break;
      case 'T*':
        tm = tlm = mul([1, 0, 0, 1, 0, -leading], tlm);
        break;
      case 'Tj':
      case "'":
      case '"':
        show(args.at(-1)?.s || '');
        break;
      case 'TJ':
        show((args.at(-1) || []).map(a => a.s ?? (a.n < -200 ? ' ' : '')).join(''));
        break;
    }
    args = [];
  }
  return items;
}

// text lines: items on the same height, left to right
export function toRows(items) {
  const rows = [];
  for (const it of [...items].sort((a, b) => a.page - b.page || a.y - b.y || a.x - b.x)) {
    const row = rows.at(-1);
    if (row && row.page === it.page && Math.abs(row.y - it.y) < 2.5) row.cells.push(it);
    else rows.push({ page: it.page, y: it.y, cells: [it] });
  }
  for (const r of rows) r.cells.sort((a, b) => a.x - b.x);
  return rows;
}

export async function pdfRows(bytes) {
  const streams = await contentStreams(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes));
  return toRows(streams.flatMap((s, page) => pageItems(s, page)));
}

// ---------- 2. text lines → one match ----------
const secs = t => {
  const m = /^(\d{1,3}):(\d\d)$/.exec(t || '');
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
};
const score = t => {
  const m = /^(\d+):(\d+)$/.exec(t || '');
  return m ? [Number(m[1]), Number(m[2])] : null;
};
const rowText = r => r.cells.map(c => c.text).join(' ');
const valueAfter = (rows, label) => {
  for (const r of rows) {
    const i = r.cells.findIndex(c => c.text === label);
    if (i >= 0 && r.cells[i + 1]) return r.cells[i + 1].text;
  }
  return '';
};

// column of a cell: the last header that starts left of it
const columnOf = (headers, x) => {
  let best = null;
  for (const h of headers) if (h.x <= x + 3) best = h;
  return best?.key || null;
};

function readTeam(rows, start) {
  // start = the row with "Heimmannschaft" / "Gastmannschaft" alone; the name follows, then the header
  const name = rowText(rows[start + 1] || { cells: [] });
  let h = start + 1;
  while (h < rows.length && !rows[h].cells.some(c => c.text === 'Trikot')) h++;
  const header = rows[h];
  if (!header) return null;
  const keyOf = {
    Trikot: 'nr',
    'Name, Vorname': 'name',
    Geburtsdatum: 'born',
    'Pass-Nr': 'pass',
    Tore: 'goals',
    '7M': 'seven',
    'g. Karte': 'yellow',
    '1.': 'p1',
    '2.': 'p2',
    '3.': 'p3',
    'o.B.': 'dq',
    'm.B.': 'dqr'
  };
  const headers = header.cells.filter(c => keyOf[c.text]).map(c => ({ key: keyOf[c.text], x: c.x }));
  const players = [],
    officials = [];
  for (let i = h + 1; i < rows.length; i++) {
    const r = rows[i];
    const first = r.cells[0]?.text || '';
    if (
      /^(7-Meter|Gastmannschaft|Heimmannschaft|Personen|Spielverlauf|Schiedsrichterbericht)/.test(first) ||
      /^nu\.Dokument/.test(first)
    )
      break;
    if (/^HVBerlin|^Spielbericht|^Trikot|^2-Minuten/.test(first)) continue;
    const row = {};
    for (const c of r.cells) {
      const k = columnOf(headers, c.x);
      if (k) row[k] = row[k] ? row[k] + ' ' + c.text : c.text;
    }
    // "32 / D": the number, plus the official letter he also holds
    const nr = /^(\d+)/.exec(row.nr || '')?.[1];
    if (!row.name) continue;
    if (!nr) {
      officials.push({
        role: (row.nr || '').trim(),
        name: row.name,
        yellow: row.yellow || '',
        penalties: [row.p1, row.p2, row.p3].filter(Boolean)
      });
      continue;
    }
    const seven = /^(\d+)\/(\d+)$/.exec(row.seven || '');
    players.push({
      nr,
      name: row.name,
      goals: Number(row.goals) || 0,
      sevenGoals: seven ? Number(seven[1]) : 0,
      sevenTries: seven ? Number(seven[2]) : 0,
      yellow: row.yellow || '',
      penalties: [row.p1, row.p2, row.p3].filter(t => secs(t) != null),
      dq: !!(row.dq || row.dqr)
    });
  }
  return { name, players, officials };
}

function readEvents(rows) {
  const events = [];
  for (let i = 0; i < rows.length; i++) {
    const header = rows[i];
    const teams = header.cells.filter(c => c.text === 'Team');
    if (!teams.length || !header.cells.some(c => c.text === 'Ereignis')) continue;
    // one or two column blocks per page
    const blocks = teams.map((t, b) => {
      const end = teams[b + 1]?.x ?? Infinity;
      const inBlock = header.cells.filter(c => c.x >= t.x - 3 && c.x < end - 3);
      const key = { Team: 'team', Zeit: 'time', Stand: 'score', Ereignis: 'what', Person: 'person' };
      return {
        from: t.x - 3,
        to: end - 3,
        headers: inBlock.filter(c => key[c.text]).map(c => ({ key: key[c.text], x: c.x }))
      };
    });
    const perBlock = blocks.map(() => []);
    let j = i + 1;
    for (; j < rows.length && rows[j].page === header.page; j++) {
      const r = rows[j];
      if (/^nu\.Dokument/.test(r.cells[0]?.text || '')) break;
      blocks.forEach((b, k) => {
        const row = {};
        for (const c of r.cells)
          if (c.x >= b.from && c.x < b.to) {
            const key = columnOf(b.headers, c.x);
            if (key) row[key] = row[key] ? row[key] + ' ' + c.text : c.text;
          }
        // "10:6 Tor" can come as one piece when the score is wide
        if (row.score && !score(row.score)) {
          const m = /^(\d+:\d+)\s+(.*)$/.exec(row.score);
          if (m) {
            row.score = m[1];
            row.what = (m[2] + ' ' + (row.what || '')).trim();
          }
        }
        if (secs(row.time) != null && row.what) perBlock[k].push(row);
      });
    }
    for (const list of perBlock) events.push(...list);
    i = j - 1;
  }
  return events
    .map((e, order) => {
      const what = e.what.trim();
      let side = e.team === 'Heim' ? 'home' : e.team === 'Gast' ? 'away' : null;
      if (!side && /Auszeit (Heim|Gast)/.test(what)) side = /Heim/.test(what) ? 'home' : 'away';
      const person = /^(\S+)\s+(.+)$/.exec(e.person || '');
      const type = /^7m mit Tor/.test(what)
        ? 'seven-goal'
        : /^7m ohne Tor/.test(what)
          ? 'seven-miss'
          : /^Tor/.test(what)
            ? 'goal'
            : /^2 Minuten/.test(what)
              ? 'two'
              : /^Verwarnung/.test(what)
                ? 'yellow'
                : /^Auszeit/.test(what)
                  ? 'timeout'
                  : /Disqualifikation|Bericht|Rote|Blaue/.test(what)
                    ? 'dq'
                    : 'other';
      return {
        t: secs(e.time),
        side,
        type,
        what,
        score: score(e.score),
        nr: person?.[1] || '',
        name: person?.[2] || '',
        order
      };
    })
    .sort((a, b) => a.t - b.t || a.order - b.order)
    .map(({ order, ...e }) => e);
}

export function parseReport(rows) {
  const info = {
    id: valueAfter(rows, 'Spielnummer'),
    group: valueAfter(rows, 'Gruppe'),
    when: valueAfter(rows, 'Datum'),
    venue: valueAfter(rows, 'Spielort'),
    home: valueAfter(rows, 'Heimmannschaft'),
    away: valueAfter(rows, 'Gastmannschaft')
  };
  const date = /(\d\d)\.(\d\d)\.(\d{4})/.exec(info.when);
  const result = valueAfter(rows, 'Ergebnis');
  const final = /(\d+):(\d+)/.exec(result),
    half = /\((\d+):(\d+)\)/.exec(result);
  const teamStart = label => rows.findIndex(r => r.cells.length === 1 && r.cells[0].text === label);
  const homeAt = teamStart('Heimmannschaft'),
    awayAt = teamStart('Gastmannschaft');
  const home = homeAt >= 0 ? readTeam(rows, homeAt) : null,
    away = awayAt >= 0 ? readTeam(rows, awayAt) : null;
  const events = readEvents(rows);
  for (const e of events) {
    const team = e.side === 'home' ? home : e.side === 'away' ? away : null;
    const who =
      team &&
      e.nr &&
      (/^\d+$/.test(e.nr) ? team.players.find(p => p.nr === e.nr) : team.officials.find(o => o.role.startsWith(e.nr)));
    if (who) e.name = who.name;
    if (team && /^[A-D]$/.test(e.nr)) e.official = true;
  }
  if (!info.id || !home || !away || !final)
    throw new Error('Das sieht nicht wie ein Spielbericht aus (Spielnummer, Aufstellungen oder Ergebnis fehlen).');
  let end = [Number(final[1]), Number(final[2])],
    halfScore = half ? [Number(half[1]), Number(half[2])] : null;
  // an annulled game ("WH" / "WG" in the schedule) says 0:0 but keeps what was played: take the score from the course
  const scored = events.filter(e => e.score && (e.type === 'goal' || e.type === 'seven-goal'));
  const annulled = !end[0] && !end[1] && scored.length > 0;
  if (annulled) {
    end = scored.at(-1).score;
    halfScore = scored.filter(e => e.t <= 1800).at(-1)?.score || [0, 0];
  }
  return {
    id: info.id,
    group: info.group,
    venue: info.venue,
    date: date ? `${date[3]}-${date[2]}-${date[1]}` : '',
    start: /(\d\d:\d\d)h/.exec(info.when)?.[1] || '',
    home: { name: info.home || home.name, players: home.players, officials: home.officials },
    away: { name: info.away || away.name, players: away.players, officials: away.officials },
    final: end,
    half: halfScore,
    annulled,
    events
  };
}

export async function readReport(bytes) {
  return parseReport(await pdfRows(bytes));
}

// ---------- 3. the analysis for one team ----------
const mean = a => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : 0);
const sd = a => {
  if (a.length < 2) return 0;
  const m = mean(a);
  return Math.sqrt(a.reduce((s, v) => s + (v - m) ** 2, 0) / (a.length - 1));
};
const median = a => {
  if (!a.length) return 0;
  const s = [...a].sort((x, y) => x - y),
    h = s.length >> 1;
  return s.length % 2 ? s[h] : (s[h - 1] + s[h]) / 2;
};
export const stats = { mean, sd, median };

// the team that appears in the most reports: the opponent being scouted
export function teamsByCount(matches) {
  const count = new Map();
  for (const m of matches) for (const t of [m.home.name, m.away.name]) count.set(t, (count.get(t) || 0) + 1);
  return [...count].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'de')).map(([name, n]) => ({ name, n }));
}

// same player across reports: by name (the number can change)
const playerKey = name => name.toLowerCase().replace(/\s+/g, ' ').trim();

export function view(match, team) {
  const side = match.home.name === team ? 'home' : match.away.name === team ? 'away' : null;
  if (!side) return null;
  const other = side === 'home' ? 'away' : 'home';
  const [h, a] = match.final;
  const gf = side === 'home' ? h : a,
    ga = side === 'home' ? a : h;
  const half = match.half && (side === 'home' ? match.half : [match.half[1], match.half[0]]);
  return {
    match,
    side,
    other,
    opponent: match[other].name,
    home: side === 'home',
    gf,
    ga,
    diff: gf - ga,
    result: gf > ga ? 'S' : gf < ga ? 'N' : 'U',
    half,
    players: match[side].players,
    opponents: match[other].players
  };
}

// goals per time slice (minutes, 10 each by default); an event at exactly 10:00 counts to the first slice
const slice = (t, size) => Math.min(5, Math.max(0, Math.ceil(t / (size * 60)) - 1));

export function analyse(matches, team) {
  const games = matches
    .map(m => view(m, team))
    .filter(Boolean)
    .sort((x, y) => (x.match.date || '').localeCompare(y.match.date || ''));
  const n = games.length;
  const record = { S: 0, U: 0, N: 0 };
  for (const g of games) record[g.result]++;

  // players
  const people = new Map();
  games.forEach((g, gi) => {
    for (const p of g.players) {
      const key = playerKey(p.name);
      if (!people.has(key))
        people.set(key, {
          key,
          name: p.name,
          nrs: new Set(),
          byGame: Array(n).fill(null),
          two: 0,
          yellow: 0,
          dq: 0,
          sevenGoals: 0,
          sevenTries: 0
        });
      const me = people.get(key);
      me.nrs.add(p.nr);
      me.byGame[gi] = p.goals;
      me.two += p.penalties.length;
      me.yellow += p.yellow ? 1 : 0;
      me.dq += p.dq ? 1 : 0;
      me.sevenGoals += p.sevenGoals;
      me.sevenTries += p.sevenTries;
    }
  });
  const teamGoals = games.map(g => g.gf);
  const players = [...people.values()]
    .map(p => {
      const played = p.byGame.filter(v => v != null);
      const total = played.reduce((s, v) => s + v, 0);
      const avg = mean(played),
        dev = sd(played);
      const share =
        total /
        Math.max(
          1,
          games.reduce((s, g, i) => s + (p.byGame[i] != null ? g.gf : 0), 0)
        );
      return {
        ...p,
        nrs: [...p.nrs],
        games: played.length,
        total,
        avg,
        sd: dev,
        min: played.length ? Math.min(...played) : 0,
        max: played.length ? Math.max(...played) : 0,
        median: median(played),
        cv: avg > 0 ? dev / avg : null,
        share,
        fieldGoals: total - p.sevenGoals
      };
    })
    .sort((a, b) => b.total - a.total || b.avg - a.avg || a.name.localeCompare(b.name, 'de'));

  // with / without: every player who missed at least one game and played at least one
  const lineup = players
    .filter(p => p.games > 0 && p.games < n)
    .map(p => {
      const sideOf = has => games.filter((g, i) => (p.byGame[i] != null) === has);
      const sum = list => ({
        n: list.length,
        diff: mean(list.map(g => g.diff)),
        gf: mean(list.map(g => g.gf)),
        ga: mean(list.map(g => g.ga)),
        points: mean(list.map(g => (g.result === 'S' ? 2 : g.result === 'U' ? 1 : 0))),
        record: list.map(g => g.result).join('')
      });
      const withP = sum(sideOf(true)),
        without = sum(sideOf(false));
      return { name: p.name, key: p.key, avg: p.avg, with: withP, without, effect: withP.diff - without.diff };
    })
    .sort((a, b) => Math.abs(b.effect) - Math.abs(a.effect));

  // course of the game
  const slices = Array.from({ length: 6 }, () => ({ gf: 0, ga: 0 }));
  const halves = { first: { gf: 0, ga: 0 }, second: { gf: 0, ga: 0 } };
  const flows = [],
    power = { up: { gf: 0, ga: 0, secs: 0 }, down: { gf: 0, ga: 0, secs: 0 } };
  const timeouts = { own: [], against: [] };
  let sevenFor = { goals: 0, tries: 0 },
    sevenAgainst = { goals: 0, tries: 0 };
  const scorersOf = new Map();
  for (const g of games) {
    const ev = g.match.events;
    const goals = ev.filter(e => e.type === 'goal' || e.type === 'seven-goal');
    let us = 0,
      them = 0,
      lead = { max: 0, min: 0 },
      runs = [],
      cur = null;
    const line = [{ t: 0, diff: 0 }];
    for (const e of goals) {
      const mine = e.side === g.side;
      if (mine) us++;
      else them++;
      line.push({ t: e.t, diff: us - them, mine, who: e.name });
      lead.max = Math.max(lead.max, us - them);
      lead.min = Math.min(lead.min, us - them);
      const s = slices[slice(e.t, 10)];
      if (mine) s.gf++;
      else s.ga++;
      const hf = e.t <= 1800 ? halves.first : halves.second;
      if (mine) hf.gf++;
      else hf.ga++;
      if (cur && cur.mine === mine) {
        cur.n++;
        cur.to = e.t;
      } else {
        cur = { mine, n: 1, from: e.t, to: e.t, at: `${us}:${them}` };
        runs.push(cur);
      }
      if (mine && e.name) scorersOf.set(playerKey(e.name), (scorersOf.get(playerKey(e.name)) || 0) + 1);
    }
    for (const e of ev)
      if (e.type === 'seven-goal' || e.type === 'seven-miss') {
        const s = e.side === g.side ? sevenFor : sevenAgainst;
        s.tries++;
        if (e.type === 'seven-goal') s.goals++;
      }
    // power play: two minutes from each penalty (overlaps simply add up)
    for (const e of ev.filter(e => e.type === 'two')) {
      const bucket = e.side === g.side ? power.down : power.up;
      bucket.secs += 120;
      for (const x of goals)
        if (x.t > e.t && x.t <= e.t + 120) {
          if (x.side === g.side) bucket.gf++;
          else bucket.ga++;
        }
    }
    // timeouts: five minutes before and after
    for (const e of ev.filter(e => e.type === 'timeout')) {
      const window = (from, to) => {
        let gf = 0,
          ga = 0;
        for (const x of goals)
          if (x.t > from && x.t <= to) {
            if (x.side === g.side) gf++;
            else ga++;
          }
        return { gf, ga };
      };
      (e.side === g.side ? timeouts.own : timeouts.against).push({
        game: g,
        t: e.t,
        before: window(e.t - 300, e.t),
        after: window(e.t, e.t + 300)
      });
    }
    const endGoals = goals.filter(x => x.t > 3000);
    const at50 = (() => {
      let a = 0,
        b = 0;
      for (const x of goals)
        if (x.t <= 3000) {
          if (x.side === g.side) a++;
          else b++;
        }
      return a - b;
    })();
    const longest = side => runs.filter(r => r.mine === side).sort((a, b) => b.n - a.n)[0] || null;
    flows.push({
      game: g,
      line,
      lead,
      runs,
      bestRun: longest(true),
      worstRun: longest(false),
      at50,
      last10: { gf: endGoals.filter(x => x.side === g.side).length, ga: endGoals.filter(x => x.side !== g.side).length }
    });
  }
  const per = v => (n ? v / n : 0);
  return {
    team,
    games,
    n,
    record,
    goalsFor: {
      avg: mean(teamGoals),
      sd: sd(teamGoals),
      min: n ? Math.min(...teamGoals) : 0,
      max: n ? Math.max(...teamGoals) : 0
    },
    goalsAgainst: { avg: mean(games.map(g => g.ga)), sd: sd(games.map(g => g.ga)) },
    players,
    lineup,
    flows,
    slices: slices.map((s, i) => ({ label: `${i * 10}–${i * 10 + 10}`, gf: per(s.gf), ga: per(s.ga) })),
    halves: {
      first: { gf: per(halves.first.gf), ga: per(halves.first.ga) },
      second: { gf: per(halves.second.gf), ga: per(halves.second.ga) }
    },
    power,
    timeouts,
    sevenFor,
    sevenAgainst,
    scorerCount: players.filter(p => p.total > 0).map(p => p.total)
  };
}

// ---------- 4. the written report ----------
export const signed = (v, digits = 1) =>
  (v > 0 ? '+' : v < 0 ? '−' : '±') + Math.abs(v).toFixed(digits).replace('.', ',');
const f1 = (v, d = 1) => v.toFixed(d).replace('.', ',');
const pctText = v => Math.round(v * 100) + ' %';
const mmss = t => `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
const minute = t => Math.max(1, Math.ceil(t / 60));
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const list = items => (items.length <= 1 ? items.join('') : items.slice(0, -1).join(', ') + ' und ' + items.at(-1));
export const shortName = name => {
  const [last, first] = String(name)
    .split(',')
    .map(s => s.trim());
  return first ? `${first} ${last}` : name;
};
const dateDE = iso => (iso ? `${iso.slice(8, 10)}.${iso.slice(5, 7)}.` : '');
// how a number compares with the group's: only said when the gap is worth saying
const versus = (mine, theirs, unit, { more = 'mehr', less = 'weniger', min = 0.12 } = {}) => {
  if (!theirs) return '';
  const r = mine / theirs - 1;
  if (Math.abs(r) < min) return `etwa wie der Staffelschnitt (${f1(theirs)}${unit})`;
  return `${Math.abs(r) >= 0.35 ? 'deutlich ' : ''}${r > 0 ? more : less} als der Staffelschnitt (${f1(theirs)}${unit})`;
};

// per game and team, over every report in the data: the yardstick for "a lot" or "few"
export function league(matches) {
  const sides = matches.flatMap(m =>
    ['home', 'away'].map(side => {
      const other = side === 'home' ? 'away' : 'home',
        ev = m.events;
      return {
        goals: side === 'home' ? m.final[0] : m.final[1],
        two: ev.filter(e => e.type === 'two' && e.side === side).length,
        yellow: ev.filter(e => e.type === 'yellow' && e.side === side).length,
        sevenAgainst: ev.filter(e => (e.type === 'seven-goal' || e.type === 'seven-miss') && e.side === other).length,
        sevenFor: ev.filter(e => (e.type === 'seven-goal' || e.type === 'seven-miss') && e.side === side).length,
        sevenScored: ev.filter(e => e.type === 'seven-goal' && e.side === side).length
      };
    })
  );
  const avg = k => mean(sides.map(s => s[k]));
  return {
    n: sides.length,
    goals: avg('goals'),
    two: avg('two'),
    yellow: avg('yellow'),
    sevenAgainst: avg('sevenAgainst'),
    sevenRate:
      sides.reduce((s, x) => s + x.sevenScored, 0) /
      Math.max(
        1,
        sides.reduce((s, x) => s + x.sevenFor, 0)
      )
  };
}

// Sections of plain sentences (and the scorer table on the page). schedule: the group's games, to say which
// games of the team have no report.
export function report(a, lg, schedule = []) {
  const out = [];
  if (!a.n) return out;
  const add = (title, lines, extra = {}) => {
    const l = lines.filter(Boolean);
    if (l.length) out.push({ title, lines: l, ...extra });
  };
  const { record: r } = a;

  // overview
  const ownGames = schedule.filter(s => s.home === a.team || s.away === a.team);
  const reported = new Set(a.games.map(g => g.match.id));
  const missing = ownGames.filter(s => !reported.has(s.nr) && s.status !== 'geplant' && s.status !== 'offen');
  const annulled = a.games.filter(g => g.match.annulled);
  const close = a.games.filter(g => Math.abs(g.diff) <= 2);
  const next = ownGames
    .filter(s => s.status === 'geplant')
    .sort((x, y) => (x.date + x.time).localeCompare(y.date + y.time))[0];
  add('Überblick', [
    `${plural(a.n, 'Spielbericht', 'Spielberichte')} ausgewertet: ${r.S} Siege, ${r.U} Unentschieden, ${r.N} Niederlagen. Im Schnitt ${f1(a.goalsFor.avg)}:${f1(a.goalsAgainst.avg)} Tore, die eigenen Tore lagen zwischen ${a.goalsFor.min} und ${a.goalsFor.max}${lg ? ` (Staffel Ø ${f1(lg.goals)})` : ''}.`,
    missing.length &&
      `Ohne Bericht: ${list(missing.map(s => `${dateDE(s.date) || 'ohne Termin'} gegen ${s.home === a.team ? s.away : s.home} (${s.status === 'gewertet' ? `gewertet ${s.result}` : s.status})`))}. Diese Spiele fehlen in allen Zahlen.`,
    annulled.length &&
      `${list(annulled.map(g => `${dateDE(g.match.date)} gegen ${g.opponent}`))} ${annulled.length === 1 ? 'wurde' : 'wurden'} am grünen Tisch gewertet (${list(annulled.map(g => g.match.official || 'gewertet'))}). Der gespielte Stand (${list(annulled.map(g => `${g.gf}:${g.ga}`))}) ist in der Auswertung enthalten.`,
    close.length >= 2 &&
      `Knappe Spiele (höchstens 2 Tore Unterschied): ${close.length}, davon ${close.filter(g => g.result === 'S').length} gewonnen, ${close.filter(g => g.result === 'U').length} unentschieden, ${close.filter(g => g.result === 'N').length} verloren.`,
    next &&
      `Nächstes Spiel laut Plan: ${dateDE(next.date)} ${next.time ? next.time + ' Uhr ' : ''}${next.home === a.team ? 'zu Hause gegen' : 'auswärts bei'} ${next.home === a.team ? next.away : next.home}.`
  ]);

  // scorers
  const scorers = a.players.filter(p => p.total > 0);
  const total = scorers.reduce((s, p) => s + p.total, 0) || 1;
  const regulars = scorers.filter(p => p.games >= Math.max(2, Math.ceil(a.n * 0.5)) && p.avg >= 2.5);
  const steady = [...regulars].sort((x, y) => x.cv - y.cv).filter(p => p.cv <= 0.35);
  const swingy = [...regulars].sort((x, y) => y.cv - x.cv).filter(p => p.cv >= 0.55);
  const top2 = scorers.slice(0, 2);
  const takers = [...a.players].filter(p => p.sevenTries).sort((x, y) => y.sevenTries - x.sevenTries);
  add(
    'Torschützen',
    [
      top2.length === 2 &&
        `Die meisten Tore werfen ${shortName(top2[0].name)} (${top2[0].total}, Ø ${f1(top2[0].avg)}) und ${shortName(top2[1].name)} (${top2[1].total}, Ø ${f1(top2[1].avg)}), zusammen ${pctText((top2[0].total + top2[1].total) / total)} aller Tore.${(top2[0].total + top2[1].total) / total >= 0.45 ? ' Wer die beiden in den Griff bekommt, nimmt dem Team viel.' : ''}`,
      `${plural(scorers.length, 'Spieler hat', 'Spieler haben')} mindestens ein Tor geworfen; im Schnitt treffen ${f1(mean(a.games.map(g => g.players.filter(p => p.goals > 0).length)))} verschiedene Spieler pro Spiel.`,
      steady.length &&
        `Konstant: ${list(steady.slice(0, 3).map(p => `${shortName(p.name)} (meist ${p.min}–${p.max} Tore)`))}. Mit denen ist jedes Spiel zu rechnen.`,
      swingy.length &&
        `Schwankend: ${list(swingy.slice(0, 3).map(p => `${shortName(p.name)} (zwischen ${p.min} und ${p.max})`))}. An guten Tagen gefährlich, an schlechten fast unsichtbar.`,
      takers.length &&
        `7m-Schützen: ${list(takers.slice(0, 3).map(p => `${shortName(p.name)} ${p.sevenGoals}/${p.sevenTries}`))}. Insgesamt ${a.sevenFor.goals}/${a.sevenFor.tries} verwandelt (${a.sevenFor.tries ? pctText(a.sevenFor.goals / a.sevenFor.tries) : '–'}${lg ? `, Staffel ${pctText(lg.sevenRate)}` : ''}).`
    ],
    { table: 'scorers' }
  );

  // line-up
  const missed = a.lineup.filter(l => l.avg >= 2 && l.with.n >= 2 && l.without.n);
  add('Wer fehlt, und was das ändert', [
    !missed.length &&
      'Bisher stand in jedem Bericht derselbe Kern im Kader; ein Einfluss einzelner Spieler lässt sich noch nicht ablesen.',
    ...missed.slice(0, 5).map(l => {
      const e = l.effect;
      const verdict =
        e >= 4
          ? 'Ohne ihn deutlich schwächer.'
          : e >= 2
            ? 'Ohne ihn etwas schwächer.'
            : e <= -4
              ? 'Ohne ihn sogar klar besser.'
              : e <= -2
                ? 'Ohne ihn eher besser.'
                : 'Kaum Unterschied.';
      return `${shortName(l.name)} (Ø ${f1(l.avg)} Tore) fehlte in ${plural(l.without.n, 'Spiel', 'Spielen')}. Mit ihm ${signed(l.with.diff)} Tore je Spiel (${l.with.record}), ohne ihn ${signed(l.without.diff)} (${l.without.record}). ${verdict}`;
    }),
    missed.length &&
      `Bei ${plural(a.n, 'Spiel', 'Spielen')} ist das ein Hinweis, kein Beweis: Gegner und Tagesform spielen mit hinein. Mit jedem neuen Bericht wird es belastbarer.`
  ]);

  // penalties: from the course of the game, so the bench is included
  const own = [],
    against = [];
  for (const g of a.games)
    for (const e of g.match.events) {
      if (!['two', 'yellow', 'dq'].includes(e.type)) continue;
      (e.side === g.side ? own : against).push({ ...e, game: g });
    }
  const twos = own.filter(e => e.type === 'two'),
    yellows = own.filter(e => e.type === 'yellow'),
    dqs = own.filter(e => e.type === 'dq');
  const bench = own.filter(e => e.official);
  const perPlayer = new Map();
  for (const e of twos.filter(e => !e.official)) {
    const k = playerKey(e.name);
    const p = perPlayer.get(k) || { name: e.name, n: 0, games: new Set(), early: 0 };
    p.n++;
    p.games.add(e.game.match.id);
    if (e.t <= 900) p.early++;
    perPlayer.set(k, p);
  }
  const sinners = [...perPlayer.values()].sort((x, y) => y.n - x.n);
  const playedOf = name => a.players.find(p => playerKey(p.name) === playerKey(name))?.games || 1;
  const firstHalf = twos.filter(e => e.t <= 1800).length;
  const bySlice = Array(6).fill(0);
  for (const e of twos) bySlice[slice(e.t, 10)]++;
  const peak = bySlice.indexOf(Math.max(...bySlice));
  const late = twos.filter(e => e.t > 3000).length,
    early = twos.filter(e => e.t <= 600).length;
  const { up, down } = a.power;
  const per2 = b => (b.secs ? (b.gf - b.ga) / (b.secs / 120) : 0);
  const sevenAgainstPer = a.sevenAgainst.tries / a.n;
  // a penalty or more per game, over at least two games: the ones to draw into duels early
  const hot = sinners.filter(p => p.n >= 2 && playedOf(p.name) >= 2 && p.n / playedOf(p.name) >= 1);
  add('Strafen', [
    `${plural(twos.length, 'Zeitstrafe', 'Zeitstrafen')} in ${plural(a.n, 'Spiel', 'Spielen')}, also ${f1(twos.length / a.n)} je Spiel, ${lg ? versus(twos.length / a.n, lg.two, ' je Spiel') : ''}.${yellows.length ? ` Dazu ${plural(yellows.length, 'gelbe Karte', 'gelbe Karten')}.` : ''}`,
    twos.length >= 3 &&
      `Die Strafen fallen ${firstHalf > twos.length * 0.6 ? 'vor allem in der 1. Halbzeit' : firstHalf < twos.length * 0.4 ? 'vor allem in der 2. Halbzeit' : 'über das ganze Spiel verteilt'} (${firstHalf} vor, ${twos.length - firstHalf} nach der Pause); die meisten zwischen Minute ${peak * 10} und ${peak * 10 + 10} (${bySlice[peak]}).${early >= 2 ? ` ${early}× schon in den ersten 10 Minuten.` : ''}${late >= 2 ? ` ${late}× in den letzten 10 Minuten, wenn es eng wird.` : ''}`,
    sinners.length &&
      `Am häufigsten auf der Strafbank: ${
        list(
          sinners
            .filter(p => p.n >= 2)
            .slice(0, 4)
            .map(
              p =>
                `${shortName(p.name)} (${p.n} in ${plural(playedOf(p.name), 'Spiel', 'Spielen')}${p.early ? `, davon ${p.early}× schon in der ersten Viertelstunde` : ''})`
            )
        ) || 'niemand mehr als einmal'
      }.`,
    hot.length &&
      `${list(hot.map(p => shortName(p.name)))} ${hot.length > 1 ? 'sammeln' : 'sammelt'} im Schnitt mindestens eine Zeitstrafe pro Spiel: früh ins Duell zwingen, dann droht die dritte und damit Rot.`,
    dqs.length &&
      `Disqualifikationen: ${list(dqs.map(e => `${shortName(e.name)} am ${dateDE(e.game.match.date)} in der ${minute(e.t)}. Minute${twos.filter(t => t.game === e.game && playerKey(t.name) === playerKey(e.name)).length >= 3 ? ' (dritte Zeitstrafe)' : ''}`))}.`,
    bench.length &&
      (() => {
        const by = new Map();
        for (const e of bench) {
          const k = playerKey(e.name);
          by.set(k, [...(by.get(k) || []), e]);
        }
        const kind = t => (t === 'two' ? 'Zeitstrafe' : t === 'yellow' ? 'Verwarnung' : 'Disqualifikation');
        return `Auch die Bank wird bestraft: ${list([...by.values()].map(l => `${shortName(l[0].name)} (Offizieller) ${l.length}× (${list(l.map(e => `${kind(e.type)} am ${dateDE(e.game.match.date)}, ${minute(e.t)}. Minute`))})`))}.${bench.length >= 3 ? ' Die Bank lässt sich reizen.' : ''}`;
      })(),
    down.secs &&
      `In Unterzahl (zusammen ${Math.round(down.secs / 60)} Minuten) stand es ${down.gf}:${down.ga}, das sind ${signed(per2(down))} Tore je Strafe. ${per2(down) <= -1 ? 'Eigene Strafen tun ihnen also richtig weh.' : per2(down) >= 0 ? 'Unterzahl verkraften sie gut.' : 'Unterzahl kostet sie etwas, aber nicht viel.'}`,
    up.secs &&
      `In Überzahl (gegnerische Strafen, ${Math.round(up.secs / 60)} Minuten) stand es ${up.gf}:${up.ga}, ${signed(per2(up))} je Strafe. ${per2(up) >= 1 ? 'Überzahl nutzen sie konsequent: eigene Strafen gegen sie unbedingt vermeiden.' : per2(up) <= 0 ? 'Mit einem Mann mehr machen sie wenig daraus.' : 'Überzahl nutzen sie ordentlich, aber nicht überragend.'}`,
    `Gegen sie gab es ${f1(sevenAgainstPer)} 7m je Spiel${lg ? `, ${versus(sevenAgainstPer, lg.sevenAgainst, ' je Spiel', { more: 'mehr', less: 'weniger' })}` : ''}.${lg && sevenAgainstPer > lg.sevenAgainst * 1.2 ? ' Die Abwehr greift oft zu spät oder zu hart zu: Durchbrüche und Kreisanspiele lohnen sich.' : ''}`,
    against.length &&
      `Ihre Gegner bekamen ${f1(against.filter(e => e.type === 'two').length / a.n)} Zeitstrafen je Spiel gegen sie${lg ? `, ${versus(against.filter(e => e.type === 'two').length / a.n, lg.two, ' je Spiel')}` : ''}.${lg && against.filter(e => e.type === 'two').length / a.n > lg.two * 1.25 ? ' Sie holen viele Strafen heraus: im Zweikampf sauber bleiben.' : ''}`
  ]);

  // course of the game
  const s = a.slices.map((x, i) => ({ ...x, i, d: x.gf - x.ga }));
  const best = [...s].sort((x, y) => y.d - x.d)[0],
    worst = [...s].sort((x, y) => x.d - y.d)[0];
  const { first, second } = a.halves;
  const d1 = first.gf - first.ga,
    d2 = second.gf - second.ga;
  const bigRuns = a.flows.filter(f => f.worstRun?.n >= 4),
    ownRuns = a.flows.filter(f => f.bestRun?.n >= 4);
  const blown = a.flows.filter(f => f.lead.max >= 3 && f.game.diff <= 0);
  const comeback = a.flows.filter(f => f.lead.min <= -3 && f.game.diff >= 0);
  const at50 = a.flows.filter(f => Math.abs(f.at50) <= 3);
  const to = a.timeouts.own;
  const sumWin = (l, k) => [l.reduce((x, y) => x + y[k].gf, 0), l.reduce((x, y) => x + y[k].ga, 0)];
  add('Spielverlauf', [
    `1. Halbzeit im Schnitt ${f1(first.gf)}:${f1(first.ga)} (${signed(d1)}), 2. Halbzeit ${f1(second.gf)}:${f1(second.ga)} (${signed(d2)}). ${Math.abs(d1 - d2) < 1 ? 'Kein großer Unterschied zwischen den Hälften.' : d1 > d2 ? 'Sie lassen nach der Pause nach, durchhalten lohnt sich.' : 'Sie kommen stärker aus der Kabine als sie anfangen.'}`,
    `Stärkste Phase: Minute ${best.i * 10}–${best.i * 10 + 10} (${signed(best.d)} je Spiel). Schwächste: Minute ${worst.i * 10}–${worst.i * 10 + 10} (${signed(worst.d)}).`,
    `Start (erste 10 Minuten): ${f1(s[0].gf)}:${f1(s[0].ga)} im Schnitt. Schlussphase (ab Minute 50): ${f1(s[5].gf)}:${f1(s[5].ga)}.`,
    bigRuns.length &&
      `In ${plural(bigRuns.length, 'Spiel', 'Spielen')} kassierten sie 4 oder mehr Tore am Stück (${list(bigRuns.map(f => `${f.worstRun.n} gegen ${f.game.opponent}, Minute ${minute(f.worstRun.from)}–${minute(f.worstRun.to)}`))}).`,
    ownRuns.length &&
      `Eigene Läufe von 4+ Toren: ${list(ownRuns.map(f => `${f.bestRun.n} gegen ${f.game.opponent} (Minute ${minute(f.bestRun.from)}–${minute(f.bestRun.to)})`))}.`,
    blown.length &&
      `Vorsprung verspielt: ${list(blown.map(f => `gegen ${f.game.opponent} nach +${f.lead.max} am Ende ${f.game.gf}:${f.game.ga}`))}.`,
    comeback.length &&
      `Rückstand aufgeholt: ${list(comeback.map(f => `gegen ${f.game.opponent} nach ${signed(f.lead.min, 0)} noch ${f.game.gf}:${f.game.ga}`))}.`,
    at50.length >= 2 &&
      `Enge Spiele nach 50 Minuten (höchstens 3 Tore): ${at50.length}; die letzten 10 Minuten gingen ${list(at50.map(f => `${f.last10.gf}:${f.last10.ga}`))} aus.`,
    to.length &&
      (() => {
        const [bf, ba] = sumWin(to, 'before'),
          [af, aa] = sumWin(to, 'after');
        return `Eigene Auszeiten: ${to.length}. In den 5 Minuten davor ${bf}:${ba}, danach ${af}:${aa}.${af - aa > bf - ba + 1 ? ' Die Auszeiten wirken.' : af - aa < bf - ba - 1 ? ' Nach der Auszeit wird es eher schlechter.' : ''}`;
      })()
  ]);

  // one line per game
  out.push({
    title: 'Die Spiele einzeln',
    lines: a.flows.map(f => {
      const g = f.game;
      const bits = [`höchste Führung ${signed(f.lead.max, 0)}`, `größter Rückstand ${signed(f.lead.min, 0)}`];
      if (f.worstRun?.n >= 4) bits.push(`${f.worstRun.n} Gegentore am Stück ab der ${minute(f.worstRun.from)}. Minute`);
      if (f.bestRun?.n >= 4) bits.push(`${f.bestRun.n}er-Lauf ab der ${minute(f.bestRun.from)}. Minute`);
      const top = [...g.players]
        .sort((x, y) => y.goals - x.goals)
        .filter(p => p.goals)
        .slice(0, 2)
        .map(p => `${shortName(p.name)} ${p.goals}`);
      const pens = g.match.events.filter(e => e.type === 'two' && e.side === g.side).length;
      return `${dateDE(g.match.date)} ${g.home ? 'gegen' : 'bei'} ${g.opponent} ${g.gf}:${g.ga}${g.half ? ` (${g.half[0]}:${g.half[1]})` : ''}${g.match.annulled ? `, gewertet ${g.match.official || ''}` : ''}: ${bits.join(', ')}. Beste Werfer ${list(top)}. ${plural(pens, 'Zeitstrafe', 'Zeitstrafen')}.`;
    }),
    charts: true
  });
  return out;
}
