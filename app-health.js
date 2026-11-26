// Wartung › Zustand: whether the data, the background jobs (GitHub Actions) and the Cloudflare helpers are fine,
// judged by health-core.js. Everyone sees it; restarting a job needs the editor key (like Discord-Zustellung).
// The Plan checks quietly in the background at most every 3 hours; a problem shows as ⚠ next to Wartung in Mehr
// (and, for editors who can fix it, as a dot on the Mehr button). No pop-ups. Only reads, except the restart.
const SITE_HEALTH_KEY = 'health.v1', SITE_HEALTH_EVERY = 3 * 3600000;
let siteHealth = (() => { try { const h = JSON.parse(localStorage.getItem(SITE_HEALTH_KEY)); return h && Array.isArray(h.items) ? h : null; } catch { return null; } })();
let siteHealthBusy = null;
const siteHealthHeaders = () => ({ Accept: 'application/vnd.github+json', ...(movesKey && { Authorization: `Bearer ${movesKey}` }) });
const siteHealthTimeout = (promise, ms = 10000) => Promise.race([promise, new Promise((_, no) => setTimeout(() => no(new Error('Zeitüberschreitung')), ms))]);
async function siteJobRuns(file) {
  const res = await siteHealthTimeout(fetch(`${REPO_API}/actions/workflows/${file}/runs?per_page=8&exclude_pull_requests=true&_=${Date.now()}`, { headers: siteHealthHeaders(), cache: 'no-store' }));
  if (!res.ok) throw new Error(res.status === 403 || res.status === 429 ? 'GitHub-Abfragegrenze erreicht' : 'GitHub antwortet ' + res.status);
  return (await res.json()).workflow_runs || [];
}
async function siteHelperResult(helper) {
  if (navigator.onLine === false) return 'offline';
  try {
    // "reach": any answer counts (the helper has no status address; no-cors only says whether it answers)
    const res = await siteHealthTimeout(fetch(helper.url, helper.how === 'health' ? { cache: 'no-store' } : { mode: 'no-cors', cache: 'no-store' }), 8000);
    if (helper.how !== 'health') return 'ok';
    return res.ok && (await res.json().catch(() => ({}))).ok ? 'ok' : 'error';
  } catch { return 'error'; }
}
// problems this browser itself ran into while loading (the notes the Plan shows above the week)
function siteSessionItems() {
  const notes = typeof dataNotes !== 'undefined' ? [...dataNotes] : [];
  const items = [];
  if (notes.some(([k]) => k.startsWith('missing '))) items.push({ id: 'session:sheet', group: 'session', name: 'Guckplan (Google Sheet)', level: 'error', text: 'nicht geladen · Google Sheets antwortet nicht', why: 'Ohne den Guckplan fehlen Guck-Slots und Personen. Meist hilft es, in ein paar Minuten neu zu laden.', reload: true });
  else if (notes.some(([k]) => k.startsWith('sheet '))) items.push({ id: 'session:sheet', group: 'session', name: 'Guckplan (Google Sheet)', level: 'warn', text: 'gespeicherte Kopie · Google Sheets antwortet nicht', why: 'Du siehst den Stand vom letzten erfolgreichen Laden.', reload: true });
  if (notes.some(([k, t]) => k.startsWith('week:') && /LiveChart/.test(t))) items.push({ id: 'session:anilist', group: 'session', name: 'Sendetermine (AniList)', level: 'warn', text: 'Ersatz von LiveChart · AniList antwortet nicht', why: 'Die Zeiten stimmen meist trotzdem; Folgennummern können fehlen.', reload: true });
  return items;
}
async function checkSiteHealth() {
  if (siteHealthBusy) return siteHealthBusy;
  siteHealthBusy = (async () => {
    const now = Date.now();
    const [jobs, files, helpers] = await Promise.all([
      Promise.all(HealthCore.JOBS.map(job => siteJobRuns(job.file).then(runs => HealthCore.jobState(job, runs, now),
        e => ({ id: 'job:' + job.file, group: 'jobs', name: job.name, what: job.what, level: 'ok', text: 'nicht geprüft: ' + e.message, unchecked: true })))),
      Promise.all([...new Set(HealthCore.DATA.map(d => d.file))].map(file => fetch(file + '?_=' + Math.floor(now / 600000), { cache: 'no-cache' }).then(r => r.ok ? r.json() : null).catch(() => null).then(json => [file, json]))),
      Promise.all(HealthCore.HELPERS.map(h => siteHelperResult(h).then(result => HealthCore.helperState(h, result)))),
    ]);
    const byFile = new Map(files);
    const data = HealthCore.DATA.map(d => HealthCore.dataState(d, byFile.get(d.file)?.[d.field], now));
    siteHealth = { at: now, items: [...data, ...jobs, ...helpers] };
    try { localStorage.setItem(SITE_HEALTH_KEY, JSON.stringify(siteHealth)); } catch {}
    updateMaintenanceAlert();
    return siteHealth;
  })().finally(() => { siteHealthBusy = null; });
  return siteHealthBusy;
}
// the ⚠ next to Wartung (also for a missed Discord post), and a dot on Mehr for editors, who can fix it
function updateMaintenanceAlert() {
  const items = [...(siteHealth?.items || []), ...siteSessionItems()];
  const problem = items.some(i => i.level !== 'ok');
  const delivery = typeof deliveries !== 'undefined' && deliveries?.attention && !$('deliveryButton').hidden;
  $('maintenanceAlert').textContent = problem || delivery ? '⚠' : '';
  $('miscButton').classList.toggle('has-alert', !!movesKey && (items.some(i => i.level === 'error' || (i.level === 'warn' && i.restart)) || !!delivery));
}
const SITE_HEALTH_GROUPS = [['session', 'In diesem Browser'], ['data', 'Daten'], ['jobs', 'Hintergrund-Jobs (GitHub)'], ['helpers', 'Helfer (Cloudflare)']];
function siteHealthRow(i) {
  const icon = i.level === 'error' ? '✕' : i.level === 'warn' ? '⚠' : '✓';
  const actions = [
    i.reload ? `<button type="button" class="pill" data-health-reload>Neu laden</button>` : '',
    i.restart && movesKey ? `<button type="button" class="pill primary" data-health-restart="${esc(i.id)}">Nochmal starten</button>` : '',
    i.url && i.level !== 'ok' ? `<a href="${safeUrl(i.url)}" target="_blank" rel="noopener">Protokoll</a>` : '',
  ].filter(Boolean).join('');
  return `<li class="health-item is-${i.level}"><span class="health-icon" aria-hidden="true">${icon}</span><span class="health-text"><b>${esc(i.name)}</b>`
    + `<span>${esc(i.text)}</span>${i.level !== 'ok' && (i.why || i.what) ? `<small>${esc(i.why || 'Betrifft: ' + i.what)}</small>` : ''}`
    + `${i.restart && !movesKey && i.level !== 'ok' ? '<small>Neu starten kann, wer den Bearbeitungszugang hat.</small>' : ''}</span>`
    + (actions ? `<span class="health-actions">${actions}</span>` : '') + '</li>';
}
function drawSiteHealth(note = '') {
  const box = $('healthStatus');
  if (!box) return;
  const items = [...siteSessionItems(), ...(siteHealth?.items || [])];
  const bad = items.filter(i => i.level !== 'ok'), good = items.filter(i => i.level === 'ok');
  const overall = HealthCore.worst(items);
  box.className = 'health-status is-' + overall;
  box.innerHTML = `<div class="health-head"><b>${overall === 'ok' ? '✓' : '⚠'} ${esc(siteHealth ? HealthCore.summary(items) : 'Noch nicht geprüft')}</b>`
    + `<small>${siteHealth ? 'geprüft ' + esc(HealthCore.ago(siteHealth.at)) : ''}</small><button type="button" class="pill" id="healthRecheck">Neu prüfen</button></div>`
    + (note ? `<p class="health-note" role="status">${esc(note)}</p>` : '')
    + (bad.length ? `<ul class="health-list">${bad.map(siteHealthRow).join('')}</ul>` : '')
    + (good.length ? `<details class="health-more"><summary>${good.length} ${good.length === 1 ? 'Punkt' : 'Punkte'} in Ordnung</summary>`
      + SITE_HEALTH_GROUPS.map(([g, title]) => { const list = good.filter(i => i.group === g); return list.length ? `<h4>${title}</h4><ul class="health-list">${list.map(siteHealthRow).join('')}</ul>` : ''; }).join('') + '</details>' : '');
}
async function recheckSiteHealth(note = '') {
  $('healthStatus').classList.add('is-busy');
  try { await checkSiteHealth(); drawSiteHealth(note); }
  catch (e) { drawSiteHealth('Prüfen hat nicht geklappt: ' + e.message); }
  finally { $('healthStatus').classList.remove('is-busy'); }
}
// one restart, like the daily post's retry: look again first, so two people can't start it twice
async function restartSiteJob(id, button) {
  const job = HealthCore.JOBS.find(j => 'job:' + j.file === id);
  if (!job || !movesKey) return;
  button.disabled = true;
  try {
    const runs = await siteJobRuns(job.file);
    const state = HealthCore.jobState(job, runs);
    const recent = runs.some(r => r.event === 'workflow_dispatch' && Date.now() - Date.parse(r.created_at) < 2 * 3600000);
    if (!state.restart || (state.restart.kind === 'dispatch' && recent)) { await recheckSiteHealth('Schon erledigt oder schon neu gestartet.'); return; }
    const res = state.restart.kind === 'rerun'
      ? await fetch(`${REPO_API}/actions/runs/${state.restart.run}/rerun`, { method: 'POST', headers: siteHealthHeaders() })
      : await fetch(`${REPO_API}/actions/workflows/${job.file}/dispatches`, { method: 'POST', headers: { ...siteHealthHeaders(), 'Content-Type': 'application/json' }, body: JSON.stringify({ ref: 'main' }) });
    if (!res.ok) throw new Error(actionsError(res.status));
    await recheckSiteHealth(job.name + ' wurde gestartet. Das dauert ein paar Minuten; danach „Neu prüfen“.');
  } catch (e) { drawSiteHealth(failText(e, job.name + ' nicht gestartet')); }
}
$('maintenanceDlg').addEventListener('click', e => {
  if (e.target.closest('#healthRecheck')) { e.preventDefault(); recheckSiteHealth(); return; }
  if (e.target.closest('[data-health-reload]')) { e.preventDefault(); $('maintenanceDlg').close(); load(true); return; }
  const restart = e.target.closest('[data-health-restart]');
  if (restart) { e.preventDefault(); restartSiteJob(restart.dataset.healthRestart, restart); }
});
$('maintenanceButton').addEventListener('click', () => {
  drawSiteHealth();
  // older than 10 minutes: look again while the dialog is open
  if (!siteHealth || Date.now() - siteHealth.at > 10 * 60000) recheckSiteHealth();
});
// the quiet background check: shortly after the page is ready, then at most every 3 hours
updateMaintenanceAlert();
setTimeout(() => { if (!siteHealth || Date.now() - siteHealth.at > SITE_HEALTH_EVERY) checkSiteHealth().catch(() => {}); }, 15000);
// (and the marker follows what this browser ran into while loading)
setInterval(updateMaintenanceAlert, 60000);
setInterval(() => { if (document.visibilityState === 'visible' && (!siteHealth || Date.now() - siteHealth.at > SITE_HEALTH_EVERY)) checkSiteHealth().catch(() => {}); }, 30 * 60000);
