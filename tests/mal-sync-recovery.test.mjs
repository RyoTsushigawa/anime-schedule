import test from 'node:test';
import assert from 'node:assert/strict';
import { openPage } from './harness.mjs';

const storage = {
  soloPerson:'MaRyo',
  anilistAccounts:JSON.stringify([{name:'Tester',token:'fake-source'}]),
  malAccounts:JSON.stringify([{provider:'mal',name:'MALTester',token:'fake-target'}]),
  listSyncPairs:JSON.stringify({'anilist:Tester':{enabled:true,target:'mal:MALTester'}})
};
test('retry a partially saved MAL mirror after reload without another AniList write', async () => {
  const p = await openPage({storage,list:{1:{progress:1,status:'CURRENT'}},malList:{1:{progress:1,status:'watching'}}});
  let saved;
  try {
    p.fail.add('mal');
    const record = await p.run('change(1,{progress:2})');
    assert.match(record.syncMessage,/unvollständig/);
    assert.equal(p.list[1].progress,2);
    assert.equal(p.malList[1].progress,1);
    saved = p.storage();
    assert.ok(saved.malSyncRecoveryV1);
    assert.doesNotMatch(saved.malSyncRecoveryV1,/fake-source|fake-target/);
  } finally { p.close(); }
  const q = await openPage({storage:saved,list:{1:{progress:2,status:'CURRENT'}},malList:{1:{progress:1,status:'watching'}}});
  try {
    q.run('drawSyncHistory()');
    const button=q.$('malSyncRecoveryList').querySelector('button');
    assert.equal(button.textContent,'MAL-Abgleich wiederholen');
    await q.click(button,700);
    assert.equal(q.malList[1].progress,2);
    assert.equal(q.storage().malSyncRecoveryV1,undefined);
    assert.ok(!q.calls.some(x=>x.query.includes('SaveMediaListEntry')));
  } finally { q.close(); }
});

test('recovery refuses a newer source or changed target instead of overwriting it', async () => {
  const job = {
    key:'job',at:1,source:'anilist:Tester',target:'mal:MALTester',mediaId:1,title:'Alpha',
    after:{progress:2,status:'CURRENT',score:0},beforeProgress:1,vars:{progress:2},
    targetBefore:{onList:true,progress:1,status:'CURRENT',score:0}
  };
  for (const [sourceProgress,targetStatus] of [[3,'watching'],[2,'on_hold']]) {
    const p = await openPage({
      storage:{...storage,malSyncRecoveryV1:JSON.stringify([job])},
      list:{1:{progress:sourceProgress,status:'CURRENT'}},
      malList:{1:{progress:1,status:targetStatus}}
    });
    try {
      await assert.rejects(p.run('recoverMalSync(recoverableMalSyncs()[0])'),/inzwischen geändert/);
      assert.equal(p.malList[1].progress,1);
      assert.equal(p.run('recoverableMalSyncs().length'),1);
    } finally { p.close(); }
  }
});

test('a MAL write with a lost response is accepted as already saved, without a second write', async () => {
  const job = {
    key:'job',at:1,source:'anilist:Tester',target:'mal:MALTester',mediaId:1,title:'Alpha',
    after:{progress:2,status:'CURRENT',score:0},beforeProgress:1,vars:{progress:2},
    targetBefore:{onList:true,progress:1,status:'CURRENT',score:0}
  };
  const p = await openPage({
    storage:{...storage,malSyncRecoveryV1:JSON.stringify([job])},
    list:{1:{progress:2,status:'CURRENT'}},malList:{1:{progress:2,status:'watching'}}
  });
  try {
    await p.run('recoverMalSync(recoverableMalSyncs()[0])');
    assert.equal(p.run('recoverableMalSyncs().length'),0);
    assert.ok(!p.malCalls.some(c=>c.method==='PUT'));
    assert.ok(!p.calls.some(c=>c.query.includes('SaveMediaListEntry')));
  } finally { p.close(); }
});

test('a later successful score synchronization does not silently remove outstanding progress recovery', async () => {
  const job = {
    key:JSON.stringify(['anilist:Tester','mal:MALTester',1]),at:1,source:'anilist:Tester',target:'mal:MALTester',mediaId:1,title:'Alpha',
    after:{progress:2,status:'CURRENT',score:0},beforeProgress:1,vars:{progress:2},
    targetBefore:{onList:true,progress:1,status:'CURRENT',score:0}
  };
  const p = await openPage({
    storage:{...storage,malSyncRecoveryV1:JSON.stringify([job])},
    list:{1:{progress:2,status:'CURRENT'}},malList:{1:{progress:1,status:'watching'}}
  });
  try {
    await p.run('change(1,{score:8})');
    assert.equal(p.malList[1].score,8);
    assert.equal(p.malList[1].progress,1);
    assert.equal(p.run('recoverableMalSyncs().length'),1);
  } finally { p.close(); }
});
