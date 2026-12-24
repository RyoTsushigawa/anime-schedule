// @ts-check
// The useless photos of the ready Jeopardy boards: a cover as a rejected passport picture, with a thumb over it, in a speed
// trap, in a frozen video call, as a witness's drawing or as an X-ray. Drawn in the browser, no files.
const W = 800,
  H = 600;

// the cover, without the copy the browser may hold from elsewhere: that one can't be drawn (see tierCover in tierlist.js)
const load = src =>
  new Promise(done => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => done(img);
    img.onerror = () => done(null);
    img.src = src.startsWith('data:') ? src : src + (src.includes('?') ? '&' : '?') + 'cors';
  });

// how much of the cover's width is left in each row; the drawing and the X-ray in the last two are hard enough as they are
const PART = [0.95, 0.85, 0.72, 0.6, 0.9, 0.62];

// a part of the cover in a box
function part(x, img, row, [left, top, w, h]) {
  const r = Math.min(row, PART.length - 1);
  let sw = img.width * PART[r],
    sh = (sw * h) / w;
  if (sh > img.height) [sw, sh] = [(img.height * w) / h, img.height];
  const y = Math.min(img.height - sh, Math.max(0, img.height * (0.36 + r * 0.04) - sh / 2));
  x.drawImage(img, (img.width - sw) / 2, y, sw, sh, left, top, w, h);
}
const fill = (x, color, ...box) => {
  x.fillStyle = color;
  // @ts-ignore: four numbers
  x.fillRect(...box);
};
const write = (x, text, left, top, size, color, font = 'system-ui, sans-serif', weight = 600) => {
  x.font = `${weight} ${size}px ${font}`;
  x.fillStyle = color;
  x.fillText(text, left, top);
};
// every pixel through a function: grey value and place → [r, g, b]
function pixels(x, box, change) {
  const [left, top, w, h] = box,
    data = x.getImageData(left, top, w, h),
    d = data.data;
  for (let i = 0, n = 0; i < d.length; i += 4, n++)
    [d[i], d[i + 1], d[i + 2]] = change(0.3 * d[i] + 0.59 * d[i + 1] + 0.11 * d[i + 2], n);
  x.putImageData(data, left, top);
}
const noise = n => {
  const v = Math.sin(n * 12.9898) * 43758.5453;
  return v - Math.floor(v);
};

const KINDS = {
  pass(x, img, row) {
    fill(x, '#dfe3dc', 0, 0, W, H);
    for (let i = 0; i < 40; i++) fill(x, i % 2 ? '#d5dbd2' : '#e4e8e1', 0, i * 15, W, 7);
    write(x, 'AUSWEIS', 40, 70, 40, '#3d4a44');
    write(x, 'Lichtbild nach Muster 3b', W - 330, 66, 22, '#5e6a64');
    part(x, img, row, [40, 100, 350, 450]);
    const lines = [
      ['Name', 'siehe Frage'],
      ['Beruf', 'Hauptfigur (vermutlich)'],
      ['Größe', 'ausreichend'],
      ['Haarfarbe', 'unrealistisch'],
      ['Besondere Merkmale', 'hat eine Vorgeschichte']
    ];
    lines.forEach(([a, b], i) => {
      write(x, a, 425, 135 + i * 84, 20, '#5e6a64');
      write(x, b, 425, 166 + i * 84, 27, '#26302b');
    });
    x.save();
    x.translate(214, 420);
    x.rotate(-0.2);
    x.strokeStyle = '#b3261e';
    x.lineWidth = 9;
    x.strokeRect(-176, -46, 352, 82);
    x.textAlign = 'center';
    write(x, 'ABGELEHNT', 0, 17, 52, '#b3261e', 'system-ui, sans-serif', 800);
    x.restore();
  },
  polaroid(x, img, row) {
    fill(x, '#6f6454', 0, 0, W, H);
    x.save();
    x.translate(W / 2, H / 2);
    x.rotate(-0.04);
    x.shadowColor = 'rgba(0,0,0,.45)';
    x.shadowBlur = 26;
    fill(x, '#f4f1e8', -330, -275, 660, 550);
    x.shadowBlur = 0;
    x.beginPath();
    x.rect(-300, -245, 600, 430);
    x.clip();
    part(x, img, row, [-300, -245, 600, 430]);
    fill(x, 'rgba(255,190,90,.16)', -300, -245, 600, 430);
    // the thumb, from the lower right, right across the face
    x.translate(300, 200);
    x.rotate(-0.95);
    const skin = x.createLinearGradient(-110, 0, 110, 0);
    skin.addColorStop(0, '#b97f64');
    skin.addColorStop(0.5, '#e7b195');
    skin.addColorStop(1, '#c08a6d');
    x.filter = 'blur(5px)';
    x.fillStyle = skin;
    x.beginPath();
    x.roundRect(-105, -400, 210, 700, 105);
    x.fill();
    x.fillStyle = 'rgba(250,222,208,.75)';
    x.beginPath();
    x.roundRect(-62, -382, 124, 135, 58);
    x.fill();
    x.restore();
    x.save();
    x.translate(W / 2, H / 2);
    x.rotate(-0.04);
    x.textAlign = 'center';
    write(
      x,
      'Schönste Erinnerung!!',
      0,
      238,
      36,
      '#34416b',
      '"Segoe Print", "Comic Sans MS", "Bradley Hand", cursive',
      400
    );
    x.restore();
  },
  radar(x, img, row) {
    x.filter = 'blur(3px)';
    part(x, img, row, [0, 0, W, H]);
    x.filter = 'none';
    pixels(x, [0, 0, W, H], (g, n) => {
      const v = g * 0.82 + (noise(n) - 0.5) * 70;
      return [v, v, v];
    });
    fill(x, '#0c0c0c', 0, 0, W, 58);
    write(x, 'ERLAUBT 30   GEMESSEN 187 km/h', 24, 40, 28, '#f2f2f2', 'ui-monospace, monospace');
    fill(x, '#0c0c0c', 0, H - 50, W, 50);
    write(x, 'MESSSTELLE 07   FAHRER ERKENNBAR: JA', 24, H - 16, 24, '#f2f2f2', 'ui-monospace, monospace');
    x.strokeStyle = '#f2f2f2';
    x.lineWidth = 3;
    x.strokeRect(W / 2 - 130, H / 2 - 120, 260, 240);
  },
  call(x, img, row) {
    // frozen: only a few big blocks came through
    const small = document.createElement('canvas'),
      wide = Math.max(20, 46 - row * 6);
    small.width = wide;
    small.height = Math.round((wide * H) / W);
    const s = /** @type {CanvasRenderingContext2D} */ (small.getContext('2d'));
    part(s, img, row, [0, 0, small.width, small.height]);
    x.imageSmoothingEnabled = false;
    x.drawImage(small, 0, 0, W, H);
    fill(x, 'rgba(12,13,16,.72)', 0, H - 74, W, 74);
    write(x, 'Verbindung instabil', 28, H - 28, 28, '#f0f0f0');
    x.textAlign = 'right';
    write(x, '„Hört ihr mich?“', W - 28, H - 28, 28, '#f0f0f0');
    x.textAlign = 'left';
  },
  sketch(x, img, row) {
    // a pencil drawing: the picture over its own blurred negative
    part(x, img, row, [0, 0, W, H]);
    pixels(x, [0, 0, W, H], g => [g, g, g]);
    const soft = document.createElement('canvas');
    soft.width = W;
    soft.height = H;
    const s = /** @type {CanvasRenderingContext2D} */ (soft.getContext('2d'));
    s.filter = 'invert(1) blur(7px)';
    s.drawImage(x.canvas, 0, 0);
    x.globalCompositeOperation = 'color-dodge';
    x.drawImage(soft, 0, 0);
    x.globalCompositeOperation = 'source-over';
    // the witness didn't see that much
    pixels(x, [0, 0, W, H], (g, n) => {
      const v = Math.min(1, g / 255) ** 2.6,
        paper = 1 - noise(n) * 0.05;
      return [(46 + 196 * v) * paper, (46 + 191 * v) * paper, (52 + 172 * v) * paper];
    });
    fill(x, '#efe9da', 0, 0, W, 66);
    fill(x, '#efe9da', 0, H - 60, W, 60);
    write(x, 'PHANTOMBILD', 24, 48, 32, '#33333a');
    write(x, 'Zeuge ist sich „relativ sicher“', 24, H - 24, 26, '#33333a');
  },
  xray(x, img, row) {
    x.filter = 'blur(2px) contrast(1.2)';
    part(x, img, row, [0, 0, W, H]);
    x.filter = 'none';
    pixels(x, [0, 0, W, H], g => {
      const v = (255 - g) / 255;
      return [12 + v * 205, 24 + v * 221, 44 + v * 211];
    });
    fill(x, '#0c182c', W - 84, 0, 84, 84);
    fill(x, '#0c182c', 0, H - 58, W, 58);
    write(x, 'R', W - 62, 62, 52, '#eaf6ff');
    write(x, 'Aufnahme 1 von 1, bitte nicht lächeln', 24, H - 26, 24, '#eaf6ff', 'ui-monospace, monospace');
  }
};

// → the photo as a data: link, '' when the cover can't be loaded or drawn
export async function photo(kind, src, row) {
  const img = await load(src);
  if (!img) return '';
  try {
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    KINDS[kind](c.getContext('2d', { willReadFrequently: true }), img, row);
    return c.toDataURL('image/jpeg', 0.82);
  } catch {
    return '';
  }
}
