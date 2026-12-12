// Münzwurf: an unfair coin. Earn coins with heads streaks, buy upgrades; a heads on the 10th flip of a streak
// ends the run with one of the season's endings (coin-core.mjs), each paid out once per season as Taler.
// Progress stays in this browser; the Taler go through the votes helper (game-rewards.mjs).
import { showGameReward } from './game-rewards.mjs';
import { endingsFor, drawEnding, coinSeason } from './coin-core.mjs';
const GOAL = 10, KEY = 'coinGame';
const UPGRADES = [
  { id: 'chance', name: 'Kopf-Chance +5 %', max: 10, cost: n => 10 * 2 ** n },
  { id: 'value', name: 'Doppelter Wert', max: 6, cost: n => 25 * 3 ** n },
  { id: 'speed', name: 'Schneller werfen', max: 4, cost: n => 15 * 2 ** n },
];
// what an ending changes in the next run
const NEXT = {
  isekai: s => ({ skin: 'isekai', levels: Object.fromEntries(Object.entries(s.levels).map(([k, n]) => [k, Math.floor(n / 2)])) }),
  sakura: () => ({ skin: 'sakura' }),
  whale: () => ({ skin: 'whale' }),
  cancelled: () => ({ bonus: 0.05 }),
  rival: () => ({ levels: { chance: 0, value: 1, speed: 0 } }),
  heads: () => ({ skin: 'legend' }),
};
const berlinDay = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Berlin' }).format(new Date());
const fresh = () => ({ log: [], money: 0, streak: 0, flips: 0, bonus: 0, skin: '', ending: null, levels: { chance: 0, value: 0, speed: 0 } });
const load = () => { try { const v = JSON.parse(localStorage.getItem(KEY)); return { ...fresh(), found: {}, ...v, levels: { ...fresh().levels, ...v?.levels } }; } catch { return { ...fresh(), found: {} }; } };
let s = load();
const $ = id => document.getElementById(id);
const chance = () => Math.min(0.95, 0.3 + 0.05 * s.levels.chance + s.bonus);
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch {} };
const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
const seasonKey = () => coinSeason(berlinDay()) + ' ' + berlinDay().slice(0, 4);
const found = () => s.found[seasonKey()] || [];
let busy = false, angle = 0;
for (let z = -6; z <= 6; z += 1.5) $('coin').insertAdjacentHTML('afterbegin', `<i class="coin-layer" style="transform:translateZ(${z}px)"></i>`);
function draw() {
  document.body.dataset.skin = s.skin || '';
  $('coinPips').innerHTML = Array.from({ length: GOAL }, (_, i) => `<i${i < s.streak ? ' class="on"' : ''}></i>`).join('');
  $('coinStreak').textContent = s.ending ? 'Ende erreicht' : `Serie: ${s.streak} / ${GOAL}`;
  $('coinMoney').textContent = s.money;
  $('coinChance').textContent = Math.round(chance() * 100) + ' %';
  $('coinFlips').textContent = s.flips;
  $('coinFlip').hidden = !!s.ending;
  $('coinFlip').disabled = busy;
  document.querySelector('.coin-hint').hidden = !!s.ending;
  $('coinLog').innerHTML = s.log.map(h => `<li${h ? ' class="h"' : ''}>${h ? 'Kopf' : 'Zahl'}</li>`).join('');
  $('coinShop').innerHTML = UPGRADES.map(u => {
    const n = s.levels[u.id], full = n >= u.max, cost = u.cost(n);
    return `<button type="button" class="pill" data-buy="${u.id}"${full || s.money < cost || s.ending ? ' disabled' : ''}><b>${u.name}</b><em>${full ? 'voll' : cost + ' Münzen'}</em><span class="lv">${Array.from({ length: u.max }, (_, i) => `<i${i < n ? ' class="on"' : ''}></i>`).join('')}</span></button>`;
  }).join('');
  const list = endingsFor(berlinDay()), have = found();
  $('coinBookCount').textContent = `${have.filter(id => list.some(e => e.id === id)).length} / ${list.length}`;
  $('coinBook').innerHTML = list.map(e => have.includes(e.id) ? `<li class="got" title="${e.text}">${e.name}<span>${e.taler} Taler</span></li>` : `<li>???</li>`).join('');
  const end = list.find(e => e.id === s.ending?.id);
  $('coinEnd').hidden = !end;
  if (end) { $('coinEndName').textContent = end.name; $('coinEndText').textContent = end.text; }
}
function pop(text) { const p = $('coinPop'); p.textContent = text; p.classList.remove('show'); void p.offsetWidth; p.classList.add('show'); }
function finish(ending) {
  s.ending = { id: ending.id, day: berlinDay() };
  const key = seasonKey();
  s.found[key] = [...new Set([...(s.found[key] || []), ending.id])];
  const fx = $('coinFx'); fx.className = 'coin-fx ' + ending.id; void fx.offsetWidth; fx.classList.add('go');
  if (ending.id === 'dream') { const keep = [s.money, s.flips]; s.money = s.flips = 0; draw(); setTimeout(() => { [s.money, s.flips] = keep; save(); draw(); }, 1600); }
  reward();
}
function land(heads) {
  s.flips++;
  s.log = [heads ? 1 : 0, ...s.log].slice(0, 14);
  if (heads && s.streak === GOAL - 1) { s.streak = GOAL; busy = false; finish(drawEnding(berlinDay())); save(); draw(); return; }
  if (heads) { s.streak++; const won = s.streak * 2 ** s.levels.value; s.money += won; pop('+' + won); }
  else if (s.streak) { s.streak = 0; const pips = $('coinPips'); pips.classList.remove('lost'); void pips.offsetWidth; pips.classList.add('lost'); }
  busy = false; save(); draw();
}
function flip() {
  if (busy || s.ending) return;
  busy = true; draw();
  const heads = Math.random() < chance();
  // whole turns plus the side it lands on (heads at 0°, tails at 180°)
  const from = angle, to = Math.ceil(angle / 360) * 360 + 1440 + (heads ? 0 : 180);
  angle = to;
  const ms = 900 - 120 * s.levels.speed, coin = $('coin');
  if (still) { coin.style.transform = `rotateX(${to}deg)`; return land(heads); }
  coin.animate([
    { transform: `translateY(0) rotateX(${from}deg) scale(1)` },
    { transform: `translateY(-120px) rotateX(${(from + to) / 2}deg) scale(1.12)`, offset: 0.5 },
    { transform: `translateY(0) rotateX(${to}deg) scale(1)` },
  ], { duration: ms, easing: 'cubic-bezier(.3,.7,.4,1)', fill: 'forwards' }).finished.then(() => land(heads));
  $('coinShadow').animate([{ transform: 'scale(1)', opacity: 1 }, { transform: 'scale(.55)', opacity: .5, offset: .5 }, { transform: 'scale(1)', opacity: 1 }], { duration: ms });
}
// the ending's Taler (once per season; the helper checks too)
function reward() {
  const box = $('coinReward'), end = s.ending;
  if (!end || end.day !== berlinDay()) { box.hidden = true; return; }
  showGameReward(box, 'coin', { day: end.day, level: end.id, ending: end.id });
}
function newRun() {
  const next = { ...fresh(), ...(NEXT[s.ending?.id]?.(s) || {}) };
  s = { ...next, log: [], found: s.found, skin: next.skin || (s.skin === 'legend' ? 'legend' : '') };
  $('coinFx').className = 'coin-fx';
  save(); draw();
}
$('coinFlip').onclick = flip;
$('coinAgain').onclick = newRun;
document.addEventListener('keydown', e => { if (e.key === ' ' && !e.target.closest('button, input, select')) { e.preventDefault(); flip(); } });
$('coinShop').onclick = e => {
  const u = UPGRADES.find(x => x.id === e.target.closest('[data-buy]')?.dataset.buy);
  if (!u || s.levels[u.id] >= u.max || s.money < u.cost(s.levels[u.id])) return;
  s.money -= u.cost(s.levels[u.id]); s.levels[u.id]++; save(); draw();
};
$('coinReset').onclick = () => { if (confirm('Diese Runde abbrechen und neu anfangen? Gefundene Enden bleiben.')) { s = { ...fresh(), found: s.found }; $('coinFx').className = 'coin-fx'; save(); draw(); } };
draw(); reward();
