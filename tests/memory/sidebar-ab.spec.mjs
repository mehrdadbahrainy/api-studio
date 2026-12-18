import {test,expect} from '@playwright/test';
import {writePerformance} from '../performance/report.mjs';
import {seedSidebarWorkspace} from '../helpers/sidebar-workspace.mjs';
test.skip(!['before','after'].includes(process.env.API_STUDIO_SIDEBAR_AB),'Dedicated same-run sidebar comparison');
const arm=process.env.API_STUDIO_SIDEBAR_AB,key='api-studio.workspace.v1';
const metrics=['TaskDuration','ScriptDuration','LayoutDuration','RecalcStyleDuration'];
for(const size of [13,503,2000])test('sidebar A/B '+arm+' '+size,async({page,browser})=>{
 test.setTimeout(240000);
 await page.setViewportSize({width:1280,height:850});await page.goto('/');
 await seedSidebarWorkspace(page,size,'AB');
 await expect(page.locator('.request-nav')).toHaveCount(size);
 await expect(page.locator('.request-name-input')).toHaveValue('AB request 0');
 await expect(page.locator('.open-request-tab')).toHaveCount(1);
 const cdp=await page.context().newCDPSession(page);await cdp.send('Performance.enable',{timeDomain:'timeTicks'});
 const values={},errors=[];const onError=e=>errors.push(e.name);page.on('pageerror',onError);
 const add=(k,v)=>{expect(Number.isFinite(v)&&v>=0).toBe(true);(values[k]??=[]).push(v);};
 const snap=async()=>Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map(m=>[m.name,m.value]));
 const paint=()=>page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
 const settle=()=>page.evaluate(async()=>{await Promise.all(document.querySelector('.app-shell').getAnimations().map(a=>a.finished.catch(()=>{})));});
 const dom={};
 async function measure(name,selector,predicate,record){
  const before=await snap();
  const result=await page.evaluate(async({selector,predicate})=>{
   const el=document.querySelector(selector);if(!el)throw Error('Missing target '+selector);
   const start=performance.now();el.click();
   // Angular's normal event path, without role queries. Check semantic state
   // at microtask checkpoints and frames; bounded timeout on failure.
   const ready=()=>{
    const tabs=document.querySelectorAll('.open-request-tab').length,dialog=document.querySelector('.close-tab-dialog');
    const collapsed=document.querySelector('.sidebar').classList.contains('is-collapsed');
    if(predicate==='collapse')return collapsed;
    if(predicate==='expand')return !collapsed;
    if(predicate==='open')return tabs===2&&document.querySelector('.request-name-input').value==='Untitled request';
    if(predicate==='close')return !!dialog&&!!dialog.querySelector('.close-discard');
    return tabs===1&&!dialog;
   };
   await Promise.resolve();
   while(!ready()){
    if(performance.now()-start>10000)throw Error('State timeout '+predicate);
    await new Promise(r=>requestAnimationFrame(r));
   }
   const dom=performance.now()-start;
   await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
   return {dom,frames:performance.now()-start};
  },{selector,predicate});
  const after=await snap();
  if(record){add(name+'.domMs',result.dom);add(name+'.twoRafMs',result.frames);for(const k of metrics)add(name+'.'+k,(after[k]-before[k])*1000);}
 }
 try{
  for(let i=0;i<25;i++){
   const record=i>=5;
   await measure('collapse','.sidebar-toggle','collapse',record);await settle();
   await expect(page.locator('.request-nav')).toHaveCount(arm==='before'?size:0);
   dom.collapsed=await page.evaluate(()=>document.getElementsByTagName('*').length);
   await measure('hiddenOpen','.new-request-tab','open',record);
   await measure('hiddenClose','.open-request-tab.active .close-request-tab','close',record);
   await measure('hiddenDiscard','.close-discard','discard',record);
   await measure('expand','.sidebar-toggle','expand',record);await settle();
   await expect(page.locator('.request-nav')).toHaveCount(size);
   dom.expanded=await page.evaluate(()=>document.getElementsByTagName('*').length);
   await measure('visibleOpen','.new-request-tab','open',record);
   await measure('visibleClose','.open-request-tab.active .close-request-tab','close',record);
   await measure('visibleDiscard','.close-discard','discard',record);
   await paint();
  }
  expect(errors).toEqual([]);expect(Object.keys(values)).toHaveLength(48);expect(Object.values(values).every(v=>v.length===20)).toBe(true);
  expect(await page.evaluate(key=>JSON.parse(localStorage.getItem(key)).collections[0].requests.length,key)).toBe(size);
 }finally{
  await writePerformance('sidebar-ab-'+arm+'-'+size,values,{arm,sourceRef:arm==='before'?'375b8ec8307696aa291d9a0700f8f7a2ad49954e':process.env.GITHUB_SHA,browser:browser.version(),savedRequestCount:size,dom,pageErrors:errors.length,clock:'Same runner sequential old/new production builds; programmatic event to observed DOM predicate and two rAF, CDP metrics overlap, excludes role queries. Transition settling outside window; not actual presentation.'});
  page.off('pageerror',onError);await cdp.send('Performance.disable').catch(()=>{});await cdp.detach().catch(()=>{});
 }
});
