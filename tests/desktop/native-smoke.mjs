import {uploadUiAcceptance} from '../helpers/upload-ui-acceptance.mjs';
import {curlUiAcceptance} from '../helpers/curl-ui-acceptance.mjs';
import {answerDialog} from '../helpers/dialog.mjs';
import {nativeMemoryAcceptance} from './native-memory.mjs';
import {nativeScenarioMemory} from './native-scenario-memory.mjs';
import {nativePerformance} from './native-performance.mjs';
import {nativeSidebarLifecycle} from './native-sidebar-lifecycle.mjs';
import {writePerformance} from '../performance/report.mjs';
import {performance} from 'node:perf_hooks';
/**
 * Native WebView2 acceptance test for the exact installed Windows CI build.
 * Runs on a disposable GitHub-hosted Windows runner. CDP is enabled exclusively via
 * a child-process environment variable. Never enable this in distributed releases.
 * Reference: https://playwright.dev/docs/webview2
 */
import { chromium, expect } from '@playwright/test';
import { spawn, execFileSync } from 'node:child_process';
import {createServer as createHttpsServer} from 'node:https';
import { mkdtempSync, rmSync, mkdirSync, existsSync, writeFileSync, readFileSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve, dirname, join } from 'node:path';

const executable = process.env.API_STUDIO_EXE;
if (!executable) throw new Error('API_STUDIO_EXE must point to the MSI-installed desktop executable');
if (process.env.GITHUB_ACTIONS !== 'true' || process.env.API_STUDIO_DISPOSABLE_RUNNER !== '1') {
  throw new Error('Native acceptance changes workspace data and must only run on an explicitly disposable GitHub Actions runner. Never run against a personal Windows profile.');
}
const userDataDir = mkdtempSync(join(tmpdir(), 'api-studio-webview-'));
const passphrase = 'ci-fake-test-passphrase-2026';
const legacyToken = 'FAKE_CI_MIGRATION_TOKEN_DO_NOT_USE';
const legacyBody = 'FAKE_CI_PRIVATE_BODY';
const key = 'api-studio.workspace.v1';
const delay = ms => new Promise(r => setTimeout(r, ms));
let spawned = null, browser = null;
const mock = spawn(process.execPath, [resolve('tests/e2e/mock-api.mjs')], {stdio:'ignore',windowsHide:true});

// Windows-only fault adapter; shared marker implementation is platform neutral.
async function holdDeleteDenied(path){
  const dir=mkdtempSync(join(tmpdir(),'api-studio-delete-denied-'));
  const ready=join(dir,'ready');
  const child=spawn('powershell.exe',['-NoProfile','-NonInteractive','-Command',
    "$ErrorActionPreference='Stop'; $f=[System.IO.File]::Open($env:QA_LOCK_PATH,[System.IO.FileMode]::Open,[System.IO.FileAccess]::Read,[System.IO.FileShare]::Read); try {[System.IO.File]::WriteAllText($env:QA_LOCK_READY,'ready'); while ($true) {Start-Sleep -Milliseconds 100}} finally {$f.Dispose()}"],
    {env:{...process.env,QA_LOCK_PATH:path,QA_LOCK_READY:ready},stdio:'ignore',windowsHide:true});
  let error;child.on('error',e=>{error=e;});
  let released=false;
  const release=async()=>{
    if(released)return;released=true;
    if(child.exitCode===null&&child.signalCode===null){
      const ended=new Promise(ok=>child.once('exit',ok));
      child.kill();await Promise.race([ended,delay(5000)]);
    }
    rmSync(dir,{recursive:true,force:true});
  };
  try{
    await expect.poll(()=>{if(error)throw error;if(child.exitCode!==null)throw new Error('Fault adapter exited');return existsSync(ready);},{timeout:15000}).toBe(true);
    return release;
  }catch(e){await release();throw e;}
}
async function proveDeleteDenied(dir){
  const probe=join(dir,'qa-delete-probe.tmp');
  writeFileSync(probe,'synthetic probe',{flag:'wx'});
  let release;
  try{
    release=await holdDeleteDenied(probe);
    let denied=false;
    try{unlinkSync(probe);}catch{denied=true;}
    if(!denied||!existsSync(probe))throw new Error('Fault adapter does not deny deletion on this runner');
  }finally{if(release)await release();rmSync(probe,{force:true});}
}

async function realHttpAcceptance(page) {
  const fixture='http://127.0.0.1:4311';
  await expect.poll(async()=>{try{return (await fetch(fixture+'/health')).status;}catch{return 0;}}).toBe(200);
  for(const method of ['GET','POST','PUT','PATCH','DELETE','HEAD','OPTIONS']){
    await page.getByRole('combobox',{name:'HTTP method'}).selectOption(method);
    await page.getByRole('textbox',{name:'Request URL'}).fill(fixture+'/echo?native='+method);
    await page.getByRole('button',{name:'Send',exact:true}).click();
    await expect(page.getByRole('button',{name:'Send',exact:true})).toBeVisible();
    await expect(page.locator('.response-metrics')).toContainText(method==='OPTIONS'?'204':'200');
    if(!['HEAD','OPTIONS'].includes(method))await expect(page.locator('.response-code')).toContainText('"method": "'+method+'"');
  }
  await page.getByRole('combobox',{name:'HTTP method'}).selectOption('GET');
  await page.getByRole('textbox',{name:'Request URL'}).fill(fixture+'/slow-body?ms=700');
  await page.getByRole('button',{name:'Send',exact:true}).click();
  await expect(page.locator('.response-code')).toHaveText('first-last');
  const metrics=await page.locator('.response-metrics').innerText();
  if(Number(metrics.match(/Time\s*(\d+)\s*ms/)[1])<650)throw new Error('Native elapsed time excluded response body download');
  await page.getByRole('textbox',{name:'Request URL'}).fill(fixture+'/payload?kind=html');
  await page.getByRole('button',{name:'Send',exact:true}).click();
  await expect(page.locator('.response-code')).toContainText('<script>window.qaInjected=true</script>');
  if(await page.evaluate(()=>window.qaInjected===true))throw new Error('Native markup response executed a script');
  await page.getByRole('textbox',{name:'Request URL'}).fill(fixture+'/payload?kind=oversized');
  await page.getByRole('button',{name:'Send',exact:true}).click();
  await expect(page.locator('.response-code')).toContainText('5 MB preview limit');
  await page.getByRole('textbox',{name:'Request URL'}).fill(fixture+'/delay?ms=5000');
  await page.getByRole('button',{name:'Send',exact:true}).click();
  await page.getByRole('button',{name:'Cancel',exact:true}).click();
  await expect(page.getByRole('alert')).toContainText('Request cancelled');
  await page.getByRole('button',{name:/Save request/}).click();
  await expect(page.locator('.toast')).toContainText('Request saved');
  console.log('PASS: real native HTTP seven methods, full response timing, inert HTML, oversized body and cancellation');
}

// Exercise the actual Tauri HTTPS path on a loopback-only self-signed fixture.
async function nativeTlsAcceptance(page) {
  const calls=[];
  const server=createHttpsServer({cert:readFileSync(resolve('tests/fixtures/tls/loopback-test-cert.pem')),key:readFileSync(resolve('tests/fixtures/tls/loopback-test-key.pem'))},(req,res)=>{
    calls.push(req.url);if(req.url==='/redirect'){res.writeHead(302,{location:'/target'});return res.end();}res.end('native-tls-ok');
  });
  await new Promise((ok,fail)=>{server.once('error',fail);server.listen(0,'127.0.0.1',ok);});
  try {
    const verify=page.getByRole('checkbox',{name:'Verify SSL certificate'});
    const url=page.getByRole('textbox',{name:'Request URL'});
    const send=page.getByRole('button',{name:'Send',exact:true});
    const base='https://127.0.0.1:'+server.address().port;
    await page.getByRole('combobox',{name:'HTTP method'}).selectOption('GET');
    await url.fill(base+'/strict');await expect(verify).toBeChecked();await send.click();
    await expect(page.getByRole('alert')).toBeVisible();if(calls.length)throw Error('Untrusted certificate was accepted by default');
    await verify.uncheck();await expect(page.locator('.tls-warning')).toBeVisible();
    await url.fill(base+'/skip');await send.click();
    await expect(page.locator('.response-code')).toHaveText('native-tls-ok');
    await url.fill(base+'/redirect');await send.click();
    await expect(page.locator('.response-metrics')).toContainText('302');
    if(calls.join(',')!=='/skip,/redirect')throw Error('Insecure TLS redirect was followed');
    await url.fill(base+'/skip');await page.getByRole('button',{name:/Save request/}).click();
    await expect(page.locator('.toast')).toContainText('Request saved');
    await page.reload();await expect(page.locator('.vault-backdrop')).toBeHidden({timeout:30000});
    await expect(verify).not.toBeChecked();await expect(url).toHaveValue(base+'/skip');
    // Exercise saved TLS policy through the actual installed Scenario Builder.
    const requestId=await page.evaluate(async endpoint=>{
      const raw=await window.__TAURI_INTERNALS__.invoke('read_protected_workspace');
      return JSON.parse(raw).collections.flatMap(c=>c.requests).find(r=>r.url===endpoint&&r.skipTlsVerification===true)?.id??null;
    },base+'/skip');
    if(!requestId)throw Error('Native TLS preference not persisted in the saved request');
    await page.getByRole('tab',{name:'Scenarios'}).click();
    await page.getByRole('button',{name:'Create scenario'}).click();
    const scenario=page.getByRole('dialog',{name:'Scenario Builder'});
    await scenario.getByRole('textbox',{name:'Scenario name'}).fill('Native TLS smoke');
    await scenario.getByRole('combobox',{name:'Saved request for step 1'}).selectOption(requestId);
    await scenario.getByRole('button',{name:'Run scenario'}).click();
    await expect(page.getByText('Warning: at least one request disables SSL certificate verification.',{exact:false})).toBeVisible();
    await answerDialog(page);
    await expect(scenario.getByRole('status',{name:'Scenario test results'})).toContainText('1 Passed',{timeout:30000});
    await scenario.getByRole('button',{name:'Close',exact:true}).click();
    await page.getByRole('button',{name:'Delete scenario Native TLS smoke'}).click();
    await answerDialog(page);
    await expect(page.getByRole('button',{name:'Open scenario Native TLS smoke'})).toHaveCount(0);
    await page.getByRole('tab',{name:'Collections'}).click();
    await expect(url).toHaveValue(base+'/skip');
    await verify.check();await url.fill(base+'/strict');await send.click();
    await expect(page.getByRole('alert')).toBeVisible();
    if(calls.join(',')!=='/skip,/redirect,/skip')throw Error('TLS opt-out leaked into secure request or scenario');
    await url.fill('http://127.0.0.1:4311/echo');await page.getByRole('button',{name:/Save request/}).click();
    await expect(page.locator('.toast')).toContainText('Request saved');
    console.log('PASS: real native HTTPS rejects untrusted certificate, opt-out succeeds, no redirect, save/reopen, scenario run and re-enable');
  } finally {server.closeAllConnections();await new Promise(ok=>server.close(ok));}
}

async function nativeScenarioAcceptance(page) {
  const fixture='http://127.0.0.1:4311';
  // Use a real saved request through the installed desktop UI, not browser
  // mocks or direct Tauri IPC simulation. Protected data is disposable CI-only.
  await page.getByRole('combobox',{name:'HTTP method'}).selectOption('POST');
  await page.getByRole('textbox',{name:'Request URL'}).fill(fixture+'/scenario/login?nativeGate=1');
  await page.getByRole('button',{name:/Save request/}).click();
  await expect(page.locator('.toast')).toContainText('Request saved');
  const scenarioRequestId=await page.evaluate(async url=>{
    const data=await window.__TAURI_INTERNALS__.invoke('read_protected_workspace');
    const workspace=JSON.parse(data);
    return workspace.collections.flatMap(c=>c.requests).find(r=>r.url===url)?.id??null;
  },fixture+'/scenario/login?nativeGate=1');
  if(!scenarioRequestId)throw new Error('Native scenario test request not persisted before builder');
  await page.getByRole('tab',{name:'Scenarios'}).click();
  await page.getByRole('button',{name:'Create scenario'}).click();
  const dialog=page.getByRole('dialog',{name:'Scenario Builder'});
  await expect(dialog).toBeVisible();
  await dialog.getByRole('textbox',{name:'Scenario name'}).fill('Native scenario smoke');
  await dialog.getByRole('combobox',{name:'Saved request for step 1'}).selectOption(scenarioRequestId);
  await dialog.locator('.scenario-step').first().getByRole('button',{name:'Add extraction to step 1'}).click();
  await dialog.locator('.scenario-step').first().getByRole('textbox',{name:'Extract JSON path'}).fill('$.token');
  await dialog.getByRole('button',{name:'Save scenario'}).click();
  await expect(page.locator('.toast')).toContainText('Scenario saved');
  await dialog.getByRole('button',{name:'Run scenario'}).click();await answerDialog(page);
  const report=dialog.getByRole('status',{name:'Scenario test results'});
  await expect(report).toContainText('1 Passed',{timeout:30_000});
  await expect(report).toContainText('0 Failed');
  await expect(dialog.getByRole('button',{name:'Export redacted report'})).toBeVisible();
  await dialog.getByRole('button',{name:'Add saved request step'}).click();
  await dialog.getByRole('combobox',{name:'Saved request for step 2'}).selectOption(scenarioRequestId);
  await dialog.getByRole('spinbutton',{name:'Expected status'}).first().fill('201');
  await dialog.getByRole('button',{name:'Run scenario'}).click();await answerDialog(page);
  await expect(report).toContainText('1 Failed',{timeout:30_000});
  await expect(report).toContainText('1 Skipped');
  await dialog.getByRole('spinbutton',{name:'Expected status'}).first().fill('200');
  const gate=fixture+'/qa/native-scenario-gate';
  const hold=await fetch(gate+'?action=hold',{method:'POST'});
  if(!hold.ok || !(await hold.json()).held)throw new Error('Cannot arm native cancellation test barrier');
  try {
    await dialog.getByRole('button',{name:'Run scenario'}).click();await answerDialog(page);
    // Observe real network arrival before cancelling. The first request cannot
    // finish until released, so no successful step can race the Cancel click.
    await expect.poll(async()=> (await (await fetch(gate)).json()).hits,{timeout:10_000}).toBe(1);
    await dialog.getByRole('button',{name:'Cancel run'}).click();
    await expect(report).toContainText('1 Cancelled',{timeout:15_000});
    await expect(report).toContainText('1 Skipped');
    await expect(report).toContainText('0 Passed');
    await expect(report).toContainText('0 Failed');
    const counts=await (await fetch(gate)).json();
    if(counts.hits!==1)throw new Error('Cancellation allowed a subsequent native HTTP request');
  } finally {
    const released=await fetch(gate+'?action=release',{method:'POST'});
    if(!released.ok)throw new Error('Could not release native cancellation fixture');
  }
  await dialog.getByRole('button',{name:'Remove step 2'}).click();
  await dialog.getByRole('button',{name:'Save scenario'}).click();
  await expect(page.locator('.toast')).toContainText('Scenario saved');
  const stored=await page.evaluate(async()=>window.__TAURI_INTERNALS__.invoke('read_protected_workspace'));
  if(!stored||!stored.includes('Native scenario smoke'))throw new Error('Native scenario definition not saved to protected Windows workspace');
  if(stored.includes('qa-private-fake-token'))throw new Error('Runtime scenario token leaked into native protected workspace');
  await dialog.getByRole('button',{name:'Close',exact:true}).click();
  await page.reload();
  await expect(page.locator('.vault-backdrop')).toBeHidden({timeout:30_000});
  await page.getByRole('tab',{name:'Scenarios'}).click();
  await page.getByRole('button',{name:'Open scenario Native scenario smoke'}).click();
  await expect(page.locator('.scenario-step')).toHaveCount(1);
  await expect(page.locator('.scenario-results')).toHaveCount(0);
  await page.getByRole('dialog',{name:'Scenario Builder'}).getByRole('button',{name:'Close',exact:true}).click();
  await page.getByRole('tab',{name:'Collections'}).click();
  console.log('PASS: installed MSI/WebView2 Scenario Builder, native HTTP run, assertion failure, cancellation, protected definition persistence and secret-free results');
}

async function nativeImportAcceptance(page) {
  for(const version of ['2.0','2.1']){
    const data={info:{name:'Native QA '+version,schema:`https://schema.getpostman.com/json/collection/v${version}.0/collection.json`},item:[{name:'Nested',item:[{name:'Native imported '+version,request:{method:'GET',url:'http://127.0.0.1:4311/echo'}}]}]};
    await page.getByRole('button',{name:'Workspace actions'}).click();
    await expect(page.getByRole('button',{name:'Workspace actions'})).toHaveAttribute('aria-expanded','true');
    await page.locator('.import-choice input[type=file]').setInputFiles({name:'qa-postman.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(data))});
    const review=page.getByRole('dialog',{name:'Confirm workspace import'});
    await expect(review).toContainText('Add 1 Postman requests');
    const before=await page.evaluate(()=>window.__TAURI_INTERNALS__.invoke('read_protected_workspace'));
    await review.getByRole('button',{name:'Cancel import'}).click();
    await expect(review).toHaveCount(0);
    if(await page.evaluate(()=>window.__TAURI_INTERNALS__.invoke('read_protected_workspace'))!==before)throw new Error('Cancelled import modified protected workspace');
    await page.getByRole('button',{name:'Workspace actions'}).click();
    await expect(page.getByRole('button',{name:'Workspace actions'})).toHaveAttribute('aria-expanded','true');
    await page.locator('.import-choice input[type=file]').setInputFiles({name:'qa-postman.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(data))});
    await review.getByRole('button',{name:'Confirm import',exact:true}).click();
    await expect(page.locator('.toast')).toContainText('Postman collection imported');
    await expect(page.getByRole('button',{name:'Workspace actions'})).toHaveAttribute('aria-expanded','false');
    await expect(page.locator('.request-nav').filter({hasText:'Native imported '+version})).toBeVisible();
    await expect(page.getByTitle('Getting started').locator('span')).toBeVisible();
  }
  await page.getByRole('button',{name:'Workspace actions'}).click();
  await expect(page.getByRole('button',{name:'Workspace actions'})).toHaveAttribute('aria-expanded','true');
  await page.locator('.import-choice input[type=file]').setInputFiles({name:'qa-environment.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({name:'Native QA environment',_postman_variable_scope:'environment',values:[{key:'baseUrl',value:'http://127.0.0.1:4311',enabled:true}]}))});
  const review=page.getByRole('dialog',{name:'Confirm workspace import'});
  await expect(review).toContainText('Add this Postman environment');
  await review.getByRole('button',{name:'Confirm import',exact:true}).click();
  await expect(page.locator('.toast')).toContainText('Postman environment added');
  await page.getByRole('button',{name:'Workspace actions'}).click();
  await expect(page.getByRole('button',{name:'Workspace actions'})).toHaveAttribute('aria-expanded','true');
  await page.locator('.import-choice input[type=file]').setInputFiles({name:'invalid.json',mimeType:'application/json',buffer:Buffer.from('{invalid')});
  await expect(page.getByRole('alert')).toContainText('Invalid JSON');
  await expect(page.locator('.request-nav').filter({hasText:'Native imported 2.1'})).toBeVisible();
  console.log('PASS: installed WebView2 file-input imports Postman v2.0/v2.1/environment and rejects malformed JSON (OS file-picker interaction remains separate coverage)');
}

async function nativeFieldIntegrityAcceptance(page) {
  const original=await page.evaluate(()=>window.__TAURI_INTERNALS__.invoke('read_protected_workspace'));
  await page.getByRole('combobox',{name:'HTTP method'}).selectOption('POST');
  await page.locator('.editor-tabs').getByRole('button',{name:'Body',exact:true}).click();
  await page.getByRole('radio',{name:'JSON',exact:true}).check();
  await page.getByRole('textbox',{name:'Request body'}).fill(JSON.stringify({payload:'x'.repeat(2000000)}));
  await page.getByRole('button',{name:/Save request/}).click();
  await expect(page.locator('.alert.warning')).toContainText('Request body exceeds');
  const retained=await page.evaluate(()=>window.__TAURI_INTERNALS__.invoke('read_protected_workspace'));
  if(retained!==original)throw new Error('Oversize edit replaced the valid native workspace');
  await page.getByRole('textbox',{name:'Request body'}).fill('{}');
  await page.getByRole('button',{name:/Save request/}).click();
  await expect(page.locator('.toast')).toContainText('Request saved');
  console.log('PASS: oversize request body rejected before native DPAPI write; previous workspace retained and valid edit can retry');
}

async function stop() {
  try { await browser?.close(); } catch {}
  browser = null;
  if (spawned?.pid) {
    try { execFileSync('taskkill.exe', ['/PID', String(spawned.pid), '/T', '/F'], {stdio:'ignore', timeout:15_000}); } catch {}
  }
  spawned = null;
  await delay(800);
}

async function start(port) {
  spawned = spawn(executable, [], {
    cwd: dirname(resolve(executable)),
    env: {
      ...process.env,
      WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${port}`,
      WEBVIEW2_USER_DATA_FOLDER: userDataDir
    },
    stdio: 'ignore',
    windowsHide: false
  });
  let spawnError = null;
  spawned.on('error', e => { spawnError = e; });
  const until = Date.now() + 90_000;
  let lastFailure = 'WebView2 CDP port was not accessible';
  while (Date.now() < until) {
    if (spawnError) throw spawnError;
    if (spawned.exitCode !== null) throw new Error(`Installed application exited before WebView2 was ready (exit ${spawned.exitCode})`);
    try {
      const candidate = await chromium.connectOverCDP(`http://127.0.0.1:${port}`, {timeout: 3_000});
      const contexts = candidate.contexts();
      const pages = contexts.flatMap(c => c.pages());
      const page = pages.find(p => p.url().includes('tauri.localhost')) ?? pages.find(p => !p.url().startsWith('devtools:')) ?? pages[0];
      if (!page) { await candidate.close(); throw new Error('CDP connected but no application page is available'); }
      await page.locator('.app-shell').waitFor({state:'visible', timeout:5_000});
      browser = candidate;
      return page;
    } catch (e) {
      lastFailure = e instanceof Error ? e.message.slice(0,300) : String(e);
      await delay(1200);
    }
  }
  throw new Error(`Installed desktop window could not be controlled through WebView2: ${lastFailure}`);
}

async function main() {
  console.log('Starting installed Windows application (first run)');
  const firstStarted=performance.now();
  let page = await start(19321);
  const legacy = {
    version:1,
    collections:[{id:'legacy-coll',name:'Legacy smoke collection',requests:[{
      id:'legacy-request',collectionId:'legacy-coll',name:'Migrated request',method:'GET',
      url:'https://example.com/legacy?token='+legacyToken,params:[],headers:[],
      bodyMode:'none',body:'',formData:[],authMode:'bearer',bearerToken:legacyToken,
      basicUsername:'',basicPassword:''
    }]}],
    environments:[{id:'legacy-env',name:'Legacy environment',variables:[
      {id:'token-field',enabled:true,key:'token',value:legacyToken}
    ]}],
    selectedEnvironmentId:'legacy-env',
    history:[{id:'historic',at:'2026-11-01T00:00:00Z',request:{
      id:'historic-request',name:'Old private request',method:'POST',
      url:'https://example.com/orders?secret='+legacyToken,
      params:[],headers:[],bodyMode:'text',body:legacyBody,formData:[],
      authMode:'bearer',bearerToken:legacyToken,basicUsername:'',basicPassword:''
    },status:200,durationMs:12}]
  };

  await expect(page.locator('.vault-backdrop')).toBeHidden({timeout:30_000});
  const firstStartupMs=performance.now()-firstStarted;
  console.log('PASS: fresh installed Windows desktop opens without an app passphrase');
  await nativeMemoryAcceptance(page,spawned.pid);
  await stop();page=await start(19321);
  await expect(page.locator('.vault-backdrop')).toBeHidden({timeout:30000});
  // About is available offline. Links are restricted to the official repository
  // and open via the OS browser, never via embedded untrusted HTML.
  await page.getByRole('button',{name:'Help and About'}).click();
  const help=page.getByRole('dialog',{name:'API Studio'});
  await expect(help).toBeVisible();
  await expect(help.getByRole('link',{name:'Source code on GitHub'})).toHaveAttribute('href','https://github.com/mehrdadbahrainy/api-studio');
  await expect(help.getByRole('link',{name:'Windows CLI guide'})).toHaveAttribute('href','https://github.com/mehrdadbahrainy/api-studio/blob/main/docs/windows-cli.md');
  await expect(help.getByRole('link',{name:'Persian quickstart guide'})).toHaveAttribute('href',/QUICKSTART\.fa\.md$/);
  await help.getByRole('button',{name:'Close Help and About'}).click();
  await expect(help).toBeHidden();
  console.log('PASS: installed WebView2 Help/About and source documentation links are accessible');
  const rejectedExternal=await page.evaluate(async()=>{
    try{await window.__TAURI_INTERNALS__.invoke('open_project_link',{url:'https://untrusted.example/'});return false;}
    catch{return true;}
  });
  if(!rejectedExternal)throw new Error('Native project opener accepted an untrusted URL');
  console.log('PASS: unsafe external URLs cannot be opened through native project link command');
  // Real installed MSI/WebView2 smoke for the new workspace navigation controls.
  const firstCollection=page.getByRole('button',{name:'Collapse Getting started'});
  await expect(firstCollection).toHaveAttribute('aria-expanded','true');
  await firstCollection.click();
  await expect(page.getByRole('button',{name:'Expand Getting started'})).toBeVisible();
  await page.getByRole('button',{name:'Expand Getting started'}).click();
  await expect(page.locator('.collection-requests .request-nav')).toHaveCount(1);
  const resize=page.getByRole('separator',{name:'Resize sidebar'});
  await resize.focus();
  await page.keyboard.press('ArrowRight');
  await expect(resize).toHaveAttribute('aria-valuenow','302');
  await page.getByRole('button',{name:'Collapse sidebar'}).click();
  await expect(page.locator('.sidebar')).toHaveClass(/is-collapsed/);
  await expect(page.locator('.sidebar-scroll').locator('*')).toHaveCount(0);
  await page.getByRole('button',{name:'Expand sidebar'}).click();
  await expect(page.locator('.sidebar')).not.toHaveClass(/is-collapsed/);
  await expect(page.locator('.request-nav')).toHaveCount(1);
  console.log('PASS: installed WebView2 collection disclosure and sidebar layout controls');
  await page.getByRole('textbox',{name:'Request URL'}).fill('http://127.0.0.1:4311/echo?modal=background');
  await page.getByRole('button',{name:'Help and About'}).click();
  await expect(page.getByRole('button',{name:'Close Help and About'})).toBeFocused();
  await page.keyboard.press('Control+Enter');
  await delay(300);
  await expect(page.locator('.response-code')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog',{name:'API Studio'})).toHaveCount(0);
  await expect(page.getByRole('button',{name:'Help and About'})).toBeFocused();
  console.log('PASS: installed dialog owns keyboard focus and blocks hidden HTTP request shortcut');
  await realHttpAcceptance(page);
  await nativeTlsAcceptance(page);
  await curlUiAcceptance(page,{native:true,readClipboard:()=>execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-Command','Get-Clipboard -Raw'],{encoding:'utf8'}).replace(/\r?\n$/,'')});
  console.log('PASS: installed WebView2 cURL literal import, real GET/POST parity, redacted disclosure, actual clipboard and last-completed snapshot');
  await uploadUiAcceptance(page,{native:true});
  console.log('PASS: installed WebView2 binary/multipart uploads, exact bytes, limits, reload privacy and redirect protection');
  await nativeFieldIntegrityAcceptance(page);
  await nativeImportAcceptance(page);
  await nativeScenarioAcceptance(page);
  await nativeScenarioMemory(page,spawned.pid);

  await page.evaluate(async ([storageKey, data]) => {
    localStorage.setItem(storageKey, JSON.stringify(data));
    // Simulate upgrading from a pre-DPAPI legacy workspace: the old release
    // stored localStorage but had no Windows protected native workspace.
    await window.__TAURI_INTERNALS__.invoke('remove_protected_workspace');
  }, [key,legacy]);
  // The installed WebView2 flushes localStorage asynchronously. Killing the
  // process immediately after injection can lose the legacy fixture before
  // migration starts. Reload within the *installed* WebView2 first, so the
  // actual Angular/Tauri migration executes against the fixture. Subsequent
  // process restarts validate DPAPI persistence separately.
  console.log('Seeded legacy workspace; reloading installed WebView2 to perform native DPAPI migration');
  await page.reload();
  await expect(page.locator('.vault-backdrop')).toBeHidden({timeout:30_000});
  await expect(page.getByTitle('Legacy smoke collection').locator('span')).toBeVisible({timeout:30_000});
  const afterMigration = await page.evaluate(k => localStorage.getItem(k), key);
  if (afterMigration !== null) throw new Error('Unencrypted legacy workspace was not removed after successful DPAPI migration');
  const leaked = await page.evaluate(k => Object.values({...localStorage}).join('\n').includes(k), legacyToken);
  if (leaked) throw new Error('Legacy token leaked in WebView local storage after migration');

  await page.getByRole('tab',{name:'History',exact:true}).click();
  const historyText = await page.locator('.history-item').first().innerText();
  if (historyText.includes(legacyToken)) throw new Error('History still contains original secret');
  await page.getByRole('tab',{name:'Collections',exact:true}).click();
  await page.getByRole('textbox',{name:'Request name'}).fill('Native saved request');
  await page.getByRole('textbox',{name:'Request URL'}).fill('https://example.com/native-test');
  await page.getByRole('button',{name:/Save request/}).click();
  await expect(page.locator('.toast')).toContainText('Request saved');

  // Real installed WebView2 acceptance for v0.2.0 workspace UI: native
  // dialogs, nested folder persistence, moving a Collection, and saved tabs.
  await page.getByRole('button',{name:'New folder'}).click();await answerDialog(page,true,'Native / Smoke');
  await expect(page.getByRole('button',{name:'Collapse folder Native'})).toBeVisible();
  await expect(page.locator('.toast')).toContainText('Folder created');
  await page.getByRole('button',{name:'Move collection Legacy smoke collection to folder'}).click();await answerDialog(page,true,'Native / Smoke');
  await expect(page.getByRole('button',{name:'Collapse folder Smoke'})).toBeVisible();
  await expect(page.locator('.toast')).toContainText('Collection moved');
  await page.getByRole('button',{name:'Open new request tab'}).click();
  const newRequestName=page.getByRole('textbox',{name:'Request name'});
  await expect(newRequestName).toHaveValue('Untitled request');
  // Installed WebView2 can coalesce a synthetic fill with Angular model updates
  // when the tab was just created. Perform a real select-all/replace sequence.
  await newRequestName.click();
  await newRequestName.press('Control+A');
  await newRequestName.press('Backspace');
  await expect(newRequestName).toHaveValue('');
  await newRequestName.pressSequentially('Native second tab');
  await expect(newRequestName).toHaveValue('Native second tab');
  await newRequestName.press('Tab');
  await page.getByRole('textbox',{name:'Request URL'}).fill('https://example.com/another-tab');
  await page.getByRole('button',{name:/Save request/}).click();
  await expect(page.locator('.toast')).toContainText('Request saved');
  await expect(page.getByRole('tab',{name:'Open Native second tab'})).toBeVisible();
  // Reload inside the installed app to verify nonsecret tab IDs are restored
  // from Windows-protected workspace, independent of WebView2 localStorage flush.
  await page.reload();
  await expect(page.locator('.vault-backdrop')).toBeHidden({timeout:30_000});
  await expect(page.getByRole('tab',{name:'Open Native second tab'})).toBeVisible();
  await expect(page.getByRole('button',{name:'Collapse folder Native'})).toBeVisible();
  const tabPrefBeforeRestart=await page.evaluate(async()=>{
    const raw=await window.__TAURI_INTERNALS__.invoke('read_protected_workspace');
    const prefs=raw?JSON.parse(raw).openTabState:null;
    return prefs?.requestIds.length??0;
  });
  if(tabPrefBeforeRestart<2)throw new Error('Saved tab IDs were not committed to Windows-protected workspace');
  // Protected workspace writes are verified before the save confirmation;
  // a short pause simulates an ordinary restart rather than a crash.
  await delay(2500);
  console.log('PASS: installed MSI native folder creation, Collection move, and saved tab restoration after WebView2 reload');

  console.log('Native protected migration and saving passed. Restarting without a password.');
  await stop();
  page = await start(19321);
  await expect(page.locator('.vault-backdrop')).toBeHidden({timeout:30_000});
  await expect(page.getByRole('button',{name:'Collapse folder Native'})).toBeVisible();
  const tabPrefAfterRestart=await page.evaluate(async()=>{
    const raw=await window.__TAURI_INTERNALS__.invoke('read_protected_workspace');
    const prefs=raw?JSON.parse(raw).openTabState:null;
    return prefs?.requestIds.length??0;
  });
  console.log('Saved tab IDs after native process restart:',tabPrefAfterRestart);
  if(tabPrefAfterRestart<2)throw new Error('Saved tab IDs were lost across installed app restart');
  await expect(page.getByRole('tab',{name:'Open Native second tab'})).toBeVisible();
  await expect(page.getByTitle('Legacy smoke collection').locator('span')).toBeVisible();
  const saved=page.locator('.request-nav').filter({hasText:'Native saved request'});
  await expect(saved).toBeVisible();
  await saved.click();
  await expect(page.getByRole('textbox',{name:'Request URL'})).toHaveValue('https://example.com/native-test');

  // Real filesystem obstruction: first encrypted destination cannot be created.
  // This is a disposable CI profile, never a personal workspace.
  const vaultDir=join(process.env.LOCALAPPDATA,'io.github.mehrdadbahrainy.apistudio');
  const encryptedPath=join(vaultDir,'workspace.encrypted.json');
  if(existsSync(encryptedPath))throw new Error('Expected no encrypted destination before fault fixture');
  // Selecting a saved request schedules an asynchronous tab-preference autosave.
  // Capture the baseline only after that legitimate write is observable in the
  // canonical DPAPI workspace. A visible editor is not a persistence barrier.
  // Otherwise enablePassphrase's required flush can change the stale baseline
  // even though the failed protection preparation preserved all accepted data.
  let originalProtected;
  await expect.poll(async()=>{
    const raw=await page.evaluate(()=>window.__TAURI_INTERNALS__.invoke('read_protected_workspace'));
    if(!raw)return false;
    const workspace=JSON.parse(raw);
    const selected=workspace.collections.flatMap(c=>c.requests).find(r=>r.name==='Native saved request'&&r.url==='https://example.com/native-test');
    const preferences=workspace.openTabState;
    if(!selected||preferences?.activeRequestId!==selected.id||!preferences.requestIds.includes(selected.id))return false;
    originalProtected=raw;
    return true;
  },{timeout:30000,message:'Selected request tab must be durably saved before protection fault injection'}).toBe(true);
  if(await page.evaluate(()=>window.__TAURI_INTERNALS__.invoke('password_mode_enabled')))throw new Error('Expected DPAPI mode before protection fault injection');
  mkdirSync(encryptedPath);
  try{
    await page.getByRole('button',{name:'Workspace actions'}).click();
    await page.getByRole('button',{name:'Security settings'}).click();
    await page.getByLabel('New workspace passphrase').fill(passphrase);
    await page.getByRole('button',{name:'Enable passphrase on next start'}).click();
    await expect(page.getByRole('dialog',{name:'Security settings'}).getByRole('alert')).toBeVisible({timeout:30000});
    const unchanged=await page.evaluate(async()=>({marker:await window.__TAURI_INTERNALS__.invoke('password_mode_enabled'),data:await window.__TAURI_INTERNALS__.invoke('read_protected_workspace')}));
    // Separate diagnostics without printing protected workspace contents.
    if(unchanged.marker)throw new Error('Failed protection preparation enabled password mode');
    if(unchanged.data!==originalProtected)throw new Error('Failed protection preparation changed canonical workspace');
  }finally{rmSync(encryptedPath,{recursive:true,force:true});}
  await stop();page=await start(19321);
  await expect(page.locator('.vault-backdrop')).toBeHidden({timeout:30000});
  const restarted=await page.evaluate(async()=>({marker:await window.__TAURI_INTERNALS__.invoke('password_mode_enabled'),data:await window.__TAURI_INTERNALS__.invoke('read_protected_workspace')}));
  if(restarted.marker)throw new Error('Failed enable changed protection mode across restart');
  if(restarted.data!==originalProtected)throw new Error('Failed enable did not preserve restart data');
  console.log('PASS: native encrypted destination obstruction preserves DPAPI mode and workspace across restart');

  // Real cleanup failure after mode commit: block deletion of the old DPAPI primary.
  const protectedPath=join(vaultDir,'workspace.protected.dat');
  await proveDeleteDenied(vaultDir);
  const releaseProtected=await holdDeleteDenied(protectedPath);
  try{
    await page.getByRole('button',{name:'Workspace actions'}).click();
    await page.getByRole('button',{name:'Security settings'}).click();
    await page.getByLabel('New workspace passphrase').fill(passphrase);
    await page.getByRole('button',{name:'Enable passphrase on next start'}).click();
    await expect(page.getByRole('dialog',{name:'Security settings'}).getByRole('alert')).toContainText('previous passwordless copy could not be removed',{timeout:30000});
    const state=await page.evaluate(async()=>({marker:await window.__TAURI_INTERNALS__.invoke('password_mode_enabled'),old:await window.__TAURI_INTERNALS__.invoke('protected_workspace_exists')}));
    if(!state.marker||!state.old)throw new Error('Cleanup failure did not preserve committed password mode and old copy');
    await expect(page.getByRole('button',{name:'Use Windows protection without app password'})).toBeDisabled();
  }finally{await releaseProtected();}
  await stop();page=await start(19321);
  await page.locator('#vault-passphrase').waitFor({state:'visible',timeout:30000});
  await page.locator('#vault-passphrase').fill(passphrase);
  await page.getByRole('button',{name:'Unlock existing encrypted vault'}).click();
  await expect(page.locator('.vault-backdrop')).toBeHidden({timeout:30000});
  if(await page.evaluate(()=>window.__TAURI_INTERNALS__.invoke('protected_workspace_exists')))throw new Error('Startup cleanup did not remove old copy');
  console.log('PASS: native cleanup failure blocks further protection changes and restart cleans old copy after unlock');
  // Return to system mode before the original successful enable acceptance.
  await page.getByRole('button',{name:'Workspace actions'}).click();
  await page.getByRole('button',{name:'Security settings'}).click();
  await page.getByRole('button',{name:'Use Windows protection without app password'}).click();
  await expect(page.getByRole('heading',{name:'Security settings'})).toBeHidden({timeout:30000});

  // Opt-in passphrase should create encrypted storage and remove the
  // passwordless DPAPI copy only after the encrypted write is verified.
  await page.getByRole('button',{name:'Workspace actions'}).click();
  await page.getByRole('button',{name:'Security settings'}).click();
  await page.getByLabel('New workspace passphrase').fill(passphrase);
  await page.getByRole('button',{name:'Enable passphrase on next start'}).click();
  await expect(page.getByRole('heading',{name:'Security settings'})).toBeHidden({timeout:30_000});
  console.log('Optional password enabled. Restarting for wrong passphrase acceptance.');
  await stop();
  page = await start(19321);
  await page.locator('#vault-passphrase').waitFor({state:'visible',timeout:30_000});
  await page.locator('#vault-passphrase').fill('incorrect-passphrase-for-test');
  await page.getByRole('button',{name:'Unlock existing encrypted vault'}).click();
  await expect(page.getByRole('alert')).toContainText(/Incorrect passphrase|damaged encrypted workspace/i,{timeout:30_000});
  await page.locator('#vault-passphrase').fill(passphrase);
  await page.getByRole('button',{name:'Unlock existing encrypted vault'}).click();
  await expect(page.locator('.vault-backdrop')).toBeHidden({timeout:30_000});
  await expect(page.getByTitle('Legacy smoke collection').locator('span')).toBeVisible();

  console.log('Passphrase unlock succeeded. It must remain enabled after restart.');
  await stop();
  page = await start(19321);
  await page.locator('#vault-passphrase').waitFor({state:'visible',timeout:30_000});
  await page.locator('#vault-passphrase').fill(passphrase);
  await page.getByRole('button',{name:'Unlock existing encrypted vault'}).click();
  await expect(page.locator('.vault-backdrop')).toBeHidden({timeout:30_000});
  await page.getByTitle('Legacy smoke collection').locator('span').waitFor({state:'visible'});
  // Real marker deletion failure after destination preparation.
  const markerPath=join(vaultDir,'workspace.password-mode');
  if(!existsSync(markerPath))throw new Error('Expected committed password marker');
  await proveDeleteDenied(vaultDir);
  const markerBefore=readFileSync(markerPath);
  const releaseMarker=await holdDeleteDenied(markerPath);
  try{
    await page.getByRole('button',{name:'Workspace actions'}).click();
    await page.getByRole('button',{name:'Security settings'}).click();
    await page.getByRole('button',{name:'Use Windows protection without app password'}).click();
    await expect(page.getByRole('dialog',{name:'Security settings'}).getByRole('alert')).toBeVisible({timeout:30000});
    const marker=await page.evaluate(()=>window.__TAURI_INTERNALS__.invoke('password_mode_enabled'));
    if(!marker||!readFileSync(markerPath).equals(markerBefore))throw new Error('Failed disable changed canonical password mode');
  }finally{await releaseMarker();}
  await stop();page=await start(19321);
  await page.locator('#vault-passphrase').waitFor({state:'visible',timeout:30000});
  await page.locator('#vault-passphrase').fill(passphrase);
  await page.getByRole('button',{name:'Unlock existing encrypted vault'}).click();
  await expect(page.locator('.vault-backdrop')).toBeHidden({timeout:30000});
  await expect(page.getByTitle('Legacy smoke collection').locator('span')).toBeVisible();
  if(await page.evaluate(()=>window.__TAURI_INTERNALS__.invoke('protected_workspace_exists')))throw new Error('Startup did not clean uncommitted passwordless destination');
  console.log('PASS: native marker deletion failure preserves password mode and startup cleans uncommitted DPAPI copy');
  // The user can explicitly disable password mode and fall back to DPAPI.
  await page.getByRole('button',{name:'Workspace actions'}).click();
  await page.getByRole('button',{name:'Security settings'}).click();
  await page.getByRole('button',{name:'Use Windows protection without app password'}).click();
  await expect(page.getByRole('heading',{name:'Security settings'})).toBeHidden({timeout:30_000});
  console.log('Password disabled by user; restarting for passwordless DPAPI acceptance.');
  await stop();
  page = await start(19321);
  await expect(page.locator('.vault-backdrop')).toBeHidden({timeout:30_000});
  const afterRestart = await page.evaluate(k => localStorage.getItem(k), key);
  if (afterRestart !== null) throw new Error('Unencrypted workspace reappeared after restart');
  await page.getByRole('tab',{name:'History',exact:true}).click();
  await expect(page.locator('.history-item')).toHaveCount(1);
  console.log('PASS: installed Windows MSI, default passwordless DPAPI, legacy migration, optional persistent password, wrong password, explicit disable, restart and private history');
  // Force termination without closing the browser or allowing graceful UI cleanup.
  const committed=await page.evaluate(()=>window.__TAURI_INTERNALS__.invoke('read_protected_workspace'));
  if(!committed)throw new Error('Crash recovery fixture was not persisted');
  execFileSync('taskkill.exe',['/PID',String(spawned.pid),'/T','/F'],{stdio:'ignore',timeout:15000});
  spawned=null;browser=null;
  page=await start(19321);
  await expect(page.locator('.vault-backdrop')).toBeHidden({timeout:30000});
  const recovered=await page.evaluate(()=>window.__TAURI_INTERNALS__.invoke('read_protected_workspace'));
  if(recovered!==committed)throw new Error('Committed workspace changed after forced process termination');
  console.log('PASS: forced native process termination releases workspace ownership and preserves committed data');
  const startup={firstLaunch:[firstStartupMs],restart:[]};
  try{
    for(let i=0;i<12;i++){
      await stop();
      const t=performance.now();page=await start(19321);
      await expect(page.locator('.vault-backdrop')).toBeHidden({timeout:30000});
      await expect(page.getByRole('button',{name:'Send',exact:true})).toBeEnabled();
      await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
      if(i>=2)startup.restart.push(performance.now()-t);
    }
  }finally{await writePerformance('native-startup',startup,{clock:'Process spawn to CDP app-shell/vault readiness; first launch excludes two-frame wait, restart includes it; polling 1200 ms and reused profile/OS caches; not cold machine startup'});}
  await page.getByRole('tab',{name:'Collections'}).click();
  await nativePerformance(page);
  await nativeSidebarLifecycle(page,spawned.pid);

}

try {
  await main();
} finally {
  await stop();
  mock.kill();
  rmSync(userDataDir, {recursive:true,force:true});
}
