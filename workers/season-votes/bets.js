// The Publikumswette of a Wrapped evening (wrapped.html): before each "Auflösen" everyone taps a guess on their own
// device; who guessed and who was right is told, what someone guessed never is. One room, built on the buzzer's:
// same sign-in, same sleeping WebSockets, own Durable Object.
// Messages in:  hello (buzzer.js), host: ask {id,q,options} / lock / answer {id,right} / idle / reset, player: pick {id,choice}
// Messages out: state {phase,id,q,options,host,people,picked,last}, for the host also done and score, for a player mine and points
// The page of the host knows the answers; nobody else gets one before it is opened there.
import {BuzzerRoom} from './buzzer.js';
const START={phase:'idle',id:'',q:'',options:[],picks:{},won:{},seen:[],last:null,at:0};
const EVENING_MS=6*3600000; // a host coming back later than this starts from zero: the rehearsal doesn't count
const text=(value,max)=>typeof value==='string'&&value.trim()?value.slice(0,max):'';

export class BetRoom extends BuzzerRoom {
 // the parent starts with the buzzer's empty room
 get bet(){return this.room.won?this.room:START;}
 points(person){return Object.values(this.bet.won).filter(names=>names.includes(person)).length;}
 send(except){
  const all=this.sockets(except),{phase,id,q,options,picks,won,seen,last}=this.bet;
  const state={t:'state',phase,id,q,options,last,host:all.some(s=>s.who.role==='host'),
   people:[...new Set(all.filter(s=>s.who.role==='player').map(s=>s.who.person))],picked:Object.keys(picks)};
  for(const {ws,who} of all){
   const own=who.role==='host'
    ?{done:Object.keys(won),score:seen.map(person=>({person,points:this.points(person)})).sort((a,b)=>b.points-a.points||a.person.localeCompare(b.person,'de'))}
    :{mine:picks[who.person]??null,points:this.points(who.person)};
   try{ws.send(JSON.stringify({...state,...own}));}catch{}
  }
 }
 async hello(ws,m){
  await super.hello(ws,m);
  if(ws.deserializeAttachment()?.role==='host'&&this.bet.at&&Date.now()-this.bet.at>EVENING_MS)await this.set(START);
 }
 async webSocketMessage(ws,raw){
  let m;try{m=raw.length<=6000&&JSON.parse(raw);}catch{}
  if(!m||typeof m!=='object')return ws.close(1008,'Ungültige Nachricht');
  if(m.t==='hello')return this.hello(ws,m);
  const who=ws.deserializeAttachment(),bet=this.bet,at=Date.now();
  if(who?.role==='host'){
   if(m.t==='ask'){
    const id=text(m.id,200),q=text(m.q,400),options=Array.isArray(m.options)?m.options.map(o=>text(o,200)):[];
    if(!id||!q||options.length<2||options.length>30||options.includes('')||Object.hasOwn(bet.won,id))return;
    // the same question again (a reload): what was tapped stays
    if(bet.phase!=='idle'&&bet.id===id&&bet.q===q&&JSON.stringify(bet.options)===JSON.stringify(options))return;
    return this.set({...bet,phase:'ask',id,q,options,picks:{},at});
   }
   if(m.t==='lock'&&bet.phase==='ask')return this.set({...bet,phase:'locked',at});
   if(m.t==='idle'&&bet.phase!=='idle')return this.set({...bet,phase:'idle',id:'',q:'',options:[],picks:{},at});
   if(m.t==='answer'&&bet.phase!=='idle'&&m.id===bet.id&&Object.hasOwn(bet.options,m.right)&&Number.isInteger(m.right)){
    const right=Object.keys(bet.picks).filter(p=>bet.picks[p]===m.right);
    return this.set({...bet,phase:'idle',id:'',q:'',options:[],picks:{},won:{...bet.won,[bet.id]:right},last:{answer:bet.options[m.right],right,guessed:Object.keys(bet.picks)},at});
   }
   if(m.t==='reset')return this.set({...START,at});
  }
  if(who?.role==='player'&&m.t==='pick'&&bet.phase==='ask'&&m.id===bet.id&&Number.isInteger(m.choice)&&m.choice>=0&&m.choice<bet.options.length&&bet.picks[who.person]!==m.choice)
   return this.set({...bet,picks:{...bet.picks,[who.person]:m.choice},seen:bet.seen.includes(who.person)?bet.seen:[...bet.seen,who.person],at});
 }
}
