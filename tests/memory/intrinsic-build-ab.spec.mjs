import {test,expect} from '@playwright/test';
import {seedSidebarWorkspace} from '../helpers/sidebar-workspace.mjs';
import {writePerformance} from '../performance/report.mjs';
const arm=process.env.QA_INTRINSIC_ARM,period=Number(process.env.QA_INTRINSIC_PERIOD);
test.skip(!['before','after'].includes(arm)||![1,2,3,4].includes(period),'Dedicated production build comparison');
for(const size of [13,503,2000])test('matched build '+arm+' period '+period+' size '+size,async({page,browser})=>{
 test.setTimeout(180000);
 await page.setViewportSize({width:1280,height:850});await page.goto('/');
 await seedSidebarWorkspace(page,size,'Matched');
 const scroll=page.locator('.sidebar-scroll'),rows=scroll.locator('.request-nav');
 await expect(rows).toHaveCount(size);
 await expect(rows.first()).toHaveCSS('content-visibility',arm==='before'?'visible':'auto');
 const cdp=await page.context().newCDPSession(page),values={},errors=[],geometry=[];
 const onError=e=>errors.push(e.name);page.on('pageerror',onError);
 const metrics=['TaskDuration','ScriptDuration','LayoutDuration','RecalcStyleDuration'];
 const snapshot=async()=>Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map(m=>[m.name,m.value]));
 const settle=()=>page.evaluate(async()=>{await Promise.all(document.querySelector('.app-shell').getAnimations().map(a=>a.finished.catch(()=>{})));await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));});
 const add=(k,n)=>{expect(Number.isFinite(n)&&n>=0).toBe(true);(values[k]??=[]).push(n);};
 const geom=()=>scroll.evaluate(s=>{
  const r=s.querySelector('.request-nav'),css=getComputedStyle(r);
  const top=s.getBoundingClientRect().top;
  return {height:s.scrollHeight,viewport:s.clientHeight,width:s.clientWidth,offset:s.scrollTop,rows:Array.from(s.querySelectorAll('.request-nav'),el=>{const b=el.getBoundingClientRect();return [Math.round((b.top-top+s.scrollTop)*1000)/1000,b.height];}),visibility:css.contentVisibility,intrinsic:css.containIntrinsicBlockSize};
 });
 async function toggle(collapsed,record){
  const before=await snapshot();
  const x=await page.evaluate(async({collapsed,size})=>{
   const b=document.querySelector('.sidebar-toggle'),s=document.querySelector('.sidebar-scroll'),start=performance.now();
   b.click();await Promise.resolve();
   while(b.getAttribute('aria-expanded')!==String(!collapsed)||s.querySelectorAll('.request-nav').length!==(collapsed?0:size)){
    if(performance.now()-start>10000)throw Error('Sidebar predicate timeout');
    await new Promise(r=>requestAnimationFrame(r));
   }
   const dom=performance.now()-start;await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
   return {dom,frames:performance.now()-start};
  },{collapsed,size});
  const after=await snapshot(),prefix=collapsed?'collapse':'expand';
  if(record){add(prefix+'.domMs',x.dom);add(prefix+'.twoRafMs',x.frames);for(const k of metrics)add(prefix+'.'+k,(after[k]-before[k])*1000);}
  await settle();
 }
 try{
  await cdp.send('Performance.enable',{timeDomain:'timeTicks'});
  await settle();
  const offset=await scroll.evaluate(s=>{s.scrollTop=1800;return s.scrollTop;});
  if(size>=503)expect(offset).toBe(1800);
  const first=await geom();geometry.push(first);
  // Read actual matched declarations, not just CSSOM's computed serialization.
  const declarations=await rows.first().evaluate(row=>{
   const found=[];
   function scan(rules){for(const rule of rules){if(rule.selectorText&&row.matches(rule.selectorText)&&rule.style){const intrinsic=rule.style.getPropertyValue('contain-intrinsic-block-size'),visibility=rule.style.getPropertyValue('content-visibility');if(intrinsic||visibility)found.push({selector:rule.selectorText,intrinsic,visibility});}if(rule.cssRules)scan(rule.cssRules);}}
   for(const sheet of document.styleSheets)scan(sheet.cssRules);
   return found;
  });
  first.declarations=declarations;
  expect(first.rows.every(r=>r[1]===38)).toBe(true);
  if(arm==='after'){
   // Chromium automatically adds auto to the computed intrinsic size when
   // content-visibility:auto is active. Require the exact 22px fallback.
   expect(first.intrinsic).toMatch(/^(?:auto )?22px$/);
   expect(declarations.some(d=>d.intrinsic==='22px'&&d.visibility==='auto')).toBe(true);
  }else{
   expect(first.intrinsic).toBe('none');
   expect(declarations.some(d=>d.intrinsic||d.visibility==='auto')).toBe(false);
  }
  for(let i=0;i<35;i++){
   await toggle(true,i>=5);await toggle(false,i>=5);
   expect(await scroll.evaluate(s=>s.scrollTop)).toBe(offset);
  }
  const last=await geom();geometry.push(last);
  const {declarations:declared,...firstGeometry}=first;
  expect(last).toEqual(firstGeometry);
  expect(errors).toEqual([]);expect(Object.keys(values)).toHaveLength(12);expect(Object.values(values).every(a=>a.length===30)).toBe(true);
 }finally{
  await writePerformance('intrinsic-build-'+period+'-'+arm+'-'+size,values,{arm,period,size,browser:browser.version(),sourceRef:arm==='before'?'9766dffc29b0cb781ec8885877cd3932939c071f':process.env.GITHUB_SHA,geometry,pageErrors:errors.length,clock:'Actual separate production SCSS builds on same runner, ABBA periods, fresh browser context per size, five warmup plus thirty measured cycles; no injected CSS, role queries or geometry census in timed windows. CDP cumulative task windows overlap; two rAF is not actual presentation.'});
  page.off('pageerror',onError);await cdp.send('Performance.disable').catch(()=>{});await cdp.detach().catch(()=>{});
 }
});
