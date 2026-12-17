'use strict';
// Light December snow (Berlin time) on the Plan and the Adventskalender: the one seasonal decoration.
// Only decorative: no requests, no canvas, clicks go through. Switched off with the button on the Adventskalender
// (remembered in this browser). With "reduce motion" in the system settings the flakes stay still instead of falling.
(() => {
  const KEY = 'advent-snow';
  const read = () => {
    try {
      return localStorage.getItem(KEY) !== '0';
    } catch {
      return true;
    }
  };
  const monthFmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin', month: '2-digit' });
  const december = () => monthFmt.format(new Date()) === '12';
  let layer = null;
  const ensureLayer = () => {
    if (layer || !document.body) return layer;
    layer = document.createElement('div');
    layer.className = 'site-snow';
    layer.setAttribute('aria-hidden', 'true');
    for (let i = 0; i < 30; i++) {
      const flake = document.createElement('i');
      flake.style.cssText = `--x:${(i * 37) % 100}%;--y:${(i * 53) % 100}vh;--d:${11 + (i % 7) * 2}s;--w:${(-i * 2.3).toFixed(1)}s;--s:${3 + (i % 4) * 1.5}px;--o:${(0.4 + (i % 5) * 0.1).toFixed(1)}`;
      layer.append(flake);
    }
    document.body.prepend(layer);
    return layer;
  };
  let on = read();
  const syncToggle = () => {
    const box = document.getElementById('snowToggleBox'),
      cb = document.getElementById('snowToggle');
    if (!box || !cb) return;
    box.hidden = !december();
    cb.checked = on;
    if (!cb.dataset.snowBound) {
      cb.dataset.snowBound = '1';
      cb.addEventListener('change', () => window.SiteSnow.set(cb.checked));
    }
  };
  const update = () => {
    const active = december() && on;
    syncToggle();
    if (active) ensureLayer();
    if (!layer) return;
    layer.hidden = !active;
    layer.classList.toggle('paused', document.hidden);
  };
  if (document.body) update();
  else document.addEventListener('DOMContentLoaded', update, { once: true });
  document.addEventListener('visibilitychange', update);
  addEventListener('storage', e => {
    if (e.key === KEY) {
      on = read();
      update();
    }
  });
  setInterval(() => {
    if (!document.hidden) update();
  }, 10 * 60000);
  window.SiteSnow = {
    december,
    get on() {
      return on;
    },
    set(value) {
      on = !!value;
      try {
        localStorage.setItem(KEY, on ? '1' : '0');
      } catch {}
      update();
    }
  };
})();
