// Dedicated diagnostic, separate from ordinary CLI unit tests. Run with
// node --expose-gc after npm run build:cli. Synthetic loopback HTTP only.
import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {mkdir,writeFile,mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {spawn} from 'node:child_process';
import assert from 'node:assert/strict';
import {performance} from 'node:perf_hooks';
import {writePerformance} from '../performance/report.mjs';
const require=createRequire(import.meta.url);
const {parseProject,projectRuntime}=require('../../.cli-dist/project-format.js');
const {runScenario}=require('../../.cli-dist/scenario-runner.js');
const {executeHeadlessRequest}=require('../../.cli-dist/headless-http.js');
const {redactedScenarioReport}=require('../../.cli-dist/scenario-report.js');
const {junitScenarioReport}=require('../../.cli-dist/junit-report.js');
if(typeof global.gc!=='function')throw Error('Run with --expose-gc');
const token='synthetic-memory-token';
const large=JSON.stringify({value:'x'.repeat(600000),ok:true});
let hits=0,active=0,peakActive=0,held=null;
const server=createServer((req,res)=>{
 hits++;active++;peakActive=Math.max(peakActive,active);
 res.once('close',()=>active--);
 res.setHeader('content-type','application/json');
 if(req.url==='/login')return res.end(JSON.stringify({token}));
 if(req.url==='/large'&&req.headers.authorization==='Bearer '+token)return res.end(large);
 if(req.url==='/hold'){held?.();return;}
 res.statusCode=401;res.end('{}');
});
await new Promise((ok,fail)=>{server.once('error',fail);server.listen(0,'127.0.0.1',ok);});
const dir=await mkdtemp(join(tmpdir(),'api-studio-cli-memory-'));
const base='http://127.0.0.1:'+server.address().port;
const request=(id,url,authMode='none')=>({id,name:id,method:'GET',url:base+url,params:[],headers:[],bodyMode:'none',body:'',formData:[],authMode,bearerToken:authMode==='bearer'?'{{token}}':'',basicUsername:'',basicPassword:''});
const step=(id,requestId,assertions,extractions=[])=>({id,requestId,assertions,extractions});
const status=expected=>({kind:'status-equals',expected});
const login=()=>step('login','login',[status(200)],[{source:'json',path:'$.token',variable:'token',secret:true}]);
const project={format:'api-studio-project',version:1,folders:[],collections:[{id:'c',name:'Memory fixture',requests:[request('login','/login'),request('large','/large','bearer'),request('hold','/hold')]}],environments:[{id:'local',name:'Local',variables:[]}],scenarios:[
 {id:'success',name:'Success',stopOnFailure:true,steps:[login(),...Array.from({length:5},(_,i)=>step('large-'+i,'large',[status(200),{kind:'json-equals',path:'$.ok',expected:true}]))]},
 {id:'failure',name:'Failure',stopOnFailure:true,steps:[step('bad','login',[status(201)]),step('skip','large',[status(200)])]},
 {id:'cancel',name:'Cancel',stopOnFailure:true,steps:[step('hold','hold',[status(200)]),step('skip','login',[status(200)])]}
]};
const raw=JSON.stringify(project),file=join(dir,'project.json');
await writeFile(file,raw);
const results=[];
const timings={engineSuccess:[],engineFailure:[],engineCancel:[],processSuccess:[],processValidate:[]};
function verify(mode,r){const expected={success:[6,0,0,0],failure:[0,1,1,0],cancel:[0,0,1,1]}[mode];assert.deepEqual([r.passed,r.failed,r.skipped,r.cancelled],expected);}
async function cycle(mode){
 const parsed=parseProject(raw),workspace=projectRuntime(parsed,'local',()=>undefined);
 const definition=parsed.scenarios.find(s=>s.id===mode),controller=new AbortController();
 const before=hits;
 let timer;
 if(mode==='cancel'){held=()=>controller.abort();timer=setTimeout(()=>controller.abort(),5000);}
 try{
  const result=await runScenario(definition,workspace,executeHeadlessRequest,{signal:controller.signal,timeoutMs:10000});
  verify(mode,result);
  assert.equal(hits-before,mode==='success'?6:1);
  const json=JSON.stringify(redactedScenarioReport(result)),xml=junitScenarioReport(result);
  assert.ok(!json.includes(token)&&!xml.includes(token)&&!json.includes(large));
 }finally{held=null;clearTimeout(timer);}
}
async function settle(){
 // Allow transport close callbacks to finish; never force-close sockets to
 // manufacture a passing resource count.
 const deadline=Date.now()+10000;
 while(active&&Date.now()<deadline)await new Promise(r=>setTimeout(r,10));
 assert.equal(active,0);
 global.gc();global.gc();
 await new Promise(r=>setImmediate(r));
 return {...process.memoryUsage(),activeResources:process.getActiveResourcesInfo().reduce((a,k)=>(a[k]=(a[k]??0)+1,a),{})};
}
async function save(name,value){
 await mkdir('test-results/cli-memory',{recursive:true});
 await writeFile('test-results/cli-memory/'+name+'.json',JSON.stringify(value,null,2)+'\n');
 console.log('CLI_MEMORY '+JSON.stringify(value));
}
try{
 for(const mode of ['success','failure','cancel']){
  const samples=[];let completed=0;
  try{
   for(let i=0;i<5;i++)await cycle(mode);
   samples.push({cycle:0,...await settle()});
   for(let i=1;i<=100;i++){const start=performance.now();await cycle(mode);timings['engine'+mode[0].toUpperCase()+mode.slice(1)].push(performance.now()-start);completed=i;if(i%25===0)samples.push({cycle:i,...await settle()});}
   assert.equal(samples.length,5);
  }finally{
   const report={schemaVersion:1,kind:'shared-engine',mode,completed,samples,peakActive,node:process.version,platform:process.platform};
   results.push(report);await save('engine-'+mode,report);
  }
 }
 // The actual CLI is one-shot. Observe its own peak RSS using Linux /proc;
 // a separate parent process is not a proxy for CLI memory.
 const cli=resolve('cli/api-studio.cjs');
 const runs=[];
 for(let i=0;i<20;i++){
  const json=join(dir,'run-'+i+'.json'),xml=join(dir,'run-'+i+'.xml');
  const processStarted=performance.now();
  const child=spawn(process.execPath,[cli,'run',file,'--scenario','success','--env','local','--json',json,'--junit',xml],{stdio:['ignore','pipe','pipe']});
  let peakRssBytes=0,peakHwmBytes=0,observations=0,stdout='',stderr='',done=false;
  child.stdout.on('data',d=>stdout+=d);child.stderr.on('data',d=>stderr+=d);
  const completion=new Promise((ok,fail)=>{child.once('error',fail);child.once('close',(code,signal)=>{done=true;ok({code,signal});});});
  const guard=setTimeout(()=>child.kill('SIGKILL'),30000);
  try{
   while(!done){
    try{
     const status=await readFile('/proc/'+child.pid+'/status','utf8');
     const rss=Number(status.match(/^VmRSS:\s+(\d+) kB/m)?.[1]??0)*1024;
     const hwm=Number(status.match(/^VmHWM:\s+(\d+) kB/m)?.[1]??0)*1024;
     if(rss>0){observations++;peakRssBytes=Math.max(peakRssBytes,rss);peakHwmBytes=Math.max(peakHwmBytes,hwm);}
    }catch(error){if(error.code!=='ENOENT'&&error.code!=='ESRCH')throw error;}
    await new Promise(r=>setTimeout(r,5));
   }
   const exit=await completion;timings.processSuccess.push(performance.now()-processStarted);assert.deepEqual(exit,{code:0,signal:null});assert.ok(observations>0);
   const report=await readFile(json,'utf8'),junit=await readFile(xml,'utf8');
   verify('success',JSON.parse(report));assert.ok(![stdout,stderr,report,junit].some(s=>s.includes(token)));
   runs.push({run:i+1,peakRssBytes,peakHwmBytes,observations,exitCode:exit.code});
  }finally{clearTimeout(guard);if(!done)child.kill('SIGKILL');}
 }
 for(let i=0;i<23;i++){
  const before=hits,t=performance.now();
  const child=spawn(process.execPath,[cli,'validate',file],{stdio:'ignore'});
  const guard=setTimeout(()=>child.kill('SIGKILL'),30000);
  try{const code=await new Promise((ok,fail)=>{child.once('error',fail);child.once('close',ok);});assert.equal(code,0);assert.equal(hits,before);if(i>=3)timings.processValidate.push(performance.now()-t);}finally{clearTimeout(guard);}
 }
 await writePerformance('cli-latency',timings,{clock:'Node monotonic wall time, engine includes parsing, network, assertions and report serialization; process success includes spawn, polling and exit, validate includes spawn and exit'});
 await save('cli-process',{schemaVersion:1,kind:'actual-cli',completed:runs.length,runs,node:process.version,platform:process.platform});
}finally{
 server.closeAllConnections();await new Promise(ok=>server.close(ok));await rm(dir,{recursive:true,force:true});
}
