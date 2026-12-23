// @ts-check
// Taler-Shop: what can be bought, used by the shop page, the profile and the votes helper alike.
// The shop has its own balance: every Taler earned by taking part (games, Guckplan votes, Troddl, Club, Awards),
// over all seasons, minus what was bought. Börse trading is not part of it, and buying takes nothing from the Börse.
export const ITEMS = [
  { id: 'frame-gold', kind: 'frame', name: 'Gold', price: 400, text: 'Ein Rahmen wie die Tarotkarte, für Angeber' },
  { id: 'frame-neon', kind: 'frame', name: 'Neon', price: 400, text: 'Leuchtet wie ein Cyberpunk-Opening' },
  { id: 'frame-sakura', kind: 'frame', name: 'Sakura', price: 400, text: 'Rosa Blütenstreifen' },
  { id: 'frame-midnight', kind: 'frame', name: 'Midnight', price: 400, text: 'Tiefes Blau mit Sternen' },
  { id: 'frame-manga', kind: 'frame', name: 'Manga', price: 400, text: 'Schwarz-weiß mit Rasterpunkten' },
  { id: 'frame-forest', kind: 'frame', name: 'Geisterwald', price: 400, text: 'Dichtes Laub, irgendwo raschelt es' },
  { id: 'frame-arcade', kind: 'frame', name: 'Arcade', price: 400, text: 'Pixelkaros aus der Spielhalle' },
  { id: 'frame-flame', kind: 'frame', name: 'Finale Form', price: 2000, text: 'Lodert und kreist um die ganze Karte' },
  {
    id: 'title',
    kind: 'title',
    name: 'Eigener Titel',
    price: 1000,
    text: 'Dein Banner unter dem Namen, frei getextet (bis 24 Zeichen)'
  },
  {
    id: 'gradient',
    kind: 'name',
    name: 'Name im Farbverlauf',
    price: 1500,
    text: 'Dein Name glänzt im Verlauf statt einfarbig'
  },
  { id: 'name-manga', kind: 'name', name: 'Manga-Schrift', price: 800, text: 'Dicke Kontur wie auf dem Cover' },
  { id: 'name-neon', kind: 'name', name: 'Leuchtreklame', price: 1000, text: 'Pinkes Neonlicht aus Akihabara' },
  { id: 'name-gold', kind: 'name', name: 'Goldprägung', price: 2000, text: 'Glänzt wie ein Award' },
  { id: 'bg-speed', kind: 'bg', name: 'Speedlines', price: 600, text: 'Volle Fahrt voraus' },
  { id: 'bg-waves', kind: 'bg', name: 'Seigaiha', price: 600, text: 'Das klassische Wellenmuster' },
  { id: 'bg-stars', kind: 'bg', name: 'Sternennacht', price: 800, text: 'Tiefer Himmel, viele Sterne' },
  { id: 'bg-sunset', kind: 'bg', name: 'Letzte Folge', price: 1000, text: 'Sonnenuntergang wie im Abspann' },
  // the pictures: shop-stickers.svg#<id>
  { id: 'sticker-onigiri', kind: 'sticker', name: 'Onigiri', price: 150, text: 'Kein Jelly-Donut' },
  { id: 'sticker-cat', kind: 'sticker', name: 'Schwarze Katze', price: 150, text: 'Sagt nichts, urteilt aber' },
  { id: 'sticker-ramen', kind: 'sticker', name: 'Ramen', price: 150, text: 'Für lange Abende' },
  { id: 'sticker-truck', kind: 'sticker', name: 'Isekai-Truck', price: 300, text: 'Nächster Halt: andere Welt' }
];
// one item of each of these kinds is worn at a time, saved under the kind's name; the own title is a text of its own
export const SLOTS = ['frame', 'name', 'bg', 'sticker'];
export const TITLE_MAX = 24;
export const itemOf = id => ITEMS.find(i => i.id === id) || null;
// a custom title: one line, no markup, at most TITLE_MAX characters (null when not allowed)
export function cleanTitle(text) {
  const t = String(text ?? '')
    .replace(/\s+/g, ' ')
    .trim();
  return t && [...t].length <= TITLE_MAX && !/[<>]/.test(t) ? t : null;
}
// the worn item of a kind. Before there were more name styles, the gradient was saved as { gradient: true }
export function wornItem(worn, kind) {
  const id = kind === 'name' && worn?.name === undefined && worn?.gradient ? 'gradient' : worn?.[kind];
  return itemOf(id)?.kind === kind ? id : null;
}
// what a person wears, only from what they own: { frame, name, bg, sticker, title }
export function wearing(owned = [], wish = {}) {
  const out = { title: owned.includes('title') ? cleanTitle(wish.title) : null };
  for (const kind of SLOTS) {
    const id = wornItem(wish, kind);
    out[kind] = id && owned.includes(id) ? id : null;
  }
  return out;
}
