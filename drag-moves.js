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
  let blockOffsets = [],
    blockSpan = 0,
    blockSlots = 0;
  // the picks of the Edit bar (app-dayedit.js): dragging a picked show takes all picked shows of its day along
  const picked = () => (typeof editSelection === 'function' ? editSelection() : []);
  const dragInstructions = () =>
    blockSlots > 1
      ? 'Block vor oder hinter eine Serie ziehen'
      : 'Auf eine Serie: tauschen · rechts daneben · an den Rand: davor oder danach';
  // live preview, laid over the plan so nothing under the pointer moves while dragging: on the target card
  // (tauschen, daneben) or as a line where the show would be put in (davor, danach). Removed on drop or cancel.
  const ghost = document.createElement('div');
  ghost.className = 'drop-ghost';
  ghost.setAttribute('aria-hidden', 'true');
  let ghostAt = '';
  let projections = new Map();
  const memberTimes = to =>
    blockSlots > 1 ? blockOffsets.map(offset => clock(minutes({ dataset: { watchTime: to.time } }) + offset)) : null;
  const plannedSource = to => [...new Set(memberTimes(to) || [to.time])].join(' / ');
  function dragPayload(to) {
    return [
      {
        tag: to.tag,
        time: to.time,
        parallel: to.parallel,
        ...(to.swap && { swap: true }),
        ...(to.review && { review: true }),
        ...(blockSlots > 1 && { memberTimes: memberTimes(to) })
      },
      (to.shift || []).map(({ title, block, fromTag, fromTime, time, tag }) => ({
        title,
        block,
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
  const bothText = people =>
    people.length
      ? `<small>⚠ ${esc(people.length > 3 ? people.slice(0, 2).join(', ') + ' und ' + (people.length - 2) + ' weitere' : people.join(', '))} ${people.length > 1 ? 'schauen' : 'schaut'} beide</small>`
      : '';
  // who would have two shows at once when the dragged ones go beside those in that slot
  function watchBoth(to) {
    const keys = new Set(members.map(b => norm(b.dataset.moveTitle)));
    const mine = planRows(source.closest('.day')).filter(x => keys.has(x.key));
    const there = otherShows(to.day).filter(x => clock(x.at) === to.time);
    return [...new Set(mine.flatMap(x => x.who))].filter(p => there.some(x => x.who.includes(p)));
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
      to.refused || (to.swap ? 'swap' : to.parallel ? 'beside' : ''),
      projectedSource(to),
      to.row ? [...to.day.querySelectorAll('.row')].indexOf(to.row) : -1
    ].join('|');
    if (key === ghostAt && ghost.isConnected) return;
    ghostAt = key;
    const onCard = to.mark === 'drop-slot' && to.row;
    ghost.classList.toggle('on-card', !!onCard);
    ghost.classList.toggle('beside', !!onCard && !to.swap && !to.refused);
    ghost.classList.toggle('refused', !!to.refused);
    const name = source.dataset.moveName || source.dataset.moveTitle;
    const label =
      blockSlots > 1
        ? blockSlots + ' Slots · ' + members.length + ' Serien'
        : members.length > 1
          ? members.length + ' Serien · ganzer Slot'
          : name;
    if (to.refused) {
      ghost.innerHTML = `<b>Tauschen geht nicht</b><span class="drop-ghost-action">${esc(to.refused)}</span>`;
      to.row.append(ghost);
      return;
    }
    const action = to.swap
      ? 'Tauschen ↔ ' + to.swapTag + ' ' + to.swapTime
      : to.parallel
        ? 'Daneben'
        : to.mark === 'drop-before'
          ? 'Davor einfügen'
          : 'Danach einfügen';
    const actual = projectedSource(to),
      planned = plannedSource(to);
    ghost.classList.toggle('has-projection', (!!actual && actual !== planned) || blockSlots > 1);
    const display = actual && actual !== planned ? actual + ' · Plan ' + planned : planned || 'frei';
    ghost.innerHTML = `<span class="drop-ghost-time">${esc(display)}</span><b>${esc(label)}</b><span class="drop-ghost-action">${action}${bothText(to.parallel ? watchBoth(to) : [])}</span>`;
    if (onCard) {
      to.row.append(ghost);
      return;
    }
    // a line at the edge it goes to: before/after a show of a shared slot means before/after the whole group
    const rows = activeRows(to.day);
    const anchor = (to.row || rows.at(-1))?.closest('.parallel-slot, .shared') || to.row || rows.at(-1);
    const box = to.day.getBoundingClientRect();
    const edge = anchor
      ? to.mark === 'drop-before'
        ? anchor.getBoundingClientRect().top - 4
        : anchor.getBoundingClientRect().bottom + 4
      : to.day.querySelector('h2').getBoundingClientRect().bottom + 4;
    ghost.style.setProperty('--ghost-top', edge - box.top + 'px');
    to.day.append(ghost);
  }
  const allowed = () => canMove() && view === 'week' && !document.body.classList.contains('no-move');
  const groupOf = el => el?.closest?.('.parallel-slot');
  const sourceContains = row => members.some(b => row?.contains(b));
  const activeRows = day => [...day.querySelectorAll('.row[data-watch-time]')].filter(r => !sourceContains(r));
  function prepareCards() {
    if (!globalThis.document?.documentElement) {
      observer.disconnect();
      return;
    }
    if (source && (!allowed() || members.some(b => !b.isConnected))) clean(true);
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
    members = [];
    sourceGroup = null;
    blockOffsets = [];
    blockSpan = 0;
    blockSlots = 0;
    if (suppress) {
      document.body.dataset.suppressMoveClick = '1';
      setTimeout(() => delete document.body.dataset.suppressMoveClick, 400);
    }
  }
  function begin(control) {
    if (!allowed() || control.disabled || !control.isConnected) return false;
    const day = control.closest('.day[data-move-day]');
    const keys = picked().map(p => p.key);
    blockSlots = 0;
    blockOffsets = [];
    blockSpan = 0;
    let buttons = [control];
    if (keys.length > 1 && keys.includes(norm(control.dataset.moveTitle))) {
      // all picks move as one block, keeping their distances; only within one day
      const inDay = [...(day?.querySelectorAll('button.move:not([data-extra])') || [])].filter(b =>
        keys.includes(norm(b.dataset.moveTitle))
      );
      if (inDay.length !== keys.length) {
        hint.textContent = 'Zusammen ziehen geht nur mit Serien eines Tages.';
        hint.hidden = false;
        return false;
      }
      planDays = null;
      const items = planRows(day).filter(x => keys.includes(x.key));
      if (items.length !== keys.length) return false;
      items.sort((a, b) => a.at - b.at);
      const first = items[0].at;
      buttons = items.map(x => inDay.find(b => norm(b.dataset.moveTitle) === x.key));
      blockSlots = new Set(items.map(x => x.at)).size;
      blockOffsets = items.map(x => x.at - first);
      blockSpan = Math.max(...items.map(x => x.at + x.len)) - first;
      // a block within one slot (a parallel pair) moves like one slot
      if (blockSlots === 1) blockOffsets = [];
    }
    if (buttons.some(b => !b || b.disabled)) return false;
    members = buttons;
    source = members[0];
    sourceGroup = members.length > 1 && blockSlots === 1 ? groupOf(source) : null;
    dragWeek = weekOffset;
    planDays = null;
    projections = new Map();
    for (const b of buttons) b.closest('.row')?.classList.add('move-dragging');
    document.body.classList.add('dnd-moving');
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
  const sourceLength = () =>
    blockSlots > 1 ? blockSpan : Math.max(SLOT_MINUTES, ...members.map(b => slots(b.closest('.row'))));
  // the whole group's plan for the dragged week (also the shows a solo view hides), read once per drag
  let planDays = null;
  function planRows(day) {
    planDays ||= render(...lastWeekRender, true);
    return (
      (planDays.find(d => isoDay(d.date) === day.dataset.date)?.rows || [])
        // split episodes (Folgen aufteilen) take their slots like any show; a planned catch-up doesn't
        .filter(r => r.show && (!r.extra || isBlock(r.extra)) && !r.pause && !r.skipped && Number.isFinite(r.watchAt))
        .map(r => ({
          key: r.extra?.show || norm(r.show.romaji || r.show.english),
          block: r.extra?.show,
          who: (r.who || []).filter(p => !(r.missing || []).includes(p)),
          title: r.show.romaji || r.show.english,
          from: r.slot?.from || r.slot || {},
          at: minutes({ dataset: { watchTime: clockHM.format(new Date(r.plannedAt ?? r.watchAt)) } }),
          len: Math.max(rowSlots(r), r.episodes?.length > 1 ? 2 : 1) * SLOT_MINUTES
        }))
    );
  }
  function plannedMinute(day, row) {
    const key = norm(row?.querySelector('button.move:not([data-extra])')?.dataset.moveTitle || '');
    return planRows(day).find(x => x.key === key)?.at ?? minutes(row);
  }
  const otherShows = day => {
    const keys = new Set(members.map(b => norm(b.dataset.moveTitle)));
    return planRows(day).filter(x => !keys.has(x.key) && x.at !== null);
  };
  // the shows from `at` on that would overlap move one after another until a free slot takes up the push
  function pushed(day, at, length) {
    const out = [],
      items = otherShows(day);
    let next = at + length;
    for (const time of [...new Set(items.map(x => x.at))].filter(t => t >= at).sort((a, b) => a - b)) {
      if (time >= next) break;
      const group = items.filter(x => x.at === time);
      for (const x of group)
        out.push({
          title: x.title,
          block: x.block,
          fromTag: x.from.tag || '',
          fromTime: x.from.time || '',
          time: clock(next)
        });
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
  // Swap planned slots, not the adjusted watch times: the dragged show (or the picked slot) with the show it is
  // dropped on (a whole slot onto a whole slot). Unequal lengths would overlap the next slot, so they are refused,
  // with the reason on the card instead of silently.
  function swapDestination(day, row) {
    if (!row) return null;
    const originDay = source.closest('.day');
    const sourceItems = planRows(originDay);
    const origin = sourceItems.find(x => x.key === norm(source.dataset.moveTitle));
    const key = norm(row.querySelector('button.move:not([data-extra])')?.dataset.moveTitle || '');
    const destItems = planRows(day);
    const destination = destItems.find(x => x.key === key);
    if (!origin || !destination || origin.at === null || destination.at === null) return null;
    if (originDay === day && origin.at === destination.at) return null;
    const memberKeys = new Set(members.map(b => norm(b.dataset.moveTitle)));
    const dragged = sourceItems.filter(x => memberKeys.has(x.key));
    const destSlot = members.length > 1 ? destItems.filter(x => x.at === destination.at) : [destination];
    if (destSlot.some(x => memberKeys.has(x.key))) return null;
    const refuse = refused => ({ day, row, mark: 'drop-slot', refused });
    const length = Math.max(...dragged.map(x => x.len));
    if (length !== Math.max(...destSlot.map(x => x.len)))
      return refuse('Eine der beiden ist eine lange Folge (zwei Slots). Davor oder danach einfügen.');
    // Refuse existing overlaps with adjacent original slots as well.
    const overlaps = (items, at) => items.some(x => x.at !== at && x.at < at + length && x.at + x.len > at);
    if (overlaps(sourceItems, origin.at) || overlaps(destItems, destination.at))
      return refuse('Der Slot überschneidet sich mit einer langen Folge. Davor oder danach einfügen.');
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
  function destination(element, y, x) {
    const day = element?.closest?.('#list .day[data-move-day]');
    if (!day) return null;
    const tag = day.dataset.moveDay;
    const keep = !pauseShiftEnabled(day.dataset.date);
    const rows = activeRows(day);
    const group = groupOf(element);
    if (group && group === sourceGroup) return null;
    const row = element.closest('.row[data-watch-time]') || group?.querySelector('.row[data-watch-time]');
    if (sourceContains(row)) return null;
    const items = otherShows(day);
    const lengthAt = at => Math.max(SLOT_MINUTES, ...items.filter(x => x.at === at).map(x => x.len));
    const beside = (row, at) => ({ day, row, tag, time: clock(at), parallel: true, mark: 'drop-slot', keep });
    if (row) {
      // Fixed zones (the plan doesn't move while dragging): the top and bottom edge of a card (of the whole parallel
      // slot) put it in before or after, its middle swaps, its right quarter puts it beside.
      const box = (group || row).getBoundingClientRect();
      const f = box.height && y !== undefined ? (y - box.top) / box.height : 0.5;
      const card = row.getBoundingClientRect();
      const fx = card.width && x !== undefined ? (x - card.left) / card.width : 0;
      const here = plannedMinute(day, row);
      if (here === null) return null;
      if (blockSlots <= 1 && f > 0.22 && f < 0.78) return fx >= 0.75 ? beside(row, here) : swapDestination(day, row);
      const before = blockSlots > 1 ? f < 0.5 : f <= 0.22;
      let at = before ? here : here + Math.max(slots(row), lengthAt(here));
      if (keep && before) {
        // Use the preceding empty slot when it fits. Otherwise share the target instead of shifting it.
        const preceding = here - sourceLength();
        const occupied = items.some(x => x.at < here && x.at + x.len > preceding);
        if (occupied || !clock(preceding)) return blockSlots > 1 ? null : beside(row, here);
        at = preceding;
      }
      if (keep && !before) {
        const occupied = items.find(x => x.at <= at && x.at + x.len > at);
        if (occupied)
          return blockSlots > 1
            ? null
            : beside(rows.find(r => plannedMinute(day, r) === occupied.at) || row, occupied.at);
      }
      if (
        blockSlots > 1 &&
        (items.some(x => x.at < at && x.at + x.len > at) ||
          (keep && items.some(x => x.at < at + sourceLength() && x.at + x.len > at)))
      )
        return null;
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
  function hover(element, y, x) {
    if (element?.closest?.('.drop-ghost')) return; // the preview itself (a test event; pointers pass through it)
    document
      .querySelectorAll('.drop-day,.drop-slot,.drop-before,.drop-after')
      .forEach(el => el.classList.remove('drop-day', 'drop-slot', 'drop-before', 'drop-after'));
    target = destination(element, y, x);
    const refused = target?.refused ? target : null;
    if (refused) target = null;
    if (
      target &&
      (!target.time ||
        (blockSlots > 1 &&
          (memberTimes(target).some(t => !t) ||
            minutes({ dataset: { watchTime: target.time } }) + sourceLength() > 30 * 60 ||
            target.shift?.some(x => !x.time))))
    )
      target = null;
    if (target?.row) (groupOf(target.row) || target.row).classList.add(target.mark);
    previewProjection(target);
    placeGhost(target || refused);
    markShift(target);
    hint.textContent = refused
      ? 'Tauschen geht nicht: ' + refused.refused
      : target
        ? target.swap
          ? `${target.tag} ${target.time} ↔ ${target.swapTag} ${target.swapTime} · Slots tauschen`
          : `${target.time} · ${target.parallel ? 'Daneben' : target.mark === 'drop-before' ? 'Davor' : 'Danach'}${target.keep ? ' · Zeiten bleiben' : target.shift?.length ? ' · ' + target.shift.length + ' Serien rücken weiter' : ''}`
        : dragInstructions();
    const actual = target && projectedSource(target);
    if (actual && actual !== plannedSource(target)) hint.textContent += ' · Tatsächlich: ' + actual;
  }
  function drop(keepPicks = false) {
    const button = source,
      to = target,
      group = members;
    const valid = allowed() && weekOffset === dragWeek && group.every(b => b.isConnected) && to?.day.isConnected;
    const payload = valid && to ? dragPayload(to) : null;
    clean(true);
    if (valid && button && payload) return placeByDrag(button, ...payload, group, keepPicks);
  }
  // "Verschieben …" in the Edit bar: the picks to a day and time, as if dropped there (the first pick starts there,
  // the others keep their distance; later shows move on unless the day keeps its times). Returns why not, or ''.
  // beside: into the slot that starts then, parallel to what is there
  globalThis.placePicks = (tag, time, beside = false) => {
    const placed = place(tag, time, 0, beside);
    return typeof placed === 'string' ? placed : '';
  };
  // −30 / +30 in the Edit bar: the picks (all of one day) that much earlier or later. Resolves once saved, with the
  // reason when it was not possible.
  globalThis.shiftPicks = async by => {
    const placed = place(null, null, by);
    if (typeof placed === 'string') return placed;
    await placed?.saved;
    return '';
  };
  function place(tag, time, by = 0, beside = false) {
    const keys = picked().map(p => p.key);
    const first = [...$('list').querySelectorAll('button.move:not([data-extra])')].find(b =>
      keys.includes(norm(b.dataset.moveTitle))
    );
    const day = by
      ? first?.closest('.day[data-move-day]')
      : [...$('list').querySelectorAll('.day[data-move-day]')].find(d => d.dataset.moveDay === tag);
    if (!first || !day) return 'Dieser Tag ist gerade nicht zu sehen.';
    if (!begin(first)) return hint.textContent || 'Nicht verschoben.';
    const at = by ? plannedMinute(day, first.closest('.row')) + by : minutes({ dataset: { watchTime: time } }),
      keep = !pauseShiftEnabled(day.dataset.date),
      items = otherShows(day),
      length = sourceLength();
    const problem =
      at === null || at + length > 30 * 60
        ? 'Diese Uhrzeit passt nicht.'
        : items.some(x => x.at < at && x.at + x.len > at)
          ? 'Dort läuft schon eine lange Folge.'
          : keep && !beside && items.some(x => x.at < at + length && x.at + x.len > at)
            ? 'Dort ist kein Platz, und der Tag behält seine Zeiten.'
            : '';
    target = problem
      ? null
      : {
          day,
          row: null,
          tag: day.dataset.moveDay,
          time: clock(at),
          parallel: beside,
          review: beside,
          mark: 'drop-before',
          keep,
          shift: keep || beside ? [] : pushed(day, at, length)
        };
    if (target && blockSlots > 1 && (memberTimes(target).some(t => !t) || target.shift.some(x => !x.time)))
      target = null;
    if (!target) {
      clean();
      return problem || 'Diese Uhrzeit passt nicht.';
    }
    return { saved: drop(!!by) };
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
    hover(event.target, event.clientY, event.clientX);
    if (target) {
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
    }
  });
  $('list').addEventListener('drop', event => {
    if (!source) return;
    event.preventDefault();
    hover(event.target, event.clientY, event.clientX);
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
      hover(document.elementFromPoint(event.clientX, event.clientY), event.clientY, event.clientX);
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
      hover(document.elementFromPoint(event.clientX, event.clientY), event.clientY, event.clientX);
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
    hover(document.elementFromPoint(point.clientX, point.clientY), point.clientY, point.clientX);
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
      if (point) hover(document.elementFromPoint(point.clientX, point.clientY), point.clientY, point.clientX);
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
      const moveControl = event.target.closest?.('#list .row');
      if (document.body.dataset.suppressMoveClick && moveControl) {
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
