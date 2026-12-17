// @ts-check
// Taler-Shop: what can be bought, used by the shop page, the profile and the votes helper alike.
// The shop has its own balance: every Taler earned by taking part (games, Guckplan votes, Troddl, Club, Awards),
// over all seasons, minus what was bought. Börse trading is not part of it, and buying takes nothing from the Börse.
export const ITEMS = [
  { id: 'frame-gold', kind: 'frame', name: 'Gold', price: 400, text: 'Ein Rahmen wie die Tarotkarte, für Angeber' },
  { id: 'frame-neon', kind: 'frame', name: 'Neon', price: 400, text: 'Leuchtet wie ein Cyberpunk-Opening' },
  { id: 'frame-sakura', kind: 'frame', name: 'Sakura', price: 400, text: 'Rosa Blütenstreifen' },
  { id: 'frame-midnight', kind: 'frame', name: 'Midnight', price: 400, text: 'Tiefes Blau mit Sternen' },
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
  }
];
export const TITLE_MAX = 24;
export const itemOf = id => ITEMS.find(i => i.id === id) || null;
// a custom title: one line, no markup, at most TITLE_MAX characters (null when not allowed)
export function cleanTitle(text) {
  const t = String(text ?? '')
    .replace(/\s+/g, ' ')
    .trim();
  return t && [...t].length <= TITLE_MAX && !/[<>]/.test(t) ? t : null;
}
// what a person wears, only from what they own: { frame, title, gradient }
export function wearing(owned = [], wish = {}) {
  const has = id => owned.includes(id);
  const frame = itemOf(wish.frame)?.kind === 'frame' && has(wish.frame) ? wish.frame : null;
  const title = has('title') ? cleanTitle(wish.title) : null;
  return { frame, title, gradient: has('gradient') && !!wish.gradient };
}
