// Wartung › Zustand: whether the data, the background jobs (GitHub Actions) and the Cloudflare helpers are fine,
// judged by health-core.js. Everyone sees it; restarting a job needs the editor key (like Discord-Zustellung).
// On top only what someone has to do, then what comes by itself; every single check is under "Alles ansehen".
// The Plan checks quietly in the background at most every 3 hours; a problem shows as ⚠ next to Wartung in Mehr
// (and, for editors who can fix it, as a dot on the Mehr button). No pop-ups. Only reads, except the restart.
const SITE_HEALTH_KEY = 'health.v1',
  SITE_HEALTH_EVERY = 3 * 3600000;
let siteHealth = (() => {
  try {
    const h = JSON.parse(localStorage.getItem(SITE_HEALTH_KEY));
    return h && Array.isArray(h.items) ? h : null;
  } catch {
    return null;
  }
})();
let siteHealthBusy = null;
// the owner asks GitHub through the delays helper (its key, 5,000 calls an hour); a visitor directly (60 an hour)
const siteGithub = (url, init = {}) =>
  ownerHere()
    ? githubCall(url, init)
    : fetch(url, { headers: { Accept: 'application/vnd.github+json' }, cache: 'no-store' });
const siteHealthTimeout = (promise, ms = 10000) =>
  Promise.race([promise, new Promise((_, no) => setTimeout(() => no(new Error('Zeitüberschreitung')), ms))]);
async function siteJobRuns(file) {
  const res = await siteHealthTimeout(
    siteGithub(
      `${REPO_API}/actions/workflows/${file}/runs?branch=main&per_page=8&exclude_pull_requests=true&_=${Date.now()}`
    )
  );
  if (!res.ok)
    throw new Error(
      res.status === 403 || res.status === 429 ? 'GitHub-Abfragegrenze erreicht' : 'GitHub antwortet ' + res.status
    );
  return (await res.json()).workflow_runs || [];
}
// why a connection failed, in plain words (for "Verbindung testen" and the helpers' lines)
function connectionProblem(e, res) {
  if (navigator.onLine === false) return 'keine Internetverbindung';
  if (res)
    return (
      'antwortet mit Fehler ' +
      res.status +
      (res.status === 429 ? ' (zu viele Anfragen, gleich nochmal)' : res.status >= 500 ? ' (Störung beim Dienst)' : '')
    );
  if (/Zeitüberschreitung/.test(e?.message || '')) return 'Zeitüberschreitung nach 8 s';
  return 'keine Verbindung (Netzwerk, Werbeblocker oder Dienst nicht erreichbar)';
}
// one small question to a source: {ok:true} or {ok:false, detail}
async function probe(url, options = {}, judge = res => res.ok) {
  if (navigator.onLine === false) return { ok: false, offline: true, detail: 'keine Internetverbindung' };
  try {
    const res = await siteHealthTimeout(fetch(url, { cache: 'no-store', ...options }), 8000);
    return (await judge(res)) ? { ok: true } : { ok: false, detail: connectionProblem(null, res) };
  } catch (e) {
    return { ok: false, detail: connectionProblem(e) };
  }
}
// "reach": any answer counts (those helpers have no status address; no-cors only says whether they answer)
// the votes helper's /health also carries the PC run's last report (HealthCore.pcRunState)
let votesPcRun = null,
  votesLedgerCheck = null;
const probeHelper = helper =>
  helper.how === 'health'
    ? probe(helper.url, {}, async res => {
        const body = await res.json().catch(() => ({}));
        if (helper.id === 'helper:votes') {
          votesPcRun = body.pcRun || null;
          votesLedgerCheck = body.ledgerCheck || null;
        }
        return res.ok && body.ok;
      })
    : probe(helper.url, { mode: 'no-cors' }, () => true);
async function siteHelperResult(helper) {
  const r = await probeHelper(helper);
  return HealthCore.helperState(helper, r.ok ? 'ok' : r.offline ? 'offline' : 'error', r.detail);
}
const probeSheets = async () => {
  const { sheetsKey } = await config();
  return probe(
    `https://sheets.googleapis.com/v4/spreadsheets/${SHEET_ID}?fields=spreadsheetId&key=${encodeURIComponent(sheetsKey || '')}`
  );
};
const probeAniList = () =>
  probe('https://graphql.anilist.co', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ query: '{Media(id:1){id}}' })
  });
// what this browser loaded, and what it ran into (the notes above the week); this was "Datenstand" before
function siteSessionItems() {
  const notes = typeof dataNotes !== 'undefined' ? [...dataNotes] : [];
  const has = prefix => notes.some(([k]) => k.startsWith(prefix));
  const ago = t => HealthCore.ago(t);
  const sheet = has('missing ')
    ? {
        level: 'error',
        text: 'nicht geladen · Google Sheets antwortet nicht',
        why: 'Ohne den Guckplan fehlen Guck-Slots und Personen. Meist hilft es, in ein paar Minuten neu zu laden.'
      }
    : has('sheet ')
      ? {
          level: 'warn',
          text: 'gespeicherte Kopie · Google Sheets antwortet nicht',
          why: 'Du siehst den Stand vom letzten erfolgreichen Laden.'
        }
      : {
          level: 'ok',
          text:
            typeof dataStamps !== 'undefined' && dataStamps.has('sheet')
              ? 'aktuell · geladen ' + ago(dataStamps.get('sheet'))
              : 'aus diesem Browser, wird gerade geprüft'
        };
  let week = null;
  try {
    week = JSON.parse(localStorage.getItem('week:' + weekStart(weekOffset).getTime()) || 'null');
  } catch {}
  const anilist = notes.some(([k, t]) => k.startsWith('week:') && /LiveChart/.test(t))
    ? {
        level: 'warn',
        text: 'Ersatz von LiveChart · AniList antwortet nicht',
        why: 'Die Zeiten stimmen meist trotzdem; Folgennummern können fehlen.'
      }
    : has('week:')
      ? {
          level: 'warn',
          text: 'gespeicherte Kopie ' + ago(week?.time),
          why: 'AniList antwortet gerade nicht; du siehst den letzten geladenen Stand.'
        }
      : { level: 'ok', text: week?.time ? 'geladen ' + ago(week.time) : 'unbekannt' };
  const moves =
    typeof movesUpdated !== 'undefined' && movesUpdated ? 'zuletzt geändert ' + ago(movesUpdated) : 'unbekannt';
  return [
    { id: 'session:sheet', group: 'session', name: 'Guckplan (Google Sheet)', reload: true, test: 'sheets', ...sheet },
    {
      id: 'session:anilist',
      group: 'session',
      name: 'Sendetermine (AniList)',
      reload: true,
      test: 'anilist',
      ...anilist
    },
    { id: 'session:moves', group: 'session', name: 'Verschiebungen & Abwesenheiten', level: 'ok', text: moves }
  ];
}
// the next season's Guckplan tab in the Sheet ("Guckplan Winter 2027", also Aniplan or the English season name)
async function sheetPlanTab(seasonName) {
  const [season, year] = seasonName.split(' ');
  const words = { Winter: 'winter', Frühling: 'frühling|spring', Sommer: 'sommer|summer', Herbst: 'herbst|fall' }[
    season
  ];
  const wanted = new RegExp(`^(guckplan|aniplan)\\s+(${words})\\s+${year}$`, 'i');
  const html = await sheetIndex();
  return [...html.matchAll(/\{name: "([^"]+)", pageUrl: /g)].map(m => m[1].trim()).find(n => wanted.test(n)) || '';
}
async function checkSiteHealth() {
  if (siteHealthBusy) return siteHealthBusy;
  siteHealthBusy = (async () => {
    const now = Date.now();
    const getJson = (url, options) =>
      siteHealthTimeout(fetch(url, options))
        .then(r => (r.ok ? r.json() : null))
        .catch(() => null);
    const [jobs, files, helpers, chronicle, release, trailer] = await Promise.all([
      Promise.all(
        HealthCore.JOBS.map(job =>
          siteJobRuns(job.file).then(
            runs => HealthCore.jobState(job, runs, now),
            e => ({
              id: 'job:' + job.file,
              group: 'jobs',
              name: job.name,
              what: job.what,
              level: 'ok',
              text: 'nicht geprüft: ' + e.message,
              unchecked: true
            })
          )
        )
      ),
      Promise.all(
        [...new Set(HealthCore.DATA.map(d => d.file))].map(file =>
          fetch(file + '?_=' + Math.floor(now / 600000), { cache: 'no-cache' })
            .then(r => (r.ok ? r.json() : null))
            .catch(() => null)
            .then(json => [file, json])
        )
      ),
      Promise.all(HealthCore.HELPERS.map(siteHelperResult)),
      getJson(`chronicle/${HealthCore.nextSeasonKey(now)}.json?_=${Math.floor(now / 600000)}`, { cache: 'no-cache' }),
      getJson(`${REPO_API}/releases/tags/bot-latest`, {
        headers: { Accept: 'application/vnd.github+json' },
        cache: 'no-store'
      }),
      getJson(`trailer-watch.json?_=${Math.floor(now / 600000)}`, { cache: 'no-cache' })
    ]);
    const byFile = new Map(files);
    let plan = HealthCore.planState(chronicle, now, trailer);
    const season = HealthCore.seasonStart(now);
    if (season && chronicle?.plan?.source !== 'plan') {
      const tab = await sheetPlanTab(season.name).catch(() => '');
      if (tab)
        plan = {
          ...plan,
          level: 'warn',
          pending: false,
          text: '„' + tab + '“ ist im Sheet, im Plan aber erst nach dem nächsten Morgenlauf (morgen früh)',
          why: 'Plan, Tagespost und Bot sehen den neuen Guckplan erst, wenn der Morgenlauf ihn übernommen hat.',
          fix: '',
          takeover: true
        };
    }
    const data = HealthCore.DATA.map(d =>
      HealthCore.dataState(d, HealthCore.dataInput(d, byFile.get(d.file), byFile.get(d.also)), now)
    );
    siteHealth = {
      at: now,
      items: [
        ...data,
        plan,
        ...(season ? [HealthCore.trailerState(trailer, now)] : []),
        HealthCore.pcRunState(votesPcRun, byFile.get('streams-de.json')?.generated, now),
        ...jobs,
        ...helpers,
        HealthCore.ledgerCheckState(votesLedgerCheck, now),
        HealthCore.botState(release, now)
      ]
    };
    stash.set(SITE_HEALTH_KEY, JSON.stringify(siteHealth));
    updateMaintenanceAlert();
    return siteHealth;
  })().finally(() => {
    siteHealthBusy = null;
  });
  return siteHealthBusy;
}
function currentMaintenanceSig() {
  const items = [...(siteHealth?.items || []), ...siteSessionItems()];
  const ids = items
    .filter(i => i.level !== 'ok')
    .map(i => `${i.id}:${i.level}`)
    .sort();
  const delivery = typeof deliveries !== 'undefined' && deliveries?.attention && !$('deliveryButton').hidden;
  if (delivery) ids.push('delivery:warn');
  return ids.join('|');
}
// Discord-Zustellung and Link-Meldungen are under "Selten gebraucht" and come up while something is open there
function placeMaintenanceTools() {
  const reports = typeof repairReports !== 'undefined' ? repairReports.length : 0;
  const place = (id, open) => {
    const list = $(open ? 'maintenanceMain' : 'maintenanceRare');
    if ($(id).parentElement !== list) list.append($(id));
  };
  place('deliveryButton', typeof deliveries !== 'undefined' && !!deliveries?.attention);
  place('repairButton', reports > 0);
  $('repairHint').textContent = reports
    ? reports + (reports === 1 ? ' Meldung offen' : ' Meldungen offen')
    : 'Gemeldete Links prüfen';
}
// the ⚠ next to Wartung (also for a missed Discord post), and a dot on Mehr for editors, who can fix it
function updateMaintenanceAlert() {
  placeMaintenanceTools();
  const items = [...(siteHealth?.items || []), ...siteSessionItems()];
  const problem = items.some(i => i.level !== 'ok');
  const delivery = typeof deliveries !== 'undefined' && deliveries?.attention && !$('deliveryButton').hidden;
  const sig = currentMaintenanceSig();
  const cleared = !!sig && stash.get('miscAlertsCleared') === sig;
  $('maintenanceAlert').textContent = problem || delivery ? '⚠' : '';
  $('miscButton').closest('.misc-tools')?.classList.toggle('alerts-cleared', cleared);
  $('miscButton').classList.toggle(
    'has-alert',
    !cleared &&
      !!ownerHere() &&
      (items.some(i => i.level === 'error' || (i.level === 'warn' && i.restart)) || !!delivery)
  );
  if (typeof syncMiscNotifications === 'function') syncMiscNotifications();
}
// the last month before a season: these on top, in this order, under the names they have there
const SEASON_STEPS = [
  ['season:trailer', 'Trailer watch'],
  ['data:season-wo', 'Deutsche Anbieter (nächste Season)'],
  ['plan:next', 'Guckplan-Tab'],
  ['pc:run', 'PC-Lauf (Deutschland)']
];
const SITE_HEALTH_GROUPS = [
  ['session', 'In diesem Browser'],
  ['data', 'Daten'],
  ['jobs', 'Hintergrund-Jobs (GitHub)'],
  ['helpers', 'Helfer (Cloudflare)']
];
function healthActions(i) {
  const list = [
    i.level !== 'ok' && (i.test || i.group === 'helpers' || i.group === 'jobs' || i.group === 'data')
      ? `<button type="button" class="pill" data-health-test="${esc(i.id)}">${i.group === 'jobs' || i.group === 'data' ? 'Nochmal prüfen' : 'Verbindung testen'}</button>`
      : '',
    i.reload ? html`<button type="button" class="pill" data-health-reload="${i.id}">Neu laden</button>` : '',
    i.restart && ownerHere()
      ? html`<button type="button" class="pill primary" data-health-restart="${i.id}">Nochmal starten</button>`
      : '',
    i.takeover && ownerHere()
      ? html`<button type="button" class="pill primary" data-health-takeover="${i.id}">Jetzt übernehmen</button>`
      : '',
    i.url && (i.level !== 'ok' || i.wait)
      ? `<a href="${safeUrl(i.url)}" target="_blank" rel="noopener">Protokoll</a>`
      : ''
  ]
    .filter(Boolean)
    .join('');
  return list ? `<span class="health-actions">${list}</span>` : '';
}
// what needs someone: what it is, what it means, the one step, its buttons
const siteHealthTodo = i =>
  `<li class="health-todo"><b>${esc(i.title || i.name + ': ' + i.text)}</b>` +
  (i.why || i.what ? `<span>${esc(i.why || 'Betrifft: ' + i.what)}</span>` : '') +
  (i.fix ? `<span>${esc(i.fix)}</span>` : '') +
  (i.restart && !ownerHere() ? '<span>Neu starten kann nur Ryo.</span>' : '') +
  (i.takeover && !ownerHere() ? '<span>Sofort übernehmen kann nur Ryo.</span>' : '') +
  healthActions(i) +
  '</li>';
// one line of "Alles ansehen"; what needs someone has its buttons above already
function siteHealthRow(i) {
  const icon = i.level === 'error' ? '✕' : i.level === 'warn' ? '⚠' : i.pending ? '○' : '✓';
  return (
    `<li class="health-item is-${i.level}"><span class="health-icon" aria-hidden="true">${icon}</span><span class="health-text"><b>${esc(i.name)}</b>` +
    `<span>${esc(i.text)}</span></span>${i.level === 'ok' ? healthActions(i) : ''}</li>`
  );
}
function drawSiteHealth(note = '') {
  const box = $('healthStatus');
  if (!box) return;
  const items = [...siteSessionItems(), ...(siteHealth?.items || [])];
  const season = siteHealth && HealthCore.seasonStart(siteHealth.at);
  const steps = season
    ? SEASON_STEPS.map(([id, name]) => {
        const i = items.find(x => x.id === id);
        return i && { ...i, name };
      }).filter(Boolean)
    : [];
  const rest = items.filter(i => !steps.some(s => s.id === i.id));
  const bad = items.filter(i => i.level !== 'ok'),
    waits = items.filter(i => i.wait);
  const done = steps.filter(i => i.level === 'ok' && !i.pending).length;
  const overall = HealthCore.worst(items);
  // "für dich" only for the owner: the others can't fix most of it
  const summary = HealthCore.summary(items).replace('für dich', ownerHere() ? 'für dich' : 'offen');
  const open = !!box.querySelector('.health-more')?.open;
  box.className = 'health-status is-' + overall;
  box.innerHTML =
    `<div class="health-head"><b>${overall === 'ok' ? '✓' : '⚠'} ${esc(siteHealth ? summary : 'Noch nicht geprüft')}</b>` +
    `<small>${siteHealth ? 'geprüft ' + esc(HealthCore.ago(siteHealth.at)) : ''}</small><button type="button" class="pill" id="healthRecheck">Neu prüfen</button></div>` +
    (note ? html`<p class="health-note" role="status">${note}</p>` : '') +
    (bad.length ? `<ul class="health-list">${bad.map(siteHealthTodo).join('')}</ul>` : '') +
    waits
      .map(
        i => `<p class="health-wait"><span aria-hidden="true">○</span><span>Kommt von selbst: ${esc(i.wait)}</span></p>`
      )
      .join('') +
    `<details class="health-more"${open ? ' open' : ''}><summary>Alles ansehen</summary>` +
    (steps.length
      ? `<h4 class="health-season">Season-Start ${esc(season.name)} <small>· ${done} von ${steps.length} erledigt · Start im ${season.month}</small></h4>` +
        `<ul class="health-list">${steps.map(siteHealthRow).join('')}</ul>`
      : '') +
    SITE_HEALTH_GROUPS.map(([g, title]) => {
      const list = rest.filter(i => i.group === g);
      return list.length ? `<h4>${title}</h4><ul class="health-list">${list.map(siteHealthRow).join('')}</ul>` : '';
    }).join('') +
    '</details>';
}
async function recheckSiteHealth(note = '') {
  $('healthStatus').classList.add('is-busy');
  try {
    await checkSiteHealth();
    drawSiteHealth(note);
  } catch (e) {
    drawSiteHealth('Prüfen hat nicht geklappt: ' + e.message);
  } finally {
    $('healthStatus').classList.remove('is-busy');
  }
}
// one restart, like the daily post's retry: look again first, so two people can't start it twice
async function restartSiteJob(id, button) {
  const job = HealthCore.JOBS.find(j => 'job:' + j.file === id);
  if (!job || !ownerHere()) return;
  button.disabled = true;
  try {
    const runs = await siteJobRuns(job.file);
    const state = HealthCore.jobState(job, runs);
    const recent = runs.some(
      r => r.event === 'workflow_dispatch' && Date.now() - Date.parse(r.created_at) < 2 * 3600000
    );
    if (!state.restart || (state.restart.kind === 'dispatch' && recent)) {
      await recheckSiteHealth('Schon erledigt oder schon neu gestartet.');
      return;
    }
    const res =
      state.restart.kind === 'rerun'
        ? await githubCall(`${REPO_API}/actions/runs/${state.restart.run}/rerun`, { method: 'POST' })
        : await githubCall(`${REPO_API}/actions/workflows/${job.file}/dispatches`, {
            method: 'POST',
            body: JSON.stringify({ ref: 'main' })
          });
    if (!res.ok) throw new Error(actionsError(res.status));
    await recheckSiteHealth(job.name + ' wurde gestartet. Das dauert ein paar Minuten; danach „Neu prüfen“.');
  } catch (e) {
    drawSiteHealth(failText(e, job.name + ' nicht gestartet'));
  }
}
async function takeOverPlan(button) {
  const job = HealthCore.JOBS.find(j => j.file === 'morning.yml');
  if (!job || !ownerHere()) return;
  button.disabled = true;
  try {
    const runs = await siteJobRuns(job.file);
    const busy = runs.some(
      r =>
        r.status !== 'completed' ||
        (r.event === 'workflow_dispatch' && Date.now() - Date.parse(r.created_at) < 2 * 3600000)
    );
    if (busy) {
      await recheckSiteHealth('Der Morgenlauf läuft schon oder wurde eben gestartet; danach „Neu prüfen“.');
      return;
    }
    const res = await githubCall(`${REPO_API}/actions/workflows/${job.file}/dispatches`, {
      method: 'POST',
      body: JSON.stringify({ ref: 'main' })
    });
    if (!res.ok) throw new Error(actionsError(res.status));
    drawSiteHealth('Der Morgenlauf wurde gestartet. Das dauert ein paar Minuten; danach „Neu prüfen“.');
  } catch (e) {
    drawSiteHealth(failText(e, 'Morgenlauf nicht gestartet'));
  }
}
// "Verbindung testen": only this source again, and say in plain words what happened
async function retestItem(id, button) {
  button.disabled = true;
  button.textContent = 'Prüfe …';
  const replace = item => {
    if (siteHealth) siteHealth.items = siteHealth.items.map(i => (i.id === id ? item : i));
    stash.set(SITE_HEALTH_KEY, JSON.stringify(siteHealth));
  };
  let note;
  try {
    if (id === 'session:sheet' || id === 'session:anilist') {
      const r = await (id === 'session:sheet' ? probeSheets() : probeAniList());
      const name = id === 'session:sheet' ? 'Google Sheets' : 'AniList';
      note = r.ok ? name + ' antwortet wieder. „Neu laden“ holt die aktuellen Daten.' : name + ': ' + r.detail + '.';
    } else if (id.startsWith('helper:')) {
      const helper = HealthCore.HELPERS.find(h => h.id === id),
        item = await siteHelperResult(helper);
      replace(item);
      note = helper.name + (item.level === 'ok' ? ' antwortet wieder.' : ': ' + item.text + '.');
    } else if (id.startsWith('job:')) {
      const job = HealthCore.JOBS.find(j => 'job:' + j.file === id),
        item = HealthCore.jobState(job, await siteJobRuns(job.file));
      replace(item);
      note = job.name + ': ' + item.text + (item.level === 'ok' ? '. Alles wieder gut.' : '.');
    } else if (id.startsWith('data:')) {
      const entry = HealthCore.DATA.find(d => d.id === id),
        res = await fetch(entry.file + '?_=' + Date.now(), { cache: 'no-store' });
      const json = res.ok ? await res.json() : null,
        also =
          entry.also &&
          (await fetch(entry.also + '?_=' + Date.now(), { cache: 'no-store' })
            .then(r => (r.ok ? r.json() : null))
            .catch(() => null));
      const item = HealthCore.dataState(entry, res.ok ? HealthCore.dataInput(entry, json, also) : undefined);
      replace(item);
      note = entry.name + ': ' + item.text + (item.level === 'ok' ? '. Wieder aktuell.' : '.');
    } else {
      await checkSiteHealth();
      note = 'Neu geprüft.';
    } // plan:next, bot:update: cheap, so the whole check
  } catch (e) {
    note = 'Test nicht möglich: ' + connectionProblem(e) + '.';
  }
  updateMaintenanceAlert();
  drawSiteHealth(note);
}
$('maintenanceDlg').addEventListener('click', e => {
  if (e.target.closest('#healthRecheck')) {
    e.preventDefault();
    recheckSiteHealth();
    return;
  }
  const test = e.target.closest('[data-health-test]');
  if (test) {
    e.preventDefault();
    retestItem(test.dataset.healthTest, test);
    return;
  }
  const reload = e.target.closest('[data-health-reload]');
  if (reload) {
    e.preventDefault();
    $('maintenanceDlg').close();
    const id = reload.dataset.healthReload || '';
    if (typeof forceRefreshSchedule === 'function')
      forceRefreshSchedule(id === 'session:sheet' ? 'sheet' : id === 'session:anilist' ? 'anilist' : 'all');
    else load(true);
    return;
  }
  const takeover = e.target.closest('[data-health-takeover]');
  if (takeover) {
    e.preventDefault();
    takeOverPlan(takeover);
    return;
  }
  const restart = e.target.closest('[data-health-restart]');
  if (restart) {
    e.preventDefault();
    restartSiteJob(restart.dataset.healthRestart, restart);
  }
});
$('maintenanceButton').addEventListener('click', () => {
  drawSiteHealth();
  if (ownerHere()) loadRepairQueue();
  // older than 10 minutes: look again while the dialog is open
  if (!siteHealth || Date.now() - siteHealth.at > 10 * 60000) recheckSiteHealth();
});
// the link in the logs channel's message (tools/health-check.mjs)
if (location.hash === '#wartung') {
  history.replaceState(null, '', location.pathname + location.search);
  setTimeout(() => $('maintenanceButton').click());
}
// the quiet background check: only for the owner (ownerHere()), so normal visitors don't fire 11 unauthenticated
// GitHub API requests per session; anyone opening Wartung › Zustand still checks on demand above.
updateMaintenanceAlert();
setTimeout(() => {
  if (ownerHere() && (!siteHealth || Date.now() - siteHealth.at > SITE_HEALTH_EVERY)) checkSiteHealth().catch(() => {});
}, 15000);
// (and the marker follows what this browser ran into while loading)
setInterval(() => {
  if (!document.hidden) updateMaintenanceAlert();
}, 60000);
setInterval(() => {
  if (
    ownerHere() &&
    document.visibilityState === 'visible' &&
    (!siteHealth || Date.now() - siteHealth.at > SITE_HEALTH_EVERY)
  )
    checkSiteHealth().catch(() => {});
}, 30 * 60000);
