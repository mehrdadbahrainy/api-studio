import {test,expect} from '@playwright/test';
import {mkdir,writeFile} from 'node:fs/promises';
import {answerDialog} from '../helpers/dialog.mjs';
import {collectRendererSample,summarizeSamples} from './renderer-metrics.mjs';

const fixture='http://127.0.0.1:4311';
async function cycle(page,i){
  const tabs=page.getByRole('tablist',{name:'Open requests'});
  await page.getByRole('button',{name:'Open new request tab'}).click();
  await page.getByRole('textbox',{name:'Request name'}).fill('Memory cycle '+i);
  await page.getByRole('textbox',{name:'Request URL'}).fill(fixture+'/payload?kind=large');
  await page.getByRole('button',{name:'Send',exact:true}).click();
  await expect(page.locator('.response-code')).toBeVisible();
  expect((await page.locator('.response-code').textContent()).length).toBe(500000);
  await page.getByRole('button',{name:'Clear response',exact:true}).click();
  await expect(page.locator('.response-code')).toHaveCount(0);
  await page.getByRole('textbox',{name:'Request URL'}).fill(fixture+'/delay?ms=5000');
  await page.getByRole('button',{name:'Send',exact:true}).click();
  await page.getByRole('button',{name:'Cancel',exact:true}).click();
  await expect(page.getByRole('alert')).toContainText('Request cancelled');
  await page.getByRole('button',{name:'Close tab Memory cycle '+i}).click();
  await page.getByRole('button',{name:'Discard changes'}).click();
  await expect(tabs.getByRole('tab')).toHaveCount(1);
  await page.getByRole('button',{name:'Help and About'}).click();
  await expect(page.getByRole('dialog',{name:'API Studio'})).toBeVisible();
  await page.getByRole('button',{name:'Close Help and About'}).click();
  await expect(page.getByRole('dialog',{name:'API Studio'})).toHaveCount(0);
  await page.getByRole('button',{name:'Workspace actions'}).click();
  await page.getByRole('button',{name:'Portable projects (CLI / Git)'}).click();
  const project=page.getByRole('dialog',{name:'Portable projects'});
  await project.getByRole('textbox',{name:'Project JSON'}).fill(JSON.stringify({fixture:'x'.repeat(600000)}));
  await project.getByRole('button',{name:'Close project'}).click();
  await expect(project).toHaveCount(0);
  await page.getByRole('tab',{name:'History',exact:true}).click();
  await page.getByRole('button',{name:'Clear history'}).click();
  await answerDialog(page);
  await expect(page.locator('.history-item')).toHaveCount(0);
  await page.getByRole('tab',{name:'Collections',exact:true}).click();
}
test('production renderer memory baseline under repeated real UI lifecycle',async({page,browser},testInfo)=>{
 const samples=[];
 const errors=[];page.on('pageerror',error=>errors.push(error.name));
 const session=await page.context().newCDPSession(page);
 const warmup=3,measured=20,batch=5;
 let completed=0;
 try{
  await page.goto('/');
  await expect(page.getByRole('button',{name:'Send',exact:true})).toBeVisible();
  for(let i=0;i<warmup;i++)await cycle(page,'warm-'+i);
  samples.push(await collectRendererSample(session,'baseline'));
  for(let i=1;i<=measured;i++){
    await cycle(page,i);completed=i;
    if(i%batch===0)samples.push(await collectRendererSample(session,'cycle-'+i));
  }
  expect(errors).toEqual([]);
  // First phase records evidence, not an arbitrary uncalibrated heap threshold.
  expect(samples).toHaveLength(5);
 }finally{
  const report={schemaVersion:1,platform:process.platform,arch:process.arch,browserVersion:browser.version(),build:'production',warmup,measured,completed,samples,summary:samples.length>=2?summarizeSamples(samples):null,pageErrorCount:errors.length};
  await mkdir('test-results/memory',{recursive:true});
  await writeFile('test-results/memory/renderer.json',JSON.stringify(report,null,2)+'\n');
  await testInfo.attach('renderer-memory',{body:JSON.stringify(report,null,2),contentType:'application/json'});
  console.log('MEMORY_REPORT '+JSON.stringify(report));
  await session.detach().catch(()=>{});
 }
});
