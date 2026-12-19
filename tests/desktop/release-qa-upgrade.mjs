// QA-only, old published binary -> new published binary on one disposable runner.
import {chromium,expect} from '@playwright/test';
import {spawn,execFileSync} from 'node:child_process';
import {mkdirSync,writeFileSync,readFileSync} from 'node:fs';
import {resolve,dirname,join} from 'node:path';
const executable=process.env.API_STUDIO_EXE;
if(!executable||process.env.GITHUB_ACTIONS!=='true'||process.env.API_STUDIO_DISPOSABLE_RUNNER!=='1')throw Error('Disposable CI only');
const root=resolve('test-results/upgrade-v040');mkdirSync(root,{recursive:true});
const userDataDir=join(process.env.RUNNER_TEMP,'api-studio-upgrade-webview');mkdirSync(userDataDir,{recursive:true});
const delay=ms=>new Promise(r=>setTimeout(r,ms));
let spawned=null,browser=null;
const savedName='QA v031 upgrade sentinel',savedUrl='http://127.0.0.1:4311/upgrade-sentinel';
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


async function closeWindow(){
 const child=spawned;const exit=new Promise(ok=>child.once('exit',ok));
 try{
  const result=execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-Command','(Get-Process -Id '+child.pid+').CloseMainWindow()'],{encoding:'utf8',timeout:8000});
  if(!/true/i.test(result))return false;
  await Promise.race([exit,delay(12000)]);
  if(child.exitCode===null&&child.signalCode===null)return false;
  spawned=null;browser=null;return true;
 }catch{return false;}
}
async function verify(page){
 await page.getByRole('tab',{name:'Collections',exact:true}).click();
 const saved=page.locator('.request-nav').filter({hasText:savedName});await expect(saved).toBeVisible({timeout:30000});await saved.click();
 await expect(page.getByRole('textbox',{name:'Request URL'})).toHaveValue(savedUrl);
 const raw=await page.evaluate(()=>window.__TAURI_INTERNALS__.invoke('read_protected_workspace'));
 if(!raw)throw Error('Protected data not available');
 const data=JSON.parse(raw),entry=data.collections.flatMap(c=>c.requests).find(r=>r.name===savedName);
 if(!entry||entry.url!==savedUrl)throw Error('Protected workspace sentinel missing or changed');
 return {id:entry.id,name:entry.name,url:entry.url};
}
async function main(){
 let page=await start(19321);await expect(page.locator('.vault-backdrop')).toBeHidden({timeout:30000});
 if(process.env.QA_UPGRADE_PHASE==='old'){
  await page.getByRole('textbox',{name:'Request name'}).fill(savedName);
  await page.getByRole('textbox',{name:'Request URL'}).fill(savedUrl);
  await page.getByRole('button',{name:/Save request/}).click();await expect(page.locator('.toast')).toContainText('Request saved');
  const graceful=await closeWindow();if(!graceful)await stop();
  page=await start(19321);await expect(page.locator('.vault-backdrop')).toBeHidden({timeout:30000});
  const data=await verify(page);
  writeFileSync(join(root,'old-sentinel.json'),JSON.stringify(data,null,2));
  writeFileSync(join(root,'close-result.json'),JSON.stringify({id:'D02',status:graceful?'PASS':'BLOCKED',detail:graceful?'Actual old native window closed immediately after save and restarted with saved data.':'Native CloseMainWindow unavailable; force-stop instead, preservation verified.'},null,2));
  await page.screenshot({path:join(root,'v031-before.png')});
 }else if(process.env.QA_UPGRADE_PHASE==='new'){
  const before=JSON.parse(readFileSync(join(root,'old-sentinel.json'),'utf8'));
  const after=await verify(page);expect(after).toEqual(before);
  await page.getByRole('button',{name:'Help and About'}).click();await expect(page.getByRole('dialog',{name:'API Studio'})).toContainText('0.4.0');await page.screenshot({path:join(root,'v040-about.png')});
  await page.getByRole('button',{name:'Close Help and About'}).click();
  await page.screenshot({path:join(root,'v040-after.png')});
  const graceful=await closeWindow();if(!graceful)await stop();
  page=await start(19321);await expect(page.locator('.vault-backdrop')).toBeHidden({timeout:30000});expect(await verify(page)).toEqual(before);
  writeFileSync(join(root,'D09-RESULT.json'),JSON.stringify({id:'D09',status:'PASS',detail:'Actual v0.3.1 installed workspace preserved after in-place official v0.4.0 upgrade and restart; synthetic saved request id/name/url identical.',nativeGracefulClose:graceful},null,2));
  console.log('PASS D09 actual installed v0.3.1 to official v0.4.0 protected workspace upgrade and restart');
 }else throw Error('Unexpected phase');
}
try{await main();}catch(e){writeFileSync(join(root,process.env.QA_UPGRADE_PHASE+'-failure.json'),JSON.stringify({status:'FAIL',detail:String(e.message).slice(0,2000)},null,2));throw e;}finally{await stop();}
