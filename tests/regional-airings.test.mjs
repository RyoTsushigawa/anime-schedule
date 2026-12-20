import test from 'node:test';
import assert from 'node:assert/strict';
import {openPage} from './harness.mjs';

test('Welsh & Shedar does not end at the Japanese finale; real regional dates override estimates', async () => {
  const id = 216895, facts = {status:'FINISHED',episodes:12,endDate:{year:2026,month:12,day:18}};
  const status = {titles:['Aoki Denshou: Welsh & Shedar','Welsh & Shedar'],airingStatus:facts,
    airings:[{episode:12,at:1797534000},{episode:13,at:1798138800}],next:{episode:13,at:1798138800}};
  const p = await openPage({streams:{generated:'2026-12-20T15:42:00.164Z',status:{[id]:status},
    release:{[id]:{lag:4,offset:-62700,service:'YouTube'}},byAnilist:{}}});
  try {
    assert.equal(p.run('lagOf(216895)'),4);
    assert.doesNotMatch(p.run('episodeTags([12-lagOf(216895)],12)'),/Finale/);
    assert.equal(p.run("lagTail(new Date('2026-12-21T00:00:00+01:00'))")[0].episode-4,9);
    assert.equal(p.run("endedBefore({episodes:12,status:'FINISHED'}, {airings:[{episode:13,at:1798138800}]}, +new Date('2026-12-28T00:00:00+01:00'), null, 4)"),false);
    assert.equal(p.run("endedBefore({episodes:12,status:'FINISHED'}, {airings:[{episode:16,at:1799953200}]}, +new Date('2027-01-18T00:00:00+01:00'), null, 4)"),true);
    assert.match(p.run('episodeTags([16-lagOf(216895)],12)'),/Finale/);
    const rows = p.run("preferRegionalAirings([{airingAt:1797600000,episode:12,media:{id:216895,duration:23}}],new Date('2026-12-14T00:00:00+01:00'))");
    assert.equal(rows.length,1);
    assert.equal(rows[0].airingAt,1797534000+62700);
    assert.equal(rows[0].media.duration,23);
  } finally {p.close();}
});
