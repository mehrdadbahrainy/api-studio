import {test,expect} from '@playwright/test';
import {mkdir,writeFile,readFile} from 'node:fs/promises';
import {answerDialog} from '../helpers/dialog.mjs';
import {collectRendererSample,collectConnectedNodes,collectDetachedNodeSummary,growthWindows} from './renderer-metrics.mjs';
import {captureSnapshot,snapshotIndex,compareSnapshots} from './heap-snapshot.mjs';

test.skip(process.env.API_STUDIO_SCENARIO_MEMORY!=='1','Dedicated scenario memory investigation only');
const base='http://127.0.0.1:4311';
const count=100;
const labels=['native:blink::UndoStep','native:blink::NetworkResourcesData::ResourceData','native:PerformanceResourceTiming','object:AbortController','object:AbortSignal','code'];
const key='api-studio.workspace.v1';
function fixture(mode){
 const request=(id,method,url,authMode='none')=>({id,collectionId:'qa-flow',name:id,method,url,params:[],headers:[],bodyMode:'none',body:'',formData:[],authMode,bearerToken:authMode==='bearer'?'{{token}}':'',basicUsername:'',basicPassword:''});
 const requests=[request('login','POST',base+'/scenario/login'),request('create','POST',base+'/scenario/orders','bearer'),request('read','GET',base+'/scenario/orders/{{orderId}}','bearer'),request('large','GET',base+'/payload?kind=large'),request('slow','GET',base+'/delay?ms=5000')];
 const step=(id,requestId,expected=200,extractions=[])=>({id,requestId,assertions:[{kind:'status-equals',expected}],extractions});
 const flow=[step('s1','login',200,[{source:'json',path:'$.token',variable:'token',secret:true}]),step('s2','create',201,[{source:'json',path:'$.id',variable:'orderId'}]),step('s3','read')];
 if(mode==='failure')flow[1].assertions[0].expected=200;
 if(mode==='cancel')flow.splice(0,flow.length,step('s1','slow'),step('s2','login'));
 if(mode==='large')flow.splice(0,flow.length,...Array.from({length:5},(_,i)=>step('s'+i,'large')));
 return {version:1,collections:[{id:'qa-flow',name:'Scenario fixture',requests}],environments:[],selectedEnvironmentId:null,history:[],scenarios:[{id:'qa-scenario',name:'Memory flow',steps:flow,stopOnFailure:true}]};
}
async function seed(page,mode){
 await page.goto('/');
 await page.evaluate(({key,value})=>localStorage.setItem(key,JSON.stringify(value)),{key,value:fixture(mode)});
 await page.reload();
 await page.getByRole('tab',{name:'Scenarios'}).click();
 await expect(page.getByRole('button',{name:'Open scenario Memory flow'})).toBeVisible();
}
async function cycle(page,mode,i){
 await page.getByRole('button',{name:'Open scenario Memory flow'}).click();
 const dialog=page.getByRole('dialog',{name:'Scenario Builder'});
 await expect(dialog.locator('.scenario-results')).toHaveCount(0);
 if(mode!=='open-close'){
  const started=mode==='cancel'?page.waitForRequest(r=>r.method()==='GET'&&r.url()===base+'/delay?ms=5000'):null;
  await dialog.getByRole('button',{name:'Run scenario'}).click();
  await answerDialog(page,true);
  if(started){await started;await dialog.getByRole('button',{name:'Cancel run'}).click();}
  const report=dialog.getByRole('status',{name:'Scenario test results'});
  const expected=mode==='cancel'?['1 Cancelled','1 Skipped']:mode==='failure'?['1 Passed','1 Failed','1 Skipped']:mode==='large'?['5 Passed','0 Failed']:['3 Passed','0 Failed'];
  for(const value of expected)await expect(report).toContainText(value);
  await expect(report).not.toContainText('qa-private-fake-token');
  if(mode==='export'){
   const [download]=await Promise.all([page.waitForEvent('download'),dialog.getByRole('button',{name:'Export redacted report'}).click()]);
   try{
    const raw=await readFile(await download.path(),'utf8');
    expect(raw).not.toContain('qa-private-fake-token');expect(raw).not.toContain('scenarioId');
    expect(JSON.parse(raw)).toMatchObject({passed:3,failed:0,skipped:0,cancelled:0});
   }finally{await download.delete();}
  }
 }
 await dialog.getByRole('button',{name:'Close',exact:true}).click();
 await expect(dialog).toHaveCount(0);
 const state=await page.evaluate(key=>{const raw=localStorage.getItem(key);const data=JSON.parse(raw);return {scenarios:data.scenarios?.length,history:data.history?.length,containsToken:raw.includes('qa-private-fake-token'),containsReport:raw.includes('scenarioReport')};},key);
 expect(state).toEqual({scenarios:1,history:0,containsToken:false,containsReport:false});
}
for(const mode of ['open-close','success','failure','cancel','large','export']){
 test('scenario memory '+mode,async({page,browser})=>{
  test.setTimeout(240000);
  await seed(page,mode);
  const session=await page.context().newCDPSession(page);
  const errors=[];const onError=e=>errors.push(e.name);page.on('pageerror',onError);
  const samples=[];let completed=0,comparison=null,detached=null;
  async function sample(cycle){
   await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
   return {cycle,...await collectRendererSample(session,'cycle-'+cycle),connectedNodes:await collectConnectedNodes(page)};
  }
  try{
   for(let i=0;i<5;i++)await cycle(page,mode,i);
   samples.push(await sample(0));
   const before=snapshotIndex(await captureSnapshot(session));
   for(let i=1;i<=count;i++){await cycle(page,mode,i);completed=i;if(i%25===0)samples.push(await sample(i));}
   expect(samples).toHaveLength(5);expect(errors).toEqual([]);
   comparison=compareSnapshots(before,await captureSnapshot(session),labels);
   detached=await collectDetachedNodeSummary(session);
  }finally{
   try{
    const metrics=['heapUsedBytes','nodes','connectedNodes','documents','listeners'];
    const report={schemaVersion:1,mode,count,completed,browserVersion:browser.version(),samples,comparison,detached,pageErrors:errors.length,growth:samples.length>=3?Object.fromEntries(metrics.map(k=>[k,growthWindows(samples,k)])):null};
    await mkdir('test-results/memory',{recursive:true});
    await writeFile('test-results/memory/scenario-'+mode+'.json',JSON.stringify(report,null,2)+'\n');
    console.log('SCENARIO_MEMORY '+JSON.stringify(report));
   }finally{page.off('pageerror',onError);await session.detach().catch(()=>{});}
  }
 });
}
