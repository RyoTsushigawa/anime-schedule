import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const source = readFileSync(new URL('../member-mappings.js', import.meta.url), 'utf8');
function setup(fetch) {
  return vm.runInNewContext(source + '\nMemberMappings;', {fetch});
}
const plain = value => JSON.parse(JSON.stringify(value));
test('retains shared identities and multiple providers without extra fields', () => {
  const data = {Shared: [{provider:'anilist',name:'One',token:'not retained'}, {provider:'anilist',name:'Two'}, {provider:'mal',name:'One'}]};
  assert.deepEqual(plain(setup().normalize(data)), {Shared:[{provider:'anilist',name:'One'},{provider:'anilist',name:'Two'},{provider:'mal',name:'One'}]});
});
test('ignores malformed accounts, invalid group keys and non-object data', () => {
  const data = JSON.parse('{"__proto__":[{"provider":"mal","name":"One"}],"constructor":[],"Bad":42,"Mixed":[null,{"provider":"mal","name":123},{"provider":"other","name":"One"},{"provider":"anilist","name":"bad name"},{"provider":"mal","name":"Valid"}]}');
  assert.deepEqual(plain(setup().normalize(data)), {Mixed:[{provider:'mal',name:'Valid'}]});
  assert.deepEqual(plain(setup().normalize(null)), {});
});
test('loads existing public mapping and rejects HTTP failures', async () => {
  const data = {Shared:[{provider:'mal',name:'One'}]};
  const mappings = setup(async (url, opts) => {
    assert.equal(url, 'wrapped-profiles.json');
    assert.equal(opts.cache, 'no-cache');
    return {ok:true,json:async()=>data};
  });
  assert.deepEqual(plain(await mappings.load()), data);
  await assert.rejects(setup(async()=>({ok:false})).load(), /Gruppenprofile/);
});

test('Hot Seat splits individual raters without rewriting their shared plan identity', () => {
  const input = {MaRyo:[{provider:'anilist',name:'RyoTsushigawa'},{provider:'anilist',name:'MilkyWay95'},{provider:'mal',name:'RyoTsushigawa'}],Other:[{provider:'anilist',name:'RYOTSUSHIGAWA'},{provider:'anilist',name:'Other_123'},{provider:'anilist',name:'invalid name'}]};
  const mappings = setup();
  assert.deepEqual(plain(mappings.hotSeatAccounts(input)), [{name:'RyoTsushigawa',person:'Ryo'},{name:'MilkyWay95',person:'Marvin'},{name:'Other_123',person:'Other'}]);
  assert.equal(mappings.normalize(input).MaRyo.length, 3);
  assert.deepEqual(plain(mappings.hotSeatAccounts(null)), []);
});
test('nightly Node import and browser helper use identical Hot Seat accounts', async () => {
  const {default: nodeMappings} = await import('../member-mappings.js');
  const input = JSON.parse(readFileSync(new URL('../wrapped-profiles.json',import.meta.url),'utf8'));
  assert.deepEqual(nodeMappings.hotSeatAccounts(input), plain(setup().hotSeatAccounts(input)));
  const job = readFileSync(new URL('../tools/hotseat-cache.mjs',import.meta.url),'utf8');
  const hub = readFileSync(new URL('../hub.js',import.meta.url),'utf8');
  assert.match(job, /MemberMappings\.hotSeatAccounts\(profiles\)/);
  assert.match(hub, /MemberMappings\.hotSeatAccounts\(await MemberMappings\.load\(\)\)/);
});

test('individual activities expand shared plans without changing historical or ordinary identities', () => {
  const mappings = setup();
  assert.deepEqual(plain(mappings.individualParticipants('MaRyo')), ['Ryo','Marvin']);
  assert.deepEqual(plain(mappings.individualParticipants('MaRyo',{alphabetical:true})), ['Marvin','Ryo']);
  for (const name of ['Ryo','Marvin','Terra','Historical name','constructor']) {
    assert.deepEqual(plain(mappings.individualParticipants(name)), [name]);
  }
  assert.deepEqual(plain(mappings.individualParticipants('')), []);
  assert.deepEqual(plain(mappings.individualParticipants(null)), []);
  const members = mappings.individualParticipants('MaRyo');
  members.pop();
  assert.deepEqual(plain(mappings.individualParticipants('MaRyo')), ['Ryo','Marvin']);
});
