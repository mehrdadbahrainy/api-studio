import {test,expect} from '@playwright/test';
import {mkdir,writeFile} from 'node:fs/promises';
import {performance} from 'node:perf_hooks';
import {cpus,totalmem} from 'node:os';
import {answerDialog} from '../helpers/dialog.mjs';

test.skip(process.env.API_STUDIO_PERFORMANCE!=='1','Dedicated performance baseline only');
const base='http://127.0.0.1:4311',key='api-studio.workspace.v1';
const request=(id,name,url,method='GET',authMode='none')=>({id,collectionId:'c',name,url,method,params:[],headers:[],bodyMode:'none',body:'',formData:[],authMode,bearerToken:authMode==='bearer'?'{{token}}':'',basicUsername:'',basicPassword:''});
const step=(id,requestId,expected=200,extractions=[])=>({id,requestId,assertions:[{kind:'status-equals',expected}],extractions});
function fixture(size){
 const requests=Array.from({length:size},(_,i)=>request('r'+i,'Perf request '+String(i).padStart(4,'0'),base+'/echo?qa='+i));
 requests.push(request('login','Login',base+'/scenario/login','POST'),request('create','Create',base+'/scenario/orders','POST','bearer'),request('read','Read',base+'/scenario/orders/{{orderId}}','GET','bearer'));
 return {version:1,collections:[{id:'c',name:'Performance fixture',requests}],environments:[],selectedEnvironmentId:null,history:[],scenarios:[{id:'s',name:'Performance flow',stopOnFailure:true,steps:[step('s1','login',200,[{source:'json',path:'$.token',variable:'token',secret:true}]),step('s2','create',201,[{source:'json',path:'$.id',variable:'orderId'}]),step('s3','read')]}]};
}
async function ready(page){await expect(page.getByRole('button',{name:'Send',exact:true})).toBeEnabled();}
async function paint(page){await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));}
async function seed(page,size){
 await page.goto('/');await ready(page);
 await page.evaluate(({key,value})=>localStorage.setItem(key,JSON.stringify(value)),{key,value:fixture(size)});
 await page.reload();await ready(page);
 await expect(page.getByRole('textbox',{name:'Request name'})).toHaveValue('Perf request 0000');
}
function stats(values){
 if(!values.length)return null;
 const sorted=[...values].sort((a,b)=>a-b);
 const q=p=>sorted[Math.max(0,Math.ceil(p*sorted.length)-1)];
 return {count:values.length,minMs:sorted[0],medianMs:q(.5),p95Ms:q(.95),maxMs:sorted.at(-1),meanMs:values.reduce((a,b)=>a+b,0)/values.length};
}
async function report(browser,name,measurements,extra={}){
 const data={schemaVersion:1,name,browser:browser.version(),node:process.version,platform:process.platform,arch:process.arch,logicalCpus:cpus().length,cpuModel:cpus()[0]?.model,totalMemoryBytes:totalmem(),commit:process.env.GITHUB_SHA??null,runId:process.env.GITHUB_RUN_ID??null,clock:'Node monotonic wall time; includes browser automation and scheduling',measurements:Object.fromEntries(Object.entries(measurements).map(([k,v])=>[k,{...stats(v),samplesMs:v}])),...extra};
 await mkdir('test-results/performance',{recursive:true});await writeFile('test-results/performance/'+name+'.json',JSON.stringify(data,null,2)+'\n');console.log('PERFORMANCE_BASELINE '+JSON.stringify(data));
}
async function measure(values,work){const t=performance.now();await work();values?.push(performance.now()-t);}
for(const size of [10,500]){
 test('production navigation and startup '+size,async({browser,page})=>{
  test.setTimeout(240000);
  const values={freshContextStartup:[],warmReload:[],filter:[],switchTab:[],openTab:[],discardTab:[],saveRequest:[]};
  try{
   // Fresh contexts share the already running browser binary, not a cold OS process.
   for(let i=0;i<15;i++){
    const ctx=await browser.newContext({baseURL:base.replace('4311','4200')});
    try{
     await ctx.addInitScript(({key,value})=>{if(location.origin==='http://127.0.0.1:4200'&&!localStorage.getItem(key))localStorage.setItem(key,JSON.stringify(value));},{key,value:fixture(size)});
     const p=await ctx.newPage();
     await measure(i<3?null:values.freshContextStartup,async()=>{await p.goto('/');await ready(p);await expect(p.getByRole('textbox',{name:'Request name'})).toHaveValue('Perf request 0000');await paint(p);});
    }finally{await ctx.close();}
   }
   await seed(page,size);
   for(let i=0;i<15;i++)await measure(i<3?null:values.warmReload,async()=>{await page.reload();await ready(page);await expect(page.getByRole('textbox',{name:'Request name'})).toHaveValue('Perf request 0000');await paint(page);});
   const filter=page.getByRole('textbox',{name:'Filter requests'});
   const last='Perf request '+String(size-1).padStart(4,'0');
   for(let i=0;i<35;i++){
    await filter.fill('');
    await expect(page.locator('.request-nav')).toHaveCount(size+3);
    await measure(i<5?null:values.filter,async()=>{await filter.fill(last);await expect(page.locator('.request-nav')).toHaveCount(1);await expect(page.locator('.request-nav')).toContainText(last);await paint(page);});
   }
   await filter.fill('');
   await page.locator('.request-nav').filter({hasText:last}).click();
   await expect(page.getByRole('textbox',{name:'Request name'})).toHaveValue(last);
   for(let i=0;i<55;i++){
    const name=i%2?'Perf request 0000':last;
    const target=i%2?last:'Perf request 0000';
    await page.getByRole('tab',{name:'Open '+name,exact:true}).click();
    await measure(i<5?null:values.switchTab,async()=>{await page.getByRole('tab',{name:'Open '+target,exact:true}).click();await expect(page.getByRole('textbox',{name:'Request name'})).toHaveValue(target);await paint(page);});
   }
   const tabs=page.getByRole('tablist',{name:'Open requests'}).getByRole('tab'),baseline=await tabs.count();
   for(let i=0;i<35;i++){
    await measure(i<5?null:values.openTab,async()=>{await page.getByRole('button',{name:'Open new request tab'}).click();await expect(tabs).toHaveCount(baseline+1);await expect(page.getByRole('textbox',{name:'Request name'})).toHaveValue('Untitled request');await paint(page);});
    await measure(i<5?null:values.discardTab,async()=>{await page.getByRole('button',{name:'Close tab Untitled request',exact:true}).click();await page.getByRole('button',{name:'Discard changes'}).click();await expect(tabs).toHaveCount(baseline);await paint(page);});
   }
   await page.getByRole('tab',{name:'Open Perf request 0000',exact:true}).click();
   for(let i=0;i<25;i++){
    const url=base+'/echo?save='+i;
    await page.getByRole('textbox',{name:'Request URL'}).fill(url);
    await measure(i<5?null:values.saveRequest,async()=>{
     await page.getByRole('button',{name:/Save request/}).click();
     await expect.poll(()=>page.evaluate(key=>JSON.parse(localStorage.getItem(key)).collections[0].requests.find(r=>r.id==='r0')?.url,key)).toBe(url);
     await expect(page.locator('.draft-indicator')).toHaveText('Saved');await paint(page);
    });
   }
  }finally{await report(browser,'navigation-'+size,values,{savedRequestCount:size+3});}
 });
}
test('real HTTP response and scenario baseline',async({page,browser})=>{
 test.setTimeout(240000);
 const values={smallResponse:[],largeResponse:[],clearResponse:[],scenarioRun:[],requestCancel:[]};
 try{
  await seed(page,10);
  for(const [kind,metric] of [['text','smallResponse'],['large','largeResponse']]){
   await page.getByRole('textbox',{name:'Request URL'}).fill(base+'/payload?kind='+kind);
   for(let i=0;i<25;i++){
    await measure(i<5?null:values[metric],async()=>{
     await page.getByRole('button',{name:'Send',exact:true}).click();
     const body=page.locator('.response-code');await expect(body).toBeVisible();
     if(kind==='large')expect(await body.evaluate(el=>el.textContent.length)).toBe(500000);
     else expect(await body.evaluate(el=>el.textContent.length)).toBeGreaterThan(0);
     await ready(page);await paint(page);
    });
    await measure(i<5||kind!=='large'?null:values.clearResponse,async()=>{await page.getByRole('button',{name:'Clear response',exact:true}).click();await expect(page.locator('.response-code')).toHaveCount(0);await paint(page);});
   }
  }
  await page.getByRole('tab',{name:'Scenarios'}).click();
  for(let i=0;i<25;i++){
   await page.getByRole('button',{name:'Open scenario Performance flow'}).click();
   const d=page.getByRole('dialog',{name:'Scenario Builder'});
   await d.getByRole('button',{name:'Run scenario'}).click();
   await measure(i<5?null:values.scenarioRun,async()=>{await answerDialog(page,true);await expect(d.getByRole('status',{name:'Scenario test results'})).toContainText('3 Passed');await paint(page);});
   await d.getByRole('button',{name:'Close',exact:true}).click();await expect(d).toHaveCount(0);
  }
  // Measure cancellation only after observing the actual slow HTTP request.
  await page.getByRole('tab',{name:'Collections'}).click();
  await page.getByRole('textbox',{name:'Request URL'}).fill(base+'/delay?ms=5000');
  for(let i=0;i<25;i++){
   const started=page.waitForRequest(r=>r.url()===base+'/delay?ms=5000');
   await page.getByRole('button',{name:'Send',exact:true}).click();await started;
   await measure(i<5?null:values.requestCancel,async()=>{await page.getByRole('button',{name:'Cancel',exact:true}).click();await expect(page.getByRole('alert')).toContainText('Request cancelled');await ready(page);await paint(page);});
  }
 }finally{await report(browser,'http-scenario',values,{cancelMetric:'single request cancellation, not scenario cancellation',largePayloadBytes:600000,previewCharacters:500000});}
});
