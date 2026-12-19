import {expect} from '@playwright/test';
import {collectRendererSample,collectConnectedNodes,collectDetachedNodeSummary,growthWindows} from '../memory/renderer-metrics.mjs';
import {writePerformance} from '../performance/report.mjs';

// Keep diagnostic overhead outside the measured interval where possible.
// No element handles, raw heap snapshots, or workspace secrets retained.
export async function sidebarLifecycle(page,{size,count,name,runtime,nativeSample}){
 const cdp=await page.context().newCDPSession(page);
 const checkpoints=[0,Math.floor(count/4),Math.floor(count/2),Math.floor(count*3/4),count];
 const samples=[],values={},errors=[],scrollTrace=[];let completed=0,expandedBaseline=null,collapsedBaseline=null;
 const onError=e=>errors.push(e.name);page.on('pageerror',onError);
 const add=(k,v)=>{if(!Number.isFinite(v)||v<0)throw Error('Invalid sidebar timing '+k);(values[k]??=[]).push(v);};
 const paint=()=>page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
 const settle=()=>page.evaluate(async()=>{await Promise.all(document.querySelector('.app-shell').getAnimations().map(a=>a.finished.catch(()=>{})));});
 const snapshot=async()=>Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map(m=>[m.name,m.value]));
 const metrics=['TaskDuration','ScriptDuration','LayoutDuration','RecalcStyleDuration'];
 async function toggle(collapsed,record){
  const trace=!record&&scrollTrace.length<16;
  const before=await snapshot();
  const result=await page.evaluate(async({collapsed,size,trace})=>{
   const button=document.querySelector('.sidebar-toggle'),scroll=document.querySelector('.sidebar-scroll');
   if(!button||!scroll)throw Error('Missing sidebar');
   const geometry=()=>({top:scroll.scrollTop,height:scroll.clientHeight,scrollHeight:scroll.scrollHeight,width:scroll.clientWidth,anchor:getComputedStyle(scroll).overflowAnchor,headingHeight:scroll.querySelector('.sidebar-heading')?.getBoundingClientRect().height??null});
   const stages=trace?{before:geometry()}:null;
   const start=performance.now();button.click();await Promise.resolve();
   const ready=()=>button.getAttribute('aria-expanded')===String(!collapsed)&&scroll.querySelectorAll('.request-nav').length===(collapsed?0:size);
   while(!ready()){
    if(performance.now()-start>10000)throw Error('Sidebar state timeout');
    await new Promise(r=>requestAnimationFrame(r));
   }
   const dom=performance.now()-start;
   if(stages)stages.domReady=geometry();
   await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
   const frames=performance.now()-start;
   if(stages)stages.twoRaf=geometry();
   return {dom,frames,descendants:scroll.getElementsByTagName('*').length,stages};
  },{collapsed,size,trace});
  const after=await snapshot(),prefix=collapsed?'collapse':'expand';
  if(collapsed&&result.descendants!==0)throw Error('Collapsed view still mounted');
  if(record){add(prefix+'.domMs',result.dom);add(prefix+'.twoRafMs',result.frames);for(const k of metrics)add(prefix+'.'+k,(after[k]-before[k])*1000);}
  await settle();
  if(trace){
   const settled=await page.evaluate(()=>{const s=document.querySelector('.sidebar-scroll');return {top:s.scrollTop,height:s.clientHeight,scrollHeight:s.scrollHeight,width:s.clientWidth,anchor:getComputedStyle(s).overflowAnchor,headingHeight:s.querySelector('.sidebar-heading')?.getBoundingClientRect().height??null};});
   scrollTrace.push({collapsed,...result.stages,settled});
  }
 }
 async function sample(cycle,state){
  await paint();
  const renderer=await collectRendererSample(cdp,state+'-'+cycle);
  const connectedNodes=await collectConnectedNodes(page);
  const detached=await collectDetachedNodeSummary(cdp);
  const dom=await page.evaluate(()=>({elements:document.getElementsByTagName('*').length,rows:document.querySelectorAll('.request-nav').length,scrollTop:document.querySelector('.sidebar-scroll').scrollTop}));
  const native=nativeSample?await nativeSample():undefined;
  const result={cycle,state,renderer:{...renderer,connectedNodes},detached,dom,native};
  samples.push(result);return result;
 }
 const verify=async offset=>{
  const actual=await page.evaluate(()=>({scrollTop:document.querySelector('.sidebar-scroll').scrollTop,rows:document.querySelectorAll('.request-nav').length,filter:document.querySelector('[aria-label="Filter requests"]').value,selected:document.querySelector('.request-name-input').value}));
  if(actual.scrollTop!==offset)console.log('SIDEBAR_SCROLL_MISMATCH '+JSON.stringify({expected:offset,actual,completed,scrollTrace:scrollTrace.slice(-4)}));
  expect(actual).toEqual({scrollTop:offset,rows:size,filter:'',selected:'Lifecycle request 0'});
 };
 let offset=0;
 try{
  await cdp.send('Performance.enable',{timeDomain:'timeTicks'});
  await expect(page.locator('.request-nav')).toHaveCount(size);
  await expect(page.locator('.request-name-input')).toHaveValue('Lifecycle request 0');
  offset=await page.locator('.sidebar-scroll').evaluate(el=>{el.scrollTop=1800;return el.scrollTop;});
  if(size>=503)expect(offset).toBeGreaterThan(1000);
  for(let i=0;i<5;i++){await toggle(true,false);await toggle(false,false);await verify(offset);}
  expandedBaseline=await sample(0,'expanded');await toggle(true,false);
  collapsedBaseline=await sample(0,'collapsed');await toggle(false,false);await verify(offset);
  for(let i=1;i<=count;i++){
   await toggle(true,true);
   if(checkpoints.includes(i))await sample(i,'collapsed');
   await toggle(false,true);await verify(offset);completed=i;
   if(checkpoints.includes(i))await sample(i,'expanded');
  }
  expect(completed).toBe(count);expect(Object.keys(values)).toHaveLength(12);
  expect(Object.values(values).every(v=>v.length===count)).toBe(true);
  for(const state of ['expanded','collapsed']){
   const group=samples.filter(s=>s.state===state);
   expect(group.map(s=>s.cycle)).toEqual(checkpoints);
   const baseline=state==='expanded'?expandedBaseline:collapsedBaseline;
   for(const s of group){
    expect(s.dom.rows).toBe(state==='expanded'?size:0);
    expect(s.dom.elements).toBe(baseline.dom.elements);
    expect(s.renderer.connectedNodes).toBe(baseline.renderer.connectedNodes);
    expect(s.renderer.documents).toBe(baseline.renderer.documents);
    // Detached census is diagnostic when unsupported; report availability.
    // Do not mistake a missing census for zero detached roots.
   }
  }
  expect(errors).toEqual([]);
 }finally{
  const growth={};
  for(const state of ['expanded','collapsed']){
   const group=samples.filter(s=>s.state===state);
   const extract={heap:s=>s.renderer.heapUsedBytes,nodes:s=>s.renderer.nodes,listeners:s=>s.renderer.listeners,connected:s=>s.renderer.connectedNodes,documents:s=>s.renderer.documents};
   if(nativeSample)Object.assign(extract,{webviewPrivate:s=>s.native.webview.privateBytes,hostPrivate:s=>s.native.host.privateBytes,webviewHandles:s=>s.native.webview.handles});
   if(group.length>=3)growth[state]=Object.fromEntries(Object.entries(extract).map(([k,get])=>[k,growthWindows(group.map(s=>({cycle:s.cycle,value:get(s)})),'value')]));
  }
  const taskBudget={};
  for(const op of ['collapse','expand']){
   const v=values[op+'.TaskDuration']??[];
   taskBudget[op]={windows:v.length,over50ms:v.filter(x=>x>50).length,over100ms:v.filter(x=>x>100).length};
  }
  await writePerformance(name,values,{runtime,savedRequestCount:size,count,completed,offset,samples,growth,taskBudget,scrollTrace,pageErrors:errors.length,clock:'Programmatic event to DOM predicate and two rAF; CDP cumulative task duration windows are not individual long tasks; 50/100ms counts diagnostic, not release thresholds. Transition settlement and GC sampling outside timings. Same-state comparisons after forced GC; native private bytes are not JS heap. No raw workspace data.'});
  page.off('pageerror',onError);await cdp.send('Performance.disable').catch(()=>{});await cdp.detach().catch(()=>{});
 }
}
