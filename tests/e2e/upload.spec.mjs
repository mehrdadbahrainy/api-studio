import {test} from '@playwright/test';
import {uploadUiAcceptance} from '../helpers/upload-ui-acceptance.mjs';
test('real browser binary and multipart uploads, missing/oversize, reload privacy, redirects',async({page})=>{
  test.setTimeout(90000);
  await page.goto('/');
  await uploadUiAcceptance(page);
});

import {expect} from '@playwright/test';
import {answerDialog} from '../helpers/dialog.mjs';
const file={name:'qa-scenario-private.bin',mimeType:'application/octet-stream',buffer:Buffer.from([0,255,127,1])};
const key='api-studio.workspace.v1';
function fixture(id){
 const request={id:'upload',collectionId:'c',name:'QA saved upload',method:'POST',url:'http://127.0.0.1:4311/qa/upload?case='+id,
 params:[],headers:[],bodyMode:'binary',body:'',formData:[],authMode:'none',bearerToken:'',basicUsername:'',basicPassword:''};
 const scenario={id:'s',name:'QA upload scenario',stopOnFailure:true,steps:[{id:'step',requestId:'upload',assertions:[{kind:'status-equals',expected:200},{kind:'json-equals',path:'$.base64',expected:file.buffer.toString('base64')}],extractions:[]}]};
 return {request,scenario,workspace:{version:1,collections:[{id:'c',name:'Fixture',requests:[request]}],environments:[],selectedEnvironmentId:null,history:[],scenarios:[scenario]}};
}
const hits=async(id)=>(await(await fetch('http://127.0.0.1:4311/qa/upload-count?case='+id)).json()).hits;
test('saved scenario sends selected session file and fails closed without selection after restart',async({page})=>{
 const id='saved-scenario-'+Date.now(),{workspace}=fixture(id);
 await page.goto('/');await page.evaluate(({key,workspace})=>localStorage.setItem(key,JSON.stringify(workspace)),{key,workspace});await page.reload();
 await page.locator('.editor-tabs').getByRole('button',{name:'Body',exact:true}).click();
 await page.getByLabel('Choose binary file',{exact:true}).setInputFiles(file);
 await page.getByRole('tab',{name:'Scenarios'}).click();
 await page.getByRole('button',{name:'Open scenario QA upload scenario'}).click();
 const dialog=page.getByRole('dialog',{name:'Scenario Builder'});
 await dialog.getByRole('button',{name:'Run scenario'}).click();await answerDialog(page,true);
 await expect(dialog.getByRole('status',{name:'Scenario test results'})).toContainText('1 Passed');
 expect(await hits(id)).toBe(1);
 await dialog.getByRole('button',{name:'Close',exact:true}).click();await page.reload();
 await page.getByRole('tab',{name:'Scenarios'}).click();
 await page.getByRole('button',{name:'Open scenario QA upload scenario'}).click();
 await dialog.getByRole('button',{name:'Run scenario'}).click();await answerDialog(page,true);
 await expect(dialog.getByRole('status',{name:'Scenario test results'})).toContainText('1 Failed');
 expect(await hits(id)).toBe(1);
});
test('portable scenario attachment selection is independent and per-run',async({page})=>{
 const id='portable-scenario-'+Date.now(),{request,scenario}=fixture(id);
 await page.goto('/');
 await page.getByRole('button',{name:'Workspace actions'}).click();
 await page.getByRole('button',{name:'Portable projects (CLI / Git)'}).click();
 const d=page.getByRole('dialog',{name:'Portable projects'});
 const project={format:'api-studio-project',version:1,folders:[],collections:[{id:'c',name:'Fixture',requests:[request]}],scenarios:[scenario],environments:[{id:'e',name:'Local',variables:[]}]};
 await d.getByRole('textbox',{name:'Project JSON'}).fill(JSON.stringify(project));await d.getByRole('checkbox').check();
 await d.getByRole('button',{name:'Prepare project run'}).click();
 await d.getByLabel('Run project scenario').selectOption('s');await d.getByLabel('Run project environment').selectOption('e');
 const run=d.getByRole('button',{name:'Run portable scenario'});
 await expect(run).toBeDisabled();expect(await hits(id)).toBe(0);
 await d.getByLabel('Choose project attachment').setInputFiles(file);
 await expect(run).toBeEnabled();await run.click();await answerDialog(page,true);
 await expect(d.getByRole('status',{name:'Portable scenario results'})).toContainText('1 Passed');
 expect(await hits(id)).toBe(1);
 await expect(run).toBeDisabled();
 expect(await d.getByRole('textbox',{name:'Project JSON'}).inputValue()).not.toContain(file.name);
});
