// Main page, part 4: watched episodes and scores (✓, undo, sync between lists).
let personalListOwner = null;
let personalWatchingIds = new Set();
function rememberPersonalWatching(account, entries) {
  personalListOwner = account;
  personalWatchingIds = new Set(
    entries.filter(e => ['CURRENT', 'REPEATING'].includes(e.status)).map(e => Number(e.media.id))
  );
}
function personalWatching() {
  if (
    !$('personalShows')?.checked ||
    !auth ||
    personalListOwner !== auth ||
    mode !== 'solo' ||
    soloPerson !== ownPerson()
  )
    return new Set();
  return new Set(
    [...personalWatchingIds].filter(id => ['CURRENT', 'REPEATING'].includes(knownEntries.get(id)?.status))
  );
}
async function loadMe() {
  if (!auth) return;
  const loadedFor = auth;
  const readVersion = scoreVersion;
  if (auth.provider === 'mal') {
    const account = auth;
    const me = await MAL.profile(account);
    if (auth !== account) return;
    account.name = me.name;
    account.scoreFormat = 'POINT_10';
    account.avatar = typeof me.picture === 'string' ? me.picture : me.picture?.medium || me.picture?.large || '';
    saveAccounts();
    $('anilistUser').value = account.name;
    updateConnect();
    const { entries } = await MAL.list(account);
    if (auth !== account) return;
    for (const e of entries) {
      myProgress.set(e.media.id, e.progress);
      knownEntries.set(e.media.id, {
        progress: e.progress,
        status: e.status,
        score: readScore(e.media.id, e.score, readVersion)
      });
    }
    watchingShows = entries.filter(e => ['CURRENT', 'REPEATING'].includes(e.status)).map(e => e.media);
    rememberPersonalWatching(account, entries);
    await loadToScore(undefined, readVersion);
    return;
  }
  seedOwnEntries();
  if (auth.name && auth.avatar === undefined) {
    auth.avatar = (await anilistAsMe('{ Viewer { avatar { medium } } }')).Viewer.avatar?.medium || '';
    if (auth !== loadedFor) return;
    saveAccounts();
    updateConnect();
  }
  if (!auth.name) {
    const { Viewer } = await anilistAsMe('{ Viewer { name avatar { medium } } }');
    if (auth !== loadedFor) return;
    auth.name = Viewer.name;
    auth.avatar = Viewer.avatar?.medium || '';
    accounts = accounts.filter(a => a === auth || a.provider === 'mal' || a.name !== auth.name);
    saveAccounts();
    $('anilistUser').value = auth.name;
    stash.set('anilistUser', auth.name);
    updateConnect();
  }
  const ownEntries = await anilistList(auth.name);
  if (auth !== loadedFor) return;
  const loaded = new Set();
  const take = ({ progress, status, score, media }) => {
    loaded.add(media.id);
    setOwnEntry(media.id, { progress, status, score: readScore(media.id, score, readVersion) }, readVersion);
  };
  ownEntries.forEach(take);
  watchingShows = ownEntries.map(e => e.media);
  rememberPersonalWatching(loadedFor, ownEntries);
  // dropped and completed in one request (the completed ones feed "Bewerten" below)
  let completed;
  try {
    const other = (await anilist(OTHER_ENTRIES_QUERY, { user: auth.name })).MediaListCollection.lists.flatMap(
      l => l.entries
    );
    if (auth !== loadedFor) return;
    // a finished show left the watching list above: without its progress here, a ticked finale looks open again
    other.forEach(take);
    completed = other.filter(e => e.status === 'COMPLETED');
    keepOwnEntries(loaded, completed, readVersion);
  } catch {}
  if (!auth.scoreFormat) {
    try {
      auth.scoreFormat = (
        await anilistAsMe('{ Viewer { mediaListOptions { scoreFormat } } }')
      ).Viewer.mediaListOptions.scoreFormat;
      saveAccounts();
    } catch {}
  }
  await loadToScore(completed, readVersion);
}
const OTHER_ENTRIES_QUERY = `query ($user: String) { MediaListCollection(userName: $user, type: ANIME, status_in: [DROPPED, COMPLETED]) {
  lists { entries { progress status score completedAt { year month day }
    media { id siteUrl synonyms title { romaji english } coverImage { medium } } } } } }`;
const TO_SCORE_DAYS = 60;
let toScore = [],
  watchingShows = [];
const unscoredShows = () => (auth?.name ? toScore.filter(t => !knownEntries.get(t.media.id)?.score) : []);
function setScoreNav() {
  const count = unscoredShows().length;
  $('scoreCount').textContent = count || '';
  $('scoreCount').hidden = !count;
  $('viewScore').title = count
    ? `${count} beendete ${count === 1 ? 'Serie' : 'Serien'} noch nicht bewertet`
    : 'Beendete Serien bewerten';
}
async function loadToScore(prefetched, readVersion = scoreVersion) {
  if (!auth?.name) return;
  const loadedFor = auth;
  try {
    if (auth.provider === 'mal') {
      const { entries } = await MAL.list(auth);
      if (auth !== loadedFor) return;
      for (const e of entries.filter(e => e.status === 'COMPLETED'))
        knownEntries.set(e.media.id, {
          progress: e.progress,
          status: e.status,
          score: readScore(e.media.id, e.score, readVersion)
        });
      const since = Date.now() - TO_SCORE_DAYS * 86400000;
      toScore = entries
        .filter(e => e.status === 'COMPLETED' && !readScore(e.media.id, e.score, readVersion) && e.completedAt?.year)
        .map(e => ({
          media: e.media,
          completed: new Date(e.completedAt.year, e.completedAt.month - 1, e.completedAt.day)
        }))
        .filter(e => e.completed >= since)
        .sort((a, b) => b.completed - a.completed);
      return;
    }
    const entries =
      prefetched ||
      (
        await anilist(OTHER_ENTRIES_QUERY.replace('status_in: [DROPPED, COMPLETED]', 'status: COMPLETED'), {
          user: auth.name
        })
      ).MediaListCollection.lists.flatMap(l => l.entries);
    if (auth !== loadedFor) return;
    for (const { progress, status, score, media } of entries)
      if (!knownEntries.has(media.id) || knownEntries.get(media.id).status === 'COMPLETED')
        setOwnEntry(media.id, { progress, status, score: readScore(media.id, score, readVersion) }, readVersion);
    const since = Date.now() - TO_SCORE_DAYS * 86400000;
    toScore = entries
      .filter(
        e =>
          !readScore(e.media.id, e.score, readVersion) &&
          e.completedAt?.year &&
          new Date(e.completedAt.year, (e.completedAt.month || 1) - 1, e.completedAt.day || 1) >= since
      )
      .map(e => ({
        media: e.media,
        completed: new Date(e.completedAt.year, (e.completedAt.month || 1) - 1, e.completedAt.day || 1)
      }))
      .sort((a, b) => b.completed - a.completed);
  } catch {
  } finally {
    setScoreNav();
    drawRateList();
    askPlanScore();
  }
}
const SAVE_PROGRESS = `mutation ($mediaId: Int, $progress: Int, $status: MediaListStatus, $score: Float, $completedAt: FuzzyDateInput) {
  SaveMediaListEntry(mediaId: $mediaId, progress: $progress, status: $status, score: $score, completedAt: $completedAt) { id progress status score }
}`;
const knownEntries = new Map();
// A list request started before a confirmed score write must not restore the old score.
let scoreVersion = 0;
const scoreWrites = new Map();
function rememberScoreWrite(mediaId, score) {
  scoreWrites.set(mediaId, { account: auth, score, version: ++scoreVersion, at: Date.now() });
}
function readScore(mediaId, score, readVersion) {
  const write = scoreWrites.get(mediaId);
  return write?.account === auth && (write.version > readVersion || Date.now() - write.at < 60000)
    ? write.score
    : score;
}
const notOnList = new Set();
// The own list as last seen, kept in this browser: ticks show at once after a reload, also while AniList pauses or
// fails. A read that started before a save, or right after it, must not bring the old progress back.
const OWN_ENTRIES = 'ownEntriesV1';
const entryWrites = new Map();
const savedEntries = () => {
  const saved = stash.json(OWN_ENTRIES, null);
  return auth?.name && saved?.account === accountKey(auth) ? saved.entries || {} : {};
};
const saveOwnEntries = entries => stash.set(OWN_ENTRIES, JSON.stringify({ account: accountKey(auth), entries }));
const freshWrite = (mediaId, readVersion) => {
  const write = entryWrites.get(mediaId);
  return write?.account === auth && (write.version > readVersion || Date.now() - write.at < 60000);
};
function setOwnEntry(mediaId, entry, readVersion) {
  if (freshWrite(mediaId, readVersion)) return;
  knownEntries.set(mediaId, entry);
  myProgress.set(mediaId, entry.progress || 0);
}
function rememberEntryWrite(mediaId) {
  entryWrites.set(mediaId, { account: auth, version: ++scoreVersion, at: Date.now() });
  if (auth.provider === 'mal') return; // keeps its own copy (mal.js)
  const entries = savedEntries(),
    entry = knownEntries.get(mediaId);
  if (entry) entries[mediaId] = entry;
  else delete entries[mediaId];
  saveOwnEntries(entries);
}
function seedOwnEntries() {
  for (const [id, entry] of Object.entries(savedEntries()))
    if (!knownEntries.has(Number(id))) setOwnEntry(Number(id), entry, scoreVersion);
}
// after a complete read: what is on neither list any more goes, and the watching and lately finished shows are kept
function keepOwnEntries(loaded, completed, readVersion) {
  const saved = new Set(Object.keys(savedEntries()).map(Number));
  for (const id of saved)
    if (!loaded.has(id) && !freshWrite(id, readVersion)) {
      knownEntries.delete(id);
      myProgress.delete(id);
    }
  const since = Date.now() - TO_SCORE_DAYS * 86400000;
  const late = new Set(
    completed
      .filter(({ completedAt: c }) => c?.year && new Date(c.year, (c.month || 1) - 1, c.day || 1) >= since)
      .map(e => e.media.id)
  );
  saveOwnEntries(
    Object.fromEntries(
      [...knownEntries].filter(
        ([id, e]) => ON_WATCHING_LIST.includes(e.status) || late.has(id) || saved.has(id) || freshWrite(id, readVersion)
      )
    )
  );
}
async function entryNow(mediaId) {
  return entryForAccount(auth, mediaId);
}
async function entryForAccount(account, mediaId) {
  const entry =
    account.provider === 'mal'
      ? await MAL.entry(account, mediaId)
      : (
          await anilist(
            'query ($id: Int) { Media(id: $id) { mediaListEntry { progress status score } } }',
            { id: mediaId },
            account.token
          )
        ).Media.mediaListEntry;
  return entry
    ? { onList: true, progress: entry.progress, status: entry.status, score: entry.score }
    : { onList: false };
}
const saveForAccount = async (account, mediaId, vars, autoComplete = false) =>
  account.provider === 'mal'
    ? MAL.save(account, mediaId, vars, autoComplete)
    : (await anilist(SAVE_PROGRESS, { mediaId, ...vars }, account.token, { retries: 0 })).SaveMediaListEntry;
function invalidateAccount(account) {
  if (account.provider === 'mal') MAL.invalidate(account);
  else stash.drop('list:' + account.name.toLowerCase());
}
async function convertSyncScore(score, source, target) {
  if (!score) return 0;
  if (!target.scoreFormat && target.provider !== 'mal') {
    target.scoreFormat = (
      await anilist('{ Viewer { mediaListOptions { scoreFormat } } }', {}, target.token)
    ).Viewer.mediaListOptions.scoreFormat;
    saveAccounts();
  }
  const max = a =>
    a.provider === 'mal'
      ? 10
      : { POINT_100: 100, POINT_10_DECIMAL: 10, POINT_10: 10, POINT_5: 5, POINT_3: 3 }[a.scoreFormat] || 10;
  const value = (score / max(source)) * max(target);
  return target.provider !== 'mal' && target.scoreFormat === 'POINT_10_DECIMAL'
    ? Math.max(0.1, Math.round(value * 10) / 10)
    : Math.max(1, Math.round(value));
}
// The entry before a save (for Undo and the status) comes from the list loaded at most 30 minutes ago or
// from this page's own last save, instead of asking AniList first: one request per tick instead of two
const savedHere = new Set();
async function entryBefore(mediaId) {
  const known = knownEntries.get(mediaId);
  const listAge = Date.now() - (listLoadedAt.get(auth?.name?.toLowerCase()) ?? -Infinity);
  if (auth?.provider !== 'mal' && known && (savedHere.has(mediaId) || listAge < 30 * 60000))
    return { onList: true, progress: known.progress, status: known.status, score: known.score };
  return entryNow(mediaId);
}
const ON_WATCHING_LIST = ['CURRENT', 'REPEATING'];
const pendingChanges = new Set();
let scoreSaving = null;
let bulkSaving = false;
let bulkStopRequested = false;
function beginBulkSave(total, targets = []) {
  for (const t of targets) queueTick(t.mediaId, t.progress, myProgress.get(t.mediaId) || 0, t.add, true);
  bulkStopRequested = false;
  bulkSaving = true;
  syncSavingButtons();
  notice(`Speichert 0/${total}…`);
}
function endBulkSave() {
  const cancelled = bulkStopRequested;
  bulkSaving = false;
  // stopped or failed: the message says how many are open, so they don't follow on their own
  if (auth) saveTickQueue(queuedTicks().filter(q => !(q.bulk && q.account === accountKey(auth))));
  syncSavingButtons();
  return cancelled;
}

function syncSavingButtons() {
  for (const b of document.querySelectorAll('#list button[data-media]')) {
    const saving = pendingChanges.has(Number(b.dataset.media)) || scoreSaving?.mediaId === Number(b.dataset.media);
    b.disabled = saving || bulkSaving || accountLoading;
    if (saving || accountLoading || bulkSaving) {
      if (!b.hasAttribute('data-idle-title')) b.dataset.idleTitle = b.title;
      b.title = accountLoading
        ? 'Konto wird geladen. Bitte kurz warten.'
        : bulkSaving
          ? 'Mehrere Folgen werden gespeichert. Bitte kurz warten.'
          : `Speichert auf ${listService()}…`;
    } else if (b.hasAttribute('data-idle-title')) {
      b.title = b.dataset.idleTitle;
      delete b.dataset.idleTitle;
    }
    if (saving) {
      b.setAttribute('aria-busy', 'true');
      b.setAttribute('aria-label', b.title);
    } else {
      b.removeAttribute('aria-busy');
      b.setAttribute('aria-label', b.title);
    }
  }
  const bulkBlocked = accountLoading || bulkSaving || pendingChanges.size > 0;
  for (const id of ['markAll', 'markAllStart', 'cancelMark', 'noticeUndo']) {
    const button = $(id);
    if (button) button.disabled = bulkBlocked || (id === 'markAll' && !selectedCatchupTargets().length);
  }
  $('syncTarget').disabled = bulkSaving || pendingChanges.size > 0;
  $('syncBoth').disabled = bulkSaving || pendingChanges.size > 0 || !$('syncTarget').value;
  for (const b of document.querySelectorAll('#list button[data-score-media]')) {
    const saving = scoreSaving?.mediaId === Number(b.dataset.scoreMedia);
    b.disabled = !!scoreSaving || bulkSaving || accountLoading;
    if (saving) b.setAttribute('aria-busy', 'true');
    else b.removeAttribute('aria-busy');
  }
  if (scoreSaving?.resume && !pendingChanges.has(scoreSaving.mediaId)) {
    const resume = scoreSaving.resume;
    scoreSaving.resume = null;
    resume();
  }
}
// N44: the last 60 list updates from this browser (AniList and MyAnimeList), with successes and failures
const SYNC_LOG = 'syncHistoryV1';
// A confirmed AniList write is never repeated just because its MAL mirror failed.
// Store only account identifiers and list snapshots, never access tokens.
const MAL_SYNC_RECOVERY = 'malSyncRecoveryV1';
const recoverableMalSyncs = () =>
  stash.json(MAL_SYNC_RECOVERY, []).filter(q => q && Number.isSafeInteger(q.mediaId) && q.source && q.target);
const malSyncKey = (source, target, mediaId) => JSON.stringify([accountKey(source), accountKey(target), mediaId]);
const sameListEntry = (a, b) => ['onList', 'progress', 'status', 'score'].every(key => a?.[key] === b?.[key]);
function keepMalRecovery(job) {
  const jobs = [...recoverableMalSyncs().filter(q => q.key !== job.key), job];
  stash.set(MAL_SYNC_RECOVERY, JSON.stringify(jobs.slice(-100)));
}
function clearMalRecovery(key, at = null) {
  const rest = recoverableMalSyncs().filter(q => q.key !== key || (at !== null && q.at !== at));
  if (rest.length) stash.set(MAL_SYNC_RECOVERY, JSON.stringify(rest));
  else stash.drop(MAL_SYNC_RECOVERY);
}
function targetHasSync(entry, vars) {
  const fields = ['progress', 'status', 'score'];
  return entry.onList && fields.every(key => vars[key] === undefined || entry[key] === vars[key]);
}
async function recoverMalSync(job) {
  const source = auth,
    target = accounts.find(a => accountKey(a) === job.target);
  if (!source || accountKey(source) !== job.source || !target || target.provider !== 'mal')
    throw new Error('Bitte die zugehörigen Konten verbinden.');
  if (pendingChanges.size || bulkSaving || undoing) throw new Error('Es wird gerade gespeichert.');
  // While Undo is still available, the original retry can also extend that Undo step.
  const matches = r => r.malRecoveryKey === job.key && r.malRecoveryAt === job.at && r.retrySync;
  const step = undoSteps.find(s => s.records.some(matches));
  const live = step?.records.find(matches);
  pendingChanges.add(job.mediaId);
  syncSavingButtons();
  try {
    if (live) {
      await live.retrySync();
      if (live.linked) step.records.push(...live.linked);
    } else {
      const current = await entryForAccount(source, job.mediaId);
      if (!sameListEntry(current, { onList: true, ...job.after }))
        throw new Error('Die AniList-Liste wurde inzwischen geändert. Kein Fortschritt überschrieben.');
      const before = await entryForAccount(target, job.mediaId);
      if (auth !== source || !recoverableMalSyncs().some(q => q.key === job.key && q.at === job.at))
        throw new Error('Der offene Abgleich wurde inzwischen geändert.');
      const vars = { ...job.vars };
      if (vars.score !== undefined) vars.score = await convertSyncScore(vars.score, source, target);
      if (vars.progress !== undefined && !vars.status && !ON_WATCHING_LIST.includes(before.status)) {
        vars.status = 'CURRENT';
      }
      const forward = vars.progress !== undefined && vars.progress > job.beforeProgress;
      const ahead = forward && before.progress > vars.progress;
      if (!ahead && !targetHasSync(before, vars)) {
        if (job.targetBefore && !sameListEntry(before, job.targetBefore))
          throw new Error('Die MAL-Liste wurde inzwischen geändert. Kein Fortschritt überschrieben.');
        keepMalRecovery({ ...job, targetBefore: before });
        await saveForAccount(target, job.mediaId, vars, true);
      }
      invalidateAccount(target);
      clearMalRecovery(job.key, job.at);
    }
    logSync({
      mediaId: job.mediaId,
      title: job.title,
      account: job.target,
      ok: true,
      to: job.after.progress,
      from: job.after.progress,
      note: 'Offener MAL-Abgleich abgeschlossen.'
    });
  } finally {
    pendingChanges.delete(job.mediaId);
    syncSavingButtons();
  }
}

const syncTitle = mediaId =>
  document
    .querySelector(`[data-media="${mediaId}"]`)
    ?.closest('.row, .shared')
    ?.querySelector('.title')
    ?.textContent.trim() || `Serie ${mediaId}`;
function logSync(entry) {
  let list = stash.json(SYNC_LOG, []);
  list.unshift({ at: Date.now(), ...entry });
  stash.set(SYNC_LOG, JSON.stringify(list.slice(0, 60)));
}
async function change(mediaId, vars, onPhase) {
  const title = syncTitle(mediaId),
    account = auth ? `${auth.provider === 'mal' ? 'MyAnimeList' : 'AniList'} ${auth.name}` : '';
  try {
    const record = await changeNow(mediaId, vars, onPhase);
    logSync({
      mediaId,
      title,
      account,
      ok: true,
      from: record.before?.progress ?? null,
      to: record.after?.progress ?? null,
      status: record.after?.status,
      ...(vars.score !== undefined && { score: record.after?.score }),
      ...(record.syncMessage
        ? { note: record.syncMessage }
        : record.linked
          ? { note: 'Auch in ' + record.linked[0].account.name + ' gespeichert.' }
          : {})
    });
    return record;
  } catch (error) {
    if (!/noch gespeichert/.test(error.message))
      logSync({
        mediaId,
        title,
        account,
        ok: false,
        error: error.message,
        to: vars.progress ?? null,
        status: vars.status,
        ...(vars.score !== undefined && { score: vars.score })
      });
    throw error;
  }
}
async function changeNow(mediaId, vars, onPhase) {
  if (pendingChanges.has(mediaId)) throw new Error('Diese Serie wird noch gespeichert.');
  pendingChanges.add(mediaId);
  syncSavingButtons();
  try {
    const sourceAccount = auth,
      targetAccount = syncTargetFor(auth);
    const before = await entryBefore(mediaId);
    // the last episode ticked makes it Completed here: AniList itself doesn't while the show still counts as airing
    const total =
      vars.progress !== undefined && knownEpisodes(watchingShows.find(m => m.id === mediaId) || { id: mediaId });
    if (total && vars.progress >= total && (!vars.status || ON_WATCHING_LIST.includes(vars.status))) {
      const today = new Date();
      // with the date, so it shows up under "Bewerten" (which lists recent completions by date)
      vars = {
        ...vars,
        status: 'COMPLETED',
        ...(before.status !== 'COMPLETED' && {
          completedAt: { year: today.getFullYear(), month: today.getMonth() + 1, day: today.getDate() }
        })
      };
    }
    const status =
      vars.status || (vars.progress !== undefined && !ON_WATCHING_LIST.includes(before.status) ? 'CURRENT' : undefined);
    onPhase?.('saving');
    const saved =
      auth?.provider === 'mal'
        ? await MAL.save(auth, mediaId, { ...vars, status }, true)
        : (await anilistAsMe(SAVE_PROGRESS, { mediaId, ...vars, status }, sourceAccount, { onPhase }))
            .SaveMediaListEntry;
    if (vars.score !== undefined && (!Number.isFinite(saved?.score) || Math.abs(saved.score - vars.score) > 0.0001))
      throw new Error('Die Bewertung kam auf deiner Liste nicht an.');
    if (vars.score !== undefined) rememberScoreWrite(mediaId, saved.score);
    knownEntries.set(mediaId, { progress: saved.progress, status: saved.status, score: saved.score });
    savedHere.add(mediaId);
    notOnList.delete(mediaId);
    myProgress.set(mediaId, saved.progress);
    if (auth === sourceAccount) rememberEntryWrite(mediaId);
    // a tick still waiting when its show is dropped would bring it back to "Schaue ich"
    if (vars.progress !== undefined || vars.status === 'DROPPED') unqueueTick(sourceAccount, mediaId);
    listChanged(mediaId, saved.progress, !!status);
    const record = {
      mediaId,
      before,
      after: { progress: saved.progress, status: saved.status, score: saved.score },
      entryId: saved.id,
      account: sourceAccount
    };
    if (targetAccount) {
      onPhase?.('sync');
      let attemptedBefore;
      const recoverKey = targetAccount.provider === 'mal' ? malSyncKey(sourceAccount, targetAccount, mediaId) : null;
      const sync = async () => {
        const targetId = targetAccount.provider === 'mal' ? mediaId : await MAL.anilistId(mediaId);
        const targetBefore = await entryForAccount(targetAccount, targetId);
        const synced = { ...vars };
        if (vars.score !== undefined) synced.score = await convertSyncScore(vars.score, sourceAccount, targetAccount);
        if (vars.progress !== undefined && !vars.status && !ON_WATCHING_LIST.includes(targetBefore.status))
          synced.status = 'CURRENT';
        if (attemptedBefore && !sameListEntry(attemptedBefore, targetBefore)) {
          if (recoverKey && targetHasSync(targetBefore, synced)) {
            record.syncMessage = 'Abgleich bereits gespeichert.';
            record.linked = [
              {
                mediaId: targetId,
                before: attemptedBefore,
                after: { progress: targetBefore.progress, status: targetBefore.status, score: targetBefore.score },
                account: targetAccount
              }
            ];
            return;
          }
          throw new Error('Die Zielliste wurde inzwischen geändert.');
        }
        if (
          vars.progress !== undefined &&
          vars.progress > (before.progress || 0) &&
          targetBefore.progress > vars.progress
        ) {
          record.syncMessage = `${targetAccount.name} ist schon weiter; der Fortschritt dort bleibt.`;
        } else {
          attemptedBefore = targetBefore;
          const second = await saveForAccount(targetAccount, targetId, synced, true);
          invalidateAccount(targetAccount);
          record.linked = [
            {
              mediaId: targetId,
              before: targetBefore,
              after: { progress: second.progress, status: second.status, score: second.score },
              entryId: second.id,
              account: targetAccount
            }
          ];
        }
      };
      try {
        await sync();
        if (recoverKey) {
          const earlier = recoverableMalSyncs().find(q => q.key === recoverKey);
          if (earlier && Object.keys(earlier.vars).every(key => vars[key] !== undefined)) {
            clearMalRecovery(recoverKey, earlier.at);
          }
        }
      } catch (error) {
        if (recoverKey) {
          record.malRecoveryKey = recoverKey;
          record.malRecoveryAt = Date.now();
          keepMalRecovery({
            key: recoverKey,
            at: record.malRecoveryAt,
            source: accountKey(sourceAccount),
            target: accountKey(targetAccount),
            mediaId,
            title: syncTitle(mediaId),
            after: record.after,
            beforeProgress: before.progress || 0,
            vars: { progress: vars.progress, status: vars.status, score: vars.score },
            targetBefore: attemptedBefore
          });
        }
        record.syncMessage = `Abgleich unvollständig für ${targetAccount.name}: ${error.message}`;
        record.retrySync = async () => {
          const current = await entryForAccount(sourceAccount, mediaId);
          if (!current.onList || ['progress', 'status', 'score'].some(key => current[key] !== record.after[key]))
            throw new Error('Die ursprüngliche Liste wurde inzwischen geändert.');
          const matches = q => q.key === recoverKey && q.at === record.malRecoveryAt;
          const job = recoverKey && recoverableMalSyncs().find(matches);
          if (recoverKey && !job) throw new Error('Der offene Abgleich wurde inzwischen geändert.');
          try {
            await sync();
          } catch (e) {
            if (job && recoverableMalSyncs().some(matches)) keepMalRecovery({ ...job, targetBefore: attemptedBefore });
            throw e;
          }
          if (recoverKey) clearMalRecovery(recoverKey, record.malRecoveryAt);
          delete record.retrySync;
        };
      }
    }
    return record;
  } finally {
    pendingChanges.delete(mediaId);
    syncSavingButtons();
  }
}
// Q15: a ✓ in one Plan tab shows in the others of this browser too (no network, same account only)
const listChannel = typeof BroadcastChannel === 'function' ? new BroadcastChannel('plan-list') : null;
let listChannelRedraw = 0;
if (listChannel)
  listChannel.onmessage = ({ data }) => {
    if (!auth || data?.account !== `${auth.provider}:${auth.name}`) return;
    if (data.progress != null) myProgress.set(data.mediaId, data.progress);
    if (data.entry) {
      knownEntries.set(data.mediaId, data.entry);
      rememberEntryWrite(data.mediaId);
      if (data.entry.score !== undefined) rememberScoreWrite(data.mediaId, data.entry.score);
    }
    if (auth.provider === 'mal') MAL.invalidate(auth);
    if (data.statusChanged) planShowsCache.time = 0;
    clearTimeout(listChannelRedraw);
    listChannelRedraw = setTimeout(() => safeLoad(true), 300);
  };
function listChanged(mediaId, progress, statusChanged) {
  listChannel?.postMessage({
    account: `${auth?.provider}:${auth?.name}`,
    mediaId,
    progress,
    statusChanged,
    entry: knownEntries.get(mediaId)
  });
  if (auth?.provider === 'mal') {
    MAL.invalidate(auth);
    planShowsCache.time = 0;
    return;
  }
  try {
    const key = 'list:' + auth.name.toLowerCase();
    const list = JSON.parse(localStorage.getItem(key));
    const entry = list?.entries.find(x => x.media.id === mediaId);
    try {
      if (entry && !statusChanged) {
        entry.progress = progress;
        entry.score = knownEntries.get(mediaId)?.score ?? entry.score;
      } else if (list) {
        // read again next time, but still there if AniList doesn't answer then
        list.outdated = true;
        const now = knownEntries.get(mediaId);
        if (entry && now) Object.assign(entry, { progress, status: now.status, score: now.score ?? entry.score });
        list.entries = list.entries.filter(x => x !== entry || ON_WATCHING_LIST.includes(now?.status));
      }
      if (list) localStorage.setItem(key, JSON.stringify(list));
    } catch {}
  } catch {}
  if (statusChanged) planShowsCache.time = 0;
}
const UNDO_MS = 10 * 60 * 1000;
const undoSteps = [];
// In a long Catch-up cleanup (e.g. Belly's backlog), a failed request does not
// prove the server rejected that particular write. Never count it as saved or
// automatically retry it: only earlier confirmed responses belong to Undo.
function bulkSaveSummary(saved, total, unit, error = '', cancelled = false) {
  if (cancelled && !error)
    return (
      `${saved} von ${total} ${unit} bestätigt gespeichert. ` +
      `${total - saved} noch nicht versucht. Auf Wunsch gestoppt.`
    );
  if (!error) return `${saved} von ${total} ${unit} bestätigt gespeichert.`;
  const untouched = Math.max(0, total - saved - 1);
  return (
    `${saved} von ${total} ${unit} bestätigt gespeichert. ` +
    `1 Änderung nicht bestätigt${untouched ? `, ${untouched} noch nicht versucht` : ''}. ` +
    `Fehler: ${error}`
  );
}
function finishBulkSave(records, total, unit, error = '', cancelled = false) {
  const message = bulkSaveSummary(records.length, total, unit, error, cancelled);
  if (records.length) remember(records, message);
  else notice(message);
}
// Drop Sync is opt-out, but only for an exact selection in the current official plan.
const planDropEnabled = () => stash.get('planDropSync') !== '0';
function planDropContext(show, plans, person, account, now = new Date()) {
  if (!show || !person || !account?.name || !plans || !planDropEnabled()) return null;
  if (new URLSearchParams(location.search).has('sheet')) return null;
  const civil = berlinIso(now);
  const year = Number(civil.slice(0, 4)),
    month = Number(civil.slice(5, 7));
  const start = new Date(year, Math.floor((month - 1) / 3) * 3, 1).getTime();
  const current = tabs.filter(t => t.start === start);
  if (current.length !== 1) return null;
  const tab = current[0],
    sheet = plans.get(tab.gid);
  if (!sheet || ![...sheet.shows, ...(sheet.catalog || [])].includes(show)) return null;
  const source = planDropSource(sheet, show, person);
  if (!source) return null;
  const actor =
    person === 'MaRyo' ? { ryotsushigawa: 'Ryo', milkyway95: 'Marvin' }[account.name.toLowerCase()] : person;
  if (!actor) return null;
  return { ...source, gid: String(tab.gid), person: actor, shared: person === 'MaRyo' };
}
async function planDropRequest(account, body, undo = false) {
  // Credentials may only go to the known official Worker, never a config override.
  const url = VOTES_URL + '/plan/drop' + (undo ? '/undo' : '');
  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...memberHeaders({ [account.provider === 'mal' ? 'X-MAL-Token' : 'X-AniList-Token']: account.token })
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15000)
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data.ok !== true)
    throw Object.assign(new Error(data.error || data.message || 'Im Guckplan nicht angekommen'), {
      status: response.status
    });
  return data;
}
async function planDropAvailable() {
  try {
    const r = await fetch(VOTES_URL + '/plan/drop/status', { cache: 'no-store', signal: AbortSignal.timeout(5000) });
    return r.ok && (await r.json()).enabled === true;
  } catch {
    return false;
  }
}
function confirmPlanDropContext(context, ask = confirm) {
  if (!context?.shared) return context;
  return ask('MaRyo ist eine gemeinsame Guckplan-Spalte. Auch dort für beide auf Nein setzen?')
    ? { ...context, confirmShared: true }
    : null;
}
function attachPlanDrop(record, context, account) {
  if (!context) return;
  record.planDrop = { context, account, receipt: null, pending: true, attempted: false };
  record.retryPlanDrop = async () => {
    if (auth !== account) throw new Error('Konto wurde gewechselt.');
    const entry = await entryForAccount(account, record.mediaId);
    if (auth !== account || entry.status !== 'DROPPED') throw new Error('Listenstatus wurde inzwischen geändert.');
    const { shared, ...body } = context;
    if (!(await planDropAvailable())) throw new Error('Der Guckplan lässt sich gerade nicht ändern.');
    if (auth !== account || !planDropEnabled()) throw new Error('Konto oder Sync-Einstellung wurde geändert.');
    record.planDrop.attempted = true;
    let result;
    try {
      result = await planDropRequest(account, body);
    } catch (err) {
      // Only authentication/validation rejections are known to precede writes.
      if ([400, 401, 403, 413].includes(err.status)) record.planDrop.attempted = false;
      throw err;
    }
    record.planDrop.receipt = result.undoReceipt || null;
    record.planDrop.pending = false;
    if (typeof invalidatePlanCache === 'function') invalidatePlanCache();
    if (typeof sheets !== 'undefined') sheets.clear();
    delete record.retryPlanDrop;
    return result;
  };
}
// Retry only an existing in-memory operation, never replay a stored history entry.
function recoverablePlanDrops() {
  if (!auth) return [];
  const step = undoSteps.at(-1);
  if (!step || step.token !== auth.token || Date.now() - step.time > UNDO_MS) return [];
  return step.records.filter(r => r.retryPlanDrop);
}
function logPlanDrop(record, ok, error = '') {
  const p = record.planDrop;
  if (!p) return;
  logSync({
    mediaId: record.mediaId,
    title: p.context.title,
    account: p.account.name,
    kind: 'planDrop',
    ok,
    ...(ok ? { note: 'Guckplan: Nein bestätigt' } : { error: String(error).slice(0, 300) })
  });
}
function remember(records, text) {
  if (!records.length || !auth) return;
  const messages = [...new Set(records.map(r => r.syncMessage).filter(Boolean))];
  const flattened = records.flatMap(r => [r, ...(r.linked || [])]);
  const step = {
    records: flattened,
    time: Date.now(),
    token: auth.token,
    name: auth.name || 'dem anderen Konto',
    planDrops: records.filter(r => r.planDrop).map(r => r.planDrop)
  };
  undoSteps.push(step);
  if (messages.length) text += ' · ' + messages.join(' · ');
  notice(text, true);
  offerSyncRetry(
    step,
    records.filter(r => r.retrySync || r.retryPlanDrop)
  );
  return step;
}
function offerSyncRetry(step, records) {
  if (!records.length) return;
  const button = $('noticeRetry');
  button.hidden = false;
  button.onclick = async () => {
    if (
      undoSteps.at(-1) !== step ||
      auth?.token !== step.token ||
      Date.now() - step.time > UNDO_MS ||
      pendingChanges.size ||
      bulkSaving ||
      undoing
    )
      return;
    button.disabled = true;
    records.forEach(r => pendingChanges.add(r.mediaId));
    syncSavingButtons();
    try {
      for (const record of records) {
        if (record.retrySync) {
          await record.retrySync();
          if (record.linked) step.records.push(...record.linked);
        }
        if (record.retryPlanDrop) {
          try {
            await record.retryPlanDrop();
            logPlanDrop(record, true);
          } catch (error) {
            logPlanDrop(record, false, error.message);
            throw error;
          }
        }
      }
      notice('Abgleich abgeschlossen.', true);
    } catch (error) {
      notice('Abgleich weiterhin unvollständig: ' + error.message, true);
      offerSyncRetry(
        step,
        records.filter(r => r.retrySync || r.retryPlanDrop)
      );
    } finally {
      records.forEach(r => pendingChanges.delete(r.mediaId));
      button.disabled = false;
      syncSavingButtons();
    }
  };
}
let undoing = false;
async function undo() {
  if (!auth || undoing || bulkSaving || pendingChanges.size) return;
  const last = undoSteps.at(-1);
  if (!last) return;
  const origin = document.activeElement,
    originalView = view,
    originalAccount = auth;
  if (Date.now() - last.time > UNDO_MS) {
    undoSteps.length = 0;
    notice('Zu spät zum Rückgängigmachen; ändere es stattdessen auf AniList.');
    return;
  }
  if (last.token !== auth.token) {
    notice(`Gemacht mit ${last.name}: wechsle zu diesem Konto, um es rückgängig zu machen.`);
    return;
  }
  undoSteps.pop();
  undoing = true;
  notice('Wird rückgängig gemacht…');
  const left = [...last.records];
  let done = 0,
    elsewhere = 0,
    failed = null;
  const planLeft = [...(last.planDrops || [])];
  while (planLeft.length) {
    const plan = planLeft.at(-1);
    try {
      if (plan.receipt) {
        const record = left.find(r => r.planDrop === plan);
        if (record) {
          const current = await entryForAccount(originalAccount, record.mediaId);
          if (
            !current.onList ||
            current.status !== record.after.status ||
            current.progress !== record.after.progress ||
            current.score !== record.after.score
          )
            throw new Error('Listenstatus wurde inzwischen geändert. Guckplan unverändert.');
        }
        if (auth !== originalAccount) throw new Error('Konto wurde gewechselt.');
        await planDropRequest(
          originalAccount,
          { person: plan.context.person, receipt: plan.receipt, confirmShared: plan.context.confirmShared },
          true
        );
        if (typeof invalidatePlanCache === 'function') invalidatePlanCache();
        if (typeof sheets !== 'undefined') sheets.clear();
      } else if (plan.pending && plan.attempted)
        throw new Error('Im Guckplan nicht angekommen. Bitte zuerst den Guckplan prüfen.');
      planLeft.pop();
    } catch (err) {
      failed = err;
      break;
    }
  }
  while (left.length && !failed) {
    const { mediaId, before, after, entryId, account: originalAccount } = left.at(-1);
    try {
      const account = originalAccount ? accounts.find(a => accountKey(a) === accountKey(originalAccount)) : auth;
      if (!account) throw new Error(`Verbinde ${originalAccount.name}, um die Änderung rückgängig zu machen.`);
      const now = await entryForAccount(account, mediaId);
      if (!now.onList || now.progress !== after.progress || now.status !== after.status || now.score !== after.score)
        elsewhere++;
      else {
        if (before.onList) {
          await saveForAccount(account, mediaId, {
            progress: before.progress,
            status: before.status,
            score: before.score
          });
          if (account === auth) {
            knownEntries.set(mediaId, { progress: before.progress, status: before.status, score: before.score });
            myProgress.set(mediaId, before.progress);
            rememberScoreWrite(mediaId, before.score);
            rememberEntryWrite(mediaId);
          }
        } else {
          if (account.provider === 'mal') {
            if (entryId) await MAL.remove(account, entryId);
            else await MAL.removeMedia(account, mediaId);
          } else
            await anilist(
              'mutation ($id: Int) { DeleteMediaListEntry(id: $id) { deleted } }',
              { id: entryId },
              account.token
            );
          if (account === auth) {
            knownEntries.delete(mediaId);
            scoreWrites.delete(mediaId);
            notOnList.add(mediaId);
            myProgress.delete(mediaId);
            rememberEntryWrite(mediaId);
          }
        }
        invalidateAccount(account);
        if (account === auth) listChanged(mediaId, before.progress || 0, true);
        done++;
      }
    } catch (err) {
      failed = err;
      break;
    }
    left.pop();
    if (left.length) await new Promise(r => setTimeout(r, 700));
  }
  const parts = [];
  if (done) parts.push(last.records.length > 1 ? `Rückgängig für ${done}` : 'Rückgängig gemacht');
  if (elsewhere)
    parts.push(
      `${elsewhere === 1 ? (done || failed ? 'eine Serie wurde' : 'Diese Serie wurde') : `${elsewhere} Serien wurden`} inzwischen woanders geändert und so gelassen`
    );
  if (failed) {
    undoSteps.push({ ...last, records: left, planDrops: planLeft });
    parts.push(
      `${left.length === 1 ? 'eine Serie ist' : `${left.length} Serien sind`} noch rückgängig zu machen (${failed.message})`
    );
  }
  const text = parts.join('; ');
  notice(text.charAt(0).toUpperCase() + text.slice(1) + '.', !!failed);
  if (failed && planLeft.some(p => p.pending))
    offerSyncRetry(
      undoSteps.at(-1),
      left.filter(r => r.retryPlanDrop)
    );
  undoing = false;
  await load(true).catch(() => {});
  if (
    view === originalView &&
    auth === originalAccount &&
    !document.querySelector('dialog[open]') &&
    (document.activeElement === origin || document.activeElement === document.body)
  ) {
    const latest = last.records.at(-1)?.mediaId;
    const button =
      Number.isSafeInteger(latest) &&
      document.querySelector(`#list button.watch[data-media="${latest}"]:not([disabled])`);
    (button || $(listView() ? 'refreshCatchup' : 'viewWeek'))?.focus();
  }
}
document.addEventListener('keydown', e => {
  if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.key.toLowerCase() !== 'z') return;
  if (e.isComposing || e.altKey || document.querySelector('dialog[open]') || typingIn(e)) return;
  e.preventDefault();
  undo();
});
let noticeTimer = null;
let pauseTimer = null;
let pauseUntil = 0;
function clearAniListPause() {
  clearInterval(pauseTimer);
  pauseTimer = null;
  pauseUntil = 0;
}
onAniListPause = until => {
  if (!pendingChanges.size && !bulkSaving && !undoing) return;
  clearAniListPause();
  pauseUntil = until;
  const show = first => {
    if (pauseUntil !== until) return;
    const s = Math.ceil((until - Date.now()) / 1000);
    if (s <= 0 || (!pendingChanges.size && !bulkSaving && !undoing)) {
      clearAniListPause();
      if ($('noticeText').textContent.startsWith('AniList-Pause:')) {
        if (bulkSaving) notice('AniList ist wieder bereit · Speichern läuft weiter…');
        else {
          clearTimeout(noticeTimer);
          $('notice').hidden = true;
        }
      }
      return;
    }
    const waiting = !scoreSaving && pendingChanges.size > 1 ? ` · ${pendingChanges.size} ✓ warten` : '';
    const text = `AniList-Pause: ${scoreSaving ? `Bewertung geht weiter in ${s} s` : `✓ wird in ${s} s gespeichert`}${waiting}`;
    // the rating dialog covers the message bar, so it counts down itself
    if (scoreSaving && $('scoreDlg').open) scoreStatus(text, 'pending');
    // a message that came during the pause is read first; an older one makes room for the countdown
    if (first || $('notice').hidden || $('noticeText').textContent.startsWith('AniList-Pause:')) notice(text);
  };
  show(true);
  if (pauseUntil === until) pauseTimer = setInterval(show, 250);
};
let requestsPerTick = 2;
function ticksLeft() {
  if (auth?.provider === 'mal' || !aniLimit.limit || !Number.isFinite(aniLimit.remaining)) return '';
  const n = Math.floor(aniLimit.remaining / requestsPerTick);
  return n > 5 ? '' : n > 0 ? ` · noch ${n} bis zur Pause` : ' · der nächste ✓ wartet kurz auf AniList';
}
function notice(text, withUndo = false) {
  movesUndo = null;
  delayUndo = null;
  $('noticeText').textContent = text;
  $('noticeUndo').hidden = !withUndo;
  $('noticeUndo').textContent = 'Rückgängig';
  $('noticeRetry').hidden = true;
  $('noticeRetry').textContent = 'Abgleich wiederholen';
  $('noticeStop').hidden = !bulkSaving;
  $('noticeStop').disabled = bulkStopRequested;
  $('noticeStop').textContent = bulkStopRequested ? 'Wird gestoppt…' : 'Stoppen';
  $('notice').hidden = false;
  clearTimeout(noticeTimer);
  if (!bulkSaving)
    noticeTimer = setTimeout(
      () => {
        $('notice').hidden = true;
      },
      withUndo ? 20000 : 5000
    );
}
$('noticeUndo').onclick = () => (delayUndo ? undoDelay() : movesUndo ? undoMove() : undo());
$('noticeStop').onclick = () => {
  if (!bulkSaving || bulkStopRequested) return;
  bulkStopRequested = true;
  $('noticeStop').disabled = true;
  $('noticeStop').textContent = 'Wird gestoppt…';
  $('noticeText').textContent = 'Stoppt nach der laufenden Serienänderung…';
};
const rowTitle = el => el.closest('.shared, .row')?.querySelector('.title')?.textContent.trim() || 'Serie';
const failedTicks = new Map();
const tickKey = (mediaId, episode) => JSON.stringify([accountKey(auth), mediaId, episode]);
// Ticks are written down here before they are sent and leave once saved, so a reload during the AniList pause loses
// none. Ticks AniList / MyAnimeList couldn't take right now (offline, busy, rate limit) stay and are sent
// on their own once the list answers again (back online, every minute, on the next visit). Per account and show,
// the newest wins; before sending, the list is read: changed elsewhere meanwhile → left alone, already there → done.
const TICK_QUEUE = 'tickQueueV1';
const queuedTicks = () =>
  stash.json(TICK_QUEUE, []).filter(q => q && Number.isInteger(q.mediaId) && Number.isInteger(q.progress));
const queuedTick = mediaId => auth && queuedTicks().find(q => q.account === accountKey(auth) && q.mediaId === mediaId);
const saveTickQueue = list => (list.length ? stash.set(TICK_QUEUE, JSON.stringify(list)) : stash.drop(TICK_QUEUE));
// a failure that may pass on its own: no answer, rate limit, server trouble (not: login expired, a refused change)
const temporary = err =>
  !err?.status
    ? !/Anmeldung|ID|geändert|noch gespeichert/i.test(err?.message || '')
    : err.status === 429 || err.status >= 500;
const unqueueTick = (account, mediaId) => {
  const list = queuedTicks(),
    rest = list.filter(q => !(q.account === accountKey(account) && q.mediaId === mediaId));
  if (rest.length < list.length) saveTickQueue(rest);
};
function queueTick(mediaId, progress, base, add, bulk = false) {
  const account = accountKey(auth);
  saveTickQueue([
    ...queuedTicks().filter(q => !(q.account === account && q.mediaId === mediaId)),
    { account, mediaId, progress, base, add: !!add, at: Date.now(), ...(bulk && { bulk }) }
  ]);
  startTickRetries();
}
let tickRetryTimer = null,
  flushingTicks = false;
function startTickRetries() {
  if (!tickRetryTimer && queuedTicks().length) tickRetryTimer = setInterval(flushTickQueue, 60000);
}
async function flushTickQueue() {
  if (!auth || flushingTicks || bulkSaving || undoing || navigator.onLine === false) return;
  const account = auth;
  const mine = queuedTicks().filter(q => q.account === accountKey(account));
  if (!mine.length) {
    if (!queuedTicks().length) {
      clearInterval(tickRetryTimer);
      tickRetryTimer = null;
    }
    return;
  }
  flushingTicks = true;
  const sent = [],
    dropped = [];
  try {
    for (const q of mine) {
      if (auth !== account || bulkSaving || undoing) break;
      if (pendingChanges.has(q.mediaId)) continue; // this tab is sending it right now
      try {
        const now = await entryForAccount(account, q.mediaId);
        // Account switches and a newer queue item can arrive during the remote read.
        if (auth !== account || bulkSaving || undoing) break;
        if (queuedTick(q.mediaId)?.at !== q.at || pendingChanges.has(q.mediaId)) continue;
        const at = now.onList ? now.progress || 0 : 0;
        if (at === q.progress || (at >= q.progress && q.progress >= q.base)) {
          setOwnEntry(q.mediaId, { progress: at, status: now.status, score: now.score }, scoreVersion);
          listChanged(q.mediaId, at, true); // the saved list still has the old progress
          sent.push(q);
          continue;
        } // already there
        if (at !== q.base) {
          dropped.push(q);
          continue;
        } // changed elsewhere meanwhile: not overwritten
        await change(q.mediaId, { progress: q.progress, status: q.add ? 'CURRENT' : undefined });
        sent.push(q);
      } catch (err) {
        if (auth !== account) break;
        if (temporary(err)) break; // still unreachable: next try later
        dropped.push(q);
      }
    }
  } finally {
    const id = q => `${q.account}|${q.mediaId}|${q.at}`,
      done = new Set([...sent, ...dropped].map(id));
    saveTickQueue(queuedTicks().filter(q => !done.has(id(q)))); // a newer tick queued meanwhile stays
    flushingTicks = false;
  }
  if (sent.length || dropped.length) {
    notice(
      [
        sent.length ? `${sent.length === 1 ? 'Ein Haken wurde' : sent.length + ' Haken wurden'} nachgetragen.` : '',
        dropped.length
          ? `${dropped.length === 1 ? 'Ein Haken wurde' : dropped.length + ' Haken wurden'} nicht nachgetragen: die Liste wurde inzwischen woanders geändert.`
          : ''
      ]
        .filter(Boolean)
        .join(' ')
    );
    load(true);
  }
}
addEventListener('online', () => flushTickQueue());
setTimeout(() => {
  startTickRetries();
  flushTickQueue();
}, 4000);
// right after a tick, an ↩ next to it for a few seconds takes it back (the same as "Rückgängig" in the notice)
const TICK_UNDO_MS = 10000;
let lastTick = null;
const tickUndo = mediaId =>
  lastTick?.mediaId === mediaId && Date.now() < lastTick.until && undoSteps.at(-1) === lastTick.step
    ? '<button type="button" class="tick-undo" data-tick-undo title="Haken zurücknehmen" aria-label="Haken zurücknehmen">↩</button>'
    : '';
$('list').addEventListener('click', e => {
  if (!e.target.closest('[data-tick-undo]')) return;
  e.stopPropagation();
  if (undoSteps.at(-1) === lastTick?.step) {
    lastTick = null;
    document.querySelectorAll('#list .tick-undo, #list .tick-gone').forEach(x => x.remove());
    undo();
  }
});
const watchButton = (mediaId, episode, add = false) => {
  // signed out: a faint ✓ says that ticking exists and opens the account menu to connect a list
  if (!auth)
    return '<button type="button" class="watch ghost" data-connect title="Zum Abhaken AniList oder MyAnimeList verbinden" aria-label="Zum Abhaken AniList oder MyAnimeList verbinden">✓</button>';
  const failed = failedTicks.has(tickKey(mediaId, episode)),
    queued = queuedTick(mediaId);
  const state = queued ? ' queued' : failed ? ' save-failed' : (myProgress.get(mediaId) || 0) >= episode ? ' done' : '';
  const account = auth.name ? `${listService()} · ${auth.name}` : listService();
  const title = queued
    ? `Wird gesendet, sobald ${listService()} wieder erreichbar ist (${account})`
    : failed
      ? `Nicht gespeichert · Nochmal versuchen (${account})`
      : `Folge ${episode} gesehen (${account})`;
  return `${tickUndo(mediaId)}<button class="watch${state}" data-media="${mediaId}" data-ep="${episode}"${add ? ' data-add="1"' : ''}
    title="${esc(title)}" aria-label="${esc(title)}" aria-pressed="${state === ' done'}">${queued ? '⏳' : failed ? '↻' : '✓'}</button>`;
};
const before = new Map();
$('list').addEventListener('click', e => {
  const step = e.target.closest('[data-step]');
  if (!step) return;
  const box = step.closest('.ep-stepper'),
    first = Number(box.dataset.first),
    out = Number(box.dataset.out);
  const least = box.dataset.removable ? 0 : 1;
  const count = Math.min(
    out - first + 1,
    Math.max(least, Number(box.querySelector('.ep-count').textContent) + Number(step.dataset.step))
  );
  box.querySelector('.ep-count').textContent = count;
  box.querySelector('[data-step="-1"]').disabled = count <= least;
  box.querySelector('[data-step="1"]').disabled = count >= out - first + 1;
  // the ✓ next to it saves up to this episode; at 0 a ✕ takes its place and removes the show from the list
  const watch = box.parentElement.querySelector(':scope > .watch');
  let remove = box.parentElement.querySelector(':scope > .remove-entry');
  if (count === 0 && watch && !remove) {
    remove = Object.assign(document.createElement('button'), {
      type: 'button',
      className: 'remove-entry',
      textContent: '✕'
    });
    remove.dataset.media = watch.dataset.media;
    remove.title = `Von deiner ${listService()}-Liste entfernen`;
    remove.setAttribute('aria-label', remove.title);
    watch.after(remove);
  }
  if (watch) watch.hidden = count === 0;
  if (remove && count > 0) remove.remove();
  if (watch && count > 0) {
    watch.dataset[watch.dataset.addedWatch ? 'addedEpisode' : 'ep'] = first + count - 1;
    watch.title = `Bis Folge ${first + count - 1} gesehen (${watch.dataset.addedWatch ? 'in diesem Browser' : listService()})`;
    watch.setAttribute('aria-label', watch.title);
  }
});
// ✕ (episodes set to 0): the show comes off the connected list, progress included, after a "Sicher?"
async function removeFromList(mediaId) {
  if (auth.provider === 'mal') await MAL.removeMedia(auth, mediaId);
  else {
    const entry = (await anilistAsMe('query ($id: Int) { Media(id: $id) { mediaListEntry { id } } }', { id: mediaId }))
      .Media?.mediaListEntry;
    if (entry?.id)
      await anilistAsMe('mutation ($id: Int) { DeleteMediaListEntry(id: $id) { deleted } }', { id: entry.id });
  }
  knownEntries.delete(mediaId);
  myProgress.delete(mediaId);
  rememberEntryWrite(mediaId);
  notOnList.add(mediaId);
  invalidateAccount(auth);
}
$('list').addEventListener('click', async e => {
  const b = e.target.closest('.remove-entry');
  if (!b || !auth || b.disabled) return;
  const mediaId = Number(b.dataset.media),
    title = rowTitle(b),
    account = `${listService()} ${auth.name}`;
  if (
    !(await askConfirm(
      `„${title}“ von deiner ${listService()}-Liste entfernen? Der Eintrag mit deinem Fortschritt wird gelöscht.`,
      'Entfernen'
    ))
  )
    return;
  b.disabled = true;
  try {
    await removeFromList(mediaId);
    logSync({ mediaId, title, account, ok: true, removed: true, from: 'catchup' });
    notice(`${title} von ${listService()} entfernt.`);
  } catch (err) {
    b.disabled = false;
    logSync({ mediaId, title, account, ok: false, error: err.message, note: 'Entfernen' });
    notice(`${title} nicht entfernt: ${err.message}. Du kannst es nochmal versuchen.`);
    return;
  }
  load(true);
});
// after a tick the card stays a moment with "✓ Gespeichert" before the list changes, and right after it changed
// a click is ignored briefly: the next show may just have slid under the pointer
const TICK_HOLD_MS = 900,
  TICK_SETTLE_MS = 500;
let tickSettledAt = 0;
$('list').addEventListener('click', async e => {
  const b = e.target.closest('.watch');
  if (
    !b ||
    b.dataset.localWatch ||
    b.dataset.addedWatch ||
    !auth ||
    b.disabled ||
    bulkSaving ||
    pendingChanges.has(Number(b.dataset.media)) ||
    b.dataset.select
  )
    return;
  if (Date.now() < tickSettledAt) {
    e.preventDefault();
    return;
  }
  const mediaId = Number(b.dataset.media),
    episode = Number(b.dataset.ep);
  if (b.classList.contains('queued')) {
    flushTickQueue();
    return;
  }
  const key = tickKey(mediaId, episode);
  const current = myProgress.get(mediaId) || 0;
  const retry = failedTicks.get(key);
  if (retry && retry.current !== current) {
    failedTicks.delete(key);
    notice('Deine Liste hat sich inzwischen geändert. Schau kurz, ob die Folge noch stimmt.');
    load(true);
    return;
  }
  let progress;
  if (retry) progress = retry.progress;
  else if (current >= episode) progress = before.has(mediaId) ? before.get(mediaId) : episode - 1;
  else {
    before.set(mediaId, current);
    progress = episode;
  }
  b.disabled = true;
  const title = rowTitle(b);
  const account = auth;
  queueTick(mediaId, progress, current, b.dataset.add);
  try {
    const sent = aniLimit.count;
    const record = await change(mediaId, { progress, status: b.dataset.add ? 'CURRENT' : undefined });
    failedTicks.delete(key);
    if (aniLimit.count > sent) requestsPerTick = aniLimit.count - sent;
    const first = (record.before.progress || 0) + 1;
    const result =
      progress > first
        ? `Folgen ${first}–${progress} als gesehen markiert`
        : progress >= first
          ? `Folge ${progress} gesehen`
          : `Fortschritt auf ${progress} gesetzt`;
    const undoStep = remember([record], `${title}: ${result}${ticksLeft()}`);
    if (record.after.status === 'COMPLETED' && record.before.status !== 'COMPLETED' && !record.after.score) {
      // The confirmed completion is already known; avoid a competing completed-list fetch while rating.
      if (!toScore.some(t => t.media.id === mediaId)) {
        const media = watchingShows.find(m => m.id === mediaId) || { id: mediaId, title: { english: title } };
        toScore.unshift({ media, completed: new Date() });
      }
      setScoreNav();
      openScore(mediaId, title);
    }
    const row = b.closest('.row');
    if (row) {
      row.classList.add('just-saved');
      row.insertAdjacentHTML(
        'beforeend',
        `<span class="saved-tag" role="status">✓ ${progress >= first ? 'Gespeichert' : 'Zurückgesetzt'}</span>`
      );
      await new Promise(r => setTimeout(r, TICK_HOLD_MS));
    }
    if (undoStep && undoSteps.at(-1) === undoStep) {
      lastTick = {
        mediaId,
        step: undoStep,
        until: Date.now() + TICK_UNDO_MS,
        title,
        result,
        at: [...document.querySelectorAll('#list .row')].indexOf(row)
      };
      const step = lastTick.step;
      setTimeout(() => {
        if (lastTick?.step !== step) return;
        lastTick = null;
        document.querySelectorAll('#list .tick-undo, #list .tick-gone').forEach(x => x.remove());
      }, TICK_UNDO_MS);
    }
  } catch (err) {
    if (temporary(err)) {
      notice(
        `${title}: ${listService()} ist gerade nicht erreichbar. Der Haken wird automatisch gesendet, sobald es wieder geht.`
      );
    } else {
      unqueueTick(account, mediaId);
      failedTicks.set(key, { current, progress });
      b.title = 'Nicht gespeichert · Nochmal versuchen';
      notice(
        err.status === 401
          ? `${title}: nicht gespeichert, die Anmeldung ist abgelaufen. Bitte neu verbinden.`
          : `${title}: nicht gespeichert. Versuchs in einer Minute nochmal.`
      );
    }
  }
  await load(true);
  // the show left the list (all caught up, or hidden as watched): a slim line in its place keeps ↩ at hand
  if (
    lastTick?.mediaId === mediaId &&
    tickUndo(mediaId) &&
    !document.querySelector(`#list .watch[data-media="${mediaId}"]`)
  ) {
    const line = document.createElement('div');
    line.className = 'tick-gone';
    line.innerHTML = html`<span>✓ ${lastTick.title}: ${lastTick.result}</span
      ><button type="button" class="pill" data-tick-undo>↩ Rückgängig</button>`;
    const spot = document.querySelectorAll('#list .row')[lastTick.at];
    spot ? (spot.closest('.shared') || spot).before(line) : $('list').append(line);
  }
  tickSettledAt = Date.now() + TICK_SETTLE_MS;
});
const SMILEYS = ['🙁', '😐', '🙂'];
const scoreFormat = () => auth?.scoreFormat || 'POINT_10_DECIMAL';
const showScore = score =>
  scoreFormat() === 'POINT_5'
    ? '★'.repeat(score)
    : scoreFormat() === 'POINT_3'
      ? SMILEYS[score - 1] || score
      : String(score);
const scoreButton = mediaId => {
  const score = knownEntries.get(mediaId)?.score;
  return `<button class="score${score ? ' scored' : ''}" data-score-media="${mediaId}" title="${score ? 'Bewertung ändern' : 'Bewerten'} auf ${listService()}">${score ? esc(showScore(score)) : '★ Bewerten'}</button>`;
};
// "Bewertung im Plan" (Einstellungen › Verhalten, off unless chosen): your score as a small box next to the stream
// button of your own shows; a click opens the score window
const planScoreBox = (mediaId, who) => {
  if (!mediaId || !auth?.name || !$('planScore').checked || !ownShow(mediaId, who)) return '';
  const score = knownEntries.get(mediaId)?.score;
  if (score && knownEntries.get(mediaId)?.status === 'COMPLETED') return '';
  return `<button type="button" class="plan-score${score ? ' scored' : ''}" data-score-media="${mediaId}" title="${score ? 'Deine Bewertung, ändern' : 'Bewerten'} auf ${listService()}" aria-label="${score ? `Bewertung ${esc(String(showScore(score)))}, ändern` : 'Bewerten'}">${score ? esc(showScore(score)) : '☆'}</button>`;
};
$('planScore').checked = stash.get('planScore') === '1';
$('planScore').onchange = () => {
  stash.set('planScore', $('planScore').checked ? '1' : '0');
  if (view === 'week') load(false);
};
// asked once, on the first visit with a connected list after the box came out
function askPlanScore() {
  if (!auth?.name || stash.get('planScore') !== null || document.querySelector('dialog[open]')) return;
  $('planScoreAsk').showModal();
}
$('planScoreAsk').addEventListener('close', () => {
  const on = $('planScoreAsk').returnValue === 'yes';
  $('planScore').checked = on;
  $('planScore').onchange();
});
let scoring = null;
function openScore(mediaId, title) {
  if (scoreSaving) {
    if (scoreSaving.mediaId === mediaId && !$('scoreDlg').open) $('scoreDlg').showModal();
    return;
  }
  scoring = { mediaId, title };
  showSettings(false);
  showMenu('accountMenu', 'accountButton', false);
  const format = scoreFormat();
  const current = knownEntries.get(mediaId)?.score || 0;
  $('scoreName').textContent = title;
  $('scoreService').textContent = 'Bewertung';
  $('scoreService').title = `Abgeschlossen. Deine Bewertung auf ${listService()}`;
  scoreStatus('');
  $('scoreRetry').hidden = true;
  $('scoreTroddl').href = 'troddl.html#write=' + mediaId;
  $('scoreClear').hidden = !current;
  $('scoreSave').hidden = !['POINT_100', 'POINT_10_DECIMAL'].includes(format);
  const box = $('scoreInput');
  if (format === 'POINT_100' || format === 'POINT_10_DECIMAL') {
    const max = format === 'POINT_100' ? 100 : 10;
    box.innerHTML = `<input id="scoreValue" type="number" min="${max === 100 ? 1 : 0.5}" max="${max}" step="${max === 100 ? 1 : 0.5}"
      inputmode="decimal" value="${current || ''}" placeholder="${max === 100 ? 1 : 0.5}–${max}" aria-label="Bewertung von ${max}"><span class="muted">/ ${max}</span>`;
  } else {
    const values = { POINT_10: 10, POINT_5: 5, POINT_3: 3 }[format] || 10;
    box.innerHTML = Array.from({ length: values }, (_, i) => i + 1)
      .map(
        v =>
          `<button type="button" class="pill${v === current ? ' primary' : ''}" data-score="${v}">${esc(format === 'POINT_5' ? v + '★' : showScore(v))}</button>`
      )
      .join('');
  }
  // walking through all unrated shows ("Bewerten" next to Catch-up): "1 von 3" and Überspringen
  $('scoreSkip').hidden = !scoreQueue;
  if (scoreQueue)
    $('scoreService').textContent =
      `Bewertung · ${scoreQueue.done + 1} von ${scoreQueue.done + scoreQueue.left.length}`;
  $('scoreDlg').showModal();
  $('scoreValue')?.focus();
  showEarlierScore(scoring);
}
// AB6: a sequel shows the own score of the season before it, in the line that is there anyway (nothing under the
// pointer moves when AniList answers). A hint only: without an answer the line stays as it is.
const earlierScores = new Map();
async function showEarlierScore(now) {
  const account = auth;
  if (!account || account.provider === 'mal') return;
  const key = account.name + ':' + now.mediaId;
  try {
    if (!earlierScores.has(key)) {
      const { Media } = await anilistAsMe(
        'query ($id: Int) { Media(id: $id) { relations { edges { relationType(version: 2) node { id type title { romaji english } mediaListEntry { score } } } } } }',
        { id: now.mediaId },
        account,
        { retries: 0, timeout: 8000 }
      );
      earlierScores.set(
        key,
        (Media?.relations?.edges || []).find(
          e => e.relationType === 'PREQUEL' && e.node?.type === 'ANIME' && e.node.mediaListEntry?.score
        )?.node || null
      );
    }
  } catch {
    return;
  }
  const before = earlierScores.get(key);
  if (!before || scoring !== now || auth !== account || !$('scoreDlg').open) return;
  const note = document.createElement('span');
  note.textContent = ' · Vorgänger: ' + showScore(before.mediaListEntry.score);
  note.title = `Deine Bewertung für ${showName(before)}`;
  $('scoreService').append(note);
}
let scoreQueue = null;
function nextScore() {
  const next = scoreQueue?.left[0];
  if (!next) {
    scoreQueue = null;
    if ($('scoreDlg').open) $('scoreDlg').close();
    return;
  }
  if ($('scoreDlg').open) $('scoreDlg').close();
  openScore(next.media.id, showName(next.media));
}
// "Bewerten", a view next to Catch-up: finished shows still without a score, and what you're watching (its score counts
// at the Börse)
const showName = m => m.title.english || m.title.romaji;
function drawRateList() {
  if (view !== 'score') return;
  const back = '<button type="button" class="pill" data-back-to-week>Zurück zum Zeitplan</button>';
  if (!auth?.name) {
    $('list').innerHTML =
      back +
      '<div class="status">Bewerten geht mit deinem AniList- oder MyAnimeList-Konto.<div class="status-actions"><button type="button" class="pill" data-connect>Konto verbinden</button></div></div>';
    return;
  }
  const unscored = unscoredShows(),
    watching = watchingShows
      .filter(m => knownEntries.get(m.id)?.status !== 'COMPLETED')
      .sort((a, b) => showName(a).localeCompare(showName(b)));
  const row = m => `<li><span>${esc(showName(m))}</span>${scoreButton(m.id)}</li>`;
  $('list').innerHTML =
    `${back}<section class="rate-view"><p class="muted">Deine Bewertung auf AniList oder MAL. Auf AniList zählt sie auch bei laufenden Serien an der Börse.</p>${
      (unscored.length
        ? `<h3>Beendet, noch ohne Bewertung${unscored.length > 1 ? ' <button type="button" class="pill" data-rate-all>Nacheinander</button>' : ''}</h3><ul>${unscored.map(t => row(t.media)).join('')}</ul>`
        : '') + (watching.length ? `<h3>Am Schauen</h3><ul>${watching.map(row).join('')}</ul>` : '') ||
      `<p class="muted">Nichts zu bewerten: keine laufende Serie und keine beendete der letzten ${TO_SCORE_DAYS} Tage ohne Bewertung.</p>`
    }</section>`;
  syncSavingButtons();
}
$('viewScore').onclick = () => switchView('score');
// before the plan's own score buttons (registered below), which look for a plan row's title
$('list').addEventListener('click', e => {
  if (!e.target.closest('.rate-view')) return;
  e.stopImmediatePropagation();
  if (e.target.closest('[data-rate-all]')) {
    if (scoreSaving) return;
    scoreQueue = { done: 0, left: unscoredShows() };
    nextScore();
    return;
  }
  const b = e.target.closest('[data-score-media]');
  if (b) openScore(Number(b.dataset.scoreMedia), b.closest('li').firstElementChild.textContent);
});
$('scoreSkip').onclick = () => {
  if (scoreSaving || !scoreQueue) return;
  scoreQueue.left.shift();
  scoreQueue.done++;
  nextScore();
};
function scoreStatus(text, state = '') {
  $('scoreMsg').textContent = text;
  $('scoreMsg').dataset.state = state;
}
function lockScoreDialog(locked) {
  for (const button of $('scoreInput').querySelectorAll('button, input')) button.disabled = locked;
  for (const id of ['scoreSave', 'scoreClear', 'scoreSkip']) $(id).disabled = locked;
  $('scoreRetry').hidden = true;
  $('scoreLater').textContent = locked ? 'Im Hintergrund' : 'Später';
}
function dismissScore() {
  scoreQueue = null;
  // during a pause the countdown is already in the message bar
  if (scoreSaving && !pauseTimer) {
    notice(`${scoreSaving.title}: Bewertung wird im Hintergrund gespeichert …`);
    clearTimeout(noticeTimer);
  }
}
$('scoreLater').onclick = dismissScore;
$('scoreDlg').addEventListener('cancel', dismissScore);
async function saveScore(score) {
  if (!scoring || !auth || scoreSaving || accountLoading || bulkSaving || undoing) return;
  const { mediaId, title } = scoring;
  const attempt = { mediaId, title, account: auth };
  scoreSaving = attempt;
  lockScoreDialog(true);
  const phase = state => {
    const label = {
      progress: 'Warte auf das Speichern des Folgenfortschritts …',
      saving: `Bewertung wird auf ${listService()} gespeichert …`,
      limit: 'AniList-Anfragelimit erreicht. Bewertung wartet …',
      retry: 'AniList antwortet noch nicht. Neuer Versuch …',
      sync: 'Bewertung gespeichert. Listenabgleich läuft …'
    }[state];
    scoreStatus(label, 'pending');
  };
  syncSavingButtons();
  try {
    if (pendingChanges.has(mediaId)) {
      phase('progress');
      await new Promise(resolve => {
        attempt.resume = resolve;
      });
    }
    if (auth !== attempt.account) throw new Error('Das Konto wurde gewechselt.');
    phase('saving');
    const record = await change(mediaId, { score }, phase);
    scoreSaving = null;
    lockScoreDialog(false);
    if (scoreQueue?.left[0]?.media.id === mediaId) {
      scoreQueue.left.shift();
      scoreQueue.done++;
    }
    if (scoreQueue?.left.length && $('scoreDlg').open) nextScore();
    else {
      scoreQueue = null;
      if ($('scoreDlg').open) $('scoreDlg').close();
    }
    toScore = toScore.filter(t => t.media.id !== mediaId || !score);
    setScoreNav();
    drawRateList();
    remember(
      [record],
      score ? `${title}: Bewertung ${showScore(record.after.score)} gespeichert` : `${title}: Bewertung entfernt`
    );
    load(true);
  } catch (e) {
    scoreSaving = null;
    lockScoreDialog(false);
    const message = 'Bewertung nicht bestätigt. ' + notSaved(e);
    scoreStatus(message, 'error');
    const retry = $('scoreRetry');
    retry.hidden = false;
    retry.onclick = () => saveScore(score);
    if (!$('scoreDlg').open) {
      notice(`${title}: ${message}`);
      clearTimeout(noticeTimer);
      const button = $('noticeRetry');
      button.hidden = false;
      button.textContent = 'Nochmal versuchen';
      button.onclick = () => {
        if (auth !== attempt.account) return;
        openScore(mediaId, title);
        saveScore(score);
      };
    }
  } finally {
    syncSavingButtons();
  }
}
$('list').addEventListener('click', e => {
  const b = e.target.closest('[data-score-media]');
  if (b && auth) openScore(Number(b.dataset.scoreMedia), rowTitle(b));
});
$('scoreInput').addEventListener('click', e => {
  const b = e.target.closest('[data-score]');
  if (b) saveScore(Number(b.dataset.score));
});
$('scoreSave').onclick = () => {
  const input = $('scoreValue');
  if (!input) return;
  const v =
    Math.round(Number(input.value.replace(',', '.')) * (input.step === '1' ? 1 : 10)) / (input.step === '1' ? 1 : 10);
  if (!input.value || !(v >= Number(input.min) && v <= Number(input.max))) {
    $('scoreMsg').textContent = `Eine Bewertung von ${input.min} bis ${input.max}.`;
    return;
  }
  saveScore(v);
};
$('scoreDlg').addEventListener('keydown', e => {
  if (e.key === 'Enter' && e.target.id === 'scoreValue') {
    e.preventDefault();
    $('scoreSave').click();
  }
  // Q6: with score buttons (10, 5 or 3 steps) a digit picks one, 0 stands for 10
  const pick = /^\d$/.test(e.key) && $('scoreInput').querySelector(`[data-score="${e.key === '0' ? 10 : e.key}"]`);
  if (pick && !e.target.closest('input, textarea')) {
    e.preventDefault();
    pick.click();
  }
});
$('scoreClear').onclick = () => saveScore(0);
// a trash can: drops the show from the connected list (asks "Sicher?" first)
const DROP_ICON =
  '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M5.5 7l1 12a2 2 0 0 0 2 2h7a2 2 0 0 0 2-2l1-12M9 7V4.5A1.5 1.5 0 0 1 10.5 3h3A1.5 1.5 0 0 1 15 4.5V7"/></svg>';
const dropButton = (mediaId, context = null) =>
  knownEntries.get(mediaId)?.status === 'DROPPED'
    ? '<span class="drop dropped" title="Auf AniList gedroppt">Gedroppt</span>'
    : knownEntries.get(mediaId)?.status === 'COMPLETED'
      ? knownEntries.get(mediaId)?.score
        ? '<div class="drop-space"></div>'
        : scoreButton(mediaId)
      : `<button class="drop drop-icon" data-media="${mediaId}"${context ? ` data-plan-drop="${esc(JSON.stringify(context))}"` : ''} title="Auf ${listService()} droppen" aria-label="Droppen">${DROP_ICON}</button>`;
$('list').addEventListener('click', async e => {
  const b = e.target.closest('.drop');
  if (!b || !auth || b.disabled || undoing || bulkSaving) return;
  if (!b.dataset.sure) {
    b.dataset.sure = '1';
    b.textContent = 'Sicher?';
    setTimeout(() => {
      if (b.isConnected && !b.disabled) {
        delete b.dataset.sure;
        b.innerHTML = DROP_ICON;
      }
    }, 4000);
    return;
  }
  b.disabled = true;
  const title = rowTitle(b);
  try {
    const account = auth,
      mediaId = Number(b.dataset.media);
    let context = null;
    try {
      if (planDropEnabled() && b.dataset.planDrop) context = JSON.parse(b.dataset.planDrop);
    } catch {}
    context = confirmPlanDropContext(context);
    const record = await change(mediaId, { status: 'DROPPED' });
    let message = title + ' gedroppt';
    if (auth !== account) {
      notice(message + ' · Konto gewechselt; Guckplan unverändert.');
      return;
    }
    if (context) {
      pendingChanges.add(mediaId);
      syncSavingButtons();
      try {
        attachPlanDrop(record, context, account);
        const result = await record.retryPlanDrop();
        logPlanDrop(record, true);
        message += result.unchanged ? ' · Guckplan bereits Nein' : ' · Guckplan aktualisiert';
      } catch (err) {
        logPlanDrop(record, false, err.message);
        message += ' · Guckplan nicht bestätigt: ' + err.message;
      } finally {
        pendingChanges.delete(mediaId);
        syncSavingButtons();
      }
    }
    remember([record], message);
  } catch (err) {
    delete b.dataset.sure;
    b.innerHTML = DROP_ICON;
    b.disabled = false;
    notice(`${title} nicht gedroppt: ${err.message}. Du kannst es nochmal versuchen.`);
    return;
  }
  load(true);
});
const planDropSetting = $('planDropSync');
if (planDropSetting) {
  planDropSetting.checked = planDropEnabled();
  planDropSetting.onchange = () => stash.set('planDropSync', planDropSetting.checked ? '1' : '0');
}
let catchupTargets = [];
let catchupSeasonTargets = new Map();
let selecting = false;
let revealMarkBar = false;
// List progress is sequential. Selecting episode N includes all earlier open episodes of that show.
const catchupSelected = new Map();
const catchupBase = id => Number(catchupById.get(id)?.progress) || 0;
function selectedCatchupTargets() {
  return catchupTargets.flatMap(t => {
    const progress = Math.min(t.progress, catchupSelected.get(t.mediaId) || 0);
    return progress > catchupBase(t.mediaId) ? [{ ...t, progress }] : [];
  });
}
function catchupAllSelected() {
  return catchupTargets.every(t => (catchupSelected.get(t.mediaId) || 0) >= t.progress);
}
const markAllLabel = () => {
  const count = selectedCatchupTargets().reduce((sum, t) => sum + t.progress - catchupBase(t.mediaId), 0);
  return `${count} ${count === 1 ? 'Folge' : 'Folgen'} gesehen ✓`;
};
function refreshCatchupSelection() {
  for (const button of $('list').querySelectorAll('[data-select][data-select-ep]')) {
    const checked = (catchupSelected.get(Number(button.dataset.select)) || 0) >= Number(button.dataset.selectEp);
    button.classList.toggle('done', checked);
    button.setAttribute('aria-pressed', String(checked));
  }
  const all = $('selectAllCatchup');
  if (all) all.textContent = catchupAllSelected() ? 'Keine auswählen' : 'Alle auswählen';
  const b = $('markAll');
  if (b) {
    b.textContent = markAllLabel();
    b.disabled = !selectedCatchupTargets().length || bulkSaving || !!pendingChanges.size;
  }
}
$('list').addEventListener('click', e => {
  if (!selecting) return;
  if (e.target.closest('#selectAllCatchup')) {
    if (catchupAllSelected()) {
      catchupSelected.clear();
    } else {
      for (const t of catchupTargets) catchupSelected.set(t.mediaId, t.progress);
    }
    refreshCatchupSelection();
    return;
  }
  const b = e.target.closest('[data-select][data-select-ep]');
  if (!b) return;
  const id = Number(b.dataset.select);
  const ep = Number(b.dataset.selectEp);
  const target = catchupTargets.find(t => t.mediaId === id);
  if (!target || ep <= catchupBase(id) || ep > target.progress) return;
  const selected = (catchupSelected.get(id) || 0) >= ep;
  catchupSelected.set(id, selected ? ep - 1 : ep);
  refreshCatchupSelection();
});
$('list').addEventListener('click', e => {
  if (!e.target.closest('#cancelMark')) return;
  selecting = false;
  load(true);
});
$('markAllStart').onclick = () => {
  if (!auth || $('markAllStart').disabled) return;
  selecting = true;
  revealMarkBar = true;
  catchupSelected.clear();
  load(true);
};
$('list').addEventListener('click', async e => {
  const b = e.target.closest('#markAll');
  if (!b || !auth || b.disabled || bulkSaving || pendingChanges.size) return;
  b.disabled = true;
  const targets = selectedCatchupTargets();
  if (!targets.length) return;
  beginBulkSave(targets.length, targets);
  selecting = false;
  const records = [];
  let stopped = '';
  for (const [i, { mediaId, progress, add }] of targets.entries()) {
    if (bulkStopRequested) break;
    b.textContent = `Speichert ${i + 1}/${targets.length}…`;
    notice(b.textContent);
    try {
      records.push(await change(mediaId, { progress, status: add ? 'CURRENT' : undefined }));
    } catch (err) {
      stopped = err.message;
      break;
    }
    await new Promise(r => setTimeout(r, 700));
  }
  const cancelled = endBulkSave();
  finishBulkSave(records, targets.length, 'Serien', stopped, cancelled);
  load(true);
});
// "Alle gesehen" for one catch-up season. Keep the global bulk action unchanged.
$('list').addEventListener('click', async e => {
  const b = e.target.closest('[data-mark-season]');
  if (b?.closest('summary')) e.preventDefault(); // the button sits in the season's heading: don't fold it
  if (
    !b ||
    !auth ||
    b.disabled ||
    bulkSaving ||
    pendingChanges.size ||
    view !== 'catchup' ||
    friendList.value ||
    !listUser() ||
    auth.name?.toLowerCase() !== listUser().toLowerCase()
  )
    return;
  const season = b.dataset.markSeason;
  const targets = catchupSeasonTargets.get(season) || [];
  if (!targets.length) return;
  b.disabled = true;
  beginBulkSave(targets.length, targets);
  const records = [];
  let stopped = '';
  for (const [i, { mediaId, progress, add }] of targets.entries()) {
    if (bulkStopRequested) break;
    b.textContent = `Speichert ${i + 1}/${targets.length} …`;
    notice(b.textContent);
    try {
      records.push(await change(mediaId, { progress, status: add ? 'CURRENT' : undefined }));
    } catch (err) {
      stopped = err.message;
      break;
    }
    await new Promise(r => setTimeout(r, 700));
  }
  const cancelled = endBulkSave();
  finishBulkSave(records, targets.length, 'Serien in ' + catchupSeasonLabel(season), stopped, cancelled);
  load(true);
});
// "Alle gesehen" on today's heading: every open tick of the day, one after the other (Rückgängig takes them all back)
$('list').addEventListener('click', async e => {
  const b = e.target.closest('[data-day-watched]');
  if (!b || !auth || b.disabled || bulkSaving || pendingChanges.size) return;
  const targets = new Map();
  for (const w of b.closest('.day').querySelectorAll('.watch:not(.done):not([data-select])')) {
    const mediaId = Number(w.dataset.media),
      progress = Number(w.dataset.ep);
    if (mediaId && progress > (targets.get(mediaId)?.progress || 0))
      targets.set(mediaId, { mediaId, progress, add: !!w.dataset.add });
  }
  if (!targets.size) return;
  b.disabled = true;
  const records = [],
    all = [...targets.values()];
  beginBulkSave(all.length, all);
  let stopped = '';
  for (const [i, { mediaId, progress, add }] of all.entries()) {
    if (bulkStopRequested) break;
    notice(`Speichert ${i + 1}/${all.length}…`);
    try {
      records.push(await change(mediaId, { progress, status: add ? 'CURRENT' : undefined }));
    } catch (err) {
      stopped = err.message;
      break;
    }
    await new Promise(r => setTimeout(r, 700));
  }
  const cancelled = endBulkSave();
  finishBulkSave(records, all.length, 'heutigen Serien', stopped, cancelled);
  load(true);
});
