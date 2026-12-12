import {answerDialog} from '../helpers/dialog.mjs';
import {test,expect} from '@playwright/test';
import {readFile} from 'node:fs/promises';
const fixture='http://127.0.0.1:4311';
test('response supports formatted vs raw JSON and saves the original response text',async({page})=>{
  const json='{"name":"hello","items":[1,2]}';
  await page.route(fixture+'/preview-json',route=>route.fulfill({status:200,contentType:'application/json',headers:{'Access-Control-Allow-Origin':'*'},body:json}));
  await page.goto('/');
  await page.getByRole('textbox',{name:'Request URL'}).fill(fixture+'/preview-json');
  await page.getByRole('button',{name:'Send',exact:true}).click();
  const body=page.locator('.response-code');
  await expect(body).toContainText('"name": "hello"');
  await page.locator('.response-format-control').getByRole('button',{name:'Raw'}).click();
  await expect(body).toHaveText(json);
  let cancelledDownloads=0;
  page.on('download',()=>cancelledDownloads++);
  await page.getByRole('button',{name:'Save response'}).click();
  await answerDialog(page,false);
  expect(cancelledDownloads).toBe(0);
  const download=page.waitForEvent('download');
  await page.getByRole('button',{name:'Save response'}).click();
  await answerDialog(page);
  const saved=await download;
  expect(saved.suggestedFilename()).toMatch(/^api-response-.*\.json$/);
  expect(await readFile(await saved.path(),'utf8')).toBe(json);
});
test('HTML responses display as text, never execute scripts',async({page})=>{
  await page.route(fixture+'/preview-html',route=>route.fulfill({status:200,contentType:'text/html',headers:{'Access-Control-Allow-Origin':'*'},body:'<html><body><script>window.pwned = true</script><p>Hello</p></body></html>'}));
  await page.goto('/');
  await page.getByRole('textbox',{name:'Request URL'}).fill(fixture+'/preview-html');
  await page.getByRole('button',{name:'Send',exact:true}).click();
  await expect(page.locator('.response-code')).toContainText('<script>window.pwned = true</script>');
  expect(await page.evaluate(()=>window.pwned===true)).toBe(false);
});

test('request and response view settings remain isolated between request tabs',async({page})=>{
  await page.route(fixture+'/preview-tab-a',route=>route.fulfill({status:200,contentType:'application/json',headers:{'Access-Control-Allow-Origin':'*'},body:'{"tab":"A"}'}));
  await page.route(fixture+'/preview-tab-b',route=>route.fulfill({status:200,contentType:'application/json',headers:{'Access-Control-Allow-Origin':'*'},body:'{"tab":"B"}'}));
  await page.goto('/');
  await page.getByRole('textbox',{name:'Request URL'}).fill(fixture+'/preview-tab-a');
  await page.getByRole('button',{name:'Send',exact:true}).click();
  await expect(page.locator('.response-code')).toContainText('"tab": "A"');
  await page.locator('.response-format-control').getByRole('button',{name:'Raw'}).click();
  await page.locator('.editor-tabs').getByRole('button',{name:'Authorization'}).click();
  await page.getByRole('button',{name:'Open new request tab'}).click();
  await expect(page.getByRole('tab',{name:'Open Untitled request'})).toHaveAttribute('aria-selected','true');
  await expect(page.getByRole('textbox',{name:'Request URL'})).toHaveValue('https://jsonplaceholder.typicode.com/todos/1');
  await page.getByRole('textbox',{name:'Request URL'}).fill(fixture+'/preview-tab-b');
  const sent=page.waitForRequest(r=>r.url()===fixture+'/preview-tab-b');
  await page.getByRole('button',{name:'Send',exact:true}).click();
  await sent;
  await expect(page.locator('.response-code')).toContainText('"tab": "B"');
  await page.getByRole('tab',{name:'Open Get a sample TODO'}).click();
  await expect(page.locator('.response-code')).toHaveText('{"tab":"A"}');
  await expect(page.locator('.editor-tabs').getByRole('button',{name:'Authorization'})).toHaveClass(/active/);
  await page.getByRole('tab',{name:'Open Untitled request'}).click();
  await expect(page.locator('.response-code')).toContainText('"tab": "B"');
  await expect(page.locator('.response-format-control').getByRole('button',{name:'Formatted'})).toHaveClass(/active/);
});

test('response memory budget refuses excess without evicting existing tabs and supports explicit release',async({page})=>{
  test.setTimeout(60000);
  await page.route(url=>url.origin===fixture && url.pathname.startsWith('/budget-'),route=>route.fulfill({status:200,contentType:'text/plain',headers:{'Access-Control-Allow-Origin':'*'},body:'x'.repeat(5*1024*1024)}));
  await page.goto('/');
  for(let i=0;i<4;i++){
    if(i)await page.getByRole('button',{name:'Open new request tab'}).click();
    await page.getByRole('textbox',{name:'Request name'}).fill('Budget '+i);
    await page.getByRole('textbox',{name:'Request URL'}).fill(fixture+'/budget-'+i);
    await page.getByRole('button',{name:'Send',exact:true}).click();
    if(i<3)await expect(page.locator('.response-code')).toHaveText('x'.repeat(500000));
    else await expect(page.getByRole('status').filter({hasText:'response memory budget'})).toBeVisible();
  }
  await expect(page.getByRole('button',{name:'Save response'})).toBeDisabled();
  await page.getByRole('tab',{name:'Open Budget 0'}).click();
  await expect(page.locator('.response-code')).toHaveText('x'.repeat(500000));
  await page.getByRole('button',{name:'Clear response',exact:true}).click();
  await expect(page.locator('.response-code')).toHaveCount(0);
  await page.getByRole('tab',{name:'Open Budget 3'}).click();
  await page.getByRole('button',{name:'Send',exact:true}).click();
  await expect(page.locator('.response-code')).toHaveText('x'.repeat(500000));
  await page.getByRole('button',{name:'Clear all responses'}).click();
  await answerDialog(page,false);
  await expect(page.locator('.response-code')).toHaveText('x'.repeat(500000));
  await page.getByRole('button',{name:'Clear all responses'}).click();
  await answerDialog(page,true);
  await expect(page.locator('.response-code')).toHaveCount(0);
  await page.getByRole('tab',{name:'Open Budget 1'}).click();
  await expect(page.locator('.response-code')).toHaveCount(0);
  await expect(page.getByRole('textbox',{name:'Request URL'})).toHaveValue(fixture+'/budget-1');
});

test('formatted expansion stays bounded while raw and exported source remain exact',async({page})=>{
 const json='['.repeat(100)+'0,'+'1,'.repeat(6000)+'2'+']'.repeat(100);
 await page.route(fixture+'/preview-expansion',route=>route.fulfill({status:200,contentType:'application/json',headers:{'Access-Control-Allow-Origin':'*'},body:json}));
 await page.goto('/');
 await page.getByRole('textbox',{name:'Request URL'}).fill(fixture+'/preview-expansion');
 await page.getByRole('button',{name:'Send',exact:true}).click();
 await expect(page.getByRole('status').filter({hasText:'preview limited to 500,000 characters'})).toBeVisible();
 const body=page.locator('.response-code');
 expect((await body.textContent()).length).toBe(500000);
 await page.locator('.response-format-control').getByRole('button',{name:'Raw'}).click();
 await expect(body).toHaveText(json);
 await expect(page.getByRole('status').filter({hasText:'preview limited to 500,000 characters'})).toHaveCount(0);
 const download=page.waitForEvent('download');
 await page.getByRole('button',{name:'Save response'}).click();await answerDialog(page);
 expect(await readFile(await (await download).path(),'utf8')).toBe(json);
});

test('response download allocation failure preserves full response and permits retry',async({page})=>{
 const body='{"ok":true,"text":"fixture"}';
 await page.route(fixture+'/preview-download-error',route=>route.fulfill({status:200,contentType:'application/json',headers:{'Access-Control-Allow-Origin':'*'},body}));
 await page.goto('/');
 await page.getByRole('textbox',{name:'Request URL'}).fill(fixture+'/preview-download-error');
 await page.getByRole('button',{name:'Send',exact:true}).click();
 await expect(page.locator('.response-code')).toContainText('"ok": true');
 await page.evaluate(()=>{window.qaCreateUrl=URL.createObjectURL;URL.createObjectURL=()=>{throw Error('synthetic allocation failure');};});
 await page.getByRole('button',{name:'Save response'}).click();await answerDialog(page);
 await expect(page.locator('.toast')).toContainText('Could not start response download');
 await expect(page.locator('.response-code')).toContainText('"ok": true');
 await page.evaluate(()=>{URL.createObjectURL=window.qaCreateUrl;});
 const download=page.waitForEvent('download');
 await page.getByRole('button',{name:'Save response'}).click();await answerDialog(page);
 expect(await readFile(await (await download).path(),'utf8')).toBe(body);
});
