import {test,expect} from '@playwright/test';
import {mkdir,writeFile} from 'node:fs/promises';
import {captureSnapshot,snapshotIndex,compareSnapshots} from './heap-snapshot.mjs';
import {collectRendererSample,collectConnectedNodes,collectDetachedNodeSummary} from './renderer-metrics.mjs';

test.skip(process.env.API_STUDIO_HEAP_INVESTIGATION!=='1','Dedicated synthetic heap investigation only');
const labels=['native:blink::NetworkResourcesData::ResourceData','native:PerformanceResourceTiming','native:blink::UndoStep','code'];
async function counts(page){
 return page.evaluate(()=>{
  const entries=performance.getEntriesByType('resource').filter(e=>new URL(e.name).pathname==='/assets/lucide.svg');
  return {entries:entries.length,transferBytes:entries.reduce((n,e)=>n+e.transferSize,0),encodedBytes:entries.reduce((n,e)=>n+e.encodedBodySize,0)};
 });
}
async function stats(request,origin){
 const r=await request.get(origin+'/__memory_sprite_stats');expect(r.ok()).toBe(true);return r.json();
}
async function sample(page,session,label){
 await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
 return {...await collectRendererSample(session,label),connectedNodes:await collectConnectedNodes(page)};
}
async function cycle(page,inline){
 await page.getByRole('button',{name:'Open new request tab'}).click();
 const close=page.getByRole('button',{name:'Close tab Untitled request'});
 if(inline)await expect(close.locator('use')).toHaveAttribute('href','#api-studio-icon-x');
 await close.click();
 await page.getByRole('button',{name:'Discard changes'}).click();
 await expect(page.getByRole('tablist',{name:'Open requests'}).getByRole('tab')).toHaveCount(1);
}
for(const variant of [{name:'external-no-store',port:4202},{name:'external-cache',port:4201},{name:'production-inline',port:4200}]){
 test('pre-DOM SVG comparison '+variant.name,async({page,browser,request})=>{
  const origin='http://127.0.0.1:'+variant.port,inline=variant.port===4200;
  const startServer=await stats(request,origin);
  await page.goto(origin);await expect(page.getByRole('button',{name:'Send',exact:true})).toBeVisible();
  if(inline){
   await expect(page.locator('symbol[id="api-studio-icon-x"]')).toHaveCount(1);
   await expect(page.getByRole('button',{name:'Open new request tab'}).locator('use')).toHaveAttribute('href','#api-studio-icon-plus');
  }
  for(let i=0;i<10;i++)await cycle(page,inline);
  await page.evaluate(()=>{performance.setResourceTimingBufferSize(2000);performance.clearResourceTimings();});
  const session=await page.context().newCDPSession(page);
  try{
   const baseline=await sample(page,session,'baseline'),before=snapshotIndex(await captureSnapshot(session));
   const initialServer=await stats(request,origin),initialTiming=await counts(page);
   for(let i=0;i<100;i++)await cycle(page,inline);
   const final=await sample(page,session,'final'),finalTiming=await counts(page),finalServer=await stats(request,origin);
   const comparison=compareSnapshots(before,await captureSnapshot(session),labels);
   const result={schemaVersion:1,variant:variant.name,completed:100,browserVersion:browser.version(),baseline,final,startServer,initialServer,finalServer,initialTiming,finalTiming,comparison,detached:await collectDetachedNodeSummary(session)};
   await mkdir('test-results/memory',{recursive:true});
   await writeFile('test-results/memory/svg-pre-dom-'+variant.name+'.json',JSON.stringify(result,null,2)+'\n');
   console.log('SVG_PRE_DOM '+JSON.stringify(result));
   if(!inline)expect(finalServer.requests-startServer.requests).toBeGreaterThan(0);
   if(variant.name==='external-no-store')expect(finalServer.requests-initialServer.requests).toBeGreaterThan(0);
   if(inline){
    expect(finalServer.requests-startServer.requests).toBe(0);
    expect(finalTiming.entries).toBe(0);
    expect(await page.locator('use[href*="assets/lucide.svg#"]').count()).toBe(0);
   }
  }finally{await session.detach().catch(()=>{});}
 });
}
