import {test,expect} from '@playwright/test';
import {mkdir,writeFile} from 'node:fs/promises';
import {collectRendererSample,collectConnectedNodes,collectDetachedNodeSummary,growthWindows} from './renderer-metrics.mjs';
import {captureSnapshot,snapshotIndex,compareSnapshots} from './heap-snapshot.mjs';

test.skip(process.env.API_STUDIO_TRANSFER_MEMORY!=='1','Dedicated transfer memory investigation only');
const count=100;
const labels=['object:HTMLInputElement','native:<input type="file" aria-label="Fixture file">','object:FileReader','native:FileReader','native:Text','native:Comment','native:blink::NodeRareData','code'];
async function setup(page){
 await page.goto('about:blank');
 await page.setContent('<button id="open">Open fixture</button><main></main><output id="result"></output>');
 await page.evaluate(()=>{
  const main=document.querySelector('main'),result=document.querySelector('#result');
  document.querySelector('#open').addEventListener('click',()=>{
   result.textContent='';
   const box=document.createElement('section'),label=document.createElement('label');
   const input=document.createElement('input');input.type='file';input.setAttribute('aria-label','Fixture file');
   const close=document.createElement('button');close.textContent='Close fixture';
   close.addEventListener('click',()=>{box.remove();result.textContent='closed';});
   input.addEventListener('change',()=>{
    const file=input.files[0];input.value='';
    const reader=new FileReader();
    reader.onload=()=>{const length=reader.result.byteLength;reader.onload=reader.onerror=reader.onabort=null;box.remove();result.textContent=String(length);};
    reader.onerror=()=>{reader.onload=reader.onerror=reader.onabort=null;box.remove();result.textContent='read error';};
    reader.readAsArrayBuffer(file);
   });
   label.append(input);box.append(label,close);main.append(box);
  });
 });
}
const payload='x'.repeat(600000);
for(const method of ['no-file','playwright','in-page']){
 test('framework-free file lifecycle '+method,async({page,browser})=>{
  test.setTimeout(240000);
  await setup(page);
  const session=await page.context().newCDPSession(page);
  const samples=[];let completed=0,comparison=null,detached=null;
  async function cycle(){
   await page.getByRole('button',{name:'Open fixture'}).click();
   const input=page.getByLabel('Fixture file');
   if(method==='no-file'){
    await page.getByRole('button',{name:'Close fixture'}).click();
    await expect(page.locator('#result')).toHaveText('closed');
   }else{
    if(method==='playwright')await input.setInputFiles({name:'fixture.txt',mimeType:'text/plain',buffer:Buffer.from(payload)});
    else await input.evaluate((el,text)=>{
     const data=new DataTransfer();data.items.add(new File([text],'fixture.txt',{type:'text/plain'}));
     el.files=data.files;el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));
    },payload);
    await expect(page.locator('#result')).toHaveText('600000');
   }
   await expect(page.locator('main section')).toHaveCount(0);
  }
  async function sample(cycle){
   await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
   return {cycle,...await collectRendererSample(session,'cycle-'+cycle),connectedNodes:await collectConnectedNodes(page)};
  }
  try{
   for(let i=0;i<5;i++)await cycle();
   samples.push(await sample(0));const before=snapshotIndex(await captureSnapshot(session));
   for(let i=1;i<=count;i++){await cycle();completed=i;if(i%25===0)samples.push(await sample(i));}
   expect(samples).toHaveLength(5);
   comparison=compareSnapshots(before,await captureSnapshot(session),labels);
   detached=await collectDetachedNodeSummary(session);
  }finally{
   try{
    const metrics=['heapUsedBytes','nodes','connectedNodes','documents','listeners'];
    const report={schemaVersion:1,method,count,completed,browserVersion:browser.version(),samples,comparison,detached,growth:samples.length>=3?Object.fromEntries(metrics.map(k=>[k,growthWindows(samples,k)])):null};
    await mkdir('test-results/memory',{recursive:true});
    await writeFile('test-results/memory/transfer-bare-file-'+method+'.json',JSON.stringify(report,null,2)+'\n');
    console.log('FILE_INPUT_CONTROL '+JSON.stringify(report));
   }finally{await session.detach().catch(()=>{});}
  }
 });
}
