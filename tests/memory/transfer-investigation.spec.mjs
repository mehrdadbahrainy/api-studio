import {test,expect} from '@playwright/test';
import {mkdir,writeFile,readFile} from 'node:fs/promises';
import {answerDialog} from '../helpers/dialog.mjs';
import {collectRendererSample,collectConnectedNodes,collectDetachedNodeSummary,growthWindows} from './renderer-metrics.mjs';
import {captureSnapshot,snapshotIndex,compareSnapshots} from './heap-snapshot.mjs';

test.skip(process.env.API_STUDIO_TRANSFER_MEMORY!=='1','Dedicated transfer memory investigation only');
const key='api-studio.workspace.v1',count=100;
const labels=['object:HTMLInputElement','native:HTMLAnchorElement','native:blink::HTMLAnchorElement','object:HTMLAnchorElement','native:Blob','object:Blob','native:FileReader','object:FileReader','object:ArrayBuffer','native:blink::UndoStep','code'];
const request={id:'r',collectionId:'c',name:'Saved request',method:'POST',url:'http://127.0.0.1:4311/echo',params:[],headers:[],bodyMode:'json',body:JSON.stringify({fixture:'x'.repeat(600000)}),formData:[],authMode:'none',bearerToken:'',basicUsername:'',basicPassword:''};
const workspace={version:1,collections:[{id:'c',name:'Memory fixture',requests:[request]}],environments:[],selectedEnvironmentId:null,history:[],scenarios:[{id:'s',name:'Memory flow',stopOnFailure:true,steps:[{id:'step',requestId:'r',assertions:[{kind:'status-equals',expected:200}],extractions:[]}]}]};
const postman={info:{name:'Memory import',schema:'https://schema.getpostman.com/json/collection/v2.1.0/collection.json'},item:[{name:'Imported request',request:{method:'POST',url:'http://127.0.0.1:4311/echo',body:{mode:'raw',raw:request.body}}}]};
async function seed(page){
 await page.goto('/');
 await page.evaluate(({key,workspace})=>localStorage.setItem(key,JSON.stringify(workspace)),{key,workspace});
 await page.reload();await expect(page.getByRole('button',{name:'Send',exact:true})).toBeVisible();
}
async function installCounters(page){
 await page.evaluate(()=>{
  const create=URL.createObjectURL,revoke=URL.revokeObjectURL;
  const state={created:0,revoked:0,unknownRevokes:0,live:new Set(),peak:0};
  URL.createObjectURL=function(blob){const url=create.call(URL,blob);state.created++;state.live.add(url);state.peak=Math.max(state.peak,state.live.size);return url;};
  URL.revokeObjectURL=function(url){state.revoked++;if(!state.live.delete(url))state.unknownRevokes++;return revoke.call(URL,url);};
  window.__qaDownloadCounts=()=>({created:state.created,revoked:state.revoked,live:state.live.size,peak:state.peak,unknownRevokes:state.unknownRevokes});
 });
}
const counters=page=>page.evaluate(()=>window.__qaDownloadCounts());
async function drain(page){
 await expect.poll(async()=> (await counters(page)).live,{timeout:15000}).toBe(0);
}
async function openProject(page){
 await page.getByRole('button',{name:'Workspace actions'}).click();
 await page.getByRole('button',{name:'Portable projects (CLI / Git)'}).click();
 return page.getByRole('dialog',{name:'Portable projects'});
}
async function download(page,action,filename,verify){
 const [file]=await Promise.all([page.waitForEvent('download',{timeout:15000}),action()]);
 try{expect(file.suggestedFilename()).toBe(filename);await verify(await readFile(await file.path(),'utf8'));}finally{await file.delete();}
}
async function cycle(page,mode,i,inputMethod){
 if(mode==='bare-download'){
  await download(page,()=>page.getByRole('button',{name:'Download fixture'}).click(),'qa.txt',raw=>expect(raw.length).toBe(600000));
  // Match a completed user download, not a burst of outstanding Blob URLs.
  await drain(page);
 }else if(mode==='scenario-export'){
  await page.getByRole('tab',{name:'Scenarios'}).click();
  await page.getByRole('button',{name:'Open scenario Memory flow'}).click();
  const d=page.getByRole('dialog',{name:'Scenario Builder'});
  await d.getByRole('button',{name:'Run scenario'}).click();await answerDialog(page,true);
  await expect(d.getByRole('status',{name:'Scenario test results'})).toContainText('1 Passed');
  await download(page,()=>d.getByRole('button',{name:'Export redacted report'}).click(),'api-studio-scenario-report.json',raw=>{
   expect(JSON.parse(raw)).toMatchObject({passed:1,failed:0,skipped:0,cancelled:0});
   expect(raw).not.toContain('scenarioId');expect(raw).not.toContain(request.body);
  });
  await d.getByRole('button',{name:'Close',exact:true}).click();await expect(d).toHaveCount(0);
 }else if(mode==='postman-add-delete'){
  await page.getByRole('button',{name:'Workspace actions'}).click();
  await selectFile(page.locator('.import-choice input[type=file]'),JSON.stringify(postman),inputMethod);
  const dialog=page.getByRole('dialog',{name:'Confirm workspace import'});
  await dialog.getByRole('button',{name:'Confirm import',exact:true}).click();
  await expect(page.locator('.toast')).toContainText('Postman collection imported (1 requests)');
  await expect(page.getByRole('textbox',{name:'Request name'})).toHaveValue('Imported request');
  await expect.poll(()=>page.evaluate(key=>{
   const w=JSON.parse(localStorage.getItem(key));
   return {collections:w.collections.length,imported:w.collections.filter(c=>c.name==='Memory import').flatMap(c=>c.requests).length,original:w.collections.some(c=>c.id==='c'&&c.requests.some(r=>r.id==='r'))};
  },key)).toEqual({collections:2,imported:1,original:true});
  await page.getByRole('button',{name:'Delete Memory import',exact:true}).click();
  await answerDialog(page,true);
  await expect(page.locator('.toast')).toContainText('Collection removed');
  await expect(page.getByRole('button',{name:'Delete Memory import',exact:true})).toHaveCount(0);
  await expect(page.getByRole('tablist',{name:'Open requests'}).getByRole('tab',{name:'Imported request',exact:true})).toHaveCount(0);
  await expect.poll(()=>page.evaluate(key=>JSON.parse(localStorage.getItem(key)).collections.length,key)).toBe(1);
 }else if(mode==='workspace-export'){
  await page.getByRole('button',{name:'Workspace actions'}).click();
  await page.getByRole('button',{name:'Export workspace as JSON'}).click();
  await download(page,()=>answerDialog(page,true),'api-studio-workspace.json',raw=>expect(JSON.parse(raw).collections[0].requests[0].body).toBe(request.body));
 }else if(mode==='project-roundtrip'){
  const d=await openProject(page);
  await d.getByRole('combobox',{name:'Project scenario'}).selectOption('s');
  await d.getByRole('button',{name:'Create scenario template'}).click();
  await expect(d.getByRole('status')).toContainText('Template created');
  await d.getByRole('checkbox').check();
  let exported;
  await download(page,()=>d.getByRole('button',{name:'Download project JSON'}).click(),'api-studio.project.json',raw=>{
   expect(JSON.parse(raw).collections[0].requests[0].body).toBe(request.body);exported=raw;
  });
  await d.getByRole('button',{name:'Close project'}).click();
  const next=await openProject(page);
  await selectFile(next.getByLabel('Open project JSON',{exact:true}),exported,inputMethod);
  await expect(next.getByRole('status')).toContainText('Project opened');
  await expect(next.getByRole('checkbox')).not.toBeChecked();
  await expect(next.getByRole('button',{name:'Download project JSON'})).toBeDisabled();
  await next.getByRole('button',{name:'Close project'}).click();
  await expect(next).toHaveCount(0);
 }else{
  await page.getByRole('button',{name:'Workspace actions'}).click();
  const fixture=mode==='invalid-import'?'{invalid':JSON.stringify(mode==='postman-cancel'?postman:workspace);
  await selectFile(page.locator('.import-choice input[type=file]'),fixture,inputMethod);
  if(mode==='invalid-import')await expect(page.getByRole('alert')).toContainText('Invalid JSON file');
  else{
   const dialog=page.getByRole('dialog',{name:'Confirm workspace import'});
   if(mode==='restore'){
    await dialog.getByRole('button',{name:'Confirm import',exact:true}).click();
    await expect(page.locator('.toast')).toContainText('Workspace restored');
   }else await dialog.getByRole('button',{name:'Cancel import'}).click();
   await expect(dialog).toHaveCount(0);
  }
 }
 if(mode!=='bare-download'){
  // Compare saved request data, not transient persisted tab preferences.
  const actual=await page.evaluate(key=>{const w=JSON.parse(localStorage.getItem(key));return {collections:w.collections,environments:w.environments,history:w.history,scenarios:w.scenarios};},key);
  expect(actual.collections).toHaveLength(1);
  expect(actual.collections[0].requests).toHaveLength(1);
  expect(actual.collections[0].requests[0].body).toBe(request.body);
  expect(actual.environments).toEqual([]);expect(actual.history).toEqual([]);expect(actual.scenarios).toHaveLength(1);
 }
}
async function selectFile(locator,text,method){
 if(method==='playwright'){
  await locator.setInputFiles({name:'qa.json',mimeType:'application/json',buffer:Buffer.from(text)});
 }else{
  // Exercise the identical real change handler and FileReader with no
  // Playwright file-upload command and no persistent remote element handle.
  await locator.evaluate((input,raw)=>{
   const transfer=new DataTransfer();
   transfer.items.add(new File([raw],'qa.json',{type:'application/json'}));
   input.files=transfer.files;
   input.dispatchEvent(new Event('input',{bubbles:true}));
   input.dispatchEvent(new Event('change',{bubbles:true}));
  },text);
 }
}
for(const [mode,inputMethod] of [
 ['bare-download','none'],['workspace-export','none'],['scenario-export','none'],
 ...['project-roundtrip','postman-cancel','invalid-import','restore','postman-add-delete'].flatMap(mode=>[['playwright'],['in-page']].map(([method])=>[mode,method]))
]){
 const name=mode+'-'+inputMethod;
 test('transfer memory '+name,async({page,browser})=>{
  test.setTimeout(360000);
  if(mode==='bare-download'){
   await page.goto('/__memory_download_control');
   await page.evaluate(()=>{
    document.querySelector('#download').addEventListener('click',()=>{
     const url=URL.createObjectURL(new Blob(['x'.repeat(600000)],{type:'text/plain'}));
     const a=document.createElement('a');a.href=url;a.download='qa.txt';
     try{a.click();}finally{a.remove();setTimeout(()=>URL.revokeObjectURL(url),500);}
    });
   });
  }else await seed(page);
  await installCounters(page);
  const session=await page.context().newCDPSession(page);
  const errors=[];const onError=e=>errors.push(e.name);page.on('pageerror',onError);
  const samples=[];let completed=0,comparison=null,detached=null,afterIdle=null;
  async function sample(cycle){
   await drain(page);
   await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
   return {cycle,...await collectRendererSample(session,'cycle-'+cycle),connectedNodes:await collectConnectedNodes(page),downloads:await counters(page)};
  }
  try{
   for(let i=0;i<5;i++)await cycle(page,mode,i,inputMethod);
   samples.push(await sample(0));const before=snapshotIndex(await captureSnapshot(session));
   for(let i=1;i<=count;i++){await cycle(page,mode,i,inputMethod);completed=i;if(i%25===0)samples.push(await sample(i));}
   expect(samples).toHaveLength(5);expect(errors).toEqual([]);
   const a=samples[0].downloads,b=samples.at(-1).downloads;
   const expected=['bare-download','workspace-export','project-roundtrip','scenario-export'].includes(mode)?count:0;
   expect(b.created-a.created).toBe(expected);expect(b.revoked-a.revoked).toBe(expected);
   expect(b.live).toBe(0);expect(b.unknownRevokes).toBe(0);
   comparison=compareSnapshots(before,await captureSnapshot(session),labels);
   // Only enumerate detached nodes once, after URL drain and idle; the inspector
   // can itself retain nodes. Keep the final comparable sample before census.
   await page.waitForTimeout(2000);
   await collectRendererSample(session,'after-idle');
   detached=await collectDetachedNodeSummary(session);
   afterIdle=detached;
  }finally{
   try{
    const metrics=['heapUsedBytes','nodes','connectedNodes','documents','listeners'];
    const report={schemaVersion:3,mode,inputMethod,count,completed,browserVersion:browser.version(),samples,comparison,detached,afterIdle,pageErrors:errors.length,growth:samples.length>=3?Object.fromEntries(metrics.map(k=>[k,growthWindows(samples,k)])):null};
    await mkdir('test-results/memory',{recursive:true});
    await writeFile('test-results/memory/transfer-'+name+'.json',JSON.stringify(report,null,2)+'\n');
    console.log('TRANSFER_MEMORY '+JSON.stringify(report));
   }finally{page.off('pageerror',onError);await session.detach().catch(()=>{});}
  }
 });
}
