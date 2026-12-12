import {expect} from '@playwright/test';
import {performance} from 'node:perf_hooks';
import {writePerformance} from '../performance/report.mjs';
import {answerDialog} from '../helpers/dialog.mjs';
const paint=page=>page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
export async function nativePerformance(page){
 const values={openTab:[],discardTab:[],smallResponse:[],largeResponse:[],clearResponse:[],verifiedSave:[]};
 const errors=[];const onError=e=>errors.push(e.name);page.on('pageerror',onError);
 const session=await page.context().newCDPSession(page);
 const runtime=(await session.send('Browser.getVersion')).product;await session.detach();
 async function measure(key,i,fn){const t=performance.now();await fn();if(i>=5)values[key].push(performance.now()-t);}
 const tabs=page.getByRole('tablist',{name:'Open requests'}).getByRole('tab');
 const count=await tabs.count();
 try{
  for(let i=0;i<25;i++){
   await measure('openTab',i,async()=>{await page.getByRole('button',{name:'Open new request tab'}).click();await expect(tabs).toHaveCount(count+1);await paint(page);});
   await measure('discardTab',i,async()=>{await page.getByRole('button',{name:'Close tab Untitled request',exact:true}).click();await page.getByRole('button',{name:'Discard changes'}).click();await expect(tabs).toHaveCount(count);await paint(page);});
  }
  // Use one disposable draft; save one request, then edit that same request.
  await page.getByRole('button',{name:'Open new request tab'}).click();
  await page.getByRole('textbox',{name:'Request name'}).fill('Native performance fixture');
  for(let i=0;i<25;i++){
   const url='http://127.0.0.1:4311/echo?nativePerf='+i;
   await page.getByRole('textbox',{name:'Request URL'}).fill(url);
   await measure('verifiedSave',i,async()=>{
    await page.getByRole('button',{name:/Save request/}).click();
    await expect.poll(()=>page.evaluate(async url=>{
     const raw=await window.__TAURI_INTERNALS__.invoke('read_protected_workspace');
     return JSON.parse(raw).collections.flatMap(c=>c.requests).some(r=>r.name==='Native performance fixture'&&r.url===url);
    },url),{timeout:30000}).toBe(true);
    await expect(page.locator('.draft-indicator')).toHaveText('Saved');await paint(page);
   });
  }
  for(const [kind,metric] of [['text','smallResponse'],['large','largeResponse']]){
   await page.getByRole('textbox',{name:'Request URL'}).fill('http://127.0.0.1:4311/payload?kind='+kind);
   for(let i=0;i<25;i++){
    await measure(metric,i,async()=>{
     await page.getByRole('button',{name:'Send',exact:true}).click();
     const body=page.locator('.response-code');await expect(body).toBeVisible();
     if(kind==='large')expect(await body.evaluate(el=>el.textContent.length)).toBe(500000);
     else expect(await body.evaluate(el=>el.textContent.length)).toBeGreaterThan(0);
     await expect(page.getByRole('button',{name:'Send',exact:true})).toBeEnabled();await paint(page);
    });
    if(kind==='large')await measure('clearResponse',i,async()=>{await page.getByRole('button',{name:'Clear response',exact:true}).click();await expect(page.locator('.response-code')).toHaveCount(0);await paint(page);});
    else{await page.getByRole('button',{name:'Clear response',exact:true}).click();await expect(page.locator('.response-code')).toHaveCount(0);}
   }
  }
  // The next acceptance phase deliberately replaces the fixture workspace.
  // Leave the native smoke's existing first-run data untouched by running
  // this diagnostic only after all of its integrity assertions have passed.
  expect(errors).toEqual([]);
 }finally{page.off('pageerror',onError);await writePerformance('native-interaction',values,{runtime,clock:'Node monotonic wall time including CDP, automation, DPAPI verification and two animation frames'});}
}
