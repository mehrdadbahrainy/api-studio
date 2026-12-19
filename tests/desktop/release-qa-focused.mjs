// Test-only, against verified official native binaries on disposable CI runners.
import {answerDialog} from '../helpers/dialog.mjs';
import {chromium,expect} from '@playwright/test';
import {spawn,spawnSync,execFileSync} from 'node:child_process';
import {mkdtempSync,rmSync,mkdirSync,existsSync,writeFileSync,readFileSync,symlinkSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {resolve,dirname,join} from 'node:path';
const executable=process.env.API_STUDIO_EXE;
if(!executable||process.env.GITHUB_ACTIONS!=='true'||process.env.API_STUDIO_DISPOSABLE_RUNNER!=='1')throw Error('Disposable CI only');
const userDataDir=mkdtempSync(join(tmpdir(),'api-studio-release-qa-'));
const root=resolve('test-results/release-focused');mkdirSync(root,{recursive:true});
const fixture='http://127.0.0.1:4311',key='api-studio.workspace.v1',delay=ms=>new Promise(r=>setTimeout(r,ms));
let spawned=null,browser=null,page=null;
const mock=spawn(process.execPath,[resolve('tests/e2e/mock-api.mjs')],{stdio:'ignore',windowsHide:true});
const results=[];
class Blocked extends Error{}
function report(id,status,detail){results.push({id,status,detail});writeFileSync(join(root,'RESULTS.json'),JSON.stringify(results,null,2));console.log(status+': '+id+' '+detail);}
async function check(id,description,fn){
 try{await fn();report(id,'PASS',description);}
 catch(e){report(id,e instanceof Blocked?'BLOCKED':'FAIL',description+' | '+String(e.message).slice(0,1200));try{await page.screenshot({path:join(root,id+'-failure.png'),timeout:3000});}catch{}}
 finally{try{await page.reload({timeout:10000});await expect(page.locator('.vault-backdrop')).toBeHidden({timeout:30000});}catch(e){try{await stop();page=await start(19321);}catch(e2){console.log('Recovery failed: '+String(e2.message).slice(0,200));}}}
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


async function openPortable(){
 await page.getByRole('button',{name:'Workspace actions'}).click();await page.getByRole('button',{name:'Portable projects (CLI / Git)'}).click();
 const d=page.getByRole('dialog',{name:'Portable projects'});await expect(d).toBeVisible();return d;
}
const req=(id,method,url,authMode='none',body='')=>({id,collectionId:'qa-flow',name:id,method,url,params:[],headers:[{id:'accept-'+id,enabled:true,key:'Accept',value:'application/json'}],bodyMode:body?'json':'none',body,formData:[],authMode,bearerToken:authMode==='bearer'?'{{token}}':'',basicUsername:'',basicPassword:''});
const flowRequests=[req('login','POST',fixture+'/scenario/login','none','{"username":"qa"}'),req('create','POST',fixture+'/scenario/orders','bearer','{"name":"fake"}'),req('read','GET',fixture+'/scenario/orders/{{orderId}}','bearer'),req('ship','PATCH',fixture+'/scenario/orders/{{orderId}}','bearer','{"state":"shipped"}')];
let project=null;
async function prepare(p){
 const d=await openPortable();await d.getByRole('textbox',{name:'Project JSON'}).fill(JSON.stringify(p));
 await d.getByRole('button',{name:'Validate project'}).click();await expect(d.getByRole('status')).toContainText('Project structure is valid');
 await d.getByRole('checkbox').check();await d.getByRole('button',{name:'Prepare project run'}).click();
 await d.getByRole('combobox',{name:'Run project scenario'}).selectOption(p.scenarios[0].id);
 await d.getByRole('combobox',{name:'Run project environment'}).selectOption(p.environments[0].id);return d;
}
function cli(p,id,expected,extra=[]){
 const dir=join(root,id);mkdirSync(dir,{recursive:true});
 const file=join(dir,'api-studio.project.json'),reportPath=join(dir,'cli-report.json'),junit=join(dir,'cli-report.xml');
 writeFileSync(file,JSON.stringify(p));
 const env={...process.env};delete env.API_STUDIO_QA_REQUIRED;
 const r=spawnSync(process.execPath,[resolve('qa-cli/cli/api-studio.cjs'),'run',file,'--scenario',p.scenarios[0].id,'--env',p.environments[0].id,'--json',reportPath,'--junit',junit,...extra],{env,encoding:'utf8',timeout:70000,windowsHide:true});
 if(r.error)throw r.error;if(r.status!==expected)throw Error('Packaged CLI exit '+r.status+' expected '+expected+'; '+String(r.stderr).slice(0,200));
 return existsSync(reportPath)?JSON.parse(readFileSync(reportPath,'utf8')):null;
}
async function run(d){await d.getByRole('button',{name:'Run portable scenario'}).click();await answerDialog(page,true);return d.getByRole('status',{name:'Portable scenario results'});}
async function pickFolder(button,path){
 const ps=spawn('powershell.exe',['-NoProfile','-STA','-ExecutionPolicy','Bypass','-File',resolve('tests/desktop/release-qa-picker.ps1')],{env:{...process.env,QA_FOLDER:path,QA_APP_PID:String(spawned.pid)},stdio:['ignore','pipe','pipe'],windowsHide:true});
 let log='';ps.stdout.on('data',d=>log+=d);ps.stderr.on('data',d=>log+=d);
 const closed=new Promise((ok,fail)=>{ps.on('error',fail);ps.on('close',code=>ok(code));});
 await button.click({timeout:10000});
 const code=await Promise.race([closed,delay(25000).then(()=>{ps.kill();return 88;})]);
 writeFileSync(join(root,'picker-'+Date.now()+'.txt'),log);
 if(code!==0){await stop();page=await start(19321);throw new Blocked('OS folder picker was not controllable on hosted desktop (exit '+code+') '+log.slice(0,300));}
}
async function main(){
 page=await start(19321);await expect(page.locator('.vault-backdrop')).toBeHidden({timeout:30000});
 await expect.poll(async()=>{try{return (await fetch(fixture+'/health')).status;}catch{return 0;}}).toBe(200);
 await check('C05','Native Help/About exposes dedicated CLI documentation and Copy CLI Command control',async()=>{
   await page.getByRole('button',{name:'Help and About'}).click();
   const help=page.getByRole('dialog',{name:'API Studio'});await expect(help).toBeVisible();
   await page.screenshot({path:join(root,'help-cli-discovery.png')});
   // Exact acceptance criterion, not generic README/quickstart.
   if(await help.getByRole('link',{name:/CLI/i}).count()===0)throw Error('Dedicated CLI guide link is absent from native Help/About; existing source/Persian quickstart links are not equivalent.');
 });
 await check('G07-environment','Native environment editing and variable resolution',async()=>{
   await page.getByRole('button',{name:'Edit environments'}).click();await page.getByRole('combobox',{name:'Active environment'}).selectOption({label:'Local development'});
   await page.getByRole('textbox',{name:'Variable value'}).first().fill(fixture);await page.getByRole('button',{name:'Done'}).click();
   await page.getByRole('textbox',{name:'Request URL'}).fill('{{baseUrl}}/echo?via=environment');await page.getByRole('button',{name:'Send',exact:true}).click();
   await expect(page.locator('.response-code')).toContainText('"via": "environment"');
 });
 await check('G08-auth-body-query','Native JSON POST, query and bearer/basic authorization reach real local HTTP server',async()=>{
   await page.getByRole('combobox',{name:'HTTP method'}).selectOption('POST');await page.locator('.editor-tabs').getByRole('button',{name:'Body',exact:true}).click();
   await page.getByRole('radio',{name:'JSON'}).check();await page.getByRole('textbox',{name:'Request body'}).fill('{"status":"qa"}');
   await page.locator('.editor-tabs').getByRole('button',{name:'Authorization',exact:true}).click();await page.getByLabel('Auth type').selectOption('bearer');
   await page.getByRole('textbox',{name:'Bearer token'}).fill('FAKE_QA_RELEASE_TOKEN');await page.getByRole('textbox',{name:'Request URL'}).fill(fixture+'/echo?native=qa');
   await page.getByRole('button',{name:'Send',exact:true}).click();await expect(page.locator('.response-code')).toContainText('Bearer FAKE_QA_RELEASE_TOKEN');
   const body=JSON.parse(await page.locator('.response-code').innerText());expect(body.query.native).toBe('qa');expect(JSON.parse(body.body)).toEqual({status:'qa'});
   await page.getByLabel('Auth type').selectOption('basic');await page.getByRole('textbox',{name:'Basic auth username'}).fill('qa');await page.getByRole('textbox',{name:'Basic auth password'}).fill('FAKE_QA_PASSWORD');
   await page.getByRole('button',{name:'Send',exact:true}).click();await expect(page.locator('.response-code')).toContainText('Basic '+Buffer.from('qa:FAKE_QA_PASSWORD').toString('base64'));
 });
 await check('G09','History, Persian response content and raw/headers tabs',async()=>{
   await page.getByRole('combobox',{name:'HTTP method'}).selectOption('GET');await page.getByRole('textbox',{name:'Request URL'}).fill(fixture+'/payload?kind=json');
   await page.getByRole('button',{name:'Send',exact:true}).click();await expect(page.locator('.response-code')).toContainText('سلام');
   await page.getByRole('button',{name:'Raw',exact:true}).click();await expect(page.locator('.response-code')).toContainText('سلام');
   await page.locator('.response-tabs').getByRole('button',{name:/Headers/}).click();await expect(page.locator('.response-headers')).toBeVisible();
   await page.getByRole('tab',{name:'History',exact:true}).click();await expect(page.locator('.history-item').first()).toBeVisible();await page.screenshot({path:join(root,'history-webview.png')});
 });
 // Synthetic fixture: same migration method as release's pre-existing native suite.
 const seed={version:1,collections:[{id:'qa-flow',name:'Scenario fixture',requests:flowRequests}],environments:[],selectedEnvironmentId:null,history:[]};
 await page.evaluate(async([storageKey,data])=>{localStorage.setItem(storageKey,JSON.stringify(data));await window.__TAURI_INTERNALS__.invoke('remove_protected_workspace');},[key,seed]);
 await page.reload();await expect(page.locator('.vault-backdrop')).toBeHidden({timeout:30000});await expect(page.getByTitle('Scenario fixture').locator('span')).toBeVisible({timeout:30000});
 await check('E01','Native scenario builder authors and runs four extraction-dependent steps; GUI template created',async()=>{
   await page.getByRole('tab',{name:'Scenarios'}).click();await page.getByRole('button',{name:'Create scenario'}).click();const d=page.getByRole('dialog',{name:'Scenario Builder'});
   await d.getByRole('textbox',{name:'Scenario name'}).fill('QA order flow');await d.getByRole('combobox',{name:'Saved request for step 1'}).selectOption('login');
   await d.getByRole('button',{name:'Add extraction to step 1'}).click();const first=d.locator('.scenario-step').nth(0);
   await first.getByRole('textbox',{name:'Extract JSON path'}).fill('$.token');await first.getByRole('textbox',{name:'Variable name'}).fill('token');
   await d.getByRole('button',{name:'Add saved request step'}).click();await d.getByRole('combobox',{name:'Saved request for step 2'}).selectOption('create');
   await d.getByRole('spinbutton',{name:'Expected status'}).last().fill('201');await d.getByRole('button',{name:'Add extraction to step 2'}).click();const second=d.locator('.scenario-step').nth(1);
   await second.getByRole('textbox',{name:'Extract JSON path'}).fill('$.id');await second.getByRole('textbox',{name:'Variable name'}).fill('orderId');
   await d.getByRole('button',{name:'Add saved request step'}).click();await d.getByRole('combobox',{name:'Saved request for step 3'}).selectOption('read');
   await d.getByRole('button',{name:'Add assertion to step 3'}).click();await d.getByRole('combobox',{name:'Assertion type 2 step 3'}).selectOption('json-equals');
   await d.getByRole('textbox',{name:'JSON field path'}).last().fill('$.state');await d.getByRole('textbox',{name:'Expected JSON value'}).fill('placed');
   await d.getByRole('button',{name:'Add saved request step'}).click();await d.getByRole('combobox',{name:'Saved request for step 4'}).selectOption('ship');
   await d.getByRole('button',{name:'Save scenario'}).click();await expect(page.locator('.toast')).toContainText('Scenario saved');
   await d.getByRole('button',{name:'Run scenario'}).click();await answerDialog(page,true);const area=d.getByRole('status',{name:'Scenario test results'});
   await expect(area).toContainText('4 Passed',{timeout:30000});await expect(area).toContainText('0 Failed');await page.screenshot({path:join(root,'scenario-four-pass.png')});
   await d.getByRole('button',{name:'Close',exact:true}).click();const portable=await openPortable();
   await portable.getByRole('combobox',{name:'Project scenario'}).selectOption({label:'QA order flow'});await portable.getByRole('button',{name:'Create scenario template'}).click();await expect(portable.getByRole('status')).toContainText('Template created');
   project=JSON.parse(await portable.getByRole('textbox',{name:'Project JSON'}).inputValue());expect(project.scenarios[0].steps).toHaveLength(4);writeFileSync(join(root,'gui-generated-project.json'),JSON.stringify(project,null,2));
 });
 if(!project){for(const id of ['G11','E05','E06','E07','H12','S06','S07','S08','E08'])report(id,'BLOCKED','GUI template unavailable; dependent parity cannot be claimed');return;}
 await check('G11-file-roundtrip','Canonical portable editor roundtrip through file input',async()=>{
   const p=Buffer.from(JSON.stringify(project)),d=await openPortable();
   await d.getByLabel('Open project JSON',{exact:true}).setInputFiles({name:'project.json',mimeType:'application/json',buffer:p});await expect(d.getByRole('status')).toContainText('Project opened');
   const canonical=await d.getByRole('textbox',{name:'Project JSON'}).inputValue();await d.getByRole('button',{name:'Close project'}).click();const reopened=await openPortable();
   await reopened.getByLabel('Open project JSON',{exact:true}).setInputFiles({name:'project.json',mimeType:'application/json',buffer:Buffer.from(canonical)});await expect(reopened.getByRole('status')).toContainText('Project opened');expect(await reopened.getByRole('textbox',{name:'Project JSON'}).inputValue()).toBe(canonical);
 });
 await check('G10-G11-native','Actual Windows folder dialog: save, reopen, re-save rejection and identical bytes',async()=>{
   const dest=join(root,'native folder with spaces');mkdirSync(dest,{recursive:true});
   const d=await openPortable();await d.getByRole('textbox',{name:'Project JSON'}).fill(JSON.stringify(project));await d.getByRole('checkbox').check();
   await pickFolder(d.getByRole('button',{name:'Create project in folder'}),dest);
   await expect(d.getByRole('status')).toContainText('Project created in selected folder',{timeout:15000});
   const file=join(dest,'api-studio.project.json');expect(existsSync(file)).toBe(true);const original=readFileSync(file,'utf8');
   await d.getByRole('button',{name:'Close project'}).click();const opened=await openPortable();
   await pickFolder(opened.getByRole('button',{name:'Open project folder'}),dest);await expect(opened.getByRole('status')).toContainText('Project folder opened');
   expect(JSON.parse(await opened.getByRole('textbox',{name:'Project JSON'}).inputValue())).toEqual(JSON.parse(original));
   await opened.getByRole('checkbox').check();await pickFolder(opened.getByRole('button',{name:'Create project in folder'}),dest);
   await expect(opened.getByRole('alert')).toContainText('Existing files are protected');expect(readFileSync(file,'utf8')).toBe(original);
   report('S08-overwrite','PASS','Actual picker rejected overwrite and preserved existing file byte-for-byte');
 });
 await check('S06-native-file-security','Actual native folder picker rejects directory masquerading as project and oversized file',async()=>{
   const dest=join(root,'invalid native folder');mkdirSync(join(dest,'api-studio.project.json'),{recursive:true});
   const d=await openPortable();await pickFolder(d.getByRole('button',{name:'Open project folder'}),dest);await expect(d.getByRole('alert')).toContainText('Could not open a valid project');
   rmSync(join(dest,'api-studio.project.json'),{recursive:true});writeFileSync(join(dest,'api-studio.project.json'),'x'.repeat(10*1024*1024+1));
   await pickFolder(d.getByRole('button',{name:'Open project folder'}),dest);await expect(d.getByRole('alert')).toContainText('Could not open a valid project');
 });
 await check('E04-E08-success','Official CLI and native GUI agree on GUI-authored project in Actions',async()=>{
   const r=cli(project,'success',0);expect(r).toMatchObject({passed:4,failed:0,skipped:0,cancelled:0});const d=await prepare(project);await expect(await run(d)).toContainText('4 Passed',{timeout:30000});
 });
 await check('E05-E08-failure','Same assertion failure yields one failed and three skipped in GUI and CLI (exit 1)',async()=>{
   const p=structuredClone(project);p.scenarios[0].steps[0].assertions[0].expected=418;expect(cli(p,'failure',1)).toMatchObject({failed:1,skipped:3});
   const d=await prepare(p),area=await run(d);await expect(area).toContainText('1 Failed',{timeout:30000});await expect(area).toContainText('3 Skipped');
 });
 await check('E06','Missing external secret rejected by both CLI and GUI with zero real requests',async()=>{
   const p=structuredClone(project);p.environments[0].variables=[{id:'qa-required',enabled:true,key:'required',source:'env',env:'API_STUDIO_QA_REQUIRED'}];
   const gate=fixture+'/qa/native-scenario-gate';p.collections[0].requests.find(r=>r.id==='login').url=fixture+'/scenario/login?nativeGate=1';await fetch(gate+'?action=hold',{method:'POST'});
   try{cli(p,'missing-secret',2);const d=await prepare(p);await d.getByRole('button',{name:'Run portable scenario'}).click();await expect(d.getByRole('alert')).toContainText('Project run could not start');expect((await(await fetch(gate)).json()).hits).toBe(0);}
   finally{await fetch(gate+'?action=release',{method:'POST'});}
 });
 await check('E07-timeout','Same slow first request times out with one failure and three skipped in both GUI and CLI',async()=>{
   const p=structuredClone(project);p.collections[0].requests.find(r=>r.id==='login').url=fixture+'/delay?ms=35000';expect(cli(p,'timeout',1)).toMatchObject({failed:1,skipped:3});
   const d=await prepare(p),area=await run(d);await expect(area).toContainText('1 Failed',{timeout:40000});await expect(area).toContainText('3 Skipped');
 });
 await check('H12-GUI-cancel','Native GUI cancellation after confirmed real HTTP arrival skips remaining steps',async()=>{
   const p=structuredClone(project);p.collections[0].requests.find(r=>r.id==='login').url=fixture+'/scenario/login?nativeGate=1';const gate=fixture+'/qa/native-scenario-gate';await fetch(gate+'?action=hold',{method:'POST'});
   try{const d=await prepare(p),area=await run(d);await expect.poll(async()=>(await(await fetch(gate)).json()).hits,{timeout:10000}).toBe(1);await d.getByRole('button',{name:'Cancel project run'}).click();await expect(area).toContainText('1 Cancelled',{timeout:15000});await expect(area).toContainText('3 Skipped');}
   finally{await fetch(gate+'?action=release',{method:'POST'});}
 });
 await check('S07-template-report','Native GUI-generated project and packaged CLI report exclude private history and runtime token',async()=>{
   expect(project).not.toHaveProperty('history');expect(JSON.stringify(project)).not.toContain('qa-private-fake-token');const f=join(root,'success','cli-report.json');expect(existsSync(f)).toBe(true);expect(readFileSync(f,'utf8')).not.toContain('qa-private-fake-token');
 });
 report('G04','PARTIAL','Persian response rendering is asserted by G09; translated UI and RTL control not established.');
 report('E07-CLI-cancel','NOT TESTED','Hosted PTY Ctrl+C not simulated; prior local RC3 PTY evidence exists.');
 report('D04','NOT TESTED','Exact mid-write interruption needs a separately controlled native fault adapter; baseline verifies committed recovery and protection-transition faults.');
}
try{await main();}
catch(e){report('HARNESS','FAIL',String(e.message).slice(0,1200));}
finally{await stop();mock.kill();rmSync(userDataDir,{recursive:true,force:true});}
if(results.some(r=>r.status==='FAIL'))process.exitCode=1;
