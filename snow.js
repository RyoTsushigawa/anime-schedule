'use strict';
// Light December snow (Berlin time) on the Plan, the Hub and the Adventskalender: the one seasonal decoration.
// Only decorative: no requests, no canvas, clicks go through. Switched off with the button on the Adventskalender
// (remembered in this browser). With "reduce motion" in the system settings the flakes stay still instead of falling.
(() => {
  const KEY = 'advent-snow';
  const read = () => { try { return localStorage.getItem(KEY) !== '0'; } catch { return true; } };
  const december = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin', month: '2-digit' }).format(new Date()) === '12';
  const layer = document.createElement('div');
  layer.className = 'site-snow';
  layer.setAttribute('aria-hidden', 'true');
  for (let i = 0; i < 30; i++) {
    const flake = document.createElement('i');
    flake.style.cssText = `--x:${(i * 37) % 100}%;--y:${(i * 53) % 100}vh;--d:${11 + (i % 7) * 2}s;--w:${(-i * 2.3).toFixed(1)}s;--s:${3 + (i % 4) * 1.5}px;--o:${(0.4 + (i % 5) * 0.1).toFixed(1)}`;
    layer.append(flake);
  }
  let on = read();
  const update = () => { layer.hidden = !december() || !on; layer.classList.toggle('paused', document.hidden); };
  const start = () => { document.body.prepend(layer); update(); };
  if (document.body) start(); else document.addEventListener('DOMContentLoaded', start);
  document.addEventListener('visibilitychange', update);
  addEventListener('storage', e => { if (e.key === KEY) { on = read(); update(); } });
  setInterval(update, 60000);
  // the Plan's settings: a "Schnee" switch, shown only in December (the Adventskalender has its own button)
  const wire = () => {
    const box = document.getElementById('snowToggleBox'), input = document.getElementById('snowToggle');
    if (!box || !input) return;
    box.hidden = !december();
    input.checked = on;
    input.addEventListener('change', () => window.SiteSnow.set(input.checked));
    addEventListener('storage', e => { if (e.key === KEY) input.checked = read(); });
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', wire); else wire();
  window.SiteSnow = { december, get on() { return on; }, set(value) { on = !!value; try { localStorage.setItem(KEY, on ? '1' : '0'); } catch {} update(); } };
})();
