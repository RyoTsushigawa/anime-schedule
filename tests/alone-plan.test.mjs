import test from 'node:test';
import assert from 'node:assert/strict';
import {openPage, sec, MEDIA} from './harness.mjs';
const csv = ['Anime Titel,Eng Anime Titel,Wo,Tag,Uhrzeit,MaRyo,Belly',
  'Show Alpha,Alpha EN,C,Mi.,20:00,Allein,Ja',
  'Show Beta,Beta EN,C,Sa.,,Ja,Nein',
  'Show Gamma,Gamma EN,C,Do.,21:00,Ja,Ja'].join('\n');
const open = () => openPage({sheets:{csv:{111:csv,222:csv}},storage:{mode:'solo',soloPerson:'MaRyo',range:'week'}});
test('Allein appears on its sheet day without time, fade marker or group-edit button', async()=>{
 const p=await open();try{
  const row=p.document.querySelector('.alone-row'); assert.ok(row,p.rows().join(','));
  assert.match(row.textContent,/Alpha EN/); assert.equal(row.closest('.day').dataset.date,'2026-10-28');
  assert.equal(row.hasAttribute('data-watch-time'),false);assert.equal(row.hasAttribute('data-fade-at'),false);
  assert.equal(row.querySelector('.move'),null);assert.ok(row.querySelector('.links a'));
  assert.equal(row.closest('.day').classList.contains('empty'),false);
 }finally{p.close();}
});
test('without a sheet day the personal entry uses its release day, not the group clock',async()=>{
 const p=await openPage({sheets:{csv:{111:csv.replace('Mi.,20:00,Allein',',20:00,Allein'),222:csv}},storage:{mode:'solo',soloPerson:'MaRyo',range:'week'}});
 try{const row=p.document.querySelector('.alone-row');assert.ok(row);assert.equal(row.closest('.day').dataset.date,'2026-10-28');assert.equal(row.hasAttribute('data-watch-time'),false);}finally{p.close();}
});
test('group snapshot excludes private entries and retains the other viewer’s scheduled show',async()=>{
 const p=await open();try{
  const rows=p.run('render(...lastWeekRender,true).flatMap(d=>d.rows)');
  assert.equal(rows.some(r=>r.slot?.alone),false);
  const alpha=rows.find(r=>r.show?.english==='Alpha EN');assert.ok(alpha);
  assert.deepEqual(Array.from(alpha.who),['Belly']);
  await p.click(p.$('modeGroup'));assert.equal(p.document.querySelector('.alone-plan'),null);
 }finally{p.close();}
});
test('personal entries consume no free slot and are unaffected by delays',async()=>{
 const p=await open();try{
  const result=p.run(`(()=>{const day={date:new Date('2026-10-28T12:00:00'),rows:[{show:{romaji:'personal'},slot:{alone:true,time:''},when:new Date()},{show:{romaji:'group'},slot:{time:''},when:new Date()}]}; assignWatchTimes(day); delays=[{day:'2026-10-28',show:'@19:00',minutes:30}];applyDelays(day);return day.rows.map(r=>({name:r.show.romaji,at:r.watchAt,delay:r.delay}));})()`);
  const personal=result.find(r=>r.name==='personal'),group=result.find(r=>r.name==='group');
  assert.equal(personal.at,undefined);assert.equal(personal.delay,undefined);
  assert.equal(new Date(group.at).getHours(),19);assert.equal(new Date(group.at).getMinutes(),30);
 }finally{p.close();}
});
test('hidden personal rows remain excluded, matching the group sheet visibility',async()=>{
 const p=await open();try{
  const result=p.run(`alonePicks({shows:[{tag:'Fr.',time:'21:00',votes:{Rei:' ALLEIN '}},{hidden:true,votes:{Rei:'Allein'}},{votes:{Rei:'Nein'}}]},'Rei')`);
  assert.equal(result.size,1);assert.equal([...result.values()][0].time,'');
 }finally{p.close();}
});
test('unstarted hidden Tetsuryo stays excluded; visible personal entries survive missing episode data',async()=>{
 const p=await open();try{
   p.run(`for(const sheet of lastWeekRender[2].values()) sheet.shows.push({romaji:'TETSURYO! meet with Tetsudou Musume',english:'Tetsuryo! Meet with Railroad Girls',wo:'',tag:'Do.',time:'',hidden:true,votes:{MaRyo:'Allein',Belly:'Nein'}}); render(...lastWeekRender);`);
   assert.equal([...p.document.querySelectorAll('.alone-row')].some(r=>r.textContent.includes('Tetsuryo!')),false);
   p.run(`for(const sheet of lastWeekRender[2].values()) sheet.shows.find(s=>s.english==='Tetsuryo! Meet with Railroad Girls').hidden=false; render(...lastWeekRender);`);
   const row=[...p.document.querySelectorAll('.alone-row')].find(r=>r.textContent.includes('Tetsuryo!'));
   assert.ok(row);assert.equal(row.closest('.day').dataset.date,'2026-10-29');
   assert.match(row.textContent,/Folgendaten nicht verfügbar/);assert.equal(row.querySelector('.watch'),null);
   assert.equal(p.run(`render(...lastWeekRender,true).flatMap(d=>d.rows).some(r=>r.show?.romaji.startsWith('TETSURYO'))`),false);
 }finally{p.close();}
});


test('Allein rows keep the same columns: a muted dash where the time would be', async()=>{
 const p=await open();try{
  const row=p.document.querySelector('.alone-row');assert.ok(row);
  const time=row.querySelector(':scope > .time');assert.ok(time,'time column');assert.equal(time.textContent.trim(),'–');
  assert.equal(row.firstElementChild,time,'time comes first, like every other row');
 }finally{p.close();}
});
test('a finale is marked on its row, also under Allein, and not listed again in the overview',async()=>{
 const p=await openPage({sheets:{csv:{111:csv,222:csv}},storage:{mode:'solo',soloPerson:'MaRyo',range:'week'},airings:[{airingAt:sec(2026,9,28,14),episode:12,media:{...MEDIA[1],episodes:12}}]});
 try{
  await p.settle(600);
  assert.match(p.document.querySelector('.alone-row').textContent,/Folge 12Finale/);
  assert.doesNotMatch(p.$('airingWarnings')?.textContent||'',/Finale/);
 }finally{p.close();}
});
test('rows the planner leaves visible: Solo and Special stay off the plan, a parallel show counts once',async()=>{
 const p=await open();try{
  const out=JSON.parse(p.run(`(()=>{const sheet=sheetFromRows([['Slot','Anime Titel','Eng Anime Titel','Tag','Uhrzeit','MaRyo','Belly'],
   ['1','Main','Main','Mi.','20:00','Ja','Second'],['1','Second','Second','Mi.','20:00','Nein','Ja'],
   ['Solo','Alone','Alone','','','Ja','Nein'],['Special','Once','Once','','','Ja','Ja']],{rows:new Set([3]),cols:new Set()});
   return JSON.stringify({picks:sheet.people.map(n=>[...picks(sheet,n)].map(([s,x])=>s.romaji+' '+x.time)),inSheet:sheet.shows.map(s=>s.hiddenInSheet)});})()`));
  assert.deepEqual(out,{picks:[['Main 20:00'],['Second 20:00']],inSheet:[false,true,false,false]});
  const visible=JSON.parse(p.run(`JSON.stringify([...picks(sheetFromRows([['Slot','Anime Titel','Eng Anime Titel','Tag','Uhrzeit','Belly'],['1','Main','Main','Mi.','20:00','Second'],['1','Second','Second','Mi.','20:00','Ja']]),'Belly')].map(([s,x])=>s.romaji+' '+x.time))`));
  assert.deepEqual(visible,['Second 20:00']);
 }finally{p.close();}
});

test('a row with only the English title does not end the plan (Winter 2026)',async()=>{
 const p=await open();try{
  const titles=JSON.parse(p.run(`JSON.stringify(sheetFromRows([['Anime Titel','Eng Anime Titel','Tag','Uhrzeit','Belly'],
   ['A','A EN','Mi.','20:00','Ja'],['','B EN','Do.','20:00','Ja'],['C','','Fr.','20:00','Ja'],['','','','',''],['Notiz','','','','']]).shows.map(s=>s.romaji))`));
  assert.deepEqual(titles,['A','B EN','C']);
 }finally{p.close();}
});

test('a finished Allein show is left out instead of coming back without episode data',async()=>{
 const p=await open();try{
  const shown=status=>p.run(`(()=>{const at=d=>new Date('2026-'+d+'T15:30:00Z')/1000;
   streamsDe.status[999001]={titles:['Solo Ende','Solo End'],next:null,news:[],airings:[{episode:11,at:at('10-23')}],airingStatus:${JSON.stringify(status)}};
   for(const sheet of lastWeekRender[2].values()) if(!sheet.shows.some(s=>s.english==='Solo End')) sheet.shows.push({romaji:'Solo Ende',english:'Solo End',wo:'',tag:'Fr.',time:'',votes:{MaRyo:'Allein'}});
   render(...lastWeekRender);return document.querySelector('#days, main').textContent.includes('Solo End');})()`);
  assert.equal(shown({status:'FINISHED',endDate:{year:2026,month:10,day:23},episodes:11}),false);
  p.run('delete streamsDe.status[999001];render(...lastWeekRender)');
  assert.match([...p.document.querySelectorAll('.alone-row')].map(r=>r.textContent).join(),/Solo End/,'unknown shows still appear');
 }finally{p.close();}
});
