// Main page, part 6c: "Folgen aufteilen", several episodes released at once spread over a few evenings (isBlock and
// blocksOf in app.js). Loads right after app-movedialog.js and shares its scope.
let split = null;
// the shown week's row of a show whose episodes came out together, or undefined
const batchRow = key =>
  editorGroupRows().find(
    r => !r.pause && !r.extra && r.double && r.episodes.length > 1 && norm(r.show?.romaji || r.show?.english) === key
  );
const isoPlus = (iso, n) => {
  const d = new Date(iso + 'T12:00:00');
  d.setDate(d.getDate() + n);
  return isoDay(d);
};
const mondayOf = iso => isoPlus(iso, -((new Date(iso + 'T12:00:00').getDay() + 6) % 7));
const episodesText = (first, last) => (last > first ? `Folgen ${first}–${last}` : `Folge ${first}`);
// source: a row with several new episodes (then two halves on the first two evenings), or one of the saved blocks
function openSplit(source) {
  if (!canMove()) return;
  const old = isBlock(source) ? blocksOf(source.media.id, source.out) : [];
  if (old.length)
    split = {
      m: source.media,
      first: old[0].first,
      last: source.out,
      from: source.from || old[0].day,
      old,
      blocks: old.map(({ last, day, time }) => ({ last, day, time }))
    };
  else {
    const first = Math.min(...source.episodes),
      last = Math.max(...source.episodes),
      from = isoDay(new Date(source.it.airingAt * 1000));
    split = {
      m: slimMedia(source.m),
      first,
      last,
      from,
      old,
      blocks: [
        { last: first - 1 + Math.floor((last - first + 1) / 2), day: from, time: '' },
        { last, day: isoPlus(from, 1), time: '' }
      ]
    };
  }
  $('splitName').textContent = split.m.title.english || split.m.title.romaji;
  $('splitFrom').textContent =
    `${episodesText(split.first, split.last)} erscheinen auf einmal (${shortDayDate(new Date(split.from + 'T12:00:00'))}). An welchen Abenden schaut ihr sie?`;
  $('splitRemove').hidden = !old.length;
  $('splitMsg').textContent = '';
  drawSplit();
  $('splitDlg').showModal();
}
function drawSplit() {
  const { blocks, first, last, from } = split;
  // every evening keeps at least one episode, the last one takes the rest
  blocks.forEach((b, i) => {
    const least = i ? blocks[i - 1].last + 1 : first,
      most = last - (blocks.length - 1 - i);
    b.last = i === blocks.length - 1 ? last : Math.min(Math.max(b.last, least), most);
  });
  const days = [
    ...new Set([...Array.from({ length: 15 }, (_, i) => isoPlus(from, i)), ...blocks.map(b => b.day)])
  ].sort();
  $('splitBlocks').innerHTML = blocks
    .map((b, i) => {
      const start = i ? blocks[i - 1].last + 1 : first,
        most = last - (blocks.length - 1 - i),
        ends = i === blocks.length - 1 ? [last] : Array.from({ length: most - start + 1 }, (_, n) => start + n);
      return `<div class="dlg-row split-block" data-block="${i}" role="group" aria-label="Abend ${i + 1}">
<select data-part="last" aria-label="Folgen"${ends.length < 2 ? ' disabled' : ''}>${ends.map(n => `<option value="${n}"${n === b.last ? ' selected' : ''}>${episodesText(start, n)}</option>`).join('')}</select>
<select data-part="day" aria-label="Tag">${days
        .map(d => {
          const date = new Date(d + 'T12:00:00');
          return `<option value="${d}"${d === b.day ? ' selected' : ''}>${esc(shortDayName(date))}, ${esc(germanDate(date))}</option>`;
        })
        .join('')}</select>
<input data-part="time" value="${esc(b.time)}" placeholder="Uhrzeit" title="Leer = nächster freier Slot" inputmode="numeric" maxlength="5" aria-label="Uhrzeit (leer = nächster freier Slot)">
<button type="button" class="pill" data-block-remove title="Abend entfernen" aria-label="Abend ${i + 1} entfernen"${blocks.length < 2 ? ' disabled' : ''}>✕</button>
</div>`;
    })
    .join('');
  $('splitAdd').disabled = blocks.length >= last - first + 1;
}
$('splitBlocks').addEventListener('change', e => {
  const part = e.target.dataset.part;
  if (!part) return;
  split.blocks[e.target.closest('[data-block]').dataset.block][part] =
    part === 'last' ? Number(e.target.value) : e.target.value;
  $('splitMsg').textContent = '';
  if (part !== 'last') return;
  const at = e.target.closest('[data-block]').dataset.block;
  drawSplit();
  document.querySelector(`#splitBlocks [data-block="${at}"] [data-part="last"]`).focus();
});
$('splitBlocks').addEventListener('click', e => {
  if (!e.target.closest('[data-block-remove]')) return;
  split.blocks.splice(e.target.closest('[data-block]').dataset.block, 1);
  drawSplit();
});
$('splitAdd').onclick = () => {
  const { blocks } = split;
  // drawSplit moves the evenings before it down where they left no episode for the new one
  blocks.at(-1).last = split.last - 1;
  blocks.push({ last: split.last, day: isoPlus(blocks.at(-1).day, 1), time: '' });
  for (let i = blocks.length - 2; i >= 0; i--) blocks[i].last = Math.min(blocks[i].last, blocks[i + 1].last - 1);
  drawSplit();
};
$('splitSave').onclick = () => {
  const { m, first, last, from, old } = split;
  const blocks = split.blocks.map(b => ({ ...b, time: normalizeMoveTime(b.time) }));
  if (blocks.some(b => b.time === null)) {
    $('splitMsg').textContent = 'Uhrzeit wie 21:00, oder leer für den nächsten freien Slot.';
    return;
  }
  if (blocks.some((b, i) => i && b.day <= blocks[i - 1].day)) {
    $('splitMsg').textContent = 'Die Abende müssen nacheinander kommen, jeder nur einmal.';
    return;
  }
  const name = m.title.english || m.title.romaji;
  const entries = blocks.map((b, i) => {
    const start = i ? blocks[i - 1].last + 1 : first;
    return {
      show: `extra:${m.id}:${start}`,
      title: name,
      extra: true,
      media: m,
      first: start,
      last: b.last,
      out: last,
      from,
      day: b.day,
      time: b.time,
      week: mondayOf(b.day)
    };
  });
  const keys = new Set(entries.map(x => x.show));
  storeMoves(
    moves.filter(x => !old.includes(x) && !keys.has(x.show)).concat(entries),
    `${name} aufgeteilt: ${entries.map(x => `${x.last > x.first ? `${x.first}–${x.last}` : x.first} am ${shortDayName(new Date(x.day + 'T12:00:00'))}`).join(', ')}.`,
    'splitDlg',
    'splitMsg'
  );
};
$('splitRemove').onclick = () =>
  storeMoves(
    moves.filter(x => !split.old.includes(x)),
    `${split.m.title.english || split.m.title.romaji}: wieder alle Folgen am Tag der Veröffentlichung.`,
    'splitDlg',
    'splitMsg'
  );
$('moveSplit').onclick = () => {
  const row = batchRow(moving.key);
  $('moveDlg').close();
  if (row) openSplit(row);
};
