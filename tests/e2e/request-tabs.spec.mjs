import {answerDialog} from '../helpers/dialog.mjs';
import {test,expect} from '@playwright/test';

const tabs=page=>page.getByRole('tablist',{name:'Open requests'});
const newTab=page=>page.getByRole('button',{name:'Open new request tab'});

test('three saved request tabs reopen after restart without losing their URLs',async({page})=>{
  await page.goto('/');
  for(let i=1;i<=3;i++){
    await newTab(page).click();
    await expect(page.getByRole('textbox',{name:'Request name'})).toHaveValue('Untitled request');
    await page.getByRole('textbox',{name:'Request name'}).fill('Scenario request '+i);
    await page.getByRole('textbox',{name:'Request URL'}).fill('https://example.test/scenario/'+i);
    await page.getByRole('button',{name:/Save request/}).click();
    await expect(page.locator('.toast')).toContainText('Request saved');
  }
  await expect(tabs(page).getByRole('tab')).toHaveCount(4);
  await page.getByRole('tab',{name:'Open Scenario request 1'}).click();
  await expect(page.getByRole('textbox',{name:'Request URL'})).toHaveValue('https://example.test/scenario/1');
  await page.getByRole('tab',{name:'Open Scenario request 2'}).click();
  await expect(page.getByRole('textbox',{name:'Request URL'})).toHaveValue('https://example.test/scenario/2');
  await page.reload();
  await expect(tabs(page).getByRole('tab')).toHaveCount(4);
  await expect(page.getByRole('textbox',{name:'Request name'})).toHaveValue('Scenario request 2');
  await page.getByRole('tab',{name:'Open Scenario request 3'}).click();
  await expect(page.getByRole('textbox',{name:'Request URL'})).toHaveValue('https://example.test/scenario/3');
});

test('unsaved draft stays in its own tab and safe-close supports cancel and discard',async({page})=>{
  await page.goto('/');
  await newTab(page).click();
  await expect(page.getByRole('textbox',{name:'Request name'})).toHaveValue('Untitled request');
  await page.getByRole('textbox',{name:'Request name'}).fill('Unfinished post');
  await page.getByRole('textbox',{name:'Request URL'}).fill('https://example.test/unsaved');
  await expect(page.getByText('Unsaved changes',{exact:true}).last()).toBeVisible();
  await newTab(page).click();
  await expect(page.getByRole('tab',{name:'Open Untitled request'})).toHaveAttribute('aria-selected','true');
  await expect(page.getByRole('textbox',{name:'Request URL'})).toHaveValue('https://jsonplaceholder.typicode.com/todos/1');
  await page.getByRole('textbox',{name:'Request URL'}).fill('https://example.test/second');
  await page.getByRole('tab',{name:'Open Unfinished post'}).click();
  await expect(page.getByRole('textbox',{name:'Request URL'})).toHaveValue('https://example.test/unsaved');
  await page.getByRole('button',{name:'Close tab Unfinished post'}).click();
  await expect(page.getByRole('heading',{name:'Close this request?'})).toBeVisible();
  await page.getByRole('button',{name:'Keep editing'}).click();
  await expect(page.getByRole('textbox',{name:'Request URL'})).toHaveValue('https://example.test/unsaved');
  await page.getByRole('button',{name:'Close tab Unfinished post'}).click();
  await page.getByRole('button',{name:'Discard changes'}).click();
  await expect(page.getByRole('tab',{name:'Open Unfinished post'})).toHaveCount(0);
  await page.getByRole('tab',{name:'Open Untitled request'}).last().click();
  await expect(page.getByRole('textbox',{name:'Request URL'})).toHaveValue('https://example.test/second');
});

test('save-and-close stores renamed draft in its chosen collection',async({page})=>{
  await page.goto('/');
  await newTab(page).click();
  await page.getByRole('textbox',{name:'Request URL'}).fill('https://example.test/save-on-close');
  await page.getByRole('button',{name:'Rename',exact:true}).click();
  await answerDialog(page,true,'Saved from modal');
  await page.getByRole('button',{name:'Close tab Saved from modal'}).click();
  await page.getByRole('button',{name:'Save and close'}).click();
  await expect(page.locator('.request-nav').filter({hasText:'Saved from modal'})).toBeVisible();
  const stored=await page.evaluate(()=>JSON.parse(localStorage.getItem('api-studio.workspace.v1')).collections.flatMap(c=>c.requests).find(r=>r.name==='Saved from modal'));
  expect(stored.url).toBe('https://example.test/save-on-close');
  await expect(page.getByRole('tab',{name:'Open Saved from modal'})).toHaveCount(0);
  await page.locator('.request-nav').filter({hasText:'Saved from modal'}).click();
  await expect(page.getByRole('textbox',{name:'Request URL'})).toHaveValue('https://example.test/save-on-close');
});

test('tab preference storage contains only identifiers, not request content',async({page})=>{
  await page.goto('/');
  await newTab(page).click();
  await page.getByRole('textbox',{name:'Request URL'}).fill('https://example.test/private?token=secret-123');
  await page.getByRole('textbox',{name:'Request name'}).fill('Secret name');
  const stored=await page.evaluate(()=>localStorage.getItem('api-studio.editor-tabs.v1'));
  expect(stored).toBeTruthy();
  expect(stored).not.toContain('secret-123');
  expect(stored).not.toContain('Secret name');
  expect(stored).not.toContain('example.test');
  expect(stored).not.toContain('bearerToken');
});

test('rapid tab transitions preserve exact draft and save inactive target rather than active editor',async({page})=>{
  await page.goto('/');
  await newTab(page).click();
  await page.getByRole('textbox',{name:'Request URL'}).fill('https://example.test/a');
  await page.getByRole('textbox',{name:'Request name'}).fill('Target A');
  await newTab(page).click();
  await page.getByRole('textbox',{name:'Request URL'}).fill('https://example.test/b');
  await page.getByRole('textbox',{name:'Request name'}).fill('Target B');
  for(let i=0;i<5;i++){
    await page.getByRole('tab',{name:'Open Target A'}).click();
    await expect(page.getByRole('textbox',{name:'Request URL'})).toHaveValue('https://example.test/a');
    await page.getByRole('tab',{name:'Open Target B'}).click();
    await expect(page.getByRole('textbox',{name:'Request URL'})).toHaveValue('https://example.test/b');
  }
  await page.getByRole('button',{name:'Close tab Target A'}).click();
  await page.getByRole('button',{name:'Save and close'}).click();
  await expect(page.getByRole('tab',{name:'Open Target A'})).toHaveCount(0);
  await page.getByRole('tab',{name:'Open Target B'}).click();
  await expect(page.getByRole('textbox',{name:'Request URL'})).toHaveValue('https://example.test/b');
  await page.locator('.request-nav').filter({hasText:'Target A'}).click();
  await expect(page.getByRole('textbox',{name:'Request URL'})).toHaveValue('https://example.test/a');
});

test('derived navigation and dirty indicators follow edits save and rollback without stale results',async({page})=>{
 await page.goto('/');
 const indicator=page.locator('.draft-indicator');
 await expect(indicator).toHaveText('Saved');
 const field=page.getByRole('textbox',{name:'Request URL'}),original=await field.inputValue();
 await field.fill('https://example.test/derived');await expect(indicator).toHaveText('Unsaved changes');
 await field.fill(original);await expect(indicator).toHaveText('Saved');
 await page.getByRole('textbox',{name:'Request name'}).fill('Derived navigation QA');
 await page.getByRole('button',{name:/Save request/}).click();await expect(indicator).toHaveText('Saved');
 await page.getByRole('textbox',{name:'Filter requests'}).fill('Derived navigation QA');
 await expect(page.locator('.request-nav').filter({hasText:'Derived navigation QA'})).toBeVisible();
 await page.getByRole('textbox',{name:'Filter requests'}).fill('no-match-qa');
 await expect(page.locator('.request-nav')).toHaveCount(0);
 await page.getByRole('textbox',{name:'Filter requests'}).fill('');
 await expect(page.locator('.request-nav').filter({hasText:'Derived navigation QA'})).toBeVisible();
});

test('stable editor hosts preserve exact method body auth and rows across repeated tab switches',async({page})=>{
 await page.goto('/');
 const request=page.locator('app-request-editor'),response=page.locator('app-response-viewer');
 // Store only references to the two live hosts during this functional identity test.
 await page.evaluate(()=>{window.qaHosts=[document.querySelector('app-request-editor'),document.querySelector('app-response-viewer')];});
 const method=page.getByRole('combobox',{name:'HTTP method'});
 const settings=page.locator('.editor-tabs');
 await method.selectOption('POST');
 await settings.getByRole('button',{name:'Body',exact:true}).click();
 await page.getByRole('radio',{name:'JSON',exact:true}).check();
 await page.getByRole('textbox',{name:'Request body'}).fill('{"tab":"A"}');
 await settings.getByRole('button',{name:'Authorization'}).click();
 await page.locator('#auth-mode').selectOption('bearer');
 await page.getByRole('textbox',{name:'Bearer token'}).fill('fixture-A');
 await newTab(page).click();
 await expect(method).toHaveValue('GET');
 await page.getByRole('textbox',{name:'Request name'}).fill('Stable B');
 await method.selectOption('PUT');
 await settings.getByRole('button',{name:'Body',exact:true}).click();
 await page.getByRole('radio',{name:'Text',exact:true}).check();
 await page.getByRole('textbox',{name:'Request body'}).fill('fixture-B-body');
 await settings.getByRole('button',{name:'Authorization'}).click();
 await page.locator('#auth-mode').selectOption('basic');
 await page.getByRole('textbox',{name:'Basic auth username'}).fill('fixture-B-user');
 await page.getByRole('textbox',{name:'Basic auth password'}).fill('fixture-B-password');
 for(let i=0;i<4;i++){
   await page.getByRole('tab',{name:'Open Get a sample TODO'}).click();
   await expect(method).toHaveValue('POST');
   await expect(page.locator('#auth-mode')).toHaveValue('bearer');
   await expect(page.getByRole('textbox',{name:'Bearer token'})).toHaveValue('fixture-A');
   await settings.getByRole('button',{name:'Body',exact:true}).click();
   await expect(page.getByRole('radio',{name:'JSON',exact:true})).toBeChecked();
   await expect(page.getByRole('textbox',{name:'Request body'})).toHaveValue('{"tab":"A"}');
   await settings.getByRole('button',{name:'Authorization'}).click();
   await page.getByRole('tab',{name:'Open Stable B'}).click();
   await expect(method).toHaveValue('PUT');
   await expect(page.locator('#auth-mode')).toHaveValue('basic');
   await expect(page.getByRole('textbox',{name:'Basic auth username'})).toHaveValue('fixture-B-user');
   await expect(page.getByRole('textbox',{name:'Basic auth password'})).toHaveValue('fixture-B-password');
   await settings.getByRole('button',{name:'Body',exact:true}).click();
   await expect(page.getByRole('radio',{name:'Text',exact:true})).toBeChecked();
   await expect(page.getByRole('textbox',{name:'Request body'})).toHaveValue('fixture-B-body');
   await settings.getByRole('button',{name:'Authorization'}).click();
 }
 await page.getByRole('button',{name:'Close tab Stable B'}).click();
 await page.getByRole('button',{name:'Discard changes'}).click();
 await expect(request).toHaveCount(1);await expect(response).toHaveCount(1);
 expect(await page.evaluate(()=>{const same=window.qaHosts[0]===document.querySelector('app-request-editor')&&window.qaHosts[1]===document.querySelector('app-response-viewer');delete window.qaHosts;return same;})).toBe(true);
 await expect(page.getByRole('textbox',{name:'Bearer token'})).toHaveValue('fixture-A');
});

test('browser preview keeps certificate verification secure and exposes an imported opt-out without executing it',async({page})=>{
  await page.goto('/');
  const verify=page.getByRole('checkbox',{name:'Verify SSL certificate'});
  await expect(verify).toBeChecked();await expect(verify).toBeDisabled();
  await expect(page.getByText('Browser preview always verifies HTTPS certificates.')).toBeVisible();
  await page.getByRole('button',{name:/Save request/}).click();
  await expect(page.locator('.toast')).toContainText('Request saved');
  await page.evaluate(()=>{
    const key='api-studio.workspace.v1';
    const raw=JSON.parse(localStorage.getItem(key));raw.collections[0].requests[0].skipTlsVerification=true;
    localStorage.setItem(key,JSON.stringify(raw));
  });
  await page.reload();
  await expect(verify).not.toBeChecked();
  await expect(page.getByText('SSL certificate verification disabled for this request.',{exact:false})).toBeVisible();
  await page.getByRole('button',{name:'Send',exact:true}).click();
  await expect(page.getByRole('alert')).toContainText('SSL verification can only be disabled in the desktop app or CLI.');
  await verify.check();await expect(verify).toBeChecked();await expect(verify).toBeDisabled();
});
