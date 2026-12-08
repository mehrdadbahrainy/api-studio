const {test}=require('node:test');
const assert=require('node:assert/strict');
const {downloadText,downloadJson,DOWNLOAD_RELEASE_DELAY_MS,exportFile,jsonPayload,ExportPreparationError,DownloadDispatchError}=require('../.test-dist/download.js');
function fake(){
 const blobs=[],dispatches=[],revoked=[],tasks=[];
 const port={
  createUrl(blob){blobs.push(blob);return 'blob:'+blobs.length;},
  revokeUrl(url){revoked.push(url);},
  dispatch(url,name){dispatches.push([url,name]);},
  defer(fn,ms){tasks.push({fn,ms});}
 };
 return {port,blobs,dispatches,revoked,tasks};
}
test('exact source and MIME are preserved, release is delayed and idempotent',async()=>{
 const f=fake();const text='{"text":"سلام"}\n';
 downloadText(text,'response.json','application/json',f.port);
 assert.equal(await f.blobs[0].text(),text);assert.equal(f.blobs[0].type,'application/json');
 assert.deepEqual(f.dispatches,[['blob:1','response.json']]);assert.deepEqual(f.revoked,[]);
 assert.equal(f.tasks[0].ms,DOWNLOAD_RELEASE_DELAY_MS);
 f.tasks[0].fn();f.tasks[0].fn();assert.deepEqual(f.revoked,['blob:1']);
});
test('concurrent exports release their own URLs without disturbing other downloads',()=>{
 const f=fake();for(let i=0;i<100;i++)downloadText('data','file.txt','text/plain',f.port);
 for(const task of f.tasks.slice().reverse())task.fn();
 assert.equal(f.revoked.length,100);assert.equal(new Set(f.revoked).size,100);
});
test('dispatch failure revokes URL immediately and creates no timer',()=>{
 const f=fake();f.port.dispatch=()=>{throw Error('dispatch');};
 assert.throws(()=>downloadText('x','x','text/plain',f.port),error=>error instanceof DownloadDispatchError && error.cause.message==='dispatch');
 assert.deepEqual(f.revoked,['blob:1']);assert.equal(f.tasks.length,0);
});
test('timer scheduling failure revokes URL immediately even if callback was registered',()=>{
 const f=fake();const defer=f.port.defer;f.port.defer=(fn,ms)=>{defer(fn,ms);throw Error('timer');};
 assert.throws(()=>downloadText('x','x','text/plain',f.port),error=>error instanceof DownloadDispatchError && error.cause.message==='timer');
 f.tasks[0].fn();assert.deepEqual(f.revoked,['blob:1']);
});
test('JSON serialization failure and undefined payload allocate no object URL',()=>{
 const f=fake();const data={};data.self=data;
 assert.throws(()=>downloadJson(data,'x.json',f.port));
 assert.throws(()=>downloadJson(undefined,'x.json',f.port));
 assert.equal(f.blobs.length,0);assert.equal(f.tasks.length,0);
});
test('JSON formatting and creation failure do not dispatch partial exports',async()=>{
 const f=fake();downloadJson({a:1},'data.json',f.port);
 assert.equal(await f.blobs[0].text(),JSON.stringify({a:1},null,2));
 const broken=fake();broken.port.createUrl=()=>{throw Error('allocation');};
 assert.throws(()=>downloadText('x','x','text/plain',broken.port),error=>error instanceof DownloadDispatchError && error.cause.message==='allocation');
 assert.equal(broken.dispatches.length,0);assert.equal(broken.revoked.length,0);
});

test('shared preparation boundary distinguishes validation and dispatch, never allocates invalid payload',()=>{
 const f=fake();const failure=new Error('private validation detail');
 assert.throws(()=>exportFile(()=>{throw failure;},f.port),error=>error instanceof ExportPreparationError && error.cause===failure && !error.message.includes('private'));
 assert.equal(f.blobs.length,0);assert.equal(f.dispatches.length,0);
 f.port.dispatch=()=>{throw failure;};
 assert.throws(()=>exportFile(()=>jsonPayload({ok:true},'x.json'),f.port),error=>error instanceof DownloadDispatchError && error.cause===failure && !error.message.includes('private'));
 assert.deepEqual(f.revoked,['blob:1']);
});
test('JSON serialization is classified as preparation failure and valid payload can retry',()=>{
 const f=fake();const cyclic={};cyclic.self=cyclic;
 assert.throws(()=>downloadJson(cyclic,'x.json',f.port),ExportPreparationError);
 assert.equal(f.blobs.length,0);
 downloadJson({ok:true},'x.json',f.port);
 assert.deepEqual(f.dispatches,[['blob:1','x.json']]);
 f.tasks[0].fn();assert.deepEqual(f.revoked,['blob:1']);
});
