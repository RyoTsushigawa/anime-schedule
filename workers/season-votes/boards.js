// Jeopardy boards saved online and shared between one person's devices (jeopardy-sync.mjs): one object per person, apart
// from the ledger (a board with pictures doesn't fit its backup). The worker (index.js) checks the account sign-in and
// picks the object, so nobody reaches another person's boards; they hold the answers.
// 'board:<id>' {rev,title,updated,at,deleted,play:{rev,at},versions:[{rev,updated,at,pics}]}, 'text:<id>:<rev>' a version,
// 'play:<id>' the running game, 'pic:<hash>' {size,parts,at} and 'pic-part:<hash>:<n>': each picture once, however many
// boards and versions show it.
const CHUNK=1.5e6; // one storage value holds 2 MB
const TEXT_MAX=1.4e6,PICTURE_MAX=10e6;
const TOTAL_MAX=400e6; // the free plan has 5 GB for everyone together
const DAY=86400000,DELETED_MS=30*DAY,STEP_MS=600000,STEPS=6,DAYS=10;
const ID=/^[\w-]{1,60}$/,HASH=/^[0-9a-f]{64}$/;
const fail=(status,error,more)=>Response.json({error,...more},{status});

// Which versions stay, newest first: the current one, of the earlier ones the last of each ten minutes (6 of them), then
// the last of each day (10 of them).
export function keepVersions([current,...older]){
 const seen=new Set(),kept=[];
 let steps=0,days=0;
 for(const v of older){
  const step='s'+Math.floor(v.at/STEP_MS),day='d'+Math.floor(v.at/DAY);
  if(steps<STEPS&&!seen.has(step))steps++;
  else if(days<DAYS&&!seen.has(day))days++;
  else continue;
  seen.add(step).add(day);
  kept.push(v);
 }
 return [current,...kept];
}

export class BoardBox {
 constructor(state){this.storage=state.storage;}
 async fetch(request){
  const url=new URL(request.url),get=request.method==='GET';
  if(url.pathname.endsWith('/picture'))return get?this.picture(url.searchParams.get('hash')):this.addPicture(request,url.searchParams.get('hash'));
  if(get)return url.searchParams.has('id')?this.read(url.searchParams):this.list();
  const text=await request.text();
  if(text.length>TEXT_MAX)return fail(413,'Dieses Board ist zu groß für die Online-Sicherung.');
  let body;try{body=JSON.parse(text);}catch{}
  if(!body||!ID.test(body.id)||!Number.isInteger(body.base))return fail(400,'Ungültige Anfrage.');
  return this.write(body);
 }
 async list(){
  const boards=[...await this.storage.list({prefix:'board:'})].map(([key,b])=>({id:key.slice(6),rev:b.rev,title:b.title,updated:b.updated,deleted:b.deleted,play:b.play,
   versions:b.versions.map(({rev,updated,at})=>({rev,updated,at}))}));
  return Response.json({boards});
 }
 async read(query){
  const id=query.get('id'),b=await this.storage.get('board:'+id);
  const part=query.has('play')?'play:'+id:`text:${id}:${query.get('rev')||b?.versions[0]?.rev}`,bytes=b&&await this.storage.get(part);
  if(!bytes)return fail(404,'Diesen Stand gibt es nicht mehr.');
  return Response.json({text:new TextDecoder().decode(bytes),rev:query.has('play')?b.play.rev:b.rev});
 }
 // base: the revision this device knows. Another device was faster: refused, the page keeps both (jeopardy-sync.mjs).
 async write({id,base,text,play,at,title,updated,remove}){
  const key='board:'+id,now=Date.now(),b=await this.storage.get(key)||{rev:0,title:'',updated:0,deleted:0,play:{rev:0,at:0},versions:[]};
  if(play!==undefined){
   if(base!==b.play.rev)return fail(409,'Auf einem anderen Gerät weitergespielt.');
   if(!b.rev||typeof play!=='string')return fail(400,'Ungültige Anfrage.');
   if(play)await this.storage.put('play:'+id,new TextEncoder().encode(play));
   else await this.storage.delete(['play:'+id]);
   b.play={rev:base+1,at:play?Number(at)||1:0};
   await this.storage.put(key,b);
   return Response.json({rev:b.play.rev});
  }
  if(base!==b.rev)return fail(409,'Auf einem anderen Gerät geändert.');
  if(remove){
   if(b.rev){b.rev++;b.deleted=now;await this.storage.put(key,b);}
   return Response.json({rev:b.rev});
  }
  if(typeof text!=='string'||!text)return fail(400,'Ungültige Anfrage.');
  const pics=[...new Set([...text.matchAll(/pic:([0-9a-f]{64}):/g)].map(m=>m[1]))],missing=[];
  for(const hash of pics)if(!await this.storage.get('pic:'+hash))missing.push(hash);
  if(missing.length)return Response.json({missing});
  b.rev++;
  await this.storage.put(`text:${id}:${b.rev}`,new TextEncoder().encode(text));
  const all=[{rev:b.rev,updated:Number(updated)||now,at:now,pics},...b.versions],kept=keepVersions(all);
  Object.assign(b,{title:String(title||'').slice(0,200),updated:Number(updated)||now,deleted:0,versions:kept});
  await this.storage.put(key,b);
  const gone=all.filter(v=>!kept.includes(v)).map(v=>`text:${id}:${v.rev}`);
  if(gone.length)await this.storage.delete(gone);
  await this.tidy(now);
  return Response.json({rev:b.rev});
 }
 // boards deleted 30 days ago (their mark stays, so an old device doesn't bring them back), and pictures nothing shows
 // any more; a day's grace, because pictures arrive before their board
 async tidy(now){
  const used=new Set();
  for(const [key,b] of await this.storage.list({prefix:'board:'})){
   if(b.deleted&&now-b.deleted>DELETED_MS&&b.versions.length){
    const id=key.slice(6);
    await this.storage.delete(['play:'+id,...b.versions.map(v=>`text:${id}:${v.rev}`)]);
    b.versions=[];
    await this.storage.put(key,b);
   }
   for(const v of b.versions)for(const hash of v.pics)used.add(hash);
  }
  for(const [key,{at,parts}] of await this.storage.list({prefix:'pic:'}))if(!used.has(key.slice(4))&&now-at>DAY)await this.storage.delete([key,...partKeys(key.slice(4),parts)]);
 }
 async addPicture(request,hash){
  const bytes=await request.arrayBuffer();
  if(!bytes.byteLength||bytes.byteLength>PICTURE_MAX)return fail(413,'Ein Bild ist zu groß für die Online-Sicherung.');
  const real=[...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(b=>b.toString(16).padStart(2,'0')).join('');
  if(real!==hash)return fail(400,'Das Bild kam unvollständig an.');
  if(await this.storage.get('pic:'+hash))return Response.json({ok:true});
  let total=bytes.byteLength;
  for(const {size} of (await this.storage.list({prefix:'pic:'})).values())total+=size;
  if(total>TOTAL_MAX)return fail(413,'Dein Online-Speicher ist voll (400 MB). Alte Boards löschen schafft nach 30 Tagen Platz.');
  const parts=Math.ceil(bytes.byteLength/CHUNK),keys=partKeys(hash,parts);
  for(let i=0;i<parts;i++)await this.storage.put(keys[i],bytes.slice(i*CHUNK,(i+1)*CHUNK));
  await this.storage.put('pic:'+hash,{size:bytes.byteLength,parts,at:Date.now()});
  return Response.json({ok:true});
 }
 async picture(hash){
  const found=HASH.test(hash)&&await this.storage.get('pic:'+hash);
  if(!found)return fail(404,'Dieses Bild fehlt in der Sicherung.');
  const parts=await Promise.all(partKeys(hash,found.parts).map(key=>this.storage.get(key)));
  return new Response(new Blob(parts),{headers:{'Content-Type':'application/octet-stream','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
 }
}
const partKeys=(hash,parts)=>Array.from({length:parts},(_,i)=>`pic-part:${hash}:${i}`);
