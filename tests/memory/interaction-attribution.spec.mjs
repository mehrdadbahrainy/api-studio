import {test,expect} from '@playwright/test';
import {performance} from 'node:perf_hooks';
import {writePerformance} from '../performance/report.mjs';
test.skip(process.env.API_STUDIO_PERFORMANCE!=='1','Dedicated interaction attribution only');
const key='api-studio.workspace.v1';
const metrics=['TaskDuration','ScriptDuration','LayoutDuration','RecalcStyleDuration'];
const paint=page=>page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
function fixture(size){
 return {version:1,collections:[{id:'c',name:'Performance fixture',requests:Array.from({length:size},(_,i)=>({id:'r'+i,collectionId:'c',name:'Profile request '+i,method:'GET',url:'http://127.0.0.1:4311/echo?i='+i,params:[],headers:[],bodyMode:'none',body:'',formData:[],authMode:'none',bearerToken:'',basicUsername:'',basicPassword:''}))}],environments:[],selectedEnvironmentId:null,history:[]};
}
async function setup(page,size,state){
 await page.setViewportSize({width:1280,height:850});
 await page.goto('/');
 await page.evaluate(({key,value})=>localStorage.setItem(key,JSON.stringify(value)),{key,value:fixture(size)});
 await page.reload();
 await expect(page.locator('.request-name-input')).toHaveValue('Profile request 0');
 await expect(page.locator('.request-nav')).toHaveCount(size);
 await page.locator('.request-nav').last().click();
 await expect(page.locator('.request-name-input')).toHaveValue('Profile request '+(size-1));
 await page.locator('.open-tab-select').first().click();
 if(state==='hidden'||state==='hidden-unmounted'){
  if(state==='hidden-unmounted')await page.getByRole('button',{name:'Collapse all collections'}).click();
  await page.getByRole('button',{name:'Collapse sidebar',exact:true}).click();
 }else if(state==='unmounted')await page.getByRole('button',{name:'Collapse all collections'}).click();
 await page.evaluate(async()=>{await Promise.all(document.querySelector('.app-shell').getAnimations().map(a=>a.finished.catch(()=>{})));});
 await paint(page);
}
// Fixed selectors for test instrumentation. Role/name assertions remain outside
// measured windows; do not remove accessibility from the product.
const actions={
 open:{selector:'.new-request-tab',condition:'open'},
 close:{selector:'.open-request-tab.active .close-request-tab',condition:'close'},
 discard:{selector:'.close-discard',condition:'discard'},
 switch:{selector:'.open-request-tab:not(.active) .open-tab-select',condition:'switch'}
};
async function installProbe(page){
 await page.evaluate(()=>{
  // One reusable bounded probe. No element handles or entries retained between actions.
  window.__qaInteractionProbe={
   arm(selector,condition){
    if(this.pending)throw Error('Probe already armed');
    const target=document.querySelector(selector);
    if(!target)throw Error('Missing interaction target '+selector);
    const previous=document.querySelector('.request-name-input').value;
    const next=condition==='switch'?target.getAttribute('aria-label').slice(5):null;
    let start=null,domReady=null,dispatchEnd=null,trusted=null,observer=null,timer=null,raf1=null,raf2=null,done=false,resolve,reject;
    const promise=new Promise((a,b)=>{resolve=a;reject=b;});
    // Attach rejection handler immediately, even before the CDP input round trip.
    promise.catch(()=>{});
    const cleanup=()=>{clearTimeout(timer);observer?.disconnect();document.removeEventListener('click',capture,true);if(raf1!==null)cancelAnimationFrame(raf1);if(raf2!==null)cancelAnimationFrame(raf2);};
    const fail=e=>{if(done)return;done=true;cleanup();reject(e);};
    const ready=()=>{
     const field=document.querySelector('.request-name-input');
     const tabs=document.querySelectorAll('.open-request-tab').length;
     const dialog=document.querySelector('.close-tab-dialog');
     if(condition==='open')return tabs===3&&field?.value==='Untitled request'&&!dialog;
     if(condition==='close')return !!dialog&&!!dialog.querySelector('.close-discard')&&tabs===3;
     if(condition==='discard')return tabs===2&&!dialog&&field?.value!=='Untitled request';
     return tabs===2&&!dialog&&field?.value===next&&next!==previous;
    };
    const check=()=>{
     if(done||start===null||domReady!==null||!ready())return;
     domReady=performance.now();
     observer?.disconnect();
     raf1=requestAnimationFrame(()=>{
      const first=performance.now();
      raf2=requestAnimationFrame(()=>{
       const second=performance.now();
       if(!ready()){fail(Error('Interaction state changed before second frame'));return;}
       done=true;cleanup();
       resolve({eventToDomMs:domReady-start,eventToFirstRafMs:first-start,eventToSecondRafMs:second-start,dispatchToMicrotaskMs:dispatchEnd===null?null:dispatchEnd-start,trusted});
      });
     });
    };
    function capture(event){
     if(!event.composedPath().includes(target)||start!==null)return;
     start=performance.now();trusted=event.isTrusted;
     // This is a microtask checkpoint, not exclusive Angular handler CPU time.
     queueMicrotask(()=>{dispatchEnd=performance.now();check();});
    }
    observer=new MutationObserver(check);observer.observe(document.body,{subtree:true,childList:true,attributes:true,characterData:true});
    document.addEventListener('click',capture,true);
    timer=setTimeout(()=>fail(Error('Interaction probe timeout '+condition)),10000);
    this.pending={promise,abort:()=>fail(Error('Probe aborted'))};
   },
   async take(){const p=this.pending;if(!p)throw Error('No armed probe');try{return await p.promise;}finally{this.pending=null;}},
   abort(){this.pending?.abort();this.pending=null;}
  };
 });
}
for(const size of [13,503,2000])for(const state of ['expanded','hidden','unmounted','hidden-unmounted']){
 test('interaction attribution '+size+' '+state,async({page,browser})=>{
  test.setTimeout(240000);
  await setup(page,size,state);
  await installProbe(page);
  const cdp=await page.context().newCDPSession(page);
  await cdp.send('Performance.enable',{timeDomain:'timeTicks'});
  const values={},profiles={},errors=[];
  const onError=e=>errors.push(e.name);page.on('pageerror',onError);
  const add=(name,value)=>{if(!Number.isFinite(value)||value<0)throw Error('Invalid sample '+name);(values[name]??=[]).push(value);};
  async function snapshot(){
   const data=Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map(m=>[m.name,m.value]));
   for(const name of metrics)if(!Number.isFinite(data[name]))throw Error('Missing metric '+name);
   return data;
  }
  async function operation(action,mode,record){
   const {selector,condition}=actions[action];
   // Resolve coordinates before timing; the same UI button is used in each arm.
   const point=await page.locator(selector).evaluate(el=>{
    const r=el.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;
    if(r.width<=0||r.height<=0||!el.contains(document.elementFromPoint(x,y)))throw Error('Target is not hittable');
    return {x,y};
   });
   await page.evaluate(({selector,condition})=>window.__qaInteractionProbe.arm(selector,condition),{selector,condition});
   const before=await snapshot(),start=performance.now();
   try{
    if(mode==='direct')await page.evaluate(selector=>document.querySelector(selector).click(),selector);
    else await page.mouse.click(point.x,point.y);
    // Compare matched coordinate-click arms, with the original global role
    // verification included only in the role arm.
    let roleMs=null;
    if(mode==='role'){
     const t=performance.now();
     if(action==='close')await expect(page.getByRole('button',{name:'Discard changes'})).toBeVisible();
     else if(action==='open'){await expect(page.getByRole('tablist',{name:'Open requests'}).getByRole('tab')).toHaveCount(3);await expect(page.getByRole('textbox',{name:'Request name'})).toHaveValue('Untitled request');}
     else if(action==='discard')await expect(page.getByRole('tablist',{name:'Open requests'}).getByRole('tab')).toHaveCount(2);
     else await expect(page.getByRole('textbox',{name:'Request name'})).toHaveValue(/Profile request /);
     roleMs=performance.now()-t;
    }
    const result=await page.evaluate(()=>window.__qaInteractionProbe.take());
    const wall=performance.now()-start,after=await snapshot();
    expect(result.trusted).toBe(mode!=='direct');
    if(record){
     const prefix=mode+'.'+action+'.';
     add(prefix+'wall',wall);
     for(const [name,value] of Object.entries(result))if(name!=='trusted'&&value!==null)add(prefix+name,value);
     if(roleMs!==null)add(prefix+'roleVerificationMs',roleMs);
     for(const name of metrics)add(prefix+name,(after[name]-before[name])*1000);
    }
    // All arms verify real state outside the measurement window.
    if(action==='close')await expect(page.locator('.close-tab-dialog')).toBeVisible();
    else if(action==='open')await expect(page.locator('.request-name-input')).toHaveValue('Untitled request');
    else if(action==='discard')await expect(page.locator('.close-tab-dialog')).toHaveCount(0);
    else await expect(page.locator('.request-name-input')).toHaveValue(/Profile request /);
   }finally{await page.evaluate(()=>window.__qaInteractionProbe.abort());}
  }
  async function cycle(mode,record){for(const action of ['open','close','discard','switch'])await operation(action,mode,record);}
  try{
   // Rotate arm order each cycle to reduce drift and warmup-order bias.
   const modes=['coordinate','role','direct'];
   for(let i=0;i<25;i++)for(let j=0;j<3;j++)await cycle(modes[(i+j)%3],i>=5);
   expect(Object.values(values).every(v=>v.length===20)).toBe(true);
   // Profile the matched coordinate and role paths separately from timings.
   for(const mode of ['coordinate','role']){
    await cdp.send('Profiler.enable');await cdp.send('Profiler.setSamplingInterval',{interval:500});await cdp.send('Profiler.start');
    try{for(let i=0;i<10;i++)await cycle(mode,false);}
    finally{
     const {profile}=await cdp.send('Profiler.stop');
     const nodes=new Map(profile.nodes.map(n=>[n.id,n])),parents=new Map();
     for(const n of profile.nodes)for(const child of n.children??[])parents.set(child,n.id);
     const totals=new Map();
     for(let i=0;i<(profile.samples??[]).length;i++){
      const n=nodes.get(profile.samples[i]),us=profile.timeDeltas?.[i]??0;if(!n||us<0)continue;
      const name=n.callFrame.functionName||'(anonymous)';
      const stack=[];let id=n.id;
      for(let depth=0;id!==undefined&&depth<12;depth++){const f=nodes.get(id)?.callFrame;if(!f)break;stack.push(f.functionName||'(anonymous)');id=parents.get(id);}
      const k=name+' | '+stack.slice(1,5).join(' <- ');
      totals.set(k,(totals.get(k)??0)+us);
     }
     profiles[mode]={sampleCount:profile.samples?.length??0,topSelfTime:[...totals].sort((a,b)=>b[1]-a[1]).slice(0,20).map(([stack,us])=>({stack,us}))};
     await cdp.send('Profiler.disable');
    }
   }
   expect(errors).toEqual([]);
   await expect(page.locator('.request-nav')).toHaveCount(state.includes('unmounted')||state==='hidden'?0:size);
   if(state.startsWith('hidden'))await expect(page.locator('.sidebar-scroll')).toBeHidden();
   else await expect(page.locator('.sidebar-scroll')).toBeVisible();
   expect(await page.evaluate(key=>JSON.parse(localStorage.getItem(key)).collections[0].requests.length,key)).toBe(size);
   await expect(page.locator('.open-request-tab')).toHaveCount(2);
  }finally{
   const dom=await page.evaluate(()=>({elements:document.getElementsByTagName('*').length,rows:document.querySelectorAll('.request-nav').length,sidebarWidth:document.querySelector('.sidebar').getBoundingClientRect().width,sidebarDisplay:getComputedStyle(document.querySelector('.sidebar-scroll')).display})).catch(()=>null);
   await writePerformance('interaction-'+size+'-'+state,values,{browser:browser.version(),savedRequestCount:size,state,dom,profiles,pageErrors:errors.length,clock:'Browser capture listener to observed DOM predicate and rAF callbacks; not actual presentation or isolated Angular CPU. Coordinate and role use trusted page.mouse clicks; direct uses HTMLElement.click. Role verification occurs inside only role arm. CDP main-thread deltas include harness; durations overlap. Probe overhead shared. CSS-only assertions outside measured windows.'});
   page.off('pageerror',onError);await cdp.send('Performance.disable').catch(()=>{});await cdp.detach().catch(()=>{});
  }
 });
}
