import {mkdir,writeFile} from 'node:fs/promises';
import {expect} from '@playwright/test';
import {answerDialog} from '../helpers/dialog.mjs';
import {collectNativeProcesses} from './native-memory.mjs';
import {collectRendererSample,collectConnectedNodes,collectDetachedNodeSummary,growthWindows} from '../memory/renderer-metrics.mjs';

// Run after the existing installed scenario acceptance has saved and reopened
// its one-step fixture. No private workspace contents are written to reports.
export async function nativeScenarioMemory(page,rootPid){
 if(process.env.GITHUB_ACTIONS!=='true'||process.env.API_STUDIO_DISPOSABLE_RUNNER!=='1')throw Error('Disposable native CI only');
 const gate='http://127.0.0.1:4311/qa/native-scenario-gate';
 const session=await page.context().newCDPSession(page);
 const count=500;
 const checkpoints=[0,25,50,100,200,300,400,500];
 const scenario=page.getByRole('button',{name:'Open scenario Native scenario smoke'});
 const dialog=page.getByRole('dialog',{name:'Scenario Builder'});
 const report=dialog.getByRole('status',{name:'Scenario test results'});
 const errors=[];const onError=e=>errors.push(e.name);page.on('pageerror',onError);
 async function cycle(mode){
  await scenario.click();
  await expect(dialog.locator('.scenario-results')).toHaveCount(0);
  if(mode==='cancel'){
   const response=await fetch(gate+'?action=hold',{method:'POST'});
   if(!response.ok||!(await response.json()).held)throw Error('Cannot arm cancellation barrier');
  }
  try{
   await dialog.getByRole('button',{name:'Run scenario'}).click();await answerDialog(page);
   if(mode==='cancel'){
    await expect.poll(async()=> (await (await fetch(gate)).json()).hits,{timeout:10000}).toBe(1);
    await dialog.getByRole('button',{name:'Cancel run'}).click();
    await expect(report).toContainText('1 Cancelled',{timeout:15000});
    await expect(report).toContainText('0 Passed');
    await expect(report).toContainText('0 Failed');
    expect((await (await fetch(gate)).json()).hits).toBe(1);
   }else{
    await expect(report).toContainText('1 Passed',{timeout:30000});
    await expect(report).toContainText('0 Failed');
   }
   await expect(report).not.toContainText('qa-private-fake-token');
  }finally{
   if(mode==='cancel'){
    const response=await fetch(gate+'?action=release',{method:'POST'});
    if(!response.ok)throw Error('Cannot release cancellation barrier');
   }
  }
  await dialog.getByRole('button',{name:'Close',exact:true}).click();
  await expect(dialog).toHaveCount(0);
 }
 try{
  await page.getByRole('tab',{name:'Scenarios'}).click();
  const runtime=(await session.send('Browser.getVersion')).product;
  for(const mode of ['success','cancel']){
   const samples=[];let completed=0,detached=null,idle=null;const start=Date.now();
   async function sample(cycle){
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    const renderer=await collectRendererSample(session,'cycle-'+cycle);
    const connectedNodes=await collectConnectedNodes(page);
    const native=await collectNativeProcesses(rootPid);
    return {cycle,renderer:{...renderer,connectedNodes},native};
   }
   try{
    for(let i=0;i<5;i++)await cycle(mode);
    samples.push(await sample(0));
    for(let i=1;i<=count;i++){await cycle(mode);completed=i;if(checkpoints.includes(i))samples.push(await sample(i));}
    expect(samples.map(s=>s.cycle)).toEqual(checkpoints);expect(errors).toEqual([]);
    // Inspect only an aggregate flag, not the protected workspace contents.
    expect(await page.evaluate(async()=>{
     const raw=await window.__TAURI_INTERNALS__.invoke('read_protected_workspace');
     const w=JSON.parse(raw);
     return {saved:w.scenarios.filter(s=>s.name==='Native scenario smoke').length,secret:raw.includes('qa-private-fake-token')};
    })).toEqual({saved:1,secret:false});
    // Observe natural idle release without restarting or trimming processes.
    await new Promise(resolve=>setTimeout(resolve,30000));
    idle=await sample(count);
    detached=await collectDetachedNodeSummary(session);
   }finally{
    const metrics={heap:s=>s.renderer.heapUsedBytes,nodes:s=>s.renderer.nodes,connected:s=>s.renderer.connectedNodes,listeners:s=>s.renderer.listeners,documents:s=>s.renderer.documents,hostPrivate:s=>s.native.host.privateBytes,webviewPrivate:s=>s.native.webview.privateBytes,hostHandles:s=>s.native.host.handles,webviewHandles:s=>s.native.webview.handles};
    const result={schemaVersion:2,mode,count,completed,runtime,samples,idle,elapsedMs:Date.now()-start,detached,pageErrors:errors.length,growth:samples.length>=3?Object.fromEntries(Object.entries(metrics).map(([k,get])=>[k,growthWindows(samples.map(s=>({cycle:s.cycle,value:get(s)})),'value')])):null};
    await mkdir('test-results/native-memory',{recursive:true});
    await writeFile('test-results/native-memory/scenario-'+mode+'.json',JSON.stringify(result,null,2)+'\n');
    console.log('NATIVE_SCENARIO_MEMORY '+JSON.stringify(result));
   }
  }
  await page.getByRole('tab',{name:'Collections'}).click();
  console.log('PASS: native scenario memory diagnostics completed 1000 measured runs');
 }finally{page.off('pageerror',onError);await session.detach().catch(()=>{});}
}
