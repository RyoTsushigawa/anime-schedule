// Additional opponent context for Rei's Scout. Pure functions; no external identity
// lookup or unverified claims about where a player is registered.
const key = text =>
  String(text || '')
    .normalize('NFKC')
    .toLocaleLowerCase('de')
    .replace(/\s+/g, ' ')
    .trim();
const roman = /\s+(?:II|III|IV|V|VI|VII|VIII|IX|X|XI|XII|[2-9])$/i;
// A club may appear as "Name II", "Name männliche Jugend A", or "Name Ü32".
// These are candidate matches only; the player identity remains unverified.
const ageTeam =
  /\s+(?:(?:männliche|weibliche|männl\.|weibl\.)\s+)?jugend\s+[a-d](?:\s+(?:ii|iii|iv))?$|\s+(?:alte\s+herren(?:\s+[üu]\s*\d{2})?|[üu]\s*\d{2}|männer|frauen)(?:\s+(?:ii|iii|iv))?$/i;
export const clubName = team => key(team).replace(ageTeam, '').replace(roman, '');
const validScore = r => /^\d+:\d+$/.test(r?.result || '') && r.status === 'gespielt' && r.result !== '0:0';
export function standings(schedules, team) {
  const group = (schedules || []).find(g => g.schedule?.some(s => s.home === team || s.away === team));
  if (!group) return [];
  const teams = new Map();
  const obtain = name => {
    if (!teams.has(name))
      teams.set(name, { name, played: 0, points: 0, for: 0, against: 0, wins: 0, draws: 0, losses: 0 });
    return teams.get(name);
  };
  for (const match of group.schedule) {
    if (match.home) obtain(match.home);
    if (match.away) obtain(match.away);
    if (!validScore(match)) continue;
    const [h, a] = match.result.split(':').map(Number);
    const home = obtain(match.home),
      away = obtain(match.away);
    home.played++;
    away.played++;
    home.for += h;
    home.against += a;
    away.for += a;
    away.against += h;
    if (h > a) {
      home.points += 2;
      home.wins++;
      away.losses++;
    } else if (h < a) {
      away.points += 2;
      away.wins++;
      home.losses++;
    } else {
      home.points++;
      away.points++;
      home.draws++;
      away.draws++;
    }
  }
  return [...teams.values()]
    .sort(
      (a, b) =>
        b.points - a.points ||
        b.for - b.against - (a.for - a.against) ||
        b.for - a.for ||
        a.name.localeCompare(b.name, 'de')
    )
    .map((t, i) => ({ ...t, rank: i + 1, totalTeams: teams.size }));
}

// Ranking is a *current snapshot*, not the rank when a match was played.
// Weighting is deliberately modest (0.8–1.2), preserving raw statistics.
export function positionWeight(rank, total) {
  if (!Number.isFinite(rank) || !Number.isFinite(total) || total < 2) return 1;
  return 1.2 - (0.4 * (rank - 1)) / (total - 1);
}
export function weightedScouting(analysis, table) {
  const byTeam = new Map(table.map(t => [t.name, t]));
  const games = analysis.games.map(g => {
    const place = byTeam.get(g.opponent);
    const rank = place?.played ? place.rank : null;
    const weight = rank ? positionWeight(rank, place.totalTeams) : 1;
    return { opponent: g.opponent, date: g.match.date, rank, total: place?.totalTeams || null, weight, game: g };
  });
  const sw = games.reduce((v, g) => v + g.weight, 0);
  const score = games.reduce((v, g) => v + g.weight * (g.game.result === 'S' ? 2 : g.game.result === 'U' ? 1 : 0), 0);
  const difference = games.reduce((v, g) => v + g.weight * g.game.diff, 0);
  const players = analysis.players.map(p => {
    let goals = 0,
      weights = 0;
    p.byGame.forEach((v, i) => {
      if (v == null) return;
      const w = games[i]?.weight || 1;
      goals += v * w;
      weights += w;
    });
    return { ...p, weightedAvg: weights ? goals / weights : 0 };
  });
  return {
    games,
    players,
    rankedGames: games.filter(g => g.rank != null).length,
    pointsPerGame: sw ? score / sw : 0,
    diffPerGame: sw ? difference / sw : 0,
    rawPoints: analysis.n
      ? analysis.games.reduce((v, g) => v + (g.result === 'S' ? 2 : g.result === 'U' ? 1 : 0), 0) / analysis.n
      : 0,
    rawDiff: analysis.n ? analysis.games.reduce((v, g) => v + g.diff, 0) / analysis.n : 0
  };
}

// Identity in these PDFs is only a name, not a unique ID. Compare a name only
// within the same club's sides, flag it as a possible match and show evidence.
function teamLabel(name, group) {
  const g = String(group || '');
  if (/(?:männliche|männl\.)\s+Jugend\s+A/i.test(g) && !/jugend/i.test(name)) return name + ' (A-Jugend)';
  if (/(?:Alte Herren|Ü\s*40|U40)/i.test(g) && !/Alte Herren|Ü\s*40/i.test(name)) return name + ' (Ü40)';
  if (/Ü\s*32|U32/i.test(g) && !/Ü\s*32/i.test(name)) return name + ' (Ü32)';
  return name;
}
export function otherTeamAppearances(matches, team, player) {
  const homeClub = clubName(team),
    name = key(player);
  const count = new Map();
  for (const m of matches) {
    if (!m?.id) continue;
    for (const side of [m.home, m.away]) {
      if (!side?.name || clubName(side.name) !== homeClub) continue;
      if (!side.players?.some(p => key(p.name) === name)) continue;
      const label = teamLabel(side.name, m.group);
      const line = count.get(label) || { team: label, ids: new Set(), groups: new Set() };
      line.ids.add(m.id);
      if (m.date && (!line.latest || m.date > line.latest)) line.latest = m.date;
      if (m.group) line.groups.add(m.group);
      count.set(label, line);
    }
  }
  const appearances = [...count.values()]
    .map(t => ({
      team: t.team,
      games: t.ids.size,
      lastDate: t.latest || '',
      groups: [...t.groups]
    }))
    .sort((a, b) => b.games - a.games || a.team.localeCompare(b.team, 'de'));
  const top = appearances[0],
    next = appearances[1];
  const main = top && top.games >= 2 && (!next || top.games >= next.games * 2) ? top.team : null;
  return {
    appearances,
    other: appearances.filter(x => x.team !== team),
    main,
    certainty: 'Namensabgleich aus geladenen Spielberichten; keine eindeutige Spieler-ID'
  };
}
