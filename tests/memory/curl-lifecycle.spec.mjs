import {test,expect} from '@playwright/test';
import {mkdir,writeFile} from 'node:fs/promises';
import {performance} from 'node:perf_hooks';
import {answerDialog} from '../helpers/dialog.mjs';
import {collectRendererSample,collectConnectedNodes,summarizeSamples} from './renderer-metrics.mjs';

const fixture='http://127.0.0.1:4311';
test('bounded cURL import/export and completed snapshot lifecycle in production renderer',async({page,browser},testInfo)=>{
 const session=await page.context().newCDPSession(page);
 const warmup=4,measured=20,batch=5,samples=[],durations=[],errors=[];
 page.on('pageerror',e=>errors.push(e.name));
 let completed=0,connectedBaseline=null;
 async function cycle(i){
  const start=performance.now();
  const command="curl '"+fixture+"/echo?cycle="+i+"' -H 'Content-Type: application/json' --data-raw '{\"payload\":\""+String(i).padStart(6,'0')+'x'.repeat(48_000)+"\"}'";
  await page.getByRole('button',{name:'Import cURL',exact:true}).click();
  let modal=page.getByRole('dialog',{name:'Import cURL'});
  await modal.getByRole('textbox',{name:'cURL command'}).fill(command);
  await modal.getByRole('button',{name:'Parse',exact:true}).click();
  await modal.getByRole('button',{name:'Import request'}).click();
  await page.getByRole('button',{name:'Send',exact:true}).click();
  await expect(page.locator('.response-code')).toContainText('payload');
  await page.getByRole('button',{name:'Copy as cURL',exact:true}).click();
  modal=page.getByRole('dialog',{name:'Copy as cURL'});
  await modal.getByRole('radio',{name:'Last completed request in this tab'}).check();
  await expect(modal.getByRole('textbox',{name:'cURL preview'})).toHaveValue(/^# Redacted template/);
  await modal.getByRole('checkbox',{name:'Include all request values'}).check();
  expect((await modal.getByRole('textbox',{name:'cURL preview'}).inputValue()).length).toBeGreaterThan(48_000);
  await modal.getByRole('checkbox',{name:'Include all request values'}).uncheck();
  await expect(modal.getByRole('textbox',{name:'cURL preview'})).toHaveValue(/^# Redacted template/);
  await modal.getByRole('button',{name:'Cancel',exact:true}).click();
  await page.getByRole('button',{name:'Clear response',exact:true}).click();
  await page.getByRole('button',{name:'Copy as cURL',exact:true}).click();
  modal=page.getByRole('dialog',{name:'Copy as cURL'});
  await expect(modal.getByRole('radio',{name:'Last completed request in this tab'})).toBeDisabled();
  await modal.getByRole('button',{name:'Cancel',exact:true}).click();
  await page.locator('.open-request-tab.active .close-request-tab').click();
  await page.getByRole('button',{name:'Discard changes',exact:true}).click();
  await expect(page.locator('.open-request-tab')).toHaveCount(1);
  await expect(page.locator('.curl-dialog,.response-code')).toHaveCount(0);
  await page.getByRole('tab',{name:'History',exact:true}).click();
  await page.getByRole('button',{name:'Clear history'}).click();await answerDialog(page);
  await expect(page.locator('.history-item')).toHaveCount(0);
  await page.getByRole('tab',{name:'Collections',exact:true}).click();
  return performance.now()-start;
 }
 async function sample(label){
  await expect(page.locator('.toast')).toHaveCount(0,{timeout:5000});
  const connected=await collectConnectedNodes(page);
  if(connectedBaseline===null)connectedBaseline=connected;
  else expect(connected).toBe(connectedBaseline);
  samples.push({...await collectRendererSample(session,label),connectedNodes:connected});
 }
 try{
  await page.goto('/');
  for(let i=0;i<warmup;i++)await cycle(-i);
  await sample('baseline');
  for(let i=1;i<=measured;i++){durations.push(await cycle(i));completed=i;if(i%batch===0)await sample('cycle-'+i);}
  expect(errors).toEqual([]);expect(samples).toHaveLength(5);
 }finally{
  const ordered=[...durations].sort((a,b)=>a-b);
  const report={schemaVersion:1,browserVersion:browser.version(),build:'production',warmup,measured,completed,
   inputBodyChars:48000,samples,summary:samples.length>=2?summarizeSamples(samples):null,
   cycleP95Ms:ordered.length?ordered[Math.ceil(ordered.length*.95)-1]:null,pageErrorCount:errors.length};
  // Memory and wall-time measurements are diagnostics, not calibrated no-leak
  // claims. Functional lifetime and connected DOM invariants are hard gates.
  await mkdir('test-results/memory',{recursive:true});
  await writeFile('test-results/memory/curl-lifecycle.json',JSON.stringify(report,null,2)+'\n');
  await testInfo.attach('curl-lifecycle',{body:JSON.stringify(report,null,2),contentType:'application/json'});
  console.log('CURL_LIFECYCLE_REPORT '+JSON.stringify(report));
  await session.detach().catch(()=>{});
 }
});
