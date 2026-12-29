// Main page, part 9: Wochenübersicht and editing a day.
let dayEdit = null;
// Wochenübersicht: every show one person watches, by weekday and time. Regular slots from the
// Guckplan with permanent moves ("Dauerhaft"); this week's one-off changes don't count.
function overviewShows(person) {
  const found = new Map();
  for (const sheet of lastWeekRender?.[2]?.values() || []) {
    if (!sheet.people.includes(person)) continue;
    for (const [show, slot] of picks(sheet, person)) {
      const key = norm(show.romaji || show.english);
      if (found.has(key)) continue;
      const mv = moves.find(m => m.show === key && !m.week);
      const tag = mv?.tag || slot.tag || '',
        time = clockOf(mv?.time || slot.time);
      const hm = parseTime(time);
      const others = [
        ...new Set(
          [...lastWeekRender[2].values()].flatMap(s =>
            s.people.filter(p => p !== person && [...picks(s, p).keys()].some(x => norm(x.romaji || x.english) === key))
          )
        )
      ];
      found.set(key, {
        title: show.english || show.romaji,
        tag,
        time,
        day: DAY_TAGS.indexOf(tag),
        minute: hm ? (hm[0] < 6 ? 24 + hm[0] : hm[0]) * 60 + hm[1] : 9999,
        others
      });
    }
  }
  return [...found.values()].sort(
    (a, b) => (a.day < 0 ? 7 : a.day) - (b.day < 0 ? 7 : b.day) || a.minute - b.minute || a.title.localeCompare(b.title)
  );
}
function drawOverview() {
  const person = $('overviewPerson').value;
  const shows = overviewShows(person);
  let day = null;
  $('overviewList').innerHTML =
    shows
      .map(s => {
        const head =
          s.tag !== day
            ? `<li class="overview-day">${esc(s.day < 0 ? s.tag || 'Ohne Tag' : s.tag.slice(0, 2))}</li>`
            : '';
        day = s.tag;
        return `${head}<li><span class="overview-time">${esc(s.time || '–')}</span><span class="overview-title">${esc(s.title)}</span>${s.others.length ? `<span class="overview-who" title="${esc('Mit ' + s.others.join(', '))}">${s.others.length === 1 ? esc(s.others[0]) : `+${s.others.length}`}</span>` : '<span class="overview-who">allein</span>'}</li>`;
      })
      .join('') || '<li class="muted">Keine Serien im Guckplan.</li>';
  $('overviewCount').textContent = shows.length
    ? `${shows.length} ${shows.length === 1 ? 'Serie' : 'Serien'} pro Woche.`
    : '';
}
$('overviewButton').onclick = () => {
  const people = allPeople();
  const solo =
    soloPerson ||
    (() => {
      try {
        return localStorage.getItem('soloPerson');
      } catch {
        return null;
      }
    })() ||
    $('soloPerson')?.value ||
    DEFAULT_PERSON;
  const pick = people.includes(solo) ? solo : people[0] || solo;
  $('overviewPerson').innerHTML = people
    .map(p => `<option${p === pick ? ' selected' : ''}>${esc(p)}</option>`)
    .join('');
  $('overviewPerson').value = pick;
  drawOverview();
  $('overviewDlg').showModal();
};
$('overviewPerson').onchange = drawOverview;
const DAY_TAGS = ['Mo.', 'Di.', 'Mi.', 'Do.', 'Fr.', 'Sa.', 'So.'];
const clockOf = time => {
  const hm = parseTime(time);
  return hm ? `${String(hm[0]).padStart(2, '0')}:${String(hm[1]).padStart(2, '0')}` : '';
};
// built from the whole group's plan, not the DOM, so a solo view still edits everyone's day
function weekShows(days) {
  const shows = new Map();
  for (const r of days.flatMap(d => d.rows)) {
    const key = norm(r.show?.romaji || r.show?.english || '');
    if (!key || r.extra || !r.slot || shows.has(key)) continue;
    const from = r.slot.from || r.slot;
    shows.set(key, {
      key,
      title: r.show.romaji || r.show.english,
      name: r.show.english || r.show.romaji,
      // what the cards call it; typing either name works (findShow)
      label: cardTitle(r.show, r.m),
      tag: r.slot.tag || '',
      time: clockOf(r.slot.time || ''),
      fromTag: from.tag || '',
      fromTime: clockOf(from.time || ''),
      skip: !!r.slot.skip,
      keepTime: !!r.slot.keepTime
    });
  }
  return [...shows.values()];
}
const setDayScope = scope => {
  dayEdit.scope = scope;
  $('dayWeek').setAttribute('aria-pressed', scope === 'week');
  $('dayAlways').setAttribute('aria-pressed', scope === 'always');
};
$('dayWeek').onclick = () => setDayScope('week');
$('dayAlways').onclick = () => setDayScope('always');
$('list').addEventListener('click', e => {
  const b = e.target.closest('[data-day-edit]');
  if (!b || !canMove()) return;
  const section = b.closest('.day');
  const days = render(...lastWeekRender, true);
  const all = weekShows(days);
  const keys = new Set(
    (days.find(d => isoDay(d.date) === section.dataset.date)?.rows || []).map(r =>
      norm(r.show?.romaji || r.show?.english || '')
    )
  );
  const order = s => {
    const hm = parseTime(s.time);
    return hm ? (hm[0] < NIGHT_UNTIL ? hm[0] + 24 : hm[0]) * 60 + hm[1] : Infinity;
  };
  const shows = all.filter(s => keys.has(s.key)).sort((a, b) => order(a) - order(b));
  dayEdit = {
    tag: section.dataset.moveDay,
    label: section.querySelector('h2 > span').textContent.trim(),
    all,
    shows,
    scope: 'week',
    missing: []
  };
  $('dayName').textContent = dayEdit.label;
  $('dayText').value =
    shows.map(s => `${s.time ? s.time + ' ' : ''}${s.label}${s.skip ? ' ' + skipMark(s.keepTime) : ''}`).join('\n') +
    '\n';
  $('dayMissing').hidden = true;
  $('dayMissing').innerHTML = '';
  $('dayMsg').textContent = '';
  closeSuggest();
  setDayScope(editScope);
  $('dayKeepTime').checked = false;
  openEditorDraft('dayDlg', dayEdit.tag);
  $('dayDlg').showModal();
  const t = $('dayText');
  t.focus();
  t.setSelectionRange(t.value.length, t.value.length);
  t.scrollTop = 0; // the whole day from its first line (a phone showed only the last ones)
});
const skipMark = keepTime => (keepTime ? '(Skip · Zeiten beibehalten)' : '(Skip)');
const skipSuffix = /\s*\(skip( · zeiten beibehalten)?\)\s*$/i;
const parseLine = line => {
  const marker = line.match(skipSuffix);
  const m = line.replace(skipSuffix, '').match(/^\s*(\d{1,2}[:.]\d{2})?\s*(.*?)\s*$/);
  return { time: m[1] ? clockOf(m[1]) : '', text: m[2], skip: !!marker, keepTime: !!marker?.[1] };
};
function toggleDaySkip(keepTime) {
  const t = $('dayText'),
    { index, lines } = currentLine();
  const line = lines[index] || '';
  if (!parseLine(line).text) {
    $('dayMsg').textContent = 'Erst in die Zeile der Serie klicken.';
    t.focus();
    return;
  }
  const parsed = parseLine(line);
  const unmarked = line.replace(skipSuffix, '');
  lines[index] = parsed.skip && parsed.keepTime === keepTime ? unmarked : `${unmarked.trimEnd()} ${skipMark(keepTime)}`;
  t.value = lines.join('\n');
  const end = lines.slice(0, index + 1).join('\n').length;
  t.focus();
  t.setSelectionRange(end, end);
  $('dayMsg').textContent = '';
}
$('daySkip').onclick = () => toggleDaySkip($('dayKeepTime').checked);
function findShow(text) {
  const q = norm(text);
  if (!q) return { none: true };
  const names = s => [s.name, s.title, s.label].map(norm);
  const exact = dayEdit.all.filter(s => names(s).includes(q));
  if (exact.length) return { show: exact[0] };
  const part = dayEdit.all.filter(s => names(s).some(n => n.includes(q)));
  return part.length === 1 ? { show: part[0] } : part.length ? { many: true } : { none: true };
}
let suggest = { items: [], active: 0, line: -1 };
function closeSuggest() {
  suggest = { items: [], active: 0, line: -1 };
  $('daySuggest').hidden = true;
}
function currentLine() {
  const t = $('dayText'),
    before = t.value.slice(0, t.selectionStart);
  return { index: before.split('\n').length - 1, lines: t.value.split('\n') };
}
function updateSuggest() {
  const { index, lines } = currentLine();
  const { text } = parseLine(lines[index] || '');
  const q = norm(text);
  const items =
    q.length < 2
      ? []
      : dayEdit.all
          .filter(s => [s.name, s.title, s.label].some(n => norm(n).includes(q)) && norm(s.label) !== q)
          .slice(0, 6);
  if (!items.length) return closeSuggest();
  suggest = { items, active: 0, line: index };
  $('daySuggest').innerHTML = items
    .map(
      (s, i) =>
        `<button type="button" role="option" data-pick="${i}" aria-selected="${i === 0}">${esc(s.label)}<span>${esc(slotLabel(s))}</span></button>`
    )
    .join('');
  $('daySuggest').hidden = false;
}
function pickSuggest(i) {
  const s = suggest.items[i];
  if (!s) return;
  const t = $('dayText'),
    lines = t.value.split('\n');
  const { time, skip, keepTime } = parseLine(lines[suggest.line]);
  lines[suggest.line] = `${time ? time + ' ' : ''}${s.label}${skip ? ' ' + skipMark(keepTime) : ''}`;
  t.value = lines.join('\n');
  const end = lines.slice(0, suggest.line + 1).join('\n').length;
  t.focus();
  t.setSelectionRange(end, end);
  closeSuggest();
}
// "Alle Zeiten − / + 30 min": every time in the list one slot earlier or later (past midnight wraps)
const shiftDayTimes = (text, slots) =>
  text.replace(/^(\s*)(\d{1,2}[:.]\d{2})(?=\s)/gm, (all, lead, time) => {
    const hm = parseTime(time);
    if (!hm) return all;
    const n = (((hm[0] * 60 + hm[1] + slots * SLOT_MINUTES) % 1440) + 1440) % 1440;
    return `${lead}${String(Math.floor(n / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`;
  });
for (const b of document.querySelectorAll('[data-day-shift]'))
  b.onclick = () => {
    $('dayText').value = shiftDayTimes($('dayText').value, Number(b.dataset.dayShift));
    $('dayText').dispatchEvent(new Event('input'));
    closeSuggest();
  };
$('dayText').addEventListener('input', updateSuggest);
$('dayText').addEventListener('click', updateSuggest);
$('dayText').addEventListener('keydown', e => {
  if ($('daySuggest').hidden) return;
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    suggest.active = (suggest.active + (e.key === 'ArrowDown' ? 1 : suggest.items.length - 1)) % suggest.items.length;
    $('daySuggest')
      .querySelectorAll('[data-pick]')
      .forEach((b, i) => b.setAttribute('aria-selected', i === suggest.active));
  } else if (e.key === 'Enter' || e.key === 'Tab') {
    e.preventDefault();
    pickSuggest(suggest.active);
  } else if (e.key === 'Escape') {
    e.preventDefault();
    closeSuggest();
  }
});
$('daySuggest').addEventListener('mousedown', e => e.preventDefault());
$('daySuggest').addEventListener('click', e => {
  const b = e.target.closest('[data-pick]');
  if (b) pickSuggest(Number(b.dataset.pick));
});
function withMove(next, s, tag, time) {
  const week = dayEdit.scope === 'week' ? isoDay(weekStart(weekOffset)) : '';
  if (tag === s.tag && time === s.time) return next;
  const home = tag === s.fromTag && time === s.fromTime;
  const was = week ? moves.find(m => m.show === s.key && m.week === week) : null;
  const double = !!(was?.double || was?.long);
  next = next.filter(
    m => !(m.show === s.key && (m.week === week || (!week && m.week === isoDay(weekStart(weekOffset)))))
  );
  if (home && !double && (!week || !next.some(m => m.show === s.key && !m.week))) return next;
  return next.concat({
    show: s.key,
    title: s.title,
    tag,
    time,
    week,
    ...(was?.double && { double: true }),
    ...(was?.long && { long: true })
  });
}
$('daySave').onclick = () => {
  const placed = new Map(),
    problems = [];
  $('dayText')
    .value.split('\n')
    .forEach((line, i) => {
      const { time, text, skip, keepTime } = parseLine(line);
      if (!text) return;
      const found = findShow(text);
      if (!found.show)
        problems.push(
          `Zeile ${i + 1}: „${text}“ ${found.many ? 'passt zu mehreren Serien' : 'ist keine Serie dieser Woche'}`
        );
      else placed.set(found.show.key, { show: found.show, time, skip, keepTime });
    });
  if (problems.length) {
    $('dayMsg').textContent = problems.join('. ') + '.';
    return;
  }
  const missing = dayEdit.shows.filter(s => !placed.has(s.key));
  const asked = new Set(dayEdit.missing.map(s => s.key));
  if (missing.some(s => !asked.has(s.key)) || missing.length !== asked.size) {
    dayEdit.missing = missing;
    $('dayMissing').innerHTML = missing.length
      ? `<div class="muted" title="Nicht mehr in der Liste">Wohin?</div>${missing
          .map(
            s => `
      <div class="dlg-row day-missing" data-key="${esc(s.key)}"><span>${esc(s.label)}</span>
        <select aria-label="Tag">${DAY_TAGS.map(t => `<option value="${t}"${t === dayEdit.tag ? ' selected' : ''}>${t.slice(0, 2)}</option>`).join('')}</select>
        <input value="${esc(s.time)}" placeholder="Uhrzeit" inputmode="numeric" maxlength="5" aria-label="Uhrzeit"></div>`
          )
          .join('')}`
      : '';
    $('dayMissing').hidden = !missing.length;
    if (missing.length) {
      restoreMissingDraft();
      $('dayMsg').textContent = '';
      $('dayMissing').querySelector('select').focus();
      return;
    }
  }
  let next = moves;
  const thisWeek = isoDay(weekStart(weekOffset));
  for (const { show, time, skip, keepTime } of placed.values()) {
    if (skip) {
      if (!show.skip || keepTime !== show.keepTime || time !== show.time || dayEdit.tag !== show.tag) {
        next = next
          .filter(m => !(m.show === show.key && m.week === thisWeek))
          .concat({
            show: show.key,
            title: show.title,
            tag: dayEdit.tag,
            time,
            week: thisWeek,
            skip: true,
            ...(keepTime && { keepTime: true })
          });
      }
      continue;
    }
    if (show.skip) next = next.filter(m => !(m.show === show.key && m.week === thisWeek && m.skip));
    next = withMove(next, show.skip ? { ...show, tag: null, skip: false } : show, dayEdit.tag, time);
  }
  for (const row of $('dayMissing').querySelectorAll('.day-missing')) {
    const s = dayEdit.all.find(x => x.key === row.dataset.key);
    const time = row.querySelector('input').value.trim();
    if (time && !parseTime(time)) {
      $('dayMsg').textContent = `${s.label}: Uhrzeit wie 21:00, oder leer.`;
      return;
    }
    next = withMove(next, s, row.querySelector('select').value, clockOf(time));
  }
  if (next === moves) {
    clearEditorDraft('dayDlg');
    $('dayDlg').close();
    return;
  }
  reviewEditorMoves(
    next,
    `${dayEdit.label} gespeichert${dayEdit.scope === 'week' ? ' (diese Woche)' : ''}.`,
    'dayDlg',
    'dayMsg'
  );
};

// The Edit bar: one place for the scope (Diese Woche / Dauerhaft), Rückgängig and Fertig, and the one selection
// of Edit: pick shows to swap, skip or move them together (dragging a picked show takes the others along).
// Keep the selected week fixed and clear selection when navigation changes it.
(() => {
  const bar = document.createElement('section');
  bar.className = 'bulk-skip-bar week-only';
  bar.hidden = true;
  bar.setAttribute('aria-label', 'Bearbeiten');
  bar.innerHTML =
    '<div class="edit-bar-head" hidden><b>Bearbeiten</b><span class="edit-bar-hint">Auf eine Serie ziehen: tauschen · an ihren Rand: davor oder danach · ganz rechts: daneben · „Wählen“: mehrere zusammen tauschen, skippen oder verschieben</span><button type="button" class="pill primary" data-edit-done>Fertig</button></div>' +
    '<div class="bulk-skip-options" hidden><span data-bulk-count role="status"></span><button type="button" class="pill primary" data-pick-swap hidden>Tauschen</button><button type="button" class="pill" data-pick-pair hidden></button><span class="pick-shift" data-pick-shift role="group" aria-label="Auswahl verschieben" hidden><button type="button" class="pill" data-shift="-30" title="Auswahl 30 Minuten früher" aria-label="30 Minuten früher">−30</button><button type="button" class="pill" data-shift="30" title="Auswahl 30 Minuten später" aria-label="30 Minuten später">+30</button></span><button type="button" class="pill" data-pick-move aria-expanded="false" hidden>Verschieben …</button><span class="pick-move" data-pick-move-form hidden><select class="pill" data-pick-tag aria-label="Tag"></select><input data-pick-time inputmode="numeric" maxlength="5" placeholder="19:30" aria-label="Uhrzeit des ersten Slots"><button type="button" class="pill primary" data-pick-move-ok>OK</button></span><button type="button" class="pill" data-pick-skip aria-expanded="false">Skippen …</button><span class="pick-move" data-pick-skip-form hidden><label class="toggle"><input type="checkbox" data-bulk-keep>Zeiten beibehalten</label><button type="button" class="pill primary" data-bulk-save disabled>Skippen</button></span><button type="button" class="pill" data-bulk-cancel title="Auswahl aufheben" aria-label="Abbrechen">Abbrechen</button><span data-bulk-error role="alert"></span><ul class="bulk-skip-preview" data-bulk-preview aria-live="polite" hidden></ul></div>';
  $('list').before(bar);
  const head = bar.querySelector('.edit-bar-head');
  // the scope and Rückgängig from the top bar, so editing has its controls in one place
  if ($('editScope')) head.querySelector('.edit-bar-hint').before($('editScope'));
  if ($('scheduleUndoHistory')) head.querySelector('[data-edit-done]').before($('scheduleUndoHistory'));
  const hint = head.querySelector('.edit-bar-hint'),
    hintText = hint.textContent;
  head.querySelector('[data-edit-done]').onclick = () => $('editSchedule')?.click();
  const options = bar.querySelector('.bulk-skip-options');
  const save = bar.querySelector('[data-bulk-save]'),
    count = bar.querySelector('[data-bulk-count]'),
    error = bar.querySelector('[data-bulk-error]');
  let active = false,
    busy = false,
    selectedWeek = '',
    selected = new Map(),
    lastPick = ''; // where Shift-click starts
  const keepBox = bar.querySelector('[data-bulk-keep]'),
    preview = bar.querySelector('[data-bulk-preview]'),
    skipButton = bar.querySelector('[data-pick-skip]'),
    skipForm = bar.querySelector('[data-pick-skip-form]');
  // the list as it would be saved: the selected shows skipped this week
  function candidate(keep, keys = new Set(selected.keys())) {
    const week = selectedWeek;
    return moves
      .filter(m => !(keys.has(m.show) && m.week === week))
      .concat(
        [...selected.values()]
          .filter(s => keys.has(s.key))
          .map(s => {
            const current =
              moves.find(m => m.show === s.key && m.week === week) || moves.find(m => m.show === s.key && !m.week);
            return {
              show: s.key,
              title: s.name,
              tag: current?.tag || '',
              time: current?.time || '',
              week,
              skip: true,
              ...(keep && { keepTime: true })
            };
          })
      );
  }
  // U: before saving, what the skips do to each evening (the group's plan, parallel slots included):
  // "Mi 28.: endet 22:00 statt 23:00 · Beta 21:00 → 20:30"
  let previewFor = '';
  const clock = at => clockHM.format(new Date(at));
  const rowKey = r => norm(r.show?.romaji || r.show?.english || '');
  const endOf = day => {
    const rows = day.rows.filter(r => !r.pause && r.watchAt != null);
    return rows.length ? Math.max(...rows.map(r => r.watchAt + rowSlots(r) * SLOT_MINUTES * 60000)) : null;
  };
  function drawPreview() {
    const keep = keepBox.checked,
      sig =
        String(skipForm.hidden) + [...selected.keys()].sort().join('|') + keep + selectedWeek + JSON.stringify(moves);
    if (sig === previewFor) return;
    previewFor = sig;
    preview.replaceChildren();
    if (skipForm.hidden || !active || !selected.size || !lastWeekRender || isoDay(lastWeekRender[1]) !== selectedWeek)
      return;
    const saved = moves;
    let before, after;
    try {
      before = render(...lastWeekRender, true);
      moves = candidate(keep);
      after = render(...lastWeekRender, true);
    } catch {
      return;
    } finally {
      moves = saved;
    }
    const lines = [];
    before.forEach((day, i) => {
      const next = after[i],
        picked = day.rows.filter(r => selected.has(rowKey(r)) && !r.pause);
      if (!picked.length) return;
      const b = endOf(day),
        a = endOf(next),
        parts = [];
      parts.push(
        a == null ? 'kein Anime mehr' : a === b ? `endet weiter um ${clock(a)}` : `endet ${clock(a)} statt ${clock(b)}`
      );
      const moved = next.rows
        .filter(r => !r.pause && r.watchAt != null)
        .map(r => [r, day.rows.find(x => !x.pause && rowKey(x) === rowKey(r))])
        .filter(([r, was]) => was && was.watchAt !== r.watchAt);
      if (moved.length)
        parts.push(
          moved
            .slice(0, 3)
            .map(([r, was]) => `${cardTitle(r.show, r.m)} ${clock(was.watchAt)} → ${clock(r.watchAt)}`)
            .join(', ') + (moved.length > 3 ? ` +${moved.length - 3}` : '')
        );
      // a skipped show with another one in the same slot: the slot stays, nothing moves up for it
      const parallel = keep
        ? []
        : picked.flatMap(p =>
            day.rows
              .filter(x => !x.pause && x !== p && !selected.has(rowKey(x)) && x.watchAt === p.watchAt)
              .map(x => [p, x])
          );
      if (parallel.length)
        parts.push(
          parallel
            .slice(0, 2)
            .map(([p, x]) => `${clock(p.watchAt)} bleibt belegt (${x.show.english || x.show.romaji} parallel)`)
            .join(', ')
        );
      lines.push(`${shortDayName(day.date)} ${day.date.getDate()}.: ${parts.join(' · ')}`);
    });
    preview.replaceChildren(...lines.map(t => Object.assign(document.createElement('li'), { textContent: t })));
  }
  keepBox.onchange = () => drawPreview();
  function sync() {
    const week = isoDay(weekStart(weekOffset));
    const allowed = canMove() && view === 'week';
    // U: skipping is part of Edit: while Edit is on, every upcoming show has its own "Skip" button; the bar with
    // the preview and "Auswahl skippen" opens under the day strip once something is picked
    const editing = !!$('moveButtons')?.checked;
    if (!allowed || !editing) {
      active = false;
      selected.clear();
    } else {
      if (selectedWeek !== week) selected.clear();
      active = true;
      selectedWeek = week;
    }
    const line = allowed && $('list').querySelector('.weekline');
    if (line) {
      if (options.parentElement !== line) line.append(head, options);
    } else if (options.parentElement !== bar) bar.append(head, options);
    bar.hidden = !allowed || !bar.contains(options);
    head.hidden = !active;
    // a past week can still be edited, but there is nothing to pick: say which week this is instead
    const past = weekOffset < 0,
      lastDay = past && new Date(weekStart(weekOffset));
    if (past) lastDay.setDate(lastDay.getDate() + 6);
    hint.classList.toggle('past', past);
    hint.textContent = past
      ? `Vergangene Woche, ${germanDate(weekStart(weekOffset))} bis ${germanDate(lastDay)}`
      : hintText;
    for (const day of $('list').querySelectorAll('.day[data-move-day]')) {
      const old = day.querySelector('.close-gap'),
        date = day.dataset.date;
      if (!active || editScope !== 'week' || !hasGap(date)) old?.remove();
      else if (!old) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'pill close-gap';
        button.textContent = 'Lücke schließen';
        button.title = 'Spätere Serien rücken diese Woche vor, aber nicht vor ihren Release';
        button.onclick = () => closeGap(date);
        day.querySelector('h2 .pause-shift')?.before(button);
      }
    }
    options.hidden = !active || (!selected.size && !error.textContent);
    const available = new Set();
    const today = isoDay(watchEvening());
    for (const row of $('list').querySelectorAll('.row')) {
      const move = row.querySelector('.move[data-move-title]');
      const eligible =
        active &&
        move &&
        !move.dataset.skip &&
        !row.classList.contains('pause') &&
        !row.closest('[hidden], .hidden-by-search') &&
        row.closest('.day')?.dataset.date >= today;
      // U: a show skipped for this week gets ↺ to bring it back (only skips from the plan, not absences or "Schon gesehen")
      const skippedHere =
        active &&
        move?.dataset.skip &&
        row.classList.contains('skipped') &&
        !row.closest('[hidden], .hidden-by-search') &&
        row.closest('.day')?.dataset.date >= today;
      let undoSkip = row.querySelector('.bulk-unskip');
      if (!skippedHere) undoSkip?.remove();
      else if (!undoSkip) {
        undoSkip = document.createElement('button');
        undoSkip.type = 'button';
        undoSkip.className = 'bulk-unskip';
        undoSkip.innerHTML =
          '<svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true"><path d="M4 12a8 8 0 1 0 2.4-5.7M4 4v5h5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
        undoSkip.title = 'Skip aufheben: die Folge läuft wieder';
        undoSkip.setAttribute('aria-label', 'Skip aufheben: ' + move.dataset.moveName);
        undoSkip.onclick = e => {
          e.stopPropagation();
          unskip(norm(move.dataset.moveTitle), move.dataset.moveName);
        };
        row.append(undoSkip);
      }
      if (undoSkip) undoSkip.disabled = busy;
      let pick = row.querySelector('.bulk-skip-pick');
      if (!eligible) {
        if (pick) pick.remove();
        row.classList.remove('bulk-skip-selected');
        continue;
      }
      const key = norm(move.dataset.moveTitle);
      available.add(key);
      if (!pick) {
        pick = document.createElement('button');
        pick.type = 'button';
        pick.className = 'bulk-skip-pick';
        pick.setAttribute('aria-label', 'Auswählen: ' + move.dataset.moveName);
        pick.title = 'Auswählen: zum Tauschen, Skippen oder zusammen Verschieben · Shift-Klick: alle dazwischen';
        // Shift-click must not mark the text in between
        pick.onmousedown = e => e.shiftKey && e.preventDefault();
        pick.onclick = e => {
          e.stopPropagation();
          if (busy) return;
          const range = e.shiftKey ? pickRange(key) : null;
          if (range) for (const x of range) selected.set(x.key, x);
          else if (selected.has(key)) selected.delete(key);
          else selected.set(key, { key, name: move.dataset.moveName });
          lastPick = key;
          sync();
        };
        row.append(pick);
      }
      pick.disabled = busy;
      pick.setAttribute('aria-pressed', String(selected.has(key)));
      pick.textContent = selected.has(key) ? 'Gewählt' : 'Wählen';
      row.classList.toggle('bulk-skip-selected', selected.has(key));
    }
    // A filtered-out or newly skipped entry must not be saved invisibly.
    if (!busy) for (const key of selected.keys()) if (!available.has(key)) selected.delete(key);
    count.textContent = `${selected.size} ${selected.size === 1 ? 'Serie' : 'Serien'} gewählt`;
    save.disabled = busy || !selected.size;
    const slots = pickedSlots();
    swap.hidden = slots?.length !== 2;
    swap.disabled = busy;
    swap.title = swap.hidden ? '' : slots.map(slot => slot.map(e => e.name).join(' + ')).join(' ↔ ');
    pair.hidden = selected.size !== 2 || !slots?.length;
    pair.disabled = busy;
    pair.textContent = slots?.length === 1 ? 'Nacheinander' : 'Parallel';
    pair.classList.toggle('primary', slots?.length === 1);
    moveButton.hidden = !selected.size;
    moveButton.disabled = busy;
    shift.hidden = !oneDay();
    for (const b of shift.querySelectorAll('button')) b.disabled = busy;
    if (!selected.size) {
      openForm(null);
      lastPick = '';
    }
    if (!busy) drawPreview();
  }
  $('moveButtons')?.addEventListener('change', () => {
    error.textContent = '';
    previewFor = '';
    sync();
  });
  // bring a skipped show back for this week (one click, with Rückgängig)
  async function unskip(key, name) {
    if (busy) return;
    const week = isoDay(weekStart(weekOffset));
    const before = moves;
    const removed = before.filter(m => m.show === key && m.week === week && m.skip);
    if (!removed.length) return;
    busy = true;
    sync();
    try {
      const next = before.filter(m => !removed.includes(m));
      await saveMoves(next);
      notice(`${name}: Skip aufgehoben, läuft diese Woche wieder.`, true);
      rememberScheduleEdit(before, next, `${name}: Skip aufgehoben`, { key });
      await load(true);
    } catch (err) {
      error.textContent = `Nicht gespeichert: ${err.message}`;
    } finally {
      busy = false;
      sync();
    }
  }
  const swap = bar.querySelector('[data-pick-swap]'),
    pair = bar.querySelector('[data-pick-pair]'),
    moveButton = bar.querySelector('[data-pick-move]'),
    moveForm = bar.querySelector('[data-pick-move-form]');
  const shift = bar.querySelector('[data-pick-shift]');
  // one form at a time: Verschieben or Skippen, each with what belongs to it
  function openForm(form) {
    for (const [button, x] of [
      [moveButton, moveForm],
      [skipButton, skipForm]
    ]) {
      x.hidden = x !== form;
      button.setAttribute('aria-expanded', String(x === form));
    }
    preview.hidden = form !== skipForm;
  }
  const pickRows = () =>
    [...$('list').querySelectorAll('.row:has(> .bulk-skip-pick)')].map(row => {
      const { moveTitle, moveName } = row.querySelector('.move[data-move-title]').dataset;
      return { row, key: norm(moveTitle), name: moveName };
    });
  // Shift-click: every show from the last clicked one to this one, in the order of the page
  function pickRange(key) {
    const rows = pickRows(),
      from = rows.findIndex(x => x.key === lastPick),
      to = rows.findIndex(x => x.key === key);
    if (from < 0 || to < 0) return null;
    return rows.slice(Math.min(from, to), Math.max(from, to) + 1).map(({ key, name }) => ({ key, name }));
  }
  const oneDay = () =>
    new Set(
      pickRows()
        .filter(x => selected.has(x.key))
        .map(x => x.row.closest('.day'))
    ).size === 1;
  // −30 / +30: the picks stay picked, so the next click moves them on
  shift.onclick = async e => {
    const by = Number(e.target.closest('[data-shift]')?.dataset.shift);
    if (!by || busy || !oneDay()) return;
    const picks = new Map(selected);
    error.textContent = '';
    openForm(null);
    busy = true;
    sync();
    try {
      const problem = await globalThis.shiftPicks(by);
      if (problem) error.textContent = problem;
    } finally {
      busy = false;
      if (active && selectedWeek === isoDay(weekStart(weekOffset))) selected = picks;
      sync();
    }
  };
  skipButton.onclick = () => {
    if (busy) return;
    openForm(skipForm.hidden ? skipForm : null);
    drawPreview();
  };
  // the picks as the group plan has them, by slot (day and time); null when one is not in it
  function pickedSlots() {
    if (!selected.size) return [];
    const entries = groupSlotEntries();
    const picks = [...selected.keys()].map(key => entries.find(entry => entry.key === key && !entry.paused));
    if (picks.some(entry => !entry)) return null;
    const slots = new Map();
    for (const entry of picks) {
      const id = entry.tag + ' ' + entry.time;
      slots.set(id, [...(slots.get(id) || []), entry]);
    }
    return [...slots.values()];
  }
  const clearPicks = () => {
    selected.clear();
    error.textContent = '';
    previewFor = '';
    sync();
  };
  globalThis.editSelection = () => (active ? [...selected.values()] : []);
  globalThis.clearEditSelection = clearPicks;
  swap.onclick = () => {
    const slots = pickedSlots();
    if (busy || slots?.length !== 2) return;
    const [a, b] = slots,
      week = isoDay(weekStart(weekOffset));
    let next;
    // two shows: their slots swap (with Dauerhaft their usual slots); whole slots: this week
    if (a.length === 1 && b.length === 1) next = swapMoves(moves, a[0], b[0], editScope, [week]);
    else if (editScope === 'always') {
      error.textContent = 'Mehrere Serien auf einmal tauschen geht nur für diese Woche.';
      sync();
      return;
    } else next = replaceWeeklySlots(moves, [...a.map(entry => [entry, b[0]]), ...b.map(entry => [entry, a[0]])], week);
    const names = slot => slot.map(entry => entry.name).join(' + ');
    const done = `${names(a)} und ${names(b)} getauscht${editScope === 'always' ? ' (ab jetzt)' : ' (diese Woche)'}.`;
    reviewEditorMoves(next, done, null, null, true, () =>
      saveEditorMoves(next, done, `${names(a)} ↔ ${names(b)}`, {
        key: a[0].key,
        keys: [...a, ...b].map(x => x.key)
      }).then(ok => ok && clearPicks())
    );
  };
  // two picks: "Parallel" puts one beside the other, in the earlier slot unless the other one isn't out by then;
  // "Nacheinander" (both in one slot) puts one behind the other, later shows move on. A show that rides the other's
  // Guckplan slot goes last: it would come along if its host moved (withRiders)
  pair.onclick = () => {
    const slots = pickedSlots();
    if (busy || selected.size !== 2 || !slots?.length) return;
    const start = entry => entry.row.plannedAt ?? entry.row.watchAt,
      out = entry => (entry.row.when ? +new Date(entry.row.when) : 0);
    let mover, tag, time;
    if (slots.length === 1) {
      const [a, b] = slots[0];
      const riders = slotRiders([...lastWeekRender[2].values()].filter(Boolean)).get(b.key) || [];
      const [first, second] = riders.some(x => x.key === a.key) ? [b, a] : [a, b];
      const rest = groupSlotEntries().filter(
        x => !x.paused && x.key !== second.key && x.tag === first.tag && x.time === first.time
      );
      const length = Math.max(...rest.map(({ row }) => Math.max(rowSlots(row), row.episodes?.length > 1 ? 2 : 1)));
      mover = second;
      tag = first.tag;
      time = clock(start(first) + length * SLOT_MINUTES * 60000);
    } else {
      const [early, late] = slots.flat().sort((a, b) => start(a) - start(b));
      const target = out(late) <= early.row.watchAt ? early : late;
      mover = target === early ? late : early;
      ({ tag, time } = target);
    }
    // placePicks moves what is picked: only the one that changes its slot
    const both = selected;
    selected = new Map([[mover.key, both.get(mover.key)]]);
    const problem = globalThis.placePicks?.(tag, time, slots.length === 2) ?? 'Noch nicht geladen, gleich nochmal.';
    if (problem) selected = both;
    else selected.clear();
    error.textContent = problem;
    openForm(null);
    sync();
  };
  moveButton.onclick = () => {
    if (busy || !selected.size) return;
    const [key] = selected.keys();
    const button = [...$('list').querySelectorAll('button.move[data-move-title]')].find(
      b => norm(b.dataset.moveTitle) === key
    );
    // one show: its own menu with day and time; several: where the first one starts, the others keep their distance
    if (selected.size === 1) return button && openMoveDialog(button);
    const tags = options.querySelector('[data-pick-tag]');
    if (!tags.options.length) tags.replaceChildren(...DAY_TAGS.map(tag => new Option(tag.replace('.', ''), tag)));
    tags.value = button?.dataset.tag || DAY_TAGS[0];
    options.querySelector('[data-pick-time]').value = '';
    openForm(moveForm);
    options.querySelector('[data-pick-time]').focus();
  };
  options.querySelector('[data-pick-move-ok]').onclick = () => {
    const time = normalizeMoveTime(options.querySelector('[data-pick-time]').value);
    const problem =
      !time || typeof globalThis.placePicks !== 'function'
        ? 'Bitte eine Uhrzeit wie 1930 oder 19:30 eingeben.'
        : globalThis.placePicks(options.querySelector('[data-pick-tag]').value, time);
    error.textContent = problem || '';
    if (!problem) openForm(null);
    sync();
  };
  options.querySelector('[data-bulk-cancel]').onclick = () => {
    if (!busy) {
      selected.clear();
      error.textContent = '';
      previewFor = '';
      sync();
    }
  };
  save.onclick = async () => {
    sync();
    if (
      busy ||
      !active ||
      !selected.size ||
      !canMove() ||
      view !== 'week' ||
      selectedWeek !== isoDay(weekStart(weekOffset))
    )
      return;
    const week = selectedWeek,
      shows = [...selected.values()],
      keys = new Set(selected.keys());
    const keep = keepBox.checked;
    const before = moves;
    const next = candidate(keep, keys);
    busy = true;
    error.textContent = '';
    sync();
    for (const el of options.querySelectorAll('input, button')) el.disabled = true;
    try {
      await saveMoves(next);
      active = false;
      selected.clear();
      notice(
        `${shows.length} Einträge diese Woche geskippt. ${keep ? 'Die übrigen Zeiten bleiben gleich.' : 'Spätere Slots rücken vor.'}`,
        true
      );
      // U: one click undoes the whole selection (only these entries, on the newest list) and opens it again to fix
      rememberScheduleEdit(before, next, `${shows.length} Serien geskippt`, {}, () => {
        if (view !== 'week' || isoDay(weekStart(weekOffset)) !== week) return;
        // the Skip buttons come with Edit, so the picks show again with Edit on
        if ($('moveButtons') && !$('moveButtons').checked) {
          $('moveButtons').checked = true;
          $('moveButtons').dispatchEvent(new Event('change'));
        }
        selectedWeek = week;
        selected = new Map(shows.map(s => [s.key, s]));
        keepBox.checked = keep;
        openForm(skipForm);
        previewFor = '';
        sync();
      });
      await load(true);
    } catch (e) {
      error.textContent = notSaved(e);
    } finally {
      busy = false;
      for (const el of options.querySelectorAll('input, button')) el.disabled = false;
      sync();
    }
  };
  let scheduled = false;
  // (a closed page, e.g. a test that ended, has no window any more: nothing to do)
  const refresh = () => {
    if (!scheduled) {
      scheduled = true;
      Promise.resolve().then(() => {
        scheduled = false;
        if (document?.defaultView) sync();
      });
    }
  };
  // Observe renders, not our own button text/selection changes.
  new MutationObserver(records => {
    if (
      records.some(r =>
        [...r.addedNodes, ...r.removedNodes].some(n => n.nodeType === 1 && !n.classList.contains('bulk-skip-pick'))
      )
    )
      refresh();
  }).observe($('list'), { childList: true, subtree: true });
  $('editScope')?.addEventListener('click', refresh);
  new MutationObserver(refresh).observe(document.body, { attributes: true, attributeFilter: ['class'] });
  sync();
})();
