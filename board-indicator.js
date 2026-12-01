'use strict';
(() => {
  const link=document.querySelector('.header-hub');
  if(!link)return;
  const normalHref=link.getAttribute('href')||'hub.html';
  const CACHE_KEY='board.cache',CACHE_TTL=5*60*1000;
  const readCode=()=>{
    try{return sessionStorage.getItem('previewGroupCode')||localStorage.getItem('previewGroupCode')||'';}catch{return '';}
  };
  const readCache=()=>{
    try{const c=JSON.parse(localStorage.getItem(CACHE_KEY)||'null');return c&&typeof c.at==='number'&&Array.isArray(c.data?.notes)?c:null;}catch{return null;}
  };
  const writeCache=data=>{
    try{localStorage.setItem(CACHE_KEY,JSON.stringify({at:Date.now(),data}));}catch{}
  };
  let basePromise=null;
  const getBase=()=>basePromise||(basePromise=(async()=>{
    let base='https://anime-season-preview-votes.shigeruhagano.workers.dev';
    try{const value=typeof config==='function'?await config():await(await fetch('config.json',{cache:'no-cache'})).json();if(typeof value?.previewVotesUrl==='string'&&/^https:\/\//.test(value.previewVotesUrl))base=value.previewVotesUrl.replace(/\/$/,'');}catch{}
    return base;
  })());
  function render(data){
    const now=Date.now();
    const count=Array.isArray(data?.notes)?data.notes.filter(note=>Date.parse(note?.until)>now).length:0;
    if(!count){clear();return;}
    let badge=link.querySelector('.header-hub-badge');
    if(!badge){badge=document.createElement('span');badge.className='header-hub-badge';badge.setAttribute('aria-hidden','true');link.append(badge);}
    badge.textContent=count>9?'9+':String(count);
    link.href='hub.html#board';
    link.title=count===1?'Pinnwand: 1 aktive Notiz':'Pinnwand: '+count+' aktive Notizen';
    link.setAttribute('aria-label',link.title+' · im Hub öffnen');
  }
  let running=false;
  async function refresh(force=false){
    if(running)return;
    const code=readCode();
    if(!code){clear();return;}
    if(!force){
      const cached=readCache();
      if(cached&&Date.now()-cached.at<CACHE_TTL){render(cached.data);return;}
    }
    running=true;
    try{
      const base=await getBase();
      const response=await fetch(base+'/board',{headers:{'X-Group-Code':code},cache:'no-store',signal:AbortSignal.timeout(10000)});
      if(!response.ok){clear();return;}
      const data=await response.json();
      writeCache(data);
      render(data);
    }catch{clear();}
    finally{running=false;}
  }
  function clear(){
    link.querySelector('.header-hub-badge')?.remove();
    link.href=normalHref;link.title='Mein Hub öffnen';link.setAttribute('aria-label','Mein Hub');
  }
  refresh();
  addEventListener('storage',event=>{
    if(event.key==='previewGroupCode')refresh(true);
    else if(event.key===CACHE_KEY){const cached=readCache();if(cached)render(cached.data);else refresh(true);}
  });
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh();});
  setInterval(()=>{if(!document.hidden)refresh();},10*60*1000);
})();
