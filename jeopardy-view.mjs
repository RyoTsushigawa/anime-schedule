// The big screen of a Jeopardy game: painting a clue (the host's page and the players' copy at #buzz use the same) and
// the copy itself. It only ever gets what the host's screen shows at that moment, so no solution arrives early.
import { hashSeed } from './cover-core.mjs';

const make = (tag, className = '', textContent = '') =>
    Object.assign(document.createElement(tag), { className, textContent }),
  number = n => n.toLocaleString('de-DE'),
  still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

// ---------------------------------------------------------------- the studio (jeopardy-studio.css)
// one colour per player or team, by their place in the list
export const COLORS = [
  '#86b8d8',
  '#86c5a8',
  '#b5a6dc',
  '#dc9cb6',
  '#d9b98a',
  '#8fd0d0',
  '#c3cf86',
  '#e2a48c',
  '#9fb0ee',
  '#d3a0d8',
  '#a9c7a0',
  '#c9c2b4'
];
export const colorOf = i => COLORS[i % COLORS.length];

// a small drawing per category, by its name
const ICONS = [
  [/such|google/i, 'M10.5 4a6.5 6.5 0 1 0 0 13a6.5 6.5 0 0 0 0-13M15.5 15.5 21 21'],
  [/zeugnis|stellen|versicherung|zettel|beilage/i, 'M6 3h9l4 4v14H6zM14 3v5h5M9 13h7M9 17h5'],
  [/postillon|zeitung|anzeigen|nachricht/i, 'M4 5h13v14H6a2 2 0 0 1-2-2zM17 9h3v8a2 2 0 0 1-2 2M7 9h7M7 13h7'],
  [/kirito|schwert|kampf/i, 'M20 4 9 15M20 4h-4L7 13l4 4 9-9zM5 13l6 6M8 16l-4 4'],
  [
    /lustig|wrong|falsch|witz/i,
    'M12 3a9 9 0 1 0 0 18a9 9 0 0 0 0-18M8 13.5c1 2 2.3 3 4 3s3-1 4-3zM9 9.500h.01M15 9.500h.01'
  ],
  [/cover|zoom|ausschnitt/i, 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5M12 9.500a2.5 2.5 0 1 0 0 5a2.5 2.5 0 0 0 0-5'],
  [/foto|bild|screenshot|szene/i, 'M4 8h4l2-3h4l2 3h4v11H4zM12 10a3 3 0 1 0 0 6a3 3 0 0 0 0-6'],
  [
    /sprecher|stimme|opening|ending|musik|song/i,
    'M12 3a3 3 0 0 0-3 3v5a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3M5 11a7 7 0 0 0 14 0M12 18v3'
  ],
  [
    /tinder|kompliziert|sommer|liebe/i,
    'M12 20C6 16 3 12.5 3 9a4.5 4.5 0 0 1 9-1.500A4.5 4.5 0 0 1 21 9c0 3.5-3 7-9 11z'
  ],
  [/stern|rezension/i, 'M12 3l2.7 5.8 6.3.8-4.6 4.3 1.2 6.2L12 17l-5.6 3.1 1.2-6.2L3 9.6l6.3-.8z'],
  [/urlaub|gr(ü|ue)(ß|ss)e|brief|post/i, 'M3 6h18v12H3zM3 7l9 7 9-7'],
  [/polizei|gericht|akte/i, 'M12 3l8 3v6c0 5-3.5 8-8 9c-4.5-1-8-4-8-9V6zM9 12l2 2 4-4'],
  [/chat|mama|eltern|frage|emoji/i, 'M4 5h16v11h-9l-5 4v-4H4zM8 10.500h.01M12 10.500h.01M16 10.500h.01'],
  [/synopsis|buch|manga|geschichte/i, 'M12 6c-2-2-5-2-8-2v14c3 0 6 0 8 2c2-2 5-2 8-2V4c-3 0-6 0-8 2zM12 6v14'],
  [
    /\bort|\bwo\b|where|reise|karte/i,
    'M12 21c-4-5-6-8-6-11a6 6 0 0 1 12 0c0 3-2 6-6 11M12 8a2 2 0 1 0 0 4a2 2 0 0 0 0-4'
  ],
  [/fusion/i, 'M9 6a6 6 0 1 0 0 12a6 6 0 0 0 0-12M15 6a6 6 0 1 0 0 12a6 6 0 0 0 0-12'],
  [/zeichn|gemalt|kunst/i, 'M20 4 10 14M8 13c-3 0-3 3-5 6c4 1 8 0 8-3a3 3 0 0 0-3-3'],
  [/./, 'M12 4v16M4 12h16M6.5 6.500l11 11M17.5 6.500l-11 11']
];
export const iconOf = name => (ICONS.find(([word]) => word.test(name)) || ICONS.at(-1))[1];
const SVG = 'http://www.w3.org/2000/svg';
function icon(name) {
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.appendChild(document.createElementNS(SVG, 'path')).setAttribute('d', iconOf(name));
  return svg;
}
// ---------------------------------------------------------------- written categories look like what they are
// [name of the category, its look (jeopardy-studio.css), its small animation when it is introduced]
const LOOKS = [
  [/such|google/i, 'search', 'lines'],
  [/rezension/i, 'review', 'stars'],
  [/anzeigen/i, 'ad', 'sheet'],
  [/zeugnis|polizei|versicherung|beilage/i, 'form', 'sheet'],
  [/postillon|zeitung/i, 'news', 'sheet'],
  [/sommer|eltern/i, 'letter', 'sheet'],
  [/urlaub/i, 'postcard', 'cards'],
  [/tinder/i, 'profile', 'cards'],
  [/kompliziert/i, 'note', 'cards'],
  [/sprecher/i, 'script', 'voice'],
  [/chat/i, 'chat', 'bubbles'],
  [/mama/i, 'bubble', 'bubbles'],
  [/gutefrage/i, 'forum', 'bubbles'],
  [/emoji/i, 'emoji', 'bubbles'],
  [/foto|cover|bild|kirito/i, '', 'zoom'],
  [/wunschzettel/i, 'letter', 'sheet'],
  [/funk/i, 'note', 'voice'],
  [/./, 'note', '']
];
const lookOf = name => LOOKS.find(([word]) => word.test(name)) || LOOKS.at(-1);
export const docLook = name => lookOf(name)[1];
// "Name (how to say it): what", a line of a chat or a script
const SPOKEN = /^([^:„"]{1,28}?)(?: \(([^)]+)\))?: (.+)$/;
// the text of a question as its own small document; a first line that leads up to it stands above
export function docParts(q, look) {
  const all = q.split('\n').filter(Boolean),
    lead = all.length > 1 && (/:$/.test(all[0]) || look === 'emoji') ? all.shift() : '',
    talks = look === 'chat' || look === 'script' || look === 'forum',
    stars = look === 'review' ? /^[★☆]+/.exec(all[0] || '')?.[0] || '' : '';
  if (stars) all[0] = all[0].slice(stars.length).trim();
  const lines = all.map(line => {
    const [, who, how = '', text] = (talks && SPOKEN.exec(line)) || [];
    return who ? { who, how, text } : { text: line };
  });
  return { lead, stars, lines };
}
function drawDoc(el, q, look, name) {
  const { lead, stars, lines } = docParts(q, look),
    paper = make('div', `jeo-doc look-${look}`),
    text = make('div', 'text'),
    names = [...new Set(lines.map(l => l.who).filter(Boolean))];
  for (const { who, how, text: said } of lines) {
    const row = make('p', who && names.indexOf(who) % 2 ? 'other' : '');
    if (who) {
      row.append(make('b', '', who), how ? make('i', '', how) : '', make('span', '', said));
      row.style.setProperty('--p', colorOf(names.indexOf(who)));
    } else row.textContent = said;
    text.append(row);
  }
  if (!['emoji', 'chat', 'script'].includes(look)) paper.append(make('div', 'head', name));
  if (stars) paper.append(make('div', 'stars', stars));
  paper.append(text);
  el.replaceChildren(...(lead ? [make('div', 'lead', lead)] : []), paper);
}
// introducing a category: { i, n, name, how }; onnext, onskip: the host's buttons
export function drawIntro(box, { i, n, name, how }, onnext, onskip) {
  const art = make('div', `jeo-art ${lookOf(name)[2]}`);
  art.setAttribute('aria-hidden', 'true');
  art.append(...Array.from({ length: 9 }, () => make('i')), icon(name));
  const dots = make('div', 'jeo-dots');
  for (let d = 0; d < n; d++) dots.append(make('i', d === i ? 'lit' : ''));
  dots.setAttribute('role', 'img');
  dots.setAttribute('aria-label', `Kategorie ${i + 1} von ${n}`);
  box.style.setProperty('--p', colorOf(i));
  box.replaceChildren(art, make('h2', '', name), make('p', '', how || ''), dots);
  if (!onnext) return;
  const row = make('div', 'jeo-show-next');
  for (const [label, does] of [
    ['Weiter (Leertaste)', onnext],
    ['Überspringen (Esc)', onskip]
  ])
    row.append(Object.assign(make('button', 'pill', label), { type: 'button', onclick: does }));
  box.append(row);
}
// above the answer: who had it, and for how much. list: [{ name, i, got }]
export function drawSolved(body, list = []) {
  body.querySelector('.jeo-solved-by').replaceChildren(
    ...(list.length
      ? list.map(({ name, i, got }) => {
          const el = make('span', '', `${name} hat’s `);
          el.style.setProperty('--p', colorOf(i));
          el.append(make('b', '', `+${number(got)}`));
          return el;
        })
      : ['Die Lösung'])
  );
}
// cats: names; tiles: per category [{ value, used, won: places of who had it right }]; onpick(c, r): the host's fields
export function drawBoard(board, cats, tiles, names, onpick) {
  const rows = Math.max(0, ...tiles.map(t => t.length)),
    top = Math.max(0, ...tiles.flat().map(t => t.value || 0)),
    put = (el, c, r) => {
      el.style.setProperty('--c', c);
      el.style.setProperty('--r', r);
      return el;
    };
  board.style.setProperty('--cols', cats.length);
  board.style.setProperty('--rows', rows);
  const cells = cats.map((name, c) => {
    const cell = put(make('div', 'jeo-cat'), c, 0);
    cell.append(icon(name), make('span', '', name));
    return cell;
  });
  for (let r = 0; r < rows; r++)
    tiles.forEach((list, c) => {
      const t = list[r];
      if (!t) return;
      const who = (t.won || []).map(i => names[i]).join(', '),
        cell = put(
          make(onpick ? 'button' : 'div', `jeo-tile${t.used ? ' used' : t.value === top && top >= 1000 ? ' top' : ''}`),
          c,
          r
        );
      cell.append(make('span', '', !t.used ? number(t.value) : who ? `✓ ${who}` : t.value ? 'niemand' : ''));
      cell.dataset.at = `${c}-${r}`;
      if (who) {
        cell.classList.add('won');
        cell.style.setProperty('--p', colorOf(t.won[0]));
      }
      if (onpick) {
        cell.type = 'button';
        cell.setAttribute(
          'aria-label',
          `${cats[c]} für ${t.value}${t.used ? `, gespielt, ${who ? `richtig: ${who}` : 'niemand'}, nochmal ansehen` : ''}`
        );
        cell.onclick = () => onpick(c, r);
      }
      cells.push(cell);
    });
  board.replaceChildren(...cells);
}
export const tileAt = (board, at) => board.querySelector(`[data-at="${at}"]`);
export function drawBulbs(box, lit, all) {
  while (box.children.length > all) box.lastChild.remove();
  while (box.children.length < all) box.append(make('i'));
  [...box.children].forEach((bulb, i) => bulb.classList.toggle('lit', i < lit));
  box.setAttribute('aria-label', `${lit} von ${all} Feldern gespielt`);
}
// points run up or down to what they are now
function countTo(el, score) {
  const from = el.score ?? score;
  if (el.aim === score) return;
  el.aim = score;
  const start = performance.now(),
    write = n => {
      el.score = n;
      el.textContent = number(n);
      el.classList.toggle('neg', n < 0);
    };
  if (from === score || still()) return write(score);
  const step = now => {
    if (el.aim !== score) return; // on the way somewhere else by now
    const part = Math.min(1, (now - start) / 900);
    write(part === 1 ? score : Math.round((from + (score - from) * part) / 10) * 10);
    if (part < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}
// The players' podiums. list: [{ name, members, score, sub, state }], state: 'on' (lit), 'turn' (picks), 'off' (dark), ''.
// Kept while the players stay the same, so light and points can change gently. build(el, i): what the host has on top.
export function drawPodiums(box, list, build) {
  const who = JSON.stringify(list.map(p => [p.name, p.members]));
  if (box.dataset.who !== who) {
    box.dataset.who = who;
    box.classList.toggle('many', list.length > 5);
    box.classList.toggle(
      'teams',
      list.some(p => p.members)
    );
    box.replaceChildren(
      ...list.map((p, i) => {
        const el = make('div', 'jeo-podium'),
          body = make('div', 'body');
        el.style.setProperty('--p', colorOf(i));
        body.append(make('div', 'name', p.name), make('div', 'sub'), make('div', 'total'));
        el.append(body);
        const pts = make(build ? 'button' : 'span', 'pts');
        el.querySelector('.total').append(pts);
        build?.(el, i);
        return el;
      })
    );
  }
  list.forEach((p, i) => {
    const el = box.children[i];
    for (const state of ['on', 'turn', 'off']) el.classList.toggle(state, p.state === state);
    el.querySelector('.sub').textContent = p.sub || p.members?.join(', ') || '';
    countTo(el.querySelector('.pts') || {}, p.score);
  });
}
// Which light the studio is in. scene: board, question, free, buzz, solution, none, double, final, end
export function light(stage, { scene = 'board', who, gold }) {
  stage.dataset.scene = scene;
  stage.classList.toggle('gold', !!gold);
  stage.style.setProperty('--who', who == null ? '#e39a63' : colorOf(who));
}
// a field grows into its question
export function growFrom(clue, tile) {
  if (!tile || still()) return;
  const from = tile.getBoundingClientRect(),
    to = clue.getBoundingClientRect();
  if (!from.width || !to.width) return;
  clue.animate(
    [
      {
        transformOrigin: '0 0',
        transform: `translate(${from.x - to.x}px, ${from.y - to.y}px) scale(${from.width / to.width}, ${from.height / to.height})`,
        backgroundColor: '#e39a63'
      },
      { transformOrigin: '0 0', transform: 'none' }
    ],
    { duration: 500, easing: 'cubic-bezier(.2,.8,.2,1)' }
  );
}
export function drawTurn(el, who) {
  el.replaceChildren(...(who ? [make('b', '', who.name), ' wählt'] : []));
  if (who) el.style.setProperty('--p', colorOf(who.i));
}
// the award ceremony. end: { head, list: [{ name, score, i }] best first, credits: [{ title, who, text }] }
export function drawEnd(box, { head, list, credits }) {
  const steps = make('div', 'jeo-steps'),
    roll = make('dl', 'jeo-credits'),
    line = (title, who, text, i) => {
      const dd = make('dd'),
        name = make('b', '', who);
      if (i != null) name.style.setProperty('color', colorOf(i));
      dd.append(name, text ? ` ${text}` : '');
      roll.append(make('dt', '', title), dd);
    },
    place = p => 1 + list.filter(x => x.score > p.score).length;
  list.slice(0, 3).forEach(p => {
    const step = make('div', `jeo-step place-${place(p)}`);
    step.style.setProperty('--p', colorOf(p.i));
    step.append(make('b', 'n', place(p)), make('span', 'name', p.name), make('span', 'pts', number(p.score)));
    steps.append(step);
  });
  for (const p of list.slice(3)) line(`${place(p)}. Platz`, p.name, number(p.score), p.i);
  for (const c of credits) line(c.title, c.who, c.text);
  const title = make('h2', '', head),
    cup = Object.assign(make('img', 'jeo-end-cup'), { src: 'pokal.svg', alt: '' }),
    confetti = make('div', 'jeo-confetti'),
    main = make('div', 'jeo-end-main');
  title.id = box.id === 'endStage' ? 'endHead' : '';
  confetti.setAttribute('aria-hidden', 'true');
  for (let i = 0; i < 46; i++) {
    const bit = confetti.appendChild(make('i'));
    bit.style.cssText = `left:${Math.random() * 100}%;top:${Math.random() * 66}%;background:${['#e2bf72', '#e39a63', ...COLORS.slice(0, 4)][i % 6]};opacity:${0.4 + Math.random() * 0.5};--turn:${[0, 0, 40, -35][i % 4]}deg;animation-delay:${Math.random() * 0.8}s`;
  }
  main.append(title, cup, steps);
  if (!roll.children.length) box.replaceChildren(confetti, main);
  else {
    const card = make('div', 'jeo-credit-card');
    card.append(make('h3', '', 'Abspann'), roll);
    box.replaceChildren(confetti, main, card);
  }
}
// left the category, right what it is worth, in between what is special about it
export function paintHead(el, { cat, worth, notes = [] }) {
  el.replaceChildren(make('span', 'cat', cat), make('small', '', notes.join(' · ')), make('b', '', worth));
}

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
  const list = document.createElement('ol'),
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
// view: { ask (what is looked for), q, img, crop, whole (the cover behind the crop), hint, answer (shown), a, aImg, bg, big,
// cat and look (docLook) of a written one, why: [[words, why they fit]], solved (drawSolved) }
export function paintClue(
  body,
  { ask, q, img, crop, whole, hint, answer, a, aImg, bg, big, cat, look, why = [], solved }
) {
  const [wanted, text, pic, tip, solution, reasons] = body.children,
    [, aText, aPic] = solution.children,
    main = pic.firstElementChild;
  body.classList.toggle('jeo-on-bg', !!bg);
  body.classList.toggle('jeo-big', !!big);
  body.classList.toggle('jeo-solved', !!answer);
  body.classList.toggle('jeo-explained', why.length > 0);
  const zoomOut = whole && !body.classList.contains('jeo-whole');
  body.classList.toggle('jeo-whole', !!whole);
  body.style.backgroundImage = bg ? `url("${bg}")` : '';
  const searches = q.split('\n').map(line => SEARCH.exec(line));
  setText(text, q);
  text.classList.toggle('jeo-searches', searches.every(Boolean));
  if (searches.every(Boolean)) drawSearches(text, searches);
  else if (look && q) drawDoc(text, q, look, cat);
  text.classList.toggle('jeo-written', !!look && !!q && !searches.every(Boolean));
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
  drawSolved(body, solved);
  reasons.hidden = !why.length;
  const now = JSON.stringify(why);
  if (reasons.dataset.now !== now) {
    // kept as it is while nothing changes, or it would come in again with every point given
    reasons.dataset.now = now;
    reasons.replaceChildren(
      ...why.map(([words, because]) => {
        const reason = make('p');
        reason.append(words ? make('b', '', `„${words}“`) : '', make('span', '', because));
        return reason;
      })
    );
  }
  if (zoomOut && !still())
    main.animate(
      [
        { filter: 'blur(14px)', transform: 'scale(1.6)' },
        { filter: 'none', transform: 'none' }
      ],
      {
        duration: 1100,
        easing: 'cubic-bezier(.3,.7,.2,1)'
      }
    );
  fit(body);
}
// long questions get smaller until they are on the screen without scrolling
function fit(body) {
  let size = 1;
  const small = () => body.style.setProperty('--fit', size);
  // beside a picture on a background only the texts count: the picture may stand out, it is cut off
  const beside = body.matches('.jeo-on-bg') && getComputedStyle(body.children[2]).position === 'absolute';
  const tooTall = () => {
    if (!beside) return body.scrollHeight > body.clientHeight + 1;
    const { top, bottom } = body.getBoundingClientRect();
    return [...body.children].some((el, i) => {
      const box = el.getBoundingClientRect();
      return i !== 2 && box.height && (box.bottom > bottom + 1 || box.top < top - 1);
    });
  };
  // measured as it stands when everything has come in: texts and pictures still growing would count too small or too large
  const moving = body.getAnimations({ subtree: true }).map(a => [a, a.currentTime]);
  for (const [a] of moving) a.currentTime = a.effect.getComputedTiming().endTime;
  for (small(); size > 0.5 && tooTall(); small()) size -= 0.05;
  for (const [a, time] of moving) a.currentTime = time;
}
const refit = () => document.querySelectorAll('.jeo-clue-body').forEach(body => body.clientHeight && fit(body));
// another window size, or the names and answers below it took some of its room
const room = new ResizeObserver(refit);
document.querySelectorAll('.jeo-clue-body').forEach(body => room.observe(body));
document.addEventListener('load', e => e.target.closest?.('.jeo-clue-body') && refit(), true); // a picture came in

// view: { title, cats, tiles (per category the values, null: played), won (per category who had it right), scores, turn,
// scene, who, gold, clue, end }, null: no game. A helper may still hold one of an older page: what it lacks stays empty.
export function drawMirror(view, me = '') {
  const stage = $('viewBuzz'),
    clue = view?.end ? null : view?.clue,
    fresh = clue && $('mirrorClue').hidden;
  $('mirror').hidden = !view;
  stage.classList.toggle('jeo-mirrored', !!view);
  stage.classList.toggle('covered', !!(clue || view?.end || view?.intro));
  if (!view) return;
  const { title, cats, tiles, won = [], values = [], scores, turn, bulbs = [0, 0], end, intro } = view;
  $('mirrorTitle').textContent = title;
  light(stage, view);
  drawTurn($('mirrorTurn'), clue || end || intro || turn == null ? null : { name: scores[turn]?.name, i: turn });
  drawBulbs($('mirrorBulbs'), ...bulbs);
  drawBoard(
    $('mirrorBoard'),
    cats,
    tiles.map((t, c) =>
      t.map((value, r) => ({ value: value ?? values[c]?.[r], used: value == null, won: won[c]?.[r] }))
    ),
    scores.map(s => s.name)
  );
  drawPodiums(
    $('mirrorScores'),
    scores.map(s => ({ ...s, name: me && !s.members && s.name === me ? `${s.name} (du)` : s.name }))
  );
  $('mirrorIntro').hidden = !intro;
  const step = intro ? JSON.stringify(intro) : '';
  if (intro && step !== $('mirrorIntro').dataset.now) drawIntro($('mirrorIntro'), intro);
  $('mirrorIntro').dataset.now = step;
  $('mirrorEnd').hidden = !end;
  if (!end) $('mirrorEnd').replaceChildren();
  else if (JSON.stringify(end) !== $('mirrorEnd').dataset.now) drawEnd($('mirrorEnd'), end);
  $('mirrorEnd').dataset.now = end ? JSON.stringify(end) : '';
  $('mirrorClue').hidden = !clue;
  if (!clue) return;
  paintHead($('mirrorHead'), clue.cat == null ? { cat: clue.head, worth: '' } : clue);
  paintClue($('mirrorBody'), clue);
  $('mirrorSaid').replaceChildren(...clue.said.map(line => make('div', '', line)));
  drawBuzzed($('mirrorBuzzed'), clue.buzzed);
  if (fresh && clue.at) growFrom($('mirrorClue'), tileAt($('mirrorBoard'), clue.at));
}
// who pressed first, large on the slanted band
export function drawBuzzed(el, { name = '', text = '' } = {}) {
  if (el.textContent === name + text) return; // read out once
  el.replaceChildren(...(name ? [make('b', '', name), make('small', '', text)] : []));
}
