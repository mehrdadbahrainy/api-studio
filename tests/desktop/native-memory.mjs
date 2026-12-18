import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {mkdir,writeFile} from 'node:fs/promises';
import {expect} from '@playwright/test';
import {collectWithRetry,validateNativeProcesses,COLLECTOR_TIMEOUT_MS} from './native-process-collector.mjs';
import {collectRendererSample,collectConnectedNodes,collectDetachedNodeSummary,growthWindows} from '../memory/renderer-metrics.mjs';

const exec=promisify(execFile);
// Enumerate only the installed application's process tree. Never log command
// lines, profile paths or unrelated system processes. Private bytes and working
// set are different measurements; summing working sets can double-count pages.
export async function collectNativeProcesses(rootPid){
 if(process.platform!=='win32'||!Number.isInteger(rootPid)||rootPid<=0)throw Error('Native Windows PID required');
 const script=`
 $ErrorActionPreference='Stop'
 $all=@(Get-CimInstance Win32_Process -Property ProcessId,ParentProcessId,Name,CommandLine,CreationDate -OperationTimeoutSec 35)
 $root=[int]$env:QA_ROOT_PID
 $byId=@{}
 foreach($p in $all){
   $id=[int]$p.ProcessId
   if($byId.ContainsKey($id)){throw 'Duplicate process identity'}
   $byId[$id]=$p
 }
 if(!$byId.ContainsKey($root)){throw 'Owned process exited during collection'}
 $ids=[System.Collections.Generic.HashSet[int]]::new()
 [void]$ids.Add($root)
 do {
   $changed=$false
   foreach($p in $all){
     if(!$ids.Contains([int]$p.ParentProcessId) -or $ids.Contains([int]$p.ProcessId)){continue}
     $parent=$byId[[int]$p.ParentProcessId]
     if($null -eq $parent -or $null -eq $parent.CreationDate -or $null -eq $p.CreationDate){throw 'Missing process creation identity'}
     # A recorded parent PID can be reused after the original parent exits.
     # An older child cannot belong to this newer process instance.
     if($parent.CreationDate.ToUniversalTime() -gt $p.CreationDate.ToUniversalTime()){continue}
     if($ids.Add([int]$p.ProcessId)){$changed=$true}
   }
 } while($changed)
 $result=@(foreach($p in $all){
   if(!$ids.Contains([int]$p.ProcessId)){continue}
   $live=Get-Process -Id $p.ProcessId -ErrorAction SilentlyContinue
   if($null -eq $live){throw 'Owned process exited during collection'}
   $started=$live.StartTime.ToUniversalTime()
   $created=$p.CreationDate.ToUniversalTime()
   if([Math]::Abs(($started-$created).TotalMilliseconds) -gt 1000){throw 'Process identity changed during collection'}
   $kind='other'
   if($p.ProcessId -eq $root){$kind='host'}
   elseif($p.Name -ieq 'msedgewebview2.exe'){
     $kind='webview-browser'
     if($p.CommandLine -match '(?:^|\\s)--type=([^\\s"]+)'){
       $t=$Matches[1]
       if($t -in @('renderer','gpu-process','utility','crashpad-handler')){$kind='webview-'+$t}
       else{$kind='webview-other'}
     }
   }
   [pscustomobject]@{pid=[int]$p.ProcessId;parentPid=[int]$p.ParentProcessId;kind=$kind;startedAtUnixMs=([DateTimeOffset]$started).ToUnixTimeMilliseconds();privateBytes=[long]$live.PrivateMemorySize64;workingSetBytes=[long]$live.WorkingSet64;handles=[int]$live.HandleCount;threads=[int]$live.Threads.Count}
 })
 ConvertTo-Json -InputObject $result -Depth 3 -Compress
 `;
 const {value:processes,attempts}=await collectWithRetry(async()=>{
  const {stdout}=await exec('powershell.exe',['-NoProfile','-NonInteractive','-Command',script],{env:{...process.env,QA_ROOT_PID:String(rootPid)},windowsHide:true,timeout:COLLECTOR_TIMEOUT_MS,maxBuffer:1024*1024});
  return validateNativeProcesses(JSON.parse(stdout),rootPid);
 },{onAttempt:record=>console.log('NATIVE_COLLECTOR '+JSON.stringify(record))});
 const aggregate=items=>({count:items.length,privateBytes:items.reduce((n,p)=>n+p.privateBytes,0),workingSetBytes:items.reduce((n,p)=>n+p.workingSetBytes,0),handles:items.reduce((n,p)=>n+p.handles,0),threads:items.reduce((n,p)=>n+p.threads,0)});
 return {processes,collector:{attempts},host:aggregate(processes.filter(p=>p.kind==='host')),webview:aggregate(processes.filter(p=>p.kind.startsWith('webview-'))),renderer:aggregate(processes.filter(p=>p.kind==='webview-renderer')),total:aggregate(processes)};
}
async function tabCycle(page,mode,i,baselineTabs){
 await page.getByRole('button',{name:'Open new request tab'}).click();
 const field=page.getByRole('textbox',{name:'Request name'});
 const name=mode==='none'?'Untitled request':'Native memory '+i;
 if(mode==='keyboard'){
   await field.focus();await field.press('ControlOrMeta+a');await field.pressSequentially(name);
 }else if(mode==='input')await field.evaluate((el,v)=>{el.value=v;el.dispatchEvent(new Event('input',{bubbles:true}));},name);
 await expect(field).toHaveValue(name);
 const close=page.getByRole('button',{name:'Close tab '+name,exact:true});
 await expect(close.locator('use')).toHaveAttribute('href','#api-studio-icon-x');
 await close.click();
 await page.getByRole('button',{name:'Discard changes'}).click();
 await expect(page.getByRole('tablist',{name:'Open requests'}).getByRole('tab')).toHaveCount(baselineTabs);
}
async function timing(page){
 return page.evaluate(()=>{
  const entries=performance.getEntriesByType('resource').filter(e=>{try{return new URL(e.name).pathname.endsWith('/assets/lucide.svg');}catch{return false;}});
  return {entries:entries.length,transferBytes:entries.reduce((n,e)=>n+e.transferSize,0),timingEncodedBytes:entries.reduce((n,e)=>n+e.encodedBodySize,0)};
 });
}
export async function nativeMemoryAcceptance(page,rootPid){
 if(process.env.GITHUB_ACTIONS!=='true'||process.env.API_STUDIO_DISPOSABLE_RUNNER!=='1')throw Error('Disposable native CI only');
 const session=await page.context().newCDPSession(page);
 const count=100,reports=[];
 await expect(page.locator('#api-studio-icon-sprite')).toHaveCount(1);
 await expect(page.getByRole('button',{name:'Open new request tab'}).locator('use')).toHaveAttribute('href','#api-studio-icon-plus');
 const tabs=page.getByRole('tablist',{name:'Open requests'}).getByRole('tab');
 const baselineTabs=await tabs.count();
 if(baselineTabs!==1)throw Error('Native memory requires fresh one-tab workspace');
 let networkEvents=0,cacheEvents=0,finished=0,failed=0,encodedBytes=0;
 const tracked=new Set(),cache=new Set();
 const onRequest=e=>{try{if(new URL(e.request.url).pathname.endsWith('/assets/lucide.svg')){networkEvents++;tracked.add(e.requestId);}}catch{}};
 const markCache=id=>{if(tracked.has(id)&&!cache.has(id)){cache.add(id);cacheEvents++;}};
 const onCache=e=>markCache(e.requestId);
 const onResponse=e=>{if(e.response.fromDiskCache||e.response.fromPrefetchCache||e.response.fromServiceWorker)markCache(e.requestId);};
 const onFinished=e=>{if(tracked.delete(e.requestId)){finished++;encodedBytes+=e.encodedDataLength;cache.delete(e.requestId);}};
 const onFailed=e=>{if(tracked.delete(e.requestId)){failed++;cache.delete(e.requestId);}};
 const handlers=[['Network.requestWillBeSent',onRequest],['Network.requestServedFromCache',onCache],['Network.responseReceived',onResponse],['Network.loadingFinished',onFinished],['Network.loadingFailed',onFailed]];
 for(const [name,handler] of handlers)session.on(name,handler);
 try{
  await session.send('Network.enable');
  const version=await session.send('Browser.getVersion');
  // One application process, sequential workloads; not independent fresh profiles.
  // This measures real accumulated desktop behaviour, not a Linux browser proxy.
  for(const mode of ['none','keyboard','input']){
   for(let i=0;i<10;i++)await tabCycle(page,mode,'warm-'+i,baselineTabs);
   await page.evaluate(()=>{performance.setResourceTimingBufferSize(2000);performance.clearResourceTimings();});
   const samples=[];
   async function sample(cycle){
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    const renderer=await collectRendererSample(session,'cycle-'+cycle);
    const connectedNodes=await collectConnectedNodes(page);
    const native=await collectNativeProcesses(rootPid);
    return {cycle,renderer:{...renderer,connectedNodes},native,svg:{networkEvents,cacheEvents,finished,failed,cdpEncodedBytes:encodedBytes,...await timing(page)}};
   }
   samples.push(await sample(0));
   for(let i=1;i<=count;i++){await tabCycle(page,mode,i,baselineTabs);if(i%25===0)samples.push(await sample(i));}
   expect(samples).toHaveLength(5);
   const report={schemaVersion:1,mode,count,completed:count,platform:process.platform,runtime:version.product,samples,detached:await collectDetachedNodeSummary(session),growth:{heap:growthWindows(samples.map(s=>({cycle:s.cycle,value:s.renderer.heapUsedBytes})),'value'),hostPrivate:growthWindows(samples.map(s=>({cycle:s.cycle,value:s.native.host.privateBytes})),'value'),webviewPrivate:growthWindows(samples.map(s=>({cycle:s.cycle,value:s.native.webview.privateBytes})),'value')}};
   reports.push(report);
   await mkdir('test-results/native-memory',{recursive:true});
   await writeFile('test-results/native-memory/'+mode+'.json',JSON.stringify(report,null,2)+'\\n');
   console.log('NATIVE_MEMORY '+JSON.stringify(report));
   expect(samples.at(-1).svg.networkEvents-samples[0].svg.networkEvents).toBe(0);
   expect(samples.at(-1).svg.entries).toBe(0);
  }
  expect(reports).toHaveLength(3);
  expect(networkEvents).toBe(0);
  expect(await page.locator('use[href*="assets/lucide.svg#"]').count()).toBe(0);
  const invalid=await page.locator('svg.ui-icon use').evaluateAll(uses=>uses.filter(u=>{const h=u.getAttribute('href');return !h?.startsWith('#api-studio-icon-')||document.getElementById(h.slice(1))?.localName!=='symbol';}).length);
  expect(invalid).toBe(0);
  console.log('PASS: native desktop memory diagnostics completed 300 measured tab cycles');
 }finally{
  await session.send('Network.disable').catch(()=>{});
  for(const [name,handler] of handlers)session.off(name,handler);
  await session.detach().catch(()=>{});
 }
}
