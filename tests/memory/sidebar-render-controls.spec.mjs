import {test,expect} from '@playwright/test';
import {seedSidebarWorkspace} from '../helpers/sidebar-workspace.mjs';
import {writePerformance} from '../performance/report.mjs';
test.skip(process.env.API_STUDIO_RENDER_EXPERIMENT!=='1','Dedicated layout isolation experiment');
const variants={
 baseline:'.collection-requests .request-nav{content-visibility:visible;contain-intrinsic-size:none}',
 noTransition:'.collection-requests .request-nav{content-visibility:visible;contain-intrinsic-size:none}.app-shell{transition:none!important}',
 rowContain:'.collection-requests .request-nav{content-visibility:visible;contain-intrinsic-size:none}.collection-requests .request-nav{contain:layout style}',
 offscreen:'.collection-requests .request-nav{content-visibility:auto;contain-intrinsic-size:auto 38px}',
 offscreenNoTransition:'.app-shell{transition:none!important}.collection-requests .request-nav{content-visibility:auto;contain-intrinsic-size:auto 38px}'
};
const metrics=['TaskDuration','ScriptDuration','LayoutDuration','RecalcStyleDuration'];
for(const size of [503,2000])test('sidebar rendering controls '+size,async({page,browser})=>{
 test.setTimeout(360000);
 await page.setViewportSize({width:1280,height:850});await page.goto('/');
 await seedSidebarWorkspace(page,size,'Render');
 await expect(page.locator('.request-nav')).toHaveCount(size);
 const cdp=await page.context().newCDPSession(page);
 const results={},checks={},errors=[];const onError=e=>errors.push(e.name);page.on('pageerror',onError);
 const snap=async()=>Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map(m=>[m.name,m.value]));
 const settle=()=>page.evaluate(async()=>{await Promise.all(document.querySelector('.app-shell').getAnimations().map(a=>a.finished.catch(()=>{})));await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));});
 const add=(v,k,n)=>{expect(Number.isFinite(n)&&n>=0).toBe(true);(v[k]??=[]).push(n);};
 async function toggle(collapsed,v,record){
  const before=await snap();
  const result=await page.evaluate(async({collapsed,size})=>{
   const button=document.querySelector('.sidebar-toggle'),scroll=document.querySelector('.sidebar-scroll');
   const start=performance.now();button.click();await Promise.resolve();
   while(button.getAttribute('aria-expanded')!==String(!collapsed)||scroll.querySelectorAll('.request-nav').length!==(collapsed?0:size)){
    if(performance.now()-start>10000)throw Error('Sidebar predicate timeout');
    await new Promise(r=>requestAnimationFrame(r));
   }
   const dom=performance.now()-start;
   await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
   return {dom,frames:performance.now()-start};
  },{collapsed,size});
  const after=await snap(),prefix=collapsed?'collapse':'expand';
  if(record){add(v,prefix+'.domMs',result.dom);add(v,prefix+'.twoRafMs',result.frames);for(const k of metrics)add(v,prefix+'.'+k,(after[k]-before[k])*1000);}
  await settle();
 }
 try{
  await cdp.send('Performance.enable',{timeDomain:'timeTicks'});
  const order=Object.keys(variants);if(size===2000)order.reverse();
  for(const name of order){
   const style=await page.addStyleTag({content:variants[name]||'/* baseline */'});
   const v=results[name]={};
   try{
    await settle();
    const geometry=()=>page.evaluate(()=>{const s=document.querySelector('.sidebar-scroll'),r=s.querySelector('.request-nav');return {height:s.scrollHeight,viewport:s.clientHeight,rows:s.querySelectorAll('.request-nav').length,rowHeight:r.getBoundingClientRect().height,contentVisibility:getComputedStyle(r).contentVisibility,contain:getComputedStyle(r).contain,transition:getComputedStyle(document.querySelector('.app-shell')).transitionDuration};});
    const before=await geometry();
    const offset=await page.locator('.sidebar-scroll').evaluate(s=>{s.scrollTop=1800;return s.scrollTop;});
    expect(offset).toBe(1800);
    for(let i=0;i<25;i++){
     await toggle(true,v,i>=5);await toggle(false,v,i>=5);
     expect(await page.locator('.sidebar-scroll').evaluate(s=>s.scrollTop)).toBe(offset);
    }
    const after=await geometry();
    // Functional checks are outside timings. Full list stays mounted;
    // keyboard focus can reach an initially offscreen request.
    const last=page.locator('.request-nav').last();
    await last.focus();await expect(last).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.locator('.request-name-input')).toHaveValue('Render request '+(size-1));
    await page.locator('.request-nav').first().click();
    await expect(page.locator('.request-name-input')).toHaveValue('Render request 0');
    // Close the saved second tab to restore the initial editor state.
    await page.locator('.open-request-tab').filter({hasText:'Render request '+(size-1)}).locator('.close-request-tab').click();
    await expect(page.locator('.open-request-tab')).toHaveCount(1);
    const filter=page.getByRole('textbox',{name:'Filter requests'});
    await filter.fill('Render request '+(size-1));await expect(page.locator('.request-nav')).toHaveCount(1);
    await expect(page.locator('.request-nav').first()).toContainText('Render request '+(size-1));
    await filter.fill('');await expect(page.locator('.request-nav')).toHaveCount(size);
    checks[name]={before,after,offset,keyboard:true,filter:true};
    expect(Object.keys(v)).toHaveLength(12);expect(Object.values(v).every(a=>a.length===20)).toBe(true);
   }finally{await style.evaluate(el=>el.remove());await style.dispose();}
  }
  expect(errors).toEqual([]);
 }finally{
  for(const [name,v] of Object.entries(results))await writePerformance('sidebar-render-control-'+size+'-'+name,v,{variant:name,size,browser:browser.version(),checks:checks[name]??null,pageErrors:errors.length,order:Object.keys(results),clock:'Test-only CSS injection into identical production build, fresh workspace per size, sequential variants with reversed order across sizes; no actual virtual DOM or accessibility audit. DOM predicate and two rAF; CDP cumulative task windows overlap. Transition settle outside measurement.'});
  page.off('pageerror',onError);await cdp.send('Performance.disable').catch(()=>{});await cdp.detach().catch(()=>{});
 }
});
