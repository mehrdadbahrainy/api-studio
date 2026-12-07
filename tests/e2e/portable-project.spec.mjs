import {test,expect} from '@playwright/test';
import {readFile} from 'node:fs/promises';
const key='api-studio.workspace.v1';
const request={id:'r',collectionId:'c',name:'Saved request',method:'GET',url:'{{baseUrl}}/orders',params:[],headers:[],bodyMode:'none',body:'',formData:[],authMode:'bearer',bearerToken:'{{token}}',basicUsername:'',basicPassword:''};
const workspace={version:1,collections:[{id:'c',name:'Orders',requests:[request]}],environments:[{id:'e',name:'Local',variables:[{id:'v',enabled:true,key:'token',value:'private-fixture-token'},{id:'b',enabled:true,key:'baseUrl',value:'http://private-fixture-host'}]}],selectedEnvironmentId:'e',history:[],scenarios:[{id:'s',name:'Order flow',stopOnFailure:true,steps:[{id:'step',requestId:'r',assertions:[{kind:'status-equals',expected:200}],extractions:[]}]}]};
async function open(page){
  await page.goto('/');
  await page.evaluate(({key,workspace})=>localStorage.setItem(key,JSON.stringify(workspace)),{key,workspace});
  await page.reload();
  await page.getByRole('button',{name:'Workspace actions'}).click();
  await page.getByRole('button',{name:'Portable projects (CLI / Git)'}).click();
  return page.getByRole('dialog',{name:'Portable projects'});
}
test('selected scenario template is reviewed, downloaded and reopened without changing workspace',async({page})=>{
  const d=await open(page);
  const before=await page.evaluate(key=>localStorage.getItem(key),key);
  await d.getByRole('combobox',{name:'Project scenario'}).selectOption('s');
  await d.getByRole('button',{name:'Create scenario template'}).click();
  const editor=d.getByRole('textbox',{name:'Project JSON'});
  await expect(d.getByRole('status')).toContainText('Template created');
  await expect(editor).toHaveValue(/"format": "api-studio-project"/);
  const text=await editor.inputValue();
  expect(text).not.toContain('private-fixture-token');expect(text).not.toContain('private-fixture-host');
  expect(JSON.parse(text).scenarios[0].id).toBe('s');
  const save=d.getByRole('button',{name:'Download project JSON'});
  await expect(save).toBeDisabled();
  const review=d.getByRole('checkbox');
  const prepare=d.getByRole('button',{name:'Prepare project run'});
  await review.check();
  await expect(review).toBeChecked();
  await expect(save).toBeEnabled();
  await expect(prepare).toBeEnabled();
  await editor.fill(text+' ');
  await expect(review).not.toBeChecked();
  await expect(save).toBeDisabled();
  await expect(prepare).toBeDisabled();
  await review.check();
  await expect(save).toBeEnabled();
  await review.uncheck();
  await expect(save).toBeDisabled();
  await expect(prepare).toBeDisabled();
  await review.check();
  await expect(save).toBeEnabled();
  await expect(prepare).toBeEnabled();
  const [download]=await Promise.all([page.waitForEvent('download'),save.click()]);
  expect(download.suggestedFilename()).toBe('api-studio.project.json');
  const downloaded=await readFile(await download.path());
  expect(JSON.parse(downloaded.toString('utf8')).scenarios[0].id).toBe('s');
  expect(downloaded.toString('utf8')).not.toMatch(/private-fixture-token|private-fixture-host/);
  await d.getByRole('button',{name:'Close project'}).click();
  await page.getByRole('button',{name:'Workspace actions'}).click();
  await page.getByRole('button',{name:'Portable projects (CLI / Git)'}).click();
  await d.getByLabel('Open project JSON',{exact:true}).setInputFiles({name:'project.json',mimeType:'application/json',buffer:downloaded});
  await expect(d.getByRole('status')).toContainText('Project opened');
  await expect(d.getByRole('checkbox')).not.toBeChecked();
  await expect(d.getByRole('button',{name:'Download project JSON'})).toBeDisabled();
  await expect(editor).toHaveValue(/"format": "api-studio-project"/);
  expect(JSON.parse(await editor.inputValue()).scenarios[0].id).toBe('s');
  expect(await page.evaluate(key=>localStorage.getItem(key),key)).toBe(before);
});
test('invalid file and invalid edited text preserve workspace and cannot download',async({page})=>{
  const d=await open(page);
  const before=await page.evaluate(key=>localStorage.getItem(key),key);
  await d.getByLabel('Open project JSON',{exact:true}).setInputFiles({name:'bad.json',mimeType:'application/json',buffer:Buffer.from('{"version":1}')});
  await expect(d.getByRole('alert')).toContainText('Invalid portable project file');
  await d.getByRole('textbox',{name:'Project JSON'}).fill('{"version":1}');
  await d.getByRole('checkbox').check();
  await d.getByRole('button',{name:'Download project JSON'}).click();
  await expect(d.getByRole('alert')).toContainText('Nothing was downloaded');
  expect(await page.evaluate(key=>localStorage.getItem(key),key)).toBe(before);
});

async function prepareRun(page,slow=false){
  const d=await open(page);
  const p={format:'api-studio-project',version:1,folders:[],collections:[{id:'c',name:'Orders',requests:[
    {...request,url:slow?'http://127.0.0.1:4311/delay?ms=5000':'http://127.0.0.1:4311/scenario/login',method:slow?'GET':'POST',authMode:'none',bearerToken:'',bodyMode:slow?'none':'json',body:slow?'':'{"username":"qa"}'}
  ]}],environments:[{id:'local',name:'Local',variables:[{id:'v',enabled:true,key:'privateValue',source:'env',env:'TEST_VALUE'}]}],scenarios:[{id:'s',name:'Flow',stopOnFailure:true,steps:[{id:'step',requestId:'r',assertions:[{kind:'status-equals',expected:200}],extractions:[]}]}]};
  await d.getByRole('textbox',{name:'Project JSON'}).fill(JSON.stringify(p));
  await d.getByRole('checkbox').check();
  await d.getByRole('button',{name:'Prepare project run'}).click();
  await d.getByRole('combobox',{name:'Run project scenario'}).selectOption('s');
  await d.getByRole('combobox',{name:'Run project environment'}).selectOption('local');
  return d;
}
test('portable GUI run requires external values and explicit confirmation, exports redacted reports',async({page})=>{
  const d=await prepareRun(page);
  const before=await page.evaluate(key=>localStorage.getItem(key),key);
  let hits=0;page.on('request',r=>{if(r.url().includes('/scenario/login'))hits++;});
  await d.getByRole('button',{name:'Run portable scenario'}).click();
  await expect(d.getByRole('alert')).toContainText('Project run could not start');
  expect(hits).toBe(0);
  await d.getByLabel('External value TEST_VALUE').fill('synthetic-secret-value');
  page.once('dialog',x=>x.dismiss());
  await d.getByRole('button',{name:'Run portable scenario'}).click();
  expect(hits).toBe(0);
  await d.getByLabel('External value TEST_VALUE').fill('synthetic-secret-value');
  page.once('dialog',x=>x.accept());
  await d.getByRole('button',{name:'Run portable scenario'}).click();
  await expect(d.getByRole('status',{name:'Portable scenario results'})).toContainText('1 Passed');
  await expect(d.getByLabel('External value TEST_VALUE')).toHaveValue('');
  const [download]=await Promise.all([page.waitForEvent('download'),d.getByRole('button',{name:'Export project JUnit report'}).click()]);
  const report=await readFile(await download.path(),'utf8');
  expect(report).toContain('failures="0"');expect(report).not.toContain('synthetic-secret-value');
  expect(await page.evaluate(key=>localStorage.getItem(key),key)).toBe(before);
});
test('portable GUI run can be cancelled and does not persist runtime values',async({page})=>{
  const d=await prepareRun(page,true);
  const before=await page.evaluate(key=>localStorage.getItem(key),key);
  await d.getByLabel('External value TEST_VALUE').fill('synthetic-secret-value');
  page.once('dialog',x=>x.accept());
  await Promise.all([page.waitForRequest(r=>r.url().includes('/delay?ms=5000')),d.getByRole('button',{name:'Run portable scenario'}).click()]);
  await expect(d.getByRole('button',{name:'Close project'})).toBeDisabled();
  await d.getByRole('button',{name:'Cancel project run'}).click();
  await expect(d.getByRole('status',{name:'Portable scenario results'})).toContainText('1 Cancelled');
  await expect(d.getByLabel('External value TEST_VALUE')).toHaveValue('');
  expect(await page.evaluate(key=>localStorage.getItem(key),key)).toBe(before);
});
