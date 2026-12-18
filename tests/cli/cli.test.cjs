const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createServer}=require('node:http');
const {mkdtemp,writeFile,readFile,rm}=require('node:fs/promises');
const {tmpdir}=require('node:os');
const {join,resolve}=require('node:path');
const {spawn}=require('node:child_process');
const cli=resolve('cli/api-studio.cjs');
const secret='synthetic-private-value';
async function fixture(t) {
  const calls=[];
  const server=createServer((req,res)=>{
    calls.push({url:req.url,method:req.method,auth:req.headers.authorization});
    res.setHeader('content-type','application/json');
    if(req.url==='/login' && req.headers.authorization==='Bearer '+secret) return res.end('{"token":"captured-private-token"}');
    if(req.url==='/orders' && req.method==='POST' && req.headers.authorization==='Bearer captured-private-token') {res.statusCode=201;return res.end('{"id":42}');}
    if(req.url==='/orders/42' && req.headers.authorization==='Bearer captured-private-token') return res.end('{"state":"ok"}');
    if(req.url==='/redirect'){res.statusCode=302;res.setHeader('location','/leak');return res.end();}
    if(req.url==='/slow'){res.write('{"x":');const timer=setTimeout(()=>res.end('1}'),8000);res.on('close',()=>clearTimeout(timer));return;}
    if(req.url==='/large'){res.write('x'.repeat(5*1024*1024));return res.end('x');}
    res.statusCode=401;res.end('{}');
  });
  await new Promise((ok,fail)=>{server.once('error',fail);server.listen(0,'127.0.0.1',ok);});
  const dir=await mkdtemp(join(tmpdir(),'api-studio-cli-'));
  t.after(async()=>{server.closeAllConnections();await new Promise(ok=>server.close(ok));await rm(dir,{recursive:true,force:true});});
  const req=(id,method,url,bearerToken)=>({id,name:id,method,url:'{{baseUrl}}'+url,params:[],headers:[],bodyMode:'none',body:'',formData:[],authMode:'bearer',bearerToken,basicUsername:'',basicPassword:''});
  const step=(id,expected,extractions=[])=>({id:'step-'+id,requestId:id,assertions:[{kind:'status-equals',expected}],extractions});
  const project={format:'api-studio-project',version:1,folders:[],collections:[{id:'c',name:'Orders',requests:[
    req('login','POST','/login','{{initialToken}}'),req('create','POST','/orders','{{token}}'),
    req('read','GET','/orders/{{orderId}}','{{token}}'),req('patch','PATCH','/orders/{{orderId}}','{{token}}'),
    req('slow','GET','/slow','{{initialToken}}'),req('redirect','GET','/redirect','{{initialToken}}'),
    req('large','GET','/large','{{initialToken}}')
  ]}],environments:[{id:'local',name:'Local',variables:[
    {id:'base',enabled:true,key:'baseUrl',source:'public',value:'http://127.0.0.1:'+server.address().port},
    {id:'auth',enabled:true,key:'initialToken',source:'env',env:'API_STUDIO_TEST_TOKEN'}
  ]}],scenarios:[
    {id:'flow',name:'Flow',stopOnFailure:true,steps:[step('login',200,[{source:'json',path:'$.token',variable:'token',secret:true}]),step('create',201,[{source:'json',path:'$.id',variable:'orderId'}]),step('read',200),step('patch',200)]},
    {id:'fail',name:'Fail',stopOnFailure:true,steps:[step('login',201),step('create',201)]},
    {id:'slow',name:'Slow',stopOnFailure:true,steps:[step('slow',200)]},
    {id:'redirect',name:'Redirect',stopOnFailure:true,steps:[step('redirect',302)]},
    {id:'large',name:'Large',stopOnFailure:true,steps:[{...step('large',200),assertions:[{kind:'json-exists',path:'$.x'}]}]}
  ]};
  const file=join(dir,'project.json');await writeFile(file,JSON.stringify(project));
  const run=(args,withSecret=true,signalOnRequest=false)=>new Promise((ok,fail)=>{
    const env={...process.env};delete env.API_STUDIO_TEST_TOKEN;
    if(withSecret)env.API_STUDIO_TEST_TOKEN=secret;
    const windowsInterrupt=signalOnRequest && process.platform==='win32';
    // libuv detached Windows children have no console. Allocate one explicitly,
    // start Node inside it, then detach the launcher before broadcasting Ctrl+C.
    const launcher = `
Add-Type @'
using System;
using System.Runtime.InteropServices;
public static class TestConsole {
 [DllImport("kernel32.dll", SetLastError=true)] public static extern bool FreeConsole();
 [DllImport("kernel32.dll", SetLastError=true)] public static extern bool AllocConsole();
}
'@
[void][TestConsole]::FreeConsole()
if (-not [TestConsole]::AllocConsole()) { exit 21 }
$info = New-Object System.Diagnostics.ProcessStartInfo
$info.FileName = $env:API_STUDIO_TEST_NODE
$info.Arguments = $env:API_STUDIO_TEST_ARGS
$info.UseShellExecute = $false
$info.RedirectStandardOutput = $true
$info.RedirectStandardError = $true
$p = [System.Diagnostics.Process]::Start($info)
[void][TestConsole]::FreeConsole()
[Console]::Out.WriteLine("CLI_PID=" + $p.Id)
$outTask = $p.StandardOutput.ReadToEndAsync()
$errTask = $p.StandardError.ReadToEndAsync()
$p.WaitForExit()
[Console]::Out.Write($outTask.GetAwaiter().GetResult())
[Console]::Error.Write($errTask.GetAwaiter().GetResult())
exit $p.ExitCode
`;
    const quote = a => '"' + a.replace(/(\\*)"/g, '$1$1\\"').replace(/(\\+)$/g, '$1$1') + '"';
    if(windowsInterrupt){env.API_STUDIO_TEST_NODE=process.execPath;env.API_STUDIO_TEST_ARGS=[cli,...args].map(quote).join(' ');}
    const child=windowsInterrupt?spawn('powershell.exe',['-NoProfile','-NonInteractive','-Command',launcher],{env,windowsHide:true}):spawn(process.execPath,[cli,...args],{env});
    let out='',err='',cliPid;
    const terminate=()=>{if(windowsInterrupt && cliPid)spawn('taskkill.exe',['/PID',String(cliPid),'/T','/F'],{stdio:'ignore',windowsHide:true});child.kill();};
    child.stdout.on('data',x=>{out+=x;const match=out.match(/CLI_PID=(\d+)/);if(match)cliPid=Number(match[1]);});child.stderr.on('data',x=>err+=x);
    const timer=signalOnRequest?setInterval(()=>{if((!windowsInterrupt || cliPid) && calls.some(c=>c.url==='/slow')){clearInterval(timer);
      if(!windowsInterrupt){child.kill('SIGINT');return;}
      // A Windows process.kill(SIGINT) terminates rather than delivering Ctrl+C.
      // Attach a separate helper to the child's isolated console and broadcast there only.
      const script=`
Add-Type @'
using System;
using System.Runtime.InteropServices;
public static class ConsoleSignal {
 [DllImport("kernel32.dll", SetLastError=true)] public static extern bool FreeConsole();
 [DllImport("kernel32.dll", SetLastError=true)] public static extern bool AttachConsole(uint pid);
 [DllImport("kernel32.dll", SetLastError=true)] public static extern bool SetConsoleCtrlHandler(IntPtr handler, bool ignore);
 [DllImport("kernel32.dll", SetLastError=true)] public static extern bool GenerateConsoleCtrlEvent(uint evt, uint group);
}
'@
[void][ConsoleSignal]::FreeConsole()
if (-not [ConsoleSignal]::AttachConsole(${cliPid})) { exit 11 }
if (-not [ConsoleSignal]::SetConsoleCtrlHandler([IntPtr]::Zero, $true)) { exit 12 }
if (-not [ConsoleSignal]::GenerateConsoleCtrlEvent(0, 0)) { exit 13 }
Start-Sleep -Milliseconds 250
[void][ConsoleSignal]::FreeConsole()
`;
      const helper=spawn('powershell.exe',['-NoProfile','-NonInteractive','-Command',script],{stdio:'ignore',windowsHide:true});
      helper.once('error',e=>{terminate();fail(e);});
      helper.once('close',code=>{if(code!==0){terminate();fail(Error('Windows Ctrl+C helper failed: '+code));}});}},20):null;
    const guard=setTimeout(()=>{child.kill();fail(Error('CLI test timeout'));},20000);
    child.once('error',fail);child.once('close',code=>{clearTimeout(guard);if(timer)clearInterval(timer);ok({code,out,err});});
  });
  const args=(scenario,...extra)=>['run',file,'--scenario',scenario,'--env','local',...extra];
  return {calls,dir,file,run,args};
}
test('validate is offline and requires no secrets',async t=>{
  const f=await fixture(t);const r=await f.run(['validate',f.file],false);
  assert.equal(r.code,0);assert.equal(f.calls.length,0);
});
test('real four-step CLI flow, JSON/JUnit and redaction',async t=>{
  const f=await fixture(t),json=join(f.dir,'result.json'),xml=join(f.dir,'result.xml');
  const r=await f.run(f.args('flow','--json',json,'--junit',xml));
  assert.equal(r.code,0,r.err);assert.deepEqual(f.calls.map(c=>c.method),['POST','POST','GET','PATCH']);
  const j=await readFile(json,'utf8'),x=await readFile(xml,'utf8');
  assert.equal(JSON.parse(j).passed,4);assert.match(x,/tests="4" failures="0" errors="0"/);
  assert.doesNotMatch(j+x+r.out+r.err,/synthetic-private|captured-private|\/orders\/42/);
});
test('missing secret and invalid arguments fail before network',async t=>{
  const f=await fixture(t);assert.equal((await f.run(f.args('flow'),false)).code,2);
  assert.equal((await f.run(f.args('missing'))).code,2);
  assert.equal((await f.run(f.args('flow','--timeout','0'))).code,2);assert.equal(f.calls.length,0);
});
test('failed assertion stops flow and emits nonzero exit and failure report',async t=>{
  const f=await fixture(t),xml=join(f.dir,'fail.xml');const r=await f.run(f.args('fail','--junit',xml));
  assert.equal(r.code,1);assert.equal(f.calls.length,1);assert.match(await readFile(xml,'utf8'),/failures="1" errors="0" skipped="1"/);
});
test('report cannot overwrite existing project file',async t=>{
  const f=await fixture(t),before=await readFile(f.file,'utf8');
  assert.equal((await f.run(f.args('flow','--json',f.file))).code,2);
  assert.equal(await readFile(f.file,'utf8'),before);assert.equal(f.calls.length,0);
});
test('timeout covers streamed body and returns failed scenario',async t=>{
  const f=await fixture(t);assert.equal((await f.run(f.args('slow','--timeout','500'))).code,1);
});
test('redirect is rejected without sending a second request',async t=>{
  const f=await fixture(t);assert.equal((await f.run(f.args('redirect'))).code,1);
  assert.deepEqual(f.calls.map(c=>c.url),['/redirect']);
});
test('oversized response is not available for JSON assertions',async t=>{
  const f=await fixture(t);assert.equal((await f.run(f.args('large'))).code,1);
});
test('SIGINT cancels actual request and writes cancellation report',async t=>{
  const f=await fixture(t),xml=join(f.dir,'cancel.xml');
  const r=await f.run(f.args('slow','--junit',xml),true,true);
  assert.equal(r.code,130);assert.match(await readFile(xml,'utf8'),/errors="1"/);
});
