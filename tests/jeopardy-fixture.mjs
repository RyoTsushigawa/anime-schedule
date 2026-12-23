// Builds small .pptx files the way Jeopardy decks are made in PowerPoint, for the import tests.
// slides: [{ shapes: [{ text, x, y, w, h, link: slideNumber | 'next', animated, pic: true }], table: [[{ text, link }]] }]
import { deflateRawSync } from 'node:zlib';

const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc32 = buf => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };

export function zip(files) {
  const enc = new TextEncoder(), locals = [], centrals = [];
  let offset = 0;
  for (const [name, content] of Object.entries(files)) {
    const data = typeof content === 'string' ? enc.encode(content) : content, nameBytes = enc.encode(name);
    const packed = deflateRawSync(data), crc = crc32(data);
    const local = Buffer.alloc(30); local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(8, 8);
    local.writeUInt32LE(crc, 14); local.writeUInt32LE(packed.length, 18); local.writeUInt32LE(data.length, 22); local.writeUInt16LE(nameBytes.length, 26);
    const central = Buffer.alloc(46); central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(20, 4); central.writeUInt16LE(20, 6); central.writeUInt16LE(8, 10);
    central.writeUInt32LE(crc, 16); central.writeUInt32LE(packed.length, 20); central.writeUInt32LE(data.length, 24); central.writeUInt16LE(nameBytes.length, 28); central.writeUInt32LE(offset, 42);
    locals.push(local, nameBytes, packed); centrals.push(central, nameBytes);
    offset += 30 + nameBytes.length + packed.length;
  }
  const cd = Buffer.concat(centrals), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(centrals.length / 2, 8); end.writeUInt16LE(centrals.length / 2, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16);
  return new Uint8Array(Buffer.concat([...locals, cd, end]));
}

const NS = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"';
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const E = 914400 / 4; // quarter inch

// A 1×1 PNG
export const PNG = Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64'));

export function pptx(slides) {
  const files = {
    '[Content_Types].xml': '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>',
    'ppt/presentation.xml': `<?xml version="1.0"?><p:presentation ${NS}><p:sldIdLst>${slides.map((_, i) => `<p:sldId id="${256 + i}" r:id="rId${i + 1}"/>`).join('')}</p:sldIdLst><p:sldSz cx="12192000" cy="6858000"/></p:presentation>`,
    'ppt/_rels/presentation.xml.rels': `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${slides.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide${i + 1}.xml"/>`).join('')}</Relationships>`,
  };
  slides.forEach((slide, si) => {
    const rels = [], animated = [];
    let id = 2, media = 0;
    const link = target => {
      if (target === 'next') return '<a:hlinkClick r:id="" action="ppaction://hlinkshowjump?jump=nextslide"/>';
      const rid = `rId${rels.length + 10}`;
      rels.push(`<Relationship Id="${rid}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slide${target}.xml"/>`);
      return `<a:hlinkClick r:id="${rid}" action="ppaction://hlinksldjump"/>`;
    };
    const shapes = (slide.shapes || []).map(s => {
      const sid = id++;
      if (s.animated) animated.push(sid);
      const xfrm = `<a:xfrm><a:off x="${(s.x ?? 0) * E}" y="${(s.y ?? 0) * E}"/><a:ext cx="${(s.w ?? 8) * E}" cy="${(s.h ?? 4) * E}"/></a:xfrm>`;
      if (s.pic) {
        // s.pic: true or a file name (the same name on several slides = one picture used again); s.fill: a shape filled
        // with the picture; s.alt: wrapped in mc:AlternateContent; s.crop: PowerPoint's crop [l, t, r, b] in percent
        const rid = `rId${rels.length + 10}`, name = typeof s.pic === 'string' ? s.pic : `image${si + 1}_${++media}.png`;
        rels.push(`<Relationship Id="${rid}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/${name}"/>`);
        files[`ppt/media/${name}`] = name.endsWith('.svg') ? '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>' : PNG;
        const crop = s.crop ? `<a:srcRect l="${s.crop[0] * 1000}" t="${s.crop[1] * 1000}" r="${s.crop[2] * 1000}" b="${s.crop[3] * 1000}"/>` : '';
        const fill = `<a:blip r:embed="${rid}"/>${crop}<a:stretch><a:fillRect/></a:stretch>`;
        const xml = s.fill
          ? `<p:sp><p:nvSpPr><p:cNvPr id="${sid}" name="Form ${sid}"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>${xfrm}<a:blipFill>${fill}</a:blipFill></p:spPr></p:sp>`
          : `<p:pic><p:nvPicPr><p:cNvPr id="${sid}" name="Bild ${sid}"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr><p:blipFill>${fill}</p:blipFill><p:spPr>${xfrm}</p:spPr></p:pic>`;
        return s.alt ? `<mc:AlternateContent xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006"><mc:Choice Requires="a14">${xml}</mc:Choice><mc:Fallback>${xml}</mc:Fallback></mc:AlternateContent>` : xml;
      }
      const click = s.link != null ? link(s.link) : '';
      const ph = s.title ? '<p:ph type="title"/>' : '';
      const paras = String(s.text).split('\n').map(line => `<a:p><a:r>${s.color ? `<a:rPr><a:solidFill><a:srgbClr val="${s.color}"/></a:solidFill></a:rPr>` : ''}<a:t>${esc(line)}</a:t></a:r></a:p>`).join('');
      return `<p:sp><p:nvSpPr><p:cNvPr id="${sid}" name="Text ${sid}">${click}</p:cNvPr><p:cNvSpPr/><p:nvPr>${ph}</p:nvPr></p:nvSpPr><p:spPr>${xfrm}</p:spPr><p:txBody><a:bodyPr/>${paras}</p:txBody></p:sp>`;
    });
    if (slide.table) {
      const sid = id++, rows = slide.table, cols = rows[0].length;
      shapes.push(`<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="${sid}" name="Tabelle"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr><p:xfrm><a:off x="${E}" y="${E}"/><a:ext cx="${cols * 8 * E}" cy="${rows.length * 3 * E}"/></p:xfrm><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table"><a:tbl><a:tblGrid>${'<a:gridCol w="' + 8 * E + '"/>'.repeat(cols)}</a:tblGrid>`
        + rows.map(row => `<a:tr h="${3 * E}">${row.map(cell => `<a:tc><a:txBody><a:bodyPr/><a:p><a:r><a:rPr>${cell.link != null ? link(cell.link) : ''}</a:rPr><a:t>${esc(cell.text)}</a:t></a:r></a:p></a:txBody></a:tc>`).join('')}</a:tr>`).join('')
        + '</a:tbl></a:graphicData></a:graphic></p:graphicFrame>');
    }
    const timing = animated.length ? `<p:timing><p:tnLst><p:par><p:cTn id="1">${animated.map(a => `<p:childTnLst><p:par><p:cTn><p:childTnLst><p:set><p:cBhvr><p:tgtEl><p:spTgt spid="${a}"/></p:tgtEl></p:cBhvr></p:set></p:childTnLst></p:cTn></p:par></p:childTnLst>`).join('')}</p:cTn></p:par></p:tnLst></p:timing>` : '';
    let bg = '';
    if (slide.bg) {
      const rid = `rId${rels.length + 10}`, name = `bg${si + 1}.png`;
      rels.push(`<Relationship Id="${rid}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/${name}"/>`);
      files[`ppt/media/${name}`] = PNG;
      bg = `<p:bg><p:bgPr><a:blipFill><a:blip r:embed="${rid}"/></a:blipFill></p:bgPr></p:bg>`;
    }
    files[`ppt/slides/slide${si + 1}.xml`] = `<?xml version="1.0"?><p:sld ${NS}><p:cSld>${bg}<p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>${shapes.join('')}</p:spTree></p:cSld>${timing}</p:sld>`;
    files[`ppt/slides/_rels/slide${si + 1}.xml.rels`] = `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rels.join('')}</Relationships>`;
  });
  return zip(files);
}

// The usual deck: title, board (2 categories × 2 rows, shapes), each question → answer slide, a click-animated answer, a Daily Double,
// a "back to board" link everywhere, and Final Jeopardy at the end.
export function sampleDeck() {
  const back = { text: 'Zurück', x: 40, y: 24, w: 6, h: 2, link: 2 };
  return pptx([
    { shapes: [{ text: 'Anime-Jeopardy', title: true, x: 4, y: 8, w: 40, h: 6 }] },
    { shapes: [
      { text: 'Anime Jeopardy Night', x: 4, y: 0, w: 40, h: 3 },
      { text: 'Openings', x: 2, y: 4, w: 10, h: 3 }, { text: 'Studios', x: 14, y: 4, w: 10, h: 3 },
      { text: '100', x: 2, y: 8, w: 10, h: 3, link: 3 }, { text: '200', x: 2, y: 12, w: 10, h: 3, link: 5 },
      { text: '100', x: 14, y: 8, w: 10, h: 3, link: 6 }, { text: '200', x: 14, y: 12, w: 10, h: 3, link: 8 },
    ] },
    // 3: question, answer linked
    { shapes: [{ text: 'Openings – 100', x: 2, y: 1, w: 30, h: 2 }, { text: 'Wer singt „Unravel“?', x: 2, y: 6, w: 40, h: 6 }, { text: 'Antwort', x: 30, y: 24, w: 8, h: 2, link: 4 }, back] },
    { shapes: [{ text: 'Antwort:', x: 2, y: 1, w: 10, h: 2 }, { text: 'TK from Ling tosite sigure', x: 2, y: 6, w: 40, h: 6 }, back] },
    // 5: answer appears on click, with a picture as the answer
    { shapes: [{ text: 'Aus welchem Anime ist dieses Opening?', x: 2, y: 2, w: 40, h: 4 }, { text: 'Frieren', x: 2, y: 12, w: 20, h: 4, animated: true }, { pic: true, x: 24, y: 10, w: 16, h: 12, animated: true }, back] },
    // 6: Daily Double slide in front of its question (7), answer on the following slide (8 is the next question, so: none)
    { shapes: [{ text: 'DAILY DOUBLE!', x: 2, y: 6, w: 40, h: 6 }, { text: 'Weiter', x: 30, y: 24, w: 8, h: 2, link: 7 }] },
    { shapes: [{ text: 'Welches Studio animierte „Mob Psycho 100“?', x: 2, y: 4, w: 40, h: 6 }, { text: 'Bones', x: 2, y: 14, w: 20, h: 4, animated: true }, back] },
    // 8: question with a picture, answer on the next slide (no link)
    { shapes: [{ text: 'Studios – 200', x: 2, y: 1, w: 30, h: 2 }, { text: 'Welches Studio hat dieses Logo?', x: 2, y: 4, w: 40, h: 4 }, { pic: true, x: 10, y: 9, w: 20, h: 14 }, back] },
    { shapes: [{ text: 'Kyoto Animation', x: 2, y: 6, w: 40, h: 6 }, back] },
    { shapes: [{ text: 'Final Jeopardy', x: 2, y: 2, w: 40, h: 4 }, { text: 'Seiyuu', x: 2, y: 10, w: 40, h: 4 }] },
    { shapes: [{ text: 'Wer spricht Luffy im Original?', x: 2, y: 6, w: 40, h: 6 }] },
    { shapes: [{ text: 'Mayumi Tanaka', x: 2, y: 6, w: 40, h: 6 }] },
  ]);
}

// The same kind of board as a table (many templates use one)
export function tableDeck() {
  return pptx([
    { table: [[{ text: 'Isekai' }, { text: 'Mecha' }], [{ text: '100', link: 2 }, { text: '100', link: 4 }], [{ text: '200', link: 8 }, { text: '200', link: 6 }]] },
    { shapes: [{ text: 'Frage A', x: 2, y: 4 }, { text: 'Lösung', x: 30, y: 24, w: 8, h: 2, link: 3 }] }, { shapes: [{ text: 'Antwort A', x: 2, y: 4 }] },
    { shapes: [{ text: 'Frage B', x: 2, y: 4 }] }, { shapes: [{ text: 'Antwort B', x: 2, y: 4 }] },
    { shapes: [{ text: 'Frage C', x: 2, y: 4 }] }, { shapes: [{ text: 'Antwort C', x: 2, y: 4 }] },
    { shapes: [{ text: 'Frage D', x: 2, y: 4 }] }, { shapes: [{ text: 'Antwort D', x: 2, y: 4 }] },
  ]);
}

// Pictures the way real decks have them: several on one slide, a shape filled with a picture, wrapped in
// AlternateContent, cropped, an SVG, a background picture, and the same logo on every slide (decoration)
export function pictureDeck() {
  const logo = { pic: 'logo.png', x: 44, y: 0, w: 3, h: 3 };
  const q = (text, ...extra) => ({ shapes: [{ text, x: 2, y: 2, w: 40, h: 4 }, logo, ...extra] });
  return pptx([
    { shapes: [{ text: 'Bilder', x: 2, y: 4, w: 10, h: 3 }, { text: 'Mehr Bilder', x: 14, y: 4, w: 10, h: 3 },
      { text: '100', x: 2, y: 8, w: 10, h: 3, link: 2 }, { text: '200', x: 2, y: 12, w: 10, h: 3, link: 4 },
      { text: '100', x: 14, y: 8, w: 10, h: 3, link: 6 }, { text: '200', x: 14, y: 12, w: 10, h: 3, link: 8 }, logo] },
    q('Zwei Bilder', { pic: true, x: 2, y: 8, w: 16, h: 12 }, { pic: true, x: 22, y: 8, w: 16, h: 12, crop: [10, 0, 10, 0] }),
    q('A1', { pic: true, fill: true, x: 2, y: 8, w: 16, h: 12 }),
    q('Eingeschachtelt', { pic: true, alt: true, x: 2, y: 8, w: 16, h: 12 }),
    q('A2', { pic: 'antwort.svg', x: 2, y: 8, w: 16, h: 12 }),
    { ...q('Hintergrund'), bg: true },
    q('A3'),
    q('Bild wiederholt', { pic: 'same.png', x: 2, y: 8, w: 16, h: 12 }),
    q('A4', { pic: 'same.png', x: 2, y: 8, w: 16, h: 12 }, { pic: 'neu.emf', x: 22, y: 8, w: 16, h: 12 }),
  ]);
}
