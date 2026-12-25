// Read-only statistics. Planned slots are never counted as episodes actually watched.
const WrappedStats = (() => {
  const days = ['Mo.', 'Di.', 'Mi.', 'Do.', 'Fr.', 'Sa.', 'So.'];
  const key = title =>
    String(title || '')
      .normalize('NFKD')
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '');
  const top = values => [...values].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'de'));
  function plan(records, people, person = null) {
    const selected = person ? [person] : people;
    const visible = records.filter(r => selected.includes(r.person));
    const shows = new Map(),
      slots = new Map(),
      daySlots = new Map(days.map(d => [d, new Set()]));
    for (const r of visible) {
      if (!shows.has(r.key)) shows.set(r.key, { title: r.title, people: new Set() });
      shows.get(r.key).people.add(r.person);
      // Unknown times do not imply parallel viewing. Slot numbers can explicitly group them.
      // A year holds several Guckpläne: the same evening in another season is another slot
      const slot = (r.season || '') + r.day + ':' + (r.time || (r.slot ? 'slot' + r.slot : r.key));
      if (!slots.has(slot)) slots.set(slot, new Set());
      slots.get(slot).add(r.key);
      daySlots.get(r.day)?.add(slot);
    }
    // per week: a year's plans follow each other, so their weeks are averaged, not added up
    const seasons = new Set(visible.map(r => r.season)).size || 1;
    const perWeek = n => Math.round((n / seasons) * 10) / 10;
    const showPeople = new Map();
    for (const r of records) {
      if (!showPeople.has(r.key)) showPeople.set(r.key, new Set());
      showPeople.get(r.key).add(r.person);
    }
    const partners = new Map();
    for (const members of showPeople.values()) {
      const names = [...members];
      if (person) {
        if (members.has(person))
          for (const name of names.filter(n => n !== person)) partners.set(name, (partners.get(name) || 0) + 1);
      } else
        for (let i = 0; i < names.length; i++)
          for (let j = i + 1; j < names.length; j++) {
            const pair = [names[i], names[j]].sort().join(' + ');
            partners.set(pair, (partners.get(pair) || 0) + 1);
          }
    }
    const audience = [...shows]
      .map(([id, s]) => ({ key: id, title: s.title, count: showPeople.get(id)?.size || 0 }))
      .sort((a, b) => b.count - a.count || a.title.localeCompare(b.title));
    const exclusive = audience.filter(s => s.count === 1);
    const lastTimes = visible
      .filter(r => /^\d{1,2}:\d{1,2}$/.test(r.time || ''))
      .map(r => {
        const [h, m] = r.time.split(':').map(Number);
        return { ...r, minutes: (h < 6 ? h + 24 : h) * 60 + m };
      })
      .sort((a, b) => b.minutes - a.minutes);
    const perPerson = people.map(name => [name, new Set(records.filter(r => r.person === name).map(r => r.key)).size]);
    return {
      shows: shows.size,
      slots: slots.size,
      minutes: (slots.size * 30) / seasons,
      days: days.map(d => [d, perWeek(daySlots.get(d).size)]),
      busiest: top([...daySlots].map(([d, s]) => [d, perWeek(s.size)]))[0],
      parallel: [...slots.values()].filter(s => s.size > 1).length,
      partner: top(partners)[0] || null,
      popular: audience[0] || null,
      audience,
      exclusive,
      night: lastTimes[0] || null,
      partners: partners.size,
      ranking: top(partners),
      perPerson: top(perPerson),
      keys: [...shows.keys()]
    };
  }
  // genres of the planned shows: [genre, shows, share in percent]
  function genres(keys, media) {
    const known = keys.map(k => media.get(k)?.genres).filter(g => g?.length);
    // AniList matched too few of the shows: no claim about the taste
    if (known.length * 2 < keys.length) return [];
    const count = new Map();
    for (const list of known) for (const g of list) count.set(g, (count.get(g) || 0) + 1);
    return top(count).map(([g, n]) => [g, n, Math.round((n / known.length) * 100)]);
  }
  const GENRE_TITLES = {
    Action: 'Explosionen zum Frühstück',
    Adventure: 'Rucksack immer gepackt',
    Comedy: 'Muskelkater vom Lachen',
    Drama: 'Taschentücher im Großpack',
    Ecchi: 'Nur wegen der Handlung',
    Fantasy: 'Fernweh nach Isekai',
    Horror: 'Schläft mit Licht an',
    'Mahou Shoujo': 'Wartet auf die Verwandlung',
    Mecha: 'Steigt in den Roboter',
    Music: 'Überspringt nie ein Opening',
    Mystery: 'Wusste es seit Folge 2',
    Psychological: 'Traut hier niemandem',
    Romance: 'Wartet auf den ersten Kuss',
    'Sci-Fi': 'Heimweh nach der Zukunft',
    'Slice of Life': 'Tee, Decke, kein Plot',
    Sports: 'Training bis zum Sonnenuntergang',
    Supernatural: 'In einer WG mit Geistern',
    Thriller: 'Lebt von Cliffhangern'
  };
  // One title per person, each given once: whoever stands out most from the others in something gets it.
  // The reason is always that person's own number, so it also holds where a title went to the runner-up.
  function titles(records, people, votes = {}, media = new Map()) {
    const audience = new Map();
    for (const r of records) audience.set(r.key, (audience.get(r.key) || new Set()).add(r.person));
    const clock = m => `${Math.floor(m / 60) % 24}:${String(Math.round(m) % 60).padStart(2, '0')}`;
    const facts = people.flatMap(person => {
      const own = records.filter(r => r.person === person);
      const keys = [...new Set(own.map(r => r.key))];
      if (!keys.length) return [];
      const starts = own.flatMap(r => {
        const [h, m] = /^\d{1,2}:\d{1,2}$/.test(r.time || '') ? r.time.split(':').map(Number) : [];
        return h === undefined ? [] : [(h < 6 ? h + 24 : h) * 60 + m];
      });
      const mean = list => (list.length ? list.reduce((a, b) => a + b, 0) / list.length : null);
      return {
        person,
        shows: keys.length,
        start: starts.length > 2 ? Math.round(mean(starts)) : null,
        company: mean(keys.map(k => audience.get(k).size)),
        alone: keys.filter(k => audience.get(k).size === 1).length,
        weekend: Math.round((own.filter(r => ['Sa.', 'So.'].includes(r.day)).length / own.length) * 100),
        votes: votes[person] || {},
        genres: new Map(genres(keys, media).map(([g, , share]) => [g, share]))
      };
    });
    const num = n => n.toLocaleString('de-DE', { maximumFractionDigits: 1 });
    const times = n => (n === 1 ? 'Einmal' : n + ' Mal');
    const offers = [
      ['Ein Leben reicht nicht', f => f.shows, f => `${f.shows} Serien auf dem Plan`],
      [
        'Kleine Karte, drei Sterne',
        f => -f.shows,
        f => `Nur ${f.shows} ${f.shows === 1 ? 'Serie' : 'Serien'}, dafür gut ausgesucht`
      ],
      ['Mitternacht ist Vorabend', f => f.start, f => `Startet im Schnitt um ${clock(f.start)} Uhr`],
      ['Opening vor dem Abendbrot', f => f.start && -f.start, f => `Startet im Schnitt schon um ${clock(f.start)} Uhr`],
      ['Nie ohne mein Rudel', f => f.company, f => `Im Schnitt ${num(f.company)} Pläne pro Serie`],
      [
        'Schatzsuche abseits der Wege',
        f => f.alone || null,
        f => `${f.alone} ${f.alone === 1 ? 'Serie' : 'Serien'}, die sonst niemand hatte`
      ],
      ['Schrödingers Zusage', f => f.votes.maybe || null, f => `${times(f.votes.maybe)} „Vielleicht“ im Guckplan`],
      ['Allein in den Dungeon', f => f.votes.alone || null, f => `${times(f.votes.alone)} „Allein“ im Guckplan`],
      ['Bellys treuer Sidekick', f => f.votes.belly || null, f => `${times(f.votes.belly)} „Wenn Belly dabei ist“`],
      ['Speedrun durchs Wochenende', f => f.weekend, f => `${f.weekend} % am Samstag und Sonntag`],
      ['Feierabend beginnt mit dem Opening', f => -f.weekend, f => `${100 - f.weekend} % von Montag bis Freitag`],
      ...genres([...audience.keys()], media)
        .slice(0, 8)
        .map(([g]) => [
          GENRE_TITLES[g] || 'Im Bann von ' + g,
          f => f.genres.get(g) ?? null,
          f => `${f.genres.get(g)} % ${g}`
        ])
    ];
    const bids = offers.flatMap(([title, value, reason]) => {
      const held = facts.map(f => [f, value(f)]).filter(([, v]) => v !== null && Number.isFinite(v));
      const mean = held.reduce((n, [, v]) => n + v, 0) / held.length;
      const spread = Math.sqrt(held.reduce((n, [, v]) => n + (v - mean) ** 2, 0) / held.length);
      return held.map(([f, v]) => ({
        person: f.person,
        title,
        reason: reason(f),
        lead: spread ? (v - mean) / spread : 0
      }));
    });
    const given = new Map();
    for (const b of bids.sort((a, b) => b.lead - a.lead || a.person.localeCompare(b.person, 'de')))
      if (!given.has(b.person) && ![...given.values()].some(g => g.title === b.title)) given.set(b.person, b);
    return [...given.values()];
  }
  // how much two plans overlap: shared shows out of all shows of the two, in percent
  function overlap(records, people) {
    const own = new Map(people.map(p => [p, new Set(records.filter(r => r.person === p).map(r => r.key))]));
    return people.map(a =>
      people.map(b => {
        const both = [...own.get(a)].filter(k => own.get(b).has(k)).length;
        return { both, share: Math.round((both / (own.get(a).size + own.get(b).size - both || 1)) * 100) };
      })
    );
  }
  function list(entries, start, end) {
    const from = date =>
      date?.year && date?.month && date?.day ? new Date(date.year, date.month - 1, date.day).getTime() : NaN;
    const completed = entries.filter(
      e => e.status === 'COMPLETED' && from(e.completedAt) >= start && from(e.completedAt) < end
    );
    const current = entries.filter(e => ['CURRENT', 'REPEATING'].includes(e.status));
    // Watch time: completed in the window (all episodes), plus progress on this season's own shows that
    // are still running, paused or dropped. Older unfinished shows can't be dated, so they don't count.
    // the seasons in the window: one for a season, four for a year
    const seasons = new Set();
    for (const d = new Date(start); d.getTime() < end; d.setMonth(d.getMonth() + 3))
      seasons.add(['WINTER', 'SPRING', 'SUMMER', 'FALL'][Math.floor(d.getMonth() / 3)] + ' ' + d.getFullYear());
    const done = new Set(completed);
    const watchedEpisodes = e =>
      done.has(e)
        ? e.media.episodes || e.progress || 0
        : seasons.has(e.media.season + ' ' + e.media.seasonYear) &&
            ['CURRENT', 'REPEATING', 'PAUSED', 'DROPPED'].includes(e.status)
          ? e.progress || 0
          : 0;
    const watched = entries.map(e => [e, watchedEpisodes(e)]).filter(([, n]) => n > 0);
    const genres = new Map();
    for (const e of completed)
      for (const genre of e.media.genres || []) genres.set(genre, (genres.get(genre) || 0) + 1);
    const rated = completed.filter(e => e.score > 0);
    const mean = rated.length ? rated.reduce((n, e) => n + e.score, 0) / rated.length : 0;
    const dates = new Map();
    for (const e of completed) {
      const day = [e.completedAt.year, e.completedAt.month, e.completedAt.day].join('-');
      dates.set(day, (dates.get(day) || 0) + 1);
    }
    const ratings = new Map();
    for (const e of rated) {
      const id = e.media.idMal ? 'mal:' + e.media.idMal : key(e.media.title.romaji || e.media.title.english);
      if (!ratings.has(id)) ratings.set(id, []);
      ratings.get(id).push(e);
    }
    const debates = [...ratings.values()]
      .filter(es => es.length > 1)
      .map(es => ({
        title: es[0].media.title.english || es[0].media.title.romaji,
        gap: Math.max(...es.map(e => e.score)) - Math.min(...es.map(e => e.score))
      }))
      .filter(e => e.gap > 0)
      .sort((a, b) => b.gap - a.gap);
    // Only records with a known completion date can be attributed to the selected season.
    return {
      rated: rated.length,
      mean,
      finishDay: top(dates)[0] || null,
      debate: debates[0] || null,
      completed: completed.length,
      minutes: completed.reduce((n, e) => n + (e.media.episodes || 0) * (e.media.duration || 24), 0),
      durationEstimated: completed.some(e => !e.media.duration),
      current: current.length,
      watchEpisodes: watched.reduce((n, [, k]) => n + k, 0),
      watchMinutes: watched.reduce((n, [e, k]) => n + k * (e.media.duration || 24), 0),
      watchShows: watched.length,
      episodes: completed.reduce((n, e) => n + (e.media.episodes || 0), 0),
      genre: top(genres)[0] || null,
      // The same show from several accounts is one row, with their average rating
      favourites: [...ratings.values()]
        .map(es => ({
          title: es[0].media.title.english || es[0].media.title.romaji,
          score: Math.round(es.reduce((n, e) => n + e.score, 0) / es.length)
        }))
        .sort((a, b) => b.score - a.score)
        .slice(0, 3),
      undated: entries.filter(e => e.status === 'COMPLETED' && !Number.isFinite(from(e.completedAt))).length
    };
  }
  const shared = name => key(name) === 'maryo';
  const peopleCount = people => people.reduce((n, p) => n + (shared(p) ? 2 : 1), 0);
  const listsAllowed = tab => Number.isFinite(tab?.start) && tab.start >= new Date(2027, 0, 1).getTime();
  return { plan, list, genres, titles, overlap, key, days, shared, peopleCount, listsAllowed };
})();
