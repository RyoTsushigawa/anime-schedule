// PowerPoint → Jeopardy board, read entirely in the browser (the file never leaves the device).
// A .pptx is a zip of XML parts. Jeopardy decks are usually built the same way: one board slide whose
// point fields (100, 200 …) link to a question slide; the answer is either the next/linked slide or a
// text that appears on click (an animation) on the question slide. That's what's recognised here; the
// result opens in the editor, so whatever was guessed wrong can be fixed by hand.
//
// parsePptx(bytes, { DOMParser }) → { games: [game-like objects with images as { bytes, type }], slides, notes: [text] }

import { isHint } from './jeopardy-core.mjs';

// ---- zip (stored or deflate), using the platform's DecompressionStream
export async function unzip(bytes) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const view = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  let eocd = -1;
  for (let i = u8.length - 22; i >= Math.max(0, u8.length - 65557); i--)
    if (view.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  if (eocd < 0) throw new Error('Das ist keine PowerPoint-Datei (.pptx).');
  let count = view.getUint16(eocd + 10, true),
    offset = view.getUint32(eocd + 16, true);
  const files = new Map(),
    dec = new TextDecoder();
  for (let n = 0; n < count && view.getUint32(offset, true) === 0x02014b50; n++) {
    const method = view.getUint16(offset + 10, true),
      size = view.getUint32(offset + 20, true);
    const nameLen = view.getUint16(offset + 28, true),
      extraLen = view.getUint16(offset + 30, true),
      commentLen = view.getUint16(offset + 32, true);
    const local = view.getUint32(offset + 42, true);
    const name = dec.decode(u8.subarray(offset + 46, offset + 46 + nameLen));
    files.set(name, { method, size, local });
    offset += 46 + nameLen + extraLen + commentLen;
  }
  const read = async name => {
    const f = files.get(name);
    if (!f) return null;
    const start = f.local + 30 + view.getUint16(f.local + 26, true) + view.getUint16(f.local + 28, true);
    const raw = u8.subarray(start, start + f.size);
    if (f.method === 0) return raw;
    if (f.method !== 8) throw new Error(`Unbekannte Kompression in ${name}`);
    const stream = new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  };
  return {
    names: [...files.keys()],
    read,
    text: async name => {
      const b = await read(name);
      return b ? dec.decode(b) : null;
    }
  };
}

// ---- small XML helpers (namespace-agnostic: match on local names)
const kids = (el, name) => (el ? [...el.children].filter(c => c.localName === name) : []);
const kid = (el, name) => kids(el, name)[0] || null;
const all = (el, name) => (el ? [...el.getElementsByTagName('*')].filter(c => c.localName === name) : []);
const first = (el, name) => all(el, name)[0] || null;
const attr = (el, local) => {
  if (!el) return null;
  for (const a of el.attributes) if (a.localName === local && !a.prefix) return a.value;
  for (const a of el.attributes) if (a.localName === local) return a.value;
  return null;
};
// r:id (relationships namespace), not a plain id="…" on the same element
const rid = el => {
  if (!el) return null;
  for (const a of el.attributes)
    if (a.localName === 'id' && /relationships$/.test(a.namespaceURI || '')) return a.value;
  return null;
};

const dirOf = path => path.slice(0, path.lastIndexOf('/') + 1);
function resolve(base, target) {
  if (target.startsWith('/')) return target.slice(1);
  const parts = (dirOf(base) + target).split('/'),
    out = [];
  for (const p of parts) {
    if (p === '..') out.pop();
    else if (p !== '.') out.push(p);
  }
  return out.join('/');
}
const relsPath = path => `${dirOf(path)}_rels/${path.slice(path.lastIndexOf('/') + 1)}.rels`;

async function rels(zip, parse, path) {
  const xml = await zip.text(relsPath(path)),
    map = new Map();
  if (!xml) return map;
  for (const r of all(parse(xml), 'Relationship')) {
    const external = attr(r, 'TargetMode') === 'External';
    map.set(attr(r, 'Id'), {
      target: external ? attr(r, 'Target') : resolve(path, attr(r, 'Target')),
      type: (attr(r, 'Type') || '').split('/').pop(),
      external
    });
  }
  return map;
}

function paragraphsText(txBody) {
  return kids(txBody, 'p')
    .map(p =>
      [...p.children]
        .map(c =>
          c.localName === 'r' || c.localName === 'fld'
            ? kid(c, 't')?.textContent || ''
            : c.localName === 'br'
              ? '\n'
              : ''
        )
        .join('')
    )
    .join('\n')
    .replace(/[ \t ]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

// Where a shape sits (EMU), with group transforms applied so columns line up across groups
function box(spPr, tf) {
  const x = first(spPr, 'xfrm'),
    off = kid(x, 'off'),
    ext = kid(x, 'ext');
  if (!off || !ext) return null;
  const b = { x: +attr(off, 'x'), y: +attr(off, 'y'), w: +attr(ext, 'cx'), h: +attr(ext, 'cy') };
  return tf ? tf(b) : b;
}

// One slide as a flat list of items: { id, kind: 'text' | 'pic', text, box, link: { slide } | { action }, ph, media }
async function readSlide(zip, parse, path) {
  const doc = parse(await zip.text(path)),
    rel = await rels(zip, parse, path);
  const items = [];
  const linkOf = el => {
    // the shape itself (cNvPr) or any run in it can carry the click
    for (const h of all(el, 'hlinkClick')) {
      const action = attr(h, 'action') || '',
        id = rid(h);
      if (id && rel.get(id) && !rel.get(id).external && /slide\d+\.xml$/.test(rel.get(id).target))
        return { slide: rel.get(id).target };
      const jump = action.match(/jump=(\w+)/);
      if (jump) return { action: jump[1] };
    }
    return null;
  };
  const pic = (el, spPr, tf, id, extra = {}) => {
    const blip = first(el, 'blip');
    if (!blip) return;
    const embed = attr(blip, 'embed'),
      linked = attr(blip, 'link'),
      r = rel.get(embed || linked);
    if (!r) return;
    if (r.external) {
      items.push({ id, kind: 'pic', external: true, box: null, media: null });
      return;
    }
    const src = first(el, 'srcRect'),
      crop = src ? ['l', 't', 'r', 'b'].map(k => (+attr(src, k) || 0) / 100000) : null;
    items.push({
      id,
      kind: 'pic',
      text: '',
      box: spPr ? box(spPr, tf) : null,
      link: linkOf(el),
      media: r.target,
      crop: crop && crop.some(Boolean) ? crop : null,
      ...extra
    });
  };
  const walk = (tree, tf) => {
    for (const el of tree.children) {
      const name = el.localName,
        nv = first(el, 'cNvPr'),
        id = attr(nv, 'id');
      if (name === 'grpSp') {
        const x = first(kid(el, 'grpSpPr'), 'xfrm'),
          off = kid(x, 'off'),
          ext = kid(x, 'ext'),
          co = kid(x, 'chOff'),
          ce = kid(x, 'chExt');
        let inner = tf;
        if (off && ext && co && ce) {
          const sx = (+attr(ext, 'cx') || 1) / (+attr(ce, 'cx') || 1),
            sy = (+attr(ext, 'cy') || 1) / (+attr(ce, 'cy') || 1);
          const g = b => ({
            x: +attr(off, 'x') + (b.x - +attr(co, 'x')) * sx,
            y: +attr(off, 'y') + (b.y - +attr(co, 'y')) * sy,
            w: b.w * sx,
            h: b.h * sy
          });
          inner = tf ? b => tf(g(b)) : g;
        }
        walk(el, inner);
      } else if (name === 'sp') {
        const text = paragraphsText(kid(el, 'txBody'));
        const ph = attr(first(el, 'ph'), 'type') || (first(el, 'ph') ? 'body' : '');
        items.push({
          id,
          kind: 'text',
          text,
          color: attr(first(kid(el, 'txBody'), 'srgbClr'), 'val'),
          box: box(kid(el, 'spPr'), tf),
          link: linkOf(el),
          ph,
          name: attr(nv, 'name') || ''
        });
        // a shape or picture placeholder filled with a picture
        const fill = kid(kid(el, 'spPr'), 'blipFill');
        if (fill) pic(fill, kid(el, 'spPr'), tf, id);
      } else if (name === 'pic') {
        pic(kid(el, 'blipFill') || el, kid(el, 'spPr'), tf, id);
      } else if (name === 'AlternateContent') {
        // newer content with a fallback for older PowerPoint: whichever part has something in it
        const choice = kid(el, 'Choice'),
          fallback = kid(el, 'Fallback'),
          before = items.length;
        if (choice) walk(choice, tf);
        if (items.length === before && fallback) walk(fallback, tf);
      } else if (name === 'graphicFrame') {
        const tbl = first(el, 'tbl');
        if (!tbl) {
          // embedded objects and charts carry a picture of themselves
          for (const p of all(el, 'pic')) pic(p, el, tf, attr(first(p, 'cNvPr'), 'id') || id); // the frame's own position
          continue;
        }
        const frame = (() => {
          const off = first(kid(el, 'xfrm'), 'off');
          return off ? { x: +attr(off, 'x'), y: +attr(off, 'y') } : { x: 0, y: 0 };
        })();
        const cols = all(first(tbl, 'tblGrid'), 'gridCol').map(c => +attr(c, 'w') || 1);
        let y = frame.y;
        kids(tbl, 'tr').forEach((tr, ri) => {
          const h = +attr(tr, 'h') || 1;
          let x = frame.x;
          kids(tr, 'tc').forEach((tc, ci) => {
            const w = cols[ci] || 1,
              b0 = { x, y, w, h };
            items.push({
              id: `${id}:${ri}:${ci}`,
              kind: 'text',
              text: paragraphsText(kid(tc, 'txBody')),
              box: tf ? tf(b0) : b0,
              link: linkOf(tc),
              ph: '',
              cell: [ri, ci]
            });
            x += w;
          });
          y += h;
        });
      }
    }
  };
  const tree = first(doc, 'spTree');
  if (tree) walk(tree, null);
  // a picture as this slide's own background
  const bg = first(first(doc, 'bg'), 'blipFill');
  if (bg) pic(bg, null, null, 'bg', { bg: true });
  // Shapes that appear on click (entrance animations): usually the answer on a question slide
  const animated = new Set(all(first(doc, 'timing'), 'spTgt').map(t => attr(t, 'spid')));
  for (const it of items) it.animated = animated.has(String(it.id).split(':')[0]);
  return { path, items, hidden: attr(first(doc, 'sld'), 'show') === '0' };
}

// ---- recognising the board
// A mark next to the number ("$1000*" for a special row, "500!") doesn't stop it being a point field
const VALUE =
  /^\s*[*!+]*\s*(?:[$€£]\s*)?(\d{1,3}(?:[.,\s]?\d{3})*|\d+)\s*(?:[$€£]|pkt\.?|punkte|points?|pts\.?)?\s*[*!+]*\s*$/i;
export const valueOf = text => {
  const m = String(text).match(VALUE);
  return m ? Number(m[1].replace(/[.,\s]/g, '')) : null;
};
const NAV =
  /^(zur(ü|ue)ck|back|home|board|spielbrett|brett|start|men(ü|u)|weiter|next|antwort|answer|l(ö|oe)sung|solution|frage|question|zeigen|show|→|←|⟵|⟶|>|<|»|«)\b/i;
const NAV_ONLY = new RegExp(`^(?:${NAV.source.slice(2, -3)})[\\s:!.]*$`, 'i');
const norm = s => String(s).toLowerCase().replace(/\s+/g, ' ').trim();

function columnsOf(tiles) {
  const sorted = [...tiles].sort((a, b) => cx(a) - cx(b)),
    widths = sorted.map(t => t.box.w).sort((a, b) => a - b);
  const gap = (widths[widths.length >> 1] || 1) * 0.5,
    cols = [];
  for (const t of sorted) {
    const col = cols[cols.length - 1];
    if (col && Math.abs(cx(t) - cx(col[col.length - 1])) < gap) col.push(t);
    else cols.push([t]);
  }
  return cols.map(c => c.sort((a, b) => a.box.y - b.box.y));
}
const cx = it => it.box.x + it.box.w / 2;

function textOf(items, drop) {
  return items
    .filter(it => it.kind === 'text' && it.text && !drop(it))
    .sort((a, b) => (a.box && b.box ? a.box.y - b.box.y || a.box.x - b.box.x : 0))
    .map(it => it.text)
    .join('\n')
    .trim();
}
// Every picture on a slide worth showing: not tiny, not a decoration repeated across the deck, the background only
// when there's no other picture. Top to bottom, left to right.
const picsOf = (items, area, decor) => {
  const pics = items.filter(
    it => it.kind === 'pic' && it.media && !decor.has(it.media) && (!it.box || it.box.w * it.box.h > area * 0.01)
  );
  const front = pics.filter(it => !it.bg);
  return (front.length ? front : pics).sort((a, b) => (a.box && b.box ? a.box.y - b.box.y || a.box.x - b.box.x : 0));
};

export async function parsePptx(bytes, { DOMParser: DP = globalThis.DOMParser } = {}) {
  const zip = await unzip(bytes),
    parser = new DP();
  const parse = xml => parser.parseFromString(xml, 'application/xml');
  const pres = await zip.text('ppt/presentation.xml');
  if (!pres)
    throw new Error(
      'Das ist keine PowerPoint-Datei (.pptx). Alte .ppt-Dateien bitte in PowerPoint als .pptx speichern.'
    );
  const presDoc = parse(pres),
    presRels = await rels(zip, parse, 'ppt/presentation.xml');
  const size = first(presDoc, 'sldSz'),
    area = (+attr(size, 'cx') || 12192000) * (+attr(size, 'cy') || 6858000);
  const order = all(presDoc, 'sldId')
    .map(s => presRels.get(rid(s))?.target)
    .filter(Boolean);
  const slides = [];
  for (const path of order) slides.push(await readSlide(zip, parse, path));
  const index = new Map(slides.map((s, i) => [s.path, i]));
  const notes = [];

  // Board slides: at least four point fields linking to other slides
  const tilesOf = s =>
    s.items.filter(
      it =>
        it.link?.slide && it.link.slide !== s.path && index.has(it.link.slide) && it.box && valueOf(it.text) !== null
    );
  const boards = slides.map((s, i) => ({ s, i, tiles: tilesOf(s) })).filter(b => b.tiles.length >= 4);
  // The same board repeated (some decks copy it after every question): keep each set of targets once
  const seen = new Set(),
    unique = boards.filter(b => {
      const k = b.tiles
        .map(t => t.link.slide)
        .sort()
        .join('|');
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
  const boardIdx = new Set(boards.map(b => b.i));
  const targets = new Set(unique.flatMap(b => b.tiles.map(t => index.get(t.link.slide))));
  // A picture used on many slides (a logo, a frame from the design) is decoration, not part of a question
  const onSlides = new Map();
  for (const sl of slides)
    for (const m of new Set(sl.items.filter(it => it.kind === 'pic' && it.media).map(it => it.media)))
      onSlides.set(m, (onSlides.get(m) || 0) + 1);
  const decor = new Set([...onSlides].filter(([, n]) => n >= 3 && n > slides.length * 0.3).map(([m]) => m));
  const pics = (items, without = []) =>
    picsOf(items, area, decor).filter(it => !without.some(w => w.media === it.media));
  const media = new Map();
  const readable = path => /\.(png|jpe?g|gif|webp|bmp|svg)$/i.test(path || '');
  // All pictures of a question or answer, with where they sit on the slide, so the page can lay them out as one image
  const image = async list => {
    const parts = [];
    for (const it of list) {
      if (!readable(it.media)) continue;
      if (!media.has(it.media)) {
        const ext = it.media.split('.').pop().toLowerCase();
        media.set(it.media, {
          bytes: await zip.read(it.media),
          type: `image/${ext === 'jpg' ? 'jpeg' : ext === 'svg' ? 'svg+xml' : ext}`
        });
      }
      const m = media.get(it.media);
      if (m.bytes) parts.push({ bytes: m.bytes, type: m.type, box: it.box, crop: it.crop || null });
    }
    return parts.length ? { parts } : null;
  };

  const games = [];
  for (const [n, b] of unique.entries()) {
    const cols = columnsOf(b.tiles);
    const top = Math.min(...b.tiles.map(t => t.box.y));
    const texts = b.s.items.filter(it => it.kind === 'text' && it.text && !it.link?.slide);
    const headerOf = col => {
      const left = Math.min(...col.map(t => t.box.x)),
        right = Math.max(...col.map(t => t.box.x + t.box.w));
      const above = texts.filter(
        it =>
          it.box &&
          it.box.y + it.box.h <= col[0].box.y + col[0].box.h * 0.3 &&
          it.box.x < right &&
          it.box.x + it.box.w > left &&
          Math.min(right, it.box.x + it.box.w) - Math.max(left, it.box.x) > (right - left) * 0.4
      );
      return above.sort((p, q) => q.box.y + q.box.h - (p.box.y + p.box.h))[0] || null;
    };
    const headers = cols.map(headerOf);
    const used = new Set(headers.filter(Boolean));
    const title =
      texts.find(it => it.ph === 'title' || it.ph === 'ctrTitle')?.text ||
      texts.filter(it => !used.has(it) && it.box && it.box.y < top).sort((p, q) => p.box.y - q.box.y)[0]?.text ||
      '';
    const rows = Math.max(...cols.map(c => c.length));
    const categories = [];
    for (const [ci, col] of cols.entries()) {
      const name = headers[ci]?.text.replace(/\n+/g, ' ') || `Kategorie ${ci + 1}`,
        clues = [];
      // A slide with the category's rules: "Punkte sind anteilig pro Charakter", one picture each on the answer slide
      const shared = slides.some((s, i) => {
        const text = norm(textOf(s.items, () => false));
        return !boardIdx.has(i) && !targets.has(i) && /\banteilig/.test(text) && text.includes(norm(name));
      });
      for (let r = 0; r < rows; r++) {
        const tile = col[r];
        if (!tile) {
          clues.push({ value: (r + 1) * 100, q: '', a: '', dd: false });
          continue;
        }
        const clue = await clueFrom(index.get(tile.link.slide), valueOf(tile.text), name),
          { names, ...rest } = clue;
        clues.push({ ...rest, ...(shared && { parts: names.length > 1 ? names : clue.aImg?.parts.length }) });
      }
      categories.push({ name, clues });
    }
    games.push({
      title: (title || 'Jeopardy').replace(/\n+/g, ' ') + (unique.length > 1 ? ` · Runde ${n + 1}` : ''),
      categories,
      final: null
    });
  }

  async function clueFrom(qi, value, category) {
    let q = slides[qi],
      dd = false;
    const echo = it => {
      const t = norm(it.text);
      return (
        t === norm(category) ||
        valueOf(it.text) !== null ||
        (t.length <= norm(category).length + 12 && t.includes(norm(category)) && /\d/.test(t)) ||
        (it.link && NAV.test(it.text) && t.length < 30) ||
        NAV_ONLY.test(t)
      );
    };
    // A "Daily Double" slide in front of the question
    if (/daily\s*double/i.test(textOf(q.items, () => false))) {
      dd = true;
      const rest = textOf(q.items, it => echo(it) || /daily\s*double/i.test(it.text));
      if (!rest) {
        const hop = q.items.find(
          it => it.link?.slide && index.has(it.link.slide) && !boardIdx.has(index.get(it.link.slide))
        )?.link.slide;
        const nextI = hop ? index.get(hop) : qi + 1;
        if (slides[nextI] && !boardIdx.has(nextI) && !targets.has(nextI)) {
          qi = nextI;
          q = slides[qi];
        }
      }
    }
    const dropDD = it => echo(it) || /^daily\s*double!?$/i.test(norm(it.text));
    // The answer: a linked slide, a "next" link, text appearing on click, or simply the following slide
    const linkedFrom = i => {
      const it = slides[i].items.find(
        it =>
          it.link &&
          (it.link.slide
            ? index.has(it.link.slide) && !boardIdx.has(index.get(it.link.slide)) && index.get(it.link.slide) !== i
            : it.link.action === 'nextslide')
      );
      return it ? (it.link.slide ? index.get(it.link.slide) : i + 1) : -1;
    };
    const follows = i => (slides[i] && !boardIdx.has(i) && !targets.has(i) ? i : -1);
    const isLabel = it => dropDD(it) || /^(antwort|answer|l(ö|oe)sung|solution):?$/i.test(norm(it.text));
    let ai = linkedFrom(qi);
    let question, answer, qPic, aPic;
    const anim = q.items.filter(it => it.animated && (it.kind === 'pic' || (it.text && !dropDD(it))));
    // Choices that come in on click and stand on the next slide again belong to the question
    const same = (a, b) => a.text && norm(a.text) === norm(b.text);
    const choices = slides[follows(qi + 1)]?.items.filter(o => anim.some(it => same(it, o))).length >= anim.length;
    if (ai < 0 && anim.length && !choices && q.items.some(it => !it.animated && it.text && !dropDD(it))) {
      question = textOf(q.items, it => dropDD(it) || it.animated);
      answer = textOf(anim, dropDD);
      qPic = pics(q.items.filter(it => !it.animated));
      aPic = pics(anim);
    } else {
      if (ai < 0) ai = follows(qi + 1);
      const a = slides[ai];
      question = textOf(q.items, dropDD);
      qPic = pics(q.items);
      answer = a ? textOf(a.items, isLabel) : '';
      aPic = a ? pics(a.items, qPic) : []; // the question's picture repeated on the answer slide isn't shown twice
      // The whole question again on the answer slide: only what is new counts, or the choice in another colour
      const asked = q.items.filter(it => it.text && !dropDD(it)),
        twin = o => asked.find(it => same(it, o));
      if (a && asked.length && asked.every(it => a.items.some(o => same(it, o)))) {
        const fresh = textOf(a.items, it => isLabel(it) || twin(it)),
          marked = textOf(a.items, it => !twin(it) || twin(it).color === it.color);
        if (fresh || marked || aPic.length) answer = fresh || marked;
      }
    }
    let last = ai >= 0 ? slides[ai] : null;
    // "Vollständiges Bild – halbe Punkte" is a step in between; the answer is on the slide after it
    let hint = '',
      hPic = null;
    if (isHint(answer)) {
      const from = ai < 0 ? qi : ai,
        back = linkedFrom(from),
        si = back >= 0 && back !== qi && !targets.has(back) ? back : follows(from + 1),
        a = slides[si];
      last = a;
      hint = answer;
      hPic = aPic;
      answer = a ? textOf(a.items, isLabel) : '';
      aPic = a ? pics(a.items, qPic) : [];
    }
    answer = answer.replace(/^(antwort|answer|l(ö|oe)sung|solution)\s*:\s*/i, '');
    // A heading like "Picasso - $100" or "WHOS THAT KIRITO? - $100" in front of the text: the board says that already
    const heading = new RegExp(
      `^[^\\n\\d]{1,50}?\\s[-–—:|]\\s*[$€£]?\\s*${value}(?![\\d.,])\\s*[$€£]?[*!]*[ \\t]*\\n?\\s*`,
      'i'
    );
    question = question.replace(heading, '');
    answer = answer.replace(heading, '');
    hint = hint.replace(heading, '');
    // The answer slide repeating the question above the answer ("What's his name" / "Bond Forger"): keep only the answer
    if (question) {
      const words = question
        .trim()
        .split(/\s+/)
        .map(w => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
        .join('\\s+');
      const repeat = answer.match(new RegExp(`^\\s*${words}(?![\\p{L}\\d])[\\s:–—-]*`, 'iu'));
      if (repeat && answer.slice(repeat[0].length).trim()) answer = answer.slice(repeat[0].length).trim();
    }
    // One text box per name on the answer slide, or an empty line between them
    const names = (last?.items || [])
      .filter(it => it.kind === 'text' && it.text && !isLabel(it))
      .sort((x, y) => (x.box && y.box ? x.box.y - y.box.y || x.box.x - y.box.x : 0))
      .flatMap(it => it.text.split(/\n{2,}/).map(t => t.replace(/\n/g, ' ').trim()))
      .filter(Boolean);
    return {
      names,
      value,
      q: question,
      a: answer,
      dd,
      qImg: await image(qPic),
      aImg: await image(aPic),
      ...(hint && { hint, hintImg: await image(hPic) })
    };
  }

  // Final Jeopardy: a slide that says so, its question there or on the next slide, the answer after that
  const fi = slides.findIndex(
    (s, i) => !boardIdx.has(i) && !targets.has(i) && /final\s*jeopardy/i.test(textOf(s.items, () => false))
  );
  if (fi >= 0 && games.length) {
    const strip = it => /final\s*jeopardy/i.test(it.text) && it.text.length < 40;
    let qi = fi,
      q = textOf(slides[fi].items, strip);
    const category = q && q.length < 50 && slides[fi + 1] ? q : '';
    if (!q || category) {
      qi = fi + 1;
      q = slides[qi] ? textOf(slides[qi].items, strip) : '';
    }
    const a =
      slides[qi + 1] && !boardIdx.has(qi + 1)
        ? textOf(slides[qi + 1].items, it => strip(it) || /^(antwort|answer|l(ö|oe)sung):?$/i.test(norm(it.text)))
        : '';
    const qPic = slides[qi] ? pics(slides[qi].items) : [],
      aPic = slides[qi + 1] && !boardIdx.has(qi + 1) ? pics(slides[qi + 1].items, qPic) : [];
    if (q)
      games[games.length - 1].final = {
        category,
        q,
        a: a.replace(/^(antwort|answer|l(ö|oe)sung)\s*:\s*/i, ''),
        qImg: await image(qPic),
        aImg: await image(aPic)
      };
  }

  if (!games.length)
    notes.push(
      'Kein Spielbrett gefunden: Auf keiner Folie verlinken Punktefelder (100, 200 …) auf andere Folien. Die Folientexte sind der Reihe nach als Fragen eingetragen, Antwort = die Folie danach.'
    );
  const skipped = [
    ...new Set(
      slides.flatMap(s =>
        s.items
          .filter(it => it.kind === 'pic' && it.media && !readable(it.media))
          .map(it => it.media.split('.').pop().toLowerCase())
      )
    )
  ];
  if (skipped.length)
    notes.push(
      `Bilder im Format ${skipped.join(', ')} kann ein Browser nicht anzeigen und fehlen deshalb. In PowerPoint: Bild anklicken → „Als Grafik speichern“ als PNG, wieder einfügen.`
    );
  const external = slides.reduce((n, s) => n + s.items.filter(it => it.external).length, 0);
  if (external)
    notes.push(
      `${external} Bild(er) sind nur verknüpft statt eingebettet (liegen woanders auf dem PC) und fehlen deshalb.`
    );
  if (zip.names.some(n => /^ppt\/media\/.*\.(mp4|m4v|mov|wmv|avi|mp3|m4a|wav|wma)$/i.test(n)))
    notes.push('Videos und Töne aus der Präsentation werden nicht übernommen.');
  // Fallback: no board found, so slides in pairs (question, answer) fill a 5-wide board in order
  if (!games.length) {
    const content = slides.filter(s => s.items.some(it => it.text || it.kind === 'pic')).slice(1);
    const pairs = [];
    for (let i = 0; i + 1 < content.length && pairs.length < 50; i += 2) pairs.push([content[i], content[i + 1]]);
    if (pairs.length) {
      const rows = Math.min(10, Math.ceil(pairs.length / 5)),
        categories = [];
      for (let c = 0; c < Math.ceil(pairs.length / rows); c++) {
        const clues = [];
        for (let r = 0; r < rows; r++) {
          const p = pairs[c * rows + r];
          clues.push(
            p
              ? {
                  value: (r + 1) * 100,
                  q: textOf(p[0].items, () => false),
                  a: textOf(p[1].items, () => false),
                  dd: false,
                  qImg: await image(pics(p[0].items)),
                  aImg: await image(pics(p[1].items, pics(p[0].items)))
                }
              : { value: (r + 1) * 100, q: '', a: '', dd: false }
          );
        }
        categories.push({ name: `Kategorie ${c + 1}`, clues });
      }
      games.push({
        title: textOf(slides[0]?.items || [], () => false).split('\n')[0] || 'Jeopardy',
        categories,
        final: null
      });
    }
  }
  return { games, slides: slides.length, notes };
}
