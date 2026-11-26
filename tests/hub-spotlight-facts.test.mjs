import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {JSDOM} from 'jsdom';
// "Anime im Rampenlicht": background facts from AniList (spotlightFactRows), only what AniList really returns.
const read=name=>readFileSync(new URL('../'+name,import.meta.url),'utf8');
const dom=new JSDOM(read('hub.html'),{url:'https://ryotsushigawa.github.io/anime-schedule/hub.html',runScripts:'outside-only',pretendToBeVisual:true});
dom.window.fetch=async()=>({ok:false,status:404,json:async()=>null});
dom.window.eval(read('member-mappings.js')+'\n'+read('hub.js'));
const facts=data=>JSON.parse(JSON.stringify(dom.window.spotlightFactRows(data)));
const voice=(who,actor,other,role)=>({role:'MAIN',node:{name:{full:who}},voiceActors:[{name:{full:actor},
  characterMedia:{edges:[{node:{id:1,title:{english:'Student Council'}},characters:[{name:{full:who}}]},{node:{id:50,title:{english:other}},characters:[{name:{full:role}}]}]}}]});
const DATA={id:1,title:{english:'Student Council',romaji:'Seitokai',native:'生徒会'},source:'MANGA',episodes:12,duration:24,favourites:1112,
  studios:{nodes:[{name:'Passione',media:{nodes:[{id:1,title:{english:'Student Council'}},{id:7,title:{english:'Mieruko-chan'}},{id:8,title:{english:'Citrus'}}]}}]},
  staff:{edges:[{role:'Original Creator',node:{name:{full:'Muchimaro'}}}]},
  rankings:[{rank:4,type:'POPULAR',allTime:false,season:'FALL',year:2026}],
  relations:{edges:[{relationType:'ALTERNATIVE',node:{id:9,type:'ANIME',format:'ONA',title:{english:'Seitokai PV'}}},{relationType:'SEQUEL',node:{id:10,type:'ANIME',format:'TV',title:{english:'Student Council 2'}}}]},
  tags:[{name:'Slapstick',rank:94},{name:'School',rank:99},{name:'Twist',rank:90,isMediaSpoiler:true}],
  characters:{edges:[voice('Komaro','Miyu Tomita','Solo Leveling','Song-I'),voice('Tan','Hiyori Kouno','The Promised Neverland','Phil')]}};

test('voices with their best-known other role, studio, creator, source, ranking, relation, title, tags, runtime',()=>{
  const all=facts(DATA),text=all.map(f=>f[2]).join('\n');
  assert.match(text,/Miyu Tomita spricht hier Komaro – und in „Solo Leveling“ Song-I\./);
  assert.match(text,/Passione steckt dahinter – das Studio hat auch „Mieruko-chan“ und „Citrus“ gemacht\./);
  assert.match(text,/Muchimaro hat sich die Geschichte ausgedacht/);
  assert.match(text,/basiert auf einem Manga/);
  assert.match(text,/Platz 4 der beliebtesten Anime der Herbst-Season 2026/);
  assert.match(text,/„Student Council 2“ \(Fortsetzung\)/);
  assert.doesNotMatch(text,/PV/,'promo videos listed as relations are left out');
  assert.match(text,/„生徒会“/);
  assert.match(text,/„Slapstick“/);
  assert.doesNotMatch(text,/School“|Twist/,'plain and spoiler tags are left out');
  assert.match(text,/12 Folgen à 24 Minuten – zusammen etwa 4,8 Stunden/);
});

test('the kinds take turns: the second voice comes after one of each other kind',()=>{
  const labels=facts(DATA).map(f=>f[1]);
  const voices=labels.map((l,i)=>l==='Diese Stimme kennst du vielleicht'?i:-1).filter(i=>i>=0);
  assert.equal(voices.length,2);
  assert.equal(voices[0],0);
  assert.equal(voices[1],new Set(labels).size,'after one fact of every kind');
});

test('nothing invented: no data, no facts',()=>{
  assert.deepEqual(facts(null),[]);
  assert.deepEqual(facts({id:3,title:{english:'X'}}),[]);
});
