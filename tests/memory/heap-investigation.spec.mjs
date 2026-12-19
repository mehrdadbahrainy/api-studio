import {test,expect} from '@playwright/test';
import {mkdir,writeFile} from 'node:fs/promises';
import {captureSnapshot,snapshotIndex,compareSnapshots} from './heap-snapshot.mjs';
import {collectRendererSample,collectConnectedNodes,collectDetachedNodeSummary} from './renderer-metrics.mjs';

test.skip(process.env.API_STUDIO_HEAP_INVESTIGATION!=='1','Dedicated synthetic heap investigation only');
const count=100;
async function report(name,data){
 await mkdir('test-results/memory',{recursive:true});
 await writeFile('test-results/memory/heap-'+name+'.json',JSON.stringify(data,null,2)+'\n');
 console.log('HEAP_INVESTIGATION '+JSON.stringify(data));
}
async function sample(page,session,label){
 await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
 return {...await collectRendererSample(session,label),connectedNodes:await collectConnectedNodes(page)};
}
async function edit(field,mode,name){
 if(mode==='keyboard'){await field.focus();await field.press('ControlOrMeta+a');await field.pressSequentially(name);}
 else if(mode==='fill')await field.fill(name);
 else if(mode==='input')await field.evaluate((el,value)=>{el.value=value;el.dispatchEvent(new Event('input',{bubbles:true}));},name);
}
async function appCycle(page,mode,i){
 await page.getByRole('button',{name:'Open new request tab'}).click();
 const name=mode==='none'?'Untitled request':'Memory '+i;
 const field=page.getByRole('textbox',{name:'Request name'});
 await edit(field,mode,name);await expect(field).toHaveValue(name);
 await page.getByRole('button',{name:'Close tab '+name}).click();
 await page.getByRole('button',{name:'Discard changes'}).click();
 await expect(page.getByRole('tablist',{name:'Open requests'}).getByRole('tab')).toHaveCount(1);
}
async function bareSetup(page){
 await page.goto('about:blank');
 await page.setContent('<button id="open">Open new request tab</button><button id="stable">Existing tab</button><main></main>');
 await page.evaluate(()=>{
  const stable=document.querySelector('#stable'),main=document.querySelector('main');
  document.querySelector('#open').addEventListener('click',()=>{
   const section=document.createElement('section'),field=document.createElement('input'),close=document.createElement('button');
   field.setAttribute('aria-label','Request name');field.value='Untitled request';
   close.textContent='Close tab';
   const discard=document.createElement('button');discard.textContent='Discard changes';
   close.addEventListener('click',()=>{section.appendChild(discard);discard.focus();});
   discard.addEventListener('click',()=>{section.remove();stable.focus();});
   section.append(field,close);main.append(section);field.focus();
  });
 });
}
async function bareCycle(page,mode,i){
 await page.getByRole('button',{name:'Open new request tab'}).click();
 const field=page.getByRole('textbox',{name:'Request name'});
 const name=mode==='none'?'Untitled request':'Memory '+i;
 await edit(field,mode,name);await expect(field).toHaveValue(name);
 await page.getByRole('button',{name:'Close tab',exact:true}).click();
 await page.getByRole('button',{name:'Discard changes'}).click();
 await expect(field).toHaveCount(0);
}
for(const target of ['app','bare']){
 for(const mode of ['none','keyboard','fill','input']){
  test('heap retaining paths '+target+' '+mode,async({page,browser})=>{
   test.setTimeout(240000);
   const session=await page.context().newCDPSession(page);let completed=0;
   try{
    if(target==='app'){await page.goto('/');await expect(page.getByRole('button',{name:'Send',exact:true})).toBeVisible();}
    else await bareSetup(page);
    const cycle=target==='app'?appCycle:bareCycle;
    for(let i=0;i<10;i++)await cycle(page,mode,'warm-'+i);
    const baseline=await sample(page,session,'baseline');
    const before=snapshotIndex(await captureSnapshot(session));
    for(let i=1;i<=count;i++){await cycle(page,mode,i);completed=i;}
    const final=await sample(page,session,'final');
    const comparison=compareSnapshots(before,await captureSnapshot(session));
    const detached=await collectDetachedNodeSummary(session);
    expect(completed).toBe(count);
    await report(target+'-'+mode,{schemaVersion:1,target,mode,count,completed,platform:process.platform,browserVersion:browser.version(),baseline,final,detached,comparison});
   }finally{await session.detach().catch(()=>{});}
  });
 }
}
test('snapshot positive control identifies a strong path to retained objects',async({page})=>{
 await page.goto('about:blank');
 const session=await page.context().newCDPSession(page);
 try{
  const before=snapshotIndex(await captureSnapshot(session));
  await page.evaluate(()=>{
   class QaRetainedFixture{constructor(){this.data=Array.from({length:100},(_,i)=>i);}}
   window.__qaSnapshotControl=Array.from({length:100},()=>new QaRetainedFixture());
  });
  const result=compareSnapshots(before,await captureSnapshot(session));
  const entry=result.topByCount.find(x=>x.label==='object:QaRetainedFixture')??result.topByBytes.find(x=>x.label==='object:QaRetainedFixture');
  expect(entry?.countDelta).toBeGreaterThanOrEqual(100);
  expect(entry?.exampleStrongPath?.nodes.length).toBeGreaterThan(1);
  await page.evaluate(()=>{delete window.__qaSnapshotControl;});
  const released=compareSnapshots(before,await captureSnapshot(session),['object:QaRetainedFixture']);
  expect(released.tracked['object:QaRetainedFixture'].countDelta).toBe(0);
  expect(released.tracked['object:QaRetainedFixture'].newCount).toBe(0);
  await report('positive-control',{schemaVersion:1,retained:entry,released});
 }finally{await session.detach().catch(()=>{});}
});
