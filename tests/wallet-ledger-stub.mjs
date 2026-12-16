import {WalletLedger} from '../workers/season-votes/index.js';

export function bindLedger(env) {
 const records=new Map();
 const access=map=>({
  get:async key=>map.get(key),
  put:async(key,value)=>{map.set(key,value);},
  delete:async keys=>{for(const key of keys)map.delete(key);},
  list:async({prefix=""}={})=>new Map([...map].filter(([key])=>key.startsWith(prefix)))
 });
 const controls={records,failNext:false};
 const storage={...access(records),async transaction(action){
  const draft=new Map(records);
  await action(access(draft));
  if(controls.failNext){controls.failNext=false;throw Error('Storage unavailable');}
  records.clear();
  for(const [key,value] of draft)records.set(key,value);
 }};
 const ledger=new WalletLedger({storage},env);
 env.WALLET_LEDGER={idFromName:name=>name,get:()=>ledger};
 return controls;
}
