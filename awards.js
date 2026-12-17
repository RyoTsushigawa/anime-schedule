'use strict';
// Seasonal Anime Awards: 23 categories like the Crunchyroll Anime Awards, Eurovision points (12, 10, 8 for
// three places per category), a Ceddl of the Year from candidates collected over the season. With the votes helper
// (config.json previewVotesUrl, workers/season-votes) the ballots are shared and stay secret until someone
// presses "Auflösen"; then everyone sees the winners and voting closes. Without it, the ballot stays in this
// browser and can be copied for Discord. Each person's picks are also kept locally as a draft.

// Categories like the Crunchyroll Anime Awards, in groups. The kind decides what can be picked: a show from
// the Guckplan (genre or new/sequel filters when AniList knows the show), a character of the season's shows
// ("Name (Anime)"), a couple of two characters, an opening or ending (AnimeThemes; the show itself while its
// songs aren't known), or a Ceddl candidate collected over the season.
const AWARD_GROUPS = [
  [
    'Hauptpreise',
    [
      ['best', 'Anime der Season'],
      ['new', 'Beste neue Serie', 'new'],
      ['sequel', 'Beste Fortsetzung', 'sequel'],
      ['surprise', 'Größte Überraschung', 'start'],
      ['finale', 'Bestes Finale', 'end']
    ]
  ],
  [
    'Genres',
    [
      ['action', 'Bester Action-Anime', 'genre:Action'],
      ['comedy', 'Beste Comedy', 'genre:Comedy'],
      ['romance', 'Beste Romanze', 'genre:Romance'],
      ['drama', 'Bestes Drama', 'genre:Drama'],
      ['fantasy', 'Bestes Fantasy / Isekai', 'genre:Fantasy'],
      ['sliceoflife', 'Bestes Slice of Life', 'genre:Slice of Life']
    ]
  ],
  [
    'Figuren',
    [
      ['protagonist', 'Beste Hauptfigur', 'char:MAIN'],
      ['supporting', 'Beste Nebenfigur', 'char:SUPPORTING'],
      ['villain', 'Bester Bösewicht', 'char'],
      ['couple', 'Bestes Paar', 'couple'],
      ['waifu', 'Best Waifu', 'char:Female']
    ]
  ],
  [
    'Handwerk',
    [
      ['animation', 'Beste Animation'],
      ['soundtrack', 'Bester Soundtrack'],
      ['design', 'Bestes Charakterdesign'],
      ['fight', 'Beste Kampfszene'],
      ['opening', 'Bestes Opening', 'theme:OP'],
      ['ending', 'Bestes Ending', 'theme:ED']
    ]
  ],
  ['Ceddl of the Year', [['ceddl', 'Ceddl of the Year', 'ceddl']]]
];
// Eurovision style: three places per category
const POINTS = [12, 10, 8];
const CUSTOM_KIND_LABEL = { show: 'Anime', char: 'Figur', free: 'Freitext' };

const seasonSelect = $('awardsSeason');
const personSelect = $('awardsPerson');
const ballotElement = $('awardsBallot');
const copyButton = $('awardsCopy');
const awardsStatus = $('awardsStatus');
let nominees = new Map(),
  extraTitles = new Set(); // extraTitles: AniList season entries outside the Guckplan
let ballot = {};
let skipped = new Set(); // U59: categories this voter leaves out on purpose (kept in the draft as _skipped)
let seasonRequest = 0;
let people = [];
// A Guckplan column shared by two people still gives each of them a ballot of their own
const BALLOT_PEOPLE = { MaRyo: ['Marvin', 'Ryo'] };
const voters = names => names.flatMap(name => BALLOT_PEOPLE[name] || [name]);
let voteApi = '';
// only for yourself: your AniList login or your PIN goes with the ballot (identity.js)
const ID = typeof Identity === 'undefined' ? null : Identity;
const drawIdentity = () => {
  if (ID && $('awardsIdentity')) ID.draw($('awardsIdentity'), revealed() ? '' : personSelect.value, () => drawShared());
};
let shared = null; // the helper's answer for this season: { revealed, voters, ballots?, customCategories? } or { error }
let customCategories = []; // [{ id, label, kind: 'show' | 'char' | 'free', by }]
let infoReady = false; // AniList's answer (or its failure) is in: only then is a pick checked against the choices
let showInfo = new Map(); // title → { genres, sequel, chars: [{ name, role }], cover } from AniList, when reachable
let ceddl = []; // Ceddl of the Year candidates: [{ id, name, anime, by }]
let myScores = new Map(); // title → this person's own Troddl score (0–100), when they're confirmed: a hint while voting
let themes = new Map(); // title → [{ type: 'OP' | 'ED', slug, song, artists, audio }] from AnimeThemes, when reachable

function ballotKey() {
  return 'seasonal-awards:' + JSON.stringify([SHEET_ID, seasonSelect.value, personSelect.value]);
}
const seasonName = () => seasonSelect.selectedOptions[0]?.textContent || '';
const isYearly = (name = seasonName()) => /^Jahr 20\d{2}$/.test(name);
const revealed = () => !!shared?.revealed;
const picksOf = value => (Array.isArray(value) ? value : value ? [value] : []).map(v => String(v || ''));

function categoriesFor(custom = customCategories, name = seasonName()) {
  const yearly = isYearly(name);
  const base = AWARD_GROUPS.map(([group, list]) => [
    group,
    list.map(([id, label, kind]) => [id, id === 'best' && yearly ? 'Anime des Jahres' : label, kind])
  ]);
  if (custom?.length)
    base.push([
      'Eigene Kategorien',
      custom.map(c => [c.id, c.name || c.label, c.kind === 'show' ? undefined : c.kind])
    ]);
  return base;
}
const allGroups = () => categoriesFor(customCategories);
const allCategories = (custom = customCategories, name = seasonName()) =>
  categoriesFor(custom, name).flatMap(([, list]) => list);
// the show after "Auflösen": the big ones last
function revealOrder() {
  const cats = allCategories();
  return [
    ...cats.filter(([id]) => id !== 'best' && id !== 'ceddl'),
    ...cats.filter(([id]) => id === 'ceddl'),
    ...cats.filter(([id]) => id === 'best')
  ];
}

// what a category offers
const charLabel = (c, title) => `${c.name} (${title})`;
// char:MAIN / char:SUPPORTING by AniList role, char:Female by gender (only AniList's "Male" is left out, no gender stays in)
const charFits = (c, kind) => {
  const want = kind.split(':')[1];
  return !want || c.role === want || (want === 'Female' && c.gender !== 'Male');
};
const themeLabel = (t, title) => `${title} – ${t.slug} „${t.song}“`;
const themesOf = (title, type) => (themes.get(title) || []).filter(t => t.type === type);
// A 2-cour (or longer) show counts in both its seasons, like a show split into two seasons does; only
// Größte Überraschung and Beste neue Serie stay where it starts, Bestes Finale where it ends. Yearly Awards: no limit.
const stageOf = t => (isYearly() ? '' : showInfo.get(t)?.stage || '');
function optionsFor(kind) {
  const titles = [...nominees.values()].filter(t =>
    kind === 'start' || kind === 'new' ? stageOf(t) !== 'end' : kind !== 'end' || stageOf(t) !== 'start'
  );
  if (!kind || kind === 'start' || kind === 'end') return titles;
  if (kind === 'free') return titles;
  if (kind === 'new' || kind === 'sequel')
    return titles.filter(t => {
      const i = showInfo.get(t);
      return !i || i.sequel === null || i.sequel === (kind === 'sequel');
    });
  if (kind.startsWith('genre:')) {
    const g = kind.slice(6);
    return titles.filter(t => {
      const i = showInfo.get(t);
      return !i?.genres?.length || i.genres.includes(g) || (g === 'Fantasy' && i.genres.includes('Isekai'));
    });
  }
  if (kind.startsWith('char') || kind === 'couple') {
    return titles.flatMap(t => (showInfo.get(t)?.chars || []).filter(c => charFits(c, kind)).map(c => charLabel(c, t)));
  }
  if (kind === 'ceddl') return ceddl.map(c => (c.anime ? `${c.name} (${c.anime})` : c.name));
  // a show's openings / endings; a show whose songs aren't known is picked by its title
  if (kind.startsWith('theme:'))
    return titles.flatMap(t => {
      const list = themesOf(t, kind.slice(6));
      return list.length ? list.map(x => themeLabel(x, t)) : [t];
    });
  return titles;
}
// nothing to pick in this category this season (no fitting show, no Ceddl candidate yet): only a hint, and it isn't "offen"
const noChoice = kind =>
  !!kind && kind !== 'couple' && kind !== 'free' && kind !== 'ceddl' && !!showInfo.size && !optionsFor(kind).length;
const valid = (kind, value) => {
  if (!value) return true;
  // Ceddl: free text too (characters without a name), the collected candidates are only suggestions
  if (kind === 'free' || kind === 'ceddl') return value.length <= 120;
  if (kind === 'couple') {
    const parts = value.split(' × ');
    return parts.length === 2 && parts.every(p => optionsFor('char').includes(p) || (!showInfo.size && p.trim()));
  }
  // characters without AniList: free text is allowed, the voters agree on the spelling themselves
  if (kind?.startsWith('char') && !showInfo.size) return true;
  // picked before the songs were known: the show's title still counts
  if (kind?.startsWith('theme:') && [...nominees.values()].includes(value)) return true;
  return optionsFor(kind).includes(value);
};

function ballotSummary() {
  return allCategories().flatMap(([id, label]) => {
    if (skipped.has(id)) return [label + ': ausgelassen'];
    const list = (ballot[id] || []).map((v, i) => v && `${POINTS[i]} ${v}`).filter(Boolean);
    return list.length ? [label + ': ' + list.join(' · ')] : [];
  });
}

// Points per category: 12 / 10 / 8 by place; ties go to more 12s, then more 10s (as at the Eurovision)
function awardsResults(ballots, cats = allCategories()) {
  return cats.map(([id, label]) => {
    const score = new Map();
    for (const b of ballots || [])
      picksOf(b.picks?.[id]).forEach((title, i) => {
        if (!title || i >= POINTS.length) return;
        const s = score.get(title) || { points: 0, places: [0, 0, 0] };
        s.points += POINTS[i];
        s.places[i]++;
        score.set(title, s);
      });
    const ranked = [...score]
      .sort(
        (a, b) =>
          b[1].points - a[1].points ||
          b[1].places[0] - a[1].places[0] ||
          b[1].places[1] - a[1].places[1] ||
          a[0].localeCompare(b[0], 'de')
      )
      .map(([title, s]) => [title, s.points]);
    return { id, label, ranked, top: ranked[0]?.[1] || 0 };
  });
}
const winnersOf = r => (r.ranked.length ? [r.ranked[0][0]] : []);
function resultsText() {
  const lines = awardsResults(shared?.ballots)
    .filter(r => r.ranked.length)
    .map(r => '**' + r.label + ':** ' + winnersOf(r).join(' / ') + ' (' + r.top + ' Punkte)');
  return [(isYearly() ? '🏆 Jahres-Awards · ' : '🏆 Seasonal Anime Awards · ') + seasonName(), ...lines].join('\n');
}

// the result as a picture for Discord: one card per category with the winner, its show's cover and the points
const winnerCover = w =>
  showInfo.get(w)?.cover ||
  showInfo.get(w.match(/\(([^()]+)\)$/)?.[1])?.cover ||
  showInfo.get(w.split(' – ')[0])?.cover ||
  '';
const loadCover = src =>
  new Promise(done => {
    if (!src) return done(null);
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => done(img);
    img.onerror = () => done(null);
    img.src = src;
  });
async function resultsPicture(rows, heading) {
  const COLS = 3,
    CW = 340,
    CH = 118,
    GAP = 10,
    PAD = 16,
    TOP = 60,
    COVER_W = 64;
  const c = document.createElement('canvas'),
    x = c.getContext('2d');
  c.width = PAD * 2 + COLS * CW + (COLS - 1) * GAP;
  c.height = TOP + Math.ceil(rows.length / COLS) * (CH + GAP) - GAP + PAD;
  x.fillStyle = '#16171b';
  x.fillRect(0, 0, c.width, c.height);
  x.textBaseline = 'top';
  x.fillStyle = '#e8e8ec';
  x.font = '700 24px system-ui, sans-serif';
  x.fillText(heading, PAD, 20, c.width - PAD * 2);
  const covers = await Promise.all(rows.map(r => loadCover(r.cover)));
  // at most `max` lines of text in `width`, the last one cut with …
  const wrap = (text, width, max) => {
    const lines = [];
    for (const w of text.split(' ')) {
      const last = lines.at(-1);
      if (last !== undefined && x.measureText(last + ' ' + w).width <= width) lines[lines.length - 1] = last + ' ' + w;
      else lines.push(w);
    }
    if (lines.length > max) {
      lines.length = max;
      let l = lines[max - 1];
      while (l && x.measureText(l + '…').width > width) l = l.slice(0, -1);
      lines[max - 1] = l + '…';
    }
    return lines;
  };
  rows.forEach((r, i) => {
    const cx = PAD + (i % COLS) * (CW + GAP),
      cy = TOP + Math.floor(i / COLS) * (CH + GAP);
    x.fillStyle = '#22242a';
    x.beginPath();
    x.roundRect(cx, cy, CW, CH, 10);
    x.fill();
    const img = covers[i],
      tx = cx + 12 + (img ? COVER_W + 12 : 0),
      tw = CW - (tx - cx) - 12;
    if (img) {
      x.save();
      x.beginPath();
      x.roundRect(cx + 10, cy + 10, COVER_W, CH - 20, 6);
      x.clip();
      x.drawImage(img, cx + 10, cy + 10, COVER_W, CH - 20);
      x.restore();
    }
    x.fillStyle = '#9a9ca6';
    x.font = '600 12px system-ui, sans-serif';
    x.fillText(wrap(r.label.toUpperCase(), tw, 1)[0], tx, cy + 12);
    x.fillStyle = '#f2f2f5';
    x.font = '700 15px system-ui, sans-serif';
    wrap(r.winner, tw, 3).forEach((l, j) => x.fillText(l, tx, cy + 32 + j * 19));
    x.fillStyle = '#e2b93b';
    x.font = '700 12px system-ui, sans-serif';
    x.fillText(r.points + ' Punkte', tx, cy + CH - 22);
  });
  return new Promise(done => c.toBlob(done, 'image/png'));
}

// picks marked as not (or no longer) among the choices: they hold back "Stimme abgeben" until changed
const badPicks = () => [...ballotElement.querySelectorAll('.awards-cat:not(.skipped) .awards-place.bad')];
function updateAwardsCopy() {
  const cats = allCategories();
  copyButton.disabled = revealed() ? false : !ballotSummary().length;
  copyButton.textContent = revealed() ? 'Ergebnis für Discord kopieren' : 'Für Discord kopieren';
  $('awardsManual').hidden = true;
  const submit = $('awardsSubmit');
  if (submit)
    submit.disabled =
      !ballotSummary().length || (!!ID && !ID.canAct(personSelect.value)) || !!shared?.closed || !!badPicks().length;
  const filled = cats.filter(([id]) => !skipped.has(id) && (ballot[id] || []).some(Boolean)).length;
  const remaining = cats.filter(
    ([id, , kind]) => !skipped.has(id) && !(ballot[id] || []).some(Boolean) && !noChoice(kind)
  );
  const open = remaining.length;
  // Q23: "Hauptpreise · 3 von 5" in each group's heading (left out counts as done)
  for (const block of ballotElement.querySelectorAll('.awards-block')) {
    const ids = [...block.querySelectorAll('.awards-cat')].map(b => b.dataset.category);
    const done = ids.filter(id => !remaining.some(([r]) => r === id)).length;
    const summary = block.querySelector('summary');
    summary.textContent = `${summary.dataset.group} · ${done} von ${ids.length}`;
    if (done === ids.length) block.dataset.done = '1';
    else delete block.dataset.done;
  }
  const next = $('awardsNextOpen');
  if (next) {
    next.hidden = !open || revealed() || !!shared?.closed;
    next.onclick = () => {
      const target = ballotElement.querySelector(`[data-category="${remaining[0][0]}"]`);
      if (!target) return;
      target.closest('details').open = true;
      target.querySelector('.awards-place :is(input, select)')?.focus();
      target.scrollIntoView({ block: 'center' });
    };
  }
  const bad = badPicks();
  if (submit && bad.length && !submit.title) submit.title = 'Erst die ungültigen Einträge ändern oder leeren';
  if (submit && !bad.length && submit.title.startsWith('Erst die ungültigen')) submit.title = '';
  const nextBad = $('awardsNextBad');
  if (nextBad) {
    nextBad.hidden = !bad.length || revealed() || !!shared?.closed;
    nextBad.onclick = () => {
      bad[0].closest('details').open = true;
      bad[0].querySelector('input, select')?.focus();
      bad[0].scrollIntoView({ block: 'center' });
    };
  }
  $('awardsProgress').textContent =
    `${filled} von ${cats.length} Kategorien ausgefüllt` +
    (skipped.size ? ` · ${skipped.size} ausgelassen` : '') +
    (open ? ` · ${open} offen` : '') +
    (bad.length ? ` · ${bad.length} ungültig` : '');
}
function saveDraft() {
  try {
    localStorage.setItem(ballotKey(), JSON.stringify({ ...ballot, ...(skipped.size && { _skipped: [...skipped] }) }));
    awardsStatus.textContent = voteApi
      ? 'Entwurf gespeichert · mit „Stimme abgeben“ zählt er.'
      : 'Stimmzettel gespeichert.';
  } catch {
    awardsStatus.textContent = 'Speichern ist in diesem Browser gerade nicht möglich.';
  }
  updateAwardsCopy();
}
// one list of choices per kind, shared by the inputs (typing searches it)
function drawLists() {
  const box = $('awardsLists');
  box.replaceChildren(
    ...[...new Set(allCategories().map(([, , kind]) => kind || 'show'))].map(kind => {
      const list = document.createElement('datalist');
      list.id = 'awardsList-' + kind.replace(/\W+/g, '-');
      for (const value of optionsFor(
        kind === 'show' || kind === 'free' ? undefined : kind === 'couple' ? 'char' : kind
      ))
        list.append(new Option(value));
      return list;
    })
  );
}
const listId = kind => 'awardsList-' + (kind || 'show').replace(/\W+/g, '-');
// One place on the ballot: a <select> with the eligible entries (characters grouped by their anime), or a text
// field with suggestions where there is no fixed list (characters without AniList or custom free-text awards)
function choiceField(kind, empty, value) {
  const freeText = kind === 'free' || kind === 'ceddl' || (kind?.startsWith('char') && !showInfo.size);
  if (freeText) {
    const input = document.createElement('input');
    input.className = 'pill';
    input.maxLength = 120;
    input.setAttribute('list', listId(kind === 'free' ? 'show' : kind));
    input.placeholder =
      kind === 'ceddl'
        ? empty.endsWith(' an …')
          ? 'Kandidat oder Freitext …'
          : empty
        : kind === 'free'
          ? empty.endsWith(' an …')
            ? 'Freitext eingeben …'
            : empty
          : empty.endsWith(' an …')
            ? 'Tippen zum Suchen …'
            : empty;
    input.value = value;
    return input;
  }
  const select = document.createElement('select');
  select.className = 'pill';
  select.append(new Option(empty, ''));
  if (kind?.startsWith('char')) {
    for (const t of [...nominees.values()]) {
      const chars = (showInfo.get(t)?.chars || []).filter(c => charFits(c, kind));
      if (!chars.length) continue;
      const group = document.createElement('optgroup');
      group.label = t;
      group.append(...chars.map(c => new Option(c.name, charLabel(c, t))));
      select.append(group);
    }
  } else if (kind?.startsWith('theme:')) {
    // grouped by show like the characters; shows without known songs at the end, by title
    const type = kind.slice(6),
      plain = [];
    for (const t of [...nominees.values()]) {
      const list = themesOf(t, type);
      if (!list.length) {
        plain.push(t);
        continue;
      }
      const group = document.createElement('optgroup');
      group.label = t;
      group.append(
        ...list.map(x => new Option(`${x.slug} „${x.song}“${x.artists ? ' – ' + x.artists : ''}`, themeLabel(x, t)))
      );
      select.append(group);
    }
    if (plain.length) {
      const group = document.createElement('optgroup');
      group.label = themes.size ? 'Ohne Songdaten' : 'Serien';
      group.append(...plain.map(t => new Option(t, t)));
      select.append(group);
    }
  } else {
    const option = t => new Option(myScores.has(t) ? `${t} (du: ${myScores.get(t)})` : t, t),
      list = optionsFor(kind);
    select.append(...list.filter(t => !extraTitles.has(t)).map(option));
    const rest = list.filter(t => extraTitles.has(t));
    if (rest.length) {
      const group = document.createElement('optgroup');
      group.label = 'Weitere aus der Season';
      group.append(...rest.map(option));
      select.append(group);
    }
  }
  // a saved pick that is no longer on the list stays visible (marked by the check), so nothing vanishes silently
  if (value && ![...select.options].some(o => o.value === value))
    select.append(new Option(value + ' (nicht mehr in der Auswahl)', value));
  select.value = value;
  return select;
}
// Merkzettel: shows noted in the Plan's day menu (Für die Awards merken, localStorage "awards-notes", this browser)
// and the top row of this person's Tier-Liste (tierlist.js keeps its rows in order), above the ballot as a reminder
function awardNotes() {
  try {
    const v = JSON.parse(localStorage.getItem('awards-notes'));
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}
function topTier() {
  const owners = [
    personSelect.value,
    ...Object.keys(BALLOT_PEOPLE).filter(k => BALLOT_PEOPLE[k].includes(personSelect.value))
  ];
  for (const person of owners) {
    let saved, layout;
    try {
      saved = JSON.parse(localStorage.getItem(`tierlist:${seasonName()}:${person}`));
    } catch {}
    const first = saved && Object.entries(saved).find(([id, keys]) => id !== 'pool' && Array.isArray(keys));
    if (!first) continue;
    try {
      layout = JSON.parse(localStorage.getItem(`tierlist:${seasonName()}:${person}:rows`));
    } catch {}
    const name = (Array.isArray(layout) && layout.find(t => t?.id === first[0])?.name) || first[0];
    return { name, titles: first[1].map(k => nominees.get(norm(String(k))) || k) };
  }
  return null;
}
function drawNoted() {
  const box = $('awardsNoted');
  if (!box) return;
  const year = seasonName().replace(/^Jahr /, '');
  const notes = awardNotes().filter(n =>
    isYearly() ? String(n.season).endsWith(' ' + year) : n.season === seasonName()
  );
  const tier = topTier();
  box.replaceChildren();
  box.hidden = revealed() || (!notes.length && !tier?.titles.length);
  if (box.hidden) return;
  const head = document.createElement('b');
  head.textContent = 'Dein Merkzettel';
  box.append(head);
  if (notes.length) {
    const list = document.createElement('ul');
    for (const n of notes) {
      const li = document.createElement('li');
      li.append(`${n.title}${n.ep ? ' · Folge ' + n.ep : ''}${n.note ? ': ' + n.note : ''}`);
      const forget = document.createElement('button');
      forget.type = 'button';
      forget.className = 'round awards-forget';
      forget.textContent = '✕';
      forget.setAttribute('aria-label', 'Vergessen');
      forget.title = 'Vom Merkzettel nehmen';
      forget.onclick = () => {
        try {
          localStorage.setItem('awards-notes', JSON.stringify(awardNotes().filter(x => x.at !== n.at)));
        } catch {}
        drawNoted();
      };
      // Q25: put the noted show straight into the first free place of a category that offers it
      const show = nominees.get(norm(String(n.title))) || n.title;
      const into = document.createElement('select');
      into.className = 'pill awards-into';
      into.setAttribute('aria-label', `${n.title} in eine Kategorie eintragen`);
      const fill = () => {
        const free = [...ballotElement.querySelectorAll('.awards-cat:not(.skipped)')].filter(
          box =>
            [...box.querySelectorAll('.awards-place select option')].some(o => o.value === show) &&
            [...box.querySelectorAll('.awards-place select')].some(s => !s.value) &&
            ![...box.querySelectorAll('.awards-place select')].some(s => s.value === show)
        );
        into.replaceChildren(
          new Option('Eintragen in …', ''),
          ...free.map(box => new Option(box.querySelector('legend').firstChild.textContent, box.dataset.category))
        );
      };
      into.onfocus = into.onpointerdown = fill;
      fill();
      into.onchange = () => {
        const box = [...ballotElement.querySelectorAll('.awards-cat')].find(b => b.dataset.category === into.value);
        const field = [...(box?.querySelectorAll('.awards-place select') || [])].find(s => !s.value);
        if (field) {
          field.value = show;
          field.dispatchEvent(new Event('change'));
          field.closest('details').open = true;
          field.scrollIntoView({ block: 'center' });
        }
        fill();
      };
      li.append(into, forget);
      list.append(li);
    }
    box.append(list);
  }
  if (tier?.titles.length) {
    const p = document.createElement('p');
    p.className = 'awards-hint';
    p.textContent = `Aus deiner Tier-Liste (${tier.name}): ${tier.titles.join(', ')}`;
    box.append(p);
  }
  const hint = document.createElement('p');
  hint.className = 'awards-hint';
  hint.textContent = notes.length
    ? 'Gemerkt im Plan über das Tag-Menü (⋯ › Für die Awards merken), nur in diesem Browser.'
    : 'Im Plan merkst du dir Folgen über das Tag-Menü (⋯ › Für die Awards merken).';
  box.append(hint);
}
function renderBallot() {
  drawNoted();
  const cats = allCategories();
  let saved;
  try {
    saved = JSON.parse(localStorage.getItem(ballotKey()));
  } catch {}
  ballot = {};
  skipped = new Set((Array.isArray(saved?._skipped) ? saved._skipped : []).filter(id => cats.some(([c]) => c === id)));
  for (const [id] of cats) {
    const list = picksOf(saved?.[id])
      .slice(0, 3)
      .map(v => (nominees.has(v) ? nominees.get(v) : v));
    if (list.some(Boolean)) ballot[id] = list;
  }
  drawLists();
  ballotElement.replaceChildren();
  for (const [group, list] of allGroups()) {
    const block = document.createElement('details');
    block.className = 'awards-block';
    block.open = true;
    const summary = document.createElement('summary');
    summary.textContent = group;
    summary.dataset.group = group;
    block.append(summary);
    const grid = document.createElement('div');
    grid.className = 'awards-cats';
    for (const [id, name, kind] of list) {
      const box = document.createElement('fieldset');
      box.className = 'awards-cat';
      box.dataset.category = id;
      const legend = document.createElement('legend');
      legend.textContent = name;
      // U59: "Auslassen" marks a category as left out on purpose; the typed picks stay but don't count
      const skip = document.createElement('label');
      skip.className = 'awards-skip';
      const skipBox = document.createElement('input');
      skipBox.type = 'checkbox';
      skipBox.checked = skipped.has(id);
      skipBox.setAttribute('aria-label', name + ' auslassen');
      skip.append(skipBox, ' Auslassen');
      legend.append(skip);
      box.append(legend);
      const markSkipped = () => {
        box.classList.toggle('skipped', skipBox.checked);
        box.querySelectorAll('.awards-place :is(input, select)').forEach(i => {
          i.disabled = skipBox.checked;
        });
      };
      skipBox.onchange = () => {
        if (skipBox.checked) skipped.add(id);
        else skipped.delete(id);
        markSkipped();
        saveDraft();
      };
      if (kind && kind !== 'couple' && kind !== 'free' && showInfo.size && !optionsFor(kind).length) {
        const p = document.createElement('p');
        p.className = 'awards-hint';
        p.textContent = 'Diese Season passt laut AniList keine Serie: einfach leer lassen.';
        box.append(p);
      }
      if (noChoice(kind) && !ballot[id]) {
        skip.hidden = true;
        grid.append(box);
        continue;
      }
      POINTS.forEach((points, place) => {
        const row = document.createElement('label');
        row.className = 'awards-place';
        const badge = document.createElement('span');
        badge.className = 'awards-points';
        badge.textContent = points;
        row.append(badge);
        const current = ballot[id]?.[place] || '';
        const inputs = (kind === 'couple' ? [0, 1] : [0]).map(part => {
          const label = `${name}: ${points} Punkte${kind === 'couple' ? (part ? ', zweite Figur' : ', erste Figur') : ''}`;
          const value = kind === 'couple' ? current.split(' × ')[part] || '' : current;
          // a dropdown of only the eligible entries (also a reminder of what there is); free text only for
          // characters while AniList can't be reached
          const field = choiceField(
            kind === 'couple' ? 'char' : kind,
            kind === 'couple'
              ? part
                ? 'und …'
                : 'Figur …'
              : place
                ? `${points} Punkte (optional)`
                : `${points} Punkte an …`,
            value
          );
          field.setAttribute('aria-label', label);
          return field;
        });
        // an invalid pick is marked in its row (with the reason) and counted above the ballot
        const mark = bad => {
          inputs.forEach(i => {
            i.classList.toggle('bad', !!bad);
            i.title = bad;
            i.setAttribute('aria-invalid', !!bad);
          });
          row.classList.toggle('bad', !!bad);
          note.textContent = bad;
          note.hidden = !bad;
        };
        const problem = value =>
          value.length > 1000
            ? 'Zu lang (höchstens 1000 Zeichen)'
            : !valid(kind, value)
              ? 'Nicht in der Auswahl'
              : value && (ballot[id] || []).some((v, i) => i !== place && v === value)
                ? 'Schon auf einem anderen Platz'
                : '';
        const update = () => {
          const value =
            kind === 'couple'
              ? inputs.every(i => i.value.trim())
                ? inputs
                    .map(i => i.value.trim())
                    .sort((a, b) => a.localeCompare(b, 'de'))
                    .join(' × ')
                : ''
              : inputs[0].value.trim();
          const bad = problem(value);
          mark(bad);
          const next = [...(ballot[id] || ['', '', ''])];
          while (next.length < 3) next.push('');
          next[place] = bad ? '' : value;
          if (next.some(Boolean)) ballot[id] = next.slice(0, next.findLastIndex(Boolean) + 1);
          else delete ballot[id];
          saveDraft();
          followFirst();
        };
        // a show pick gets its cover next to it (characters and songs are picked from their show's group already)
        const thumb =
          !kind ||
          kind === 'start' ||
          kind === 'end' ||
          kind === 'new' ||
          kind === 'sequel' ||
          kind.startsWith('genre:')
            ? document.createElement('img')
            : null;
        const showCover = () => {
          const url = showInfo.get(inputs[0].value)?.cover;
          if (thumb) {
            thumb.hidden = !url;
            if (url) thumb.src = url;
          }
        };
        if (thumb) {
          thumb.className = 'awards-thumb';
          thumb.alt = '';
          thumb.loading = 'lazy';
          thumb.onerror = () => {
            thumb.hidden = true;
          };
          showCover();
        }
        inputs.forEach(i => {
          i.onchange = () => {
            update();
            showCover();
          };
        });
        if (kind === 'couple') {
          const x = document.createElement('span');
          x.className = 'awards-x';
          x.textContent = '×';
          row.append(inputs[0], x, inputs[1]);
        } else row.append(inputs[0]);
        if (thumb) row.append(thumb);
        const note = Object.assign(document.createElement('small'), { className: 'awards-bad', hidden: true });
        box.append(row, note);
        // without AniList nothing outside the Guckplan can be checked: not marked then
        if (infoReady && showInfo.size) mark(problem(current));
      });
      // W11: 10 and 8 points show up once the 12 are given (or when they already hold a pick)
      const followFirst = () => {
        const picks = ballot[id] || [];
        box.querySelectorAll('.awards-place').forEach((row, place) => {
          if (place) row.hidden = !picks[0] && !picks[place];
        });
      };
      followFirst();
      markSkipped();
      grid.append(box);
    }
    block.append(grid);
    ballotElement.append(block);
  }
  updateAwardsCopy();
  // Q24: groups already done start folded; the one with the next open category stays open
  const blocks = [...ballotElement.querySelectorAll('.awards-block')];
  if (blocks.some(b => !b.dataset.done)) for (const block of blocks) block.open = !block.dataset.done;
}

// AniList (optional): genres, whether a show is a sequel, and its characters, for the filters and the character
// categories. AniList ids come from the site's streams-de.json; kept a day per season in this browser.
const SEQUEL_TITLE =
  /\b(?:season\s*[2-9]\d*|[2-9]\d*(?:st|nd|rd|th)\s+season|part\s*[2-9]|cour\s*[2-9]|s[2-9]|ii|iii|iv|final season)\b/i;
// the season's shows by AniList id (from the site's streams-de.json): id → Guckplan title
async function seasonIds() {
  const res = await fetch('streams-de.json', { cache: 'no-cache' });
  if (!res.ok) throw new Error('streams-de.json HTTP ' + res.status);
  const streams = await res.json();
  const ids = new Map();
  for (const [id, s] of Object.entries(streams.status || {}))
    for (const t of s.titles || []) ids.set(norm(t), Number(id));
  const wanted = new Map();
  for (const [k, title] of nominees) {
    const id = ids.get(k) || ids.get(norm(title));
    if (id) wanted.set(id, title);
  }
  return { streams, wanted };
}
const ANILIST_SEASON = {
  winter: 'WINTER',
  frühling: 'SPRING',
  fruehling: 'SPRING',
  frühjahr: 'SPRING',
  spring: 'SPRING',
  sommer: 'SUMMER',
  summer: 'SUMMER',
  herbst: 'FALL',
  fall: 'FALL',
  autumn: 'FALL'
};
const anilistSeason = name => {
  const m = String(name).match(
    /(winter|frühling|fruehling|frühjahr|spring|sommer|summer|herbst|fall|autumn)\s+(20\d{2})/i
  );
  return m && { season: ANILIST_SEASON[m[1].toLowerCase()], year: Number(m[2]) };
};
// everything AniList lists for the season(s), all formats (movies, ONAs, specials): eligible even when not in the Guckplan
// shortcut: popularity >= 1000 drops kids' shows and minis (about 85 of 120 entries stay), lower it if something is missing
async function loadShowInfo(request, tabs) {
  const key = 'awardsInfo7:' + seasonSelect.value;
  let kept = null;
  try {
    kept = JSON.parse(localStorage.getItem(key) || 'null');
  } catch {}
  if (kept && Date.now() - kept.at < 864e5) return { info: new Map(kept.info), extra: new Map(kept.extra) };
  // AniList allows 30 requests a minute and a year's Awards take about 25: when it says no, the last answer stays
  try {
    return await freshShowInfo(key, tabs);
  } catch (e) {
    if (kept?.info) return { info: new Map(kept.info), extra: new Map(kept.extra) };
    throw e;
  }
}
async function freshShowInfo(key, tabs) {
  const { streams, wanted } = await seasonIds();
  const fields =
    'id title { romaji english } episodes coverImage { medium } genres relations { edges { relationType } } characters(sort: [ROLE, RELEVANCE], perPage: 25) { pageInfo { hasNextPage } edges { role node { name { full } gender } } }';
  const ask = async (query, variables) => {
    const res = await fetch('https://graphql.anilist.co', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ query, variables })
    });
    if (!res.ok) throw new Error('AniList ' + res.status);
    return (await res.json()).data?.Page || {};
  };
  const media = [];
  for (const s of tabs.map(t => anilistSeason(t.name)).filter(Boolean)) {
    for (let page = 1; page <= 4; page++) {
      const p = await ask(
        `query ($season: MediaSeason, $year: Int, $page: Int) { Page(page: $page, perPage: 50) { pageInfo { hasNextPage } media(season: $season, seasonYear: $year, type: ANIME, isAdult: false, popularity_greater: 999, sort: POPULARITY_DESC) { ${fields} } } }`,
        { ...s, page }
      );
      media.push(...(p.media || []));
      if (!p.pageInfo?.hasNextPage) break;
    }
  }
  // Guckplan shows the season list lacks (carried over from an earlier season)
  const listed = new Set(media.map(m => m.id)),
    rest = [...wanted.keys()].filter(id => !listed.has(id));
  for (let i = 0; i < rest.length; i += 50)
    media.push(
      ...((
        await ask(`query ($ids: [Int]) { Page(perPage: 50) { media(id_in: $ids, type: ANIME) { ${fields} } } }`, {
          ids: rest.slice(i, i + 50)
        })
      ).media || [])
    );
  const info = new Map(),
    extra = new Map(),
    more = [],
    titleOf = new Map();
  const chars = edges =>
    (edges || []).map(e => ({ name: e.node?.name?.full, role: e.role, gender: e.node?.gender })).filter(c => c.name);
  for (const m of media) {
    const names = [m.title?.english, m.title?.romaji].filter(Boolean),
      seen = names.map(norm).find(k => nominees.has(k));
    const title = wanted.get(m.id) || (seen ? nominees.get(seen) : names[0]);
    if (!title || info.has(title)) continue;
    if (!wanted.has(m.id) && !seen) extra.set(norm(title), title);
    titleOf.set(m.id, title);
    info.set(title, {
      // AniList's PREQUEL link, or the title says so ("Blue Box Season 2"): new entries often lack the link
      genres: m.genres || [],
      sequel:
        (m.relations?.edges || []).some(e => e.relationType === 'PREQUEL') ||
        SEQUEL_TITLE.test([title, ...names, ...(streams.status?.[m.id]?.titles || [])].join(' ')),
      chars: chars(m.characters?.edges),
      cover: m.coverImage?.medium || '',
      // starts here and goes on (20+ episodes) / carried over from an earlier season (ends here)
      stage: !listed.has(m.id) ? 'end' : m.episodes >= 20 ? 'start' : ''
    });
    if (m.characters?.pageInfo?.hasNextPage) more.push(m.id);
  }
  // shows with more than 25 characters: the next pages (up to 100 per show), 20 shows per request
  for (let page = 2; page <= 4 && more.length; page++) {
    const batch = more.splice(0, more.length),
      next = [];
    for (let i = 0; i < batch.length; i += 20) {
      const part = batch.slice(i, i + 20);
      const q = `query { ${part.map(id => `m${id}: Media(id: ${id}) { characters(sort: [ROLE, RELEVANCE], page: ${page}, perPage: 25) { pageInfo { hasNextPage } edges { role node { name { full } gender } } } }`).join(' ')} }`;
      const res = await fetch('https://graphql.anilist.co', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ query: q })
      });
      if (!res.ok) break; // the first 25 per show are already there
      const data = (await res.json()).data || {};
      for (const id of part) {
        const c = data['m' + id]?.characters,
          entry = info.get(titleOf.get(id));
        if (!c || !entry) continue;
        entry.chars.push(...chars(c.edges));
        if (c.pageInfo?.hasNextPage) next.push(id);
      }
    }
    more.push(...next);
  }
  try {
    localStorage.setItem(key, JSON.stringify({ at: Date.now(), info: [...info], extra: [...extra] }));
  } catch {}
  return { info, extra };
}

// Openings and endings from AnimeThemes.moe (by AniList id, one show per request), kept a day per season in this
// browser. A theme's first version without NSFW marking gives the song to listen to.
function themesFrom(anime) {
  return (anime?.animethemes || [])
    .filter(t => t.type === 'OP' || t.type === 'ED')
    .map(t => {
      const entries = t.animethemeentries || [],
        entry = entries.find(e => !e.nsfw) || entries[0];
      const video = entry?.videos?.[0];
      return {
        type: t.type,
        seq: t.sequence || 0,
        slug: t.slug || t.type + (t.sequence || ''),
        song: t.song?.title || 'ohne Titel',
        artists: (t.song?.artists || [])
          .map(a => a.name)
          .filter(Boolean)
          .join(', '),
        audio: video?.audio?.link || ''
      };
    })
    .sort((a, b) => a.type.localeCompare(b.type) || a.seq - b.seq)
    .map(({ seq, ...t }) => t);
}
async function loadThemes() {
  const key = 'awardsThemes1:' + seasonSelect.value;
  try {
    const kept = JSON.parse(localStorage.getItem(key) || 'null');
    if (kept && Date.now() - kept.at < 864e5) return new Map(kept.themes);
  } catch {}
  const { wanted } = await seasonIds(),
    found = new Map(),
    ids = [...wanted.keys()];
  for (let i = 0; i < ids.length; i += 5)
    await Promise.all(
      ids.slice(i, i + 5).map(async id => {
        const query = new URLSearchParams({
          'filter[has]': 'resources',
          'filter[site]': 'AniList',
          'filter[external_id]': id,
          include: 'animethemes.song.artists,animethemes.animethemeentries.videos.audio'
        });
        try {
          const res = await fetch('https://api.animethemes.moe/anime?' + query, {
            headers: { Accept: 'application/json' }
          });
          const list = res.ok ? themesFrom((await res.json()).anime?.[0]) : [];
          if (list.length) found.set(wanted.get(id), list);
        } catch {}
      })
    );
  if (found.size)
    try {
      localStorage.setItem(key, JSON.stringify({ at: Date.now(), themes: [...found] }));
    } catch {}
  return found;
}

// Your own Troddl reviews as a hint in the dropdowns ("Blue Box (du: 88)"): only for yourself, once confirmed
async function loadMyScores() {
  const person = personSelect.value;
  myScores = new Map();
  if (!voteApi || !person || !ID?.canAct(person)) return;
  try {
    const [{ reviews = [] }, { wanted }] = await Promise.all([
      awardsCall('/troddl?person=' + encodeURIComponent(person), null, person),
      seasonIds()
    ]);
    if (person !== personSelect.value) return;
    for (const r of reviews) if (r.mine && wanted.has(r.mediaId)) myScores.set(wanted.get(r.mediaId), r.score);
  } catch {}
}

// Listening before voting: the season's openings or endings as a playlist, one after another
let listenType = 'OP';
function drawListen() {
  const box = $('awardsListen'),
    tracks = [...nominees.values()].flatMap(t =>
      themesOf(t, listenType)
        .filter(x => x.audio)
        .map(x => ({ ...x, title: t }))
    );
  box.hidden = !themes.size;
  for (const b of box.querySelectorAll('[data-listen]'))
    b.setAttribute('aria-pressed', String(b.dataset.listen === listenType));
  const list = $('awardsTracks'),
    audio = $('awardsAudio');
  list.replaceChildren(
    ...tracks.map((t, i) => {
      const li = document.createElement('li'),
        b = document.createElement('button');
      b.type = 'button';
      b.dataset.track = i;
      b.className = audio.dataset.src === t.audio ? 'playing' : '';
      const name = document.createElement('b');
      name.textContent = `${t.title} · ${t.slug}`;
      const song = document.createElement('small');
      song.textContent = `„${t.song}“${t.artists ? ' – ' + t.artists : ''}`;
      b.append(name, song);
      li.append(b);
      return li;
    })
  );
  if (!tracks.length)
    list.append(
      Object.assign(document.createElement('li'), {
        className: 'awards-hint',
        textContent: 'Für diese Season sind noch keine Songs bekannt.'
      })
    );
  const play = i => {
    const t = tracks[i];
    if (!t) return;
    audio.src = audio.dataset.src = t.audio;
    audio.dataset.index = i;
    try {
      audio.play()?.catch?.(() => {});
    } catch {}
    drawListen();
  };
  list.onclick = e => {
    const b = e.target.closest('[data-track]');
    if (b) play(Number(b.dataset.track));
  };
  audio.onended = () => play(Number(audio.dataset.index) + 1);
}
$('awardsListen').addEventListener('click', e => {
  const b = e.target.closest('[data-listen]');
  if (b) {
    listenType = b.dataset.listen;
    drawListen();
  }
});

// Ceddl of the Year: candidates collected over the season, shared through the votes helper
async function loadCeddl() {
  if (!voteApi) return;
  try {
    ceddl = (await awardsCall('/awards/ceddl?season=' + encodeURIComponent(seasonName()))).candidates || [];
  } catch {
    ceddl = [];
  }
}
function drawCeddl() {
  const box = $('awardsCeddl');
  box.hidden = !voteApi || revealed();
  if (box.hidden) return;
  const list = $('awardsCeddlList');
  list.replaceChildren(
    ...(ceddl.length
      ? ceddl.map(c => {
          const li = document.createElement('li');
          const name = document.createElement('b');
          name.textContent = c.name;
          const meta = document.createElement('small');
          meta.textContent = [c.anime, c.by && 'von ' + c.by].filter(Boolean).join(' · ');
          const remove = document.createElement('button');
          remove.type = 'button';
          remove.className = 'pill';
          remove.textContent = '✕';
          remove.title = 'Kandidat entfernen';
          remove.dataset.ceddlRemove = c.id;
          li.append(name, meta, remove);
          return li;
        })
      : [
          Object.assign(document.createElement('li'), {
            className: 'awards-hint',
            textContent: 'Noch niemand nominiert.'
          })
        ])
  );
}
async function changeCeddl(path, body) {
  $('awardsCeddlMsg').textContent = 'Wird gespeichert …';
  try {
    ceddl = (await awardsCall(path, { season: seasonName(), ...body })).candidates || ceddl;
    $('awardsCeddlMsg').textContent = '';
    drawCeddl();
    drawLists();
    if (!ballotElement.hidden) {
      const open = document.activeElement;
      renderBallot();
      open?.focus?.();
    }
  } catch (e) {
    $('awardsCeddlMsg').textContent = notSaved(e);
  }
}
$('awardsCeddlAdd').onclick = () => {
  let name = $('awardsCeddlName').value.trim(),
    anime = $('awardsCeddlAnime').value.trim();
  const picked = name.match(/^(.*) \((.*)\)$/);
  if (picked && !anime) [, name, anime] = picked;
  if (!name) {
    $('awardsCeddlMsg').textContent = 'Erst die Figur eintragen (Name oder Beschreibung).';
    return;
  }
  $('awardsCeddlName').value = $('awardsCeddlAnime').value = '';
  changeCeddl('/awards/ceddl', { name, anime, by: personSelect.value });
};
$('awardsCeddlList').addEventListener('click', async e => {
  const b = e.target.closest('[data-ceddl-remove]');
  if (b && (await askConfirm('Diesen Kandidaten entfernen?', 'Entfernen')))
    changeCeddl('/awards/ceddl/remove', { id: b.dataset.ceddlRemove });
});

// Custom categories: each person can add at most 1 custom award before "Auflösen" (and remove their own to change it)
function drawCustom() {
  const box = $('awardsCustom');
  if (!box) return;
  box.hidden = !voteApi || revealed() || !!shared?.closed;
  if (box.hidden) return;
  const me = personSelect.value;
  const confirmed = !ID || ID.canAct(me);
  const own = customCategories.find(c => c.by === me);
  const nameInput = $('awardsCustomName'),
    kindSelect = $('awardsCustomKind'),
    addBtn = $('awardsCustomAdd');
  if (nameInput) nameInput.disabled = !confirmed || !!own;
  if (kindSelect) kindSelect.disabled = !confirmed || !!own;
  if (addBtn) {
    addBtn.disabled = !confirmed || !!own;
    addBtn.title = !confirmed
      ? 'Erst oben bestätigen, dass du ' + me + ' bist'
      : own
        ? 'Du hast deine eigene Kategorie bereits angelegt (erst entfernen, um sie zu ändern)'
        : 'Eigene Kategorie für alle anlegen (1 pro Person)';
  }
  const msg = $('awardsCustomMsg');
  if (msg && !msg.dataset.busy) {
    msg.textContent = own
      ? `Deine Kategorie „${own.name || own.label}“ ist angelegt. Entferne sie, falls du sie ändern möchtest.`
      : '';
  }
  const list = $('awardsCustomList');
  list.replaceChildren(
    ...(customCategories.length
      ? customCategories.map(c => {
          const li = document.createElement('li');
          const name = document.createElement('b');
          name.textContent = c.name || c.label;
          const meta = document.createElement('small');
          meta.textContent = [CUSTOM_KIND_LABEL[c.kind] || 'Anime', c.by && 'von ' + c.by].filter(Boolean).join(' · ');
          li.append(name, meta);
          if (!c.by || c.by === me) {
            const remove = document.createElement('button');
            remove.type = 'button';
            remove.className = 'pill';
            remove.textContent = '✕';
            remove.title = 'Deine Kategorie entfernen';
            remove.dataset.customRemove = c.id;
            remove.disabled = !confirmed;
            li.append(remove);
          }
          return li;
        })
      : [
          Object.assign(document.createElement('li'), {
            className: 'awards-hint',
            textContent: 'Noch keine eigenen Kategorien angelegt.'
          })
        ])
  );
}
async function changeCustom(path, body) {
  const msg = $('awardsCustomMsg');
  if (msg) {
    msg.dataset.busy = '1';
    msg.textContent = 'Wird gespeichert …';
  }
  try {
    const data = await awardsCall(
      path,
      { season: seasonName(), person: personSelect.value, ...body },
      personSelect.value
    );
    customCategories = Array.isArray(data.customCategories) ? data.customCategories : [];
    if (shared && !shared.error) shared.customCategories = customCategories;
    if (msg) {
      delete msg.dataset.busy;
      msg.textContent = data.duplicate ? 'Diese Kategorie gibt es schon.' : '';
    }
    drawCustom();
    syncShowPick();
    if (!ballotElement.hidden) {
      const open = document.activeElement;
      renderBallot();
      open?.focus?.();
    }
  } catch (e) {
    if (msg) {
      delete msg.dataset.busy;
      msg.textContent = notSaved(e);
    }
  }
}
if ($('awardsCustomAdd'))
  $('awardsCustomAdd').onclick = () => {
    const name = $('awardsCustomName').value.trim();
    const kind = $('awardsCustomKind').value;
    if (name.length < 2) {
      $('awardsCustomMsg').textContent = 'Bitte einen Namen für die Kategorie eingeben (mind. 2 Zeichen).';
      return;
    }
    $('awardsCustomName').value = '';
    changeCustom('/awards/custom', { name, kind });
  };
if ($('awardsCustomList'))
  $('awardsCustomList').addEventListener('click', async e => {
    const b = e.target.closest('[data-custom-remove]');
    if (b && (await askConfirm('Deine eigene Kategorie entfernen?', 'Entfernen')))
      changeCustom('/awards/custom/remove', { id: b.dataset.customRemove });
  });

// The shared part: who has voted, the buttons, and after "Auflösen" the results
async function awardsCall(path, body, person = '') {
  const response = await fetch(voteApi + path, {
    method: body ? 'POST' : 'GET',
    cache: 'no-store',
    ...(!body && { signal: AbortSignal.timeout(15000) }),
    headers: memberHeaders({
      ...(person && ID && ID.headers(person)),
      ...(body && { 'Content-Type': 'application/json' })
    }),
    ...(body && { body: JSON.stringify(body) })
  });
  const data = await response.json().catch(() => ({}));
  if (response.status === 401 && /Nicht angemeldet/.test(data.error || '') && ID)
    ID.askSignIn($('awardsIdentity'), () => loadAwardsSeason(hallTabs[seasonSelect.selectedIndex]));
  if (!response.ok) throw new Error(data.error || 'Fehler ' + response.status);
  return data;
}
async function loadShared() {
  if (!voteApi) {
    drawShared();
    return;
  }
  const season = seasonName(),
    request = seasonRequest;
  try {
    const state = await awardsCall('/awards?season=' + encodeURIComponent(season));
    if (request === seasonRequest) shared = state;
  } catch (e) {
    if (request === seasonRequest) shared = { error: e };
  }
  if (request === seasonRequest) {
    const nextCustom = Array.isArray(shared?.customCategories) ? shared.customCategories : [];
    const changed = JSON.stringify(nextCustom) !== JSON.stringify(customCategories);
    customCategories = nextCustom;
    syncShowPick();
    if (changed && !revealed()) renderBallot();
    drawShared();
  }
}
// "Abstimmen bis Do., 31. Dez." (the last day before the next season), or that it is closed
function deadlineText(state) {
  const at = Date.parse(state?.closesAt || '');
  if (!at) return '';
  const day = new Intl.DateTimeFormat('de-DE', {
    timeZone: 'Europe/Berlin',
    weekday: 'short',
    day: 'numeric',
    month: 'short'
  });
  return state.closed
    ? 'Abstimmung geschlossen seit ' + day.format(at) + ' · Auflösen geht weiter'
    : 'Abstimmen bis ' + day.format(at - 1);
}
const chip = (text, cls) => {
  const s = document.createElement('span');
  s.className = 'awards-chip' + (cls ? ' ' + cls : '');
  s.textContent = text;
  return s;
};
function drawShared() {
  const box = $('awardsGroup'),
    results = $('awardsResults');
  box.hidden = !voteApi;
  results.hidden = !revealed();
  ballotElement.hidden = $('awardsIntro').hidden = $('awardsProgress').hidden = revealed();
  if (revealed() && $('awardsNoted')) $('awardsNoted').hidden = true;
  if ($('awardsIdentity')) $('awardsIdentity').hidden = revealed() || !voteApi;
  personSelect.closest('label').hidden = revealed();
  drawCeddl();
  drawCustom();
  if (!voteApi) return;
  box.replaceChildren();
  if (!shared) {
    box.append(chip('Lade die gemeinsame Abstimmung…', 'muted'));
    return;
  }
  if (shared.error) {
    box.append(chip(failText(shared.error, 'Gemeinsame Abstimmung gerade nicht erreichbar'), 'muted'));
    if (passing(shared.error)) retrySoon(box.lastElementChild, () => loadShared());
    return;
  }
  const voted = new Set(shared.voters || []);
  const row = document.createElement('div');
  row.className = 'awards-voters';
  row.append(
    chip(revealed() ? 'Abgestimmt haben' : voted.size ? 'Abgestimmt' : 'Noch hat niemand abgestimmt', 'label')
  );
  for (const name of [...voted]) row.append(chip('✓ ' + name, 'done'));
  if (!revealed()) for (const name of people.filter(p => !voted.has(p))) row.append(chip(name, 'open'));
  box.append(row);
  // U54: voting closes by itself a week after the next season starts (with the Börse); "Auflösen" stays a button
  const deadline = deadlineText(shared);
  if (deadline && !revealed()) box.append(chip(deadline, shared.closed ? 'closed' : 'muted'));
  if (!revealed()) {
    const actions = document.createElement('div');
    actions.className = 'awards-actions';
    const submit = document.createElement('button');
    submit.type = 'button';
    submit.id = 'awardsSubmit';
    submit.className = 'pill primary';
    submit.textContent = voted.has(personSelect.value) ? 'Stimme ändern' : 'Stimme abgeben';
    const confirmed = !ID || ID.canAct(personSelect.value);
    submit.disabled = !ballotSummary().length || !confirmed || !!shared.closed || !!badPicks().length;
    if (shared.closed) submit.title = 'Die Abstimmung ist geschlossen';
    else if (!confirmed) submit.title = 'Erst oben bestätigen, dass du ' + personSelect.value + ' bist';
    else if (badPicks().length) submit.title = 'Erst die ungültigen Einträge ändern oder leeren';
    submit.onclick = submitBallot;
    const reveal = document.createElement('button');
    reveal.type = 'button';
    reveal.id = 'awardsReveal';
    reveal.className = 'pill';
    reveal.textContent = 'Auflösen';
    reveal.disabled = !voted.size;
    reveal.title = 'Zeigt allen die Gewinner. Danach kann niemand mehr abstimmen.';
    reveal.onclick = revealAwards;
    actions.append(submit, reveal);
    box.append(actions);
    return;
  }
  drawResults();
}

// After "Auflösen": the show, Eurovision style. One category at a time, voter by voter: 8, 10, then
// „… und unsere 12 Punkte gehen an …“, with the scoreboard sorting itself. Below, every result at once.
let show = null;
function seededOrder(names, seed) {
  let h = 2166136261;
  for (const c of seed) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return names
    .map(n => {
      let x = h;
      for (const c of n) x = Math.imul(x ^ c.charCodeAt(0), 16777619);
      return [x >>> 0, n];
    })
    .sort((a, b) => a[0] - b[0])
    .map(([, n]) => n);
}
function showSteps(id) {
  const ballots = shared?.ballots || [];
  const order = seededOrder(
    ballots.map(b => b.person),
    seasonName() + ':' + id
  );
  return order.flatMap(person => {
    const picks = picksOf(ballots.find(b => b.person === person)?.picks?.[id]);
    return [2, 1, 0].filter(i => picks[i]).map(i => ({ person, points: POINTS[i], pick: picks[i] }));
  });
}
function syncShowPick() {
  const order = revealOrder();
  $('awardsShowPick').replaceChildren(...order.map(([, label], i) => new Option(label, i)));
}
function drawShow() {
  const order = revealOrder();
  if (show.cat >= order.length) show.cat = 0;
  const [id, label] = order[show.cat];
  const steps = showSteps(id),
    done = steps.slice(0, show.step);
  const score = new Map();
  for (const s of done) score.set(s.pick, (score.get(s.pick) || 0) + s.points);
  const board = [...score].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'de'));
  const last = done[done.length - 1];
  $('awardsShowCat').textContent = `${show.cat + 1} / ${order.length} · ${label}`;
  $('awardsShowPick').value = String(show.cat);
  $('awardsShowLine').textContent = !steps.length
    ? 'In dieser Kategorie hat niemand abgestimmt.'
    : !last
      ? 'Gleich geht es los …'
      : last.points === 12
        ? `${last.person}: „… und unsere 12 Punkte gehen an … ${last.pick}!“`
        : `${last.person}: ${last.points} Punkte an ${last.pick}`;
  const finished = show.step >= steps.length;
  const list = $('awardsShowBoard');
  list.replaceChildren(
    ...board.map(([title, points], i) => {
      const li = document.createElement('li');
      if (finished && i === 0) li.className = 'winner';
      if (last?.pick === title) li.classList.add('fresh');
      const name = document.createElement('span');
      name.textContent = title;
      const bar = document.createElement('i');
      bar.style.width = Math.round((points / (board[0][1] || 1)) * 100) + '%';
      const pts = document.createElement('b');
      pts.textContent = points;
      li.append(name, bar, pts);
      return li;
    })
  );
  const more = nextCategory(show.cat) !== null;
  $('awardsShowNext').textContent = finished ? (more ? 'Nächste Kategorie ▸' : 'Fertig') : 'Nächste Wertung ▸';
  $('awardsShowNext').disabled = finished && !more;
  $('awardsShowAll').disabled = finished;
}
// the next category somebody voted in (empty ones are skipped in the show)
function nextCategory(from) {
  const order = revealOrder();
  for (let i = from + 1; i < order.length; i++) if (showSteps(order[i][0]).length) return i;
  return null;
}
function drawResults() {
  const box = $('awardsResults'),
    cats = allCategories();
  syncShowPick();
  if (!show || show.season !== seasonName()) show = { season: seasonName(), cat: nextCategory(-1) ?? 0, step: 0 };
  $('awardsShow').hidden = false;
  drawShow();
  const grid = $('awardsResultGrid');
  grid.replaceChildren();
  for (const r of awardsResults(shared.ballots, cats)) {
    const card = document.createElement('section');
    card.className = 'awards-result';
    const title = document.createElement('h3');
    title.textContent = r.label;
    card.append(title);
    if (!r.ranked.length) {
      card.append(chip('Keine Stimmen', 'muted'));
      grid.append(card);
      continue;
    }
    const list = document.createElement('ol');
    r.ranked.forEach(([name, n], i) => {
      const li = document.createElement('li');
      if (i === 0) li.className = 'winner';
      const b = document.createElement('span');
      b.textContent = name;
      const c = document.createElement('small');
      c.textContent = n + ' Punkte';
      li.append(b, c);
      list.append(li);
    });
    card.append(list);
    grid.append(card);
  }
  const ballots = $('awardsBallotsList');
  ballots.replaceChildren();
  for (const b of shared.ballots || []) {
    const p = document.createElement('p');
    const who = document.createElement('b');
    who.textContent = b.person + ': ';
    p.append(
      who,
      cats
        .filter(([id]) => picksOf(b.picks?.[id]).some(Boolean))
        .map(
          ([id, label]) =>
            label +
            ' ' +
            picksOf(b.picks[id])
              .map((v, i) => v && `${POINTS[i]} ${v}`)
              .filter(Boolean)
              .join(', ')
        )
        .join(' · ') +
        (b.skipped?.length
          ? ' · ausgelassen: ' +
            cats
              .filter(([id]) => b.skipped.includes(id))
              .map(([, label]) => label)
              .join(', ')
          : '')
    );
    ballots.append(p);
  }
  box.hidden = false;
}
$('awardsShowNext').onclick = () => {
  const order = revealOrder();
  const steps = showSteps(order[show.cat][0]);
  if (show.step < steps.length) show.step++;
  else if (nextCategory(show.cat) !== null) {
    show.cat = nextCategory(show.cat);
    show.step = 0;
  }
  drawShow();
};
$('awardsShowAll').onclick = () => {
  show.step = showSteps(revealOrder()[show.cat][0]).length;
  drawShow();
};
$('awardsShowPick').onchange = () => {
  show.cat = Number($('awardsShowPick').value);
  show.step = 0;
  drawShow();
};
syncShowPick();

async function submitBallot() {
  const picks = Object.fromEntries(
    allCategories().flatMap(([id]) => (!skipped.has(id) && (ballot[id] || []).some(Boolean) ? [[id, ballot[id]]] : []))
  );
  const button = $('awardsSubmit');
  button.disabled = true;
  awardsStatus.textContent = 'Wird abgegeben…';
  try {
    await awardsCall(
      '/awards/ballot',
      { season: seasonName(), person: personSelect.value, picks, skipped: [...skipped] },
      personSelect.value
    );
    awardsStatus.textContent = 'Stimme von ' + personSelect.value + ' abgegeben. Bis zum Auflösen sieht sie niemand.';
    shared = { ...shared, voters: [...new Set([...(shared?.voters || []), personSelect.value])] };
    drawShared();
  } catch (e) {
    awardsStatus.textContent = failText(e, 'Nicht abgegeben');
    button.disabled = false;
  }
}
async function revealAwards() {
  const missing = people.filter(p => !(shared?.voters || []).includes(p));
  if (
    !(await askConfirm(
      'Jetzt auflösen? Alle sehen dann die Gewinner, und niemand kann mehr abstimmen.' +
        (missing.length ? '\n\nNoch nicht abgestimmt: ' + missing.join(', ') : ''),
      'Auflösen'
    ))
  )
    return;
  awardsStatus.textContent = 'Wird aufgelöst…';
  try {
    await awardsCall('/awards/reveal', { season: seasonName() });
    awardsStatus.textContent = '';
    await loadShared();
  } catch (e) {
    awardsStatus.textContent = failText(e, 'Nicht aufgelöst');
  }
}

async function loadAwardsSeason(tab) {
  const request = ++seasonRequest;
  const wanted = personSelect.value;
  personSelect.disabled = true;
  ballotElement.replaceChildren();
  copyButton.disabled = true;
  $('awardsManual').hidden = true;
  shared = null;
  extraTitles = new Set();
  customCategories = [];
  showInfo = new Map();
  infoReady = false;
  ceddl = [];
  themes = new Map();
  syncShowPick();
  const h1 = document.querySelector('header h1');
  if (h1) h1.textContent = tab?.yearTabs ? 'Jahres-Anime-Awards' : 'Seasonal Anime Awards';
  awardsStatus.textContent = tab?.yearTabs ? 'Lade Guckpläne des Jahres…' : 'Lade Guckplan…';
  try {
    let shows = [],
      rawPeople = [];
    if (tab?.yearTabs?.length) {
      const loaded = (
        await Promise.allSettled(tab.yearTabs.map(t => loadPlan(t, false, { skipCatalog: true, skipColors: true })))
      )
        .filter(r => r.status === 'fulfilled')
        .map(r => r.value);
      if (!loaded.length) throw new Error('Kein Guckplan geladen');
      shows = loaded.flatMap(p => p.shows || []);
      rawPeople = [...new Set(loaded.flatMap(p => p.people || []))];
    } else {
      const plan = await loadPlan(tab, false, { skipCatalog: true, skipColors: true });
      shows = plan.shows || [];
      rawPeople = plan.people || [];
    }
    if (request !== seasonRequest) return;
    const titles = shows
      .filter(
        show =>
          !show.hidden || Object.values(show.votes || {}).some(v => v && !/^(nein|default)$/i.test(String(v).trim()))
      )
      .map(show => [norm(show.romaji || show.english), show.english || show.romaji])
      .filter(([key]) => key)
      .sort((a, b) => a[1].localeCompare(b[1], 'de'));
    nominees = new Map(titles); // hidden rows count when someone watched them (Ja, Allein, …), as in tierlist.js
    people = [...new Set(voters(rawPeople))];
    personSelect.replaceChildren(...people.map(name => new Option(name, name)));
    if (people.includes(wanted)) personSelect.value = wanted;
    // your own name first when your AniList login is in this browser
    else {
      if (ID) await ID.ready;
      const mine = ownPersonIn(people);
      if (mine) personSelect.value = mine;
    }
    if (!nominees.size || !people.length) {
      awardsStatus.textContent = 'Für diese Season ist kein Stimmzettel verfügbar.';
      return;
    }
    personSelect.disabled = false;
    awardsStatus.textContent = '';
    if (ID) await ID.ready;
    drawIdentity();
    renderBallot();
    drawShared();
    loadShared();
    // characters, genres and the Ceddl candidates fill in when they arrive
    Promise.allSettled([
      loadShowInfo(request, tab?.yearTabs || [tab])
        .then(({ info, extra }) => {
          if (request !== seasonRequest) return;
          showInfo = info;
          extraTitles = new Set([...extra.values()].sort((a, b) => a.localeCompare(b, 'de')));
          for (const t of extraTitles) nominees.set(norm(t), t);
        })
        .catch(() => {
          if (request === seasonRequest)
            awardsStatus.textContent =
              'AniList ist gerade nicht erreichbar: Titel außerhalb des Guckplans und Figuren fehlen.';
        }),
      loadCeddl(),
      loadMyScores(),
      loadThemes().then(found => {
        if (request === seasonRequest) themes = found;
      })
    ]).then(() => {
      if (request !== seasonRequest) return;
      infoReady = true;
      drawCeddl();
      drawListen();
      if (!revealed()) renderBallot();
      else drawLists();
    });
  } catch {
    if (request === seasonRequest) awardsStatus.textContent = 'Der Guckplan konnte nicht geladen werden.';
  }
}

personSelect.onchange = () => {
  awardsStatus.textContent = '';
  drawIdentity();
  renderBallot();
  drawShared();
  loadMyScores().then(() => {
    if (myScores.size && !revealed()) renderBallot();
  });
};

copyButton.onclick = async () => {
  // after "Auflösen": the result as a picture; if the browser can't copy images, the text as before
  if (revealed()) {
    const rows = awardsResults(shared?.ballots)
      .filter(r => r.ranked.length)
      .map(r => {
        const winner = winnersOf(r).join(' / ');
        return { label: r.label, winner, points: r.top, cover: winnerCover(winnersOf(r)[0]) };
      });
    if (rows.length) {
      awardsStatus.textContent = 'Bild wird erstellt …';
      try {
        await navigator.clipboard.write([
          new ClipboardItem({
            'image/png': resultsPicture(
              rows,
              (isYearly() ? 'Jahres-Awards · ' : 'Seasonal Anime Awards · ') + seasonName()
            )
          })
        ]);
        awardsStatus.textContent = 'Ergebnis als Bild kopiert. Einfach in Discord einfügen (Strg+V).';
        return;
      } catch {
        awardsStatus.textContent = '';
      }
    }
  }
  const text = revealed()
    ? resultsText()
    : [
        (isYearly() ? 'Jahres-Awards · ' : 'Seasonal Anime Awards · ') + seasonName() + ' · ' + personSelect.value,
        ...ballotSummary()
      ].join('\n');
  const request = seasonRequest;
  const copiedBallot = ballot;
  try {
    await navigator.clipboard.writeText(text);
    flashCopied(copyButton);
    if (request === seasonRequest && copiedBallot === ballot)
      awardsStatus.textContent = revealed() ? 'Ergebnis kopiert.' : 'Stimmzettel kopiert.';
  } catch {
    if (request !== seasonRequest || copiedBallot !== ballot) return;
    $('awardsManual').hidden = false;
    const field = $('awardsText');
    field.value = text;
    field.focus();
    field.select();
  }
};

// N84 Ruhmeshalle: the winners of every revealed season (and yearly award shows), and who most often picked a winner
let hallTabs = [],
  hallLoaded = false;
async function drawHall() {
  const body = $('awardsHallBody');
  const seasons = [];
  let failed = 0;
  for (const tab of hallTabs) {
    const season = tabSeason(tab);
    try {
      const s = await awardsCall('/awards?season=' + encodeURIComponent(season));
      if (s.revealed) seasons.push({ season, ballots: s.ballots || [], custom: s.customCategories || [] });
    } catch {
      failed++;
    }
  }
  body.replaceChildren();
  if (!seasons.length) {
    const p = document.createElement('p');
    p.className = 'awards-hall-note';
    p.textContent =
      failed && failed === hallTabs.length
        ? 'Die Ruhmeshalle ist gerade nicht erreichbar. Später noch einmal öffnen.'
        : 'Noch keine Season aufgelöst.';
    body.append(p);
    if (failed === hallTabs.length) hallLoaded = false; // next opening tries again
    return;
  }
  const hits = new Map();
  for (const { season, ballots, custom } of seasons) {
    const section = document.createElement('section');
    section.className = 'awards-hall-season';
    const h = document.createElement('h3');
    h.textContent = season;
    section.append(h);
    const list = document.createElement('ul');
    for (const r of awardsResults(ballots, allCategories(custom, season)).filter(r => r.ranked.length)) {
      const winners = winnersOf(r);
      const li = document.createElement('li');
      const label = document.createElement('span');
      label.textContent = r.label;
      const won = document.createElement('b');
      won.textContent = winners.join(' / ');
      li.append(label, won);
      list.append(li);
      for (const b of ballots)
        if (winners.includes(picksOf(b.picks?.[r.id])[0])) hits.set(b.person, (hits.get(b.person) || 0) + 1);
    }
    section.append(list);
    body.append(section);
  }
  if (hits.size) {
    const top = [...hits].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'de'));
    const p = document.createElement('p');
    p.className = 'awards-hall-note';
    p.textContent =
      'Am häufigsten die 12 Punkte an den Gewinner gegeben: ' +
      top
        .slice(0, 5)
        .map(([name, n]) => `${name} (${n})`)
        .join(', ');
    body.prepend(p);
  }
}
function buildAwardsOptions(tabs, requestedSeason) {
  const byYear = new Map();
  for (const tab of tabs) {
    const m = tab.name.match(/\b(20\d{2})\b/);
    if (m) (byYear.get(m[1]) || (byYear.set(m[1], []), byYear.get(m[1]))).push(tab);
  }
  const out = [...tabs];
  const years = [...byYear.entries()].sort((a, b) => Number(b[0]) - Number(a[0]));
  for (const [year, list] of years) {
    if (list.length >= 2 || requestedSeason === 'Jahr ' + year) {
      out.push({ gid: 'year:' + year, name: 'Jahr ' + year, yearTabs: list });
    }
  }
  return out;
}
async function startAwards() {
  if (typeof config === 'function') {
    const settings = await config().catch(() => ({}));
    if (typeof settings.previewVotesUrl === 'string' && /^https:\/\//.test(settings.previewVotesUrl))
      voteApi = settings.previewVotesUrl.replace(/\/$/, '');
  }
  let tabs;
  try {
    tabs = await guckplanTabs();
  } catch {
    tabs = [];
  }
  if (!tabs.length) tabs = [FALLBACK_TAB];
  const season = new URLSearchParams(location.search).get('season');
  const options = buildAwardsOptions(tabs, season);
  const current = options.find(tab => tabSeason(tab) === season) || tabFor(tabs, Date.now()) || options[0];
  seasonSelect.replaceChildren(...options.map(tab => new Option(tabSeason(tab), tab.gid)));
  seasonSelect.value = current.gid;
  pickSeason(seasonSelect);
  hallTabs = options;
  $('awardsHall').hidden = !voteApi;
  $('awardsHall').addEventListener('toggle', () => {
    if ($('awardsHall').open && !hallLoaded) {
      hallLoaded = true;
      drawHall();
    }
  });
  seasonSelect.disabled = false;
  seasonSelect.onchange = () => loadAwardsSeason(options[seasonSelect.selectedIndex]);
  await loadAwardsSeason(options[seasonSelect.selectedIndex]);
}

startAwards();
