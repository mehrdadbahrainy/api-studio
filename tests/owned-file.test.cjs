const {test}=require('node:test');
const assert=require('node:assert/strict');
const {readOwnedFile}=require('../.test-dist/owned-file.js');
function fake(){return {readyState:0,result:null,onload:null,onerror:null,onabort:null,aborts:0,readAsArrayBuffer(){this.readyState=1;},abort(){this.aborts++;this.readyState=2;this.onabort?.();}};}
test('file read cancellation aborts reader and releases handlers before late completion',async()=>{
 const owner=new AbortController(),reader=fake();
 const pending=readOwnedFile(new Blob(['private']),100,owner.signal,()=>reader);
 const late=reader.onload;owner.abort();await assert.rejects(pending,{name:'AbortError'});
 assert.equal(reader.aborts,1);assert.equal(reader.onload,null);assert.equal(reader.onerror,null);assert.equal(reader.onabort,null);late();
});
test('successful read releases ownership and later destruction does not abort',async()=>{
 const owner=new AbortController(),reader=fake();
 const pending=readOwnedFile(new Blob(['x']),100,owner.signal,()=>reader);
 reader.readyState=2;reader.result=new Uint8Array([120]).buffer;reader.onload();
 assert.equal(new TextDecoder().decode(await pending),'x');owner.abort();assert.equal(reader.aborts,0);assert.equal(reader.onload,null);
});
test('preclosed and oversized reads never allocate a reader',async()=>{
 const owner=new AbortController();let calls=0;const create=()=>{calls++;return fake();};
 await assert.rejects(readOwnedFile(new Blob(['xx']),1,owner.signal,create),/size limit/);
 owner.abort();await assert.rejects(readOwnedFile(new Blob(['x']),10,owner.signal,create),{name:'AbortError'});assert.equal(calls,0);
});
test('read startup failure detaches handlers and does not leave abort listener',async()=>{
 const owner=new AbortController(),reader=fake();reader.readAsArrayBuffer=()=>{throw Error('read failed');};
 await assert.rejects(readOwnedFile(new Blob(['x']),100,owner.signal,()=>reader),/read failed/);
 owner.abort();assert.equal(reader.aborts,0);assert.equal(reader.onload,null);assert.equal(reader.onerror,null);
});

test('captured late load and abort callbacks cannot abort twice after cancellation',async()=>{
 const owner=new AbortController(),reader=fake();
 const pending=readOwnedFile(new Blob(['x']),100,owner.signal,()=>reader);
 const load=reader.onload,abort=reader.onabort;
 owner.abort();await assert.rejects(pending,{name:'AbortError'});
 reader.readyState=1;load();abort();assert.equal(reader.aborts,1);
});
