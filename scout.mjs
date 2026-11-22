// Gegner-Scout page: Rei only (AniList login in this browser). The reports come from scout-data.json (fetched
// from nuLiga every day by scout-data.yml); PDFs added here by hand stay in this browser.
import { readReport, analyse, teamsByCount, league, report, shortName, signed } from './scout-core.mjs';

const $ = id => document.getElementById(id);
const OWN = 'scoutMatches', OPP = 'scoutTeam', MINE = 'scoutMyTeam';
const read = (key, fallback) => { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } };
const write = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch { return false; } };
let own = Array.isArray(read(OWN, [])) ? read(OWN, []) : [];
let site = { matches: [], groups: [], updated: '' };
let opponent = read(OPP, ''), mine = read(MINE, '');

const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids.flat().filter(k => k != null && k !== false && k !== '')); return e; };
const num = (v, d = 1) => v.toFixed(d).replace('.', ',');
const dateText = iso => iso ? new Date(iso + 'T12:00').toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: '2-digit' }) : '';
const mmss = t => `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
const msg = text => { $('scoutMsg').textContent = text; };
const schedule = () => site.groups.flatMap(g => g.schedule || []);
// the site's reports, plus the ones added here that the site doesn't have
const allMatches = () => { const ids = new Set(site.matches.map(m => m.id)); return [...site.matches, ...own.filter(m => !ids.has(m.id))]; };

// ---------- who may see it ----------
async function allowed() {
  try {
    const profiles = await fetch('wrapped-profiles.json', { cache: 'no-cache' }).then(r => r.ok ? r.json() : {});
    const names = new Set((profiles.Rei || []).filter(a => a?.provider === 'anilist' && a.name).map(a => a.name.toLowerCase()));
    const logins = JSON.parse(localStorage.getItem('anilistAccounts')) || [];
    return logins.some(a => a?.token && a.provider !== 'mal' && (!a.expires || a.expires > Date.now()) && names.has(String(a.name || '').toLowerCase()));
  } catch { return false; }
}

// ---------- adding reports by hand ----------
async function addFiles(files) {
  const pdfs = [...files].filter(f => /\.pdf$/i.test(f.name) || f.type === 'application/pdf');
  if (!pdfs.length) { msg('Keine PDF dabei.'); return; }
  let added = 0, replaced = 0, known = 0;
  const failed = [];
  for (const f of pdfs) {
    try {
      const m = await readReport(new Uint8Array(await f.arrayBuffer()));
      if (site.matches.some(x => x.id === m.id)) { known++; continue; }
      const at = own.findIndex(x => x.id === m.id);
      if (at >= 0) { own[at] = m; replaced++; } else { own.push(m); added++; }
    } catch (e) { failed.push(`${f.name}: ${e.message}`); }
  }
  if (!write(OWN, own)) failed.push('Speichern im Browser ging nicht (Speicher voll oder gesperrt).');
  msg([added && `${added} Spiel${added > 1 ? 'e' : ''} hinzugefügt`, replaced && `${replaced} ersetzt`, known && `${known} schon automatisch da`, ...failed].filter(Boolean).join(' · '));
  draw();
}
function exportOwn() {
  const blob = new Blob([JSON.stringify({ kind: 'gegner-scout', version: 1, matches: own })], { type: 'application/json' });
  const a = el('a', { href: URL.createObjectURL(blob), download: `gegner-scout-${new Date().toISOString().slice(0, 10)}.json` });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
async function importOwn(file) {
  try {
    const data = JSON.parse(await file.text());
    const list = Array.isArray(data) ? data : data?.matches;
    if (!Array.isArray(list) || !list.every(m => m?.id && m.home?.players && m.away?.players && Array.isArray(m.final) && Array.isArray(m.events))) throw new Error('keine Gegner-Scout-Sicherung');
    let n = 0;
    for (const m of list) { const at = own.findIndex(x => x.id === m.id); if (at >= 0) own[at] = m; else { own.push(m); n++; } }
    write(OWN, own);
    msg(`${list.length} Spiele geladen (${n} neu).`);
    draw();
  } catch (e) { msg('Nicht geladen: ' + e.message); }
}
function removeOwn(id) {
  const m = own.find(x => x.id === id);
  if (!m || !confirm(`Spiel ${m.home.name} – ${m.away.name} (${dateText(m.date)}) entfernen?`)) return;
  own = own.filter(x => x.id !== id);
  write(OWN, own); draw();
}

// ---------- the pieces ----------
const card = (title, ...body) => el('section', { className: 'scout-card' }, el('h2', { textContent: title }), ...body);
const table = (head, rows, cls = '') => el('div', { className: 'scout-scroll' }, el('table', { className: 'scout-table ' + cls },
  el('thead', {}, el('tr', {}, head.map(h => el('th', typeof h === 'string' ? { textContent: h } : h)))), el('tbody', {}, rows)));
const td = (text, props = {}) => el('td', { textContent: text, ...props });

function scorerTable(a) {
  const head = ['Spieler', 'Sp.', 'Tore', 'Ø', '±', 'Min–Max', '7m', '2′',
    ...a.games.map(g => ({ textContent: dateText(g.match.date).slice(0, 5), title: `${g.home ? 'gegen' : 'bei'} ${g.opponent} ${g.gf}:${g.ga}`, className: 'game-col' }))];
  const rows = a.players.map(p => el('tr', {},
    el('td', { className: 'name' }, el('span', { className: 'nr', textContent: p.nrs.join('/') }), ' ', shortName(p.name)),
    td(p.games, { className: 'num' }), td(p.total, { className: 'num strong' }), td(num(p.avg), { className: 'num' }),
    td(p.games > 1 ? num(p.sd) : '–', { className: 'num muted', title: 'Streuung: so weit weichen seine Tore im Schnitt vom Ø ab' }),
    td(p.games ? `${p.min}–${p.max}` : '', { className: 'num muted' }),
    td(p.sevenTries ? `${p.sevenGoals}/${p.sevenTries}` : '', { className: 'num' }),
    td(p.two || '', { className: 'num' }),
    ...p.byGame.map((v, i) => v == null ? td('–', { className: 'game-col absent', title: 'nicht im Kader' }) : td(v, { className: 'game-col', title: `${a.games[i].opponent}: ${v} Tore` }))));
  return el('details', { className: 'scout-more', open: true }, el('summary', { textContent: 'Tabelle: alle Spieler' }),
    el('p', { className: 'scout-note', textContent: 'Ø, ± (Streuung) und Min–Max nur über die Spiele im Kader; „–“ = nicht im Kader. 2′ = Zeitstrafen.' }),
    table(head, rows, 'scorers'));
}

function gameList(a) {
  const ids = new Set(site.matches.map(m => m.id));
  return el('details', { className: 'scout-more' }, el('summary', { textContent: `Berichte (${a.n})` }),
    table(['Datum', '', 'Gegner', 'Ergebnis', 'HZ', ''], a.games.map(g => el('tr', {},
      td(dateText(g.match.date)), td(g.home ? 'H' : 'A', { title: g.home ? 'Heimspiel' : 'Auswärts' }), td(g.opponent),
      td(`${g.gf}:${g.ga}${g.match.annulled ? ' *' : ''}`, { className: 'num strong', title: g.match.annulled ? `gewertet ${g.match.official || ''}` : '' }),
      td(g.half ? `(${g.half[0]}:${g.half[1]})` : '', { className: 'num muted' }),
      el('td', {}, ids.has(g.match.id) ? el('span', { className: 'muted', textContent: 'nuLiga', title: 'Automatisch geladen' })
        : el('button', { type: 'button', className: 'scout-x', textContent: '×', title: 'Selbst hinzugefügt: entfernen', onclick: () => removeOwn(g.match.id) }))))));
}

// goal difference over the game, one small chart per game (in "Die Spiele einzeln", folded away)
function flowChart(f, team) {
  const W = 300, H = 110, P = { l: 4, r: 4, t: 8, b: 14 };
  const ext = Math.max(3, ...f.line.map(p => Math.abs(p.diff)));
  const x = t => P.l + Math.min(t, 3600) / 3600 * (W - P.l - P.r);
  const y = d => P.t + (ext - d) / (2 * ext) * (H - P.t - P.b);
  let d = `M${x(0)},${y(0)}`;
  for (let i = 1; i < f.line.length; i++) d += ` H${x(f.line[i].t)} V${y(f.line[i].diff)}`;
  d += ` H${x(3600)}`;
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const dots = f.line.slice(1).map(p => `<circle cx="${x(p.t)}" cy="${y(p.diff)}" r="6" class="hit" data-tip="${esc(`${mmss(p.t)} · ${p.mine ? team : f.game.opponent}${p.who ? ': ' + shortName(p.who) : ''} · ${signed(p.diff, 0)}`)}"/>`).join('');
  const g = f.game;
  const box = el('figure', { className: 'scout-flow' });
  box.innerHTML = `<svg viewBox="0 0 ${W} ${H}" class="scout-chart" role="img" aria-label="Tordifferenz gegen ${esc(g.opponent)}">
<line x1="${P.l}" x2="${W - P.r}" y1="${y(0)}" y2="${y(0)}" class="zero"/><line x1="${x(1800)}" x2="${x(1800)}" y1="${P.t}" y2="${H - P.b}" class="half"/>
<text x="${P.l}" y="${H - 2}" class="tick">0′</text><text x="${x(1800)}" y="${H - 2}" class="tick" text-anchor="middle">30′</text><text x="${W - P.r}" y="${H - 2}" class="tick" text-anchor="end">60′</text>
<text x="${W - P.r}" y="${y(ext) + 8}" class="tick" text-anchor="end">+${ext}</text><text x="${W - P.r}" y="${y(-ext)}" class="tick" text-anchor="end">−${ext}</text>
<path d="${d}" class="flow-line"/>${dots}</svg>`;
  box.append(el('figcaption', { textContent: `${dateText(g.match.date).slice(0, 5)} ${g.home ? 'gegen' : 'bei'} ${g.opponent} ${g.gf}:${g.ga}` }));
  return box;
}

// ---------- drawing ----------
function draw() {
  const matches = allMatches();
  const teams = teamsByCount(matches).sort((x, y) => x.name.localeCompare(y.name, 'de'));
  const names = [...new Set([...teams.map(t => t.name), ...schedule().flatMap(s => [s.home, s.away])])].sort((x, y) => x.localeCompare(y, 'de'));
  // my team's next game names the opponent, unless one was picked by hand
  const next = mine && schedule().filter(s => (s.home === mine || s.away === mine) && s.status === 'geplant').sort((x, y) => (x.date + x.time).localeCompare(y.date + y.time))[0];
  const nextOpp = next ? (next.home === mine ? next.away : next.home) : '';
  if (!teams.some(t => t.name === opponent)) opponent = nextOpp && teams.some(t => t.name === nextOpp) ? nextOpp : [...teams].sort((x, y) => y.n - x.n)[0]?.name || '';
  $('scoutTeam').replaceChildren(...teams.filter(t => t.name !== mine).map(t => new Option(`${t.name} (${t.n})`, t.name, false, t.name === opponent)));
  $('scoutMine').replaceChildren(new Option('– keins –', ''), ...names.map(n => new Option(n, n, false, n === mine)));
  $('scoutExport').disabled = !own.length;
  $('scoutNext').replaceChildren(...(next ? [
    `Nächstes Spiel: ${dateText(next.date)}${next.time ? ' ' + next.time : ''} ${next.home === mine ? 'gegen' : 'bei'} ${nextOpp}. `,
    nextOpp !== opponent && teams.some(t => t.name === nextOpp) ? el('button', { type: 'button', className: 'pill', textContent: 'Diesen Gegner zeigen', onclick: () => { opponent = nextOpp; write(OPP, opponent); draw(); } }) : '',
  ] : []));
  $('scoutStand').textContent = site.updated ? `Stand nuLiga: ${new Date(site.updated).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })} · ${site.matches.length} Berichte${own.length ? ` · ${own.length} selbst hinzugefügt` : ''}` : own.length ? `${own.length} selbst hinzugefügte Berichte` : '';
  const body = $('scoutBody');
  if (!matches.length || !opponent) { body.replaceChildren(el('p', { className: 'status', textContent: 'Noch keine Spielberichte.' })); return; }
  const a = analyse(matches, opponent);
  const sections = report(a, league(matches), schedule());
  body.replaceChildren(...sections.map(s => {
    const parts = [el('ul', { className: 'scout-lines' }, s.lines.map(t => el('li', { textContent: t })))];
    if (s.title === 'Überblick') parts.push(gameList(a));
    if (s.table === 'scorers') parts.push(scorerTable(a));
    if (s.charts) parts.push(el('details', { className: 'scout-more' }, el('summary', { textContent: 'Tordifferenz im Verlauf (Grafik)' }),
      el('div', { className: 'scout-flows' }, a.flows.map(f => flowChart(f, a.team)))));
    return card(s.title, ...parts);
  }));
}

// ---------- hover tips for the charts ----------
const tip = $('scoutTip');
document.addEventListener('pointerover', e => {
  const t = e.target.closest?.('[data-tip]');
  if (!t) { tip.hidden = true; return; }
  tip.textContent = t.dataset.tip; tip.hidden = false;
  const r = t.getBoundingClientRect();
  tip.style.left = Math.min(innerWidth - tip.offsetWidth - 8, Math.max(8, r.left + r.width / 2 - tip.offsetWidth / 2)) + 'px';
  tip.style.top = Math.max(8, r.top - tip.offsetHeight - 8) + 'px';
});
addEventListener('scroll', () => { tip.hidden = true; }, { passive: true });

// ---------- start ----------
if (await allowed()) {
  $('scoutApp').hidden = false;
  try { const d = await fetch('scout-data.json', { cache: 'no-cache' }).then(r => r.ok ? r.json() : null); if (d?.matches) site = d; } catch {}
  if (!site.matches.length) msg('Die automatischen Berichte von nuLiga sind gerade nicht erreichbar; es werden nur selbst hinzugefügte gezeigt.');
  $('scoutFiles').onchange = e => { addFiles(e.target.files); e.target.value = ''; };
  $('scoutImport').onchange = e => { if (e.target.files[0]) importOwn(e.target.files[0]); e.target.value = ''; };
  $('scoutExport').onclick = exportOwn;
  $('scoutTeam').onchange = e => { opponent = e.target.value; write(OPP, opponent); draw(); };
  $('scoutMine').onchange = e => { mine = e.target.value; write(MINE, mine); opponent = ''; draw(); };
  addEventListener('dragover', e => { e.preventDefault(); document.body.classList.add('scout-over'); });
  addEventListener('dragleave', e => { if (!e.relatedTarget) document.body.classList.remove('scout-over'); });
  addEventListener('drop', e => { e.preventDefault(); document.body.classList.remove('scout-over'); addFiles(e.dataTransfer.files); });
  draw();
} else {
  const box = $('scoutLocked');
  box.hidden = false;
  box.append('Diese Seite ist nur für Rei. ', el('a', { href: './', textContent: 'Auf der Hauptseite mit AniList anmelden' }), ', dann hier neu laden.');
}
