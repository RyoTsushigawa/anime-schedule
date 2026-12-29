import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { openPage } from './harness.mjs';

const tabsFile = JSON.parse(readFileSync(new URL('../tabs.json', import.meta.url), 'utf8'));

test('Winter 2027 uses the live plan and catalog IDs starting on January 1 Berlin time', async () => {
  const p = await openPage();
  try {
    p.run(`tabs = ${JSON.stringify(tabsFile)}`);
    assert.equal(p.run("tabFor(tabs,new Date('2026-12-31T23:59:59+01:00')).gid"), '488548700');
    assert.equal(p.run("tabFor(tabs,new Date('2027-01-01T00:00:00+01:00')).gid"), '1573034330');
    assert.equal(p.run("tabFor(tabs,new Date('2027-01-01T00:00:00+01:00')).catalogGid"), '966052173');
  } finally { p.close(); }
});

test('a winter tab not yet read by the streams snapshot must not restrict AniList to autumn IDs', async () => {
  const p = await openPage();
  try {
    p.run(`tabs = ${JSON.stringify(tabsFile)}`);
    const ids = () => p.run("planIds(new Date('2027-01-04T00:00:00+01:00'))");
    p.run('delete streamsDe.planTabGids');
    assert.equal(ids(), null, 'legacy snapshot cannot establish coverage of both plans');
    p.run("streamsDe.planTabGids = ['488548700']");
    assert.equal(ids(), null, 'new winter plan missing from snapshot');
    p.run("streamsDe.planTabGids.push('1573034330'); streamsDe.status[987654] = {titles:['Winter test']}");
    assert.ok(ids().includes(987654), 'covered winter IDs may now use the filtered query');
    p.run("tabs.push({ name: 'Guckplan Summer 2026', gid: '1308590072', start: new Date(2026, 6, 1).getTime() })");
    assert.ok(p.run("planIds(new Date('2026-12-28T00:00:00+01:00'))")?.includes(987654), 'the summer before is long over: neither shown nor asked for in December');
    assert.equal(p.run("planIds(new Date('2026-10-05T00:00:00+02:00'))"), null, 'in early October its last episodes still count');
  } finally { p.close(); }
});
