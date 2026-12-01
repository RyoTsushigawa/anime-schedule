'use strict';
(() => {
  const $=id=>document.getElementById(id);
  const enabledKey=person=>'hub.cloud.enabled:'+person;
  const stampKey=person=>'hub.cloud.localAt:'+person;
  const storageGet=key=>{try{return localStorage.getItem(key);}catch{return null;}};
  const storageSet=(key,value)=>{try{localStorage.setItem(key,value);}catch{}};
  const status=text=>{const n=$('hubSyncStatus');if(n)n.textContent=text;};
  const selected=()=> $('hubSyncPerson')?.value||'';
  const localPeople=()=>{
    const out=[];
    for(const key of ['ownPerson','previewVotePerson','soloPerson'])try{const value=localStorage.getItem(key);if(value)out.push(value);}catch{}
    try{const values=JSON.parse(localStorage.getItem('people')||'[]');if(Array.isArray(values))out.push(...values);}catch{}
    return out.filter(x=>typeof x==='string'&&x.trim());
  };
  const allTools=['catchup','preview','planner','awards','tierlist','wrapped','boerse','troddl','advent','games'];
  async function config(){
    try{const r=await fetch('config.json',{cache:'no-cache'});return r.ok?await r.json():{};}catch{return {};}
  }
  async function apiUrl(){
    const c=await config();const url=typeof c.previewVotesUrl==='string'?c.previewVotesUrl:'https://anime-season-preview-votes.shigeruhagano.workers.dev';
    return url.replace(/\/$/,'');
  }
  async function request(person,method,preferences){
    const url=await apiUrl(),headers={...Identity.headers(person)};
    if(method==='POST')headers['Content-Type']='application/json';
    const response=await fetch(url+'/hub-preferences'+(method==='GET'?'?person='+encodeURIComponent(person):''),{
      method,headers,cache:'no-store',signal:AbortSignal.timeout(12000),
      ...(method==='POST'&&{body:JSON.stringify({person,preferences})})
    });
    const data=await response.json().catch(()=>({}));
    if(!response.ok)throw new Error(data.error||'Speicherdienst antwortet '+response.status);
    return data;
  }
  function setIdentity(){
    const person=selected(),box=$('hubSyncIdentity');
    box.replaceChildren();
    if(!person){status('Wähle die Person, deren Hub du synchronisieren willst.');return;}
    Identity.draw(box,person,()=>setIdentity());
    $('hubSyncNow').disabled=!Identity.canAct(person);
    status(Identity.canAct(person)?'Bereit zum Synchronisieren.':'Bitte mit dem passenden Listen-Konto anmelden oder die PIN eingeben.');
  }
  async function synchronize(){
    const person=selected();if(!person)return;
    await Identity.ready;
    if(!Identity.canAct(person)){setIdentity();return;}
    const button=$('hubSyncNow');button.disabled=true;status('Einstellungen werden verglichen …');
    try{
      const remote=await request(person,'GET');
      const remotePrefs=remote.preferences;
      const localAt=Number(storageGet(stampKey(person)))||0;
      const remoteAt=Date.parse(remotePrefs?.updatedAt)||0;
      let savedAt=remoteAt;
      if(remotePrefs&&localAt>remoteAt){
        const saved=await request(person,'POST',window.HubLayout.capture());
        savedAt=Date.parse(saved.preferences?.updatedAt)||Date.now();
        status('Deine neuere Anordnung wurde auf diesem Gerät gespeichert.');
      }else if(remotePrefs){
        if(!window.HubLayout.apply(remotePrefs))throw new Error('Diese Hub-Einstellungen können nicht gelesen werden.');
        status('Die gespeicherte Anordnung wurde auf dieses Gerät geladen.');
      }else{
        const saved=await request(person,'POST',window.HubLayout.capture());
        savedAt=Date.parse(saved.preferences?.updatedAt)||Date.now();
        status('Diese Anordnung ist jetzt für dich gespeichert.');
      }
      storageSet(enabledKey(person),'1');
      storageSet(stampKey(person),String(savedAt||Date.now()));
      setIdentity();
    }catch(error){status('Nicht synchronisiert: '+String(error?.message||error));}
    finally{button.disabled=!Identity.canAct(person);}
  }
  $('hubSync').addEventListener('click',async()=>{
    const panel=$('hubSyncPanel');panel.hidden=!panel.hidden;
    if(panel.hidden)return;
    await Identity.ready;
    const people=[...new Set([...Identity.myPeople(),...localPeople()])];
    const select=$('hubSyncPerson'),previous=select.value,preferred=Identity.myPeople()[0]||localPeople()[0]||'';
    select.replaceChildren();
    for(const person of people){const option=document.createElement('option');option.value=person;option.textContent=person;select.append(option);}
    if(people.includes(previous))select.value=previous;else if(people.includes(preferred))select.value=preferred;
    if(!people.length){status('In diesem Browser ist noch keine Person ausgewählt. Öffne zuerst den Plan und wähle Solo oder Gruppe.');return;}
    setIdentity();
    try{if(storageGet(enabledKey(select.value))==='1'&&Identity.canAct(select.value))synchronize();}catch{}
  });
  $('hubSyncPerson').addEventListener('change',()=>{setIdentity();const person=selected();if(storageGet(enabledKey(person))==='1'&&Identity.canAct(person))synchronize();});
  $('hubSyncNow').addEventListener('click',synchronize);
  addEventListener('focus',()=>{if(!$('hubSyncPanel').hidden)Identity.ready.then(setIdentity);});
  $('hubSyncOff').addEventListener('click',()=>{
    const person=selected();try{localStorage.removeItem(enabledKey(person));}catch{}
    status('Automatisches Speichern ist ausgeschaltet. Bereits gespeicherte Einstellungen bleiben abrufbar.');
  });
  let timer=0;
  addEventListener('hub-layout-changed',()=>{
    const person=selected();
    if(!person||storageGet(enabledKey(person))!=='1'||!Identity.canAct(person))return;
    storageSet(stampKey(person),String(Date.now()));
    clearTimeout(timer);status('Änderung wird gespeichert …');
    timer=setTimeout(async()=>{
      try{
        const saved=await request(person,'POST',window.HubLayout.capture());
        storageSet(stampKey(person),String(Date.parse(saved.preferences?.updatedAt)||Date.now()));
        status('Änderung synchronisiert.');
      }catch(error){status('Änderung nur lokal gespeichert: '+String(error?.message||error));}
    },900);
  });
})();
