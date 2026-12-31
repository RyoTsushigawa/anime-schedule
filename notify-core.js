'use strict';
// Benachrichtigungen (the bell): the rules, without the page, so they can be tested. Everything comes from data
// the site already has; nothing is guessed. Each notification has a stable id, so the dot on the bell only shows
// what this browser hasn't opened yet. Reminders that should come back (gaps in the Guckplan, deadlines) get a
// new id each day they are due.
const NotifyCore = (() => {
  const DEFAULTS = { on: { news: true, feature: true, gaps: true, trailer: true, gift: true }, timing: {} };
  // what can be switched on, in the order of the settings
  const GROUPS = [
    [
      'Allgemein',
      [
        ['news', 'Ankündigungen'],
        ['feature', 'Neue Features'],
        ['trailer', 'Trailer watch: am Tag davor und am Tag'],
        ['gift', 'Geschenke und Amtliche Schreiben aus dem Taler-Shop']
      ]
    ],
    [
      'Guckplan',
      [
        ['gaps', 'Lücken in meiner Spalte und Serien, die mitten in der Season dazukommen'],
        ['gapsEarly', 'Schon 3 Tage vor Season-Start erinnern']
      ]
    ],
    [
      'Fristen',
      [
        ['dl.draft', 'Anime Draft: Runde schließt'],
        ['dl.jar', 'Prediction Jar: Einsendeschluss'],
        ['dl.bets', 'Season-Wetten: Ende der ersten Woche'],
        ['dl.awards', 'Awards: Abstimmung schließt'],
        ['dl.preview', 'Season Preview: Stimmen bringen Taler'],
        ['dl.boerse', 'Börse: Season-Ende (verkaufen oder ♥)']
      ]
    ],
    [
      'Ergebnisse',
      [
        ['draftResult', 'Draft: dein Pick nach jeder Runde'],
        ['boerse.orders', 'Börse: Limit-Order ausgeführt'],
        ['boerse.halted', 'Börse: eine deiner Aktien ausgesetzt'],
        ['boerse.bets', 'Börse: Season-Wette ausgewertet'],
        ['boerse.season', 'Börse: dein Start in die neue Season'],
        ['board', 'Pinnwand: neue Notiz'],
        ['awards', 'Awards: Ergebnis aufgelöst']
      ]
    ]
  ];
  const TIMING = [
    ['before', '1 Tag vorher'],
    ['day', 'am Tag'],
    ['both', 'beides']
  ];
  const DAY = 86400000;
  const berlinDay = t => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Berlin' }).format(new Date(t));
  const fmt = t =>
    new Date(t).toLocaleDateString('de-DE', {
      timeZone: 'Europe/Berlin',
      weekday: 'short',
      day: 'numeric',
      month: 'short'
    });
  function merge(saved) {
    return { on: { ...DEFAULTS.on, ...(saved?.on || {}) }, timing: { ...(saved?.timing || {}) } };
  }
  const isOn = (prefs, key) => !!prefs.on[key];
  // Trailer watch (trailer-watch.json): { season, day: 'YYYY-MM-DD', time: 'HH:MM', or '' while the time is open }
  const watchValid = tw =>
    /^\d{4}-\d{2}-\d{2}$/.test(tw?.day || '') && /^(\d{2}:\d{2})?$/.test(tw.time || '') && !!tw.season;
  const watchWhen = tw => fmt(Date.parse(tw.day + 'T12:00:00Z')) + ', ' + (tw.time || 'Uhrzeit tba');
  // a Berlin wall-clock time as an instant
  function berlinAt(day, time) {
    const guess = Date.parse(day + 'T' + time + ':00Z');
    const p = Object.fromEntries(
      new Intl.DateTimeFormat('en-GB', {
        timeZone: 'Europe/Berlin',
        hourCycle: 'h23',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit'
      })
        .formatToParts(guess)
        .map(x => [x.type, x.value])
    );
    return 2 * guess - Date.parse(`${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:00Z`);
  }
  // the day before and the day itself (until three hours after the start, when the time is known)
  function watchItem(prefs, tw, now) {
    if (!isOn(prefs, 'trailer') || !watchValid(tw)) return null;
    const today = berlinDay(now),
      eve = berlinDay(Date.parse(tw.day + 'T12:00:00Z') - DAY);
    if (today !== tw.day && today !== eve) return null;
    if (today === tw.day && tw.time && now > berlinAt(tw.day, tw.time) + 3 * 3600000) return null;
    return {
      id: 'tw:' + tw.day + ':' + tw.time + ':' + today,
      cat: 'event',
      title: 'Trailer watch ' + tw.season,
      link: 'season-preview.html',
      text:
        (today === tw.day ? 'Heute' : 'Morgen') +
        (tw.time ? ' um ' + tw.time : ', Uhrzeit tba') +
        '. Die Auswahl: Ja, Nein oder Vielleicht in der Season Preview.'
    };
  }
  // a deadline at an instant (a lock at midnight counts for the day before it): "before" is the day before that day,
  // "day" is that day itself; nothing once it has passed
  function due(deadline, timing = 'before', now = Date.now()) {
    if (!(deadline > now)) return null;
    const last = berlinDay(deadline - 1),
      today = berlinDay(now),
      eve = berlinDay(Date.parse(last + 'T12:00:00Z') - DAY);
    if (today === last && timing !== 'before') return 'day';
    if (today === eve && timing !== 'day') return 'before';
    return null;
  }
  // a deadline notification, when it is switched on and due
  function deadline(prefs, key, at, now, { title, text = '', link = '', id }) {
    if (!isOn(prefs, key) || !at) return null;
    const when = due(at, prefs.timing[key] || 'before', now);
    if (!when) return null;
    return {
      id: 'dl:' + id + ':' + berlinDay(now),
      cat: 'deadline',
      title,
      text: (when === 'day' ? 'Heute, ' : 'Morgen, ') + 'bis ' + fmt(at - 1) + ' 23:59.' + (text ? ' ' + text : ''),
      link
    };
  }
  // empty cells of one column in a plan (no Ja/Nein/Vielleicht/…): the shows still to decide on
  function gaps(plan, column) {
    if (!plan?.shows || !column || !(plan.columns || []).some(c => c.name === column && !c.hidden)) return [];
    // (a bare number in the title column is the sheet's count row, not a show)
    return plan.shows
      .filter(s => !s.hidden && !/^\d+$/.test(String(s.romaji).trim()) && !String(s.votes?.[column] ?? '').trim())
      .map(s => s.english || s.romaji);
  }
  function gapItem(prefs, { season, start, missing }, now) {
    if (!isOn(prefs, 'gaps') || !missing?.length || !start) return null;
    const from = start - (isOn(prefs, 'gapsEarly') ? 3 * DAY : 0);
    if (now < from || now > start + 92 * DAY) return null;
    return {
      id: 'gaps:' + season + ':' + berlinDay(now),
      cat: 'gaps',
      title: `Guckplan ${season}: ${missing.length} ${missing.length === 1 ? 'Serie' : 'Serien'} ohne Antwort`,
      text:
        'In deiner Spalte fehlt noch Ja, Nein oder Vielleicht bei ' +
        missing.slice(0, 3).join(', ') +
        (missing.length > 3 ? ' und weiteren.' : '.'),
      link: './?view=week'
    };
  }
  // Shows that joined the running season's list after it had started (seasons.json `added`), newest first; no shorts
  const SEASON_KEYS = ['winter', 'spring', 'summer', 'fall'];
  function lateShows(catalog, now = Date.now()) {
    const [year, month] = berlinDay(now).split('-').map(Number);
    return (catalog?.seasons?.[`${SEASON_KEYS[Math.floor((month - 1) / 3)]}-${year}`] || [])
      .filter(x => x.added && !x.short)
      .sort((a, b) => b.added.localeCompare(a.added));
  }
  const lateText = (x, now = Date.now()) =>
    x.rough
      ? 'Start: ' + x.rough
      : x.premiere
        ? (x.premiere * 1000 > now ? 'Startet ' : 'Gestartet ') + fmt(x.premiere * 1000)
        : 'Start offen';
  // all personal notifications from what the page could load (missing data: just fewer notifications)
  function personal(prefs, d, now = Date.now()) {
    const out = [],
      add = x => {
        if (x) out.push(x);
      };
    const recent = (day, days) => day && Date.parse(day + 'T12:00:00Z') >= now - days * DAY;
    add(gapItem(prefs, d.gaps || {}, now));
    add(watchItem(prefs, d.trailerWatch, now));
    if (isOn(prefs, 'gaps'))
      for (const x of lateShows(d.catalog, now).filter(x => recent(x.added, 14)))
        out.push({
          id: 'late:' + x.livechartId,
          cat: 'event',
          title: 'Neu in dieser Season: ' + (x.english || x.romaji),
          text: 'Kam erst nach dem Season-Start dazu · ' + lateText(x, now),
          link: './?view=week'
        });
    if (isOn(prefs, 'gift'))
      for (const g of (d.gifts || []).filter(g => recent(g.at.slice(0, 10), 14)))
        out.push({
          id: 'gift:' + g.at,
          cat: 'event',
          title: 'Geschenk von ' + g.from,
          text: g.text ? '„' + g.text + '“' : 'Schau im Taler-Shop nach.',
          link: 'shop.html'
        });
    // letters: one for me, a case I may decide, the verdict on one of mine
    if (isOn(prefs, 'gift'))
      for (const l of (d.letters || []).filter(l => recent(l.at.slice(0, 10), 14))) {
        const mine = l.to === d.person || l.by === d.person;
        const title =
          l.status === 'sent' && l.to === d.person
            ? 'Post vom Amt'
            : l.status === 'appeal' && !mine
              ? 'Ein Fall wartet auf ein Urteil'
              : l.judge && mine
                ? 'Urteil: ' + (l.status === 'lifted' ? 'Bescheid aufgehoben' : 'Bescheid bestätigt')
                : '';
        if (title)
          out.push({
            id: 'letter:' + l.id + ':' + l.status,
            cat: 'event',
            title,
            text: l.judge
              ? l.judge + ' hat über das Schreiben von ' + l.by + ' an ' + l.to + ' entschieden.'
              : mine
                ? l.by + ' hat dir ein Amtliches Schreiben zustellen lassen.'
                : l.to + ' wehrt sich gegen ein Schreiben von ' + l.by + '.',
            link: 'shop.html'
          });
      }
    // deadlines
    const draft = d.draft;
    if (draft?.open && draft.locks?.length) {
      const lock = draft.locks[draft.round - 1];
      add(
        deadline(prefs, 'dl.draft', lock, now, {
          id: 'draft:' + draft.round,
          title: `Anime Draft: Runde ${draft.round} schließt`,
          link: 'season-club.html#draft',
          text: draft.mine?.list?.length
            ? 'Deine Liste steht, du kannst sie noch ändern.'
            : 'Du hast noch keine Liste gespeichert.'
        })
      );
    }
    if (d.jar && d.nextStart && !(d.jar.submitted || []).includes(d.person))
      add(
        deadline(prefs, 'dl.jar', d.nextStart, now, {
          id: 'jar:' + d.next,
          title: 'Prediction Jar: Einsendeschluss',
          link: 'season-club.html',
          text: 'Du hast noch nicht versiegelt.'
        })
      );
    const betting = d.nextStocks?.betting;
    if (betting?.open)
      add(
        deadline(prefs, 'dl.bets', Date.parse(betting.close), now, {
          id: 'bets:' + d.next,
          title: 'Season-Wetten schließen',
          link: 'season-club.html#wetten'
        })
      );
    if (d.awards && !d.awards.closed && !(d.awards.voters || []).includes(d.person))
      add(
        deadline(prefs, 'dl.awards', Date.parse(d.awards.closesAt), now, {
          id: 'awards:' + d.awards.season,
          title: 'Awards: Abstimmung schließt',
          link: 'awards.html',
          text: 'Du hast noch nicht abgestimmt.'
        })
      );
    if (d.previewUntil)
      add(
        deadline(prefs, 'dl.preview', d.previewUntil, now, {
          id: 'preview:' + d.next,
          title: 'Season Preview: letzte Tage mit Taler',
          link: 'season-preview.html',
          text: 'Neue Stimmen bringen danach keine Taler mehr.'
        })
      );
    const acc = d.stocks?.account;
    if (acc && d.stocks.to) {
      const keep = new Set(acc.collect || []),
        open = Object.entries(acc.holdings || {}).filter(([t, c]) => c > 0 && !keep.has(t)).length;
      if (open)
        add(
          deadline(prefs, 'dl.boerse', Date.parse(d.stocks.to), now, {
            id: 'boerse:' + d.stocks.season,
            title: `Börse: ${d.stocks.season} endet`,
            link: 'boerse.html',
            text: `${open} ${open === 1 ? 'Serie' : 'Serien'} noch im Depot: verkaufen, als ♥ behalten oder −10 % Rückkauf.`
          })
        );
    }
    // results and events
    if (isOn(prefs, 'draftResult') && draft?.rounds?.length) {
      const r = draft.rounds[draft.rounds.length - 1];
      if (r.lockedAt >= now - 4 * DAY) {
        const mine = r.picks.filter(p => p.person === d.person).map(p => d.title(p.id));
        out.push({
          id: 'draftres:' + d.next + ':' + r.round,
          cat: 'result',
          title: `Draft Runde ${r.round} ist ausgelost`,
          link: 'season-club.html#draft',
          text: mine.length
            ? 'Dein Pick: ' + mine.join(', ') + '.'
            : 'Diesmal kein Pick für dich (gespart oder nichts mehr frei).'
        });
      }
    }
    if (acc) {
      if (isOn(prefs, 'boerse.orders'))
        for (const o of (acc.orderLog || []).filter(o => o.status === 'filled' && recent(o.day, 3)))
          out.push({
            id: 'order:' + o.id + ':' + o.day,
            cat: 'result',
            title: `Limit-Order ausgeführt: ${o.title}`,
            text: `${Math.abs(o.qty)}× zu ${o.price}.`,
            link: 'boerse.html'
          });
      if (isOn(prefs, 'boerse.halted'))
        for (const t of (d.halted || []).filter(t => (acc.holdings || {})[t] > 0))
          out.push({
            id: 'halt:' + t + ':' + berlinDay(now),
            cat: 'result',
            title: `Börse: ${t} heute ausgesetzt`,
            text: 'Der Kurs ist um 7 % oder mehr gefallen; heute kein Handel mit dieser Aktie.',
            link: 'boerse.html'
          });
      if (isOn(prefs, 'boerse.bets'))
        for (const b of (acc.bets || []).filter(
          b => b.type === 'score' && b.status !== 'open' && recent(b.settledDay, 4)
        ))
          out.push({
            id: 'bet:' + b.id,
            cat: 'result',
            title: `Season-Wette ${b.status === 'won' ? 'gewonnen' : b.status === 'lost' ? 'verloren' : 'erstattet'}`,
            text: (b.legs || []).map(l => l.title).join(', ') + (b.status === 'won' ? ` · +${b.payout} Taler` : ''),
            link: 'season-club.html#wetten'
          });
    }
    const fresh = d.currentStocks?.account;
    if (
      isOn(prefs, 'boerse.season') &&
      fresh?.carriedFrom &&
      d.currentStocks.from &&
      Date.parse(d.currentStocks.from) >= now - 21 * DAY
    )
      out.push({
        id: 'season:' + d.currentStocks.season,
        cat: 'result',
        title: `Börse: willkommen in ${d.currentStocks.season}`,
        link: 'boerse.html',
        text: `1.000 Taler neu + ${fresh.carriedCash ?? fresh.carried} Übertrag aus ${fresh.carriedFrom}.`
      });
    if (isOn(prefs, 'board'))
      for (const n of (d.board || []).filter(n => n.person !== d.person && Date.parse(n.at) >= now - 3 * DAY))
        out.push({
          id: 'board:' + n.id,
          cat: 'social',
          title: `Pinnwand: ${n.person}`,
          text: String(n.text || '').slice(0, 140),
          link: './#board'
        });
    if (isOn(prefs, 'awards') && d.lastAwards?.revealed && Date.parse(d.lastAwards.revealedAt) >= now - 7 * DAY)
      out.push({
        id: 'awardsres:' + d.lastAwards.season,
        cat: 'result',
        title: `Awards ${d.lastAwards.season} sind aufgelöst`,
        link: 'awards.html'
      });
    return out;
  }
  // announcements by kind, as the person wants them
  const curated = (prefs, items, canEdit) =>
    items.filter(a => (a.audience !== 'editors' || canEdit) && isOn(prefs, a.kind === 'feature' ? 'feature' : 'news'));
  return {
    DEFAULTS,
    GROUPS,
    TIMING,
    merge,
    due,
    gaps,
    gapItem,
    lateShows,
    lateText,
    personal,
    curated,
    berlinDay,
    watchValid,
    watchWhen,
    berlinAt,
    watchItem
  };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = NotifyCore;
