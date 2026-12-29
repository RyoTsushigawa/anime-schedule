// The buzzer of a Jeopardy evening (jeopardy.html): the host frees it, everyone presses on their own device.
// One room as its own Durable Object, apart from the ledger. WebSockets with hibernation, so nobody polls and an
// open page costs nothing while nothing happens.
// Messages in:  hello {role:'host'|'player',person,headers}, watch, player: away {away} (left the page or is back; only told to the host) / sabotage {target} (told to the host, who decides) / buzz {round,ms} / bet {wager} / answer {text} / vote {pick},
//               host: view {view} (what the players' devices show; replaces the last one),
//               host: open {out:[names],seconds} / close / final {key,step:'wager'|'answer'|'vote'|'done',category,q,players:[{name,max,own}],guess,funny,a,seconds}
// Messages out: state {phase,round,order,out,age,host,people,final}, denied {error}, view {view} (players only), away {person,away} / sabotage {person,target} (host only)
// Pictures of the view come over HTTP (/jeopardy/picture): the host's page hands them in, the address is a random id that
// nobody has before the view names it. They are gone after PICTURE_MS.
// seconds: how long there is to answer. After a press it is only shown (the answer is spoken, the host decides); in the
// final it counts here, from the moment the question is out, and late answers are not taken.
// guess: the same for one estimation question of "Fragen von euch": no stake, starts at 'answer', own: whoever sent it.
// funny: "Lustigste Antwort gewinnt" of "Fragen von euch": 'answer', then 'vote': the answers mixed and without names, the
// same joke twice is one, the right answer (a) is out. Who wrote what and the votes come with 'done', to the host only.
// Final Jeopardy: stakes and answers stay here. Players only ever get their own; the host shares their screen, so they
// get just the names of who is ready, and the content once the final is closed (step 'done').
// watch: Home Assistant's lamps, without a sign-in; they only get state {phase,round}, never a name.
// shortcut: one room for the whole group, the newest host takes over; rooms by code if two games ever run at once.
const WINDOW_MS=400;   // after the first press: how long slower connections may still hand in an earlier one
const PICTURE_MS=12*3600000,PICTURE_MAX=6e6,CHUNK=1.5e6; // one storage value holds 2 MB
const LATE_MS=3000;    // what a page sends at the last moment may still be on its way
const PING_MAX_MS=1000; // a press may claim at most this much time as its way here and back
const LOGIN_HEADERS=['X-Group-Code','X-AniList-Token','X-MAL-Token','X-Discord-Token','X-Person','X-Person-Pin'];
const EMPTY={phase:'closed',round:0,order:[],out:[],at:0};

// The reaction as measured on the player's own device (the way there and back doesn't count), kept believable:
// never longer than what passed here, never shorter by more than a slow connection explains.
export const reaction=(ms,elapsed)=>Math.round(Math.min(elapsed,Math.max(Number.isFinite(ms)?ms:elapsed,elapsed-PING_MAX_MS,0)));

const text=(v,max)=>typeof v==='string'?v.trim().slice(0,max):'';
const seconds=v=>Math.min(600,Math.max(0,Math.round(Number(v))||0));
const sameName=(a,b)=>a.trim().toLowerCase()===b.trim().toLowerCase();
const STEPS=['wager','answer','vote','done'];
const plain=t=>t.toLowerCase().replace(/[^\p{L}\p{N}]/gu,'')||t;
function choicesOf(entries,right){
 const found=new Map();
 for(const [person,{answer}] of Object.entries(entries))if(answer&&plain(answer)!==plain(right)){
  const same=found.get(plain(answer));
  if(same)same.by.push(person);else found.set(plain(answer),{text:answer,by:[person]});
 }
 return [...found.values()].map(c=>[Math.random(),c]).sort((a,b)=>a[0]-b[0]).map(([,c])=>c);
}
// the same key again (the host reopened it, or reloaded): what was handed in stays
function finalFrom(m,old,running){
 const final=finalBase(m,old,running);
 if(final.funny&&['vote','done'].includes(final.step))final.choices=old?.key===final.key&&old.choices||choicesOf(final.entries,text(m.a,200));
 return final;
}
const finalBase=(m,old,running)=>({key:text(m.key,40),step:STEPS.includes(m.step)?m.step:'wager',guess:!!m.guess,funny:!!m.funny,category:text(m.category,200),q:text(m.q,1000),
 players:(Array.isArray(m.players)?m.players:[]).slice(0,30).map(p=>({name:text(p?.name,60),max:Math.max(0,Math.round(Number(p?.max))||0),own:!!p?.own,team:text(p?.team,60),shared:!!p?.shared})),
 entries:old?.key===text(m.key,40)?old.entries:{},
 // told again while it runs: the time goes on; closed in between: it starts anew
 ends:m.step!=='answer'||!seconds(m.seconds)?0:running&&old.key===text(m.key,40)&&old.ends||Date.now()+seconds(m.seconds)*1000});
// Teams: in the final (shared) a team hands in one stake and one answer, whoever of it writes last; a vote never goes to
// an answer of the own team
const entryKey=(me,person)=>me?.shared&&me.team||person;
const ownChoice=(players,me,person,choice)=>choice.by.some(n=>n===person||me?.team&&players.find(p=>sameName(p.name,n))?.team===me.team);
function finalFor(final,who){
 const {key,step,guess,funny,category,q,players,entries,ends,choices}=final,me=players.find(p=>sameName(p.name,who.person));
 const time=ends?{left:Math.max(0,ends-Date.now())}:{};
 if(who.role==='host'){
  const ready=field=>Object.keys(entries).filter(p=>entries[p][field]!=null);
  return {key,step,bet:ready('wager'),answered:ready('answer'),...time,...(step==='done'&&{entries}),
   ...(step==='vote'&&{voted:ready('vote'),choices:choices?.map(c=>c.text)}),
   ...(step==='done'&&choices&&{choices:choices.map((c,i)=>({...c,votes:Object.values(entries).filter(e=>e.vote===i).length}))})};
 }
 return {key,step,guess,funny,...(step==='vote'&&choices&&{choices:choices.map(c=>c.text),yours:choices.findIndex(c=>c.by.includes(who.person)),off:choices.flatMap((c,i)=>ownChoice(players,me,who.person,c)?[i]:[])}),own:!!me?.own,category,q:step==='wager'?'':q,max:me?.max??null,...(me?.shared&&{team:me.team}),mine:entries[entryKey(me,who.person)]||{},...time};
}

export class BuzzerRoom {
 constructor(state,env){
  this.state=state;this.env=env;this.room=EMPTY;this.view=null;
  state.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping','pong'));
  state.blockConcurrencyWhile(async()=>{this.room=await state.storage.get('room')||EMPTY;this.view=await state.storage.get('view')||null;});
 }
 fetch(request){
  if(new URL(request.url).pathname.startsWith('/jeopardy/picture'))return this.picture(request);
  const [client,server]=Object.values(new WebSocketPair());
  this.state.acceptWebSocket(server);
  return new Response(null,{status:101,webSocket:client});
 }
 // the worker checked who sends one in
 async picture(request){
  const {storage}=this.state;
  if(request.method==='POST'){
   const type=request.headers.get('Content-Type')||'',bytes=await request.arrayBuffer(),now=Date.now();
   if(!/^image\/[\w.+-]+$/.test(type)||!bytes.byteLength||bytes.byteLength>PICTURE_MAX)return Response.json({error:'Kein passendes Bild.'},{status:400});
   for(const [key,{at,parts}] of await storage.list({prefix:'picture:'}))if(now-at>PICTURE_MS)
    await storage.delete([key,...Array.from({length:parts},(_,i)=>key.replace(':','-part:')+':'+i)]);
   const id=crypto.randomUUID(),parts=Math.ceil(bytes.byteLength/CHUNK);
   for(let i=0;i<parts;i++)await storage.put(`picture-part:${id}:${i}`,bytes.slice(i*CHUNK,(i+1)*CHUNK));
   await storage.put('picture:'+id,{type,parts,at:now});
   return Response.json({id});
  }
  const id=new URL(request.url).searchParams.get('id'),found=await storage.get('picture:'+id);
  if(!found)return new Response(null,{status:404});
  const parts=await Promise.all(Array.from({length:found.parts},(_,i)=>storage.get(`picture-part:${id}:${i}`)));
  return new Response(new Blob(parts),{headers:{'Content-Type':found.type,'Cache-Control':'private, max-age=43200, immutable','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; sandbox"}});
 }
 sockets(except){return this.state.getWebSockets().filter(ws=>ws!==except&&ws.readyState===1).map(ws=>({ws,who:ws.deserializeAttachment()})).filter(s=>s.who);}
 send(except){
  const all=this.sockets(except),{phase,round,order,out,at}=this.room;
  const state={t:'state',phase,round,order:phase==='taken'?order:[],out,age:phase==='open'?Date.now()-at:0,
   ...(phase==='taken'&&this.room.seconds&&{seconds:this.room.seconds}),host:all.some(s=>s.who.role==='host'),people:[...new Set(all.filter(s=>s.who.role==='player').map(s=>s.who.person))]};
  for(const {ws,who} of all)try{
   ws.send(JSON.stringify(who.role==='light'?this.light():phase==='final'?{...state,final:finalFor(this.room.final,who)}:state));
  }catch{}
 }
 // the final is nothing the lamps know
 light(){const {phase,round}=this.room;return {t:'state',phase:phase==='final'?'closed':phase,round};}
 showView(ws){try{ws.send(JSON.stringify({t:'view',view:this.view}));}catch{}}
 async set(room){
  this.room=room;
  this.send();
  await this.state.storage.put('room',room);
 }
 async webSocketMessage(ws,raw){
  let m;try{m=raw.length<=60000&&JSON.parse(raw);}catch{}
  if(!m||typeof m!=='object')return ws.close(1008,'Ungültige Nachricht');
  if(m.t==='hello')return this.hello(ws,m);
  if(m.t==='watch'){ws.serializeAttachment({role:'light'});return ws.send(JSON.stringify(this.light()));}
  const who=ws.deserializeAttachment(),room=this.room;
  if(raw.length>6000&&!(who?.role==='host'&&m.t==='view'))return ws.close(1008,'Ungültige Nachricht');
  if(who?.role==='host'){
   if(m.t==='view'){
    this.view=m.view&&typeof m.view==='object'?m.view:null;
    for(const s of this.sockets())if(s.who.role==='player')this.showView(s.ws);
    return this.state.storage.put('view',this.view);
   }
   if(m.t==='open')return this.set({phase:'open',round:room.round+1,order:[],out:Array.isArray(m.out)?m.out.filter(n=>typeof n==='string').slice(0,30):[],at:Date.now(),seconds:seconds(m.seconds),final:room.final});
   if(m.t==='close')return this.set({...EMPTY,round:room.round,final:room.final});
   if(m.t==='final'&&text(m.key,40))return this.set({...EMPTY,phase:'final',round:room.round,final:finalFrom(m,room.final,room.phase==='final')});
  }
  if(who?.role==='player'&&(m.t==='away'||m.t==='sabotage')){
   for(const s of this.sockets())if(s.who.role==='host')try{s.ws.send(JSON.stringify({t:m.t,person:who.person,...(m.t==='away'?{away:!!m.away}:{target:text(m.target,60)})}));}catch{}
   return;
  }
  if(who?.role==='player'&&room.phase==='final'){
   const {step,players,entries,ends,choices}=room.final,me=players.find(p=>sameName(p.name,who.person)),max=me?.max,key=entryKey(me,who.person);
   const entry=max==null||me.own?null:m.t==='bet'&&step==='wager'?{wager:Math.min(max,Math.max(0,Math.round(Number(m.wager))||0))}
    :m.t==='answer'&&step==='answer'&&(!ends||Date.now()<ends+LATE_MS)?{answer:text(m.text,200)}
    :m.t==='vote'&&step==='vote'&&choices?.[m.pick]&&!ownChoice(players,me,who.person,choices[m.pick])?{vote:m.pick}:null;
   if(entry)return this.set({...room,final:{...room.final,entries:{...entries,[key]:{...entries[key],...entry}}}});
  }
  if(who?.role==='player'&&m.t==='buzz'&&room.phase==='open'&&m.round===room.round&&!room.out.includes(who.person)&&!room.order.some(o=>o.person===who.person)){
   room.order.push({person:who.person,ms:reaction(m.ms,Date.now()-room.at)});
   if(room.order.length===1)setTimeout(()=>{
    // closed or freed again in the meantime: that press no longer counts
    if(this.room===room)this.state.waitUntil(this.set({...room,phase:'taken',order:room.order.sort((a,b)=>a.ms-b.ms)}));
   },WINDOW_MS);
  }
 }
 // A browser can't add headers to a WebSocket, so the sign-in comes as the first message (never in the address).
 // The ledger checks it like every other call: PINs live there.
 async hello(ws,m){
  const headers=new Headers({Origin:String(this.env.SITE_ORIGIN||'https://ryotsushigawa.github.io').split(',')[0].trim(),'Content-Type':'application/json'});
  let error='';
  try{
   for(const name of LOGIN_HEADERS)if(typeof m.headers?.[name]==='string')headers.set(name,m.headers[name]);
   const ledger=this.env.WALLET_LEDGER.get(this.env.WALLET_LEDGER.idFromName('anime-boerse'));
   const res=await ledger.fetch(new Request('https://votes.internal/identity/check',{method:'POST',headers,body:JSON.stringify({person:m.person})}));
   const data=await res.json();
   if(!res.ok)error=data.error||'Anmeldung nicht bestätigt.';
   else{
    const role=m.role==='host'?'host':'player';
    if(role==='host')for(const s of this.sockets(ws))if(s.who.role==='host'){s.ws.serializeAttachment(null);s.ws.close(4001,'Andere Spielleitung');}
    ws.serializeAttachment({role,person:data.person});
   }
  }catch(e){console.log('buzzer sign-in:',e?.message);return ws.close(1011,'Anmeldung gerade nicht prüfbar');}
  if(error){ws.send(JSON.stringify({t:'denied',error}));return ws.close(4003,'Nicht angemeldet');}
  this.send();
  if(this.view&&m.role!=='host')this.showView(ws);
 }
 webSocketClose(ws){this.send(ws);}
 webSocketError(ws){this.send(ws);}
}
