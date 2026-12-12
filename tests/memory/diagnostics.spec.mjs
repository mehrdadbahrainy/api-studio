import {test,expect} from '@playwright/test';
import {mkdir,writeFile} from 'node:fs/promises';
import {answerDialog} from '../helpers/dialog.mjs';
import {collectRendererSample,collectConnectedNodes,batchDelta,collectDetachedNodeSummary} from './renderer-metrics.mjs';

const fixture='http://127.0.0.1:4311';
async function tab(page,i){
 await page.getByRole('button',{name:'Open new request tab'}).click();
 await page.getByRole('textbox',{name:'Request name'}).fill('Diagnostic '+i);
}
async function closeTab(page,i){
 await page.getByRole('button',{name:'Close tab Diagnostic '+i}).click();
 await page.getByRole('button',{name:'Discard changes'}).click();
 await expect(page.getByRole('tablist',{name:'Open requests'}).getByRole('tab')).toHaveCount(1);
}
async function history(page){
 await page.getByRole('tab',{name:'History',exact:true}).click();
 await page.getByRole('button',{name:'Clear history'}).click();await answerDialog(page);
 await expect(page.locator('.history-item')).toHaveCount(0);
 await page.getByRole('tab',{name:'Collections',exact:true}).click();
}
async function project(page,kind){
 await page.getByRole('button',{name:'Workspace actions'}).click();
 await page.getByRole('button',{name:'Portable projects (CLI / Git)'}).click();
 const d=page.getByRole('dialog',{name:'Portable projects'});
 const editor=d.getByRole('textbox',{name:'Project JSON'});
 await expect(editor).toBeVisible();
 if(kind==='fill')await editor.fill(JSON.stringify({fixture:'x'.repeat(600000)}));
 if(kind==='input')await editor.evaluate(el=>{
   // Same application input handler, without Playwright fill/native editing undo stack.
   el.value=JSON.stringify({fixture:'x'.repeat(600000)});
   el.dispatchEvent(new Event('input',{bubbles:true}));
 });
 await d.getByRole('button',{name:'Close project'}).click();
 await expect(d).toHaveCount(0);
}
const workloads={
 idle:async page=>{await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));},
 tab:async(page,i)=>{await tab(page,i);await closeTab(page,i);},
 'tab-no-rename':async page=>{
  await page.getByRole('button',{name:'Open new request tab'}).click();
  await page.getByRole('button',{name:'Close tab Untitled request'}).click();
  await page.getByRole('button',{name:'Discard changes'}).click();
  await expect(page.getByRole('tablist',{name:'Open requests'}).getByRole('tab')).toHaveCount(1);
 },
 'tab-programmatic':async(page,i)=>{
  // Real application handlers, but no Playwright locator polling or input editing per cycle.
  await page.evaluate(name=>{
   const click=selector=>{const el=document.querySelector(selector);if(!el)throw Error('Missing fixture control');el.click();};
   click('.new-request-tab');
   const field=document.querySelector('.request-name-input');
   field.value=name;field.dispatchEvent(new Event('input',{bubbles:true}));
  },'Diagnostic '+i);
  await page.evaluate(()=>{
   const el=document.querySelector('.open-request-tab.active .close-request-tab');if(!el)throw Error('Missing close control');el.click();
  });
  await page.evaluate(()=>{
   const el=document.querySelector('.close-discard');if(!el)throw Error('Missing discard control');el.click();
  });
  await expect(page.getByRole('tablist',{name:'Open requests'}).getByRole('tab')).toHaveCount(1);
 },
 help:async page=>{
  await page.getByRole('button',{name:'Help and About'}).click();
  await expect(page.getByRole('dialog',{name:'API Studio'})).toBeVisible();
  await page.getByRole('button',{name:'Close Help and About'}).click();
  await expect(page.getByRole('dialog',{name:'API Studio'})).toHaveCount(0);
 },
 'project-empty':page=>project(page,'empty'),
 'project-fill':page=>project(page,'fill'),
 'project-input':page=>project(page,'input'),
 history,
 response:async page=>{
  await page.getByRole('textbox',{name:'Request URL'}).fill(fixture+'/payload?kind=large');
  await page.getByRole('button',{name:'Send',exact:true}).click();
  await expect(page.locator('.response-code')).toBeVisible();
  expect((await page.locator('.response-code').textContent()).length).toBe(500000);
  await page.getByRole('button',{name:'Clear response',exact:true}).click();
  await expect(page.locator('.response-code')).toHaveCount(0);
  await history(page);
 },
 cancel:async page=>{
  await page.getByRole('textbox',{name:'Request URL'}).fill(fixture+'/delay?ms=5000');
  await page.getByRole('button',{name:'Send',exact:true}).click();
  await page.getByRole('button',{name:'Cancel',exact:true}).click();
  await expect(page.getByRole('alert')).toContainText('Request cancelled');
  await history(page);
 }
};
for(const [name,work] of Object.entries(workloads)){
 test('isolated memory diagnostic: '+name,async({page,browser},testInfo)=>{
  const samples=[];let completed=0;let detached=null;const session=await page.context().newCDPSession(page);
  async function sample(label){
   await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
   const connectedNodes=await collectConnectedNodes(page);
   samples.push({...await collectRendererSample(session,label),connectedNodes});
  }
  try{
   await page.goto('/');await expect(page.getByRole('button',{name:'Send',exact:true})).toBeVisible();
   for(let i=0;i<3;i++)await work(page,'warm-'+i);
   await sample('baseline');
   for(let i=1;i<=15;i++){
    await work(page,i);completed=i;
    if(i%5===0)await sample('cycle-'+i);
   }
   expect(samples).toHaveLength(4);
   // Census only after final comparable sample: inspection can itself retain nodes.
   if(name.startsWith('tab'))detached=await collectDetachedNodeSummary(session);
  }finally{
   const metrics=['heapUsedBytes','nodes','connectedNodes','documents','listeners'];
   const report={schemaVersion:1,workload:name,platform:process.platform,browserVersion:browser.version(),completed,samples,detached,deltas:samples.length>=2?Object.fromEntries(metrics.map(k=>[k,batchDelta(samples,k)])):null};
   await mkdir('test-results/memory',{recursive:true});
   await writeFile('test-results/memory/diagnostic-'+name+'.json',JSON.stringify(report,null,2)+'\n');
   console.log('MEMORY_DIAGNOSTIC '+JSON.stringify(report));
   await session.detach().catch(()=>{});
  }
 });
}
