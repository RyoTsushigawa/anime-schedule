// The Tarot page (tarot.html) and the Taler-Shop (shop.html): the people and the 22 cards, without the pages.
// (The profile cards that used to show the cards are gone: they listed too much from Cloudflare KV every view.)

export const SHARED_COLUMNS = { MaRyo: ['Ryo', 'Marvin'] };

// people from the Guckplan columns and "Wer ist wer", shared columns split into their people
export function peopleOf(columns, profiles = {}) {
  const set = new Set();
  for (const name of [...columns, ...Object.keys(profiles)]) for (const p of SHARED_COLUMNS[name] || [name]) if (p) set.add(p);
  return [...set].sort((a, b) => a.localeCompare(b, 'de'));
}

// The Major Arcana. value/level/at were for the profile cards (who fits a card, its rank); the Tarot page uses
// id, no, name and reserved.
const share = (a, b) => b > 0 && a != null ? a / b : null;
const finished = a => a?.statuses ? (a.statuses.COMPLETED || 0) + (a.statuses.DROPPED || 0) : 0;
function steadiness(c) {
  const counts = Object.values(c?.perSeason || {});
  if (counts.length < 3) return null;
  const mean = counts.reduce((x, y) => x + y, 0) / counts.length;
  const sd = Math.sqrt(counts.reduce((x, y) => x + (y - mean) ** 2, 0) / counts.length);
  return mean > 0 ? 1 - sd / mean : null;
}
export const TAROT = [
  { id: 'fool', no: 0, name: 'The Fool', why: 'Sagt Ja, wo die anderen Nein sagen.', unit: '„Ja“ gegen die Mehrheit', at: [3, 10, 25, 50, 90],
    value: c => share(c?.contrarian, c?.yes), level: c => c?.contrarian },
  { id: 'magician', no: 1, name: 'The Magician', why: 'Probiert jede erste Folge.', unit: 'Anime zum Ausprobieren', at: [2, 5, 12, 25, 45],
    value: c => share(c?.try, c?.answers), level: c => c?.try },
  // only by choice: the card of the one who founded and runs the plan
  { id: 'emperor', no: 4, name: 'The Emperor', why: 'Hat den Simulcast-Plan gegründet und hält ihn zusammen.', unit: 'Guckplan-Seasons', at: [2, 4, 8, 14, 20],
    reserved: true, level: c => c?.seasons },
  // these three only when chosen on the tarot page (they have no measure of their own)
  { id: 'priestess', no: 2, name: 'The High Priestess', why: 'Sieht, was andere übersehen.', unit: 'Guckplan-Seasons', at: [2, 4, 8, 14, 20], reserved: true, level: c => c?.seasons },
  { id: 'empress', no: 3, name: 'The Empress', why: 'Lässt jede Season aufblühen.', unit: 'Guckplan-Seasons', at: [2, 4, 8, 14, 20], reserved: true, level: c => c?.seasons },
  { id: 'hanged', no: 12, name: 'The Hanged Man', why: 'Sieht jeden Anime aus einem anderen Blickwinkel.', unit: 'Guckplan-Seasons', at: [2, 4, 8, 14, 20], reserved: true, level: c => c?.seasons },
  { id: 'hierophant', no: 5, name: 'The Hierophant', why: 'Seit den meisten Seasons dabei.', unit: 'Guckplan-Seasons', at: [2, 4, 8, 14, 20],
    value: c => c?.seasons, level: c => c?.seasons },
  { id: 'lovers', no: 6, name: 'The Lovers', why: 'Guckt am liebsten gemeinsam.', unit: 'Anime mit mindestens drei anderen', at: [20, 60, 150, 300, 500],
    value: c => share(c?.shared, c?.yes), level: c => c?.shared },
  { id: 'chariot', no: 7, name: 'The Chariot', why: 'Bringt fast alles zu Ende.', unit: 'beendete Anime auf AniList', at: [50, 200, 500, 900, 1400],
    value: (c, a) => share(a?.statuses?.COMPLETED, finished(a)), level: (c, a) => a?.statuses?.COMPLETED },
  { id: 'strength', no: 8, name: 'Strength', why: 'Trägt die schwerste Season.', unit: 'Anime in deiner vollsten Season', at: [6, 10, 15, 22, 30],
    value: c => c ? Math.max(0, ...Object.values(c.perSeason)) : null, level: c => c ? Math.max(0, ...Object.values(c.perSeason)) : null },
  { id: 'hermit', no: 9, name: 'The Hermit', why: 'Geht gern allein auf Reisen.', unit: 'Anime „Allein“', at: [2, 5, 15, 35, 70],
    value: c => share(c?.alone, c?.yes), level: c => c?.alone },
  { id: 'wheel', no: 10, name: 'Wheel of Fortune', why: 'Lässt es oft offen.', unit: '„Vielleicht“', at: [5, 15, 35, 70, 120],
    value: c => share(c?.maybe, c?.answers), level: c => c?.maybe },
  { id: 'justice', no: 11, name: 'Justice', why: 'Entscheidet fast immer wie die Gruppe.', unit: 'Antworten wie die Mehrheit', at: [50, 150, 350, 650, 1000],
    value: c => share(c?.consensus, c?.answers), level: c => c?.consensus },
  { id: 'death', no: 13, name: 'Death', why: 'Bricht ab, was nicht trägt.', unit: 'abgebrochene Anime auf AniList', at: [5, 15, 40, 80, 150],
    value: (c, a) => share(a?.statuses?.DROPPED, finished(a)), level: (c, a) => a?.statuses?.DROPPED },
  { id: 'temperance', no: 14, name: 'Temperance', why: 'Jede Season im gleichen Maß.', unit: 'Guckplan-Seasons', at: [3, 5, 8, 12, 18],
    value: steadiness, level: c => c?.seasons },
  { id: 'devil', no: 15, name: 'The Devil', why: 'Lässt sich vom anderen Anime im Slot verführen.', unit: 'Slots mit einem anderen Anime', at: [1, 3, 8, 15, 25],
    value: c => share(c?.elsewhere, c?.answers), level: c => c?.elsewhere },
  { id: 'tower', no: 16, name: 'The Tower', why: 'Der höchste Stapel im Plan.', unit: '„Ja“ insgesamt', at: [30, 100, 250, 450, 700],
    value: c => c?.yes, level: c => c?.yes },
  { id: 'star', no: 17, name: 'The Star', why: 'Sieht in fast allem etwas Gutes.', unit: 'Anime auf AniList', at: [50, 150, 400, 800, 1500],
    value: (c, a) => a?.meanScore || null, level: (c, a) => a?.count },
  { id: 'moon', no: 18, name: 'The Moon', why: 'Fühlt jede Folge mit: Romance und Drama.', unit: 'Romance- und Drama-Anime auf AniList', at: [100, 250, 450, 700, 1000],
    value: (c, a) => a?.genres && a.count ? ((a.genres.Romance || 0) + (a.genres.Drama || 0)) / a.count : null, level: (c, a) => a?.genres ? (a.genres.Romance || 0) + (a.genres.Drama || 0) : null },
  { id: 'sun', no: 19, name: 'The Sun', why: 'Lebt fürs Wochenende.', unit: 'Anime am Wochenende', at: [10, 30, 80, 150, 250],
    value: c => share(c?.weekend, c?.yes), level: c => c?.weekend },
  { id: 'judgement', no: 20, name: 'Judgement', why: 'Wertet streng.', unit: 'Anime auf AniList', at: [50, 150, 400, 800, 1500],
    value: (c, a) => a?.meanScore ? 100 - a.meanScore : null, level: (c, a) => a?.count },
  { id: 'world', no: 21, name: 'The World', why: 'Zu Hause in anderen Welten.', unit: 'Isekai-Anime auf AniList', at: [5, 15, 40, 80, 150],
    value: (c, a) => share(a?.tags?.Isekai, a?.count), level: (c, a) => a?.tags?.Isekai },
];
// the cards some people hold by choice (and that no one else can get)
export const RESERVED = { Ryo: 'emperor', Marvin: 'moon' };
