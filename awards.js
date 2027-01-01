'use strict';
// Seasonal Anime Awards: 29 categories like the Crunchyroll Anime Awards, Eurovision points (12, 10, 8 for
// three places per category), a Ceddl of the Year from candidates collected over the season. With the votes helper
// (config.json previewVotesUrl, workers/season-votes) the ballots are shared and stay secret until someone
// presses "Auflösen"; then everyone sees the winners and voting closes. Without it, the ballot stays in this
// browser and can be copied for Discord. Each person's picks are also kept locally as a draft.

const seasonSelect = $('awardsSeason');
const personSelect = $('awardsPerson');
const ballotElement = $('awardsBallot');
const copyButton = $('awardsCopy');
const awardsStatus = $('awardsStatus');
let nominees = new Map(),
  extraTitles = new Set(); // extraTitles: AniList season entries outside the Guckplan
let sheetNames = new Map(); // title → [romaji, english] as in the Sheet, to find the show at AniList
let ballot = {};
let skipped = new Set(); // U59: categories this voter leaves out on purpose (kept in the draft as _skipped)
let seasonRequest = 0;
let people = [];
let voteApi = '';
// only for yourself: your AniList login or your PIN goes with the ballot (identity.js)
const ID = typeof Identity === 'undefined' ? null : Identity;
const drawIdentity = () => {
  if (ID && $('awardsIdentity')) ID.draw($('awardsIdentity'), revealed() ? '' : personSelect.value, () => drawShared());
};
let shared = null; // the helper's answer for this season: { revealed, voters, ballots?, customCategories? } or { error }
let customCategories = []; // [{ id, label, kind: 'show' | 'char' | 'free', by }]
let infoWhole = false; // AniList answered for every season
let infoReady = false; // AniList's answer (or its failure) is in: only then is a pick checked against the choices
let showInfo = new Map(); // title → { genres, sequel, chars: [{ name, role }], cover } from AniList, when reachable
let ceddl = []; // Ceddl of the Year candidates: [{ id, name, anime, by }]
let seasonCeddl = []; // Yearly Awards: the candidates of the year's seasons, with their season as `from`
let myScores = new Map(); // title → this person's own Troddl score (0–100), when they're confirmed: a hint while voting
let themes = new Map(); // title → [{ type: 'OP' | 'ED', slug, song, artists, audio }] from AnimeThemes, when reachable
let themesAsked = new Set(); // AniList ids (and the year) AnimeThemes has answered for this season
let themesState = 'loading'; // or 'ready' / 'partial' / 'failed': Bestes Opening / Ending always say where the songs are

function ballotKey() {
  return 'seasonal-awards:' + JSON.stringify([SHEET_ID, seasonSelect.value, personSelect.value]);
}
const seasonName = () => seasonSelect.selectedOptions[0]?.textContent || '';
const isYearly = (name = seasonName()) => yearlySeason(name);
const revealed = () => !!shared?.revealed;

const categoriesFor = (custom = customCategories, name = seasonName()) => awardCategories(custom, isYearly(name));
const allGroups = () => categoriesFor(customCategories);
const allCategories = (custom = customCategories, name = seasonName()) =>
  categoriesFor(custom, name).flatMap(([, list]) => list);
// the show after "Auflösen": the big ones last
const revealOrder = () => revealOrderOf(allCategories());

// what a category offers
const charLabel = (c, title) => `${c.name} (${title})`;
// char:MAIN / char:SUPPORTING by AniList role, char:Female / char:Male by gender (only AniList's opposite is left out, no gender stays in)
const charFits = (c, kind) => {
  const want = kind.split(':')[1];
  return (
    !want || c.role === want || (want === 'Female' && c.gender !== 'Male') || (want === 'Male' && c.gender !== 'Female')
  );
};
const songName = t => `${t.slug} „${t.song}“`;
const themeLabel = (t, title) => `${title} – ${songName(t)}`;
const themesOf = (title, type) => (themes.get(title) || []).filter(t => t.type === type);
// a vote for the show's title belongs to its song when there is only one
const onlySong = (title, type) => (themesOf(title, type).length === 1 ? themesOf(title, type)[0] : null);
// A 2-cour (or longer) show counts in both its seasons, like a show split into two seasons does; only
// Größte Überraschung and Beste neue Serie stay where it starts, Bestes Finale where it ends. The Yearly Awards do the
// same with whole years.
const stageOf = t => showInfo.get(t)?.stage || '';
function optionsFor(kind) {
  const titles = [...nominees.values()].filter(t =>
    kind === 'start' || kind === 'new' ? stageOf(t) !== 'end' : kind !== 'end' || stageOf(t) !== 'start'
  );
  if (!kind || kind === 'start' || kind === 'end') return titles;
  if (kind === 'free') return titles;
  if (kind === 'new' || kind === 'sequel')
    return titles.filter(t => {
      // not known at AniList: the title may still say so ("Season 2")
      const sequel = showInfo.get(t)?.sequel ?? (SEQUEL_TITLE.test((sheetNames.get(t) || [t]).join(' ')) || null);
      return sequel === null || sequel === (kind === 'sequel');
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
  if (kind === 'ceddl') return allCeddl().map(c => (c.anime ? `${c.name} (${c.anime})` : c.name));
  // a show's openings / endings; a show whose songs aren't known is picked by its title
  if (kind.startsWith('theme:'))
    return titles.flatMap(t => {
      const list = themesOf(t, kind.slice(6));
      return list.length ? list.map(x => themeLabel(x, t)) : [t];
    });
  return titles;
}
// a show the category's rule can't be checked for (not found at AniList): stays possible, but in a group of its own
const unchecked = (kind, t) => {
  if (!showInfo.size) return false;
  const i = showInfo.get(t);
  if (kind?.startsWith('genre:')) return !i?.genres?.length;
  return (kind === 'new' || (kind === 'sequel' && !SEQUEL_TITLE.test((sheetNames.get(t) || [t]).join(' ')))) && !i;
};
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
  if (kind?.startsWith('theme:')) {
    const type = kind.slice(6);
    // and a song picked earlier counts while its show's songs aren't loaded
    if (
      [...nominees.values()].some(t => value === t || (!themesOf(t, type).length && value.startsWith(`${t} – ${type}`)))
    )
      return true;
  }
  return optionsFor(kind).includes(value);
};

// a pick can only break a rule when its show's data is here: without it the vote stands as it is
const checkable = (kind, value) => {
  if (!infoWhole) return false;
  const shows = [...showInfo.keys()];
  if (kind === 'couple' || kind?.startsWith('char'))
    return value.split(' × ').every(p => shows.some(t => p.endsWith(` (${t})`)));
  return shows.some(t => (kind?.startsWith('theme:') ? value.startsWith(t) : value === t));
};

function ballotSummary() {
  return allCategories().flatMap(([id, label]) => {
    if (skipped.has(id)) return [label + ': ausgelassen'];
    const list = (ballot[id] || []).map((v, i) => v && `${POINTS[i]} ${v}`).filter(Boolean);
    return list.length ? [label + ': ' + list.join(' · ')] : [];
  });
}

function resultsText() {
  const lines = awardsResults(shared?.ballots, allCategories(), shared?.ties)
    .filter(r => r.ranked.length)
    .map(r => '**' + r.label + ':** ' + winnersOf(r).join(' / ') + ' (' + r.top + ' Punkte)');
  return [(isYearly() ? '🏆 Jahres-Awards · ' : '🏆 Seasonal Anime Awards · ') + seasonName(), ...lines].join('\n');
}

// the result as a picture for Discord: one card per category with the winner, its show's cover and the points
let spareCovers = new Map(); // by title, from the site's season lists while AniList doesn't answer
const coverOf = t => t && (showInfo.get(t)?.cover || spareCovers.get(norm(t)));
const winnerCover = w => coverOf(w) || coverOf(w.match(/\(([^()]+)\)$/)?.[1]) || coverOf(w.split(' – ')[0]) || '';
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
// E5: the whole ballot at a glance, only from this browser's draft (nobody else sees it before "Auflösen"):
// one small card per category, its three places one under the other, open ones marked; a click on a card jumps there
function drawBallotPreview() {
  const box = $('awardsPreviewList');
  box.replaceChildren();
  let open = 0;
  for (const [group, list] of allGroups()) {
    const cards = document.createElement('div');
    cards.className = 'awards-preview-cards';
    for (const [id, name, kind] of list) {
      if (noChoice(kind)) continue;
      const picks = ballot[id] || [];
      const filled = picks.filter(Boolean).length;
      const state = skipped.has(id) ? 'skipped' : !filled ? 'open' : filled < 3 ? 'partial' : 'done';
      if (state === 'open') open++;
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'awards-preview-card';
      card.dataset.jump = id;
      card.dataset.state = state;
      const head = document.createElement('span');
      head.className = 'awards-preview-head';
      const title = document.createElement('b');
      title.textContent = name;
      const note = document.createElement('small');
      note.textContent = { skipped: 'ausgelassen', open: 'offen', partial: `${3 - filled} offen`, done: '' }[state];
      head.append(title, note);
      card.append(head);
      if (state !== 'skipped' && state !== 'open') {
        const places = document.createElement('ol');
        POINTS.forEach((points, i) => {
          if (!picks[i]) return; // free places only show up as "N offen" in the head, so the card stays small
          const li = document.createElement('li');
          const p = document.createElement('i');
          p.textContent = points;
          const v = document.createElement('span');
          v.textContent = picks[i];
          li.append(p, v);
          places.append(li);
        });
        card.append(places);
      }
      cards.append(card);
    }
    if (!cards.children.length) continue;
    const h = document.createElement('h3');
    h.textContent = group;
    box.append(h, cards);
  }
  $('awardsPreviewNote').textContent =
    (open ? `${open} ${open === 1 ? 'Kategorie' : 'Kategorien'} noch offen. ` : 'Alle Kategorien ausgefüllt. ') +
    'Nur in diesem Browser, bis zum Auflösen sieht ihn niemand. Antippen springt zur Kategorie.';
}
$('awardsPreview').onclick = () => {
  drawBallotPreview();
  $('awardsPreviewDlg').showModal();
};
$('awardsPreviewList').onclick = e => {
  const id = e.target.closest('[data-jump]')?.dataset.jump;
  const target = id && ballotElement.querySelector(`[data-category="${id}"]`);
  if (!target) return;
  $('awardsPreviewDlg').close();
  target.closest('details').open = true;
  target.querySelector('.awards-place :is(input, select)')?.focus();
  target.scrollIntoView({ block: 'center' });
};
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
      list = optionsFor(kind),
      isFilm = t => extraTitles.has(t) && showInfo.get(t)?.film;
    select.append(...list.filter(t => !extraTitles.has(t) && !unchecked(kind, t)).map(option));
    for (const [label, rest] of [
      ['Filme', list.filter(t => isFilm(t) && !unchecked(kind, t))],
      [
        isYearly() ? 'Weitere aus dem Jahr' : 'Weitere aus der Season',
        list.filter(t => extraTitles.has(t) && !isFilm(t) && !unchecked(kind, t))
      ],
      ['Ohne AniList-Daten (nicht geprüft)', list.filter(t => unchecked(kind, t))]
    ]) {
      if (!rest.length) continue;
      const group = document.createElement('optgroup');
      group.label = label;
      group.append(...rest.map(option));
      select.append(group);
    }
  }
  // a saved pick that is no longer on the list stays visible (marked by the check), so nothing vanishes silently
  if (value && ![...select.options].some(o => o.value === value))
    select.append(
      new Option(
        value +
          (kind?.startsWith('theme:') && valid(kind, value)
            ? ' (Song offen)'
            : checkable(kind, value)
              ? ' (nicht mehr in der Auswahl)'
              : ''),
        value
      )
    );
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
// Every list on the ballot opens with a search field: typing part of a name (or of the anime a character is from)
// leaves only what fits. The <select> stays the field itself, so its value and its checks work as before.
const pickDlg = $('awardsPickDlg'),
  pickSearch = $('awardsPickSearch'),
  pickList = $('awardsPickList');
let pickFor = null;
// "Yuji" finds "Yuuji", "Gojou" finds "Gojo": long vowels are spelled either way; apostrophes don't matter
const plainText = t =>
  String(t)
    .normalize('NFKD')
    .replace(/[\p{M}'’`]/gu, '')
    .toLowerCase()
    .replace(/ou|oo/g, 'o')
    .replace(/([aeiu])\1/g, '$1');
function searchable(select) {
  const box = document.createElement('span');
  box.className = 'awards-pick'; // takes the click, so the browser's own list stays shut (awards.css)
  box.append(select);
  box.onclick = e => {
    e.preventDefault();
    openPick(select);
  };
  select.onkeydown = e => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const letter = e.key.length === 1 && e.key !== ' ';
    if (!letter && !['Enter', ' ', 'ArrowDown', 'ArrowUp'].includes(e.key)) return;
    e.preventDefault();
    openPick(select, letter ? e.key : '');
  };
  return box;
}
function openPick(select, text = '') {
  if (select.disabled) return;
  pickFor = select;
  pickSearch.value = text;
  pickDlg.setAttribute('aria-label', select.getAttribute('aria-label'));
  drawPick();
  pickDlg.showModal();
  // under its field, or above it where there is more room; phones: awards.css
  const at = select.getBoundingClientRect(),
    below = innerHeight - at.bottom,
    up = below < 320 && at.top > below;
  pickDlg.style.setProperty('--pick-left', Math.max(8, Math.min(at.left, innerWidth - 388)) + 'px');
  pickDlg.style.setProperty('--pick-top', up ? 'auto' : at.bottom + 4 + 'px');
  pickDlg.style.setProperty('--pick-bottom', up ? innerHeight - at.top + 4 + 'px' : 'auto');
  pickDlg.style.setProperty('--pick-room', (up ? at.top : below) - 12 + 'px');
  pickSearch.focus();
  pickList.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
}
function drawPick() {
  const words = plainText(pickSearch.value).split(/\s+/).filter(Boolean),
    rows = [];
  let group = '';
  for (const o of pickFor.options) {
    if (!o.value && (words.length || !pickFor.value)) continue;
    const of = o.parentElement.label || '';
    const text = plainText([o.text, of, ...(sheetNames.get(o.value) || sheetNames.get(of) || [])].join(' '));
    if (!words.every(w => text.includes(w))) continue;
    if (of !== group) {
      group = of;
      rows.push(Object.assign(document.createElement('li'), { className: 'awards-pick-group', textContent: of }));
      rows.at(-1).setAttribute('role', 'presentation');
    }
    const row = document.createElement('li');
    row.id = 'awardsPick' + o.index;
    row.dataset.index = o.index;
    row.setAttribute('role', 'option');
    row.setAttribute('aria-selected', String(!!o.value && o.selected));
    row.textContent = o.value ? o.text : 'Leer lassen';
    rows.push(row);
  }
  if (!rows.length)
    rows.push(
      Object.assign(document.createElement('li'), { className: 'awards-hint', textContent: 'Nichts gefunden.' })
    );
  pickList.replaceChildren(...rows);
  pickList.scrollTop = 0;
  markPick(words.length ? pickList.querySelector('[data-index]') : pickList.querySelector('[aria-selected="true"]'));
}
function markPick(row) {
  pickList.querySelector('.active')?.classList.remove('active');
  row?.classList.add('active');
  row?.scrollIntoView?.({ block: 'nearest' });
  if (row) pickSearch.setAttribute('aria-activedescendant', row.id);
  else pickSearch.removeAttribute('aria-activedescendant');
}
function takePick(row) {
  const select = pickFor;
  if (!row || !select) return;
  pickDlg.close();
  if (select.selectedIndex === Number(row.dataset.index)) return;
  select.selectedIndex = Number(row.dataset.index);
  select.dispatchEvent(new Event('change'));
}
pickSearch.oninput = drawPick;
pickSearch.onkeydown = e => {
  if (e.key === 'Enter') {
    e.preventDefault();
    takePick(pickList.querySelector('.active'));
  }
  if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
  e.preventDefault();
  const rows = [...pickList.querySelectorAll('[data-index]')],
    at = rows.findIndex(r => r.classList.contains('active'));
  markPick(rows[e.key === 'ArrowDown' ? Math.min(at + 1, rows.length - 1) : Math.max(at - 1, 0)]);
};
// a redraw replaces the fields: it waits until the open list is closed
function afterPick(draw) {
  if (!pickDlg.open) return draw();
  pickDlg.addEventListener('close', () => draw(), { once: true });
}
pickList.onclick = e => takePick(e.target.closest('[data-index]'));
pickDlg.onclick = e => {
  if (e.target === pickDlg) pickDlg.close(); // a click beside it
};
pickDlg.onclose = () => {
  const select = pickFor;
  pickFor = null;
  select?.focus();
};

function renderBallot() {
  if (pickDlg.open) pickDlg.close(); // its field is about to be replaced
  drawNoted();
  const cats = allCategories();
  let saved;
  try {
    saved = JSON.parse(localStorage.getItem(ballotKey()));
  } catch {}
  ballot = {};
  skipped = new Set((Array.isArray(saved?._skipped) ? saved._skipped : []).filter(id => cats.some(([c]) => c === id)));
  for (const [id, , kind] of cats) {
    const list = picksOf(saved?.[id])
      .slice(0, 3)
      .map(v => (nominees.has(v) ? nominees.get(v) : v));
    if (kind?.startsWith('theme:'))
      list.forEach((v, i) => {
        const song = onlySong(v, kind.slice(6));
        if (song && !list.includes(themeLabel(song, v))) list[i] = themeLabel(song, v);
      });
    if (list.some(Boolean)) ballot[id] = list;
  }
  drawLists();
  const listening = listenAtCategory();
  parkListen();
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
      const hint = noChoice(kind)
        ? 'Diese Season passt laut AniList keine Serie: einfach leer lassen.'
        : CATEGORY_HINTS[id];
      if (hint) {
        const p = document.createElement('p');
        p.className = 'awards-hint';
        p.textContent = hint;
        box.append(p);
      }
      if (noChoice(kind) && !ballot[id]) {
        skip.hidden = true;
        grid.append(box);
        continue;
      }
      if (kind?.startsWith('theme:')) {
        const songs = document.createElement('div');
        songs.className = 'awards-songs';
        songs.dataset.songs = kind.slice(6);
        box.append(songs);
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
            : checkable(kind, value) && !valid(kind, value)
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
        const fields = inputs.map(i => (i.tagName === 'SELECT' ? searchable(i) : i));
        if (kind === 'couple') {
          const x = document.createElement('span');
          x.className = 'awards-x';
          x.textContent = '×';
          row.append(fields[0], x, fields[1]);
        } else row.append(fields[0]);
        if (thumb) row.append(thumb);
        const note = Object.assign(document.createElement('small'), { className: 'awards-bad', hidden: true });
        box.append(row, note);
        // the show was picked before its songs were known, and it has several: which one is meant?
        if (kind?.startsWith('theme:') && themesOf(current, kind.slice(6)).length > 1) {
          const which = Object.assign(document.createElement('div'), { className: 'awards-which' });
          which.append(
            Object.assign(document.createElement('p'), {
              className: 'awards-hint',
              textContent: `Welcher Song von „${current}“ ist gemeint? Danach die Stimme neu abgeben.`
            }),
            ...themesOf(current, kind.slice(6)).map(t => {
              const b = Object.assign(document.createElement('button'), { type: 'button', className: 'pill' });
              b.textContent = songName(t);
              b.onclick = () => {
                inputs[0].value = themeLabel(t, current);
                inputs[0].dispatchEvent(new Event('change'));
                inputs[0].focus();
              };
              return b;
            })
          );
          inputs[0].addEventListener('change', () => which.remove());
          box.append(which);
        }
        if (infoReady) mark(problem(current));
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
  drawSongs();
  if (listening) {
    ballotElement.querySelector('.awards-songs')?.closest('.awards-cats').append(listenBox);
    showTrack(); // moving the list scrolled it to the top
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
const INFO_FIELDS =
  'id format startDate { year month } title { romaji english } episodes coverImage { medium } genres relations { edges { relationType } } characters(sort: [ROLE, RELEVANCE], perPage: 25) { pageInfo { hasNextPage } edges { role node { name { full } gender } } }';
const infoParts = new Map(); // cache key → { at, list }: each season's answer on its own, a day long, also in this browser
const partKey = name => 'awardsAni1:' + name;
function keptPart(key) {
  if (!infoParts.has(key))
    try {
      const kept = JSON.parse(localStorage.getItem(key) || 'null');
      if (kept?.list) infoParts.set(key, kept);
    } catch {}
  return infoParts.get(key);
}
function keepPart(key, part) {
  infoParts.set(key, part);
  try {
    localStorage.setItem(key, JSON.stringify(part));
  } catch {
    localStorage.removeItem(key); // full: no older copy of it either
  }
}
// kept short, a year has thousands of characters: [name, role]; the gender only when known
const slimChars = edges =>
  (edges || []).filter(e => e.node?.name?.full).map(e => [e.node.name.full, e.role, e.node.gender || undefined]);
const slimMedia = m => ({
  id: m.id,
  names: [m.title?.english, m.title?.romaji].filter(Boolean),
  genres: m.genres || [],
  prequel: (m.relations?.edges || []).some(e => e.relationType === 'PREQUEL'),
  episodes: m.episodes,
  start: m.startDate,
  cover: m.coverImage?.medium || '',
  film: m.format === 'MOVIE',
  chars: slimChars(m.characters?.edges),
  next: m.characters?.pageInfo?.hasNextPage ? 2 : 0 // the page of characters still to ask for
});
const infoPage = async (query, variables) => (await anilist(query, variables, null, { timeout: 30000 }))?.Page || {};
async function askPart(s) {
  if (s.ids) {
    const list = [];
    for (let i = 0; i < s.ids.length; i += 50)
      list.push(
        ...((
          await infoPage(
            `query ($ids: [Int]) { Page(perPage: 50) { media(id_in: $ids, type: ANIME) { ${INFO_FIELDS} } } }`,
            { ids: s.ids.slice(i, i + 50) }
          )
        ).media || [])
      );
    return list.map(slimMedia);
  }
  const list = [];
  for (let page = 1; page <= 4; page++) {
    const p = await infoPage(
      `query (${s.from ? '$from: FuzzyDateInt, $to: FuzzyDateInt' : '$season: MediaSeason, $year: Int'}, $page: Int) { Page(page: $page, perPage: 50) { pageInfo { hasNextPage } media(${s.from ? 'format: MOVIE, startDate_greater: $from, startDate_lesser: $to' : 'season: $season, seasonYear: $year'}, type: ANIME, isAdult: false, popularity_greater: 999, sort: POPULARITY_DESC) { ${INFO_FIELDS} } } }`,
      { ...s, page }
    );
    list.push(...(p.media || []));
    if (!p.pageInfo?.hasNextPage) break;
  }
  return list.map(slimMedia);
}
// draw: gets what is there before the shows' further characters are asked for, which takes longest
async function loadShowInfo(tabs, draw) {
  for (const old of ['awardsInfo9:', 'awardsInfo10:']) localStorage.removeItem(old + seasonSelect.value); // took a lot of space
  const yearly = isYearly(),
    year = Number(seasonName().slice(-4)),
    plan = planTitles(),
    names = sheetNames;
  const { streams, wanted } = await seasonIds();
  const seasons = tabs
    .map(t => anilistSeason(t.name))
    .filter(Boolean)
    .map(s => ({ name: s.season + s.year, ask: s }));
  if (seasons.length) {
    // films by their release date: AniList leaves the season of some of them empty
    const { year: y, season } = seasons[0].ask,
      first = yearly ? 1 : { WINTER: 1, SPRING: 4, SUMMER: 7, FALL: 10 }[season],
      day = (month, d) => (y * 100 + month) * 100 + d,
      from = day(first, 0),
      to = day(yearly ? 12 : first + 2, 32);
    seasons.push({ name: `films${from}-${to}`, ask: { from, to } });
    if (yearly) seasons.push({ name: 'FALL' + (y - 1), ask: { season: 'FALL', year: y - 1 }, earlier: true });
  }
  const media = new Map(), // AniList id → entry
    parts = [],
    earlier = new Set(); // ids from the season before the year: only to recognise shows that ran on into Winter
  let problem = null;
  const add = async (name, ask, before) => {
    const key = partKey(name);
    let part = keptPart(key);
    // AniList stopped answering: go on with what is there instead of dropping every rule
    if ((!part || Date.now() - part.at >= 864e5) && !problem)
      try {
        part = { at: Date.now(), list: await askPart(ask) };
        keepPart(key, part);
      } catch (e) {
        problem = e;
      }
    if (!part) return;
    parts.push([key, part]);
    for (const m of part.list) {
      if (media.has(m.id)) continue;
      media.set(m.id, m);
      if (before) earlier.add(m.id);
    }
  };
  for (const s of seasons) await add(s.name, s.ask, s.earlier);
  // Guckplan shows the season list lacks (carried over from an earlier season)
  const listed = new Set([...media.keys()].filter(id => !earlier.has(id))),
    rest = problem ? [] : [...wanted.keys()].filter(id => !listed.has(id) && !earlier.has(id));
  if (rest.length) await add('ids' + rest.join(), { ids: rest });
  if (!media.size && problem) throw problem;

  // a year: began before it, or its weekly episodes run on into the next one
  const yearStage = m =>
    earlier.has(m.id) || m.start?.year < year
      ? 'end'
      : !m.film && m.start?.month + m.episodes / 4.35 > 13.5
        ? 'start'
        : '';
  // streams-de.json only knows the current season's ids: the other shows are found by their titles
  const entries = [...media.values()],
    idOf = new Map([...wanted].map(([id, title]) => [title, id])),
    planned = new Map(), // AniList id → the Guckplan's title(s) for it
    shown = new Set(); // the entries on the ballot
  for (const title of plan) {
    const known = idOf.get(title);
    const id = media.has(known) ? known : matchTitle(names.get(title) || [title], entries)?.id;
    if (id) planned.set(id, [...(planned.get(id) || []), title]);
  }
  const result = () => {
    const info = new Map(),
      extra = new Map();
    for (const m of entries) {
      const titles = planned.get(m.id) || (earlier.has(m.id) ? [] : m.names.slice(0, 1)),
        title = titles[0];
      if (!title || info.has(title)) continue;
      if (!planned.has(m.id)) extra.set(norm(title), title);
      shown.add(m);
      const entry = {
        // AniList's PREQUEL link, or the title says so ("Blue Box Season 2"): new entries often lack the link
        genres: m.genres,
        sequel:
          m.prequel || SEQUEL_TITLE.test([title, ...m.names, ...(streams.status?.[m.id]?.titles || [])].join(' ')),
        chars: m.chars.map(([name, role, gender]) => ({ name, role, gender })),
        cover: m.cover,
        // starts here and goes on (20+ episodes) / carried over from an earlier season (ends here)
        stage: yearly ? yearStage(m) : !listed.has(m.id) ? 'end' : m.episodes >= 20 ? 'start' : '',
        id: m.id,
        film: m.film
      };
      for (const t of titles) info.set(t, entry);
    }
    return { info, extra, whole: !problem && ![...shown].some(m => m.next) };
  };
  const first = result();
  if (problem || first.whole) return first;
  draw(first);
  // shows with more than 25 characters: the next pages (up to 100 per show), 20 shows per request
  try {
    for (let todo; (todo = [...shown].filter(m => m.next).slice(0, 20)).length; ) {
      const data = await anilist(
        `query { ${todo.map(m => `m${m.id}: Media(id: ${m.id}) { characters(sort: [ROLE, RELEVANCE], page: ${m.next}, perPage: 25) { pageInfo { hasNextPage } edges { role node { name { full } gender } } } }`).join(' ')} }`
      );
      for (const m of todo) {
        const c = data?.['m' + m.id]?.characters;
        m.chars.push(...slimChars(c?.edges));
        m.next = c?.pageInfo?.hasNextPage && m.next < 4 ? m.next + 1 : 0;
      }
    }
  } catch (e) {
    problem = e; // what is still to come stays noted in `next`
  }
  for (const [key, part] of parts) keepPart(key, part);
  return result();
}

// Openings and endings from AnimeThemes.moe (by AniList id), kept a day per season in this browser. A theme's first
// version without NSFW marking gives the song to listen to.
function themesFrom(anime) {
  return (anime?.themes || [])
    .filter(t => t.type === 'OP' || t.type === 'ED')
    .map(t => {
      const entries = t.entries || [],
        entry = entries.find(e => !e.nsfw) || entries[0];
      return {
        type: t.type,
        seq: t.sequence || 0,
        slug: t.slug || t.type + (t.sequence || ''),
        song: t.song?.title?.romaji || 'ohne Titel',
        artists: (t.song?.staff || [])
          .map(s => s.artist?.name?.main)
          .filter(Boolean)
          .join(', '),
        audio: entry?.videos?.nodes?.find(v => v.audio?.link)?.audio.link || ''
      };
    })
    .sort((a, b) => a.type.localeCompare(b.type) || a.seq - b.seq)
    .map(({ seq, ...t }) => t);
}
// AnimeThemes switched its old JSON:API off (503, autumn 2026). Its GraphQL API runs at two addresses with slightly
// different names; the first is the documented one, the aliases make both answers look the same.
const THEME_SOURCES = [
  {
    url: 'https://rs.animethemes.moe/graphql',
    find: 'filterAnimeByExternalSite',
    names: ['themes', 'entries', 'staff'],
    year: (fields, year, after) => [
      `query ($year: Int, $after: String) { list: animeConnection(filter: { year: $year }, pagination: { first: 100, after: $after }) { pageInfo { hasNextPage endCursor } nodes { ${fields} } } }`,
      { year, after }
    ],
    next: list => list.pageInfo.hasNextPage && list.pageInfo.endCursor
  },
  {
    url: 'https://graphql.animethemes.moe/',
    find: 'findAnimeByExternalSite',
    names: ['animethemes', 'animethemeentries', 'performances'],
    year: (fields, year, page) => [
      `query ($year: Int, $page: Int) { list: animePagination(year: $year, first: 100, page: $page) { paginatorInfo { hasMorePages currentPage } nodes: data { ${fields} } } }`,
      { year, page: page || 1 }
    ],
    next: list => list.paginatorInfo.hasMorePages && list.paginatorInfo.currentPage + 1
  }
];
const themeFields = ([themeField, entryField, staffField]) =>
  `title { romaji english } synonyms { text } resources { nodes { site externalId } } themes: ${themeField} { type sequence slug song { title { romaji } staff: ${staffField} { artist { name { main } } } } entries: ${entryField} { nsfw videos { nodes { audio { link } } } } }`;
async function askThemes({ url }, query, variables) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(10000),
    body: JSON.stringify({ query, variables })
  });
  if (!res.ok) throw new Error('AnimeThemes HTTP ' + res.status);
  const { data, errors } = await res.json();
  if (!data?.list) throw new Error('AnimeThemes: ' + (errors?.[0]?.message || 'keine Antwort'));
  return data.list;
}
const themesById = (source, ids) =>
  askThemes(
    source,
    `query ($ids: [Int!]) { list: ${source.find}(site: ANILIST, id: $ids) { ${themeFields(source.names)} } }`,
    { ids }
  );
async function themesOfYear(source, year) {
  const all = [];
  let at = null;
  do {
    const list = await askThemes(source, ...source.year(themeFields(source.names), year, at));
    all.push(...list.nodes);
    at = source.next(list);
  } while (at);
  return all;
}
const planTitles = () => [...new Set(nominees.values())].filter(t => !extraTitles.has(t));
// The songs of the Guckplan's shows: by AniList id where the site knows it (the current season) and by title from
// AnimeThemes' list of the year for the others, so no earlier season waits for AniList. Its ids only add the rest.
async function loadThemes() {
  // as they are now: another season may be chosen meanwhile
  const asked = themesAsked,
    found = new Map(themes),
    year = Number(seasonName().slice(-4)),
    titles = planTitles(),
    names = sheetNames,
    known = [...showInfo].filter(([title, i]) => i.id && !extraTitles.has(title)),
    complete = infoWhole;
  const key = 'awardsThemes4:' + seasonSelect.value;
  // incomplete lists from 26 December 2026, when a failed AniList answer was kept for a day
  localStorage.removeItem('awardsThemes3:' + seasonSelect.value);
  try {
    const kept = JSON.parse(localStorage.getItem(key) || 'null');
    if (kept && Date.now() - kept.at < 864e5) return { found: new Map(kept.themes), whole: true };
  } catch {}
  const { wanted } = await seasonIds();
  for (const [title, i] of known) if (!wanted.has(i.id)) wanted.set(i.id, title);
  let sources = THEME_SOURCES,
    problem = null;
  const fromEither = async ask => {
    for (const source of sources) {
      try {
        const list = await ask(source);
        sources = [source]; // the one that answers is asked for the rest too
        return list;
      } catch (e) {
        problem = e;
      }
    }
    return null;
  };
  const siteIds = new Set(wanted.values());
  const byYear = titles.some(t => !siteIds.has(t));
  if (byYear && !asked.has(year)) {
    const list = await fromEither(source => themesOfYear(source, year));
    if (list) {
      asked.add(year);
      const entries = list.map(anime => ({
        anime,
        names: [anime.title?.romaji, anime.title?.english, ...(anime.synonyms || []).map(x => x.text)].filter(Boolean)
      }));
      for (const title of titles) {
        if (siteIds.has(title)) continue;
        const songs = themesFrom(matchTitle(names.get(title) || [title], entries)?.anime);
        if (songs.length) found.set(title, songs);
      }
    }
  }
  const ids = [...wanted.keys()].filter(id => !asked.has(id));
  // AnimeThemes takes up to 100 ids at once and 90 requests a minute
  for (let i = 0; i < ids.length; i += 50) {
    const part = ids.slice(i, i + 50),
      list = await fromEither(source => themesById(source, part));
    if (!list) break;
    for (const id of part) asked.add(id);
    for (const anime of list) {
      const songs = themesFrom(anime);
      for (const r of anime.resources?.nodes || [])
        if (r.site === 'ANILIST' && wanted.has(r.externalId) && songs.length)
          found.set(wanted.get(r.externalId), songs);
    }
  }
  const whole = ids.every(id => asked.has(id)) && (!byYear || asked.has(year));
  if (!whole && !found.size) throw problem;
  // without AniList's whole answer a show may still be missing: not kept
  if (found.size && whole && complete)
    try {
      localStorage.setItem(key, JSON.stringify({ at: Date.now(), themes: [...found] }));
    } catch {}
  return { found, whole };
}
// first: before AniList's answer, with the ids the site knows itself; the rest is asked for after it
async function fetchSongs(request, first = false) {
  themesState = 'loading';
  drawSongs();
  drawSilent();
  let found = null,
    whole = false;
  try {
    ({ found, whole } = await loadThemes());
  } catch {}
  if (request !== seasonRequest) return;
  // nothing yet and AniList still busy: the other shows' ids are to come
  themesState = !found ? 'failed' : !whole ? 'partial' : found.size || !first ? 'ready' : 'loading';
  const more = found?.size > themes.size;
  if (found) themes = found;
  drawListen();
  if (!revealed() && more) renderBallot();
  else drawSongs();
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
  const list = $('awardsTracks');
  list.replaceChildren(
    ...tracks.map((t, i) => {
      const li = document.createElement('li'),
        b = document.createElement('button');
      b.type = 'button';
      b.dataset.track = i;
      b.dataset.src = t.audio;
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
  list.onclick = e => {
    const b = e.target.closest('[data-track]');
    if (b) playTrack(tracks, Number(b.dataset.track));
  };
  drawSilent();
  listed = tracks;
  drawPlayer();
}
// The player: what runs keeps its own list, so looking at the endings doesn't change what follows an opening
const audio = $('awardsAudio');
let listed = []; // the songs on show
let playing = null; // { queue, at }
let songFailed = false;
const minutes = s =>
  Number.isFinite(s) ? `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}` : '0:00';
function startSong() {
  try {
    audio.play()?.catch?.(() => {});
  } catch {}
}
function playTrack(queue, at) {
  if (!queue[at]) return;
  playing = { queue, at };
  songFailed = false;
  audio.src = queue[at].audio;
  startSong();
  drawPlayer();
  showTrack();
}
function showTrack() {
  const list = $('awardsTracks'),
    row = list.querySelector('.playing');
  if (row) list.scrollTop += row.getBoundingClientRect().top - list.getBoundingClientRect().top - 40;
}
function skipBack() {
  if (!playing) return;
  // like any player: first to the start of the song, then to the one before
  if (audio.currentTime > 3 || !playing.at) {
    audio.currentTime = 0;
    return;
  }
  playTrack(playing.queue, playing.at - 1);
}
const skipNext = () => playing && playTrack(playing.queue, playing.at + 1);
function stopSong() {
  if (!playing) return;
  audio.pause();
  playing = null;
  drawPlayer();
}
function drawPlayer() {
  const song = playing?.queue[playing.at],
    button = act => $('awardsPlayer').querySelector(`[data-player="${act}"]`),
    runs = !!song && !audio.paused,
    play = button('play');
  for (const b of $('awardsTracks').querySelectorAll('[data-track]')) {
    b.classList.toggle('playing', b.dataset.src === song?.audio);
    b.setAttribute('aria-current', String(b.dataset.src === song?.audio));
  }
  play.disabled = !song && !listed.length;
  play.title = runs ? 'Pause' : 'Abspielen';
  play.setAttribute('aria-label', play.title);
  play.querySelector('use').setAttribute('href', 'icons.svg#' + (runs ? 'pause' : 'play'));
  button('back').disabled = !song;
  button('next').disabled = !song || playing.at >= playing.queue.length - 1;
  const now = $('awardsNow'),
    text = !song
      ? 'Noch kein Song gewählt'
      : songFailed
        ? 'Dieser Song lässt sich nicht abspielen.'
        : `${song.title} · ${song.slug} „${song.song}“${song.artists ? ' – ' + song.artists : ''}`;
  if (now.textContent !== text) now.textContent = now.title = text; // read aloud only when it changes
  drawShowSong();
  drawTime();
}
function drawTime() {
  const seek = $('awardsSeek'),
    length = playing && Number.isFinite(audio.duration) ? audio.duration : 0;
  seek.disabled = !length;
  seek.max = Math.floor(length);
  seek.value = playing ? Math.floor(audio.currentTime) : 0;
  seek.setAttribute('aria-valuetext', `${minutes(audio.currentTime)} von ${minutes(length)}`);
  $('awardsTime').textContent = minutes(playing ? audio.currentTime : 0);
  $('awardsLength').textContent = minutes(length);
}
for (const type of ['play', 'pause']) audio.addEventListener(type, drawPlayer);
for (const type of ['timeupdate', 'durationchange']) audio.addEventListener(type, drawTime);
audio.addEventListener('ended', skipNext);
audio.addEventListener('error', () => {
  songFailed = true;
  drawPlayer();
});
$('awardsPlayer').addEventListener('click', e => {
  const act = e.target.closest('[data-player]')?.dataset.player;
  if (act === 'back') skipBack();
  if (act === 'next') skipNext();
  if (act !== 'play') return;
  if (!playing || songFailed) playTrack(playing?.queue || listed, playing?.at || 0);
  else if (audio.paused) startSong();
  else audio.pause();
});
$('awardsSeek').oninput = e => (audio.currentTime = Number(e.target.value));
$('awardsVolume').oninput = e => (audio.volume = Number(e.target.value));
// The playlist belongs to Bestes Opening / Ending: a button there brings the player to them. It lives above the ballot
// otherwise, and goes back there before the ballot is drawn anew (moved, not rebuilt: a song plays on).
const listenBox = $('awardsListen');
const listenAtCategory = () => ballotElement.contains(listenBox);
const parkListen = () => {
  if (listenAtCategory()) $('awardsNoted').before(listenBox);
};
function listenButton(type) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'pill awards-listen-here';
  b.textContent = type === 'OP' ? '♫ Openings anhören' : '♫ Endings anhören';
  b.onclick = () => {
    listenType = type;
    drawListen();
    b.closest('.awards-cats').append(listenBox);
    listenBox.open = true;
    listenBox.scrollIntoView?.({ block: 'nearest' });
  };
  return b;
}
function songsAgain() {
  const again = Object.assign(document.createElement('button'), {
    type: 'button',
    className: 'pill',
    textContent: 'Nochmal versuchen'
  });
  again.onclick = () => fetchSongs(seasonRequest);
  return again;
}
// the Guckplan's shows without a song in the list, so nobody takes the gap for a mistake
function drawSilent() {
  const box = $('awardsSilent'),
    kind = listenType === 'OP' ? 'Opening' : 'Ending',
    silent = planTitles().filter(t => !themesOf(t, listenType).some(x => x.audio)),
    text = {
      loading: 'Weitere Songs werden geladen …',
      failed: 'Weitere Songs konnten nicht geladen werden.',
      partial: 'Weitere Songs konnten nicht geladen werden.'
    }[themesState];
  box.replaceChildren();
  if (text) box.append(Object.assign(document.createElement('p'), { className: 'awards-hint', textContent: text }));
  if (themesState === 'failed' || themesState === 'partial') box.append(songsAgain());
  if (themesState !== 'ready' || !silent.length) return;
  const more = document.createElement('details');
  more.append(
    Object.assign(document.createElement('summary'), {
      textContent: `${silent.length} ${silent.length === 1 ? 'Serie' : 'Serien'} ohne ${kind} zum Anhören`
    }),
    Object.assign(document.createElement('p'), {
      className: 'awards-hint',
      textContent: `AnimeThemes hat dafür (noch) kein ${kind} mit Ton oder führt die Serie unter einem anderen Titel: ${silent.join(' · ')}`
    })
  );
  box.append(more);
}
// what Bestes Opening / Ending show above their places: the button, or why there is none
function drawSongs() {
  for (const box of ballotElement.querySelectorAll('.awards-songs')) {
    const type = box.dataset.songs;
    if ([...themes.values()].some(l => l.some(t => t.type === type && t.audio))) {
      box.replaceChildren(listenButton(type));
      continue;
    }
    const text = {
      loading: 'Songs werden geladen …',
      failed: 'Die Songs konnten nicht geladen werden.',
      partial: 'Die Songs konnten nicht alle geladen werden.',
      ready: 'Noch keine Songs zum Anhören bekannt.'
    }[themesState];
    box.replaceChildren(Object.assign(document.createElement('p'), { className: 'awards-hint', textContent: text }));
    if (themesState === 'failed' || themesState === 'partial') box.append(songsAgain());
  }
}
$('awardsListen').addEventListener('click', e => {
  const b = e.target.closest('[data-listen]');
  if (b) {
    listenType = b.dataset.listen;
    drawListen();
  }
});

// Ceddl of the Year: candidates collected over the season, shared through the votes helper
async function loadCeddl(request, tabs) {
  if (!voteApi) return;
  const ask = async season =>
    (await awardsCall('/awards/ceddl?season=' + encodeURIComponent(season)).catch(() => ({}))).candidates || [];
  const [own, ...seasons] = await Promise.all([
    ask(seasonName()),
    ...(tabs || []).map(async t => (await ask(tabSeason(t))).map(c => ({ ...c, from: tabSeason(t) })))
  ]);
  if (request !== seasonRequest) return;
  ceddl = own;
  seasonCeddl = seasons.flat();
}
// this season's candidates; in the Yearly Awards also those of its seasons, each one once
function allCeddl() {
  const seen = new Set();
  return [...ceddl, ...seasonCeddl].filter(c => {
    const key = plainText(c.name + '|' + (c.anime || ''));
    return !seen.has(key) && seen.add(key);
  });
}
function drawCeddl() {
  const box = $('awardsCeddl');
  box.hidden = !voteApi || revealed();
  if (box.hidden) return;
  const list = $('awardsCeddlList');
  list.replaceChildren(
    ...(allCeddl().length
      ? allCeddl().map(c => {
          const li = document.createElement('li');
          const name = document.createElement('b');
          name.textContent = c.name;
          const meta = document.createElement('small');
          meta.textContent = [c.anime, c.by && 'von ' + c.by, c.from].filter(Boolean).join(' · ');
          const remove = document.createElement('button');
          remove.type = 'button';
          remove.className = 'pill';
          remove.textContent = '✕';
          remove.title = 'Kandidat entfernen';
          remove.dataset.ceddlRemove = c.id;
          li.append(name, meta);
          if (!c.from) li.append(remove); // a season's candidate is removed in its own season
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
  return helperCall(
    voteApi,
    path,
    body,
    person && ID ? ID.headers(person) : {},
    () => ID && ID.askSignIn($('awardsIdentity'), () => loadAwardsSeason(hallTabs[seasonSelect.selectedIndex]))
  );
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
  if (revealed()) parkListen();
  ballotElement.hidden = $('awardsIntro').hidden = $('awardsProgress').hidden = $('awardsPreview').hidden = revealed();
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

// After "Auflösen": the show, on a stage that runs by itself. The covers are the set: every title is a cover standing in
// the room (#awardsShowBoard), and a category plays in one of five ways (SHOW_LOOKS), so no two in a row are alike:
// tower (person by person, 8 and 10, then the 12), race (a whole ballot at once), duel (only the two best, hit by hit),
// cards and records (no ballots: from the last place up to the winner). Below the stage, every result at once.
let show = null, // { season, at: 'poster' | '' (a category) | 'end', cat, beat, playing }
  showTimer = 0,
  showSounds = null,
  showHush = []; // stops the sounds of the beat before
const showCast = new Map(); // title → its cover on the stage; they stay from beat to beat, so they can move
import('./game-sounds.mjs').then(
  m => {
    showSounds = m;
    m.soundButton($('awardsShowSound'));
  },
  () => {}
);
function showSteps(id) {
  return suspenseOrder(shared?.ballots, id, seasonName() + ':' + id, shared?.ties).flatMap(({ person, picks }) => {
    const mine = picksOf(picks[id]);
    return [2, 1, 0].filter(i => mine[i]).map(i => ({ person, points: POINTS[i], pick: mine[i] }));
  });
}
// the points of some steps, ranked as in the results
const showRanked = (id, steps) =>
  awardsResults(
    steps.map(s => ({ picks: { [id]: POINTS.map(p => (p === s.points ? s.pick : '')) } })),
    [[id]],
    shared?.ties
  )[0].ranked;
// how many share the win
const showWinners = id => shared?.ties?.[id]?.winners.length || 1;
// how a category plays: a duel needs two titles, and no third one sharing the win
const showFormat = (id, steps) => {
  const format = (SHOW_LOOKS[id] || SHOW_LOOKS.own)[2];
  return format === 'duel' && (new Set(steps.map(s => s.pick)).size < 2 || showWinners(id) > 2) ? 'tower' : format;
};
// One beat: scene, how long it stays while the show runs by itself (ms, 0: until somebody goes on), the steps counted
// so far (board), the ones just given (fresh), and for cards and records the places turned over (up) and the one now (now)
function showBeats(steps, id) {
  const format = showFormat(id, steps),
    all = showRanked(id, steps),
    won = showWinners(id),
    beats = [{ scene: 'title', ms: steps.length ? 5000 : 0, board: [], fresh: [] }],
    add = (scene, ms, more) => beats.push({ scene, ms, board: [], fresh: [], ...more });
  if (!steps.length) return beats;
  if (format === 'tower')
    steps.forEach((step, i) => {
      const next = steps[i + 1],
        last = i === steps.length - 1;
      if (step.points === 12) add('hold', last ? 4500 : 2600, { board: steps.slice(0, i), step, last });
      // 8 and 10 points of one person come together
      if (step.points === 8 && next?.person === step.person && next.points === 10) return;
      const from = step.points === 10 && steps[i - 1]?.person === step.person ? i - 1 : i;
      add('vote', step.points === 12 ? 4200 : 3800, { board: steps.slice(0, i + 1), fresh: steps.slice(from, i + 1) });
    });
  else if (format === 'race' || format === 'duel') {
    const two = all.slice(0, 2).map(([title]) => title),
      mine = format === 'duel' ? steps.filter(s => two.includes(s.pick)) : steps;
    if (format === 'duel') add('versus', 5500);
    // the last ballot is one with points for the winner, so nothing is decided before it
    const order = [...new Set(mine.map(s => s.person))],
      closing = mine.findLast(s => s.pick === two[0]).person,
      done = [];
    order.push(...order.splice(order.indexOf(closing), 1));
    order.forEach(person => {
      const fresh = mine.filter(s => s.person === person);
      if (person === closing) add('hold', 4000, { board: [...done], step: fresh[0], last: true });
      done.push(...fresh);
      add('vote', format === 'duel' ? 4500 : 5500, {
        board: [...done],
        fresh
      });
    });
  } else {
    for (let place = Math.min(all.length, 8); place > won; place--)
      add('place', place === won + 1 ? 5000 : 4200, { board: steps, up: place, now: place });
    add('drum', 3600, { board: steps, up: won + 1, now: 1 });
  }
  add('winner', 0, { board: steps, up: 1, now: 1 });
  return beats;
}
function syncShowPick() {
  const order = revealOrder();
  $('awardsShowPick').replaceChildren(...order.map(([, label], i) => new Option(label, i)));
}
// what decided a tie for first place
function tieText([[first, points], [second]], steps, tie) {
  if (tie) {
    const { winners, ratings } = tie,
      by = ratings[first],
      others = Object.keys(ratings).filter(t => !winners.includes(t)),
      rating = n => n.toLocaleString('de-DE', { maximumFractionDigits: 1 });
    return (
      `Gleichstand mit ${points} Punkten, auch 12er und 10er sind gleich: ` +
      (others.length
        ? `Eure Wertung entscheidet für ${winners.join(' und ')} (${[by, ...others.map(t => ratings[t])].map(rating).join(' zu ')}).`
        : `${winners.join(' und ')} teilen sich den Sieg` +
          (Object.values(ratings).includes(null) ? '.' : `, auch eure Wertung ist gleich (${rating(by)}).`))
    );
  }
  const count = (title, p) => steps.filter(s => s.pick === title && s.points === p).length;
  const by = [12, 10].find(p => count(first, p) !== count(second, p));
  return (
    `Gleichstand mit ${points} Punkten: ${first} gewinnt ` +
    (by
      ? `mit mehr ${by}ern (${count(first, by)} zu ${count(second, by)}).`
      : 'nach dem Alphabet, auch 12er und 10er sind gleich.')
  );
}
const showEl = (tag, cls, text = '') =>
  Object.assign(document.createElement(tag), { className: cls, textContent: text });
// a look of its own for every category: [drawing in awards-manga.svg, colour of the light, how it plays (showBeats)];
// neighbours in the show's order play differently
const SHOW_LOOKS = {
  best: ['crown', '#c98a1c', 'tower'],
  new: ['sprout', '#4f8a4a', 'tower'],
  sequel: ['tbc', '#b0672a', 'race'],
  surprise: ['surprise', '#b3452f', 'cards'],
  disappointment: ['broken', '#56698c', 'duel'],
  underdog: ['gem', '#2c776d', 'cards'],
  finale: ['kan', '#8a6a3c', 'tower'],
  worst: ['bin', '#666a50', 'race'],
  action: ['swords', '#a83d2c', 'duel'],
  comedy: ['laugh', '#bd7424', 'race'],
  romance: ['heart', '#a84c69', 'cards'],
  drama: ['umbrella', '#3b5a86', 'tower'],
  fantasy: ['truck', '#3b7d5c', 'race'],
  sliceoflife: ['ramen', '#bb7140', 'cards'],
  protagonist: ['hero', '#3b6aa6', 'duel'],
  supporting: ['penlight', '#6d549c', 'tower'],
  villain: ['mask', '#4d3678', 'duel'],
  couple: ['hearts', '#a64560', 'tower'],
  waifu: ['bow', '#a94f77', 'cards'],
  husbando: ['glasses', '#3d5b8a', 'duel'],
  group: ['team', '#38728a', 'race'],
  animation: ['pencil', '#417f84', 'tower'],
  soundtrack: ['note', '#4a5e9e', 'records'],
  voicecast: ['mic', '#934a59', 'cards'],
  design: ['palette', '#99603c', 'race'],
  fight: ['vs', '#73304c', 'duel'],
  opening: ['record', '#2b7480', 'records'],
  ending: ['moon', '#444078', 'cards'],
  ceddl: ['who', '#6b7638', 'duel'],
  own: ['star', '#56668a', 'cards']
};
// AniList's covers come in three sizes under one name: the stage takes a larger one, or the known one when that fails
function showImage(title, size) {
  const src = winnerCover(title);
  if (!src) return null;
  const img = Object.assign(new Image(), { alt: '', src: src.replace(/\/cover\/(small|medium)\//, `/cover/${size}/`) });
  img.onerror = () => {
    img.onerror = null;
    img.src = src;
  };
  return img;
}
const showPicks = () =>
  (shared.ballots || []).flatMap(b => Object.values(b.picks || {}).flatMap(picksOf)).filter(Boolean);
// the covers of the evening as a round wall, behind the first and the last page
function showWall() {
  const covers = [
    ...new Map(
      seededOrder([...new Set(showPicks())], seasonName())
        .filter(winnerCover)
        .map(t => [winnerCover(t), t])
    ).values()
  ];
  return Array.from({ length: covers.length ? 36 : 0 }, (_, i) => {
    const img = showImage(covers[(i * 7) % covers.length] || covers[i % covers.length], 'medium');
    img.style.setProperty('--col', (i % 9) - 4);
    img.style.setProperty('--row', Math.floor(i / 9) - 1.5);
    return img;
  });
}
// the light and colours of the room: the cover of the title it is about, drawn tiny and so blurred by enlarging it
// (a live blur over the whole stage made weaker PCs stutter), over the one before
function showBackdrop(title) {
  const box = $('awardsShowBack'),
    img = title && showImage(title, 'medium');
  if (!img || box.dataset.title === title) return;
  box.dataset.title = title;
  img.addEventListener('load', () => {
    const small = document.createElement('canvas'),
      draw = small.getContext('2d');
    if (!draw || box.dataset.title !== title) return;
    small.width = small.height = 64;
    draw.filter = 'blur(4px) saturate(1.7) brightness(.85)';
    draw.drawImage(img, -8, -20, 80, 112);
    box.append(small);
    while (box.children.length > 2) box.firstElementChild.remove();
  });
}
// the anime behind a winner: "Name (Anime)", "Anime – OP1 …" or the title itself
const showOf = winner =>
  [...nominees.values()]
    .filter(t => winner === t || winner.endsWith(` (${t})`) || winner.startsWith(t + ' – '))
    .sort((a, b) => b.length - a.length)[0];
// the end of the evening: prizes per anime (the two booby prizes aside) and who gave the winners most 12s
function showTally() {
  const wins = new Map(),
    hits = new Map();
  for (const r of awardsResults(shared.ballots, allCategories(), shared.ties)) {
    const winners = winnersOf(r);
    for (const title of new Set(winners.map(showOf)))
      if (title && r.id !== 'worst' && r.id !== 'disappointment') wins.set(title, (wins.get(title) || 0) + 1);
    for (const b of shared.ballots)
      if (winners.includes(picksOf(b.picks?.[r.id])[0])) hits.set(b.person, (hits.get(b.person) || 0) + 1);
  }
  const most = map => [...map].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'de'));
  return { wins: most(wins), hits: most(hits) };
}
const showState = () => {
  const order = revealOrder();
  if (show.cat >= order.length) show.cat = 0;
  const [id] = order[show.cat],
    steps = showSteps(id),
    beats = showBeats(steps, id),
    beat = show.at ? { scene: show.at, ms: 0, board: [], fresh: [] } : beats[Math.min(show.beat, beats.length - 1)];
  return { order, steps, beats, beat, finished: !show.at && (beat.scene === 'winner' || !steps.length) };
};
// titles that can still win with the last 12 points
const showOpen = (board, steps, person) => {
  const theirs = steps.filter(s => s.person === person && s.points !== 12).map(s => s.pick);
  return board.some(([title, points], i) => i && !theirs.includes(title) && points + 12 > board[0][1]);
};
const SHOW_INTRO = {
  tower: 'Stimme für Stimme wachsen die Türme.',
  race: 'Ein Rennen: Jeder Stimmzettel schiebt drei nach vorn.',
  duel: 'Ein Duell: Nur die zwei Besten treten an.',
  cards: 'Die Karten liegen verdeckt. Aufgedeckt wird von hinten.',
  records: 'Ein Griff ins Plattenregal, der letzte Platz zuerst.'
};
// what is said and written in a scene: [small, large, line]
function showWords(beat, { id, label, steps, format, board, number }) {
  const { scene, fresh } = beat,
    person = (fresh[0] || beat.step)?.person,
    people = [...new Set(steps.map(s => s.person))],
    voice = `Stimme ${people.indexOf(person) + 1} von ${people.length}`;
  if (scene === 'poster')
    return [
      seasonName(),
      isYearly() ? 'Jahres-Anime-Awards' : 'Seasonal Anime Awards',
      `${shared.ballots?.length || 0} Stimmzettel sind ausgezählt.`
    ];
  if (scene === 'end') {
    const { hits } = showTally(),
      top = hits.filter(h => h[1] === hits[0][1]).map(h => h[0]);
    return [
      seasonName(),
      'Das waren die Awards',
      hits.length ? `Bester Riecher: ${top.join(' und ')} mit ${hits[0][1]}-mal 12 Punkten an den Sieger.` : ''
    ];
  }
  if (scene === 'title')
    return [
      `Preis ${number}`,
      label,
      steps.length ? SHOW_INTRO[format] : 'In dieser Kategorie hat niemand abgestimmt.'
    ];
  if (scene === 'versus') {
    const [a, b] = showRanked(id, steps);
    return ['Im Finale', '', `${a[0]} gegen ${b[0]}`];
  }
  if (scene === 'hold' && format !== 'tower')
    return ['Alles oder nichts', person, `Der letzte Stimmzettel entscheidet. ${person} hat …`];
  if (scene === 'hold')
    return [
      voice,
      person,
      `${person}: „… und unsere 12 Punkte gehen an …“` +
        (beat.last && showOpen(board, steps, person) ? ' Diese 12 Punkte können noch alles drehen!' : '')
    ];
  if (scene === 'vote')
    return [
      format === 'duel' ? '' : voice,
      person,
      format === 'tower' && fresh[0].points === 12
        ? `${person}: „… und unsere 12 Punkte gehen an … ${fresh[0].pick}!“`
        : `${person}: ${fresh.map(s => `${s.points} Punkte an ${s.pick}`).join(', ')}`
    ];
  if (scene === 'place') {
    const [title, points] = board[beat.now - 1],
      fans = steps.filter(s => s.pick === title && s.points === 12).map(s => s.person);
    return [
      `Platz ${beat.now}`,
      title,
      `${points} Punkte` +
        (fans.length
          ? `, ${fans.length > 1 ? 'je 12' : points > 12 ? '12 davon' : 'alle'} von ${fans.join(' und ')}`
          : '')
    ];
  }
  if (scene === 'drum') return [label, 'Und der Preis geht an …', ''];
  const [winner, points] = board[0];
  return [
    label,
    board
      .slice(0, showWinners(id))
      .map(([t]) => t)
      .join(' & '),
    board.length > 1 && points === board[1][1]
      ? tieText(board, steps, shared.ties?.[id])
      : `${winner} gewinnt mit ${points} Punkten.`
  ];
}
// a title on the stage: its cover, with name and points
function showActor(title) {
  const li = document.createElement('li'),
    card = showEl('div', 'awards-card'),
    base = document.createElement('i'),
    img = showImage(title, 'large');
  if (img) {
    card.append(img);
    base.style.backgroundImage = `url("${winnerCover(title)}")`;
  } else card.dataset.mark = title.slice(0, 1);
  li.append(base, card, showEl('span', '', title), document.createElement('b'));
  return li;
}
// Every cover gets its place: --at (steps from the middle), --by (0 to 1: its points against the leader's),
// --back (how far behind the leader, in places) and what is happening to it (classes)
function placeShow(beat, board, ranks, format, won) {
  const list = $('awardsShowBoard'),
    { scene, fresh } = beat,
    titles = [...showCast.keys()],
    middle = i => (i % 2 ? -(i + 1) / 2 : i / 2),
    top = Math.max(board[0]?.[1] || 0, format === 'race' ? 24 : 12),
    now = beat.now && ranks[beat.now - 1]?.[0];
  // only so many towers fit: the leaders, and always the ones who just got points
  const room = list.clientWidth && list.clientWidth < 600 ? 5 : 7,
    news = board.filter(([t], i) => i >= room && fresh.some(s => s.pick === t)),
    seen = board
      .filter((_, i) => i < room - news.length)
      .concat(news)
      .map(([t]) => t);
  list.style.setProperty('--n', titles.length);
  titles.forEach((title, i) => {
    const li = showCast.get(title),
      rank = board.findIndex(([t]) => t === title),
      place = ranks.findIndex(([t]) => t === title),
      points = board[rank]?.[1] || 0,
      gift = fresh.find(s => s.pick === title),
      turned = !beat.up || scene === 'winner' || place >= beat.up - 1;
    // on the title page left and right in turn
    let at = scene === 'title' ? (i % 2 ? (i + 1) / 2 : -i / 2 - 1) : i - (titles.length - 1) / 2,
      by = points / top,
      away = false;
    if (scene !== 'title' && format === 'tower') {
      away = !seen.includes(title);
      at = middle(Math.max(seen.indexOf(title), 0));
    } else if (scene !== 'title' && format === 'duel') {
      away = place > 1;
      // a hit costs the other one: at the winner's last points the loser has nothing left
      const other = board.find(([t]) => t === ranks[1 - place]?.[0]);
      at = seededOrder([ranks[0][0], ranks[1][0]], seasonName()).indexOf(title) * 2 - 1;
      by = 1 - (other?.[1] || 0) / ranks[0][1];
    } else if (scene !== 'title' && (format === 'cards' || format === 'records')) {
      away = place > 7;
      at = format === 'cards' ? middle(place) : (beat.now || 1) - 1 - place;
    }
    li.style.setProperty('--i', i);
    li.style.setProperty('--at', at);
    li.style.setProperty('--by', by);
    li.style.setProperty('--back', Math.max(place, 0));
    li.style.setProperty('--share', place - (won - 1) / 2);
    li.className = [
      away && 'away',
      gift && 'fresh',
      !turned && 'down',
      title === now && 'now',
      scene === 'winner' && place < won && 'winner',
      format === 'duel' && scene !== 'title' && (at < 0 ? 'left' : 'right')
    ]
      .filter(Boolean)
      .join(' ');
    // a card lying face down says nothing to a screen reader either
    li.ariaHidden = String(away || !turned || scene === 'title');
    li.querySelector('b').textContent = turned && scene !== 'title' ? points : '';
    li.querySelector('em')?.remove();
    if (gift) li.append(showEl('em', gift.points === 12 ? 'twelve' : '', '+' + gift.points));
  });
}
function drawShow() {
  const { order, steps, beats, beat, finished } = showState();
  const [id, label] = order[show.cat],
    { scene } = beat;
  drawShowSong();
  $('awardsShowPick').value = String(show.cat);
  const more = nextCategory(show.cat) !== null;
  $('awardsShowNext').textContent =
    scene === 'poster'
      ? 'Show starten'
      : scene === 'end'
        ? 'Zurück zum Anfang'
        : finished
          ? more
            ? 'Nächste Kategorie ▸'
            : 'Zum Abschluss ▸'
          : show.playing
            ? 'Pause'
            : 'Weiterlaufen';
  $('awardsShowSkip').disabled = $('awardsShowAll').disabled = !!show.at || finished;
  // the picture itself only when something in it changed: pausing must not start its movements again
  const key = [show.at, show.cat, beats.indexOf(beat)].join();
  if (show.drawn?.key === key && show.drawn.shared === shared && show.drawn.info === showInfo) return;
  // the covers of a category come on once and stay; they come anew when more is known about the shows
  const cast = [show.at, show.cat].join(),
    list = $('awardsShowBoard'),
    ranks = show.at === 'end' ? showTally().wins : showRanked(id, show.at ? [] : steps);
  if (show.drawn?.cast !== cast || show.drawn.shared !== shared || show.drawn.info !== showInfo) {
    showCast.clear();
    // in a fixed mixed order, so their places give nothing away
    for (const title of seededOrder(
      ranks.map(([t]) => t),
      seasonName() + id
    ))
      showCast.set(title, showActor(title));
    list.replaceChildren(...showCast.values());
    $('awardsShowWall').replaceChildren(...(show.at ? showWall() : []));
  }
  show.drawn = { key, cast, shared, info: showInfo };
  const stage = $('awardsStage'),
    format = show.at ? 'tower' : showFormat(id, steps),
    board = show.at ? ranks : showRanked(id, beat.board);
  const [motif, colour] = show.at ? ['', '#c98a1c'] : SHOW_LOOKS[id] || SHOW_LOOKS.own;
  Object.assign(stage.dataset, { scene, format });
  stage.classList.toggle('booby', !show.at && id === 'worst');
  stage.style.setProperty('--cat', colour);
  const voted = order.filter(([c]) => hasVotes(c)),
    number = `${voted.findIndex(([c]) => c === id) + 1} von ${voted.length}`;
  $('awardsShowCat').textContent = show.at ? '' : `${hasVotes(id) ? 'Preis ' + number : 'Ohne Stimmen'} · ${label}`;
  const won = show.at ? 1 : showWinners(id);
  stage.classList.toggle('shared', won > 1);
  stage.style.setProperty('--won', won);
  placeShow(beat, board, ranks, format, won);
  const [small, big, line] = showWords(beat, { id, label, steps, format, board, number }),
    strong = showEl('strong', big.length > 60 ? 'longer' : big.length > 24 ? 'long' : '', big);
  $('awardsShowHero').replaceChildren(
    ...(small ? [showEl('small', '', small)] : []),
    strong,
    ...(scene === 'winner' ? [Object.assign(showEl('img', 'awards-cup'), { src: 'pokal.svg', alt: '' })] : [])
  );
  $('awardsShowLine').textContent = line;
  // the drawing of the category, and the manga sound of the moment
  const sound = { hold: 'doki', drum: 'gogo', winner: id === 'worst' ? 'gaan' : 'don' }[scene];
  $('awardsShowMotif').setAttribute('href', motif && 'awards-manga.svg#' + (scene === 'versus' ? 'vs' : motif));
  $('awardsShowKana').setAttribute('href', sound ? 'awards-manga.svg#' + sound : '');
  // the room takes the colours of whoever it is about; before the winner stands it must not tell
  const lead = beat.fresh.at(-1)?.pick || (beat.now && scene !== 'drum' && ranks[beat.now - 1]?.[0]);
  showBackdrop(scene === 'winner' ? ranks[0][0] : scene === 'title' || show.at ? [...showCast.keys()][0] : lead);
  $('awardsShowConfetti').replaceChildren(
    ...Array.from({ length: (scene === 'winner' && id !== 'worst') || scene === 'end' ? 36 : 0 }, (_, i) => {
      const bit = document.createElement('i');
      bit.style.left = Math.random() * 100 + '%';
      bit.style.background = ['#ffd45c', '#e4573d', '#5fa8d8', '#fbf3df'][i % 4];
      bit.style.animationDelay = Math.random() * 1.6 + 's';
      bit.style.setProperty('--turn', Math.round(Math.random() * 900 - 450) + 'deg');
      return bit;
    })
  );
}
// goes to a beat: the picture, the sound, and the timer for the next one
function goShow(next) {
  Object.assign(show, next);
  drawShow();
  const { order, beat } = showState(),
    [id] = order[show.cat];
  if (beat.scene === 'winner') playShowSong();
  for (const stop of showHush) stop();
  const sounds = {
    title: ['points'],
    versus: ['hit'],
    vote: [beat.fresh.some(s => s.points === 12) ? 'twelve' : 'points'],
    place: ['points'],
    hold: beat.last ? ['longroll'] : [],
    drum: ['longroll'],
    winner: id === 'worst' ? ['womp'] : showSong() ? ['hit'] : ['fanfare', 'applause'],
    end: ['applause']
  }[beat.scene];
  showHush = (showSounds && sounds ? sounds : []).map(name => showSounds.playSound(name));
  runShow();
}
function runShow() {
  clearTimeout(showTimer);
  const { beat } = showState();
  if (show.playing && beat.ms) showTimer = setTimeout(() => goShow({ beat: show.beat + 1 }), beat.ms);
}
function stopShow() {
  clearTimeout(showTimer);
  for (const stop of showHush) stop();
  showHush = [];
  show = null;
}
// Bestes Opening / Ending: the winner's song, only once the winner stands (the button must not give it away)
function showSong() {
  if (!show || show.at || !revealed()) return null;
  const kind = revealOrder()[show.cat]?.[2];
  if (!kind?.startsWith('theme:')) return null;
  const [id, label] = revealOrder()[show.cat],
    type = kind.slice(6);
  if (!showState().finished || !hasVotes(id)) return null;
  const [winner] = winnersOf(awardsResults(shared.ballots, [[id, label]], shared.ties)[0]);
  for (const t of nominees.values())
    for (const x of themesOf(t, type))
      if (x.audio && (winner === t || winner === themeLabel(x, t))) return { ...x, title: t };
  return null;
}
function playShowSong() {
  const song = showSong();
  if (song) playTrack([song], 0);
}
function drawShowSong() {
  const song = showSong(),
    runs = playing?.queue[playing.at].audio === song?.audio && !audio.paused;
  $('awardsShowSong').hidden = !song;
  $('awardsShowSong').textContent = song ? `${runs ? 'Pause' : '♫ Siegersong anhören'} · ${songName(song)}` : '';
}
$('awardsShowSong').onclick = () => {
  if (playing?.queue[playing.at].audio !== showSong()?.audio || songFailed) playShowSong();
  else if (audio.paused) startSong();
  else audio.pause();
};
const hasVotes = id => (shared?.ballots || []).some(b => picksOf(b.picks?.[id]).some(Boolean));
// the next category somebody voted in (empty ones are skipped in the show)
function nextCategory(from) {
  const order = revealOrder();
  for (let i = from + 1; i < order.length; i++) if (hasVotes(order[i][0])) return i;
  return null;
}
// "Wer hat was gewählt?": per category every title with who gave it how much, or one person's whole ballot
let ballotsOf = ''; // the person shown, '' = everyone
function drawBallots() {
  const ballots = shared.ballots || [],
    mine = ballots.find(b => b.person === ballotsOf),
    results = new Map(awardsResults(ballots, allCategories(), shared.ties).map(r => [r.id, r])),
    box = $('awardsBallotsList');
  $('awardsBallotsWho').replaceChildren(
    ...['', ...ballots.map(b => b.person)].map(person => {
      const button = showEl('button', 'pill', person || 'Alle');
      button.type = 'button';
      button.ariaPressed = String(person === (mine?.person || ''));
      button.onclick = () => {
        ballotsOf = person;
        drawBallots();
        $('awardsBallotsWho').querySelector('[aria-pressed="true"]').focus();
      };
      return button;
    })
  );
  box.replaceChildren();
  for (const [group, list] of allGroups()) {
    const cards = showEl('div', 'awards-preview-cards');
    for (const [id, name] of list) {
      const r = results.get(id),
        rows = mine
          ? picksOf(mine.picks?.[id]).flatMap((title, i) => (title && i < POINTS.length ? [[title, POINTS[i]]] : []))
          : r.ranked;
      if (!rows.length) continue;
      const places = document.createElement('ol');
      for (const [title, points] of rows) {
        const li = document.createElement('li'),
          what = showEl('span', '', title);
        if (winnersOf(r).includes(title)) li.className = 'winner';
        if (!mine) {
          const from = POINTS.flatMap((p, i) =>
            ballots.filter(b => picksOf(b.picks?.[id])[i] === title).map(b => `${b.person}\u00a0${p}`)
          );
          what.append(showEl('small', '', from.join(' · ')));
        }
        li.append(showEl('i', '', points), what);
        places.append(li);
      }
      const card = showEl('section', 'awards-preview-card');
      card.append(showEl('h4', '', name), places);
      cards.append(card);
    }
    if (cards.children.length) box.append(showEl('h3', '', group), cards);
  }
  const left = allCategories().filter(([id]) => mine?.skipped?.includes(id));
  if (left.length) box.append(showEl('p', '', 'Ausgelassen: ' + left.map(([, label]) => label).join(', ')));
}
function drawResults() {
  const box = $('awardsResults'),
    cats = allCategories();
  syncShowPick();
  if (!show || show.season !== seasonName()) {
    show = { season: seasonName(), at: 'poster', cat: nextCategory(-1) ?? 0, beat: 0, playing: false };
  }
  $('awardsShow').hidden = false;
  drawShow();
  const grid = $('awardsResultGrid');
  grid.replaceChildren();
  for (const r of awardsResults(shared.ballots, cats, shared.ties)) {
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
    r.ranked.forEach(([name, n]) => {
      const li = document.createElement('li');
      if (winnersOf(r).includes(name)) li.className = 'winner';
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
  drawBallots();
  box.hidden = false;
}
$('awardsShowNext').onclick = () => {
  if (show.at === 'poster') return goShow({ at: '', beat: 0, playing: true });
  if (show.at) return goShow({ at: 'poster', cat: nextCategory(-1) ?? 0, playing: false });
  if (!showState().finished) {
    show.playing = !show.playing;
    drawShow();
    return runShow();
  }
  stopSong();
  const cat = nextCategory(show.cat);
  goShow(cat === null ? { at: 'end' } : { cat, beat: 0 });
};
$('awardsShowSkip').onclick = () => goShow({ beat: show.beat + 1 });
$('awardsShowAll').onclick = () => goShow({ beat: showState().beats.length - 1 });
$('awardsShowPick').onchange = () => {
  stopSong();
  goShow({ at: '', cat: Number($('awardsShowPick').value), beat: 0, playing: true });
};
$('awardsShowFull').hidden = !document.fullscreenEnabled;
$('awardsShowFull').onclick = () =>
  (document.fullscreenElement ? document.exitFullscreen() : $('awardsShow').requestFullscreen()).catch(() => {});
document.addEventListener('fullscreenchange', () => {
  $('awardsShowFull').textContent = document.fullscreenElement ? 'Vollbild beenden' : 'Vollbild';
});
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
    if (seasonSelect.value === closingTab(hallTabs).gid) markSeasonDone('awards', closingQuarter());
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
  // votes for a show's title count for its song when it has only one (the helper fills them in)
  const songs = {};
  for (const [id, , kind] of allCategories())
    if (kind?.startsWith('theme:'))
      songs[id] = Object.fromEntries(
        [...nominees.values()].flatMap(t => {
          const song = onlySong(t, kind.slice(6));
          return song ? [[t, songName(song)]] : [];
        })
      );
  if (
    !(await askConfirm(
      'Jetzt auflösen? Alle sehen dann die Gewinner, und niemand kann mehr abstimmen.' +
        (missing.length ? '\n\nNoch nicht abgestimmt: ' + missing.join(', ') : '') +
        (themesState === 'ready' && infoReady
          ? ''
          : '\n\nDie Songs sind noch nicht geladen: Stimmen nur für den Serientitel zählen dann getrennt vom Song.'),
      'Auflösen'
    ))
  )
    return;
  awardsStatus.textContent = 'Wird aufgelöst…';
  try {
    await awardsCall('/awards/reveal', { season: seasonName(), songs });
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
  parkListen();
  stopSong();
  stopShow();
  ballotElement.replaceChildren();
  copyButton.disabled = true;
  $('awardsManual').hidden = true;
  shared = null;
  extraTitles = new Set();
  customCategories = [];
  showInfo = new Map();
  infoReady = infoWhole = false;
  ceddl = [];
  seasonCeddl = [];
  themes = new Map();
  themesAsked = new Set();
  themesState = 'loading';
  syncShowPick();
  const h1 = document.querySelector('header h1');
  if (h1) h1.textContent = tab?.yearTabs ? 'Jahres-Anime-Awards' : 'Seasonal Anime Awards';
  showLoading(awardsStatus, 'cards', tab?.yearTabs ? 'Lade Guckpläne des Jahres …' : 'Lade Guckplan …');
  try {
    let shows = [],
      rawPeople = [],
      missing = '';
    if (tab?.yearTabs?.length) {
      const results = await Promise.allSettled(
        tab.yearTabs.map(t => loadPlan(t, false, { skipCatalog: true, skipColors: true }))
      );
      const loaded = results.filter(r => r.status === 'fulfilled').map(r => r.value);
      const failed = tab.yearTabs.filter((t, i) => results[i].status === 'rejected').map(tabSeason);
      if (failed.length) missing = `Nicht geladen: ${failed.join(', ')}. Serien daraus können fehlen, bitte neu laden.`;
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
    sheetNames = new Map(shows.map(s => [s.english || s.romaji, [s.romaji, s.english].filter(Boolean)]));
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
    awardsStatus.textContent = missing;
    if (ID) await ID.ready;
    drawIdentity();
    renderBallot();
    drawShared();
    loadShared();
    // characters, genres and the Ceddl candidates fill in when they arrive; a whole year can take a minute or two
    const loading = [
      missing,
      'Genres, Fortsetzungen und Figuren werden geladen. Bis dahin steht überall alles zur Wahl.'
    ]
      .filter(Boolean)
      .join(' ');
    awardsStatus.textContent = loading;
    const useInfo = ({ info, extra, whole }) => {
      if (request !== seasonRequest) return;
      infoWhole = whole;
      showInfo = info;
      extraTitles = new Set([...extra.values()].sort((a, b) => a.localeCompare(b, 'de')));
      nominees = new Map([...titles, ...[...extraTitles].map(t => [norm(t), t])]);
    };
    const redraw = () => {
      drawListen();
      if (!revealed()) renderBallot();
      else {
        drawLists();
        if (show) drawShow(); // the covers are there now
      }
    };
    // what AniList didn't deliver is asked for again a minute later, by itself; the parts it did stay
    const askInfo = () =>
      loadShowInfo(tab?.yearTabs || [tab], first => {
        if (request !== seasonRequest) return;
        useInfo(first);
        afterPick(redraw);
      }).then(useInfo);
    const infoGap = () => {
      if (request !== seasonRequest || infoWhole) return;
      awardsStatus.textContent = [
        missing,
        showInfo.size
          ? 'AniList hat noch nicht alles geliefert: Filme, Serien außerhalb des Guckplans oder Figuren können fehlen. Neuer Versuch in einer Minute.'
          : 'AniList ist gerade nicht erreichbar: Titel außerhalb des Guckplans und Figuren fehlen. Neuer Versuch in einer Minute.'
      ]
        .filter(Boolean)
        .join(' ');
      retrySoon(awardsStatus, async () => {
        if (request !== seasonRequest) return;
        awardsStatus.textContent = loading;
        await askInfo().catch(() => {});
        if (request !== seasonRequest) return;
        if (awardsStatus.textContent === loading) awardsStatus.textContent = missing;
        fetchSongs(request);
        afterPick(redraw);
        infoGap();
      });
    };
    const info = askInfo().catch(async () => {
      spareCovers = new Map((await savedCovers()).flatMap(c => c.names.map(n => [norm(n), c.cover])));
    });
    const songs = Promise.allSettled([info, fetchSongs(request, true)]).then(
      () => request === seasonRequest && fetchSongs(request)
    );
    // the songs come after the shows; when they take long, the ballot doesn't wait for them
    const songsOrTime = info.catch(() => {}).then(() => Promise.race([songs, new Promise(r => setTimeout(r, 8000))]));
    Promise.allSettled([info, loadCeddl(request, tab?.yearTabs), loadMyScores(), songsOrTime]).then(() => {
      if (request !== seasonRequest) return;
      infoReady = true;
      if (awardsStatus.textContent === loading) awardsStatus.textContent = missing;
      drawCeddl();
      afterPick(redraw);
      infoGap();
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
    const rows = awardsResults(shared?.ballots, allCategories(), shared?.ties)
      .filter(r => r.ranked.length)
      .map(r => {
        const winner = winnersOf(r).join(' / ');
        return { label: r.label, winner, points: r.top, cover: winnerCover(winnersOf(r)[0]) };
      });
    if (rows.length) {
      awardsStatus.textContent = 'Bild wird erstellt …';
      try {
        const heading = (isYearly() ? 'Jahres-Awards · ' : 'Seasonal Anime Awards · ') + seasonName();
        awardsStatus.textContent =
          (await copyPicture(resultsPicture(rows, heading), heading)) === 'shown'
            ? ''
            : 'Ergebnis als Bild kopiert. Einfach in Discord einfügen (Strg+V).';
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
  let failed = 0;
  // F3: newest first, a year's awards right after the next year's first season (they are voted in January)
  const when = tab => (tab.yearTabs ? new Date(+tab.name.slice(-4) + 1, 0, 1).getTime() - 1 : tab.start || 0);
  const seasons = (
    await Promise.all(
      [...hallTabs]
        .sort((a, b) => when(b) - when(a))
        .map(async tab => {
          const season = tabSeason(tab);
          try {
            const s = await awardsCall('/awards?season=' + encodeURIComponent(season));
            return s.revealed
              ? [{ season, ballots: s.ballots || [], ties: s.ties, custom: s.customCategories || [] }]
              : [];
          } catch {
            failed++;
            return [];
          }
        })
    )
  ).flat();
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
  for (const { season, ballots, ties, custom } of seasons) {
    const section = document.createElement('section');
    section.className = 'awards-hall-season';
    const h = document.createElement('h3');
    h.textContent = season;
    section.append(h);
    const list = document.createElement('ul');
    for (const r of awardsResults(ballots, allCategories(custom, season), ties).filter(r => r.ranked.length)) {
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
  const options = withYears(tabs, season);
  const current = options.find(tab => tabSeason(tab) === season) || closingTab(tabs) || options[0];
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
