import {test,expect} from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
for(const view of ['week','settings','delay','catchup'])test(view,async({page})=>{
 await page.route('**/*',route=>new URL(route.request().url()).hostname==='127.0.0.1'?route.continue():route.abort());
 await page.goto('/'+view+'.html');await page.evaluate(()=>document.fonts.ready);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 if(view==='delay'){
  await expect(page.locator('#delayDlg')).toBeVisible();
  expect(await page.locator('#delayDlg').evaluate(e=>e.scrollWidth<=e.clientWidth)).toBe(true);
 }
 // a picture for review, not compared: intended design changes shouldn't fail the check
 await page.screenshot({path:test.info().outputPath(view+'.png'),fullPage:true});
});


test('the Anime Cover Quiz plays through five rounds without overflow',async({page})=>{
 const media=Array.from({length:20},(_,i)=>({
  idMal:1000+i,title:{english:'Test Anime '+(i+1)},
  coverImage:{large:'https://s4.anilist.co/test/'+(i+1)+'.svg'}
 }));
 await page.route('https://graphql.anilist.co/**',route=>route.fulfill({
  status:200,contentType:'application/json',body:JSON.stringify({data:{Page:{media}}})
 }));
 await page.route('https://s4.anilist.co/**',route=>route.fulfill({
  status:200,contentType:'image/svg+xml',
  body:'<svg xmlns="http://www.w3.org/2000/svg" width="200" height="280"><rect width="200" height="280" fill="#d4a47e"/></svg>'
 }));
 await page.goto('/cover-game.html');
 await expect(page.locator('#coverPlay')).toBeVisible();
 for(let i=0;i<5;i++){
  await expect(page.locator('#coverChoices .cover-choice')).toHaveCount(4);
  await page.locator('#coverChoices .cover-choice').first().click();
  await expect(page.locator('#coverArt')).toHaveClass(/revealed/);
  await expect(page.locator('#coverNext')).toBeVisible();
  await page.locator('#coverNext').click();
 }
 await expect(page.locator('#coverResult')).toBeVisible();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await page.screenshot({path:test.info().outputPath('cover-quiz-result.png'),fullPage:true});
});

// Buttons: their content always in the middle (CLAUDE.md). Icon-only buttons are measured against their edge,
// text buttons against their padding box; text may sit up to 1.5 px off vertically (the font's own ascent/descent).
// V53/V54: every tool page too, with the site's own data files (outside hosts are cut off, so they show their offline state)
const TOOL_PAGES=['awards.html','tierlist.html','troddl.html','shop.html','museum.html','jeopardy.html','scout.html','tarot.html','trivia.html','synopsis.html','score-duel.html','cover-game.html','season-preview.html','planner.html','wrapped.html','advent.html','wordle-solver.html'];
for(const view of ['week.html','settings.html','catchup.html','boerse.html','season-club.html','games.html','profil.html',...TOOL_PAGES])test('buttons are centred: '+view,async({page})=>{
 await page.route('**/*',route=>new URL(route.request().url()).hostname==='127.0.0.1'?route.continue():route.abort());
 await page.addInitScript(()=>{try{localStorage.setItem('previewGroupCode','visual');}catch{}});
 await page.goto('/'+view);await page.evaluate(()=>document.fonts.ready);await page.waitForTimeout(400);
 await page.evaluate(()=>{const b=document.querySelector('.header-ann');if(b)b.hidden=false;});
 const off=await page.evaluate(()=>{const res=[];
  for(const el of document.querySelectorAll('button, a.pill, a.header-nav-link, [role=button], .round, .club-button')){
   const r=el.getBoundingClientRect();if(r.width<8||r.height<8||!el.offsetParent)continue;const cs=getComputedStyle(el);
   const text=[...el.querySelectorAll('*'),el].some(k=>(k===el||k.offsetParent)&&[...k.childNodes].some(n=>n.nodeType===3&&n.textContent.trim()));
   if(text&&(cs.textAlign==='left'||cs.textAlign==='start')&&!(cs.display.includes('flex')&&cs.justifyContent==='center'))continue;
   // a drawn marker beside the text (::before/::after, e.g. a chevron) is part of the content: not measured, so skipped
   if(['::before','::after'].some(p=>{const v=getComputedStyle(el,p).content;return v&&v!=='none'&&v!=='normal';}))continue;
   const range=document.createRange();range.selectNodeContents(el);const c=range.getBoundingClientRect();if(c.width<1||c.height<1)continue;
   let ix=(r.left+r.right)/2,iy=(r.top+r.bottom)/2;
   if(text){const n=k=>parseFloat(cs[k]);ix=r.left+n('borderLeftWidth')+n('paddingLeft')+(r.width-n('borderLeftWidth')-n('borderRightWidth')-n('paddingLeft')-n('paddingRight'))/2;
    iy=r.top+n('borderTopWidth')+n('paddingTop')+(r.height-n('borderTopWidth')-n('borderBottomWidth')-n('paddingTop')-n('paddingBottom'))/2;}
   const dx=Math.abs((c.left+c.right)/2-ix),dy=Math.abs((c.top+c.bottom)/2-iy);
   if((dx>1&&c.width<r.width-4)||(dy>(text?1.5:1)&&c.height<r.height-4))res.push((el.id||el.className||el.textContent).toString().slice(0,40)+` (${dx.toFixed(1)}, ${dy.toFixed(1)})`);
  }return res;});
 expect(off).toEqual([]);
});

// Accessibility (axe-core, WCAG 2 A/AA): labels, names, roles, keyboard use and text contrast below 4.5:1 fail the check.
for(const view of ['week.html','settings.html','catchup.html','delay.html','boerse.html','season-club.html','games.html','profil.html',...TOOL_PAGES])test('accessible: '+view,async({page})=>{
 await page.route('**/*',route=>new URL(route.request().url()).hostname==='127.0.0.1'?route.continue():route.abort());
 await page.addInitScript(()=>{try{localStorage.setItem('previewGroupCode','visual');}catch{}});
 const blocked=[];page.on('console',m=>{if(/Content Security Policy/.test(m.text()))blocked.push(m.text());});
 await page.goto('/'+view);await page.waitForTimeout(400);
 // V67: style-src has no 'unsafe-inline'; the Plan fixtures are scriptless DOM snapshots, their style attributes come from CSSOM
 if(!['week.html','settings.html','catchup.html','delay.html'].includes(view))expect(blocked).toEqual([]);
 const {violations}=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa']).analyze();
 expect(violations.map(v=>`${v.id} (${v.impact}): ${v.nodes.slice(0,3).map(n=>n.target.join(' ')).join(', ')}`)).toEqual([]);
});

// V53: no tool page scrolls sideways, and each keeps a screenshot for review
for(const view of ['boerse.html','season-club.html','games.html','profil.html',...TOOL_PAGES])test('fits the width: '+view,async({page})=>{
 await page.route('**/*',route=>new URL(route.request().url()).hostname==='127.0.0.1'?route.continue():route.abort());
 await page.addInitScript(()=>{try{localStorage.setItem('previewGroupCode','visual');}catch{}});
 await page.goto('/'+view);await page.evaluate(()=>document.fonts.ready);await page.waitForTimeout(400);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await page.screenshot({path:test.info().outputPath(view.replace('.html','.png')),fullPage:true});
});
