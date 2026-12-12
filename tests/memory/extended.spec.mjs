import {test,expect} from '@playwright/test';
import {mkdir,writeFile} from 'node:fs/promises';
import {collectRendererSample,collectConnectedNodes,collectDetachedNodeSummary,growthWindows} from './renderer-metrics.mjs';

async function writeReport(name,report){
 await mkdir('test-results/memory',{recursive:true});
 await writeFile('test-results/memory/'+name+'.json',JSON.stringify(report,null,2)+'\n');
 console.log('MEMORY_EXTENDED '+JSON.stringify(report));
}
async function sample(page,session,cycle){
 await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
 const connectedNodes=await collectConnectedNodes(page);
 return {...await collectRendererSample(session,'cycle-'+cycle),cycle,connectedNodes};
}
async function tabCycle(page,mode,i){
 await page.getByRole('button',{name:'Open new request tab'}).click();
 const field=page.getByRole('textbox',{name:'Request name'});
 // Same final content; compare native keyboard editing with Playwright fill.
 const name='Memory '+i;
 if(mode==='keyboard'){
   await field.focus();
   await field.press('ControlOrMeta+a');
   await field.pressSequentially(name);
 }else if(mode==='fill')await field.fill(name);
 else await field.evaluate((el,value)=>{el.value=value;el.dispatchEvent(new Event('input',{bubbles:true}));},name);
 await expect(field).toHaveValue(name);
 await page.getByRole('button',{name:'Close tab '+name}).click();
 await page.getByRole('button',{name:'Discard changes'}).click();
 await expect(page.getByRole('tablist',{name:'Open requests'}).getByRole('tab')).toHaveCount(1);
}
for(const mode of ['keyboard','fill','input']){
 test('extended tab lifecycle '+mode,async({page,browser})=>{
  const count=Number(process.env.API_STUDIO_MEMORY_CYCLES||100);
  if(![100,500].includes(count))throw Error('API_STUDIO_MEMORY_CYCLES must be 100 or 500');
  test.setTimeout(count===500?900000:240000);
  const session=await page.context().newCDPSession(page);
  const samples=[];let completed=0,detached=null;
  try{
   await page.goto('/');await expect(page.getByRole('button',{name:'Send',exact:true})).toBeVisible();
   for(let i=0;i<10;i++)await tabCycle(page,mode,'warm-'+i);
   samples.push(await sample(page,session,0));
   for(let i=1;i<=count;i++){
    await tabCycle(page,mode,i);completed=i;
    if(i%(count/10)===0)samples.push(await sample(page,session,i));
   }
   expect(samples).toHaveLength(11);
   detached=await collectDetachedNodeSummary(session);
  }finally{
   const metrics=['heapUsedBytes','nodes','connectedNodes','listeners','documents'];
   await writeReport('extended-tab-'+mode,{schemaVersion:1,mode,platform:process.platform,browserVersion:browser.version(),count,completed,samples,detached,growth:samples.length>=3?Object.fromEntries(metrics.map(k=>[k,growthWindows(samples,k)])):null});
   await session.detach().catch(()=>{});
  }
 });
}
test('memory detector recognizes deliberate retained objects and detached DOM then releases them',async({page,browser})=>{
 // Isolated synthetic page; never inject this fixture into the application bundle.
 await page.goto('about:blank');
 const session=await page.context().newCDPSession(page);
 const samples=[];let detached=null;
 try{
  samples.push(await sample(page,session,0));
  for(let i=1;i<=10;i++){
   await page.evaluate(()=>{
    const root=document.createElement('section');
    for(let n=0;n<100;n++)root.appendChild(document.createElement('span'));
    document.body.appendChild(root);root.remove();
    // Distinct numeric arrays, not deduplicated strings or external ArrayBuffers.
    const data=Array.from({length:65536},(_,n)=>n+Math.random());
    (window.__qaRetained??=[]).push({root,data});
   });
   if(i%5===0)samples.push(await sample(page,session,i));
  }
  const growth=growthWindows(samples,'heapUsedBytes');
  expect(growth.delta).toBeGreaterThan(2*1024*1024);
  expect(growth.latePerCycle).toBeGreaterThan(100000);
  expect(samples.at(-1).nodes-samples[0].nodes).toBeGreaterThanOrEqual(1000);
  expect(samples.at(-1).connectedNodes).toBe(samples[0].connectedNodes);
  // Release before detached-node enumeration to avoid inspector-created handles
  // contaminating the reclamation measurement.
  await page.evaluate(()=>{delete window.__qaRetained;});
  const released=await sample(page,session,11);samples.push(released);
  expect(samples[2].heapUsedBytes-released.heapUsedBytes).toBeGreaterThan(2*1024*1024);
  expect(samples[2].nodes-released.nodes).toBeGreaterThanOrEqual(1000);
  detached=await collectDetachedNodeSummary(session);
 }finally{
  await page.evaluate(()=>{delete window.__qaRetained;}).catch(()=>{});
  await writeReport('positive-control',{schemaVersion:1,platform:process.platform,browserVersion:browser.version(),samples,detached});
  await session.detach().catch(()=>{});
 }
});
