import {test,expect} from '@playwright/test';
import {curlUiAcceptance} from '../helpers/curl-ui-acceptance.mjs';

test('literal cURL import, real HTTP, redacted export and copied request round-trip',async({page,context})=>{
 await context.grantPermissions(['clipboard-read','clipboard-write']);
 await page.goto('/');
 await curlUiAcceptance(page,{readClipboard:()=>page.evaluate(()=>navigator.clipboard.readText())});
});

test('oversized real clipboard paste and drop cannot truncate a forbidden suffix or reuse a parsed prefix',async({page,context})=>{
 await context.grantPermissions(['clipboard-read','clipboard-write']);
 await page.goto('/');
 const id='curl-overflow-'+Date.now();
 const url='http://127.0.0.1:4311/qa/curl-echo?case='+id;
 const prefix="curl '"+url+"'";
 const overflow=prefix+' '.repeat(100_000-prefix.length)+' --insecure';
 const before=await (await fetch('http://127.0.0.1:4311/qa/curl-count?case='+id)).json();
 const original=await page.getByRole('textbox',{name:'Request URL'}).inputValue();
 const tabs=await page.locator('.open-request-tab').count();
 await page.getByRole('button',{name:'Import cURL',exact:true}).click();
 const modal=page.getByRole('dialog',{name:'Import cURL'});
 const field=modal.getByRole('textbox',{name:'cURL command'});
 const parse=modal.getByRole('button',{name:'Parse',exact:true});
 const apply=modal.getByRole('button',{name:'Import request'});
 async function validPrefix(){
  await field.fill(prefix);await parse.click();await expect(apply).toBeEnabled();
 }
 async function refused(){
  await expect(modal.getByRole('alert')).toContainText('Nothing was imported');
  await expect(field).toHaveValue('');await expect(apply).toBeDisabled();await expect(parse).toBeDisabled();
  await expect(page.locator('.open-request-tab')).toHaveCount(tabs);
 }
 await validPrefix();
 await page.evaluate(text=>navigator.clipboard.writeText(text),overflow);
 await field.focus();await page.keyboard.press('Control+a');await page.keyboard.press('Control+v');
 await refused();
 // Real clipboard events above; the HTML input fallback also rejects full
 // values inserted by synthetic automation or a browser without clipboard data.
 await validPrefix();await field.fill(overflow);await refused();
 // The drop handler rejects overflow before native insertion.
 await validPrefix();await field.evaluate((el,text)=>{
  const data=new DataTransfer();data.setData('text/plain',text);
  el.dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer:data}));
 },overflow);
 await refused();
 await modal.getByRole('button',{name:'Cancel',exact:true}).click();
 await expect(page.getByRole('textbox',{name:'Request URL'})).toHaveValue(original);
 expect(await(await fetch('http://127.0.0.1:4311/qa/curl-count?case='+id)).json()).toEqual(before);
});
