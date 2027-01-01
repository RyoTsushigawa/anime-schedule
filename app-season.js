// Main page, part 1b: the season's turn in the Zeitplan (Startet bald, the Season-Preview call, the season-end
// line and the offer to put the new season's Guckplan on your list). Loaded right after app.js, same global scope.
// N83 Startet bald: in the last weeks of a season, next season's premieres that got "Ja" in the Season Preview
// (the Sheet's own tab for that season, e.g. "Winter 2027", with its Startdatum), for the shown week and the one after
const SOON_SEASONS = ['Winter', 'Frühling', 'Sommer', 'Herbst'];
let soonData = null;
// the next season starts on the 1st of January, April, July or October; from 14 days before, voting is due
function previewCall(now = new Date()) {
  const start = new Date(now.getFullYear(), (Math.floor(now.getMonth() / 3) + 1) * 3, 1);
  const days = Math.ceil((start - now) / 864e5);
  // A1: gone once this browser has voted on every show of that list (season-preview.js notes it)
  if (days < 1 || days > 14 || stash.get('previewDone') === seasonQuarter(now)) return '';
  return `<a class="pill preview-call" href="season-preview.html" title="Trailer ansehen und abstimmen, welche Serien wir schauen">Season Preview ${esc(nextSeasonName(now))} · ${days === 1 ? 'morgen' : `noch ${days} Tage`}</a>`;
}
// S7: from the season's last 3 days, what this browser has not done yet: the Jar closes with the season, its Awards
// a week later. The banner above the week shows them and links to the first.
function openDeadlines(now = new Date()) {
  const day = 86400000,
    closing = closingQuarter(now),
    [y, q] = closing.split('-').map(Number),
    end = Date.UTC(y, q * 3, 1),
    soon = seasonQuarter(new Date(now.getTime() + 3 * day)) !== closing;
  return [
    ['jar', 'Jar versiegeln', 'season-club.html', end - day, soon && seasonQuarter(now) === closing],
    ['awards', 'Awards abstimmen', 'awards.html', end + AFTER_SEASON_MS - day, soon]
  ].filter(([what, , , , due]) => due && stash.get(what + 'Done') !== closing);
}
// the last two weeks of a season and the week its Awards stay open: what belongs to its end, in one quiet line (no countdown)
function seasonEndLine(now = new Date()) {
  const of = new Date(now - AFTER_SEASON_MS);
  const end = new Date(of.getFullYear(), (Math.floor(of.getMonth() / 3) + 1) * 3, 1);
  if ((end - now) / 864e5 > 14) return '';
  const name = `${SOON_SEASONS[Math.floor(of.getMonth() / 3)]} ${of.getFullYear()}`;
  // the banner right above already leads to the Awards
  const awards = openDeadlines(now)[0]?.[0] === 'awards' ? '' : '<a href="awards.html">Awards abstimmen</a> · ';
  return `<p class="season-end">Season-Ende ${esc(name)} · ${awards}<a href="wrapped.html">Wrapped</a> · <a href="troddl.html">Troddl-Reviews</a></p>`;
}
async function loadStartingSoon() {
  const name = nextSeasonName();
  const gid = (await sheetTabs()).all.get(name);
  if (!gid) return { name, shows: [] };
  const [csv, catalog] = await Promise.all([
    sheetCsvOrBackup(gid),
    fetch('seasons.json', { cache: 'no-cache' })
      .then(r => r.json())
      .catch(() => ({}))
  ]);
  const rows = parseCsv(csv).map(r => r.map(c => c.trim()));
  // covers from seasons.json (the weekly LiveChart job), by romaji or English title
  const [season, year] = name.split(' ');
  const covers = new Map(
    (
      catalog.seasons?.[
        `${{ Winter: 'winter', Frühling: 'spring', Sommer: 'summer', Herbst: 'fall' }[season]}-${year}`
      ] || []
    ).flatMap(e => (e.cover ? [e.romaji, e.english].filter(Boolean).map(t => [norm(t), e.cover]) : []))
  );
  const h = rows.findIndex(r => r.includes('Anime Titel'));
  if (h < 0) return { name, shows: [] };
  const cols = rows[h],
    title = cols.indexOf('Anime Titel'),
    english = cols.indexOf('Eng Anime Titel'),
    startCol = cols.indexOf('Startdatum');
  const reserved = new Set([
    'Anime Titel',
    'Eng Anime Titel',
    'Wo',
    'Tag',
    'Uhrzeit',
    'Startdatum',
    'Sort',
    'Slot',
    'Genre',
    'Studio',
    'Staffel',
    'Episode',
    'Folgen'
  ]);
  const voters = cols.map((n, i) => [n, i]).filter(([n, i]) => i > cols.indexOf('Uhrzeit') && n && !reserved.has(n));
  const shows = rows.slice(h + 1).flatMap(r => {
    const m = (r[startCol] || '').match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})$/);
    const yes = voters.filter(([, i]) => /^ja,?$/i.test(r[i] || '')).map(([n]) => n);
    return r[title] && m && yes.length
      ? [
          {
            title: r[english] || r[title],
            cover: covers.get(norm(r[title])) || covers.get(norm(r[english] || '')) || '',
            date: `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`,
            yes
          }
        ]
      : [];
  });
  return { name, shows };
}
// A new season's Guckplan: once per season, offer to put the person's Ja and Allein shows that are not on their
// list yet onto it as "Geplant" (AniList or MyAnimeList). From a month before the start to two weeks after it.
let planOffer = null;
async function loadPlanOffer() {
  const person = accountPerson();
  if (!person) return null;
  const now = Date.now();
  for (const key of new Set([HealthCore.nextSeasonKey(now), HealthCore.nextSeasonKey(now - 92 * 864e5)])) {
    if (stash.get('planOffer:' + key)) continue;
    const season = await fetch(`chronicle/${key}.json`, { cache: 'no-cache' })
      .then(r => (r.ok ? r.json() : null))
      .catch(() => null);
    const start = Date.parse(season?.start || '');
    if (season?.plan?.source !== 'plan' || !(start - now < 31 * 864e5 && now - start < 14 * 864e5)) continue;
    const col = season.plan.people.indexOf(person);
    if (col < 0) return null;
    const catalog = await fetch('seasons.json', { cache: 'no-cache' })
      .then(r => r.json())
      .catch(() => ({}));
    const malIds = new Map(
      (catalog.seasons?.[key] || []).flatMap(e => {
        const id = Number(String(e.mal || '').match(/anime\/(\d+)/)?.[1]);
        return id ? [e.romaji, e.english].filter(Boolean).map(t => [norm(t), id]) : [];
      })
    );
    const wanted = [
      ...new Set(
        season.plan.shows
          .filter(s => ['yes', 'alone'].includes(s.m?.[col]))
          .map(s => malIds.get(norm(s.title)) || malIds.get(norm(s.alt || '')))
          .filter(Boolean)
      )
    ];
    if (!wanted.length) return null;
    let missing;
    if (auth.provider === 'mal') {
      const listed = new Set((await MAL.list(auth)).entries.map(e => e.media.idMal));
      missing = wanted.filter(id => !listed.has(id)).map(id => -id);
    } else {
      const found = [];
      for (let i = 0; i < wanted.length; i += 50)
        found.push(
          ...(
            await anilistAsMe(
              'query ($ids: [Int]) { Page(perPage: 50) { media(idMal_in: $ids, type: ANIME) { id mediaListEntry { status } } } }',
              { ids: wanted.slice(i, i + 50) }
            )
          ).Page.media
        );
      missing = found.filter(m => !m.mediaListEntry).map(m => m.id);
    }
    return missing.length ? { key, account: auth, missing } : null;
  }
  return null;
}
async function drawPlanOffer() {
  if (view !== 'week' || !auth?.token) return;
  if (planOffer?.account !== auth) planOffer = { account: auth, data: loadPlanOffer().catch(() => null) };
  const data = await planOffer.data;
  if (!data || data.account !== auth || stash.get('planOffer:' + data.key) || view !== 'week' || $('planOffer')) return;
  const n = data.missing.length;
  $('list').insertAdjacentHTML(
    'afterbegin',
    `<div class="notice" id="planOffer">Neue Season: ${n} ${n === 1 ? 'Serie' : 'Serien'} aus deinem Guckplan ${n === 1 ? 'steht' : 'stehen'} noch nicht auf deiner ${auth.provider === 'mal' ? 'MyAnimeList' : 'AniList'}. <button type="button" class="pill" data-plan-offer="save">Als „Geplant“ eintragen</button><button type="button" class="pill" data-plan-offer="later">Nicht jetzt</button></div>`
  );
}
document.addEventListener('click', async e => {
  const button = e.target.closest('[data-plan-offer]');
  const data = button && (await planOffer?.data);
  if (!data) return;
  const done = () => {
    stash.set('planOffer:' + data.key, '1');
    $('planOffer')?.remove();
  };
  if (button.dataset.planOffer === 'later') return done();
  for (const b of $('planOffer').querySelectorAll('button')) b.disabled = true;
  let saved = 0;
  try {
    for (const id of data.missing) {
      if (data.account.provider === 'mal') await MAL.save(data.account, id, { status: 'PLANNING' });
      else
        await anilistAsMe(
          'mutation ($id: Int) { SaveMediaListEntry(mediaId: $id, status: PLANNING) { id } }',
          { id },
          data.account
        );
      saved++;
    }
    done();
    notice(`${saved} ${saved === 1 ? 'Serie' : 'Serien'} als „Geplant“ eingetragen.`);
  } catch (err) {
    data.missing = data.missing.slice(saved);
    for (const b of $('planOffer')?.querySelectorAll('button') || []) b.disabled = false;
    notice(failText(err, saved ? `${saved} eingetragen, dann ging es nicht weiter` : 'Nicht eingetragen'));
  }
});
// Shows that joined the running season after its start and aren't in its Guckplan (dropped ones count as decided):
// one line each in the week's overview chip (render), for those who can edit, until added or waved off in this browser
let lateCatalog = null;
async function loadLateShows() {
  lateCatalog = {};
  lateCatalog = await fetch('seasons.json', { cache: 'no-cache' })
    .then(r => r.json())
    .catch(() => ({}));
  if (lastWeekRender && lateLines(lastWeekRender[2]).length) safeLoad(true);
}
function lateLines(plans) {
  if (!canMove()) return [];
  if (!lateCatalog) loadLateShows();
  const plan = plans.get(tabFor(tabs, watchEvening())?.gid);
  if (!plan) return [];
  return NotifyCore.lateShows(lateCatalog)
    .filter(
      x =>
        !stash.get('late:' + x.livechartId) &&
        !plan.shows.some(s => titleMatches([s.romaji, s.english], [x.romaji, x.english].filter(Boolean)))
    )
    .map(
      x =>
        `<div>Neu in dieser Season: <b>${esc(x.english || x.romaji)}</b> · ${esc(NotifyCore.lateText(x))} <button type="button" class="pill" data-late-add="${esc(x.romaji || x.english)}">Einplanen</button><button type="button" class="pill" data-late-skip="${esc(x.livechartId)}">Nicht für uns</button></div>`
    );
}
$('list').addEventListener('click', e => {
  const button = e.target.closest('[data-late-add], [data-late-skip]');
  if (!button) return;
  if (button.dataset.lateSkip) {
    stash.set('late:' + button.dataset.lateSkip, '1');
    safeLoad(true);
    return;
  }
  addShowOpen();
  $('addShowQuery').value = button.dataset.lateAdd;
  $('addShowQuery').oninput();
});
async function drawStartingSoon(start) {
  document.getElementById('startingSoon')?.remove();
  if (view !== 'week') return;
  const from = isoDay(start),
    to = isoDay(new Date(start.getFullYear(), start.getMonth(), start.getDate() + 13));
  try {
    soonData ??= loadStartingSoon();
  } catch {
    return;
  }
  let data;
  try {
    data = await soonData;
  } catch {
    soonData = null;
    return;
  }
  const soon = data.shows
    .filter(s => s.date >= from && s.date <= to)
    .sort((a, b) => a.date.localeCompare(b.date) || b.yes.length - a.yes.length);
  if (!soon.length || view !== 'week' || document.getElementById('startingSoon')) return;
  // the whole box folds too (folded at first, the choice kept per season), so it doesn't crowd the top of the week
  const box = document.createElement('details');
  box.id = 'startingSoon';
  box.open = stash.get('soonOpen:' + data.name) === '1';
  box.addEventListener('toggle', () => stash.set('soonOpen:' + data.name, box.open ? '1' : '0'));
  box.className = 'season-matches starting-soon';
  // a new season can bring 60 premieres: one line per day, each opened on its own (folded at first), most Ja first
  const days = [...new Set(soon.map(s => s.date))];
  box.innerHTML = `<summary><h3>Startet bald · ${esc(data.name)} · ${soon.length} ${soon.length === 1 ? 'Serie' : 'Serien'}<i class="fold" aria-hidden="true"></i></h3></summary>${days
    .map(d => {
      const list = soon.filter(s => s.date === d);
      return `<details class="soon-day"><summary><span class="soon-date">${esc(shortDayDate(new Date(d + 'T12:00:00')))}</span> · ${list.length} ${list.length === 1 ? 'Serie' : 'Serien'}</summary><div class="soon-pieces">${list
        .map(
          s =>
            `<span class="soon-piece" title="${esc(s.yes.join(', '))}">${esc(s.title)} <em>${s.yes.length}× Ja</em></span>`
        )
        .join('')}</div></details>`;
    })
    .join('')}`;
  $('list').querySelector('.weekline')?.after(box);
}
