// The big screen of a Jeopardy game: painting a clue (the host's page and the players' copy at #buzz use the same) and
// the copy itself. It only ever gets what the host's screen shows at that moment, so no solution arrives early.
import { hashSeed } from './cover-core.mjs';

// a part of a cover: the more it is worth, the smaller and more blurred; always the same part of the same picture
function cropOf(src, crop) {
  const at = hashSeed(src);
  return { x: 30 + (at % 40), y: 25 + ((at >> 8) % 35), scale: 1.2 + crop * 0.3, blur: 3 + crop * 0.4 };
}
// the same part as a picture of its own: the whole cover would give the answer away on someone else's device
export async function cropPicture(blob, src, crop) {
  const { x, y, scale, blur } = cropOf(src, crop),
    canvas = Object.assign(document.createElement('canvas'), { width: 920, height: 690 }), // 460 wide on screen, twice as sharp
    ctx = canvas.getContext('2d'),
    { width, height } = canvas;
  if (!('filter' in ctx)) throw new Error('Dieser Browser kann nicht verwischen.');
  const pic = await createImageBitmap(blob),
    fit = Math.max(width / pic.width, height / pic.height);
  ctx.filter = `blur(${blur * 2 * scale}px)`;
  ctx.translate((width * x) / 100, height / 2);
  ctx.scale(scale, scale);
  ctx.translate((-width * x) / 100, -height / 2);
  ctx.drawImage(
    pic,
    (width - pic.width * fit) / 2,
    ((height - pic.height * fit) * y) / 100,
    pic.width * fit,
    pic.height * fit
  );
  pic.close();
  return new Promise(r => canvas.toBlob(r, 'image/jpeg', 0.85));
}

function setImg(img, src) {
  img.hidden = !src;
  if (!src) img.removeAttribute('src');
  else if (img.getAttribute('src') !== src) img.src = src; // set again, a GIF would start over
}
function setText(el, text) {
  el.textContent = text;
  el.classList.toggle('long', text.length > 160);
  el.classList.toggle('longest', text.length > 500);
}
// lines like "10:15 wie lange leben menschen" are someone's search history and look like one
const SEARCH = /^(\d\d:\d\d) (.+)$/;
function drawSearches(el, found) {
  el.classList.remove('long', 'longest');
  const make = (tag, className, textContent = '') =>
      Object.assign(document.createElement(tag), { className, textContent }),
    list = document.createElement('ol'),
    dots = make('div', 'jeo-search-dots');
  dots.append(...Array.from({ length: 4 }, () => document.createElement('i')));
  for (const [, time, what] of found) {
    const row = list.appendChild(document.createElement('li'));
    row.append(make('time', '', time), make('span', '', what));
  }
  el.replaceChildren(
    dots,
    make('div', 'jeo-search-field', 'Suchverlauf durchsuchen'),
    make('div', 'jeo-search-day', 'Heute'),
    list
  );
}
// view: { ask (what is looked for), q, img, crop, hint, answer (shown), a, aImg, bg, big }
export function paintClue(body, { ask, q, img, crop, hint, answer, a, aImg, bg, big }) {
  const [wanted, text, pic, tip, solution] = body.children,
    [aText, aPic] = solution.children,
    main = pic.firstElementChild;
  body.classList.toggle('jeo-on-bg', !!bg);
  body.classList.toggle('jeo-big', !!big);
  body.style.backgroundImage = bg ? `url("${bg}")` : '';
  const searches = q.split('\n').map(line => SEARCH.exec(line));
  setText(text, q);
  text.classList.toggle('jeo-searches', searches.every(Boolean));
  if (searches.every(Boolean)) drawSearches(text, searches);
  wanted.hidden = !ask;
  wanted.textContent = ask || '';
  setImg(main, img);
  const part = crop && cropOf(img, crop);
  pic.classList.toggle('jeo-crop', !!part);
  Object.assign(main.style, {
    objectPosition: part ? `50% ${part.y}%` : '',
    transformOrigin: part ? `${part.x}% 50%` : '',
    transform: part ? `scale(${part.scale})` : '',
    filter: part ? `blur(${part.blur}px)` : ''
  });
  tip.hidden = !hint;
  tip.textContent = hint || '';
  solution.hidden = !answer;
  setText(aText, a);
  setImg(aPic, aImg);
}

const add = (parent, className, text) =>
  parent.appendChild(Object.assign(document.createElement('div'), { className, textContent: text }));
// view: { title, cats, tiles (per category the values, null: played), scores, clue }, null: no game
export function drawMirror(view) {
  $('mirror').hidden = !view;
  $('viewBuzz').classList.toggle('jeo-mirrored', !!view);
  if (!view) return;
  const { title, cats, tiles, scores, clue } = view,
    board = $('mirrorBoard'),
    rows = Math.max(0, ...tiles.map(t => t.length));
  $('mirrorTitle').textContent = title;
  $('mirrorTitle').hidden = $('mirrorWrap').hidden = !!clue;
  board.style.setProperty('--cols', cats.length);
  board.style.setProperty('--rows', rows);
  board.replaceChildren();
  for (const name of cats) add(board, 'jeo-cat', name);
  for (let r = 0; r < rows; r++)
    for (const tile of tiles) add(board, `jeo-tile${tile[r] == null ? ' used' : ''}`, tile[r] ?? '');
  $('mirrorScores').replaceChildren();
  const lead = Math.max(...scores.map(s => s.score));
  for (const { name, score, members } of scores) {
    const box = add($('mirrorScores'), `jeo-score${score === lead && score > 0 ? ' lead' : ''}`, '');
    add(box, 'name', name);
    if (members) add(box, 'members', members.join(', '));
    add(box, `pts${score < 0 ? ' neg' : ''}`, score.toLocaleString('de-DE'));
  }
  $('mirrorClue').hidden = !clue;
  if (!clue) return;
  $('mirrorHead').textContent = clue.head;
  paintClue($('mirrorBody'), clue);
  $('mirrorSaid').replaceChildren();
  for (const line of clue.said) add($('mirrorSaid'), '', line);
}
