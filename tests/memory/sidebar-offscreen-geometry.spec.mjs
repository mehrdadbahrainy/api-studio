import {test,expect} from '@playwright/test';
import {sidebarWorkspace} from '../helpers/sidebar-workspace.mjs';
import {writePerformance} from '../performance/report.mjs';
test.skip(process.env.API_STUDIO_OFFSCREEN_GEOMETRY!=='1','Dedicated corrected intrinsic size experiment');
const variants={
 baseline:'.collection-requests .request-nav{content-visibility:visible;contain-intrinsic-size:none}',
 noTransition:'.collection-requests .request-nav{content-visibility:visible;contain-intrinsic-size:none}.app-shell{transition:none!important}',
 intrinsic22:'',
 intrinsic22NoTransition:'.app-shell{transition:none!important}.collection-requests .request-nav{content-visibility:auto;contain-intrinsic-block-size:22px}',
 fixed38:'.collection-requests .request-nav{box-sizing:border-box;block-size:38px;content-visibility:auto;contain-intrinsic-block-size:22px}'
};
const metrics=['TaskDuration','ScriptDuration','LayoutDuration','RecalcStyleDuration'];
for(const size of [503,2000])test('corrected offscreen geometry '+size,async({page,browser})=>{
 test.setTimeout(360000);
 await page.setViewportSize({width:1280,height:850});await page.goto('/');
 const fixture=sidebarWorkspace(size,'Geometry');
 const methods=['GET','POST','PUT','PATCH','DELETE','HEAD','OPTIONS'];
 for(let i=0;i<size;i++){
  const r=fixture.collections[0].requests[i];r.method=methods[i%methods.length];
  if(i%11===0&&i!==0)r.name+=' '+('long request name '.repeat(7)).trim();
 }
 await page.evaluate(w=>localStorage.setItem('api-studio.workspace.v1',JSON.stringify(w)),fixture);
 await page.reload();await expect(page.locator('.request-nav')).toHaveCount(size);
 const cdp=await page.context().newCDPSession(page);
 const results={},checks={},errors=[];const onError=e=>errors.push(e.name);page.on('pageerror',onError);
 const settle=()=>page.evaluate(async()=>{await Promise.all(document.querySelector('.app-shell').getAnimations().map(a=>a.finished.catch(()=>{})));await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));});
 const snapshot=async()=>Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map(m=>[m.name,m.value]));
 const add=(v,k,n)=>{expect(Number.isFinite(n)&&n>=0).toBe(true);(v[k]??=[]).push(n);};
 const scroll=page.locator('.sidebar-scroll'),splitter=page.getByRole('separator',{name:'Resize sidebar'});
 async function width(key){await splitter.focus();await page.keyboard.press(key);await settle();}
 // Read all outer row rectangles (not child layout) only outside measured intervals.
 // Store exact positions relative to the scroll container, avoiding viewport offsets.
 const geometry=()=>page.evaluate(()=>{
  const s=document.querySelector('.sidebar-scroll'),top=s.getBoundingClientRect().top;
  const rows=Array.from(s.querySelectorAll('.request-nav'),r=>{const b=r.getBoundingClientRect();return [Math.round((b.top-top+s.scrollTop)*1000)/1000,b.height];});
  const heights={};for(const [,h] of rows)heights[h]=(heights[h]??0)+1;
  return {scrollHeight:s.scrollHeight,clientHeight:s.clientHeight,clientWidth:s.clientWidth,scrollTop:s.scrollTop,heights,rows,contentVisibility:getComputedStyle(s.querySelector('.request-nav')).contentVisibility};
 });
 async function toggle(collapsed,v,record){
  const before=await snapshot();
  const result=await page.evaluate(async({collapsed,size})=>{
   const b=document.querySelector('.sidebar-toggle'),s=document.querySelector('.sidebar-scroll'),start=performance.now();b.click();await Promise.resolve();
   while(b.getAttribute('aria-expanded')!==String(!collapsed)||s.querySelectorAll('.request-nav').length!==(collapsed?0:size)){
    if(performance.now()-start>10000)throw Error('Sidebar predicate timeout');
    await new Promise(r=>requestAnimationFrame(r));
   }
   const dom=performance.now()-start;await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));return {dom,frames:performance.now()-start};
  },{collapsed,size});
  const after=await snapshot(),prefix=collapsed?'collapse':'expand';
  if(record){add(v,prefix+'.domMs',result.dom);add(v,prefix+'.twoRafMs',result.frames);for(const k of metrics)add(v,prefix+'.'+k,(after[k]-before[k])*1000);}
  await settle();
 }
 async function geometryMatrix(v){
  const matrix=[];
  for(const key of ['Home','End']){
   await width(key);
   const max=await scroll.evaluate(s=>s.scrollHeight-s.clientHeight);
   for(const requested of [0,1800,Math.floor(max/2),max]){
    const offset=await scroll.evaluate((s,n)=>{s.scrollTop=n;return s.scrollTop;},requested);
    await settle();const before=await geometry();
    await toggle(true,v,false);await toggle(false,v,false);
    const after=await geometry();
    matrix.push({key,requested,offset,before,after});
   }
  }
  return matrix;
 }
 const compact=g=>({scrollHeight:g.scrollHeight,clientHeight:g.clientHeight,clientWidth:g.clientWidth,scrollTop:g.scrollTop,heights:g.heights,rowCount:g.rows.length,contentVisibility:g.contentVisibility});
 function compare(actual,expected){
  const diffs=[];
  for(let i=0;i<actual.length;i++){
   const a=actual[i],b=expected[i];
   for(const stage of ['before','after']){
    const x=a[stage],y=b[stage];
    let rowDifferences=0,maxTopDelta=0,maxHeightDelta=0;
    for(let j=0;j<x.rows.length;j++){
     const dt=Math.abs(x.rows[j][0]-y.rows[j][0]),dh=Math.abs(x.rows[j][1]-y.rows[j][1]);
     if(dt||dh)rowDifferences++;maxTopDelta=Math.max(maxTopDelta,dt);maxHeightDelta=Math.max(maxHeightDelta,dh);
    }
    diffs.push({key:a.key,requested:a.requested,stage,actual:compact(x),expected:compact(y),rowDifferences,maxTopDelta,maxHeightDelta,offsetDelta:a.after.scrollTop-a.offset});
   }
  }
  return diffs;
 }
 let reference;
 try{
  await cdp.send('Performance.enable',{timeDomain:'timeTicks'});
  const order=['baseline',...(size===2000?Object.keys(variants).slice(1).reverse():Object.keys(variants).slice(1))];
  for(const name of order){
   const style=await page.addStyleTag({content:variants[name]||'/* baseline */'}),v=results[name]={};
   try{
    await settle();
    const matrix=await geometryMatrix(v);
    if(name==='baseline')reference=matrix;
    const differences=compare(matrix,reference);
    const geometryPass=differences.every(d=>d.rowDifferences===0&&d.actual.scrollHeight===d.expected.scrollHeight&&d.actual.clientHeight===d.expected.clientHeight&&d.actual.clientWidth===d.expected.clientWidth&&d.actual.scrollTop===d.expected.scrollTop&&d.offsetDelta===0);
    // Geometry failure disqualifies a candidate but does not stop comparisons.
    // Baseline itself must meet exact restoration and 38px row height.
    if(name==='baseline'){expect(geometryPass).toBe(true);for(const d of differences)expect(d.actual.heights).toEqual({'38':size});}
    await width('Home');
    const offset=await scroll.evaluate(s=>{s.scrollTop=1800;return s.scrollTop;});
    expect(offset).toBe(1800);
    let offsetMismatches=0;
    for(let i=0;i<25;i++){
     await toggle(true,v,i>=5);await toggle(false,v,i>=5);
     if(await scroll.evaluate(s=>s.scrollTop)!==offset)offsetMismatches++;
    }
    if(name==='baseline'||name==='intrinsic22')expect(offsetMismatches).toBe(0);
    const last=page.locator('.request-nav').last();
    await last.focus();await expect(last).toBeFocused();
    await page.keyboard.press('Enter');await expect(page.locator('.request-name-input')).toHaveValue(fixture.collections[0].requests.at(-1).name);
    await page.locator('.request-nav').first().click();await expect(page.locator('.request-name-input')).toHaveValue('Geometry request 0');
    await page.locator('.open-request-tab').filter({hasText:fixture.collections[0].requests.at(-1).name}).locator('.close-request-tab').click();
    await expect(page.locator('.open-request-tab')).toHaveCount(1);
    const filter=page.getByRole('textbox',{name:'Filter requests'});
    await filter.fill(fixture.collections[0].requests.at(-1).name);
    await expect(page.locator('.request-nav')).toHaveCount(1);
    await filter.fill('');await expect(page.locator('.request-nav')).toHaveCount(size);
    checks[name]={geometryPass,offsetMismatches,eligible:geometryPass&&offsetMismatches===0,differences,keyboard:true,filter:true};
    if(name==='intrinsic22'){expect(geometryPass).toBe(true);expect(matrix[0].before.contentVisibility).toBe('auto');}
    expect(Object.keys(v)).toHaveLength(12);expect(Object.values(v).every(a=>a.length===20)).toBe(true);
   }finally{await style.evaluate(el=>el.remove());await style.dispose();}
  }
  expect(errors).toEqual([]);
 }finally{
  for(const [name,v] of Object.entries(results))await writePerformance('sidebar-geometry-'+size+'-'+name,v,{variant:name,size,browser:browser.version(),checks:checks[name]??null,pageErrors:errors.length,order:Object.keys(results),clock:'Production intrinsic22 (no injected rule); baseline explicitly disables content-visibility and intrinsic size; other arms test-only CSS, exact outer-row and scroll geometry matrix outside measured intervals. Baseline first, candidates reversed between sizes; sequential, not randomized. Programmatic click, two rAF, CDP cumulative task time, not visual presentation. Candidate geometry failure reported as ineligible, not workflow failure. No virtual DOM or screen-reader audit.'});
  page.off('pageerror',onError);await cdp.send('Performance.disable').catch(()=>{});await cdp.detach().catch(()=>{});
 }
});
