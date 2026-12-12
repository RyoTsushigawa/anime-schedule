// Münzwurf (coin.html): the endings. After 9 heads in a row, a heads on the 10th flip draws one of the
// endings that count in this season (weight = how likely). Each ending pays its Taler once per season
// (game-rewards.mjs, checked again by the votes helper). New endings: add to SEASONAL with the season they
// belong to ('Winter' = January to March, 'Frühling', 'Sommer', 'Herbst').
export const ENDINGS = [
 { id: 'isekai', name: 'Isekai', weight: 20, taler: 10, text: 'Truck-kun erwischt die Münze. Sie wird in einer anderen Welt wiedergeboren: New Game Plus, die Hälfte deiner Verbesserungen kommt mit.' },
 { id: 'sakura', name: 'Kirschblüten', weight: 15, taler: 10, text: 'Die Münze zerfällt in einem Blütenregen. Im nächsten Leben ist sie pink.' },
 { id: 'whale', name: 'Maskottchen', weight: 15, taler: 10, text: 'Der Wal schnappt sich die Münze und schwimmt davon. Ab jetzt ist er auf der Kopf-Seite.' },
 { id: 'dream', name: 'Alles nur ein Traum', weight: 15, taler: 10, text: 'Plot-Twist: Es war alles nur ein Traum. Oder doch nicht?' },
 { id: 'cancelled', name: 'Abgesetzt', weight: 10, taler: 10, text: 'Die Staffel wird abgesetzt. Die Fans protestieren: Staffel 2 startet mit +5 % Kopf-Chance.' },
 { id: 'rival', name: 'Rivale', weight: 10, taler: 15, text: '„Hmpf! Die gehört jetzt mir. N-nicht dass ich sie unbedingt wollte!“ Der Rivale spornt dich an: Doppelter Wert +1.' },
 { id: 'heads', name: '10× Kopf', weight: 10, taler: 35, text: 'Es klappt wirklich: zehnmal Kopf. Die Münze glänzt jetzt legendär.' },
];
export const SEASONAL = [
 { id: 'kotatsu', season: 'Winter', name: 'Kotatsu', weight: 10, taler: 15, text: 'Die Münze rollt unter den Kotatsu. Dort ist es zu gemütlich, um sie zu suchen.' },
 { id: 'hanami', season: 'Frühling', name: 'Hanami', weight: 10, taler: 15, text: 'Beim Hanami-Picknick landet die Münze im Bento. Guten Appetit.' },
 { id: 'beach', season: 'Sommer', name: 'Strandfolge', weight: 10, taler: 15, text: 'Pflicht-Strandfolge: Die Münze wird im Sand vergraben und nie wieder gesehen.' },
 { id: 'festival', season: 'Herbst', name: 'Kulturfest', weight: 10, taler: 15, text: 'Beim Kulturfest gewinnt die Münze den Kostümwettbewerb und geht auf Tour.' },
];
const SEASONS = ['Winter', 'Winter', 'Winter', 'Frühling', 'Frühling', 'Frühling', 'Sommer', 'Sommer', 'Sommer', 'Herbst', 'Herbst', 'Herbst'];
// day: "YYYY-MM-DD" (German time)
export const coinSeason = day => SEASONS[Number(String(day).slice(5, 7)) - 1];
export const endingsFor = day => [...ENDINGS, ...SEASONAL.filter(e => e.season === coinSeason(day))];
export function drawEnding(day, random = Math.random()) {
 const list = endingsFor(day), total = list.reduce((n, e) => n + e.weight, 0);
 let at = random * total;
 return list.find(e => (at -= e.weight) < 0) || list[list.length - 1];
}
// Taler for an ending on that day; null when it doesn't exist or isn't in that day's season
export const coinTaler = (ending, day) => endingsFor(day).find(e => e.id === ending)?.taler ?? null;
