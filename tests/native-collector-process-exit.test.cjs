const {test}=require('node:test');
const assert=require('node:assert/strict');
const load=()=>import('./desktop/native-process-collector.mjs');
const exited=()=>Object.assign(new Error('PowerShell failed'),{code:1,stderr:'Owned process exited during collection\r\n    + FullyQualifiedErrorId : Owned process exited during collection\r\n'});
test('collector retries the complete snapshot after a specific process exit',async()=>{
 const {collectWithRetry,validateNativeProcesses}=await load();
 const records=[];let calls=0;
 const host={pid:10,parentPid:1,kind:'host',startedAtUnixMs:1,privateBytes:1,workingSetBytes:1,handles:1,threads:1};
 const renderer={...host,pid:11,parentPid:10,kind:'webview-renderer',startedAtUnixMs:2};
 const result=await collectWithRetry(async()=>{if(++calls===1)throw exited();return validateNativeProcesses([host,renderer],10);},{onAttempt:r=>records.push(r.status)});
 assert.equal(calls,2);assert.deepEqual(records,['process-exited','success']);assert.equal(result.value.length,2);
});
test('collector fails after the bounded process exit retry',async()=>{
 const {collectWithRetry}=await load();let calls=0;
 await assert.rejects(collectWithRetry(async()=>{calls++;throw exited();}),/process-exited at attempt 2/);assert.equal(calls,2);
});
test('collector does not retry unknown or superficially similar errors',async()=>{
 const {collectWithRetry,isCollectorProcessExit}=await load();
 for(const error of [Object.assign(new Error('unknown'),{code:1,stderr:'Owned process exited during collection'}),Object.assign(exited(),{code:2}),Object.assign(exited(),{stderr:'FullyQualifiedErrorId : Other error'})]){
  assert.equal(isCollectorProcessExit(error),false);let calls=0;
  await assert.rejects(collectWithRetry(async()=>{calls++;throw error;}),/error at attempt 1/);assert.equal(calls,1);
 }
});
test('retry cannot accept an incomplete process tree',async()=>{
 const {collectWithRetry,validateNativeProcesses}=await load();let calls=0;
 await assert.rejects(collectWithRetry(async()=>{if(++calls===1)throw exited();return validateNativeProcesses([],10);}),/error at attempt 2/);assert.equal(calls,2);
});
