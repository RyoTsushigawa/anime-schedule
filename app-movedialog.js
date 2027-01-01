// Main page, part 6b: the move dialog (warnings, slots, series, swaps), the catch-up planner and the editor's
// drafts and preview. Loads right after app-moves.js and shares its scope.
// U61 / U63: warnings while choosing the new slot, without stopping the move: another show with the same people
// at that time, or a slot before this week's episode is out
function normalizeMoveTime(raw) {
  const value = String(raw || '').trim();
  if (!value) return '';
  const match =
    value.match(/^(\d{1,2})[:.](\d{2})$/) || value.match(/^(\d{1,2})(\d{2})$/) || value.match(/^(\d{1,2})$/);
  if (!match) return null;
  const hour = Number(match[1]),
    minute = Number(match[2] || 0);
  if (hour > 29 || minute > 59) return null;
  return `${String(hour % 24).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}
function shiftedMoveTime(by) {
  const value = normalizeMoveTime($('moveTime').value);
  if (!value) return null;
  const [h, m] = value.split(':').map(Number),
    at = (h < NIGHT_UNTIL ? h + 24 : h) * 60 + m + by;
  if (at < NIGHT_UNTIL * 60 || at >= (24 + NIGHT_UNTIL) * 60) return null;
  return `${String(Math.floor(at / 60) % 24).padStart(2, '0')}:${String(at % 60).padStart(2, '0')}`;
}
function syncMoveTimeSteps() {
  for (const [id, by] of [
    ['moveEarlier', -30],
    ['moveLater', 30]
  ])
    $(id).disabled = shiftedMoveTime(by) === null || !!$('moveDlg').saveToken;
}
for (const [id, by] of [
  ['moveEarlier', -30],
  ['moveLater', 30]
])
  $(id).onclick = () => {
    const value = shiftedMoveTime(by);
    if (value === null || $('moveDlg').saveToken) return;
    $('moveTime').value = value;
    syncMoveTimeSteps();
    drawMoveWarnings();
  };
$('moveTime').addEventListener('input', syncMoveTimeSteps);
$('moveTime').addEventListener('blur', () => {
  const value = normalizeMoveTime($('moveTime').value);
  if (value !== null) $('moveTime').value = value;
  syncMoveTimeSteps();
  drawMoveWarnings();
});
function moveWarnings() {
  if (!moving || !lastWeekRender) return '';
  const rows = editorGroupRows().filter(r => !r.pause),
    key = moving.key;
  const mine = rows.find(r => r.show && norm(r.show.romaji || r.show.english) === key);
  const day = weekStart(weekOffset);
  day.setDate(day.getDate() + DAY_TAGS.indexOf($('moveTag').value));
  const hm = parseTime(normalizeMoveTime($('moveTime').value));
  const out = [];
  if (hm) {
    const at = new Date(day);
    at.setHours(hm[0] < NIGHT_UNTIL ? hm[0] + 24 : hm[0], hm[1], 0, 0);
    const people = new Set(mine?.who || []);
    const clash = rows.filter(
      r =>
        r.show &&
        norm(r.show.romaji || r.show.english) !== key &&
        r.watchAt === at.getTime() &&
        (!people.size || (r.who || []).some(p => people.has(p)))
    );
    for (const r of clash) {
      const shared = (r.who || []).filter(p => people.has(p));
      out.push(
        `⚠ Um ${$('moveTime').value.trim()} läuft schon ${r.show.english || r.show.romaji}${shared.length ? ' (mit ' + shared.join(', ') + ')' : ''}.`
      );
    }
    if (mine?.when && at < new Date(mine.when))
      out.push(
        `⚠ Die Folge kommt erst ${new Date(mine.when).toLocaleString('de-DE', { weekday: 'short', hour: '2-digit', minute: '2-digit' })} raus.`
      );
  } else if (mine?.when) {
    const end = new Date(day);
    end.setHours(23, 59, 0, 0);
    if (end < new Date(mine.when))
      out.push(
        `⚠ Die Folge kommt erst ${new Date(mine.when).toLocaleString('de-DE', { weekday: 'short', hour: '2-digit', minute: '2-digit' })} raus.`
      );
  }
  return out.join(' ');
}
const drawMoveWarnings = () => {
  try {
    $('moveWarn').textContent = moveWarnings();
  } catch {
    $('moveWarn').textContent = '';
  }
};
$('moveTag').addEventListener('change', drawMoveWarnings);
$('moveTime').addEventListener('input', drawMoveWarnings);
$('list').addEventListener('click', e => {
  const b = e.target.closest('.move');
  if (!b || document.body.dataset.suppressMoveClick) return;
  if (b.dataset.extra) {
    const x = moves.find(m => m.extra && m.show === b.dataset.extra && m.week === isoDay(weekStart(weekOffset)));
    if (x) isBlock(x) ? openSplit(x) : openPlan(x);
    return;
  }
  openMoveDialog(b);
});
function openMoveDialog(b, destination = null) {
  if (!canMove() || !b) return;
  moving = {
    key: norm(b.dataset.moveTitle),
    name: b.dataset.moveName,
    tag: b.dataset.tag,
    time: b.dataset.time,
    fromTag: b.dataset.fromTag,
    fromTime: b.dataset.fromTime
  };
  $('moveDlg').addEventListener(
    'close',
    () => {
      if (b.isConnected && !$('moveDlg').open) b.focus({ preventScroll: true });
    },
    { once: true }
  );
  const week = isoDay(weekStart(weekOffset));
  const mv =
    moves.find(m => m.show === moving.key && m.week === week) || moves.find(m => m.show === moving.key && !m.week);
  // the name on the card (AniList's), not the Guckplan's that the move is saved under
  $('moveName').textContent = b.closest('.row')?.querySelector('.title a')?.textContent.trim() || moving.name;
  const thisWeek = moves.find(m => m.show === moving.key && m.week === week);
  const series = mv?.week ? moveSeries(moving.key, week) : [];
  const until =
    series.length > 1
      ? (() => {
          const d = new Date(series.at(-1).week + 'T12:00:00');
          d.setDate(d.getDate() + 6);
          return germanDate(d);
        })()
      : '';
  $('moveFrom').textContent = thisWeek?.skip
    ? 'Diese Woche geskippt; „Zurücksetzen“ holt sie zurück.'
    : mv
      ? `Verschoben ${!mv.week ? 'ab jetzt immer' : until ? 'bis ' + until : 'für diese Woche'}; „Zurücksetzen“ setzt sie ${until ? 'ab dieser Woche ' : ''}in den Guckplan-Slot zurück.`
      : `Guckplan: ${slotLabel({ tag: b.dataset.tag, time: b.dataset.time })}`;
  if ((thisWeek?.skip ? thisWeek : mv)?.by)
    $('moveFrom').textContent += ` Zuletzt geändert von ${(thisWeek?.skip ? thisWeek : mv).by}.`;
  $('moveTag').value = b.dataset.tag || 'Mo.';
  $('moveTime').value = b.dataset.time || '';
  setMoveScope(mv && !mv.week ? 'always' : 'week');
  $('moveReset').hidden = !mv;
  $('moveMsg').textContent = '';
  $('moveSkip').hidden = !!thisWeek?.skip;
  $('keepSkipOption').hidden = !!thisWeek?.skip;
  $('keepSkipTime').checked = false;
  moving.mates = [...(b.closest('.parallel-slot')?.querySelectorAll('.move:not([data-extra])') || [])]
    .filter(x => x !== b)
    .map(x => ({ key: norm(x.dataset.moveTitle), name: x.dataset.moveName }));
  $('moveDouble').setAttribute('aria-pressed', String(!!thisWeek?.double));
  $('moveLong').setAttribute('aria-pressed', String(!!thisWeek?.long));
  $('moveSplit').hidden = !batchRow(moving.key);
  const airing = releaseRow(moving.key);
  $('moveRelease').hidden = !airing;
  if (airing)
    $('moveReleaseNow').textContent =
      `ab ${savedAt(airing.when)}${ownReleases.some(r => r.id === airing.m.id) ? ' · eingetragen' : ''}`;
  syncMoveDialog();
  $('moveUntilWeek').replaceChildren();
  if (destination) {
    $('moveTag').value = destination.tag;
    $('moveTime').value = destination.time;
    setMoveScope('week');
    $('moveMsg').textContent = destination.parallel ? 'Sie teilt sich dann den Slot mit der Zielserie.' : '';
  }
  openEditorDraft('moveDlg', moving.key);
  drawMoveWarnings();
  syncMoveTimeSteps();
  $('moveDlg').showModal();
  anchorMenu($('moveDlg'), b);
}
// On a wide screen the series menu opens at its ⋯ (below it, or above when there is no room), not in the middle.
function anchorMenu(dlg, button) {
  const wide = innerWidth >= 700 && button.isConnected;
  dlg.classList.toggle('anchored', wide);
  if (!wide) return;
  const at = button.getBoundingClientRect(),
    w = dlg.offsetWidth,
    h = dlg.offsetHeight;
  const below = at.bottom + 6 + h <= innerHeight - 8;
  dlg.style.setProperty('--menu-left', Math.max(8, Math.min(innerWidth - w - 8, at.right - w)) + 'px');
  dlg.style.setProperty('--menu-top', (below ? at.bottom + 6 : Math.max(8, at.top - 6 - h)) + 'px');
}
let movesUndo = null,
  delayUndo = null,
  lastMoveFocus = {};
const scheduleUndoHistory = [];
let scheduleUndoBusy = false;
const scheduleUndoButton = document.createElement('button');
scheduleUndoButton.id = 'scheduleUndoHistory';
scheduleUndoButton.type = 'button';
scheduleUndoButton.className = 'pill week-only';
scheduleUndoButton.hidden = true;
editScopeBox.after(scheduleUndoButton);
function syncScheduleUndo() {
  if (!globalThis.document?.documentElement) return;
  const count = scheduleUndoHistory.length;
  scheduleUndoButton.hidden = editScopeBox.hidden || view !== 'week' || !count;
  scheduleUndoButton.disabled = scheduleUndoBusy || !count;
  scheduleUndoButton.textContent = 'Rückgängig (' + count + ')';
  scheduleUndoButton.title = count ? 'Letzte Änderung: ' + scheduleUndoHistory.at(-1).label : '';
}
new MutationObserver(syncScheduleUndo).observe(editScopeBox, { attributes: true, attributeFilter: ['hidden'] });
new MutationObserver(syncScheduleUndo).observe(document.body, { attributes: true, attributeFilter: ['class'] });
scheduleUndoButton.onclick = () => undoMove(scheduleUndoHistory.at(-1));
// turns an edit back on the newest list, only where nobody changed it since; null when it changed nothing
function reverseEdit(before, next) {
  const B = groupMoves(before),
    N = groupMoves(next),
    C = groupMoves(movesBase);
  const oldRows = [],
    writtenRows = [];
  for (const key of new Set([...B.keys(), ...N.keys()])) {
    if (sameRows(B.get(key), N.get(key))) continue;
    oldRows.push(...(B.get(key) || []));
    // The editor helper may attach author metadata. Use the confirmed rows for changed keys
    // only when the requested placement and the confirmed placement agree.
    const withoutAuthor = rows => (rows || []).map(({ by, ...row }) => row);
    const confirmed = C.get(key);
    writtenRows.push(
      ...(sameRows(withoutAuthor(confirmed), withoutAuthor(N.get(key))) ? confirmed || [] : N.get(key) || [])
    );
  }
  if (sameRows(oldRows, writtenRows)) return null;
  return latest => {
    const reversed = mergeMoves(writtenRows, oldRows, latest);
    if (reversed.conflicts.length) throw new Error('Der Slot wurde inzwischen erneut geändert.');
    return reversed.moves;
  };
}
function rememberScheduleEdit(before, next, label, focus = {}, after = null) {
  const undo = reverseEdit(before, next);
  if (!undo) {
    $('noticeUndo').hidden = true;
    return;
  }
  Object.assign(undo, { label, focus, after });
  scheduleUndoHistory.push(undo);
  if (scheduleUndoHistory.length > 20) scheduleUndoHistory.shift();
  movesUndo = undo;
  syncScheduleUndo();
}
syncScheduleUndo();
function focusMoveControl({ key, tag }, origin) {
  if ((!key && !tag) || view !== 'week' || document.querySelector('dialog[open]')) return;
  const active = document.activeElement;
  if (active && active !== document.body && active !== origin && active.id !== 'noticeUndo') return;
  const button = key
    ? [...document.querySelectorAll('#list .move[data-move-title]')].find(b => norm(b.dataset.moveTitle) === key)
    : [...document.querySelectorAll('#list [data-day-edit]')].find(b => b.closest('.day')?.dataset.moveDay === tag);
  (button || $('editSchedule'))?.focus();
}
// others: the shows that move one slot on after it ({ title, fromTag, fromTime, to }), saved and undone together
function dragMoveCandidate(to, others, members) {
  const thisWeek = isoDay(weekStart(weekOffset));
  const week = editScope === 'week' ? thisWeek : '';
  let next = moves;
  const group = members.map(({ dataset: d }, i) => ({
    title: d.moveTitle,
    fromTag: d.fromTag,
    fromTime: d.fromTime,
    to: to.memberTimes ? { ...to, time: to.memberTimes[i] } : to
  }));
  for (const { title, block, fromTag, fromTime, to: place } of [...group, ...others]) {
    // one evening of split episodes (Folgen aufteilen) that moves on: it keeps its day and only gets the new time
    if (block) {
      next = next.map(m => (m.show === block && m.week === thisWeek ? { ...m, time: place.time } : m));
      continue;
    }
    const key = norm(title);
    const home = place.tag === fromTag && place.time === clockOf(fromTime);
    const was = week ? next.find(m => m.show === key && m.week === thisWeek) : null;
    const double = !!(was?.double || was?.long);
    next = next.filter(m => !(m.show === key && (m.week === week || (!week && m.week === thisWeek))));
    if (!home || double || (week && next.some(m => m.show === key && !m.week)))
      next = next.concat({
        show: key,
        title,
        tag: place.tag,
        time: place.time,
        week,
        ...(was?.double && { double: true }),
        ...(was?.long && { long: true })
      });
  }
  return next;
}
// Reuse the save candidate and the real group scheduler for a read-only hover projection.
function projectDragMove(to, others, members) {
  if (!lastWeekRender || +lastWeekRender[1] !== +weekStart(weekOffset)) return null;
  const previous = moves;
  const describe = row => ({
    tag: DAY_TAGS[(row.date.getDay() + 6) % 7],
    time: Number.isFinite(row.watchAt) ? clockHM.format(new Date(row.watchAt)) : '',
    paused: !!row.pause,
    missing: row.missing || []
  });
  const entries = rows => new Map(slotEntries(rows).map(e => [e.key, describe(e.row)]));
  const before = entries(editorGroupRows());
  try {
    moves = dragMoveCandidate(to, others, members);
    const after = entries(editorRows(lastWeekRender));
    const affected = new Map();
    for (const [key, prior] of before) {
      const current = after.get(key);
      if (!current || prior.tag !== current.tag || prior.time !== current.time || prior.paused !== current.paused)
        affected.set(key, current || null);
    }
    const dragged = members.map(b => ({
      key: norm(b.dataset.moveTitle),
      name: b.dataset.moveName || b.dataset.moveTitle,
      result: after.get(norm(b.dataset.moveTitle)) || null
    }));
    return { affected, dragged, before };
  } finally {
    moves = previous;
  }
}
// AA5: the shows just moved get a frame for a moment, so they are found again at their new place. The plan is drawn
// anew while that runs, so render asks for the keys (movedShows) and the time counts from the first drawing.
let movedShows = null;
function markMoved(keys) {
  movedShows = { keys: new Set(keys.filter(Boolean)), timer: 0 };
}
function showMoved() {
  if (!movedShows) return;
  const mine = movedShows;
  for (const button of $('list').querySelectorAll('.row > .move[data-move-title]'))
    button.closest('.row').classList.toggle('just-moved', mine.keys.has(norm(button.dataset.moveTitle)));
  mine.timer ||= setTimeout(() => {
    if (movedShows === mine) movedShows = null;
    for (const row of globalThis.document?.querySelectorAll('.just-moved') || []) row.classList.remove('just-moved');
  }, 2200);
}
// Saving an edit that needs no dialog (a drag, Tauschen in the Edit bar): one save, a notice and Rückgängig.
async function saveEditorMoves(next, done, label, focus = {}, failed = 'Nicht gespeichert') {
  const before = moves;
  markMoved(focus.keys || [focus.key]); // the plan shows the new places at once, before the answer
  try {
    await saveMoves(next);
  } catch (e) {
    movedShows = null;
    notice(notSaved(e, failed));
    return false;
  }
  notice(done, true);
  lastMoveFocus = focus;
  rememberScheduleEdit(before, next, label, focus);
  load(true);
  return true;
}
async function placeByDrag(b, to, others = [], members = [b], keepPicks = false) {
  const week = editScope === 'week' ? isoDay(weekStart(weekOffset)) : '';
  const next = dragMoveCandidate(to, others, members);
  const slotCount = new Set(to.memberTimes || [to.time]).size;
  const groupName =
    members.length > 1
      ? members.length + ' Serien (' + (slotCount > 1 ? slotCount + ' Slots' : 'ganzer Slot') + ')'
      : b.dataset.moveName;
  const commit = () =>
    saveEditorMoves(
      next,
      `${groupName}: ${slotLabel(to)}${to.parallel ? ' (daneben)' : ''}, ${week ? 'diese Woche' : 'ab jetzt'}.` +
        (to.swap
          ? ' Slots getauscht.'
          : others.length
            ? ` ${others.length === 1 ? '1 Serie rückt' : others.length + ' Serien rücken'} einen Slot weiter.`
            : ''),
      `${members.length > 1 ? members.length + ' Serien' : b.dataset.moveName}: ${slotLabel(to)}`,
      { key: norm(b.dataset.moveTitle), keys: members.map(x => norm(x.dataset.moveTitle)) },
      'Nicht verschoben'
    ).then(ok => ok && !keepPicks && members.length > 1 && globalThis.clearEditSelection?.());
  return reviewEditorMoves(
    next,
    to.review ? `${groupName} parallel legen` : 'Verschieben durch Ziehen',
    null,
    null,
    true,
    commit,
    to.review
  );
}
// Notice undo and the edit-mode history use the same conflict-checked transaction. The notice after an undo offers
// Wiederholen: the undo turned back in the same way, after which the edit is in the history again.
async function undoMove(entry = movesUndo) {
  if (!entry || scheduleUndoBusy || !canMove()) return;
  const origin = document.activeElement,
    target = entry.focus || lastMoveFocus;
  scheduleUndoBusy = true;
  syncScheduleUndo();
  try {
    const before = moves,
      next = typeof entry === 'function' ? entry(moves) : entry;
    await saveMoves(next, null, null, null, null, true);
    const index = scheduleUndoHistory.indexOf(entry);
    if (index >= 0) scheduleUndoHistory.splice(index, 1);
    if (entry.redo) {
      notice('Wiederholt.', true);
      rememberScheduleEdit(before, next, entry.label, entry.focus, entry.after);
    } else {
      const redo = reverseEdit(before, next);
      notice('Rückgängig gemacht.', !!redo);
      if (redo) {
        movesUndo = Object.assign(redo, { redo: true, label: entry.label, focus: entry.focus, after: entry.after });
        $('noticeUndo').textContent = 'Wiederholen';
      }
      entry.after?.();
    }
    await load(true).catch(() => {});
    focusMoveControl(target, origin);
  } catch (e) {
    notice(`Nicht ${entry.redo ? 'wiederholt' : 'rückgängig gemacht'}: ${e.message}`);
  } finally {
    scheduleUndoBusy = false;
    syncScheduleUndo();
  }
}

// An Esc by accident must not throw away what was picked (the Edit dialog and the day editor keep drafts instead,
// openEditorDraft): with changes, the first Esc only says so, a second one (within 4 s) closes. Changes = values and pressed buttons differ from when the dialog opened.
function keepOnEsc(dialogId, messageId) {
  const dialog = $(dialogId),
    state = () =>
      JSON.stringify([
        ...[...dialog.querySelectorAll('input, select, textarea')].map(el =>
          el.type === 'checkbox' ? el.checked : el.value
        ),
        ...[...dialog.querySelectorAll('[aria-pressed]')].map(el => el.getAttribute('aria-pressed'))
      ]);
  let opened = '',
    warned = 0;
  new MutationObserver(() => {
    if (dialog.open) ((opened = state()), (warned = 0));
  }).observe(dialog, { attributes: true, attributeFilter: ['open'] });
  dialog.addEventListener('cancel', e => {
    if (e.defaultPrevented || state() === opened || Date.now() - warned < 4000) return;
    e.preventDefault();
    warned = Date.now();
    $(messageId).textContent = 'Nicht gespeichert. Noch einmal Esc verwirft die Änderungen.';
  });
}
keepOnEsc('delayDlg', 'delayMsg');
// Keep a pending save attached to the editor that started it.
function beginEditorSave(dialogId, messageId) {
  const dialog = $(dialogId),
    message = $(messageId);
  const token = Symbol('editor-save');
  dialog.saveToken = token;
  const controls = [...dialog.querySelectorAll('input, select, textarea, button')].map(el => [el, el.disabled]);
  controls.forEach(([el]) => {
    el.disabled = true;
  });
  dialog.setAttribute('aria-busy', 'true');
  message.setAttribute('role', 'status');
  message.textContent = 'Speichert…';
  const cancel = e => e.preventDefault();
  dialog.addEventListener('cancel', cancel);
  const finish = () => {
    if (dialog.saveToken !== token) return;
    controls.forEach(([el, disabled]) => {
      el.disabled = disabled;
    });
    dialog.removeAttribute('aria-busy');
    dialog.removeEventListener('cancel', cancel);
    dialog.removeEventListener('close', finish);
    delete dialog.saveToken;
  };
  dialog.addEventListener('close', finish, { once: true });
  return {
    active: () => dialog.saveToken === token && dialog.open,
    finish,
    failed: error => {
      if (dialog.saveToken === token) message.textContent = notSaved(error) + ' Deine Eingaben bleiben erhalten.';
    }
  };
}
let refreshingViews = 0;
async function withRefreshFeedback(refresh, action) {
  const visible = refresh && !!document.querySelector('#list .row');
  let badge = document.getElementById('refreshFeedback');
  if (visible) {
    if (!badge) {
      badge = document.createElement('span');
      badge.id = 'refreshFeedback';
      badge.setAttribute('role', 'status');
      document.body.append(badge);
    }
    refreshingViews++;
    badge.hidden = false;
    badge.textContent = 'Wird aktualisiert…';
  }
  try {
    return await action();
  } finally {
    if (visible && --refreshingViews === 0) badge.hidden = true;
  }
}
async function load(refresh = false) {
  // data can arrive before the last script (app-views.js) on a slow line; its own first load() draws then
  if (typeof listView !== 'function') return;
  return withRefreshFeedback(refresh, () => loadContent(refresh));
}
async function loadCatchup(refresh = false) {
  return withRefreshFeedback(refresh, () => loadCatchupContent(refresh));
}

async function storeMoves(next, done, dlg = 'moveDlg', msg = 'moveMsg', undoable = false) {
  if ($(dlg).saveToken) return;
  const before = moves;
  const target = { key: dlg === 'moveDlg' ? moving?.key : null, tag: dlg === 'dayDlg' ? dayEdit?.tag : null };
  const origin = document.activeElement;
  const editor = beginEditorSave(dlg, msg);
  $(msg).textContent = 'Speichert…';
  try {
    await saveMoves(next);
    if (editor.active()) {
      clearEditorDraft(dlg);
      $(dlg).close();
    }
    notice(`${done} Alle sehen es in etwa einer Minute.`, true);
    lastMoveFocus = target;
    rememberScheduleEdit(before, next, done, target);
    if (target.key && !next.some(m => m.show === target.key && m.skip)) markMoved([target.key]);
    await load(true).catch(() => {});
    focusMoveControl(target, origin);
  } catch (e) {
    editor.failed(e);
  } finally {
    editor.finish();
  }
}
$('moveTag').addEventListener('change', syncMoveDialog);
for (const id of ['moveDouble', 'moveLong'])
  $(id).onclick = () => {
    $(id).setAttribute('aria-pressed', String($(id).getAttribute('aria-pressed') !== 'true'));
    syncMoveDialog();
  };
const namesOf = shows => shows.map(s => s.name).join(' und ');
// a "Bis …" series: this week's move and the following weeks with the same day and time, without a gap
function moveSeries(key, week) {
  const first = moves.find(m => m.show === key && m.week === week && !m.skip && !m.extra);
  if (!first) return [];
  const out = [first];
  for (let d = new Date(week + 'T12:00:00'); ; ) {
    d.setDate(d.getDate() + 7);
    const next = moves.find(
      m =>
        m.show === key &&
        m.week === isoDay(d) &&
        !m.skip &&
        !m.extra &&
        m.tag === first.tag &&
        (m.time || '') === (first.time || '') &&
        !m.double &&
        !m.long
    );
    if (!next) return out;
    out.push(next);
  }
}
const moveShows = shows => {
  const double = $('moveDouble').getAttribute('aria-pressed') === 'true';
  const long = $('moveLong').getAttribute('aria-pressed') === 'true';
  const time = normalizeMoveTime($('moveTime').value);
  if (time === null) {
    $('moveMsg').textContent = 'Gültige Uhrzeit wie 1930 oder 19:30, oder leer für den nächsten freien Slot.';
    $('moveTime').focus();
    return;
  }
  $('moveTime').value = time;
  const keys = shows.map(s => s.key);
  // "Bis …": one move per week up to the chosen one; afterwards the Guckplan slot counts again by itself
  if (moveScope === 'until' && !double && !long) {
    const n = Number($('moveUntilWeek').value) || 1;
    const weeks = Array.from({ length: n + 1 }, (_, i) => isoDay(weekStart(weekOffset + i)));
    const next = moves
      .filter(m => !(keys.includes(m.show) && weeks.includes(m.week)))
      .concat(
        weeks.flatMap(week => shows.map(s => ({ show: s.key, title: s.name, tag: $('moveTag').value, time, week })))
      );
    const last = weekStart(weekOffset + n);
    last.setDate(last.getDate() + 6);
    reviewEditorMoves(
      next,
      `${namesOf(shows)} auf ${slotLabel({ tag: $('moveTag').value, time })} bis ${germanDate(last)}.`
    );
    return;
  }
  const week = moveScope === 'week' || double || long ? isoDay(weekStart(weekOffset)) : '';
  const next = moves
    .filter(m => !(keys.includes(m.show) && m.week === week))
    .concat(
      shows.map(s => ({
        show: s.key,
        title: s.name,
        tag: $('moveTag').value,
        time,
        week,
        ...(double && { double: true }),
        ...(long && { long: true })
      }))
    );
  reviewEditorMoves(
    next,
    `${namesOf(shows)}${double ? ' mit Doppelfolge' : long ? ' mit langer Folge' : ''} auf ${slotLabel({ tag: $('moveTag').value, time })}${week ? ' (diese Woche)' : ''}.`
  );
};
$('moveSave').onclick = () => moveShows([moving]);
// Use the unfiltered group timeline and the planned clock, before skips and delays.
function groupSlotEntries() {
  if (!lastWeekRender || +lastWeekRender[1] !== +weekStart(weekOffset)) return [];
  return slotEntries(editorGroupRows());
}
function slotEntries(rows) {
  return rows.flatMap(row => {
    const key = row.extra?.show || norm(row.show?.romaji || row.show?.english);
    const planned = row.plannedAt ?? row.watchAt;
    if (!key || row.slot?.alone || !Number.isFinite(planned)) return [];
    const date = new Date(planned);
    const from = row.slot?.from || row.slot;
    return [
      {
        key,
        tag: DAY_TAGS[(row.date.getDay() + 6) % 7],
        time: clockHM.format(date),
        name: row.show?.english || row.show?.romaji || row.extra?.title || row.m?.title?.english || key,
        fromTag: from?.tag,
        fromTime: from?.time,
        extra: row.extra,
        paused: !!row.pause,
        row
      }
    ];
  });
}
function replaceWeeklySlots(list, assignments, week) {
  const keys = new Set(assignments.map(([entry]) => entry.key));
  return list
    .filter(m => !(keys.has(m.show) && m.week === week))
    .concat(
      assignments.map(([entry, to]) => {
        const prior =
          list.find(m => m.show === entry.key && m.week === week) || list.find(m => m.show === entry.key && !m.week);
        if (entry.extra) {
          const date = new Date(week + 'T12:00:00');
          date.setDate(date.getDate() + DAY_TAGS.indexOf(to.tag));
          return { ...entry.extra, day: isoDay(date), time: to.time };
        }
        return { ...prior, show: entry.key, title: prior?.title || entry.name, tag: to.tag, time: to.time, week };
      })
    );
}
// "Lücke schließen": the slots of one evening that can move up to the show before them, as [entry, { tag, time }].
// Never before their release or into the past; what waits for someone or keeps its time (Skip) stays where it is.
function gapSteps(entries, date) {
  if (date < isoDay(watchEvening()) || !pauseShiftEnabled(date)) return [];
  const slots = new Map(),
    slot = SLOT_MINUTES * 60000;
  for (const entry of entries) {
    const { row, paused } = entry;
    if (isoDay(row.date) !== date || (paused && !row.slot?.keepTime)) continue;
    const at = row.watchAt - (row.delay || 0) * 60000;
    slots.set(at, [...(slots.get(at) || []), entry]);
  }
  const out = [];
  let end = null;
  for (const [at, group] of [...slots].sort((a, b) => a[0] - b[0])) {
    const fixed = end === null || group.some(x => x.paused || x.row.anchor);
    const from = Math.max(end, Date.now(), ...group.map(x => (x.row.when ? +new Date(x.row.when) : 0)));
    const up = fixed ? 0 : Math.max(0, Math.floor((at - from) / slot)) * slot;
    if (up)
      for (const entry of group)
        out.push([
          entry,
          { tag: entry.tag, time: clockHM.format(new Date((entry.row.plannedAt ?? entry.row.watchAt) - up)) }
        ]);
    const length = Math.max(...group.map(({ row }) => Math.max(rowSlots(row), row.episodes?.length > 1 ? 2 : 1)));
    end = Math.max(end ?? 0, at - up + length * slot);
  }
  return out;
}
const hasGap = date => gapSteps(groupSlotEntries(), date).length > 0;
function closeGap(date) {
  if (!canMove() || !hasGap(date)) return;
  const saved = moves,
    week = isoDay(weekStart(weekOffset)),
    moved = new Map();
  let next = moves;
  try {
    // a pause between the slots frees its own only once nothing is planned there: look again until nothing moves
    for (let round = 0; round < 12; round++) {
      const steps = gapSteps(slotEntries(editorRows(lastWeekRender)), date);
      if (!steps.length) break;
      for (const [entry] of steps) moved.set(entry.key, entry.name);
      moves = next = replaceWeeklySlots(next, steps, week);
    }
  } finally {
    moves = saved;
  }
  const day = shortDayName(new Date(date + 'T12:00:00')),
    label = `${day}: Lücke geschlossen`;
  return reviewEditorMoves(next, `${day}: Lücke schließen`, null, null, true, () =>
    saveEditorMoves(
      next,
      `${label}, ${moved.size === 1 ? '1 Serie rückt' : moved.size + ' Serien rücken'} vor (diese Woche).`,
      label,
      { keys: [...moved.keys()] }
    )
  );
}
function swapMoves(list, a, b, scope, weeks) {
  const usual = entry =>
    list.find(m => m.show === entry.key && !m.week) || {
      tag: entry.fromTag || entry.tag,
      time: entry.fromTime || entry.time
    };
  const pairs =
    scope === 'always'
      ? [
          [a, usual(b)],
          [b, usual(a)]
        ]
      : [
          [a, b],
          [b, a]
        ];
  return (scope === 'always' ? [''] : weeks).reduce((next, week) => replaceWeeklySlots(next, pairs, week), list);
}
const skipShows = shows => {
  const week = isoDay(weekStart(weekOffset)),
    keys = shows.map(s => s.key);
  const next = moves
    .filter(m => !(keys.includes(m.show) && m.week === week))
    .concat(
      shows.map(s => {
        const current =
          moves.find(m => m.show === s.key && m.week === week) || moves.find(m => m.show === s.key && !m.week);
        return {
          show: s.key,
          title: s.name,
          tag: current?.tag || '',
          time: current?.time || '',
          week,
          skip: true,
          ...($('keepSkipTime').checked && { keepTime: true })
        };
      })
    );
  storeMoves(next, `${namesOf(shows)} ${shows.length > 1 ? 'werden' : 'wird'} diese Woche geskippt.`);
};
$('moveSkip').onclick = () => skipShows([moving]);
$('moveReset').onclick = () => {
  const week = isoDay(weekStart(weekOffset));
  const own = m => m.week === week || !m.week;
  const mine =
    moves.find(m => m.show === moving.key && m.week === week) || moves.find(m => m.show === moving.key && !m.week);
  const same = m =>
    mine &&
    m.week === mine.week &&
    m.tag === mine.tag &&
    m.time === mine.time &&
    !!m.skip === !!mine.skip &&
    !!m.keepTime === !!mine.keepTime;
  const shows = [moving, ...moving.mates.filter(s => moves.some(m => m.show === s.key && same(m)))],
    keys = shows.map(s => s.key);
  // a "Bis …" move: the following weeks of the series go too
  const later = new Set(shows.flatMap(s => moveSeries(s.key, week).slice(1)));
  storeMoves(
    moves.filter(m => !(keys.includes(m.show) && own(m)) && !later.has(m)),
    `${namesOf(shows)}: zurück im Guckplan-Slot${later.size ? ' (auch in den folgenden Wochen)' : ''}.`
  );
};
let catchupById = new Map(),
  planning = null;
function openPlan(source) {
  if (!canMove()) return;
  const x = source.extra ? source : null;
  const r = x ? null : source;
  const m = x ? x.media : r.m;
  const first = x ? x.first : r.first,
    out = x ? x.out : r.out;
  planning = { m: x ? x.media : slimMedia(m), first, out, old: x };
  const name = m.title.english || m.title.romaji;
  $('planName').textContent = `Einplanen · ${name}`;
  $('planFrom').textContent = x ? 'Nachholen, diese Woche.' : `Offen ab Folge ${first}.`;
  const today = watchEvening();
  const days = Array.from({ length: 7 }, (_, i) => {
    const d = weekStart(0);
    d.setDate(d.getDate() + i);
    return d;
  }).filter(d => d >= today);
  $('planDay').innerHTML = days
    .map(d => `<option value="${isoDay(d)}">${esc(nearDayName(d) || dayName(d))}, ${esc(germanDate(d))}</option>`)
    .join('');
  if (x && days.some(d => isoDay(d) === x.day)) $('planDay').value = x.day;
  $('planTime').value = x?.time || '';
  const count = Math.max(1, out - first + 1);
  $('planCount').innerHTML = Array.from(
    { length: count },
    (_, i) => `<option value="${i + 1}">${i ? `Folgen ${first}–${first + i}` : `Folge ${first}`}</option>`
  ).join('');
  $('planCount').value = String(x ? x.last - x.first + 1 : 1);
  $('planRemove').hidden = !x;
  $('planSave').textContent = x ? 'Speichern' : 'Einplanen';
  $('planMsg').textContent = '';
  $('planDlg').showModal();
}
$('list').addEventListener('click', e => {
  const b = e.target.closest('[data-plan]');
  const r = b && catchupById.get(Number(b.dataset.plan));
  if (r) openPlan(r);
});
$('planSave').onclick = () => {
  const time = $('planTime').value.trim();
  if (time && !parseTime(time)) {
    $('planMsg').textContent = 'Uhrzeit wie 21:00, oder leer für den nächsten freien Slot.';
    return;
  }
  const day = $('planDay').value;
  if (!day) {
    $('planMsg').textContent = 'Diese Woche ist kein Tag mehr übrig.';
    return;
  }
  const { m, first, out, old } = planning;
  const week = isoDay(weekStart(0)),
    key = `extra:${m.id}`,
    last = first + Number($('planCount').value || 1) - 1;
  const name = m.title.english || m.title.romaji;
  const entry = {
    show: key,
    title: name,
    extra: true,
    media: m,
    first,
    last,
    out,
    day,
    time,
    week
  };
  const next = moves.filter(x => !(x.show === key && x.week === week) && x !== old).concat(entry);
  const label = new Date(day + 'T12:00').toLocaleDateString('de-DE', { weekday: 'short' });
  storeMoves(
    next,
    `${name} (${last > first ? `Folgen ${first}–${last}` : `Folge ${first}`}) eingeplant: ${label}${time ? ' ' + time : ''}.`,
    'planDlg',
    'planMsg'
  );
};
// Smart catch-up planner: spreads the open episodes over this week's remaining evenings as "Nachholen"
// entries (one per show and week, time empty = next free slot). Shows whose next episode comes soonest go
// first, each on the least busy evening before that episode if possible; leftovers wait for next week.
const slimMedia = m => ({
  id: m.id,
  title: { romaji: m.title.romaji, english: m.title.english },
  coverImage: { medium: m.coverImage?.medium || '' },
  siteUrl: m.siteUrl,
  episodes: m.episodes || null,
  duration: m.duration || null,
  externalLinks: (m.externalLinks || []).map(l => ({ site: l.site, url: l.url }))
});
// N80: budgets { day: minutes } limit each evening by time too (episode length from AniList, else 24 min);
// a day without a budget is limited only by the number of episodes
const episodeMinutes = m => m?.duration || 24;
function autoCatchupPlan(rows, days, max, week, existing = [], budgets = null) {
  const ids = new Set(rows.map(r => `extra:${r.m.id}`));
  const load = new Map(days.map(d => [d, 0])),
    minutes = new Map(days.map(d => [d, 0]));
  for (const x of existing)
    if (x.extra && x.week === week && !ids.has(x.show) && load.has(x.day)) {
      load.set(x.day, load.get(x.day) + x.last - x.first + 1);
      minutes.set(x.day, minutes.get(x.day) + (x.last - x.first + 1) * episodeMinutes(x.media));
    }
  const room = (d, length) =>
    Math.min(max - load.get(d), budgets?.[d] ? Math.floor((budgets[d] - minutes.get(d)) / length) : Infinity);
  const order = rows
    .filter(r => !r.missing && r.out >= r.first)
    .sort((a, b) => (a.nextAt || Infinity) - (b.nextAt || Infinity) || a.out - a.first - (b.out - b.first));
  const entries = [];
  let left = 0;
  for (const r of order) {
    const open = r.out - r.first + 1,
      length = episodeMinutes(r.m);
    const free = days.filter(d => room(d, length) > 0);
    const before = r.nextAt ? free.filter(d => new Date(d + 'T23:59').getTime() / 1000 < r.nextAt) : free;
    const pick = (before.length ? before : free).sort((a, b) => load.get(a) - load.get(b) || a.localeCompare(b))[0];
    if (!pick) {
      left += open;
      continue;
    }
    const count = Math.min(open, room(pick, length));
    load.set(pick, load.get(pick) + count);
    minutes.set(pick, minutes.get(pick) + count * length);
    left += open - count;
    const m = slimMedia(r.m);
    entries.push({
      show: `extra:${m.id}`,
      title: m.title.english || m.title.romaji,
      extra: true,
      media: m,
      first: r.first,
      last: r.first + count - 1,
      out: r.out,
      day: pick,
      time: '',
      week
    });
  }
  return { entries, left, minutes: Object.fromEntries(minutes) };
}
let autoPlan = null;
// time budget per weekday (0 = Mo … 6 = So), remembered in this browser; none = only the episode limit
const AUTO_BUDGETS = [0, 30, 45, 60, 90, 120, 180];
let autoBudgets = {};
autoBudgets = stash.json('autoPlanBudgets', {});
const budgetWeekday = d => (new Date(d + 'T12:00').getDay() + 6) % 7;
const planClock = ms => clockHM.format(new Date(ms));
// when the evening's own plan ends: the last regular slot (not catch-up) plus one slot
function eveningEnd(day) {
  const found = typeof discordDay === 'function' ? discordDay(day) : null;
  const times = (found?.groups || [])
    .flat()
    .filter(r => !r.extra && Number.isFinite(r.watchAt))
    .map(r => r.watchAt);
  return times.length ? Math.max(...times) + SLOT_MINUTES * 60000 : null;
}
function drawAutoPlan() {
  const max = Number($('autoPlanMax').value);
  const days = [...document.querySelectorAll('#autoPlanDays input:checked')].map(i => i.value);
  const week = isoDay(weekStart(0));
  const budgets = Object.fromEntries(days.map(d => [d, Number(autoBudgets[budgetWeekday(d)]) || 0]));
  autoPlan = autoCatchupPlan([...catchupById.values()], days, max, week, moves, budgets);
  const byDay = days.map(d => [d, autoPlan.entries.filter(e => e.day === d)]);
  const budgetPick = d =>
    `<select class="auto-plan-budget" data-budget-day="${budgetWeekday(d)}" aria-label="Zeit zum Nachholen">${AUTO_BUDGETS.map(v => `<option value="${v}"${v === budgets[d] ? ' selected' : ''}>${v ? v + ' Min.' : 'Zeit offen'}</option>`).join('')}</select>`;
  const timing = d => {
    const end = eveningEnd(d),
      used = autoPlan.minutes[d] || 0;
    const parts = [
      end ? 'ab ' + planClock(end) : 'Abend ohne Plan',
      used && end ? 'bis ca. ' + planClock(end + used * 60000) : '',
      budgets[d] ? `${used} von ${budgets[d]} Min.` : used ? `${used} Min.` : ''
    ];
    return `<small class="auto-plan-time">${esc(parts.filter(Boolean).join(' · '))}</small>`;
  };
  $('autoPlanPreview').innerHTML = !days.length
    ? '<div class="muted">Mindestens einen Abend wählen.</div>'
    : byDay
        .map(
          ([d, list]) =>
            `<div class="auto-plan-day"><b>${esc(new Date(d + 'T12:00').toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'short' }))}</b><span>${
              list.length
                ? list
                    .map(e => `${esc(e.title)} <small>${e.last > e.first ? `${e.first}–${e.last}` : e.first}</small>`)
                    .join(' · ')
                : '<span class="muted">nichts</span>'
            }<br>${timing(d)}</span>${budgetPick(d)}</div>`
        )
        .join('') +
      (autoPlan.left
        ? `<div class="muted">${autoPlan.left} ${autoPlan.left === 1 ? 'Folge bleibt' : 'Folgen bleiben'} für nächste Woche.</div>`
        : '');
  $('autoPlanSave').disabled = !autoPlan.entries.length;
}
$('autoPlanPreview').addEventListener('change', e => {
  const pick = e.target.closest('[data-budget-day]');
  if (!pick) return;
  autoBudgets[pick.dataset.budgetDay] = Number(pick.value);
  stash.set('autoPlanBudgets', JSON.stringify(autoBudgets));
  drawAutoPlan();
});
$('list').addEventListener('click', e => {
  if (!e.target.closest('#autoPlanOpen')) return;
  const today = watchEvening();
  const days = Array.from({ length: 7 }, (_, i) => {
    const d = weekStart(0);
    d.setDate(d.getDate() + i);
    return d;
  }).filter(d => d >= today);
  $('autoPlanDays').innerHTML = days
    .map(
      d =>
        `<label class="auto-plan-check"><input type="checkbox" value="${isoDay(d)}" checked> ${esc(nearDayName(d) || shortDayName(d))}</label>`
    )
    .join('');
  try {
    $('autoPlanMax').value = localStorage.getItem('autoPlanMax') || '2';
  } catch {}
  $('autoPlanMsg').textContent = '';
  drawAutoPlan();
  $('autoPlanDlg').showModal();
});
$('autoPlanMax').onchange = () => {
  stash.set('autoPlanMax', $('autoPlanMax').value);
  drawAutoPlan();
};
$('autoPlanDays').onchange = drawAutoPlan;
$('autoPlanSave').onclick = () => {
  if (!autoPlan?.entries.length) return;
  const week = isoDay(weekStart(0)),
    keys = new Set(autoPlan.entries.map(e => e.show));
  const next = moves.filter(x => !(keys.has(x.show) && x.week === week)).concat(autoPlan.entries);
  const count = autoPlan.entries.reduce((n, e) => n + e.last - e.first + 1, 0);
  storeMoves(
    next,
    `${count} ${count === 1 ? 'Folge' : 'Folgen'} zum Nachholen eingeplant.`,
    'autoPlanDlg',
    'autoPlanMsg'
  );
};
$('planRemove').onclick = () => {
  const { m, old } = planning;
  storeMoves(
    moves.filter(x => x !== old),
    `${m.title.english || m.title.romaji}: Nachholen entfernt.`,
    'planDlg',
    'planMsg'
  );
};

// Use one group snapshot for the editor, with a separate projection for the proposed edit.
let editorSnapshot;
function editorGroupRows() {
  if (!lastWeekRender || +lastWeekRender[1] !== +weekStart(weekOffset)) return [];
  const stamp = JSON.stringify([moves, delays, absentDays, absentRules, absentShows, ownReleases]);
  if (editorSnapshot?.render === lastWeekRender && editorSnapshot.stamp === stamp) return editorSnapshot.rows;
  const rows = editorRows(lastWeekRender);
  editorSnapshot = { render: lastWeekRender, stamp, rows };
  return rows;
}
function editorRows(source) {
  return render(...source, true).flatMap(day => day.rows.map(row => ({ ...row, date: day.date })));
}
const editorRevision = () =>
  JSON.stringify([
    isoDay(weekStart(weekOffset)),
    moves,
    delays,
    absentDays,
    absentRules,
    absentShows,
    slotEntries(editorGroupRows()).map(({ key, tag, time, paused, row }) => [
      key,
      tag,
      time,
      paused,
      row.when,
      row.watchAt,
      row.who
    ])
  ]);
const editorDrafts = new Map();
const draftBanner = dlg => $(dlg === 'moveDlg' ? 'moveDraft' : 'dayDraft');
const pressed = id => $(id).getAttribute('aria-pressed') === 'true';
function readEditorFields(dlg) {
  if (dlg === 'moveDlg')
    return {
      tag: $('moveTag').value,
      time: $('moveTime').value,
      scope: moveScope,
      until: $('moveUntilWeek').value,
      double: pressed('moveDouble'),
      long: pressed('moveLong'),
      keep: $('keepSkipTime').checked
    };
  return {
    text: $('dayText').value,
    scope: dayEdit.scope,
    keep: $('dayKeepTime').checked,
    missing: Object.fromEntries(
      [...$('dayMissing').querySelectorAll('.day-missing')].map(row => [
        row.dataset.key,
        { tag: row.querySelector('select').value, time: row.querySelector('input').value }
      ])
    )
  };
}
function restoreMissingDraft() {
  const list = editorDrafts.get('dayDlg')?.missing;
  if (!list) return;
  for (const row of $('dayMissing').querySelectorAll('.day-missing')) {
    const slot = list[row.dataset.key];
    if (slot) {
      row.querySelector('select').value = slot.tag;
      row.querySelector('input').value = slot.time;
    }
  }
}
function applyDraft(dlg, fields) {
  if (dlg === 'moveDlg') {
    if (DAY_TAGS.includes(fields.tag)) $('moveTag').value = fields.tag;
    $('moveTime').value = fields.time;
    for (const id of ['moveDouble', 'moveLong'])
      $(id).setAttribute('aria-pressed', String(!!fields[id === 'moveDouble' ? 'double' : 'long']));
    $('keepSkipTime').checked = !!fields.keep;
    setMoveScope(fields.scope);
    if (fields.until) $('moveUntilWeek').value = fields.until;
    syncMoveDialog();
    syncMoveTimeSteps();
    drawMoveWarnings();
  } else {
    $('dayText').value = fields.text;
    setDayScope(fields.scope);
    $('dayKeepTime').checked = !!fields.keep;
    editorDrafts.get(dlg).missing = fields.missing;
  }
}
function openEditorDraft(dlg, subject) {
  const key = 'editDraft:v1:' + SHEET_ID + ':' + dlg + ':' + isoDay(weekStart(weekOffset)) + ':' + subject;
  const revision = editorRevision(),
    base = readEditorFields(dlg),
    saved = stash.json(key, null),
    box = draftBanner(dlg);
  const session = { key, revision, base, blocked: false };
  editorDrafts.set(dlg, session);
  box.hidden = true;
  box.replaceChildren();
  if (!saved?.fields) return;
  const stale = saved.revision !== revision;
  session.blocked = stale;
  const label = document.createElement('span');
  label.textContent = stale
    ? 'Der Plan hat sich seit deinem Entwurf geändert. Du kannst ihn öffnen und vor dem Speichern prüfen.'
    : 'Entwurf wiederhergestellt.';
  const discard = document.createElement('button');
  discard.type = 'button';
  discard.className = 'pill';
  discard.textContent = 'Entwurf verwerfen';
  discard.onclick = () => {
    stash.drop(key);
    session.blocked = false;
    session.missing = null;
    applyDraft(dlg, base);
    box.hidden = true;
  };
  if (stale) {
    const load = document.createElement('button');
    load.type = 'button';
    load.className = 'pill';
    load.textContent = 'Entwurf laden';
    load.onclick = () => {
      session.blocked = false;
      applyDraft(dlg, saved.fields);
      label.textContent = 'Entwurf geladen. Bitte die Änderungen prüfen.';
      load.remove();
    };
    box.append(label, load, discard);
  } else {
    applyDraft(dlg, saved.fields);
    box.append(label, discard);
  }
  box.hidden = false;
}
function saveEditorDraft(dlg) {
  const session = editorDrafts.get(dlg);
  if (!session || session.blocked || $(dlg).saveToken) return;
  const fields = readEditorFields(dlg);
  if (dlg === 'dayDlg' && !Object.keys(fields.missing).length && session.missing) fields.missing = session.missing;
  if (JSON.stringify(fields) === JSON.stringify(session.base)) {
    stash.drop(session.key);
    return;
  }
  stash.set(session.key, JSON.stringify({ revision: session.revision, fields, savedAt: Date.now() }));
  try {
    const drafts = Object.keys(localStorage).filter(key => key.startsWith('editDraft:v1:') && key !== session.key);
    if (drafts.length >= 24)
      storageDraftOrder(drafts)
        .slice(23)
        .forEach(key => stash.drop(key));
  } catch {}
}
function storageDraftOrder(keys) {
  return keys
    .map(key => ({ key, time: stash.json(key, null)?.savedAt || 0 }))
    .sort((a, b) => b.time - a.time)
    .map(entry => entry.key);
}
function clearEditorDraft(dlg) {
  const session = editorDrafts.get(dlg);
  if (session) stash.drop(session.key);
  editorDrafts.delete(dlg);
}
for (const dlg of ['moveDlg', 'dayDlg']) {
  $(dlg).addEventListener('input', () => saveEditorDraft(dlg));
  $(dlg).addEventListener('change', () => saveEditorDraft(dlg));
  $(dlg).addEventListener('click', () => queueMicrotask(() => saveEditorDraft(dlg)));
  $(dlg).addEventListener('close', () => {
    saveEditorDraft(dlg);
    editorDrafts.delete(dlg);
  });
}
addEventListener('pagehide', () => {
  for (const dlg of editorDrafts.keys()) saveEditorDraft(dlg);
});

function reviewedSlot(entry) {
  if (!entry) return 'Nicht im Wochenplan';
  const time = entry.row.watchAt;
  const clock = Number.isFinite(time) ? clockHM.format(new Date(time)) : entry.time;
  return [entry.tag, clock, entry.row.skipped ? 'übersprungen' : entry.paused ? 'Pause' : ''].filter(Boolean).join(' ');
}
function editorPreviewWarnings(before, projected, changed, assignments, includePaused = false) {
  const warnings = new Set();
  const duration = r => rowSlots(r) * SLOT_MINUTES;
  for (const key of changed) {
    const prior = before.get(key),
      entry = projected.get(key);
    if (!prior || (prior.paused && !includePaused)) continue;
    const when = prior.row.when && +new Date(prior.row.when);
    const assignment = assignments.get(key);
    const day =
      assignment && (assignment.day ? new Date(assignment.day + 'T12:00:00') : new Date(weekStart(weekOffset)));
    if (day && !assignment.day) day.setDate(day.getDate() + DAY_TAGS.indexOf(assignment.tag));
    const intended = day && assignment.time ? delayClock(day, assignment.time) : null;
    const at = entry?.row.watchAt ?? intended;
    // the time asked for, not where the Plan then puts it (a move for one week before the release stays on that day)
    const asked = intended ?? at;
    if (when && asked != null && asked < when)
      warnings.add(
        `${prior.name} · Die aktuelle Folge erscheint erst ${shortDayName(new Date(when))} ${clockHM.format(new Date(when))}.`
      );
    if (entry?.row.missing?.length) warnings.add(entry.name + ' · Abwesend: ' + entry.row.missing.join(', ') + '.');
    if (!entry || entry.paused) continue;
    const who = new Set(entry.row.who || []);
    const end = at + duration(entry.row) * 60000;
    for (const other of projected.values()) {
      if (
        other.key === key ||
        other.paused ||
        other.row.watchAt >= end ||
        other.row.watchAt + duration(other.row) * 60000 <= at
      )
        continue;
      const shared = (other.row.who || []).filter(person => who.has(person));
      if (shared.length)
        warnings.add(
          [entry.name, other.name].sort().join(' und ') + ' überschneiden sich für ' + shared.sort().join(', ') + '.'
        );
    }
    const midnight = new Date(entry.row.date);
    midnight.setHours(0, 0, 0, 0);
    const minute = (at - midnight.getTime()) / 60000;
    const away = [...who].filter(person => awayAt(isoDay(entry.row.date), person, minute, key));
    if (away.length) warnings.add(entry.name + ' · Abwesend: ' + away.join(', ') + '.');
  }
  return [...warnings];
}
let pendingEditorPreview = null;
// overlaps: also ask when someone would have two shows at once (a drag shows that while dragging, a button can't)
function reviewEditorMoves(
  next,
  done,
  dlg = 'moveDlg',
  msg = 'moveMsg',
  undoable = false,
  dragCommit = null,
  overlaps = false
) {
  if ((dlg && $(dlg).saveToken) || $('editPreview').open) return;
  const existing = groupMoves(moves),
    proposed = groupMoves(next),
    assignments = new Map(),
    changed = new Set(),
    scopes = new Set();
  const week = isoDay(weekStart(weekOffset));
  for (const key of new Set([...existing.keys(), ...proposed.keys()])) {
    if (sameRows(existing.get(key), proposed.get(key))) continue;
    const entry = proposed.get(key)?.[0] || existing.get(key)?.[0];
    changed.add(entry.show);
    scopes.add(entry.week || '');
    if (!assignments.has(entry.show) || entry.week === week) assignments.set(entry.show, entry);
  }
  if (!changed.size) {
    if (msg) $(msg).textContent = 'Der Plan bleibt unverändert.';
    return;
  }
  const before = new Map(groupSlotEntries().map(entry => [entry.key, entry]));
  let after = before;
  if (lastWeekRender && +lastWeekRender[1] === +weekStart(weekOffset)) {
    const original = moves;
    try {
      moves = next;
      after = new Map(slotEntries(editorRows(lastWeekRender)).map(entry => [entry.key, entry]));
    } finally {
      moves = original;
    }
  }
  const effects = new Set([
    ...changed,
    ...[...new Set([...before.keys(), ...after.keys()])].filter(
      key => reviewedSlot(before.get(key)) !== reviewedSlot(after.get(key))
    )
  ]);
  const routes = new Map();
  for (const key of effects) {
    const old = before.get(key),
      entry = after.get(key),
      target = assignments.get(key);
    const name = old?.name || entry?.name || target?.title || key;
    const label = reviewedSlot(old) + ' → ' + reviewedSlot(entry);
    const detail =
      target && changed.has(key) && target.week !== week && reviewedSlot(old) === reviewedSlot(entry)
        ? ' · ' + (target.day || slotLabel(target))
        : '';
    const direct = changed.has(key);
    const route = JSON.stringify([label + detail, direct]);
    if (!routes.has(route)) routes.set(route, { names: [], label: label + detail, direct });
    routes.get(route).names.push(name);
  }
  const rows = [...routes.values()].map(
    ({ names, label, direct }) =>
      '<li><b>' + esc(names.join(' + ')) + '</b><span>' + esc(label + (direct ? '' : ' · rückt mit')) + '</span></li>'
  );
  const dates = [...scopes].filter(Boolean).sort();
  const weekLabel = date => germanDate(new Date(date + 'T12:00:00'));
  const scope = [
    scopes.has('') ? 'jede Woche' : '',
    dates.length === 1
      ? dates[0] === week
        ? 'nur diese Woche'
        : 'Woche ab ' + weekLabel(dates[0])
      : dates.length > 1
        ? dates.length + ' Wochen · ' + weekLabel(dates[0]) + ' bis ' + weekLabel(dates.at(-1))
        : ''
  ]
    .filter(Boolean)
    .join(' und ');
  const warnings = editorPreviewWarnings(before, after, dragCommit ? effects : changed, assignments, !!dragCommit);
  // Dragging stays one action unless the resulting schedule puts someone in an absence.
  // Show the existing review dialog instead of silently saving that conflict.
  if (
    dragCommit &&
    !warnings.some(w => w.includes(' · Abwesend: ') || (overlaps && w.includes(' überschneiden sich ')))
  )
    return dragCommit();
  $('editPreviewSummary').textContent = done;
  $('editPreviewScope').textContent = 'Gilt für: ' + scope;
  $('editPreviewChanges').innerHTML = rows.join('');
  $('editPreviewWarnings').innerHTML = warnings.map(w => '<li>' + esc(w) + '</li>').join('');
  $('editPreviewWarnings').hidden = !warnings.length;
  $('editPreviewStatus').hidden = true;
  $('editPreviewSave').disabled = false;
  pendingEditorPreview = {
    next,
    done,
    dlg,
    msg,
    undoable,
    dragCommit,
    revision: editorRevision(),
    opener: document.activeElement
  };
  $('editPreview').showModal();
}
$('editPreviewSave').onclick = () => {
  const edit = pendingEditorPreview;
  if (!edit || !canMove() || !$('editPreview').open) return;
  if (edit.revision !== editorRevision()) {
    $('editPreviewStatus').textContent = 'Der Plan hat sich geändert. Geh zurück und prüfe die aktualisierte Vorschau.';
    $('editPreviewStatus').hidden = false;
    $('editPreviewSave').disabled = true;
    return;
  }
  pendingEditorPreview = null;
  $('editPreview').close();
  if (edit.dragCommit) edit.dragCommit();
  else storeMoves(edit.next, edit.done, edit.dlg, edit.msg, edit.undoable);
};
$('editPreview').addEventListener('close', () => {
  if ($('editPreview').open) return;
  const canceled = pendingEditorPreview;
  pendingEditorPreview = null;
  if (canceled?.opener?.isConnected) canceled.opener.focus({ preventScroll: true });
});

$('list').addEventListener('click', event => {
  const button = event.target.closest('[data-shift-time]');
  if (!button) return;
  const { from, to, reasons } = JSON.parse(button.dataset.shiftTime);
  $('shiftInfoTimes').textContent = from + ' → ' + to;
  $('shiftInfoReasons').replaceChildren(
    ...reasons.map(text => Object.assign(document.createElement('li'), { textContent: text }))
  );
  if (!$('shiftInfo').open) $('shiftInfo').showModal();
});
// "Release-Zeit": when the episodes really come out here, noted by the group. Saved as the distance to the Japanese
// time ("releases" in moves.json), so it counts every week, and no job overwrites it (withOwnReleases in common.js).
let releasing = null;
const releaseRow = key =>
  editorGroupRows().find(r => r.it && !r.pause && !r.extra && norm(r.show?.romaji || r.show?.english) === key);
function openRelease({ m, it, when, links }) {
  const own = ownReleases.find(r => r.id === m.id);
  releasing = { id: m.id, title: m.title.english || m.title.romaji, aired: it.airingAt };
  const aired = new Date(it.airingAt * 1000);
  $('releaseName').textContent = releasing.title;
  $('releaseFrom').textContent =
    `In Japan: ${shortDayDate(aired)}, ${clockHM.format(aired)}. Wann kommt diese Folge offiziell raus? Gilt für alle und auch für die nächsten Folgen.`;
  $('releaseDay').replaceChildren(
    ...Array.from({ length: 8 }, (_, i) => isoPlus(isoDay(aired), i - 1)).map(
      d => new Option(shortDayDate(new Date(d + 'T12:00:00')), d)
    )
  );
  $('releaseDay').value = isoDay(when);
  $('releaseTime').value = clockHM.format(when);
  const services = SERVICES.map(s => s.label);
  $('releaseService').replaceChildren(...services.map(s => new Option(s)), new Option('Anderer Dienst', ''));
  $('releaseService').value =
    own?.service ?? services.find(s => (links || []).some(l => l.label.replace('-Suche', '') === s)) ?? '';
  $('releaseRemove').hidden = !own;
  $('releaseMsg').textContent = '';
  $('releaseDlg').showModal();
}
async function saveRelease(release, done) {
  if ($('releaseDlg').saveToken) return;
  const editor = beginEditorSave('releaseDlg', 'releaseMsg');
  try {
    const res = await fetch(delaysUrl, {
      method: 'POST',
      headers: headersAs(planPerson, { 'Content-Type': 'application/json' }),
      body: JSON.stringify({ release })
    });
    const file = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(file.error || `Speicher-Dienst antwortet ${res.status}`);
    ownReleases = goodReleases(file.releases);
    applyOwnReleases();
    keepOwnSave(file);
    if (editor.active()) $('releaseDlg').close();
    if (lastWeekRender && view === 'week') render(...lastWeekRender, false, true);
    notice(`${done} Alle sehen es in etwa einer Minute.`);
  } catch (e) {
    editor.failed(e);
  } finally {
    editor.finish();
  }
}
$('moveRelease').onclick = () => {
  const row = releaseRow(moving.key);
  $('moveDlg').close();
  if (row) openRelease(row);
};
$('releaseSave').onclick = () => {
  const time = normalizeMoveTime($('releaseTime').value);
  if (!time) {
    $('releaseMsg').textContent = 'Uhrzeit wie 17:00.';
    return;
  }
  const { id, title, aired } = releasing,
    at = new Date(`${$('releaseDay').value}T${time}:00`);
  saveRelease(
    { id, title, offset: Math.round(at / 1000) - aired, service: $('releaseService').value },
    `${title}: Release ab jetzt ${shortDayName(at)} ${time}.`
  );
};
$('releaseRemove').onclick = () =>
  saveRelease({ id: releasing.id, remove: true }, `${releasing.title}: wieder die automatische Release-Zeit.`);
