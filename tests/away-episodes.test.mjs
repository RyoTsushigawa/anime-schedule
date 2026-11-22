import test from 'node:test';
import assert from 'node:assert/strict';
import { openPage } from './harness.mjs';
// Abwesend for single episodes ("Nur Folgen"): only that show counts the person as away on that day.
// Test week Mon 26 Oct 2026: Alpha Wed 20:00 (MaRyo + Belly), Beta Sat (MaRyo).
const wednesday = '2026-10-28';
const saved = p => p.state.movesSaved;

async function pickEpisodes(p, people, shows) {
  await p.click(p.$('list').querySelector(`.day[data-date="${wednesday}"] [data-day-absent]`));
  await p.click(p.$('awayMode').querySelector('[data-mode="shows"]'));
  for (const b of p.$('awayPeople').querySelectorAll('[data-away]'))
    if ((b.getAttribute('aria-pressed') === 'true') !== people.includes(b.dataset.away)) await p.click(b);
  for (const b of p.$('awayShows').querySelectorAll('[data-away-show]'))
    if ((b.getAttribute('aria-pressed') === 'true') !== shows.includes(b.dataset.title)) await p.click(b);
  await p.click(p.$('awaySave'), 300);
}

test('"Nur Folgen" lists the day\'s shows and saves only those, per person', async () => {
  const p = await openPage({ storage: { movesKey: 'k', mode: 'group', people: JSON.stringify(['MaRyo', 'Belly']) } });
  try {
    await p.click(p.$('list').querySelector(`.day[data-date="${wednesday}"] [data-day-absent]`));
    const mode = p.$('awayMode').querySelector('[data-mode="shows"]');
    assert.equal(mode.hidden, false, 'offered for a single day');
    await p.click(mode);
    assert.equal(p.$('awayShows').hidden, false);
    assert.deepEqual([...p.$('awayShows').querySelectorAll('[data-away-show]')].map(b => b.dataset.title), ['Alpha EN']);
    p.$('awayDlg').close();
    await pickEpisodes(p, ['Belly'], ['Alpha EN']);
    assert.deepEqual(saved(p).absentShows, [{ day: wednesday, person: 'Belly', show: 'show alpha', title: 'Alpha EN' }].map(x => ({ ...x, show: p.run("norm('Show Alpha')") })));
    assert.deepEqual(saved(p).absent || [], [], 'no whole-day absence');
    assert.match(p.$('awayMsg').textContent, /Belly: nicht bei Alpha EN/);
  } finally { p.close(); }
});

test('in the plan: away for that episode only; with one person left the show is set out', async () => {
  const p = await openPage({ storage: { movesKey: 'k', mode: 'group', people: JSON.stringify(['MaRyo', 'Belly']) } });
  try {
    await pickEpisodes(p, ['MaRyo'], ['Alpha EN']);
    p.$('awayDlg').close();
    await p.settle();
    const day = p.$('list').querySelector(`.day[data-date="${wednesday}"]`);
    assert.match(day.querySelector('h2').textContent, /MaRyo \(teilweise\)/);
    assert.ok(day.querySelector('.row.pause'), 'Alpha is set out: only Belly would be left');
    // ✕ in the list takes it back
    await p.click(p.$('list').querySelector(`.day[data-date="${wednesday}"] [data-day-absent]`));
    const remove = p.$('awayList').querySelector('[data-away-shows-remove]');
    assert.ok(remove, 'listed under Eingetragen');
    await p.click(remove, 300);
    assert.deepEqual(saved(p).absentShows || [], []);
  } finally { p.close(); }
});

test('"Nur dabei bei" saves the person\'s other shows of that day as missed', async () => {
  const csv = ['Anime Titel,Eng Anime Titel,Wo,Tag,Uhrzeit,MaRyo,Belly', 'Show Alpha,Alpha EN,C,Mi.,20:00,Ja,Ja', 'Show Beta,Beta EN,C,Mi.,22:00,Ja,Ja'].join('\n');
  const p = await openPage({ storage: { movesKey: 'k', mode: 'group', people: JSON.stringify(['MaRyo', 'Belly']) }, sheets: { csv: { 111: csv, 222: csv } } });
  try {
    await p.click(p.$('list').querySelector(`.day[data-date="${wednesday}"] [data-day-absent]`));
    await p.click(p.$('awayMode').querySelector('[data-mode="shows"]'));
    for (const b of p.$('awayPeople').querySelectorAll('[data-away]'))
      if ((b.getAttribute('aria-pressed') === 'true') !== (b.dataset.away === 'Belly')) await p.click(b);
    assert.deepEqual([...p.$('awayShows').querySelectorAll('[data-away-show]')].map(b => b.dataset.title), ['Alpha EN', 'Beta EN']);
    await p.click(p.$('awayShows').querySelector('[data-shows-kind="only"]'));
    await p.click(p.$('awaySave'), 300);
    assert.match(p.$('awayMsg').textContent, /Mindestens eine/, 'nothing ticked: asks');
    await p.click(p.$('awayShows').querySelector('[data-title="Beta EN"]'));
    await p.click(p.$('awaySave'), 300);
    assert.deepEqual(saved(p).absentShows.map(x => [x.person, x.title]), [['Belly', 'Alpha EN']]);
    assert.match(p.$('awayMsg').textContent, /Belly: nur bei Beta EN dabei/);
  } finally { p.close(); }
});

test('an older helper ("nichts zu tun") is said plainly: outdated, Ryo updates it', async () => {
  const p = await openPage({ storage: { mode: 'group', people: JSON.stringify(['MaRyo', 'Belly']) },
    config: { delaysUrl: 'https://delays.test/' }, delaysReply: () => ({ __status: 400, error: 'nichts zu tun' }) });
  try {
    await pickEpisodes(p, ['Belly'], ['Alpha EN']);
    assert.match(p.$('awayMsg').textContent, /Speicherdienst ist veraltet, Ryo muss ihn aktualisieren/);
  } finally { p.close(); }
});

test('single episodes: "Belly (teilweise)" in the heading, which ones (short titles) in the dialog', async () => {
  const csv = ['Anime Titel,Eng Anime Titel,Wo,Tag,Uhrzeit,MaRyo,Belly', 'Show Alpha,Alpha EN: A Very Long Subtitle Here,C,Mi.,20:00,Ja,Ja', 'Show Beta,Beta EN Season 2,C,Mi.,21:00,Ja,Ja', 'Show Gamma,Gamma EN,C,Mi.,22:00,Ja,Ja'].join('\n');
  const p = await openPage({ storage: { movesKey: 'k', mode: 'group', people: JSON.stringify(['MaRyo', 'Belly']) }, sheets: { csv: { 111: csv, 222: csv } } });
  try {
    await p.click(p.$('list').querySelector(`.day[data-date="${wednesday}"] [data-day-absent]`));
    await p.click(p.$('awayMode').querySelector('[data-mode="shows"]'));
    for (const b of p.$('awayPeople').querySelectorAll('[data-away]'))
      if ((b.getAttribute('aria-pressed') === 'true') !== (b.dataset.away === 'Belly')) await p.click(b);
    await p.click(p.$('awayShows').querySelector('[data-shows-kind="only"]'));
    await p.click(p.$('awayShows').querySelector('[data-away-show]'));
    await p.click(p.$('awaySave'), 300);
    assert.match(p.$('awayList').textContent, /Belly.*nicht bei Beta EN✕/);
    p.$('awayDlg').close(); await p.settle();
    assert.match(p.$('list').querySelector(`.day[data-date="${wednesday}"] h2`).textContent, /Abwesend: Belly \(teilweise\)/);
    assert.equal(p.run("shortShow('Beta EN Season 2')"), 'Beta EN');
    assert.equal(p.run("shortShow('Magical Explorer: Reborn as a Side Character in a Fantasy Dating Sim')"), 'Magical Explorer');
  } finally { p.close(); }
});

test('the pencil on a single-episode entry opens it in "Nur Folgen", person and shows ticked', async () => {
  const p = await openPage({ storage: { movesKey: 'k', mode: 'group', people: JSON.stringify(['MaRyo', 'Belly']) } });
  try {
    await pickEpisodes(p, ['Belly'], ['Alpha EN']);
    p.$('awayDlg').close(); await p.settle();
    await p.click(p.$('list').querySelector(`.day[data-date="${wednesday}"] [data-day-absent]`));
    await p.click(p.$('awayList').querySelector('[data-away-shows-edit]'));
    assert.equal(p.$('awayShows').hidden, false);
    assert.deepEqual([...p.$('awayPeople').querySelectorAll('[aria-pressed="true"]')].map(b => b.dataset.away), ['Belly']);
    assert.deepEqual([...p.$('awayShows').querySelectorAll('[data-away-show][aria-pressed="true"]')].map(b => b.dataset.title), ['Alpha EN']);
    assert.equal(p.$('awayShows').querySelector('[data-shows-kind="not"]').getAttribute('aria-pressed'), 'true');
  } finally { p.close(); }
});

test('"Nur Folgen" with several days: stays in place, greyed, says why', async () => {
  const p = await openPage({ storage: { movesKey: 'k', mode: 'group', people: JSON.stringify(['MaRyo', 'Belly']) } });
  try {
    await p.click(p.$('list').querySelector(`.day[data-date="${wednesday}"] [data-day-absent]`));
    await p.click(p.$('awayGrid').querySelector('[data-away-day="2026-10-30"]'));
    const b = p.$('awayMode').querySelector('[data-mode="shows"]');
    assert.equal(b.hidden, false);
    assert.equal(b.disabled, true);
    assert.match(b.title, /nur für einen Tag/);
  } finally { p.close(); }
});

test('an episode absence cannot be cleared by saving while its week is unavailable', async () => {
  const p = await openPage({ storage: { movesKey: 'k', mode: 'group', people: JSON.stringify(['MaRyo', 'Belly']) } });
  try {
    await pickEpisodes(p, ['Belly'], ['Alpha EN']);
    assert.equal(saved(p).absentShows.length, 1);
    await p.click(p.$('awayList').querySelector('[data-away-shows-edit]'));
    p.run('lastWeekRender = null; drawAwayShows(selectedDays()[0])');
    await p.click(p.$('awaySave'), 300);
    assert.equal(saved(p).absentShows.length, 1);
    assert.match(p.$('awayMsg').textContent, /keine Folgen geladen/);
  } finally { p.close(); }
});
