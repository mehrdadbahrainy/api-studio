import {test,expect} from '@playwright/test';
import {performance} from 'node:perf_hooks';
import {writePerformance} from '../performance/report.mjs';
test.skip(process.env.API_STUDIO_PERFORMANCE!=='1','Dedicated renderer profiling only');
const key='api-studio.workspace.v1',base='http://127.0.0.1:4311';
const durationMetrics=['TaskDuration','ScriptDuration','LayoutDuration','RecalcStyleDuration','V8CompileDuration'];
const countMetrics=['LayoutCount','RecalcStyleCount'];
const metricNames=[...durationMetrics,...countMetrics];
const paint=page=>page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
function fixture(size){
 return {version:1,collections:[{id:'c',name:'Performance fixture',requests:Array.from({length:size},(_,i)=>({id:'r'+i,collectionId:'c',name:'Profile request '+i,method:'GET',url:base+'/echo?i='+i,params:[],headers:[],bodyMode:'none',body:'',formData:[],authMode:'none',bearerToken:'',basicUsername:'',basicPassword:''}))}],environments:[],selectedEnvironmentId:null,history:[]};
}
async function seed(page,size,state){
 await page.goto('/');
 await page.evaluate(({key,value})=>localStorage.setItem(key,JSON.stringify(value)),{key,value:fixture(size)});
 await page.reload();
 await expect(page.getByRole('textbox',{name:'Request name'})).toHaveValue('Profile request 0');
 await expect(page.locator('.request-nav')).toHaveCount(size);
 await page.locator('.request-nav').last().click();
 await expect(page.getByRole('textbox',{name:'Request name'})).toHaveValue('Profile request '+(size-1));
 await page.getByRole('tab',{name:'Open Profile request 0',exact:true}).click();
 if(state==='hidden'){
  await page.getByRole('button',{name:'Collapse sidebar',exact:true}).click();
  await expect(page.locator('.sidebar-scroll')).toBeHidden();
  await expect(page.locator('.request-nav')).toHaveCount(0);
 }else if(state==='unmounted'){
  await page.getByRole('button',{name:'Collapse all collections'}).click();
  await expect(page.locator('.request-nav')).toHaveCount(0);
 }
 // Complete the existing 150ms sidebar grid transition before measuring.
 await page.evaluate(async()=>{await Promise.all(document.querySelector('.app-shell').getAnimations().map(a=>a.finished.catch(()=>{})));});
 await paint(page);
}
async function click(page,selector,mode){
 const el=page.locator(selector);
 if(mode==='trusted')await el.click();
 else await el.evaluate(node=>node.click());
}
async function verifyState(page,size,state){
 await expect(page.locator('.request-nav')).toHaveCount(state==='unmounted'||state==='hidden'?0:size);
 if(state==='hidden')await expect(page.locator('.sidebar-scroll')).toBeHidden();
 else await expect(page.locator('.sidebar-scroll')).toBeVisible();
}
for(const size of [13,503,2000])for(const state of ['expanded','hidden','unmounted']){
 test('renderer profile '+size+' '+state,async({page,browser})=>{
  test.setTimeout(240000);
  await seed(page,size,state);
  const cdp=await page.context().newCDPSession(page);
  await cdp.send('Performance.enable',{timeDomain:'timeTicks'});
  const measurements={},counts={},profiles={};
  const pageErrors=[];const onError=e=>pageErrors.push(e.name);page.on('pageerror',onError);
  const tabs=page.getByRole('tablist',{name:'Open requests'}).getByRole('tab');
  const field=page.getByRole('textbox',{name:'Request name'});
  async function metrics(){
   const data=Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map(m=>[m.name,m.value]));
   for(const k of metricNames)if(!Number.isFinite(data[k]))throw Error('Missing CDP metric '+k);
   return data;
  }
  async function measure(name,record,fn){
   const before=await metrics(),start=performance.now();
   await fn();await paint(page);
   const elapsed=performance.now()-start,after=await metrics();
   if(!record)return;
   (measurements[name+'.wall']??=[]).push(elapsed);
   for(const k of metricNames){
    const value=after[k]-before[k];
    if(!Number.isFinite(value)||value<0)throw Error('Invalid metric delta '+k);
    if(durationMetrics.includes(k))(measurements[name+'.'+k]??=[]).push(value*1000);
    else (counts[name+'.'+k]??=[]).push(value);
   }
  }
  async function cycle(mode,i,record){
   const prefix=mode+'.';
   await measure(prefix+'open',record,async()=>{
    await click(page,'.new-request-tab',mode);
    await expect(tabs).toHaveCount(3);await expect(field).toHaveValue('Untitled request');
   });
   await measure(prefix+'close',record,async()=>{
    await click(page,'.open-request-tab.active .close-request-tab',mode);
    await expect(page.getByRole('button',{name:'Discard changes'})).toBeVisible();
   });
   await measure(prefix+'discard',record,async()=>{
    await click(page,'.close-discard',mode);
    await expect(tabs).toHaveCount(2);
   });
   const target=i%2?'Profile request 0':'Profile request '+(size-1);
   const prior=i%2?'Profile request '+(size-1):'Profile request 0';
   await page.getByRole('tab',{name:'Open '+prior,exact:true}).click();
   await paint(page);
   await measure(prefix+'switch',record,async()=>{
    const el=page.getByRole('tab',{name:'Open '+target,exact:true});
    if(mode==='trusted')await el.click();else await el.evaluate(e=>e.click());
    await expect(field).toHaveValue(target);
   });
  }
  try{
   for(const mode of ['trusted','programmatic']){
    for(let i=0;i<5;i++)await cycle(mode,i,false);
    for(let i=0;i<20;i++)await cycle(mode,i,true);
    await verifyState(page,size,state);
   }
   // Profile separately: sampling overhead must not contaminate baseline timings.
   // Return only aggregate function names and sampled self-time, not raw profiles.
   await cdp.send('Profiler.enable');await cdp.send('Profiler.setSamplingInterval',{interval:500});
   await cdp.send('Profiler.start');
   try{for(let i=0;i<20;i++)await cycle('programmatic',i,false);}
   finally{
    const {profile}=await cdp.send('Profiler.stop');
    const nodes=new Map(profile.nodes.map(n=>[n.id,n]));
    const totals=new Map();let totalUs=0;
    for(let i=0;i<(profile.samples??[]).length;i++){
     const n=nodes.get(profile.samples[i]),us=profile.timeDeltas?.[i]??0;
     if(!n||us<0)continue;
     const f=n.callFrame,name=f.functionName||'(anonymous)';
     const kind=!f.url?'runtime':f.url.includes('127.0.0.1:4200')?'application':f.url.startsWith('pptr:')||f.url.startsWith('playwright:')?'automation':'other';
     const k=kind+':'+name;totals.set(k,(totals.get(k)??0)+us);totalUs+=us;
    }
    profiles.programmatic={sampleCount:profile.samples?.length??0,totalSampledUs:totalUs,topSelfTime:[...totals].sort((a,b)=>b[1]-a[1]).slice(0,30).map(([name,us])=>({name,us}))};
    await cdp.send('Profiler.disable');
   }
   expect(pageErrors).toEqual([]);
   expect(Object.values(measurements).every(v=>v.length===20)).toBe(true);
   await verifyState(page,size,state);
   expect(await page.evaluate(key=>JSON.parse(localStorage.getItem(key)).collections[0].requests.length,key)).toBe(size);
  }finally{
   const dom=await page.evaluate(()=>({nodes:document.getElementsByTagName('*').length,requestRows:document.querySelectorAll('.request-nav').length,sidebarDisplay:getComputedStyle(document.querySelector('.sidebar-scroll')).display})).catch(()=>null);
   await writePerformance('renderer-'+size+'-'+state,measurements,{browser:browser.version(),savedRequestCount:size,state,dom,counts,profiles,pageErrors:pageErrors.length,clock:'Wall includes automation/assertions/two rAF; CDP cumulative renderer main-thread deltas include other work during window, durations may overlap, not additive. Programmatic click bypasses physical input/actionability. CPU profile separate and sampled; minified function names not source attribution.'});
   page.off('pageerror',onError);await cdp.send('Performance.disable').catch(()=>{});await cdp.detach().catch(()=>{});
  }
 });
}
