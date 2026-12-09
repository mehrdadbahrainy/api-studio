import {test,expect} from '@playwright/test';
import {mkdir,writeFile} from 'node:fs/promises';
import {captureSnapshot,snapshotIndex,compareSnapshots} from './heap-snapshot.mjs';
import {collectRendererSample,collectConnectedNodes,collectDetachedNodeSummary,growthWindows} from './renderer-metrics.mjs';

test.skip(process.env.API_STUDIO_HEAP_INVESTIGATION!=='1','Dedicated synthetic heap investigation only');
const labels=['native:blink::UndoStep','native:blink::InsertIntoTextNodeCommand','native:blink::DeleteFromTextNodeCommand','native:blink::RemoveNodeCommand','native:blink::AppendNodeCommand','code'];
const checkpoints=[0,100,250,500,750,1000,1500,2000];
async function report(name,data){
 await mkdir('test-results/memory',{recursive:true});
 await writeFile('test-results/memory/undo-'+name+'.json',JSON.stringify(data,null,2)+'\n');
 console.log('UNDO_INVESTIGATION '+JSON.stringify(data));
}
async function bareSetup(page){
 await page.goto('about:blank');
 await page.setContent('<button id="open">Open new request tab</button><button id="stable">Existing tab</button><input aria-label="Request name" value="Existing request"><main></main>');
 await page.evaluate(()=>{
  const stable=document.querySelector('#stable'),main=document.querySelector('main'),field=document.querySelector('input');
  document.querySelector('#open').addEventListener('click',()=>{
   field.value='Untitled request';
   const close=document.createElement('button');close.textContent='Close tab';
   const discard=document.createElement('button');discard.textContent='Discard changes';
   close.addEventListener('click',()=>{main.append(discard);discard.focus();});
   discard.addEventListener('click',()=>{main.replaceChildren();field.value='Existing request';stable.focus();});
   main.append(close);
  });
 });
}
async function cycle(page,target,mode,i){
 await page.getByRole('button',{name:'Open new request tab'}).click();
 const field=page.getByRole('textbox',{name:'Request name'}),name='Memory '+i;
 if(mode==='keyboard'){
  await field.focus();await field.press('ControlOrMeta+a');await field.pressSequentially(name);
 }else if(mode==='fill')await field.fill(name);
 else await field.evaluate((el,v)=>{el.value=v;el.dispatchEvent(new Event('input',{bubbles:true}));},name);
 await expect(field).toHaveValue(name);
 await page.getByRole('button',{name:target==='app'?'Close tab '+name:'Close tab',exact:true}).click();
 await page.getByRole('button',{name:'Discard changes'}).click();
 if(target==='app')await expect(page.getByRole('tablist',{name:'Open requests'}).getByRole('tab')).toHaveCount(1);
 else await expect(field).toHaveValue('Existing request');
}
async function sample(page,session,i,before){
 await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
 const renderer=await collectRendererSample(session,'cycle-'+i),connectedNodes=await collectConnectedNodes(page);
 const raw=await captureSnapshot(session),index=snapshotIndex(raw);
 const groups=Object.fromEntries(labels.map(label=>[label,index.groups.get(label)??{count:0,bytes:0}]));
 const comparison=before?compareSnapshots(before,raw,labels):null;
 return {index,metrics:{cycle:i,...renderer,connectedNodes,groups,tracked:comparison?.tracked??null}};
}
for(const target of ['app','bare']){
 for(const mode of ['keyboard','fill','input']){
  test('long undo history '+target+' '+mode,async({page,browser})=>{
   test.setTimeout(1200000);
   if(target==='app'){await page.goto('/');await expect(page.getByRole('button',{name:'Send',exact:true})).toBeVisible();}
   else await bareSetup(page);
   const session=await page.context().newCDPSession(page);
   const samples=[];let completed=0,detached=null;
   try{
    for(let i=0;i<10;i++)await cycle(page,target,mode,'warm-'+i);
    const baseline=await sample(page,session,0,null);samples.push(baseline.metrics);
    for(let i=1;i<=2000;i++){
     await cycle(page,target,mode,i);completed=i;
     if(checkpoints.includes(i))samples.push((await sample(page,session,i,baseline.index)).metrics);
    }
    expect(samples.map(s=>s.cycle)).toEqual(checkpoints);
    detached=await collectDetachedNodeSummary(session);
   }finally{
    try{
     const growth=samples.length>=3?growthWindows(samples,'heapUsedBytes'):null;
     const undo=samples.map(s=>({cycle:s.cycle,count:s.groups['native:blink::UndoStep'].count}));
     await report(target+'-'+mode,{schemaVersion:1,target,mode,completed,browserVersion:browser.version(),samples,undo,growth,detached});
    }finally{await session.detach().catch(()=>{});}
   }
  });
 }
}
// Behavioural probe: record whether a closed tab's edit can affect the
// surviving tab. No expectation about browser undo history is assumed.
test('undo ownership across request tabs',async({page,browser})=>{
 await page.goto('/');await expect(page.getByRole('button',{name:'Send',exact:true})).toBeVisible();
 const field=page.getByRole('textbox',{name:'Request name'});
 const original=await field.inputValue();
 await field.focus();await field.press('End');await field.pressSequentially(' QA');
 const edited=await field.inputValue();expect(edited).not.toBe(original);
 await field.press('ControlOrMeta+z');const sameTabUndo=await field.inputValue();
 await field.press('ControlOrMeta+Shift+z');const sameTabRedo=await field.inputValue();
 await page.getByRole('button',{name:'Open new request tab'}).click();
 await field.focus();await field.press('ControlOrMeta+a');await field.pressSequentially('Discarded QA tab');
 await expect(field).toHaveValue('Discarded QA tab');
 await page.getByRole('button',{name:'Close tab Discarded QA tab',exact:true}).click();
 await page.getByRole('button',{name:'Discard changes'}).click();
 await expect(page.getByRole('tablist',{name:'Open requests'}).getByRole('tab')).toHaveCount(1);
 const restored=await field.inputValue();
 await field.focus();await field.press('ControlOrMeta+z');const crossTabUndo=await field.inputValue();
 await report('ownership',{schemaVersion:1,browserVersion:browser.version(),original,edited,sameTabUndo,sameTabRedo,restored,crossTabUndo,closedTabTextRestored:crossTabUndo.includes('Discarded QA tab'),sameTabUndoRestored:sameTabUndo===original,sameTabRedoRestored:sameTabRedo===edited});
});
