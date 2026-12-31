// Main page, part 10b: list transfer and MyAnimeList sync, views and modes, the welcome, installing the app and
// Wartung. Loads right after app-start.js and shares its scope.
// N59 Transfer-Assistent, preview first: AniList and MyAnimeList entries matched by MAL ID; nothing is written
const TRANSFER_QUERY = `query ($user: String) { MediaListCollection(userName: $user, type: ANIME) { lists { entries {
  status progress score media { id idMal episodes siteUrl title { english romaji } } } } } }`;
const STATUS_DE = {
  CURRENT: 'Schaue ich',
  REPEATING: 'Wiederholt',
  COMPLETED: 'Abgeschlossen',
  PAUSED: 'Pausiert',
  DROPPED: 'Gedroppt',
  PLANNING: 'Geplant'
};
function transferPreview(aniEntries, malEntries) {
  const title = m => m.title?.english || m.title?.romaji || 'MAL ' + m.idMal;
  const mal = new Map(malEntries.filter(e => e.media?.idMal).map(e => [e.media.idMal, e]));
  const onlyAni = [],
    noMalId = [],
    differ = [],
    seen = new Set();
  for (const e of aniEntries) {
    if (!e.media?.idMal) {
      noMalId.push({
        title: title(e.media),
        url: e.media.siteUrl,
        text: `${STATUS_DE[e.status] || e.status} · Folge ${e.progress || 0}`
      });
      continue;
    }
    const other = mal.get(e.media.idMal);
    seen.add(e.media.idMal);
    // copy: what "Auf MyAnimeList übernehmen" writes (AniList's status and episode)
    const copy = { idMal: e.media.idMal, status: e.status, progress: e.progress || 0 };
    if (!other) {
      onlyAni.push({
        title: title(e.media),
        url: e.media.siteUrl,
        text: `${STATUS_DE[e.status] || e.status} · Folge ${e.progress || 0}`,
        copy
      });
      continue;
    }
    if (other.status !== e.status || (other.progress || 0) !== (e.progress || 0))
      differ.push({
        title: title(e.media),
        url: e.media.siteUrl,
        text: `AniList: ${STATUS_DE[e.status] || e.status}, Folge ${e.progress || 0} · MAL: ${STATUS_DE[other.status] || other.status}, Folge ${other.progress || 0}`,
        copy
      });
  }
  const onlyMal = malEntries
    .filter(e => e.media?.idMal && !seen.has(e.media.idMal))
    .map(e => ({
      title: title(e.media),
      url: 'https://myanimelist.net/anime/' + e.media.idMal,
      text: `${STATUS_DE[e.status] || e.status} · Folge ${e.progress || 0}`
    }));
  const by = (a, b) => a.title.localeCompare(b.title);
  return [
    ['Unterschiedlich', differ],
    ['Nur auf AniList', onlyAni],
    ['Nur auf MyAnimeList', onlyMal],
    ['Auf AniList ohne MyAnimeList-ID', noMalId]
  ].map(([name, items]) => ({ name, items: items.sort(by) }));
}
let transferItems = [],
  transferMal = null;
async function drawTransfer(note = '') {
  const mal = auth?.provider === 'mal' ? auth : accounts.find(a => a.provider === 'mal');
  const user = $('transferAniUser').value.trim();
  $('transferList').innerHTML = '';
  transferItems = [];
  transferMal = null;
  drawTransferCopy();
  if (!mal?.token) {
    $('transferIntro').textContent = 'Zum Übernehmen bitte MyAnimeList im Kontomenü verbinden.';
    return;
  }
  if (!/^[-\w]{1,50}$/.test(user)) {
    $('transferIntro').textContent = 'Bitte einen gültigen AniList-Benutzernamen eingeben.';
    return;
  }
  $('transferIntro').textContent = `Vergleiche ${user} (AniList, öffentlich) mit ${mal.name} (MyAnimeList) …`;
  $('transferLoad').disabled = true;
  try {
    const [aniEntries, malResult] = await Promise.all([
      anilist(TRANSFER_QUERY, { user }, undefined).then(d => {
        if (!Array.isArray(d?.MediaListCollection?.lists))
          throw new Error('AniList-Liste ist nicht öffentlich lesbar oder nicht vorhanden.');
        return d.MediaListCollection.lists.flatMap(l => l.entries);
      }),
      MAL.list(mal, true)
    ]);
    transferMal = mal;
    // A successful public read establishes a remembered source preference, not login authority.
    if (AccountLinks.associate('mal', mal.name, 'anilist', user)) {
      // Other pages sharing common.js can now use the same association.
    }
    const groups = transferPreview(aniEntries, malResult.entries),
      found = groups.reduce((n, g) => n + g.items.length, 0);
    $('transferIntro').textContent =
      (note ? note + ' ' : '') +
      (found
        ? `${aniEntries.length} Einträge auf AniList, ${malResult.entries.length} auf MyAnimeList. Angehakte Einträge kannst du unten sofort auf MyAnimeList übernehmen. Danach überträgt die Seite deine AniList automatisch auf MyAnimeList; an AniList selbst ändert sie nichts.`
        : 'Beide Listen stimmen überein ✓');
    // N59: a tick per entry that can be copied (AniList's status and episode go to MyAnimeList), and one per section for all
    const row = i => {
      const n = i.copy ? transferItems.push(i) - 1 : -1;
      return `<li>${n >= 0 ? `<input type="checkbox" class="transfer-pick" data-copy="${n}" aria-label="${esc(i.title)} übernehmen">` : ''}<a href="${safeUrl(i.url)}" target="_blank" rel="noopener"><b>${esc(i.title)}</b></a><span>${esc(i.text)}</span></li>`;
    };
    $('transferList').innerHTML = groups
      .filter(g => g.items.length)
      .map(g => {
        const rows = g.items.slice(0, 60).map(row).join(''),
          copyable = g.items.some(i => i.copy);
        return `<section><h3>${copyable ? '<input type="checkbox" class="transfer-all" aria-label="Alle in diesem Abschnitt auswählen">' : ''}${esc(g.name)} <span>${g.items.length}</span></h3><ul class="data-list">${rows}${g.items.length > 60 ? `<li class="muted">… und ${g.items.length - 60} weitere</li>` : ''}</ul></section>`;
      })
      .join('');
    drawTransferCopy();
  } catch (e) {
    $('transferIntro').textContent = `Die Listen konnten nicht verglichen werden: ${e.message}`;
  } finally {
    $('transferLoad').disabled = false;
  }
}
function drawTransferCopy() {
  const n = $('transferList').querySelectorAll('.transfer-pick:checked').length;
  $('transferCopy').hidden = !transferItems.length;
  $('transferCopy').disabled = !n;
  $('transferCopy').textContent = n ? `${n} auf MyAnimeList übernehmen` : 'Auf MyAnimeList übernehmen';
}
$('transferList').addEventListener('change', e => {
  if (e.target.classList.contains('transfer-all'))
    e.target
      .closest('section')
      .querySelectorAll('.transfer-pick')
      .forEach(c => {
        c.checked = e.target.checked;
      });
  drawTransferCopy();
});
// writes AniList's status and episode to MyAnimeList, one entry at a time; the result goes to the Sync-Verlauf too
$('transferCopy').onclick = async () => {
  const picks = [...$('transferList').querySelectorAll('.transfer-pick:checked')]
    .map(c => transferItems[+c.dataset.copy])
    .filter(Boolean);
  if (!picks.length || !transferMal) return;
  if (
    !(await askConfirm(
      `${picks.length} ${picks.length === 1 ? 'Eintrag' : 'Einträge'} auf MyAnimeList (${transferMal.name}) mit Status und Folge von AniList überschreiben?`,
      'Überschreiben'
    ))
  )
    return;
  const button = $('transferCopy');
  button.disabled = true;
  let done = 0;
  const failed = [];
  for (const item of picks) {
    $('transferIntro').textContent = `Übernehme ${done + failed.length + 1} von ${picks.length}: ${item.title} …`;
    try {
      await MAL.save(transferMal, -item.copy.idMal, { status: item.copy.status, progress: item.copy.progress });
      done++;
      logSync({
        title: item.title,
        account: 'MyAnimeList ' + transferMal.name,
        ok: true,
        to: item.copy.progress,
        status: item.copy.status,
        note: 'Von AniList übernommen'
      });
    } catch (e) {
      failed.push(item.title + ' (' + e.message + ')');
      logSync({
        title: item.title,
        account: 'MyAnimeList ' + transferMal.name,
        ok: false,
        error: e.message,
        note: 'Von AniList übernehmen'
      });
    }
  }
  await drawTransfer(`${done} übernommen${failed.length ? ', nicht geklappt: ' + failed.join(', ') : ''}.`);
};
$('transferLoad').onclick = () => drawTransfer();
$('transferAniUser').onkeydown = e => {
  if (e.key === 'Enter') drawTransfer();
};
$('transferButton').onclick = () => {
  showSettings(false);
  const ani = accounts.find(a => (a.provider || 'anilist') === 'anilist');
  const mal = auth?.provider === 'mal' ? auth : accounts.find(a => a.provider === 'mal');
  $('transferAniUser').value = (mal && AccountLinks.get('mal', mal.name)?.name) || ani?.name || mal?.name || '';
  $('transferDlg').showModal();
  drawTransfer();
};

/* Full list reconciliation: this never calls remove/delete and never lowers progress.
 * Existing nonzero scores are left untouched; conflicting statuses are not overwritten
 * unless the account with more watched episodes has a clear state to carry forward.
 */
const FULL_SYNC_LAST = 'fullListSyncLast:v1';
let fullSyncRunning = false;
function linkedSyncAccounts() {
  const ani = accounts.filter(a => (a.provider || 'anilist') === 'anilist' && a.token && a.name);
  const mal = accounts.filter(a => a.provider === 'mal' && a.token && a.name);
  if (ani.length !== 1 || mal.length !== 1) return null;
  const linked = AccountLinks.get('mal', mal[0].name);
  let confirmed = linked?.provider === 'anilist' && linked.name.toLowerCase() === ani[0].name.toLowerCase();
  if (!confirmed) {
    // Owner-maintained group associations can establish a pair without comparing manually.
    // MaRyo represents two different people, so only exact username matches are safe there.
    confirmed = Object.entries(profileList || {}).some(([person, list]) => {
      if (!Array.isArray(list)) return false;
      const has = (provider, name) =>
        list.some(a => a.provider === provider && String(a.name || '').toLowerCase() === name.toLowerCase());
      return (
        (person !== 'MaRyo' || ani[0].name.toLowerCase() === mal[0].name.toLowerCase()) &&
        has('anilist', ani[0].name) &&
        has('mal', mal[0].name)
      );
    });
    if (confirmed) AccountLinks.associate('mal', mal[0].name, 'anilist', ani[0].name);
  }
  if (!confirmed) return null;
  return { ani: ani[0], mal: mal[0], key: accountKey(ani[0]).toLowerCase() + '|' + accountKey(mal[0]).toLowerCase() };
}
function fullSyncMessage(message) {
  const status = $('fullSyncStatus');
  if (status) status.textContent = message;
}
function syncMergedStatus(source, target) {
  // On a brand-new entry copy the source status. Existing statuses should
  // change only when the progress owner is unambiguous, or both are completed.
  if (!target) return source.status || 'PLANNING';
  if (!source || source.status === target.status) return null;
  if ((source.progress || 0) > (target.progress || 0) && source.status === 'COMPLETED') return 'COMPLETED';
  if (source.status === 'COMPLETED' && target.status === 'PLANNING') return 'COMPLETED';
  if (source.status === 'CURRENT' && target.status === 'PLANNING' && (source.progress || 0) > 0) return 'CURRENT';
  return null;
}
async function reconcileListPair({ ani, mal, key }) {
  if (fullSyncRunning || bulkSaving || pendingChanges.size) return;
  fullSyncRunning = true;
  bulkSaving = true;
  syncSavingButtons();
  $('fullSyncButton').disabled = true;
  let changed = 0,
    failed = 0,
    total = 0;
  try {
    fullSyncMessage('Lade beide Listen und vergleiche die Einträge …');
    const [aniResult, malResult] = await Promise.all([
      anilist(TRANSFER_QUERY, { user: ani.name }, ani.token),
      MAL.list(mal, true)
    ]);
    const aniEntries = aniResult?.MediaListCollection?.lists?.flatMap(l => l.entries || []);
    if (!Array.isArray(aniEntries) || !Array.isArray(malResult?.entries) || malResult.stale)
      throw new Error('Eine Liste konnte nicht aktuell und vollständig gelesen werden.');
    const aById = new Map(),
      mById = new Map();
    for (const e of aniEntries) if (e.media?.idMal > 0 && e.media?.id > 0) aById.set(e.media.idMal, e);
    for (const e of malResult.entries) if (e.media?.idMal > 0) mById.set(e.media.idMal, e);
    const ids = [...new Set([...aById.keys(), ...mById.keys()])];
    total = ids.length;
    for (const id of ids) {
      if (!accounts.includes(ani) || !accounts.includes(mal) || !ani.token || !mal.token)
        throw new Error('Ein verbundenes Konto wurde während des Abgleichs entfernt.');
      const a = aById.get(id),
        m = mById.get(id);
      const tasks = [];
      // One way only: AniList is the list people keep; MyAnimeList follows it. Nothing is ever written to AniList here,
      // never deleted, never lowered, and a rewatch on AniList doesn't touch MyAnimeList's completed count.
      if (a && a.status !== 'REPEATING') {
        const goal = a.progress || 0;
        if (!m || (m.progress || 0) < goal) {
          const vars = { progress: goal };
          const nextStatus = syncMergedStatus(a, m);
          if (nextStatus) vars.status = nextStatus;
          if (!m && a.score > 0) {
            try {
              vars.score = await convertSyncScore(a.score, ani, mal);
            } catch {}
          }
          tasks.push([mal, -id, vars, a, 'MAL']);
        } else if (m) {
          const nextStatus = syncMergedStatus(a, m);
          if (nextStatus) tasks.push([mal, -id, { status: nextStatus }, a, 'MAL']);
        }
      }
      for (const [target, mediaId, vars, source, label] of tasks) {
        try {
          await saveForAccount(target, mediaId, vars, false);
          invalidateAccount(target);
          changed++;
          logSync({
            title: source.media?.title?.english || source.media?.title?.romaji || String(id),
            account: label + ' ' + target.name,
            ok: true,
            to: vars.progress,
            status: vars.status,
            note: 'Vollabgleich ohne Löschen'
          });
        } catch (error) {
          failed++;
          logSync({
            title: source.media?.title?.english || source.media?.title?.romaji || String(id),
            account: label + ' ' + target.name,
            ok: false,
            error: error.message,
            note: 'Vollabgleich'
          });
        }
      }
      if ((changed + failed) % 10 === 0)
        fullSyncMessage(`Abgleich läuft: ${changed} aktualisiert, ${failed} fehlgeschlagen …`);
    }
    if (!failed) stash.set(FULL_SYNC_LAST, JSON.stringify({ key, at: Date.now() }));
    fullSyncMessage(
      `MyAnimeList ist auf dem Stand von AniList: ${changed} Aktualisierungen, ${failed} Fehler. AniList bleibt unverändert, nichts gelöscht.`
    );
    if (auth === ani || auth === mal) {
      myProgress.clear();
      knownEntries.clear();
      await loadMe().catch(() => {});
      if (view !== 'week') loadCatchup(true).catch(() => {});
    }
  } catch (error) {
    fullSyncMessage('Abgleich nicht abgeschlossen: ' + error.message);
  } finally {
    fullSyncRunning = false;
    bulkSaving = false;
    syncSavingButtons();
    $('fullSyncButton').disabled = false;
  }
}
$('fullSyncButton').onclick = () => {
  const pair = linkedSyncAccounts();
  if (!pair) {
    fullSyncMessage(
      'Verbinde je ein AniList- und MAL-Konto und verknüpfe sie einmal über „AniList ↔ MAL vergleichen“.'
    );
    return;
  }
  reconcileListPair(pair);
};
$('healthButton').onclick = () => {
  showSettings(false);
  $('healthDlg').showModal();
  drawHealth();
};
$('syncButton').onclick = () => {
  showSettings(false);
  drawSyncHistory();
  $('syncDlg').showModal();
};
$('syncClear').onclick = () => {
  stash.drop(SYNC_LOG);
  drawSyncHistory();
};
$('syncPlanRetry').onclick = () => {
  const records = recoverablePlanDrops();
  if (!records.length || pendingChanges.size || bulkSaving || undoing) return;
  $('syncDlg').close();
  offerSyncRetry(undoSteps.at(-1), records);
  $('noticeRetry').click();
};
function drawEpisodeCrosswalk() {
  const show = $('episodeCrosswalkShow').value;
  const input = $('episodeCrosswalkNumber');
  const result = $('episodeCrosswalkResults');
  const episode = input.valueAsNumber;
  const fromPlan = $('episodeCrosswalkFrom').value === 'plan';
  const aniList = fromPlan ? episode + lagOf(show) : episode;
  const plan = fromPlan ? episode : episode - lagOf(show);
  const rows = !show
    ? ['Keine bestätigte Nummernabweichung geladen.']
    : !Number.isSafeInteger(episode) || !input.validity.valid
      ? ['Gib eine ganze Folgennummer ab 1 ein.']
      : [
          aniList > 0 ? 'AniList: Folge ' + aniList : 'AniList: Keine Zuordnung für diese Folge',
          plan > 0 ? 'Guckplan: Folge ' + plan : 'Guckplan: Keine Zuordnung für diese Folge',
          'MyAnimeList: Nummerierung nicht bestätigt',
          'Streamingdienste: Staffel- und Folgennummern nicht bestätigt'
        ];
  result.replaceChildren(...rows.map(text => Object.assign(document.createElement('li'), { textContent: text })));
}
$('episodeCrosswalkButton').onclick = () => {
  showSettings(false);
  const select = $('episodeCrosswalkShow'),
    input = $('episodeCrosswalkNumber');
  const options = Object.entries(streamsDe?.release || {})
    .filter(([id, entry]) => Number.isSafeInteger(entry.lag) && entry.lag !== 0 && streamsDe.status?.[id]?.titles?.[0])
    .map(([id]) => new Option(streamsDe.status[id].titles[0], id));
  select.replaceChildren(...options);
  select.disabled = input.disabled = $('episodeCrosswalkFrom').disabled = !options.length;
  drawEpisodeCrosswalk();
  $('episodeCrosswalkDlg').showModal();
};
$('episodeCrosswalkShow').onchange = drawEpisodeCrosswalk;
$('episodeCrosswalkNumber').oninput = drawEpisodeCrosswalk;
$('episodeCrosswalkFrom').onchange = drawEpisodeCrosswalk;
if ($('miscNotesButton')) $('miscNotesButton').onclick = () => showNotes(PATCH_NOTES);
setTimeout(newNotes, 1200);
config().then(c => {
  const url =
    typeof c.feedbackUrl === 'string' &&
    /^https:\/\/(discord\.com|discord\.gg|ptb\.discord\.com|canary\.discord\.com)\//.test(c.feedbackUrl)
      ? c.feedbackUrl
      : '';
  $('feedbackLink').hidden = !url;
  if (url) $('feedbackLink').href = url;
});
function setMode(next) {
  mode = next;
  document.body.classList.toggle('solo', mode === 'solo');
  document.body.classList.toggle('group', mode === 'group');
  $('modeSolo').setAttribute('aria-pressed', mode === 'solo');
  $('modeGroup').setAttribute('aria-pressed', mode === 'group');
  stash.set('mode', mode);
}
setMode(mode);
function listView() {
  return view === 'catchup' || view === 'pace';
}
let jumpSearch = '';
function setView(next) {
  if (next !== 'week') syncListToSolo();
  if (next === 'week' && jumpSearch) {
    if ($('search').value === jumpSearch) {
      $('search').value = '';
      openSearch(false);
      searchedWeek = false;
    }
    jumpSearch = '';
  }
  view = next;
  applyViewDensity();
  // an address that names a view follows it, so coming back to this page (back button, links from other pages) opens the
  // view you left instead of the one the page was first opened with
  try {
    const params = new URLSearchParams(location.search);
    if (params.has('view') && params.get('view') !== next) {
      params.set('view', next);
      history.replaceState(history.state, '', location.pathname + '?' + params + location.hash);
    }
  } catch {}
  document.body.classList.toggle('catchup', listView());
  document.body.classList.toggle('pace', view === 'pace');
  document.body.classList.toggle('rating-view', view === 'score');
  $('viewWeek').setAttribute('aria-pressed', view === 'week');
  $('viewCatchup').setAttribute('aria-pressed', view === 'catchup');
  $('viewPace').setAttribute('aria-pressed', view === 'pace');
  $('viewScore').setAttribute('aria-pressed', view === 'score');
  stash.set('view', view);
  if (view === 'week') refreshPaceNav();
}
setView(view);
// each view keeps its place: back from Catch-up, the Zeitplan is where you left it (and the other way round)
const viewPlaces = {};
function switchView(next) {
  if (next !== view) {
    viewPlaces[view] = scrollY;
    resumeY = viewPlaces[next] ?? null;
  }
  setView(next);
  enter = { y: 4 };
  load();
}
$('viewWeek').onclick = () => switchView('week');
$('viewCatchup').onclick = () => switchView('catchup');
$('viewPace').onclick = () => switchView('pace');
let singleEpisodes = stash.get('singleEpisodes') === '1';
function setSingleEpisodes(on) {
  singleEpisodes = on;
  $('perShow').setAttribute('aria-pressed', String(!on));
  $('perEpisode').setAttribute('aria-pressed', String(on));
  stash.set('singleEpisodes', on ? '1' : '0');
}
setSingleEpisodes(singleEpisodes);
$('perShow').onclick = () => {
  setSingleEpisodes(false);
  load(true);
};
$('perEpisode').onclick = () => {
  setSingleEpisodes(true);
  load(true);
};
$('anilistUser').onchange = () => {
  friendList.value = '';
  stash.set('anilistUser', $('anilistUser').value.trim());
  load();
};
friendList.onchange = e => {
  if (e) guestPickedList = !!friendList.value;
  refreshPaceNav();
  selecting = false;
  catchupTargets = [];
  $('markAllStart').hidden = true;
  $('list').innerHTML = '';
  load();
};
$('list').addEventListener('click', event => {
  if (!event.target.closest('[data-own-list]')) return;
  friendList.value = '';
  friendList.onchange();
  friendList.focus();
});
$('modeSolo').onclick = () => {
  setMode('solo');
  redraw();
};
$('modeGroup').onclick = () => {
  setMode('group');
  redraw();
};
// an empty day the group does have shows on: one click shows those people's shows too (in the group view)
$('list').addEventListener('click', e => {
  const reveal = e.target.closest('[data-reveal-group]');
  if (!reveal) return;
  for (const name of reveal.dataset.revealGroup.split(',').filter(Boolean)) selectedPeople.add(name);
  if (mode === 'solo') selectedPeople.add(soloPerson);
  stash.set('people', JSON.stringify([...selectedPeople]));
  document
    .querySelectorAll('.chip[data-name]')
    .forEach(b => b.setAttribute('aria-pressed', selectedPeople.has(b.dataset.name)));
  updateGroupButton();
  if (mode === 'solo') $('modeGroup').click();
  else redraw();
});
// "Gesehene ausblenden" emptied a whole day: say so there, with a way to show them again
function markAllSeen() {
  if (!globalThis.document?.documentElement) return; // the page is gone (tests)
  for (const day of document.querySelectorAll('#list .day[data-date]')) {
    const rows = [...day.querySelectorAll('.row')],
      seen = rows.length > 0 && rows.every(r => r.querySelector('.watch.done'));
    day.classList.toggle('all-seen', seen);
    if (seen && !day.querySelector('.day-all-seen'))
      day
        .querySelector('h2')
        ?.insertAdjacentHTML(
          'afterend',
          '<p class="day-all-seen">Alles gesehen. <button type="button" class="pill" data-show-watched>Gesehene zeigen</button></p>'
        );
  }
}
new MutationObserver(markAllSeen).observe($('list'), { childList: true });
markAllSeen();
$('list').addEventListener('click', e => {
  if (e.target.closest('[data-show-watched]')) {
    $('hideWatched').checked = false;
    $('hideWatched').dispatchEvent(new Event('change'));
  }
});
// U: a short label, so switching to Gruppe doesn't push the week onto a new line; the names are in the tooltip
function updateGroupButton() {
  const names = [...selectedPeople];
  const all = localPlanPeople.length && localPlanPeople.every(p => selectedPeople.has(p));
  $('groupButton').textContent = !names.length
    ? 'Leute wählen'
    : all
      ? 'Alle'
      : names.length === 1
        ? names[0]
        : `${names.length} Leute`;
  $('groupButton').title = names.length ? names.join(', ') : '';
}
updateGroupButton();
function showPeople(open) {
  showMenu('people', 'groupButton', open);
}
$('groupButton').onclick = () => showPeople($('people').hidden);
document.addEventListener('click', e => {
  if (!e.target.closest('.picker')) showPeople(false);
});
document.addEventListener('keydown', e => {
  if (e.key !== 'Escape' || e.defaultPrevented || document.querySelector('dialog[open]')) return;
  for (const [menu, button] of [
    ['miscMenu', 'miscButton'],
    ['settingsMenu', 'settingsButton'],
    ['accountMenu', 'accountButton'],
    ['people', 'groupButton']
  ]) {
    if ($(menu).hidden) continue;
    e.preventDefault();
    showMenu(menu, button, false);
    $(button).focus();
    break;
  }
});
$('soloPerson').onchange = () => {
  soloPerson = $('soloPerson').value;
  syncListToSolo();
  refreshPaceNav();
  guest = false;
  stash.drop('guest');
  document.body.classList.remove('guest');
  colorSolo();
  stash.set('soloPerson', soloPerson);
  redraw();
};
function colorSolo() {
  const select = $('soloPerson');
  select.style.cssText = personStyle(select.value);
  for (const o of select.options)
    o.style.cssText = personStyle(o.value)
      .replace('--person:', 'background-color:')
      .replace(';--person-text:', ';color:');
  applyAccent();
}
function fillPeople(people) {
  localPlanPeople = people.slice();
  if (guest) for (const p of people) selectedPeople.add(p);
  updateLocalListOptions();
  const select = $('soloPerson');
  if ([...select.options].map(o => o.value).join() !== people.join()) {
    select.replaceChildren(...people.map(p => new Option(p, p)));
    if (!people.includes(soloPerson) && people.length)
      soloPerson = people.includes(DEFAULT_PERSON) ? DEFAULT_PERSON : people[0];
    select.value = soloPerson;
  }
  colorSolo();
  syncListToSolo();
  const box = $('people');
  const chips = () => [...box.querySelectorAll('[data-name]')];
  if (
    chips()
      .map(b => b.dataset.name)
      .join() === people.join()
  ) {
    for (const b of chips()) b.style.cssText = personStyle(b.dataset.name);
    return;
  }
  const all = document.createElement('button');
  all.className = 'chip';
  all.textContent = 'Alle';
  all.setAttribute('aria-label', 'Alle Personen auswählen');
  const saveSelection = () => {
    for (const b of chips()) b.setAttribute('aria-pressed', selectedPeople.has(b.dataset.name));
    all.setAttribute(
      'aria-pressed',
      people.every(name => selectedPeople.has(name))
    );
    stash.set('people', JSON.stringify([...selectedPeople]));
    updateGroupButton();
    redraw();
  };
  all.setAttribute(
    'aria-pressed',
    people.every(name => selectedPeople.has(name))
  );
  all.onclick = () => {
    selectedPeople.clear();
    for (const name of people) selectedPeople.add(name);
    saveSelection();
  };
  box.replaceChildren(
    all,
    ...people.map(name => {
      const b = document.createElement('button');
      b.className = 'chip';
      b.dataset.name = name;
      b.textContent = name;
      b.style.cssText = personStyle(name);
      b.setAttribute('aria-pressed', selectedPeople.has(name));
      b.onclick = () => {
        selectedPeople.has(name) ? selectedPeople.delete(name) : selectedPeople.add(name);
        saveSelection();
      };
      return b;
    })
  );
}
let helpReturnFocus = null;
function openHelp(atShortcuts = false) {
  helpReturnFocus = atShortcuts ? document.activeElement : $('settingsButton');
  showSettings(false);
  showMenu('accountMenu', 'accountButton', false);
  showPeople(false);
  $('helpDialog').showModal();
  $('helpDialog').scrollTop = 0;
  if (atShortcuts) $('helpKeys').scrollIntoView?.({ block: 'start' });
}
$('helpButton').onclick = () => openHelp();
$('headerHelp').onclick = () => openHelp();
// First visit: three short steps instead of everything at once. Not for people who used the site before,
// and not for the automatic runs (the daily Discord post, the site check). The help can show it again.
function fillWelcomeNames() {
  const names = [...$('soloPerson').options].map(o => o.value).filter(Boolean);
  // a first visitor picks their own name: nobody starts out as the default person by accident
  let chosen = '';
  try {
    chosen = localStorage.getItem('soloPerson') || '';
  } catch {}
  const pick = $('welcomePerson').value || (names.includes(chosen) ? chosen : '');
  const placeholder = new Option('Bitte wählen …', '');
  placeholder.disabled = true;
  $('welcomePerson').replaceChildren(placeholder, ...names.map(n => new Option(n, n)));
  $('welcomePerson').value = names.includes(pick) ? pick : '';
  $('welcomePerson').closest('li').hidden = !names.length;
  welcomeReady();
}
function welcomeReady() {
  const waiting = !$('welcomePerson').closest('li').hidden && !$('welcomePerson').value;
  $('welcomeDone').disabled = waiting;
  $('welcomeDone').title = waiting ? 'Erst deinen Namen wählen' : '';
}
// the names come with the Guckplan, which can arrive after the welcome opened
new MutationObserver(() => {
  if ($('welcomeDlg').open) fillWelcomeNames();
}).observe($('soloPerson'), { childList: true });
function openWelcome() {
  fillWelcomeNames();
  $('welcomeDlg').showModal();
}
$('welcomePerson').onchange = () => {
  welcomeReady();
  if (!$('welcomePerson').value) return;
  $('soloPerson').value = $('welcomePerson').value;
  $('soloPerson').onchange();
  if (mode !== 'solo') setMode('solo');
};
$('welcomeDlg').addEventListener('close', () => {
  stash.set('welcomeSeen', '1');
});
$('helpWelcome').onclick = () => {
  $('helpDialog').close();
  openWelcome();
};
$('welcomeDone').onclick = e => {
  e.preventDefault();
  $('welcomeDlg').close();
};
// "Nur ansehen": not in the list (or just looking): the whole group, as before a name was picked
$('welcomeGuest').onclick = () => {
  if (guest) return;
  guest = true;
  stash.set('guest', '1');
  document.body.classList.add('guest');
  stash.drop('soloPerson');
  for (const o of $('soloPerson').options) if (o.value) selectedPeople.add(o.value);
  setMode('group');
  redraw();
};
ready.then(() => {
  let seen = true;
  try {
    seen = !!localStorage.getItem('welcomeSeen');
  } catch {}
  if (!seen && !returningVisitor && !navigator.webdriver && !document.querySelector('dialog[open]')) openWelcome();
  else stash.set('welcomeSeen', '1');
  // a guest sees the welcome once more on their third day here: a name is what makes the Plan theirs
  if (!guest || navigator.webdriver || stash.get('guestReminded')) return;
  const days = [
    ...new Set([...[stash.json('guestDays', [])].flat().filter(d => typeof d === 'string'), isoDay(new Date())])
  ].slice(-3);
  stash.set('guestDays', JSON.stringify(days));
  if (days.length < 3 || document.querySelector('dialog[open]')) return;
  stash.set('guestReminded', '1');
  openWelcome();
});
$('helpClose').onclick = () => $('helpDialog').close();
// Q41: the last errors of this browser as text, for "bei mir geht X nicht" in Discord
$('helpErrors').onclick = async () => {
  try {
    await navigator.clipboard.writeText(errorReport());
    flashCopied($('helpErrors'));
  } catch {
    notice('Kopieren ging nicht (der Browser hat es nicht erlaubt).');
  }
};
// S5: "App installieren" when the browser offers it (Chrome, Edge, Android); on an iPhone a short how-to, since Safari has no button for it
let installPrompt = null;
const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const iPhone = /iPhone|iPad|iPod/.test(navigator.userAgent);
$('helpInstall').hidden = standalone || !iPhone;
addEventListener('beforeinstallprompt', e => {
  e.preventDefault();
  installPrompt = e;
  $('helpInstall').hidden = false;
});
addEventListener('appinstalled', () => ($('helpInstall').hidden = true));
$('helpInstall').onclick = async () => {
  if (!installPrompt) return askConfirm('In Safari unten auf Teilen tippen, dann „Zum Home-Bildschirm“.', 'OK', false);
  installPrompt.prompt();
  if ((await installPrompt.userChoice).outcome === 'accepted') $('helpInstall').hidden = true;
  installPrompt = null;
};
const helpTopics = [...$('helpDialog').querySelectorAll('[data-help-topic]')];
let helpStep = -1;
function showHelpStep(index) {
  helpStep = index;
  const section = index < 0 ? null : $(helpTopics[index].dataset.helpTopic);
  for (const item of $('helpDialog').querySelectorAll('.help-sections > section'))
    item.hidden = !!section && item !== section;
  $('helpSteps').hidden = !section;
  for (const [i, topic] of helpTopics.entries()) topic.setAttribute('aria-pressed', String(i === index));
  if (!section) return;
  $('helpPrevious').disabled = index === 0;
  $('helpNext').textContent = index === helpTopics.length - 1 ? 'Fertig' : 'Weiter';
  $('helpProgress').textContent = `${index + 1} / ${helpTopics.length}`;
  section.focus();
}
$('helpDialog').addEventListener('click', event => {
  const topic = event.target.closest('[data-help-topic]');
  if (topic) showHelpStep(helpTopics.indexOf(topic));
});
$('helpOverview').onclick = () => {
  const previous = helpTopics[helpStep];
  showHelpStep(-1);
  previous?.focus();
};
$('helpPrevious').onclick = () => showHelpStep(helpStep - 1);
$('helpNext').onclick = () => {
  if (helpStep === helpTopics.length - 1) $('helpOverview').click();
  else showHelpStep(helpStep + 1);
};
$('helpDialog').addEventListener('close', () => {
  showHelpStep(-1);
  helpReturnFocus?.focus({ preventScroll: true });
});
for (const [id, key, hint] of [
  ['prev', 'ArrowLeft', 'Vorherige Woche (←)'],
  ['next', 'ArrowRight', 'Nächste Woche (→)'],
  ['viewWeek', '1', 'Zeitplan (1)'],
  ['viewCatchup', '2', 'Catch-up (2)'],
  ['viewPace', '3', 'Other (3)'],
  ['modeSolo', 'G', 'Solo (G)'],
  ['modeGroup', 'G', 'Gruppe (G)'],
  ['searchButton', '/', 'Serien suchen (/)'],
  ['helpButton', 'Shift+/', 'Hilfe (?)']
]) {
  $(id).setAttribute('aria-keyshortcuts', key);
  $(id).title = hint;
}
$('viewScore').setAttribute('aria-keyshortcuts', '4');
function keyRows() {
  return [...document.querySelectorAll('#list .row:not(.pause):not(.show-head)')].filter(
    r => !r.closest('.hidden-by-search, details:not([open]), [hidden]') && getComputedStyle(r).display !== 'none'
  );
}
function selectRow(row) {
  row.tabIndex = -1;
  row.classList.add('selected-row');
  row.onblur = () => {
    if (document.activeElement === row) return;
    row.onblur = null;
    row.removeAttribute('tabindex');
    row.classList.remove('selected-row');
  };
  row.focus({ preventScroll: true });
}
function stepRow(by) {
  const rows = keyRows();
  const at = rows.indexOf(document.activeElement?.closest?.('#list .row'));
  const headerBottom = document.querySelector('header').getBoundingClientRect().bottom;
  const row =
    at < 0
      ? rows.find(r => r.getBoundingClientRect().top >= headerBottom) || rows[0]
      : rows[Math.min(rows.length - 1, Math.max(0, at + by))];
  if (!row) return;
  selectRow(row);
  const box = row.getBoundingClientRect();
  const clear = headerBottom + (row.closest('.day')?.querySelector('h2')?.offsetHeight || 0) + 8;
  if (box.top < clear) scrollTo(0, scrollY + box.top - clear);
  else if (box.bottom > innerHeight - 8) scrollTo(0, scrollY + box.bottom - innerHeight + 8);
}
let openedShow = null;
function restoreOpenedShow() {
  const opened = openedShow;
  openedShow = null;
  try {
    sessionStorage.removeItem('streamReturn');
  } catch {}
  if (
    !opened ||
    opened.view !== view ||
    Date.now() - opened.time > 4 * 3600000 ||
    document.querySelector('dialog[open]')
  )
    return;
  const row = [...document.querySelectorAll('#list .row')].find(
    r =>
      r.closest('[data-search]')?.dataset.search === opened.key && !r.closest('.hidden-by-search, details:not([open])')
  );
  if (!row) return;
  row.classList.add('stream-return');
  setTimeout(() => row.classList.remove('stream-return'), 3500);
  const bounds = row.getBoundingClientRect();
  if (bounds.bottom <= document.querySelector('header').getBoundingClientRect().bottom || bounds.top >= innerHeight)
    row.scrollIntoView?.({ block: 'center' });
}
$('markOnOpen').checked = stash.get('markOnOpen') === '1';
$('markOnOpen').onchange = () => {
  stash.set('markOnOpen', $('markOnOpen').checked ? '1' : '0');
};
document.addEventListener('click', event => {
  const row = event.target.closest?.('#list .row .links a')?.closest('.row');
  if (!row) return;
  const key = row.closest('[data-search]')?.dataset.search;
  if (key) openedShow = { key, view, time: Date.now() };
  // kept for this tab too: a phone often drops the page while the streaming app is open
  if (key)
    try {
      sessionStorage.setItem(
        'streamReturn',
        JSON.stringify({ key, view, weekOffset, range, pickedDay, y: scrollY, time: Date.now() })
      );
    } catch {}
  if (!keyRows().includes(row)) return;
  selectRow(row);
  if ($('markOnOpen').checked && !(Number(row.dataset.at) > Date.now()))
    row.querySelector('.watch:not(.done):not(:disabled):not([data-select])')?.click();
});
document.addEventListener('keydown', event => {
  if (
    event.defaultPrevented ||
    (event.repeat && !/^[jk]$/i.test(event.key)) ||
    event.isComposing ||
    event.ctrlKey ||
    event.metaKey ||
    event.altKey
  )
    return;
  if (typingIn(event)) return;
  if (document.body.classList.contains('dnd-moving') || document.querySelector('dialog[open], .popover:not([hidden])'))
    return;
  const key = event.key.toLowerCase();
  if (event.shiftKey && key !== '?') return;
  let action;
  const selected = event.target.matches?.('#list .row') ? event.target : null;
  const oneDay = (range === 'day' || range === 'today') && !searching();
  if (key === 'arrowleft' && view === 'week') action = () => (oneDay ? stepDay(-1) : $('prev').click());
  else if (key === 'arrowright' && view === 'week') action = () => (oneDay ? stepDay(1) : $('next').click());
  else if (key === 'g' && view === 'week') action = () => $(mode === 'solo' ? 'modeGroup' : 'modeSolo').click();
  else if (key === 'j') action = () => stepRow(1);
  else if (key === 'k') action = () => stepRow(-1);
  else if (key === 'escape' && selected) action = () => selected.blur();
  else if (key === 'enter' && selected) {
    const link = selected.querySelector('.links a') || selected.closest('.catchup-show')?.querySelector('.links a');
    if (link) action = () => link.click();
  } else if (key === 'w' && selected) {
    const tick = selected.querySelector('.watch:not(.done):not(:disabled):not([data-select])');
    if (tick) action = () => tick.click();
  } else if (key === '/') action = () => openSearch(true);
  else if (key === '?') action = () => openHelp(true);
  else if (key === 't')
    action = () => {
      setView('week');
      weekOffset = 0;
      setRange('today');
      load();
    };
  else if (key === 'v' && delaysUrl)
    action = async () => {
      const todayButton = () => document.querySelector('#list .day.is-today [data-day-delay]');
      if (!todayButton()) {
        setView('week');
        weekOffset = 0;
        await load();
      }
      todayButton()?.click();
    };
  else if (key === 'e' && !$('editSchedule').hidden && view === 'week') action = () => $('editSchedule').click();
  else if (key === 'a') action = () => $('awayButton').click();
  else if (key === 'p' && !$('boardButton').hidden) action = () => $('boardButton').click();
  else if (key === 's') action = () => $('settingsButton').click();
  else if (['1', '2', '3', '4'].includes(key))
    action = () => $({ 1: 'viewWeek', 2: 'viewCatchup', 3: 'viewPace', 4: 'viewScore' }[key]).click();
  if (!action) return;
  event.preventDefault();
  action();
});
function storeSyncPairs() {
  try {
    localStorage.setItem('listSyncPairs', JSON.stringify(syncPairs));
  } catch {
    notice('Die Abgleich-Einstellung konnte in diesem Browser nicht gespeichert werden.');
  }
  updateSyncControls();
}
$('syncTarget').onchange = () => {
  if (!auth || pendingChanges.size || bulkSaving || undoing) {
    updateSyncControls();
    return;
  }
  const key = accountKey(auth),
    old = syncPairs[key];
  if (old?.target && syncPairs[old.target]?.target === key) syncPairs[old.target].enabled = false;
  syncPairs[key] = { target: $('syncTarget').value, enabled: false };
  storeSyncPairs();
};
$('syncBoth').onchange = () => {
  if (!auth || pendingChanges.size || bulkSaving || undoing) {
    updateSyncControls();
    return;
  }
  const key = accountKey(auth),
    target = $('syncTarget').value;
  const partner = accounts.find(
    a => accountKey(a) === target && (a.provider || 'anilist') !== (auth.provider || 'anilist')
  );
  if (!partner) {
    updateSyncControls();
    return;
  }
  const enabled = $('syncBoth').checked;
  for (const [id, pair] of Object.entries(syncPairs))
    if ([key, target].includes(id) || [key, target].includes(pair.target)) pair.enabled = false;
  syncPairs[key] = { target, enabled };
  syncPairs[target] = { target: key, enabled };
  storeSyncPairs();
  notice(
    enabled
      ? `Änderungen von hier aktualisieren auch ${partner.name}. Bestehende Listeneinträge wurden nicht geändert.`
      : 'Listen-Abgleich ist aus.'
  );
};
const updateWrappedBanner = () => {
  // gone once this browser has opened the Wrapped in that week (wrapped.js notes it)
  $('seasonWrapped').hidden = !isSeasonFinalWeek() || stash.get('wrappedDone') === seasonQuarter();
  // S7: from the season's last 3 days, what this browser has not done yet: the Jar closes with the season, its Awards
  // a week later
  const now = new Date(),
    day = 86400000,
    closing = closingQuarter(now),
    [y, q] = closing.split('-').map(Number),
    end = Date.UTC(y, q * 3, 1),
    soon = seasonQuarter(new Date(now.getTime() + 3 * day)) !== closing,
    open = [
      ['jar', 'Jar versiegeln', 'season-club.html', end - day, soon && seasonQuarter(now) === closing],
      ['awards', 'Awards abstimmen', 'awards.html', end + AFTER_SEASON_MS - day, soon]
    ].filter(([what, , , , due]) => due && stash.get(what + 'Done') !== closing);
  $('seasonDeadline').hidden = !open.length;
  if (!open.length) return;
  const date = new Intl.DateTimeFormat('de-DE', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' });
  $('seasonDeadlineText').textContent = open
    .map(([, text, , last], i) => `${i ? 'bis' : 'Noch bis'} ${date.format(last)}: ${text}`)
    .join(' · ');
  $('seasonDeadline').href = open[0][2];
};
updateWrappedBanner();
setInterval(() => {
  if (!document.hidden) updateWrappedBanner();
}, 60000);
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) updateWrappedBanner();
});

$('list').addEventListener('click', e => {
  if (e.target.closest('[data-pick-people]')) {
    e.stopPropagation();
    showPeople(true);
    $('groupButton').focus({ preventScroll: true });
  }
});

$('list').addEventListener('click', e => {
  if (e.target.closest('[data-back-to-week]')) $('viewWeek').click();
});

// U: Wartung — the checks (Plan-Check, Seriendaten, Datenstand, Folgennummern, Discord-Zustellung, Link-Meldungen,
// Bearbeitungsrechte) in one dialog instead of the plan or the Mehr menu; choosing one closes it.
// Only Plan-Check and Bearbeitungsrechte are always in sight, the rest is under "Selten gebraucht" (app-health.js)
$('maintenanceButton').onclick = () => $('maintenanceDlg').showModal();
$('maintenanceDlg').addEventListener('click', e => {
  if (e.target.closest('.maintenance-list button')) $('maintenanceDlg').close();
});
// H8: a cover that finishes loading fades in (plan.css); load doesn't bubble, so it is caught on the way down
$('list').addEventListener('load', e => e.target.tagName === 'IMG' && e.target.classList.add('loaded'), true);
// the first draw, once app-start.js and this file are both defined
updateConnect();
load();
