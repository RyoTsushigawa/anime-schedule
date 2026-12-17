(() => {
  let source = null,
    target = null,
    dragWeek = null,
    touch = null;
  let cardTouch = null,
    holdTimer = null;
  const hint = $('dragHint');
  // live preview: a card where the show would land, so the shows after it visibly make room (with the time that
  // will be saved); beside a show when they'd share the slot. Removed on drop or cancel.
  const ghost = document.createElement('div');
  ghost.className = 'drop-ghost';
  ghost.setAttribute('aria-hidden', 'true');
  let ghostAt = '';
  function placeGhost(to) {
    if (!to) {
      ghost.remove();
      ghostAt = '';
      return;
    }
    const key = [to.tag, to.mark, to.time, to.row ? [...to.day.querySelectorAll('.row')].indexOf(to.row) : -1].join(
      '|'
    );
    if (key === ghostAt && ghost.isConnected) return;
    ghostAt = key;
    const beside = to.mark === 'drop-slot';
    ghost.classList.toggle('beside', beside);
    ghost.innerHTML = `<span class="drop-ghost-time">${esc(to.time || 'frei')}${to.parallel ? ' · daneben' : ''}</span><b>${esc(source?.dataset.moveTitle || '')}</b>`;
    // before/after a show of a shared slot: before/after the whole group; "daneben": inside it, after that show
    const anchor = to.row && !beside ? to.row.closest('.shared') || to.row : to.row;
    if (to.mark === 'drop-before') anchor.before(ghost);
    else if (anchor) anchor.after(ghost);
    else {
      const rows = [...to.day.querySelectorAll('.row')].filter(r => !r.contains(source)),
        last = rows.at(-1);
      last ? (last.closest('.shared') || last).after(ghost) : to.day.querySelector('h2').after(ghost);
    }
  }
  const allowed = () => canMove() && view === 'week' && !document.body.classList.contains('no-move');
  function prepareCards() {
    if (!globalThis.document?.documentElement) {
      observer.disconnect();
      return;
    }
    if (source && !source.isConnected) clean(true);
    for (const row of document.querySelectorAll('#list .row')) {
      const on = allowed() && !!row.querySelector('button.move:not([data-extra])');
      row.draggable = on;
      row.classList.toggle('move-card', on);
    }
  }
  const observer = new MutationObserver(prepareCards);
  observer.observe($('list'), { childList: true, subtree: true });
  observer.observe(document.body, { attributes: true, attributeFilter: ['class'] });
  prepareCards();
  function cardSource(element) {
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
    markShift();
    document
      .querySelectorAll('.drop-day,.drop-slot,.drop-before,.drop-after,.move-dragging')
      .forEach(el => el.classList.remove('drop-day', 'drop-slot', 'drop-before', 'drop-after', 'move-dragging'));
    document.body.classList.remove('dnd-moving');
    hint.hidden = true;
    source = null;
    target = null;
    touch = null;
    if (suppress) {
      document.body.dataset.suppressMoveClick = '1';
      setTimeout(() => delete document.body.dataset.suppressMoveClick, 400);
    }
  }
  function begin(button) {
    if (!allowed() || button.disabled || !button.isConnected) return false;
    source = button;
    dragWeek = weekOffset;
    planDays = null;
    button.closest('.row')?.classList.add('move-dragging');
    document.body.classList.add('dnd-moving');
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
        at: minutes({ dataset: { watchTime: clockHM.format(new Date(r.watchAt)) } }),
        len: (r.episodes?.length > 1 || r.long ? 2 : 1) * SLOT_MINUTES
      }));
  }
  // the shows from `at` on that would overlap move one after another until a free slot takes up the push
  function pushed(day, at, length) {
    const out = [],
      items = planRows(day).filter(x => x.key !== norm(source.dataset.moveTitle) && x.at !== null);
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
    for (const t of document.querySelectorAll('#list .time[data-drop-was]')) {
      t.innerHTML = t.dataset.dropWas;
      delete t.dataset.dropWas;
    }
    for (const { title, time } of to?.shift || []) {
      const t = [...to.day.querySelectorAll('.row')]
        .find(r => norm(r.querySelector('button.move:not([data-extra])')?.dataset.moveTitle || '') === norm(title))
        ?.querySelector('.time');
      if (!t) continue;
      t.dataset.dropWas = t.innerHTML;
      t.innerHTML = `<s>${esc(t.closest('.row').dataset.watchTime)}</s> ${esc(time)}`;
    }
  }
  const between = (a, b, before) =>
    a === null && b === null ? 19 * 60 : before ? (b ?? a + 60) - 30 : (a ?? b + 60) + 30;
  function destination(element, y) {
    const day = element?.closest?.('#list .day[data-move-day]');
    if (!day) return null;
    const tag = day.dataset.moveDay;
    const rows = [...day.querySelectorAll('.row[data-watch-time]')].filter(r => !r.contains(source));
    const row = element.closest('.row[data-watch-time]');
    if (row?.contains(source)) return null;
    if (row) {
      const box = row.getBoundingClientRect(),
        f = box.height && y !== undefined ? (y - box.top) / box.height : 0.5;
      if (f > 0.25 && f < 0.75)
        return { day, row, tag, time: row.dataset.watchTime, parallel: true, mark: 'drop-slot' };
      const before = f <= 0.25,
        here = minutes(row);
      if (here === null)
        return { day, row, tag, time: '', parallel: false, mark: before ? 'drop-before' : 'drop-after' };
      // before a show: its slot; after it: the slot after it (a shared slot counts as one, its longest show decides)
      const at = before
        ? here
        : here +
          Math.max(
            slots(row),
            ...planRows(day)
              .filter(x => x.at === here)
              .map(x => x.len)
          );
      return {
        day,
        row,
        tag,
        time: clock(at),
        parallel: false,
        mark: before ? 'drop-before' : 'drop-after',
        shift: pushed(day, at, slots(source.closest('.row')))
      };
    }
    const times = rows.map(minutes).filter(n => n !== null);
    return {
      day,
      row: null,
      tag,
      time: clock(between(times.length ? Math.max(...times) : null, null, false)),
      parallel: false,
      mark: 'drop-day'
    };
  }
  function hover(element, y) {
    if (element?.closest?.('.drop-ghost')) return; // over the preview itself: where it is stays the target
    document
      .querySelectorAll('.drop-day,.drop-slot,.drop-before,.drop-after')
      .forEach(el => el.classList.remove('drop-day', 'drop-slot', 'drop-before', 'drop-after'));
    target = destination(element, y);
    if (target?.mark === 'drop-slot') target.row.classList.add('drop-slot');
    placeGhost(target);
    markShift(target);
  }
  function drop() {
    const button = source,
      to = target;
    const valid = allowed() && weekOffset === dragWeek && button?.isConnected && to?.day.isConnected;
    clean(true);
    if (valid && button && to)
      placeByDrag(
        button,
        { tag: to.tag, time: to.time, parallel: to.parallel },
        (to.shift || []).map(({ title, fromTag, fromTime, time }) => ({
          title,
          fromTag,
          fromTime,
          to: { tag: to.tag, time }
        }))
      );
  }
  $('list').addEventListener('dragstart', event => {
    const button = cardSource(event.target);
    if (!button || !begin(button)) {
      if (allowed()) event.preventDefault();
      return;
    }
    event.dataTransfer?.setData('text/plain', button.dataset.moveTitle);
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
    const button = event.target.closest?.('button.move:not([data-extra])');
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
      if (document.body.dataset.suppressMoveClick && event.target.closest?.('#list .row')) {
        event.preventDefault();
        event.stopPropagation();
      }
    },
    true
  );
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && source) {
      event.preventDefault();
      clean(true);
    }
  });
})();
