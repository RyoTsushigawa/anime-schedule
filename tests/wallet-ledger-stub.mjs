import {WalletLedger} from '../workers/season-votes/index.js';

export function bindLedger(env) {
 const ledgers=new Map(),make=()=>{
  const records=new Map();
  const access=map=>({
   get:async key=>map.get(key),
   put:async(key,value)=>{map.set(key,value);},
   delete:async keys=>{for(const key of keys)map.delete(key);},
   list:async({prefix=""}={})=>new Map([...map].filter(([key])=>key.startsWith(prefix)))
  });
  const storage={...access(records),async transaction(action){
   const draft=new Map(records);
   await action(access(draft));
   if(controls.failNext){controls.failNext=false;throw Error('Storage unavailable');}
   records.clear();
   for(const [key,value] of draft)records.set(key,value);
  }};
  return {records,ledger:new WalletLedger({storage},env)};
 };
 // one ledger per name, like Durable Objects; the tests' "records" are the real one's (anime-boerse)
 const of=name=>{if(!ledgers.has(name))ledgers.set(name,make());return ledgers.get(name);};
 const controls={failNext:false,of:name=>of(name).records};
 env.WALLET_LEDGER={idFromName:name=>name,get:name=>of(name).ledger};
 controls.records=of('anime-boerse').records;
 return controls;
}
