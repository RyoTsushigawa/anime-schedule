'use strict';
// Light December snow (Berlin time) on the Plan and the Adventskalender, and on the Plan four more effects of two
// weeks at most (Ryo, 22 Dec 2026): one at a time, with the same switch. Their looks: plan.css, "seasonal effects".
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
  const dateFmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Berlin',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    hourCycle: 'h23'
  });
  const berlin = () => {
    const p = Object.fromEntries(dateFmt.formatToParts(new Date()).map(x => [x.type, x.value]));
    return { day: p.month + p.day, hour: +p.hour };
  };
  const december = () => berlin().day.startsWith('12');
  // spots: fixed places (left %, top %); without them the pieces fall over the whole width
  const EFFECTS = {
    snow: { name: 'Schnee', count: 30, on: december },
    firework: {
      name: 'Feuerwerk',
      on: ({ day }) => day === '1231' || day <= '0104',
      // only at the top and near the edges, so hardly any text has one behind it; about one at a time (Ryo, 22 Dec)
      seconds: i => 18 + i * 2,
      // prettier-ignore
      spots: [[6, 20], [94, 24], [8, 30], [92, 18]]
    },
    petal: { name: 'Kirschblüten', count: 14, on: ({ day }) => day >= '0401' && day <= '0414' },
    firefly: {
      name: 'Glühwürmchen',
      on: ({ day, hour }) => day >= '0701' && day <= '0714' && hour >= 20,
      seconds: i => 7 + (i % 5),
      // prettier-ignore
      spots: [[3, 12], [8, 65], [97, 18], [5, 40], [30, 92], [9, 85], [2, 28], [92, 71], [60, 96], [6, 53], [95, 45], [88, 90]]
    },
    leaf: { name: 'Herbstlaub', count: 10, on: ({ day }) => day >= '1018' && day <= '1031' }
  };
  const current = () => {
    if (!document.getElementById('snowToggleBox')) return december() ? 'snow' : '';
    const now = berlin();
    return ['firework', 'petal', 'firefly', 'leaf', 'snow'].find(k => EFFECTS[k].on(now)) || '';
  };
  let layer = null;
  const ensureLayer = kind => {
    if (layer?.dataset.fx === kind || !document.body) return;
    layer?.remove();
    layer = document.createElement('div');
    layer.className = 'site-snow';
    layer.dataset.fx = kind;
    layer.setAttribute('aria-hidden', 'true');
    const { spots, count = spots.length, seconds = i => 20 + (i % 6) * 3 } = EFFECTS[kind];
    for (let i = 0; i < count; i++) {
      const flake = document.createElement('i'),
        snow = kind === 'snow',
        [x, y] = spots?.[i] || [(i * 37 + (snow ? 0 : 5)) % 100, (i * 53) % 100],
        d = snow ? 11 + (i % 7) * 2 : seconds(i),
        wait = snow ? i * 2.3 : ((i * 0.618) % 1) * d;
      flake.style.cssText = `--x:${x}%;--y:${y}vh;--d:${d}s;--w:${(-wait).toFixed(1)}s;--s:${3 + (i % 4) * 1.5}px;--o:${(0.4 + (i % 5) * 0.1).toFixed(1)};--r:${(i * 67) % 360}deg`;
      if (kind === 'firework') flake.append(document.createElement('b'));
      layer.append(flake);
    }
    document.body.prepend(layer);
  };
  let on = read();
  const syncToggle = kind => {
    const box = document.getElementById('snowToggleBox'),
      cb = document.getElementById('snowToggle');
    if (!box || !cb) return;
    box.hidden = !kind;
    if (kind) {
      const { name } = EFFECTS[kind];
      box.dataset.fx = kind;
      box.title = `${name}: leichter Effekt im Hintergrund, nur für kurze Zeit. Der Schalter gilt für alle Effekte in diesem Browser.`;
      cb.setAttribute('aria-label', name);
    }
    cb.checked = on;
    if (!cb.dataset.snowBound) {
      cb.dataset.snowBound = '1';
      cb.addEventListener('change', () => window.SiteSnow.set(cb.checked));
    }
  };
  const update = () => {
    const kind = current(),
      active = !!kind && on;
    syncToggle(kind);
    if (active) ensureLayer(kind);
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
