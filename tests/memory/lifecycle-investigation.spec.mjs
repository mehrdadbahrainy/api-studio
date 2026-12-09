import {test,expect} from '@playwright/test';
import {mkdir,writeFile} from 'node:fs/promises';
import {captureSnapshot,snapshotIndex,compareSnapshots} from './heap-snapshot.mjs';
import {collectRendererSample,collectConnectedNodes,collectDetachedNodeSummary} from './renderer-metrics.mjs';

test.skip(process.env.API_STUDIO_HEAP_INVESTIGATION!=='1','Dedicated synthetic heap investigation only');
const labels=['native:blink::UndoStep','native:blink::InsertIntoTextNodeCommand','native:blink::DeleteFromTextNodeCommand','native:blink::RemoveNodeCommand','native:blink::AppendNodeCommand','native:blink::NetworkResourcesData::ResourceData','native:PerformanceResourceTiming','code'];
async function sample(page,session,label){
 await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
 return {...await collectRendererSample(session,label),connectedNodes:await collectConnectedNodes(page)};
}
async function report(name,data){
 await mkdir('test-results/memory',{recursive:true});
 await writeFile('test-results/memory/lifecycle-'+name+'.json',JSON.stringify(data,null,2)+'\n');
 console.log('MEMORY_LIFECYCLE '+JSON.stringify(data));
}
// The real request-name input is persistent across tab switches, unlike the
// previous bare control which removed the entire input on every cycle.
async function setupPersistent(page){
 await page.goto('about:blank');
 await page.setContent('<button id="open">Open new request tab</button><button id="stable">Existing tab</button><input aria-label="Request name" value="Existing request"><main></main>');
 await page.evaluate(()=>{
  const stable=document.querySelector('#stable'),main=document.querySelector('main'),field=document.querySelector('input');
  document.querySelector('#open').addEventListener('click',()=>{
   field.value='Untitled request';
   const close=document.createElement('button');close.textContent='Close tab';
   const discard=document.createElement('button');discard.textContent='Discard changes';
   close.addEventListener('click',()=>{main.append(discard);discard.focus();});
   discard.addEventListener('click',()=>{main.replaceChildren();field.value='Existing request';stable.focus();});
   main.append(close);
  });
 });
}
async function persistentCycle(page,mode,i){
 await page.getByRole('button',{name:'Open new request tab'}).click();
 const f=page.getByRole('textbox',{name:'Request name'}),name='Memory '+i;
 if(mode==='keyboard'){await f.focus();await f.press('ControlOrMeta+a');await f.pressSequentially(name);}
 else if(mode==='fill')await f.fill(name);
 else await f.evaluate((el,v)=>{el.value=v;el.dispatchEvent(new Event('input',{bubbles:true}));},name);
 await expect(f).toHaveValue(name);
 await page.getByRole('button',{name:'Close tab',exact:true}).click();
 await page.getByRole('button',{name:'Discard changes'}).click();
 await expect(f).toHaveValue('Existing request');
}
async function appCycle(page){
 await page.getByRole('button',{name:'Open new request tab'}).click();
 await page.getByRole('button',{name:'Close tab Untitled request'}).click();
 await page.getByRole('button',{name:'Discard changes'}).click();
 await expect(page.getByRole('tablist',{name:'Open requests'}).getByRole('tab')).toHaveCount(1);
}
async function resourceCounts(page){
 return page.evaluate(()=>{
  const entries=performance.getEntriesByType('resource');
  const svg=entries.filter(e=>{try{return new URL(e.name).pathname.endsWith('/assets/lucide.svg');}catch{return false;}});
  return {total:entries.length,svg:svg.length,svgTransferBytes:svg.reduce((n,e)=>n+e.transferSize,0),svgEncodedBytes:svg.reduce((n,e)=>n+e.encodedBodySize,0)};
 });
}
for(const mode of ['keyboard','fill','input']){
 test('persistent input control '+mode,async({page,browser})=>{
  const session=await page.context().newCDPSession(page);
  try{
   await setupPersistent(page);
   for(let i=0;i<10;i++)await persistentCycle(page,mode,'warm-'+i);
   const baseline=await sample(page,session,'baseline'),before=snapshotIndex(await captureSnapshot(session));
   for(let i=1;i<=100;i++)await persistentCycle(page,mode,i);
   const final=await sample(page,session,'final'),comparison=compareSnapshots(before,await captureSnapshot(session),labels);
   await report('persistent-'+mode,{schemaVersion:1,mode,completed:100,browserVersion:browser.version(),baseline,final,comparison,detached:await collectDetachedNodeSummary(session)});
  }finally{await session.detach().catch(()=>{});}
 });
}
for(const mode of ['default','local-symbols']){
 test('resource timing and SVG control '+mode,async({page,browser})=>{
  await page.goto('/');await expect(page.getByRole('button',{name:'Send',exact:true})).toBeVisible();
  // Test-only rewrite of SVG references to same-document symbols. No production
  // mutation or network interception; only the known local sprite is read.
  if(mode==='local-symbols')await page.evaluate(async()=>{
   const response=await fetch('assets/lucide.svg');
   if(!response.ok)throw Error('Missing local sprite');
   const xml=new DOMParser().parseFromString(await response.text(),'image/svg+xml');
   if(xml.querySelector('parsererror')||!xml.querySelector('symbol'))throw Error('Invalid local sprite');
   const sprite=document.createElementNS('http://www.w3.org/2000/svg','svg');
   sprite.setAttribute('aria-hidden','true');sprite.style.cssText='position:absolute;width:0;height:0;overflow:hidden';
   for(const symbol of xml.querySelectorAll('symbol'))sprite.append(document.importNode(symbol,true));
   document.body.prepend(sprite);
   const rewrite=root=>{
    if(root.nodeType!==1)return;
    const uses=[...(root.matches('use')?[root]:[]),...root.querySelectorAll('use')];
    for(const use of uses){const href=use.getAttribute('href');if(href?.startsWith('assets/lucide.svg#'))use.setAttribute('href',href.slice('assets/lucide.svg'.length));}
   };
   rewrite(document.body);
   const observer=new MutationObserver(records=>{for(const r of records){if(r.type==='attributes')rewrite(r.target);else for(const node of r.addedNodes)rewrite(node);}});
   observer.observe(document.body,{subtree:true,childList:true,attributes:true,attributeFilter:['href']});
  });
  for(let i=0;i<10;i++)await appCycle(page);
  await page.evaluate(()=>{performance.setResourceTimingBufferSize(2000);performance.clearResourceTimings();});
  const session=await page.context().newCDPSession(page);
  try{
   const baseline=await sample(page,session,'baseline'),before=snapshotIndex(await captureSnapshot(session));
   const initialResources=await resourceCounts(page);
   for(let i=0;i<100;i++)await appCycle(page);
   const finalResources=await resourceCounts(page),final=await sample(page,session,'final');
   const comparison=compareSnapshots(before,await captureSnapshot(session),labels);
   await report('svg-'+mode,{schemaVersion:1,mode,completed:100,browserVersion:browser.version(),baseline,final,initialResources,finalResources,comparison,detached:await collectDetachedNodeSummary(session)});
  }finally{await session.detach().catch(()=>{});}
 });
}
