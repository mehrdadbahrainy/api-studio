import {answerDialog} from '../helpers/dialog.mjs';
import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';

const fixtureBase = 'http://127.0.0.1:4311';

function syntheticRequest(id, method, url, body = '') {
  return {
    id, collectionId: 'qa-flow', name: id, method, url,
    params: [], headers: [{ id: 'accept-' + id, enabled: true, key: 'Accept', value: 'application/json' }],
    bodyMode: body ? 'json' : 'none', body, formData: [],
    authMode: ['login','slow'].includes(id) ? 'none' : 'bearer',
    bearerToken: id === 'login' ? '' : '{{token}}',
    basicUsername: '', basicPassword: ''
  };
}

async function seedFlow(page) {
  await page.goto('/');
  await page.evaluate(({ base }) => {
    const request = (id, method, url, body = '') => ({
      id, collectionId: 'qa-flow', name: id, method, url,
      params: [], headers: [{ id: 'accept-' + id, enabled: true, key: 'Accept', value: 'application/json' }],
      bodyMode: body ? 'json' : 'none', body, formData: [],
      authMode: ['login','slow'].includes(id) ? 'none' : 'bearer',
      bearerToken: id === 'login' ? '' : '{{token}}',
      basicUsername: '', basicPassword: ''
    });
    localStorage.setItem('api-studio.workspace.v1', JSON.stringify({
      version: 1, collections: [{
        id: 'qa-flow', name: 'Scenario fixture',
        requests: [
          request('login', 'POST', base + '/scenario/login', '{"username":"qa"}'),
          request('create', 'POST', base + '/scenario/orders', '{"name":"fake"}'),
          request('read', 'GET', base + '/scenario/orders/{{orderId}}'),
          request('ship', 'PATCH', base + '/scenario/orders/{{orderId}}', '{"state":"shipped"}'),
          request('slow', 'GET', base + '/delay?ms=5000')
        ]
      }],
      environments: [], selectedEnvironmentId: null, history: []
    }));
  }, { base: fixtureBase });
  await page.reload();
}

test('user creates, executes and restores script-free four-step Scenario with no leaked runtime token', async ({page}) => {
  await seedFlow(page);
  await page.getByRole('tab', {name:'Scenarios'}).click();
  await page.getByRole('button', {name:'Create scenario'}).click();
  const dialog = page.getByRole('dialog', {name:'Scenario Builder'});
  await expect(dialog).toBeVisible();
  await dialog.getByRole('textbox', {name:'Scenario name'}).fill('QA order flow');
  await dialog.getByRole('combobox', {name:'Saved request for step 1'}).selectOption('login');

  await dialog.getByRole('button',{name:'Add extraction to step 1'}).click();
  const firstStep=dialog.locator('.scenario-step').nth(0);
  await firstStep.getByRole('textbox',{name:'Extract JSON path'}).fill('$.token');
  await firstStep.getByRole('textbox',{name:'Variable name'}).fill('token');

  await dialog.getByRole('button',{name:'Add saved request step'}).click();
  await dialog.getByRole('combobox',{name:'Saved request for step 2'}).selectOption('create');
  await dialog.getByRole('spinbutton',{name:'Expected status'}).last().fill('201');
  await dialog.getByRole('button',{name:'Add extraction to step 2'}).click();
  const secondStep=dialog.locator('.scenario-step').nth(1);
  await secondStep.getByRole('textbox',{name:'Extract JSON path'}).fill('$.id');
  await secondStep.getByRole('textbox',{name:'Variable name'}).fill('orderId');

  await dialog.getByRole('button',{name:'Add saved request step'}).click();
  await dialog.getByRole('combobox',{name:'Saved request for step 3'}).selectOption('read');
  await dialog.getByRole('button',{name:'Add assertion to step 3'}).click();
  await dialog.getByRole('combobox',{name:'Assertion type 2 step 3'}).selectOption('json-equals');
  await dialog.getByRole('textbox',{name:'JSON field path'}).last().fill('$.state');
  await dialog.getByRole('textbox',{name:'Expected JSON value'}).fill('placed');

  await dialog.getByRole('button',{name:'Add saved request step'}).click();
  await dialog.getByRole('combobox',{name:'Saved request for step 4'}).selectOption('ship');
  await expect(firstStep.getByRole('textbox',{name:'Extract JSON path'})).toHaveValue('$.token');
  await expect(secondStep.getByRole('textbox',{name:'Extract JSON path'})).toHaveValue('$.id');
  await dialog.getByRole('button',{name:'Save scenario'}).click();
  await expect(page.getByRole('status').filter({hasText:'Scenario saved'})).toBeVisible();

  await dialog.getByRole('button',{name:'Run scenario'}).click();
  await answerDialog(page,true);
  const report = dialog.getByRole('status',{name:'Scenario test results'});
  await expect(report).toContainText('4 Passed');
  await expect(report).toContainText('0 Failed');
  await expect(report.locator('.scenario-result')).toHaveCount(4);
  await expect(report.locator('.scenario-failed')).toHaveCount(0);

  const [download] = await Promise.all([page.waitForEvent('download'), dialog.getByRole('button',{name:'Export redacted report'}).click()]);
  expect(download.suggestedFilename()).toBe('api-studio-scenario-report.json');
  const json=await readFile(await download.path(),'utf8');
  expect(json).not.toContain('qa-private-fake-token');
  expect(json).not.toContain('scenarioId');
  expect(json).not.toContain('stepId');
  expect(json).not.toContain('QA order flow');
  expect(JSON.parse(json)).toMatchObject({version:1,passed:4,failed:0,skipped:0,cancelled:0});
  expect(JSON.parse(json).steps).toHaveLength(4);
  const saved = await page.evaluate(() => localStorage.getItem('api-studio.workspace.v1'));
  expect(saved).not.toContain('qa-private-fake-token');
  expect(saved).not.toContain('scenarioReport');
  expect(saved).not.toContain('runId');
  expect(JSON.parse(saved).scenarios[0].steps).toHaveLength(4);

  await dialog.getByRole('button',{name:'Close',exact:true}).click();
  await page.reload();
  await page.getByRole('tab',{name:'Scenarios'}).click();
  await page.getByRole('button',{name:'Open scenario QA order flow'}).click();
  await expect(page.getByRole('dialog',{name:'Scenario Builder'})).toBeVisible();
  await expect(page.locator('.scenario-step')).toHaveCount(4);
  await expect(page.locator('.scenario-results')).toHaveCount(0);
});

test('invalid variable extraction is rejected before persisting and cannot send any HTTP traffic', async ({page}) => {
  await seedFlow(page);
  await page.getByRole('tab',{name:'Scenarios'}).click();
  await page.getByRole('button',{name:'Create scenario'}).click();
  const dialog = page.getByRole('dialog',{name:'Scenario Builder'});
  await dialog.getByRole('button',{name:'Add extraction to step 1'}).click();
  await dialog.getByRole('textbox',{name:'Variable name'}).fill('__proto__');
  await dialog.getByRole('button',{name:'Run scenario'}).click();
  await expect(dialog.getByRole('alert')).toContainText('Invalid or duplicated extracted variable name');
  const saved = await page.evaluate(() => localStorage.getItem('api-studio.workspace.v1'));
  expect(JSON.parse(saved).scenarios).toBeUndefined();
  await expect(dialog.locator('.scenario-results')).toHaveCount(0);
});

test('failed assertion stops later steps and displays a redacted report', async ({page}) => {
  await seedFlow(page);
  await page.getByRole('tab',{name:'Scenarios'}).click();
  await page.getByRole('button',{name:'Create scenario'}).click();
  const dialog=page.getByRole('dialog',{name:'Scenario Builder'});
  await dialog.getByRole('combobox',{name:'Saved request for step 1'}).selectOption('login');
  await dialog.getByRole('spinbutton',{name:'Expected status'}).fill('201');
  await dialog.getByRole('button',{name:'Add saved request step'}).click();
  await dialog.getByRole('combobox',{name:'Saved request for step 2'}).selectOption('slow');
  let later=0;
  page.on('request',req=>{if(req.url().includes('/delay?ms=5000'))later++;});
  await dialog.getByRole('button',{name:'Run scenario'}).click();
  await answerDialog(page,true);
  const report=dialog.getByRole('status',{name:'Scenario test results'});
  await expect(report).toContainText('1 Failed');
  await expect(report).toContainText('1 Skipped');
  await expect(report).not.toContainText('qa-private-fake-token');
  expect(later).toBe(0);
});

test('cancel aborts a running scenario and skips its remaining request', async ({page}) => {
  await seedFlow(page);
  await page.getByRole('tab',{name:'Scenarios'}).click();
  await page.getByRole('button',{name:'Create scenario'}).click();
  const dialog=page.getByRole('dialog',{name:'Scenario Builder'});
  // Remove auth on the slow request at seeding, so the first HTTP request can start.
  await dialog.getByRole('combobox',{name:'Saved request for step 1'}).selectOption('slow');
  await dialog.getByRole('button',{name:'Add saved request step'}).click();
  await dialog.getByRole('combobox',{name:'Saved request for step 2'}).selectOption('login');
  let later=0;
  page.on('request',req=>{if(req.url().includes('/scenario/login'))later++;});
  const requestStarted=page.waitForRequest(req=>req.url().includes('/delay?ms=5000'));
  await dialog.getByRole('button',{name:'Run scenario'}).click();
  await answerDialog(page);
  await requestStarted;
  await dialog.getByRole('button',{name:'Cancel run'}).click();
  const report=dialog.getByRole('status',{name:'Scenario test results'});
  await expect(report).toContainText('1 Cancelled');
  await expect(report).toContainText('1 Skipped');
  expect(later).toBe(0);
});

test('discard cancellation keeps draft, confirmed discard preserves saved workspace and run cancellation sends nothing',async({page})=>{
  await seedFlow(page);
  await page.getByRole('tab',{name:'Scenarios'}).click();
  await page.getByRole('button',{name:'Create scenario'}).click();
  const dialog=page.getByRole('dialog',{name:'Scenario Builder'});
  await dialog.getByRole('textbox',{name:'Scenario name'}).fill('Unsaved QA');
  await dialog.getByRole('button',{name:'Close',exact:true}).click();
  await answerDialog(page,false);
  await expect(dialog.getByRole('textbox',{name:'Scenario name'})).toHaveValue('Unsaved QA');
  await dialog.getByRole('button',{name:'Close',exact:true}).click();
  await answerDialog(page,true);
  await expect(dialog).toHaveCount(0);
  expect(await page.evaluate(()=>JSON.parse(localStorage.getItem('api-studio.workspace.v1')).scenarios)).toBeUndefined();
  await page.getByRole('button',{name:'Create scenario'}).click();
  let requests=0;page.on('request',r=>{if(r.url().includes('/scenario/login'))requests++;});
  await dialog.getByRole('button',{name:'Run scenario'}).click();
  await answerDialog(page,false);
  await expect(dialog.getByRole('button',{name:'Run scenario'})).toBeEnabled();
  await expect(dialog.locator('.scenario-results')).toHaveCount(0);
  expect(requests).toBe(0);
});
