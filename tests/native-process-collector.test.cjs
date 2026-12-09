const {test}=require('node:test');
const assert=require('node:assert/strict');
const load=()=>import('./desktop/native-process-collector.mjs');
const timeout=()=>Object.assign(new Error('timeout'),{killed:true,signal:'SIGTERM',code:null});
test('native collector retries only a terminated timeout and records both attempts',async()=>{
 const {collectWithRetry}=await load();let calls=0,t=0;const observed=[];
 const result=await collectWithRetry(async()=>{calls++;if(calls===1)throw timeout();return ['valid'];},{now:()=>++t,onAttempt:x=>observed.push(x)});
 assert.equal(calls,2);assert.deepEqual(result.value,['valid']);assert.deepEqual(observed.map(x=>x.status),['timeout','success']);assert.deepEqual(result.attempts,observed);
});
test('native collector remains failed after two timeouts',async()=>{
 const {collectWithRetry}=await load();let calls=0;
 await assert.rejects(collectWithRetry(async()=>{calls++;throw timeout();}),/timeout at attempt 2/);assert.equal(calls,2);
});
test('native collector never retries invalid data or non-timeout process failures',async()=>{
 const {collectWithRetry}=await load();for(const e of [new SyntaxError('invalid JSON'),Object.assign(new Error('failed'),{code:1}),Object.assign(new Error('killed'),{killed:true,signal:'SIGKILL',code:null})]){
  let calls=0;await assert.rejects(collectWithRetry(async()=>{calls++;throw e;}),/error at attempt 1/);assert.equal(calls,1);
 }
});
const row=(pid,parentPid,kind,startedAtUnixMs)=>({pid,parentPid,kind,startedAtUnixMs,privateBytes:1024,workingSetBytes:2048,handles:3,threads:2});
test('native process validation rejects missing renderer, duplicate PID, reused ancestor and invalid numbers',async()=>{
 const {validateNativeProcesses}=await load();const host=row(1,99,'host',1000),browser=row(2,1,'webview-browser',2000),renderer=row(3,2,'webview-renderer',3000);
 assert.deepEqual(validateNativeProcesses([host,browser,renderer],1),[host,browser,renderer]);
 for(const rows of [[host,browser],[host,browser,renderer,renderer],[host,{...browser,startedAtUnixMs:4000},renderer],[host,browser,{...renderer,parentPid:99}],[host,browser,{...renderer,privateBytes:NaN}],[host,browser,{...renderer,parentPid:3}],[host,browser,{...renderer,startedAtUnixMs:0}]])assert.throws(()=>validateNativeProcesses(rows,1));
});
