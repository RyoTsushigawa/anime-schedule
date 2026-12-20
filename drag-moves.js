(() => {
  let source = null,
    target = null,
    dragWeek = null,
    touch = null,
    members = [],
    sourceGroup = null;
  let cardTouch = null,
    holdTimer = null;
  const hint = $('dragHint');
  const scope = $('editScope');
  const swapButton = document.createElement('button');
  swapButton.type = 'button';
  swapButton.id = 'dragSwap';
  swapButton.className = 'pill week-only';
  swapButton.textContent = '⇄ Tauschen';
  swapButton.title = 'Zwei gleich lange Slots durch Ziehen tauschen';
  swapButton.setAttribute('aria-pressed', 'false');
  let swapMode = false;
  scope?.after(swapButton);
  function syncSwapMode() {
    if (!globalThis.document?.documentElement) return;
    swapButton.hidden = !scope || scope.hidden || !allowed();
    if (swapButton.hidden) {
      swapMode = false;
      swapButton.setAttribute('aria-pressed', 'false');
    }
  }
  swapButton.onclick = () => {
    swapMode = !swapMode;
    swapButton.setAttribute('aria-pressed', String(swapMode));
  };
  if (scope) new MutationObserver(syncSwapMode).observe(scope, { attributes: true, attributeFilter: ['hidden'] });
  const dragInstructions = () =>
    swapMode ? 'Tauschen: auf einen gleich langen Slot ziehen' : 'Oben: davor · Mitte: parallel · Unten: danach';
  // live preview: a card where the show would land, so the shows after it visibly make room (with the time that
  // will be saved); beside a show when they'd share the slot. Removed on drop or cancel.
  const ghost = document.createElement('div');
  ghost.className = 'drop-ghost';
  ghost.setAttribute('aria-hidden', 'true');
  let ghostAt = '';
  let projections = new Map();
  function dragPayload(to) {
    return [
      { tag: to.tag, time: to.time, parallel: to.parallel, ...(to.swap && { swap: true }) },
      (to.shift || []).map(({ title, fromTag, fromTime, time, tag }) => ({
        title,
        fromTag,
        fromTime,
        to: { tag: tag || to.tag, time }
      }))
    ];
  }
  function previewProjection(to) {
    if (!to || typeof projectDragMove !== 'function') return;
    const [placement, shifts] = dragPayload(to);
    const key = JSON.stringify([placement, shifts]);
    if (!projections.has(key)) {
      try {
        projections.set(key, projectDragMove(placement, shifts, members));
      } catch {
        projections.set(key, null);
      }
    }
    to.projection = projections.get(key);
  }
  const actualLabel = (result, tag) =>
    !result
      ? 'Nicht im Plan'
      : [result.tag !== tag ? result.tag : '', result.time, result.paused ? 'Pause' : ''].filter(Boolean).join(' ');
  function projectedSource(to) {
    if (!to.projection) return '';
    const values = [...new Set(to.projection.dragged.map(x => actualLabel(x.result, to.tag)))];
    return values.join(' / ');
  }
  function placeGhost(to) {
    if (!to) {
      ghost.remove();
      ghostAt = '';
      return;
    }
    const key = [
      to.tag,
      to.mark,
      to.time,
      projectedSource(to),
      to.row ? [...to.day.querySelectorAll('.row')].indexOf(to.row) : -1
    ].join('|');
    if (key === ghostAt && ghost.isConnected) return;
    ghostAt = key;
    const beside = to.mark === 'drop-slot' && !to.swap;
    ghost.classList.toggle('beside', beside);
    const name = source.dataset.moveName || source.dataset.moveTitle;
    const label = members.length > 1 ? members.length + ' Serien · ganzer Slot' : name;
    const action = to.swap
      ? 'Tauschen ↔ ' + to.swapTime
      : to.empty
        ? 'Freier Planplatz'
        : to.parallel
          ? 'Parallel'
          : to.mark === 'drop-before'
            ? 'Davor'
            : 'Danach';
    const actual = projectedSource(to);
    ghost.classList.toggle('has-projection', !!actual && actual !== to.time);
    const display = actual && actual !== to.time ? actual + ' · Plan ' + to.time : to.time || 'frei';
    ghost.innerHTML = `<span class="drop-ghost-time">${esc(display)}${to.parallel ? ' · daneben' : ''}</span><b>${esc(label)}</b><span class="drop-ghost-action">${action}</span>`;
    // before/after a show of a shared slot: before/after the whole group; "daneben": inside it, after that show
    const anchor = to.row && !beside ? to.row.closest('.shared') || to.row : to.row;
    if (to.empty) to.empty.after(ghost);
    else if (to.mark === 'drop-before' || to.swap) anchor.before(ghost);
    else if (anchor) anchor.after(ghost);
    else {
      const rows = activeRows(to.day),
        last = rows.at(-1);
      last ? (last.closest('.shared') || last).after(ghost) : to.day.querySelector('h2').after(ghost);
    }
  }
  const allowed = () => canMove() && view === 'week' && !document.body.classList.contains('no-move');
  const memberButtons = group =>
    [...group.querySelectorAll(':scope > .row')].map(row => row.querySelector('button.move:not([data-extra])'));
  const groupOf = el => el?.closest?.('.parallel-slot');
  const sourceContains = row => members.some(b => row?.contains(b));
  const activeRows = day => [...day.querySelectorAll('.row[data-watch-time]')].filter(r => !sourceContains(r));
  function prepareCards() {
    if (!globalThis.document?.documentElement) {
      observer.disconnect();
      return;
    }
    syncSwapMode();
    if (source && (!allowed() || members.some(b => !b.isConnected))) clean(true);
    for (const row of document.querySelectorAll('#list .row')) {
      const on = allowed() && !!row.querySelector('button.move:not([data-extra])');
      row.draggable = on;
      row.classList.toggle('move-card', on);
    }
    for (const group of document.querySelectorAll('#list .parallel-slot')) {
      const buttons = memberButtons(group);
      let handle = group.querySelector(':scope > .parallel-drag-handle');
      if (!allowed() || buttons.length < 2 || buttons.some(b => !b || b.disabled)) {
        handle?.remove();
        continue;
      }
      if (!handle) {
        handle = document.createElement('button');
        handle.type = 'button';
        handle.className = 'parallel-drag-handle';
        handle.draggable = true;
        handle.title = 'Ganzen Parallel-Slot ziehen oder klicken zum Verschieben';
        group.prepend(handle);
      }
      const label = '⠿ Ganzen Slot ziehen · ' + buttons.length + ' Serien';
      if (handle.textContent !== label) handle.textContent = label;
    }
  }
  const observer = new MutationObserver(prepareCards);
  observer.observe($('list'), { childList: true, subtree: true });
  observer.observe(document.body, { attributes: true, attributeFilter: ['class'] });
  prepareCards();
  function cardSource(element) {
    const handle = element?.closest?.('.parallel-drag-handle');
    if (handle) return handle;
    if (element?.closest?.('button:not(.move), input, select, textarea, .links a')) return null;
    return element?.closest?.('#list .row')?.querySelector('button.move:not([data-extra])') || null;
  }
  function clean(suppress = false) {
    clearTimeout(holdTimer);
    holdTimer = null;
    cardTouch = null;
    unbindCardTouch();
    ghost.remove();
    ghostAt = '';
    document.querySelectorAll('#list .drop-empty-slot').forEach(el => el.remove());
    markShift();
    document
      .querySelectorAll('.drop-day,.drop-slot,.drop-before,.drop-after,.move-dragging')
      .forEach(el => el.classList.remove('drop-day', 'drop-slot', 'drop-before', 'drop-after', 'move-dragging'));
    document.body.classList.remove('dnd-moving');
    hint.hidden = true;
    source = null;
    target = null;
    touch = null;
    members = [];
    sourceGroup = null;
    if (suppress) {
      document.body.dataset.suppressMoveClick = '1';
      setTimeout(() => delete document.body.dataset.suppressMoveClick, 400);
    }
  }
  function begin(control) {
    if (!allowed() || control.disabled || !control.isConnected) return false;
    const group = control.matches('.parallel-drag-handle') ? groupOf(control) : null;
    const buttons = group ? memberButtons(group) : [control];
    if (!buttons.length || buttons.some(b => !b || b.disabled)) return false;
    members = buttons;
    source = members[0];
    sourceGroup = group;
    dragWeek = weekOffset;
    planDays = null;
    projections = new Map();
    (group || source.closest('.row'))?.classList.add('move-dragging');
    document.body.classList.add('dnd-moving');
    if (!swapMode) prepareEmptyTargets();
    hint.textContent = dragInstructions();
    hint.hidden = false;
    return true;
  }
  const minutes = row => {
    const hm = parseTime(row?.dataset.watchTime);
    return hm ? (hm[0] < NIGHT_UNTIL ? hm[0] + 24 : hm[0]) * 60 + hm[1] : null;
  };
  const clock = n =>
    n === null || n < 0 || n >= 30 * 60
      ? ''
      : `${String(Math.floor(n / 60) % 24).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`;
  const slots = row => (Number(row?.dataset.len) || 1) * SLOT_MINUTES;
  const sourceLength = () => Math.max(SLOT_MINUTES, ...members.map(b => slots(b.closest('.row'))));
  // the whole group's plan for the dragged week (also the shows a solo view hides), read once per drag
  let planDays = null;
  function planRows(day) {
    planDays ||= render(...lastWeekRender, true);
    return (planDays.find(d => isoDay(d.date) === day.dataset.date)?.rows || [])
      .filter(r => r.show && !r.extra && !r.pause && !r.skipped && Number.isFinite(r.watchAt))
      .map(r => ({
        key: norm(r.show.romaji || r.show.english),
        title: r.show.romaji || r.show.english,
        from: r.slot?.from || r.slot || {},
        at: minutes({ dataset: { watchTime: clockHM.format(new Date(r.plannedAt ?? r.watchAt)) } }),
        len: (r.episodes?.length > 1 || r.long ? 2 : 1) * SLOT_MINUTES
      }));
  }
  function plannedMinute(day, row) {
    const key = norm(row?.querySelector('button.move:not([data-extra])')?.dataset.moveTitle || '');
    return planRows(day).find(x => x.key === key)?.at ?? minutes(row);
  }
  const otherShows = day => {
    const keys = new Set(members.map(b => norm(b.dataset.moveTitle)));
    return planRows(day).filter(x => !keys.has(x.key) && x.at !== null);
  };
  // Offer only real gaps in the whole group's original plan, including shows hidden by Solo.
  // The target length is the longest show in the dragged slot; a double episode never fits a half-hour gap.
  function prepareEmptyTargets() {
    for (const day of document.querySelectorAll('#list .day[data-move-day]:not(.hidden-by-search)')) {
      const items = planRows(day).filter(x => x.at !== null);
      const starts = [...new Set(items.map(x => x.at))].sort((a, b) => a - b);
      let end = starts[0] ?? 19 * 60;
      const length = sourceLength();
      const candidates = [];
      for (const start of starts) {
        for (let at = end; at + length <= start; at += SLOT_MINUTES) candidates.push(at);
        end = Math.max(end, start + Math.max(...items.filter(x => x.at === start).map(x => x.len)));
      }
      // One explicit end-of-evening target (or the default start on a free day).
      candidates.push(end);
      for (const at of candidates) {
        if (!clock(at) || at + length > 30 * 60) continue;
        const el = document.createElement('div');
        el.className = 'drop-empty-slot';
        el.dataset.emptyTime = clock(at);
        el.setAttribute('aria-hidden', 'true');
        el.textContent = clock(at) + ' · Freier Planplatz';
        const rows = [...day.querySelectorAll('.row[data-watch-time]:not(.hidden-by-search)')];
        const anchor = rows.find(row => plannedMinute(day, row) >= at);
        if (anchor) (groupOf(anchor) || anchor).before(el);
        else {
          const last = rows.at(-1);
          if (last) (groupOf(last) || last).after(el);
          else day.querySelector('h2').after(el);
        }
      }
    }
  }
  // the shows from `at` on that would overlap move one after another until a free slot takes up the push
  function pushed(day, at, length) {
    const out = [],
      items = otherShows(day);
    let next = at + length;
    for (const time of [...new Set(items.map(x => x.at))].filter(t => t >= at).sort((a, b) => a - b)) {
      if (time >= next) break;
      const group = items.filter(x => x.at === time);
      for (const x of group)
        out.push({ title: x.title, fromTag: x.from.tag || '', fromTime: x.from.time || '', time: clock(next) });
      next += Math.max(SLOT_MINUTES, ...group.map(x => x.len));
    }
    return out;
  }
  function markShift(to) {
    for (const t of document.querySelectorAll('#list [data-drop-was]')) {
      t.innerHTML = t.dataset.dropWas;
      delete t.dataset.dropWas;
    }
    if (to?.projection) {
      const annotations = new Map();
      for (const row of $('list').querySelectorAll('.row[data-watch-time]')) {
        if (sourceContains(row)) continue;
        const key = norm(row.querySelector('button.move:not([data-extra])')?.dataset.moveTitle || '');
        if (!to.projection.affected.has(key)) continue;
        const t = row.querySelector('.time') || groupOf(row)?.querySelector('.parallel-heading b');
        if (!t) continue;
        const result = to.projection.affected.get(key);
        const label = actualLabel(result, row.closest('.day')?.dataset.moveDay);
        if (!annotations.has(t))
          annotations.set(t, { old: to.projection.before.get(key)?.time || row.dataset.watchTime, labels: new Set() });
        annotations.get(t).labels.add(label);
      }
      for (const [t, { old, labels }] of annotations) {
        t.dataset.dropWas = t.innerHTML;
        t.innerHTML = `<s>${esc(old)}</s> ${esc([...labels].join(' / '))}`;
      }
      return;
    }
    for (const { title, time } of to?.shift || []) {
      const row = [...(to.swap ? $('list') : to.day).querySelectorAll('.row')].find(
        r => norm(r.querySelector('button.move:not([data-extra])')?.dataset.moveTitle || '') === norm(title)
      );
      const t = row?.querySelector('.time') || groupOf(row)?.querySelector('.parallel-heading b');
      if (!t || t.hasAttribute('data-drop-was')) continue;
      t.dataset.dropWas = t.innerHTML;
      t.innerHTML = `<s>${esc(row.dataset.watchTime)}</s> ${esc(to.swap ? to.swapTag + ' ' + time : time)}`;
    }
  }
  // Swap complete planned slots, not the adjusted watch times. A partial hidden or parallel
  // source is refused; all destination members are included. Equal lengths keep adjacent slots intact.
  function swapDestination(day, row) {
    if (!row) return null;
    const originDay = source.closest('.day');
    const sourceItems = planRows(originDay);
    const origin = sourceItems.find(x => x.key === norm(source.dataset.moveTitle));
    const key = norm(row.querySelector('button.move:not([data-extra])')?.dataset.moveTitle || '');
    const destItems = planRows(day);
    const destination = destItems.find(x => x.key === key);
    if (!origin || !destination || origin.at === null || destination.at === null) return null;
    const originSlot = sourceItems.filter(x => x.at === origin.at);
    const destSlot = destItems.filter(x => x.at === destination.at);
    const memberKeys = new Set(members.map(b => norm(b.dataset.moveTitle)));
    if (originSlot.length !== members.length || originSlot.some(x => !memberKeys.has(x.key))) return null;
    if (destSlot.some(x => memberKeys.has(x.key))) return null;
    const length = Math.max(...originSlot.map(x => x.len));
    if (length !== Math.max(...destSlot.map(x => x.len))) return null;
    // Refuse existing overlaps with adjacent original slots as well.
    const overlaps = (items, at) => items.some(x => x.at !== at && x.at < at + length && x.at + x.len > at);
    if (overlaps(sourceItems, origin.at) || overlaps(destItems, destination.at)) return null;
    const tag = day.dataset.moveDay,
      swapTag = originDay.dataset.moveDay;
    const swapTime = clock(origin.at),
      time = clock(destination.at);
    if (!swapTime || !time) return null;
    return {
      day,
      row,
      tag,
      time,
      swap: true,
      swapTime,
      swapTag,
      parallel: false,
      mark: 'drop-slot',
      shift: destSlot.map(x => ({
        title: x.title,
        fromTag: x.from.tag || '',
        fromTime: x.from.time || '',
        time: swapTime,
        tag: swapTag
      }))
    };
  }
  function destination(element, y) {
    const day = element?.closest?.('#list .day[data-move-day]');
    if (!day) return null;
    const tag = day.dataset.moveDay;
    const keep = !pauseShiftEnabled(day.dataset.date);
    const rows = activeRows(day);
    const group = groupOf(element);
    if (group && group === sourceGroup) return null;
    const row = element.closest('.row[data-watch-time]') || group?.querySelector('.row[data-watch-time]');
    if (sourceContains(row)) return null;
    if (swapMode) return swapDestination(day, row);
    const items = otherShows(day);
    const lengthAt = at => Math.max(SLOT_MINUTES, ...items.filter(x => x.at === at).map(x => x.len));
    const empty = element.closest('.drop-empty-slot');
    if (empty) {
      const at = minutes({ dataset: { watchTime: empty.dataset.emptyTime } });
      if (at === null || items.some(x => x.at < at + sourceLength() && x.at + x.len > at)) return null;
      return { day, row: null, empty, tag, time: clock(at), parallel: false, mark: 'drop-empty', keep, shift: [] };
    }
    const beside = (row, at) => ({ day, row, tag, time: clock(at), parallel: true, mark: 'drop-slot', keep });
    if (row) {
      // The entire parallel slot is one target, not two independent vertical drop zones.
      const box = (group || row).getBoundingClientRect();
      const f = box.height && y !== undefined ? (y - box.top) / box.height : 0.5;
      const here = plannedMinute(day, row);
      if (here === null) return null;
      if (f > 0.25 && f < 0.75) return beside(row, here);
      const before = f <= 0.25;
      let at = before ? here : here + Math.max(slots(row), lengthAt(here));
      if (keep && before) {
        // Use the preceding empty slot when it fits. Otherwise share the target instead of shifting it.
        const preceding = here - sourceLength();
        const occupied = items.some(x => x.at < here && x.at + x.len > preceding);
        if (occupied || !clock(preceding)) return beside(row, here);
        at = preceding;
      }
      if (keep && !before) {
        const occupied = items.find(x => x.at <= at && x.at + x.len > at);
        if (occupied) return beside(rows.find(r => plannedMinute(day, r) === occupied.at) || row, occupied.at);
      }
      return {
        day,
        row,
        tag,
        time: clock(at),
        parallel: false,
        mark: before ? 'drop-before' : 'drop-after',
        keep,
        shift: keep ? [] : pushed(day, at, sourceLength())
      };
    }
    // Empty space (including the list of pauses) means the end of the last active slot.
    const times = [...rows.map(r => plannedMinute(day, r)), ...items.map(x => x.at)].filter(n => n !== null);
    const last = times.length ? Math.max(...times) : null;
    const at = last === null ? 19 * 60 : last + lengthAt(last);
    return { day, row: null, tag, time: clock(at), parallel: false, mark: 'drop-day', keep };
  }
  function hover(element, y) {
    if (element?.closest?.('.drop-ghost')) return; // over the preview itself: where it is stays the target
    document
      .querySelectorAll('.drop-day,.drop-slot,.drop-before,.drop-after')
      .forEach(el => el.classList.remove('drop-day', 'drop-slot', 'drop-before', 'drop-after'));
    target = destination(element, y);
    if (target && !target.time) target = null;
    if (target?.row) (groupOf(target.row) || target.row).classList.add(target.mark);
    previewProjection(target);
    placeGhost(target);
    markShift(target);
    hint.textContent = target
      ? target.swap
        ? `${target.tag} ${target.time} ↔ ${target.swapTag} ${target.swapTime} · Slots tauschen`
        : `${target.time} · ${target.empty ? 'Freier Planplatz' : target.parallel ? 'Parallel' : target.mark === 'drop-before' ? 'Davor' : 'Danach'}${target.keep ? ' · Zeiten bleiben' : target.shift?.length ? ' · ' + target.shift.length + ' Serien rücken weiter' : ''}`
      : dragInstructions();
    const actual = target && projectedSource(target);
    if (actual && actual !== target.time) hint.textContent += ' · Tatsächlich: ' + actual;
  }
  function drop() {
    const button = source,
      to = target,
      group = members;
    const valid = allowed() && weekOffset === dragWeek && group.every(b => b.isConnected) && to?.day.isConnected;
    clean(true);
    if (valid && button && to) placeByDrag(button, ...dragPayload(to), group);
  }
  $('list').addEventListener('dragstart', event => {
    const button = cardSource(event.target);
    if (!button || !begin(button)) {
      if (allowed()) event.preventDefault();
      return;
    }
    event.dataTransfer?.setData('text/plain', members.map(b => b.dataset.moveTitle).join(', '));
    if (event.dataTransfer) event.dataTransfer.effectAllowed = 'move';
  });
  $('list').addEventListener('dragover', event => {
    if (!source || !allowed()) return;
    hover(event.target, event.clientY);
    if (target) {
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
    }
  });
  $('list').addEventListener('drop', event => {
    if (!source) return;
    event.preventDefault();
    hover(event.target, event.clientY);
    drop();
  });
  document.addEventListener('dragend', () => {
    if (source) clean(true);
  });
  $('list').addEventListener('pointerdown', event => {
    if (event.pointerType === 'mouse' || !allowed()) return;
    const button = event.target.closest?.('button.parallel-drag-handle, button.move:not([data-extra])');
    if (!button || button.disabled) return;
    touch = { button, x: event.clientX, y: event.clientY, id: event.pointerId, active: false };
    button.setPointerCapture?.(event.pointerId);
  });
  document.addEventListener(
    'pointermove',
    event => {
      if (!touch || event.pointerId !== touch.id) return;
      if (!touch.active && Math.hypot(event.clientX - touch.x, event.clientY - touch.y) > 8)
        touch.active = begin(touch.button);
      if (!touch?.active) return;
      event.preventDefault();
      hover(document.elementFromPoint(event.clientX, event.clientY), event.clientY);
      if (event.clientY < 100) scrollBy(0, -16);
      else if (event.clientY > innerHeight - 80) scrollBy(0, 16);
    },
    { passive: false }
  );
  document.addEventListener('pointerup', event => {
    if (!touch || event.pointerId !== touch.id) return;
    const active = touch.active;
    if (active) {
      event.preventDefault();
      hover(document.elementFromPoint(event.clientX, event.clientY), event.clientY);
      drop();
    } else touch = null;
  });
  document.addEventListener('pointercancel', () => {
    if (touch) clean(true);
  });
  const onCardTouchMove = event => {
    if (!cardTouch || !event.touches.length) return;
    const point = event.touches[0];
    if (!cardTouch.active) {
      if (Math.hypot(point.clientX - cardTouch.x, point.clientY - cardTouch.y) > 8) {
        clearTimeout(holdTimer);
        cardTouch = null;
        unbindCardTouch();
      }
      return;
    }
    event.preventDefault();
    hover(document.elementFromPoint(point.clientX, point.clientY), point.clientY);
    if (point.clientY < 100) scrollBy(0, -16);
    else if (point.clientY > innerHeight - 80) scrollBy(0, 16);
  };
  const onCardTouchEnd = event => {
    if (!cardTouch) return;
    clearTimeout(holdTimer);
    const active = cardTouch.active;
    if (active) {
      event.preventDefault();
      const point = event.changedTouches[0];
      if (point) hover(document.elementFromPoint(point.clientX, point.clientY), point.clientY);
      drop();
    } else {
      cardTouch = null;
      unbindCardTouch();
    }
  };
  const onCardTouchCancel = () => {
    if (cardTouch) clean(true);
  };
  function unbindCardTouch() {
    document.removeEventListener('touchmove', onCardTouchMove);
    document.removeEventListener('touchend', onCardTouchEnd);
    document.removeEventListener('touchcancel', onCardTouchCancel);
  }
  $('list').addEventListener(
    'touchstart',
    event => {
      if (!allowed() || event.touches.length !== 1 || event.target.closest('a,button,input,select,textarea')) return;
      const button = cardSource(event.target),
        point = event.touches[0];
      if (!button) return;
      cardTouch = { button, x: point.clientX, y: point.clientY, active: false };
      document.addEventListener('touchmove', onCardTouchMove, { passive: false });
      document.addEventListener('touchend', onCardTouchEnd, { passive: false });
      document.addEventListener('touchcancel', onCardTouchCancel);
      holdTimer = setTimeout(() => {
        if (cardTouch) cardTouch.active = begin(button);
      }, 300);
    },
    { passive: true }
  );
  document.addEventListener('contextmenu', event => {
    if (cardTouch?.active) event.preventDefault();
  });
  document.addEventListener(
    'click',
    event => {
      const moveControl = event.target.closest?.('#list .row, #list .parallel-drag-handle');
      if (document.body.dataset.suppressMoveClick && moveControl) {
        event.preventDefault();
        event.stopPropagation();
      }
    },
    true
  );
  $('list').addEventListener('click', event => {
    const handle = event.target.closest?.('.parallel-drag-handle');
    if (handle && allowed()) memberButtons(groupOf(handle))[0]?.click();
  });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && source) {
      event.preventDefault();
      clean(true);
    }
  });
})();
