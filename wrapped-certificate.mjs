// @ts-check
// The Urkunde for a title from Wrapped's Verleihung: drawn in this browser as a PNG, nothing is sent anywhere.
const W = 1600,
  H = 1130,
  INK = '#2b2440',
  GOLD = '#b8862f',
  SERIF = 'Georgia, "Times New Roman", serif';

/** @param {{ title: string, person: string, reason: string, season: string }} award */
export async function certificate({ title, person, reason, season }) {
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = /** @type {CanvasRenderingContext2D} */ (canvas.getContext('2d'));
  ctx.fillStyle = '#fbf5e6';
  ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = GOLD;
  for (const [inset, width] of [
    [36, 10],
    [58, 2]
  ]) {
    ctx.lineWidth = width;
    ctx.strokeRect(inset, inset, W - 2 * inset, H - 2 * inset);
  }
  // one centred line, smaller when it would not fit between the borders
  ctx.textAlign = 'center';
  const line = (text, y, size, color = INK, style = '', x = W / 2, room = 1340) => {
    const font = px => `${style} ${px}px ${SERIF}`;
    ctx.font = font(size);
    ctx.font = font(Math.min(size, (size * room) / ctx.measureText(text).width));
    ctx.fillStyle = color;
    ctx.fillText(text, x, y);
  };
  line('Urkunde', 210, 110, GOLD, 'bold');
  line(season, 275, 34);
  line('Der Titel', 375, 34, INK, 'italic');
  line(title, 495, 104, INK, 'bold');
  line('geht feierlich an', 580, 34, INK, 'italic');
  line(person, 690, 88, GOLD, 'bold');
  line(reason + '.', 775, 36);
  // the site's whale as the seal, unchanged
  const whale = new Image();
  whale.src = 'icon-512.png';
  await whale.decode();
  const r = 95,
    y = 945;
  ctx.save();
  ctx.beginPath();
  ctx.arc(W / 2, y, r, 0, Math.PI * 2);
  ctx.clip();
  ctx.drawImage(whale, W / 2 - r, y - r, 2 * r, 2 * r);
  ctx.restore();
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.arc(W / 2, y, r, 0, Math.PI * 2);
  ctx.stroke();
  for (const [x, above, below] of [
    [
      360,
      new Date().toLocaleDateString('de-DE', { day: 'numeric', month: 'long', year: 'numeric' }),
      'Tag der Verleihung'
    ],
    [W - 360, 'Der Wal', 'Vorsitz der Jury']
  ]) {
    line(above, 955, 36, INK, 'italic', x, 380);
    ctx.fillRect(x - 190, 975, 380, 2);
    line(below, 1012, 26, INK, '', x, 380);
  }
  return new Promise(done => canvas.toBlob(done, 'image/png'));
}
