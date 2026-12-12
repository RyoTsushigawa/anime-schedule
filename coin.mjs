// Münzwurf: an unfair coin; earn coins with heads streaks, buy upgrades, reach 10 heads in a row.
// Progress stays in this browser; 10 heads in a row can be paid out as Taler once a day (game-rewards.mjs).
import { showGameReward } from './game-rewards.mjs';
const berlinDay = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Berlin' }).format(new Date());
const GOAL = 10, KEY = 'coinGame';
const UPGRADES = [
  { id: 'chance', name: 'Kopf-Chance +5 %', max: 10, cost: n => 10 * 2 ** n },
  { id: 'value', name: 'Doppelter Wert', max: 6, cost: n => 25 * 3 ** n },
  { id: 'speed', name: 'Schneller werfen', max: 4, cost: n => 15 * 2 ** n },
];
const fresh = () => ({ log: [], money: 0, streak: 0, flips: 0, done: 0, levels: { chance: 0, value: 0, speed: 0 } });
let s = (() => { try { return { ...fresh(), ...JSON.parse(localStorage.getItem(KEY)) }; } catch { return fresh(); } })();
const $ = id => document.getElementById(id);
const chance = () => 0.2 + 0.05 * s.levels.chance;
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch {} };
const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
let busy = false, angle = 0;
for (let z = -6; z <= 6; z += 1.5) $('coin').insertAdjacentHTML('afterbegin', `<i class="coin-layer" style="transform:translateZ(${z}px)"></i>`);
for (const g of document.querySelectorAll('.c-dots, nothing')) g.innerHTML = Array.from({ length: 48 }, (_, i) => { const a = i / 48 * 2 * Math.PI; return `<circle cx="${50 + 40.6 * Math.cos(a)}" cy="${50 + 40.6 * Math.sin(a)}" r=".8"/>`; }).join('');
function draw() {
  $('coinPips').innerHTML = Array.from({ length: GOAL }, (_, i) => `<i${i < s.streak ? ' class="on"' : ''}></i>`).join('');
  $('coinStreak').textContent = s.done ? `Geschafft nach ${s.done} Würfen!` : `Serie: ${s.streak} / ${GOAL}`;
  $('coinStreak').classList.toggle('won', !!s.done);
  $('coinMoney').textContent = s.money;
  $('coinChance').textContent = Math.round(chance() * 100) + ' %';
  $('coinFlips').textContent = s.flips;
  $('coinLog').innerHTML = s.log.map(h => `<li${h ? ' class="h"' : ''}>${h ? 'Kopf' : 'Zahl'}</li>`).join('');
  $('coinFlip').hidden = !!s.done;
  $('coinFlip').disabled = busy;
  $('coinAgain').hidden = !s.done;
  document.querySelector('.coin-hint').hidden = !!s.done;
  $('coinShop').innerHTML = UPGRADES.map(u => {
    const n = s.levels[u.id], full = n >= u.max, cost = u.cost(n);
    return `<button type="button" class="pill" data-buy="${u.id}"${full || s.money < cost || s.done ? ' disabled' : ''}><b>${u.name}</b><em>${full ? 'voll' : cost + ' Münzen'}</em><span class="lv">${Array.from({ length: u.max }, (_, i) => `<i${i < n ? ' class="on"' : ''}></i>`).join('')}</span></button>`;
  }).join('');
}
function land(heads) {
  s.flips++;
  s.log = [heads ? 1 : 0, ...(s.log || [])].slice(0, 14);
  if (heads) {
    s.streak++;
    const won = s.streak * 2 ** s.levels.value;
    s.money += won;
    const pop = $('coinPop'); pop.textContent = '+' + won; pop.classList.remove('show'); void pop.offsetWidth; pop.classList.add('show');
  } else if (s.streak) {
    s.streak = 0;
    const pips = $('coinPips'); pips.classList.remove('lost'); void pips.offsetWidth; pips.classList.add('lost');
  }
  if (s.streak >= GOAL) { s.done = s.flips; if (s.win?.day !== berlinDay()) s.win = { day: berlinDay(), flips: s.done }; }
  busy = false; save(); draw(); if (s.done) reward();
}
function flip() {
  if (busy || s.done) return;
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
// the Taler for today's 10 heads; a later round the same day can't be paid out again (the helper checks too)
function reward() {
  const box = $('coinReward');
  if (s.win?.day !== berlinDay()) { box.hidden = true; return; }
  showGameReward(box, 'coin', { day: s.win.day, won: true, flips: s.win.flips });
}
$('coinFlip').onclick = flip;
$('coinAgain').onclick = () => { s = { ...fresh(), log: s.log, win: s.win }; save(); draw(); };
document.addEventListener('keydown', e => { if (e.key === ' ' && !e.target.closest('button')) { e.preventDefault(); flip(); } });
$('coinShop').onclick = e => {
  const u = UPGRADES.find(x => x.id === e.target.closest('[data-buy]')?.dataset.buy);
  if (!u || s.levels[u.id] >= u.max || s.money < u.cost(s.levels[u.id])) return;
  s.money -= u.cost(s.levels[u.id]); s.levels[u.id]++; save(); draw();
};
$('coinReset').onclick = () => { if (confirm('Fortschritt löschen und neu anfangen?')) { s = { ...fresh(), win: s.win }; save(); draw(); } };
draw(); reward();
