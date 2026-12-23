// @ts-check
// A line under a daily game's result. share: 0 (nothing right) to 1 (all right). The same all day, so it doesn't change
// when the page is opened again.
import { hashSeed } from './cover-core.mjs';

const LINES = [
  [
    'Null. Auch das muss man erst mal schaffen.',
    'Statistisch wäre Raten besser gewesen.',
    'Das war Folge 1. Der Power-up kommt noch.',
    'Selbst der Comic-Relief schaut besorgt.'
  ],
  [
    'Nebenrolle mit Potenzial.',
    'Da fehlt noch eine Trainingsmontage.',
    'Knapp am Titelbild vorbei, eher bei den Credits.',
    'Dein Rivale lächelt überlegen.'
  ],
  [
    'Solide. Ein klassisches Mid-Season-Ergebnis.',
    'Gut genug für eine zweite Season.',
    'Der Mentor nickt kaum merklich.',
    'Halb gewusst, halb Protagonistenglück.'
  ],
  [
    'Fast perfekt. Der Cliffhanger sitzt.',
    'Das war stark. Die Musik wechselt schon.',
    'Nur ein Filler hat dich aufgehalten.',
    'Finale Form, fast fertig verwandelt.'
  ],
  [
    'Perfekt. Hier läuft jetzt dein Opening.',
    'Makellos. Der Endboss gibt freiwillig auf.',
    'Alles richtig. Bist du etwa aus der Zukunft?',
    'Volltreffer. Bitte jetzt dramatisch vom Dach schauen.'
  ]
];
export function verdict(share, key) {
  const tier = share <= 0 ? 0 : share >= 1 ? 4 : share < 0.45 ? 1 : share < 0.75 ? 2 : 3;
  return LINES[tier][hashSeed(key) % LINES[tier].length];
}
// writes it right below an element of the result
export function showVerdict(after, share, key) {
  const next = after.nextElementSibling;
  const line = next?.matches('.game-verdict')
    ? next
    : Object.assign(after.ownerDocument.createElement('p'), { className: 'game-verdict' });
  line.textContent = verdict(share, key);
  if (line !== next) after.after(line);
}
