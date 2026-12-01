'use strict';
(() => {
  const link=document.querySelector('.header-hub');
  if(!link)return;
  const normalHref=link.getAttribute('href')||'hub.html';
  const readCode=()=>{
    try{return sessionStorage.getItem('previewGroupCode')||localStorage.getItem('previewGroupCode')||'';}catch{return '';}
  };
  // each look lists the Pinnwand in Cloudflare KV (free plan: 1,000 lists a day for everything): at most every 30 minutes
  let running=false,at=0;
  const due=()=>Date.now()-at>30*60*1000;
  async function refresh(){
    if(running)return;running=true;at=Date.now();
    try{
      const code=readCode();
      if(!code){clear();return;}
      let base='https://anime-season-preview-votes.shigeruhagano.workers.dev';
      try{const config=await fetch('config.json',{cache:'no-cache'});if(config.ok){const value=await config.json();if(typeof value.previewVotesUrl==='string'&&/^https:\/\//.test(value.previewVotesUrl))base=value.previewVotesUrl.replace(/\/$/,'');}}catch{}
      const response=await fetch(base+'/board',{headers:{'X-Group-Code':code},cache:'no-store',signal:AbortSignal.timeout(10000)});
      if(!response.ok){clear();return;}
      const data=await response.json(),now=Date.now();
      const count=Array.isArray(data.notes)?data.notes.filter(note=>Date.parse(note?.until)>now).length:0;
      if(!count){clear();return;}
      let badge=link.querySelector('.header-hub-badge');
      if(!badge){badge=document.createElement('span');badge.className='header-hub-badge';badge.setAttribute('aria-hidden','true');link.append(badge);}
      badge.textContent=count>9?'9+':String(count);
      link.href='hub.html#board';
      link.title=count===1?'Pinnwand: 1 aktive Notiz':'Pinnwand: '+count+' aktive Notizen';
      link.setAttribute('aria-label',link.title+' · im Hub öffnen');
    }catch{clear();}
    finally{running=false;}
  }
  function clear(){
    link.querySelector('.header-hub-badge')?.remove();
    link.href=normalHref;link.title='Mein Hub öffnen';link.setAttribute('aria-label','Mein Hub');
  }
  refresh();
  addEventListener('focus',()=>{if(due())refresh();});
  addEventListener('storage',event=>{if(event.key==='previewGroupCode')refresh();});
  document.addEventListener('visibilitychange',()=>{if(!document.hidden&&due())refresh();});
  setInterval(()=>{if(!document.hidden&&due())refresh();},5*60*1000);
})();
