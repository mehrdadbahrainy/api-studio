import {expect} from '@playwright/test';

const fixture='http://127.0.0.1:4311';
const count=async id=>(await (await fetch(fixture+'/qa/curl-count?case='+id)).json()).hits;
const dialog=(page,name)=>page.getByRole('dialog',{name,exact:true});
const response=async page=>JSON.parse(await page.locator('.response-code').innerText());
const openImport=async(page,command)=>{
 await page.getByRole('button',{name:'Import cURL',exact:true}).click();
 const modal=dialog(page,'Import cURL');
 await expect(modal).toBeVisible();
 await modal.getByRole('textbox',{name:'cURL command'}).fill(command);
 await modal.getByRole('button',{name:'Parse',exact:true}).click();
 return modal;
};
const apply=async(page,modal)=>{
 await expect(modal.getByRole('button',{name:'Import request'})).toBeEnabled();
 await modal.getByRole('button',{name:'Import request'}).click();
 await expect(modal).toHaveCount(0);
 await expect(page.getByRole('textbox',{name:'Request name'})).toHaveValue('Imported cURL request');
 await expect(page.getByRole('checkbox',{name:'Verify SSL certificate'})).toBeChecked();
};
const cleanupImported=async page=>{
 await page.locator('.open-request-tab.active .close-request-tab').click();
 await page.getByRole('button',{name:'Discard changes',exact:true}).click();
};
export async function curlUiAcceptance(page,{native=false,readClipboard}={}){
 const id='curl-'+(native?'native':'chromium')+'-'+Date.now();
 const getUrl=fixture+'/qa/curl-echo?case='+id+'&query=hello+world';
 const postUrl=fixture+'/qa/curl-echo?case='+id+'&query=post';
 const originalUrl=await page.getByRole('textbox',{name:'Request URL'}).inputValue();
 const originalTabs=await page.locator('.open-request-tab').count();
 const before=await count(id);
 const invalid=await openImport(page,"curl '"+getUrl+"' --insecure");
 await expect(invalid.getByRole('alert')).toContainText('not imported');
 await expect(invalid.getByRole('button',{name:'Import request'})).toBeDisabled();
 await page.keyboard.press('Control+Enter');
 await expect.poll(()=>count(id)).toBe(before);
 await page.keyboard.press('Escape');
 await expect(invalid).toHaveCount(0);
 await expect(page.getByRole('button',{name:'Import cURL',exact:true})).toBeFocused();
 await expect(page.getByRole('textbox',{name:'Request URL'})).toHaveValue(originalUrl);
 await expect(page.locator('.open-request-tab')).toHaveCount(originalTabs);

 let modal=await openImport(page,"curl '"+getUrl+"' -H 'X-QA: synthetic-header' -u 'qa:synthetic-basic-secret'");
 await expect(modal.getByRole('status')).toContainText('GET request ready');
 await expect.poll(()=>count(id)).toBe(before);
 await apply(page,modal);
 await expect(page.locator('.open-request-tab')).toHaveCount(originalTabs+1);
 await expect(page.getByRole('combobox',{name:'HTTP method'})).toHaveValue('GET');
 await expect(page.getByRole('textbox',{name:'Request URL'})).toHaveValue(fixture+'/qa/curl-echo');
 await page.getByRole('button',{name:'Send',exact:true}).click();
 await expect(page.locator('.response-code')).toContainText('hello world');
 let result=await response(page);expect(result.method).toBe('GET');expect(result.query.case).toBe(id);
 expect(result.headers.authorization).toBe('Basic '+Buffer.from('qa:synthetic-basic-secret').toString('base64'));
 expect(result.headers['x-qa']).toBe('synthetic-header');
 await cleanupImported(page);
 await expect(page.getByRole('textbox',{name:'Request URL'})).toHaveValue(originalUrl);

 const json=JSON.stringify({name:"O'Reilly",text:'$(id); | &',private:'synthetic-body'});
 // POSIX test fixture with literal single quotes in data (not command execution).
 const q=value=>"'"+value.replace(/'/g,"'\"'\"'")+"'";
 modal=await openImport(page,'curl --url '+q(postUrl)+' -H '+q('Authorization: Bearer synthetic-token')+' -H '+q('Content-Type: application/json')+' --data-raw '+q(json));
 await expect(modal.getByRole('status')).toContainText('POST request ready');await apply(page,modal);
 await expect(page.getByRole('combobox',{name:'HTTP method'})).toHaveValue('POST');
 await page.getByRole('button',{name:'Send',exact:true}).click();
 await expect(page.locator('.response-code')).toContainText('synthetic-body');
 result=await response(page);expect(result.method).toBe('POST');expect(result.body).toBe(json);expect(result.headers.authorization).toBe('Bearer synthetic-token');

 // Change the current editor after send. The completed snapshot must keep the actual URL and values.
 await page.getByRole('textbox',{name:'Request URL'}).fill(fixture+'/never-sent-current');
 await page.getByRole('button',{name:'Copy as cURL',exact:true}).click();
 let copy=dialog(page,'Copy as cURL');
 const preview=copy.getByRole('textbox',{name:'cURL preview'});
 await expect(preview).toHaveValue(/example\.invalid/);
 expect(await preview.inputValue()).not.toMatch(/synthetic-|never-sent-current|127\.0\.0\.1|Authorization/i);
 await expect(copy.getByRole('button',{name:'Copy command'})).toBeDisabled();
 await copy.getByRole('checkbox',{name:'Include all request values'}).check();
 await expect(preview).toHaveValue(/never-sent-current/);
 await copy.getByRole('radio',{name:'Last completed request in this tab'}).check();
 await expect(copy.getByRole('checkbox',{name:'Include all request values'})).not.toBeChecked();
 await expect(preview).toHaveValue(/example\.invalid/);
 await copy.getByRole('checkbox',{name:'Include all request values'}).check();
 const exported=await preview.inputValue();
 expect(exported).toContain(postUrl);expect(exported).toContain('synthetic-token');expect(exported).toContain('synthetic-body');expect(exported).not.toContain('never-sent-current');
 await copy.getByRole('button',{name:'Copy command'}).click();
 await expect(copy).toHaveCount(0);await expect(page.locator('.toast')).toContainText('cURL command copied');
 expect(await readClipboard()).toBe(exported);
 await expect.poll(()=>count(id)).toBe(before+2);
 await cleanupImported(page);

 modal=await openImport(page,exported);await apply(page,modal);
 await page.getByRole('button',{name:'Send',exact:true}).click();
 await expect(page.locator('.response-code')).toContainText('synthetic-body');
 const roundTrip=await response(page);
 expect(roundTrip.method).toBe(result.method);expect(roundTrip.query).toEqual(result.query);
 expect(roundTrip.headers.authorization).toBe(result.headers.authorization);expect(roundTrip.body).toBe(result.body);
 await expect.poll(()=>count(id)).toBe(before+3);
 // Beginning a new send invalidates the previous completed snapshot. A
 // cancelled transport must never leave the old command selectable as new.
 await page.getByRole('textbox',{name:'Request URL'}).fill(fixture+'/delay?ms=5000');
 await page.getByRole('button',{name:'Send',exact:true}).click();
 await page.getByRole('button',{name:'Cancel',exact:true}).click();
 await expect(page.getByRole('alert')).toContainText('Request cancelled');
 await page.getByRole('button',{name:'Copy as cURL',exact:true}).click();
 copy=dialog(page,'Copy as cURL');
 await expect(copy.getByRole('radio',{name:'Last completed request in this tab'})).toBeDisabled();
 await copy.getByRole('button',{name:'Cancel',exact:true}).click();
 await cleanupImported(page);
 await expect(page.locator('.open-request-tab')).toHaveCount(originalTabs);
 await expect(page.getByRole('textbox',{name:'Request URL'})).toHaveValue(originalUrl);
 // Import describes unbound slots only; neither parsing nor an omitted
 // selection can read a local file or dispatch an HTTP request.
 const uploadBefore=await count(id);
 for(const [literal,mode,picker] of [
  ["-F 'title=hello' -F 'file=@/private/QA_UPLOAD_REF.bin'",'Form data','Choose form file'],
  ["--data-binary '@/private/QA_UPLOAD_REF.bin'",'Binary file','Choose binary file']
 ]){
  modal=await openImport(page,'curl '+q(postUrl)+' '+literal);
  await expect(modal.getByRole('status')).toContainText('POST request ready');
  await expect(modal.getByText(/File upload slots imported without paths or contents/)).toBeVisible();
  await expect.poll(()=>count(id)).toBe(uploadBefore);
  await apply(page,modal);
  await page.locator('.editor-tabs').getByRole('button',{name:'Body',exact:true}).click();
  await expect(page.getByRole('radio',{name:mode,exact:true})).toBeChecked();
  const input=page.getByLabel(picker,{exact:true});
  await expect(input).toHaveValue('');
  await expect(page.locator('.request-section')).not.toContainText('QA_UPLOAD_REF');
  await page.getByRole('button',{name:'Send',exact:true}).click();
  await expect(page.locator('.alert.error')).toContainText('attachment is missing');
  await expect.poll(()=>count(id)).toBe(uploadBefore);
  await page.getByRole('button',{name:'Copy as cURL',exact:true}).click();
  copy=dialog(page,'Copy as cURL');
  await expect(copy.getByRole('alert')).toContainText('File upload cURL export is unavailable');
  await expect(copy.getByRole('button',{name:'Copy command'})).toBeDisabled();
  await expect(copy).not.toContainText('QA_UPLOAD_REF');
  await copy.getByRole('button',{name:'Cancel',exact:true}).click();
  await cleanupImported(page);
 }
 await expect(page.locator('.open-request-tab')).toHaveCount(originalTabs);
 await expect(page.getByRole('textbox',{name:'Request URL'})).toHaveValue(originalUrl);
 if(!native){
   const workspace=await page.evaluate(()=>localStorage.getItem('api-studio.workspace.v1'));
   expect(workspace).not.toContain('QA_UPLOAD_REF');
   expect(workspace).not.toContain('synthetic-token');
   expect(workspace).not.toContain('synthetic-basic-secret');
 }
}
