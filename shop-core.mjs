// @ts-check
// Taler-Shop: what can be bought, used by the shop page, the profile and the votes helper alike.
// The shop has its own balance: every Taler earned by taking part (games, Guckplan votes, Troddl, Club, Awards),
// over all seasons, plus the Tresor (Börse money left over from closed seasons), minus what was bought. Buying takes
// nothing from the running Börse season or the Gesamtwertung.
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
  { id: 'sticker-truck', kind: 'sticker', name: 'Isekai-Truck', price: 300, text: 'Nächster Halt: andere Welt' },
  // vault: only for Tresor money (what is left of a closed Börse season), not for earned Taler
  {
    id: 'frame-vault',
    kind: 'frame',
    vault: true,
    name: 'Tresortür',
    price: 2500,
    text: 'Gebürsteter Stahl, fest vernietet'
  },
  {
    id: 'frame-diamond',
    kind: 'frame',
    vault: true,
    name: 'Diamant',
    price: 5000,
    text: 'Geschliffen, funkelt rund um die Karte'
  },
  { id: 'bg-vault', kind: 'bg', vault: true, name: 'Schatzkammer', price: 3000, text: 'Münzen bis zur Decke' },
  {
    id: 'name-diamond',
    kind: 'name',
    vault: true,
    name: 'Diamantschliff',
    price: 3000,
    text: 'Dein Name, eiskalt geschliffen'
  },
  {
    id: 'sticker-safe',
    kind: 'sticker',
    vault: true,
    name: 'Tresor',
    price: 1000,
    text: 'Die Kombination bleibt geheim'
  },
  { id: 'sticker-bars', kind: 'sticker', vault: true, name: 'Goldbarren', price: 1500, text: 'Rechtzeitig verkauft' },
  {
    id: 'sticker-muesli',
    kind: 'sticker',
    vault: true,
    name: 'Tresor mit Milch',
    price: 1000,
    text: '3 Uhr morgens, nur du und das Licht vom Kühlschrank'
  },
  // not worn: Jeopardy plays the owner's short sound file when they buzz first (shop-sound.mjs)
  {
    id: 'buzzer',
    kind: 'buzzer',
    name: 'Eigener Buzzer-Ton',
    price: 500,
    text: 'Buzzerst du bei Jeopardy zuerst, hören alle deinen Ton'
  }
];
// paid each time: a day of the bot's status, and the words on a grave in the Museum's Anime-Friedhof
export const RENT = { price: 300, max: 60, days: 14 };
export const EPITAPH = { price: 200, max: 120 };
export const GIFT_MESSAGE_MAX = 80;
// "Amtliches Schreiben": a stiff letter to somebody, around the sender's own reason. The person accepts it or objects;
// then the first member who is neither sender nor recipient decides.
export const LETTER = { price: 50, max: 80 };
export const LETTERS = [
  {
    id: 'mahnung',
    name: 'Mahnung',
    intro: 'Trotz mehrfacher Hinweise durch vorwurfsvolles Schweigen wurde Folgendes festgestellt:',
    end: 'Wir bitten um Erledigung bis gestern.'
  },
  {
    id: 'spoiler',
    name: 'Verwarnung wegen Spoilergefahr',
    intro: 'Zeugen berichten übereinstimmend:',
    end: 'Das Wort „übrigens“ ist Ihnen bis auf Weiteres untersagt.'
  },
  {
    id: 'lob',
    name: 'Belobigung',
    intro: 'Mit Verwunderung nimmt das Amt zur Kenntnis:',
    end: 'Es handelt sich hoffentlich um einen Einzelfall.'
  },
  {
    id: 'geschmack',
    name: 'Bescheid über mangelnden Geschmack',
    intro: 'Nach Durchsicht Ihrer Bewertungen steht fest:',
    end: 'Eine Nachprüfung ist möglich, aber peinlich.'
  },
  {
    id: 'vorladung',
    name: 'Vorladung',
    intro: 'Sie werden gebeten, sich zu folgendem Vorwurf zu äußern:',
    end: 'Erscheinen Sie pünktlich. Popcorn wird gestellt, aber nicht geteilt.'
  },
  {
    id: 'vermisst',
    name: 'Vermisstenanzeige',
    intro: 'Seit dem letzten Guckabend fehlt jede Spur. Zuletzt wurde beobachtet:',
    end: 'Sachdienliche Hinweise nimmt jede Couch entgegen.'
  }
];
// one item of each of these kinds is worn at a time, saved under the kind's name; the own title is a text of its own
export const SLOTS = ['frame', 'name', 'bg', 'sticker'];
export const TITLE_MAX = 24;
export const itemOf = id => ITEMS.find(i => i.id === id) || null;
// one line, no markup, at most max characters (null when not allowed)
export function cleanLine(text, max) {
  const t = String(text ?? '')
    .replace(/\s+/g, ' ')
    .trim();
  return t && [...t].length <= max && !/[<>]/.test(t) ? t : null;
}
export const cleanTitle = text => cleanLine(text, TITLE_MAX);
// a saying for the bot's status: also no links and no @everyone, as with /spruch
export function cleanSaying(text) {
  const t = cleanLine(text, RENT.max);
  return t &&
    !/https?:|www\.|discord\.gg|\]\(|[a-z0-9-]+\.(com|net|org|de|gg|io|ly|me|xyz|ru|co)\b|@(everyone|here)/i.test(t)
    ? t
    : null;
}
// the days that can be rented, as "YYYY-MM-DD": from tomorrow on (the bot reads them once an hour)
export const rentDays = today =>
  Array.from({ length: RENT.days }, (_, i) =>
    new Date(Date.parse(today + 'T12:00:00Z') + (i + 1) * 86400000).toISOString().slice(0, 10)
  );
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
