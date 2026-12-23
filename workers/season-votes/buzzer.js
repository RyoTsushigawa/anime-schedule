// The buzzer of a Jeopardy evening (jeopardy.html): the host frees it, everyone presses on their own device.
// One room as its own Durable Object, apart from the ledger. WebSockets with hibernation, so nobody polls and an
// open page costs nothing while nothing happens.
// Messages in:  hello {role:'host'|'player',person,headers}, watch, host: open {out:[names]} / close, player: buzz {round,ms}
// Messages out: state {phase,round,order,out,age,host,people}, denied {error}
// watch: Home Assistant's lamps, without a sign-in; they only get state {phase,round}, never a name.
// shortcut: one room for the whole group, the newest host takes over; rooms by code if two games ever run at once.
const WINDOW_MS=400;   // after the first press: how long slower connections may still hand in an earlier one
const PING_MAX_MS=1000; // a press may claim at most this much time as its way here and back
const LOGIN_HEADERS=['X-Group-Code','X-AniList-Token','X-MAL-Token','X-Discord-Token','X-Person','X-Person-Pin'];
const EMPTY={phase:'closed',round:0,order:[],out:[],at:0};

// The reaction as measured on the player's own device (the way there and back doesn't count), kept believable:
// never longer than what passed here, never shorter by more than a slow connection explains.
export const reaction=(ms,elapsed)=>Math.round(Math.min(elapsed,Math.max(Number.isFinite(ms)?ms:elapsed,elapsed-PING_MAX_MS,0)));

export class BuzzerRoom {
 constructor(state,env){
  this.state=state;this.env=env;this.room=EMPTY;
  state.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping','pong'));
  state.blockConcurrencyWhile(async()=>{this.room=await state.storage.get('room')||EMPTY;});
 }
 fetch(){
  const [client,server]=Object.values(new WebSocketPair());
  this.state.acceptWebSocket(server);
  return new Response(null,{status:101,webSocket:client});
 }
 sockets(except){return this.state.getWebSockets().filter(ws=>ws!==except&&ws.readyState===1).map(ws=>({ws,who:ws.deserializeAttachment()})).filter(s=>s.who);}
 send(except){
  const all=this.sockets(except),{phase,round,order,out,at}=this.room;
  const text=JSON.stringify({t:'state',phase,round,order:phase==='taken'?order:[],out,age:phase==='open'?Date.now()-at:0,
   host:all.some(s=>s.who.role==='host'),people:[...new Set(all.filter(s=>s.who.role==='player').map(s=>s.who.person))]});
  const light=JSON.stringify({t:'state',phase,round});
  for(const {ws,who} of all)try{ws.send(who.role==='light'?light:text);}catch{}
 }
 async set(room){
  this.room=room;
  this.send();
  await this.state.storage.put('room',room);
 }
 async webSocketMessage(ws,text){
  let m;try{m=text.length<=6000&&JSON.parse(text);}catch{}
  if(!m||typeof m!=='object')return ws.close(1008,'Ungültige Nachricht');
  if(m.t==='hello')return this.hello(ws,m);
  if(m.t==='watch'){ws.serializeAttachment({role:'light'});return ws.send(JSON.stringify({t:'state',phase:this.room.phase,round:this.room.round}));}
  const who=ws.deserializeAttachment(),room=this.room;
  if(who?.role==='host'){
   if(m.t==='open')return this.set({phase:'open',round:room.round+1,order:[],out:Array.isArray(m.out)?m.out.filter(n=>typeof n==='string').slice(0,30):[],at:Date.now()});
   if(m.t==='close')return this.set({...EMPTY,round:room.round});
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
 }
 webSocketClose(ws){this.send(ws);}
 webSocketError(ws){this.send(ws);}
}
