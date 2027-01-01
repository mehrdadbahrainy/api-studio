import {expect} from '@playwright/test';
const root='http://127.0.0.1:4311';
const count=async id=>(await(await fetch(root+'/qa/upload-count?case='+id)).json()).hits;
const bytes=Buffer.from([0,255,128,10,13,1,2,195,169,0]);
const binary={name:'qa-private-فایل.bin',mimeType:'application/octet-stream',buffer:bytes};
const empty={name:'zero.bin',mimeType:'application/octet-stream',buffer:Buffer.alloc(0)};
export async function uploadUiAcceptance(page,{native=false}={}){
  const id='upload-'+(native?'native':'web')+'-'+Date.now();
  const newRequest=page.getByRole('button',{name:'New request',exact:true});
  await newRequest.click();
  await page.getByRole('textbox',{name:'Request name'}).fill('QA file upload');
  const method=page.getByRole('combobox',{name:'HTTP method'});
  const url=page.getByRole('textbox',{name:'Request URL'});
  const body=page.locator('.editor-tabs').getByRole('button',{name:'Body',exact:true});
  const send=page.getByRole('button',{name:'Send',exact:true});
  const result=()=>page.locator('.response-code');
  await method.selectOption('POST');await url.fill(root+'/qa/upload?case='+id);await body.click();
  await page.getByRole('radio',{name:'Form data',exact:true}).check();
  const fields=page.getByRole('textbox',{name:'Form field name'});
  const types=page.getByRole('combobox',{name:'Form field type'});
  await fields.first().fill('multi');await types.first().selectOption('file');
  await send.click();await expect(page.getByRole('alert')).toContainText('Required attachment is missing');
  expect(await count(id)).toBe(0);
  await page.getByRole('button',{name:'Add form field'}).click();
  await fields.nth(1).fill('multi');await types.nth(1).selectOption('file');
  await page.getByRole('button',{name:'Add form field'}).click();
  await fields.nth(2).fill('note');await page.getByRole('textbox',{name:'Form field value'}).fill('synthetic text');
  const pick=page.getByLabel('Choose form file',{exact:true});
  await pick.nth(0).setInputFiles(binary);await pick.nth(1).setInputFiles(empty);
  await expect(page.getByText(binary.name,{exact:true})).toBeVisible();
  await page.getByRole('button',{name:/Save request/}).click();
  await expect(page.locator('.toast')).toContainText('Request saved');
  await send.click();await expect(result()).toContainText('synthetic text');
  const wire=JSON.parse(await result().innerText());
  expect(wire.type).toMatch(/^multipart\/form-data; boundary=/);
  expect(wire.entries).toEqual([
    {name:'multi',filename:binary.name,type:binary.mimeType,base64:bytes.toString('base64')},
    {name:'multi',filename:empty.name,type:empty.mimeType,base64:''},
    {name:'note',text:'synthetic text'}
  ]);
  expect(await count(id)).toBe(1);
  // Saving a file slot preserves only its type, not path/name/data. Reload must require reselect.
  const saved=await page.evaluate(async native=>native?await window.__TAURI_INTERNALS__.invoke('read_protected_workspace'):localStorage.getItem('api-studio.workspace.v1'),native);
  expect(JSON.stringify(saved)).not.toContain(binary.name);
  expect(JSON.stringify(saved)).not.toContain(bytes.toString('base64'));
  await page.reload();await expect(page.locator('.vault-backdrop')).toBeHidden({timeout:30000});
  await page.locator('.request-nav').filter({hasText:'QA file upload'}).click();await body.click();
  await expect(page.getByLabel('Choose form file',{exact:true})).toHaveCount(2);
  await expect(page.getByText('No file selected',{exact:true})).toHaveCount(2);
  await send.click();await expect(page.getByRole('alert')).toContainText('Required attachment is missing');
  expect(await count(id)).toBe(1);
  // Raw mode uploads exactly the bytes, not textual encodings. No automatic redirect.
  await method.selectOption('PATCH');await url.fill(root+'/qa/upload?case='+id);
  await page.getByRole('radio',{name:'Binary file',exact:true}).check();
  await page.getByLabel('Choose binary file',{exact:true}).setInputFiles(binary);
  await send.click();await expect(result()).toContainText(bytes.toString('base64'));
  const raw=JSON.parse(await result().innerText());expect(raw.method).toBe('PATCH');expect(raw.base64).toBe(bytes.toString('base64'));expect(raw.type).toBe(binary.mimeType);
  await url.fill(root+'/qa/upload-redirect?case='+id);
  await send.click();await expect(page.getByRole('alert')).toContainText('Required attachment is missing');
  await page.getByLabel('Choose binary file',{exact:true}).setInputFiles(binary);
  await send.click();await expect(page.getByRole('alert')).toBeVisible();
  expect(await count(id+'-target')).toBe(0);
  await url.fill(root+'/qa/upload?case='+id);
  await page.getByLabel('Choose binary file',{exact:true}).setInputFiles({name:'oversize.bin',mimeType:'application/octet-stream',buffer:Buffer.alloc(8*1024*1024+1)});
  await expect(page.locator('.toast')).toContainText('File exceeds');
  const prior=await count(id);
  await send.click();await expect(page.getByRole('alert')).toContainText('Required attachment is missing');
  expect(await count(id)).toBe(prior);
  await page.getByRole('button',{name:'Clear all session files'}).click();
  // Keep the installed suite's surrounding workspace state clean.
  await page.locator('.open-request-tab.active .close-request-tab').click();
  await page.getByRole('button',{name:'Discard changes',exact:true}).click();
}
