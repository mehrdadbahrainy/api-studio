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
// Post-DOM SVG mutation experiment superseded by svg-investigation.spec.mjs.
