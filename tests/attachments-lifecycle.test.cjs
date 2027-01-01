const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createServer}=require('node:http');
const {AttachmentRegistry,BINARY_SLOT,materializeAttachments}=require('../.test-dist/attachments.js');
const {freshRequest}=require('../.test-dist/models.js');
const {executeHeadlessRequest}=require('../.test-dist/headless-http.js');
function fixture(url){
  const r={...freshRequest(),url,method:'POST',bodyMode:'binary',body:''};
  const registry=new AttachmentRegistry();
  registry.set(r,BINARY_SLOT,new Blob([new Uint8Array([0,255,1])]),'test.bin');
  return {r,attachments:registry.snapshot()};
}
test('actual binary upload timeout and cancellation after bytes arrive',async t=>{
  let received=0,second;
  const secondReceived=new Promise(done=>{second=done;});
  const server=createServer(async(req,res)=>{
    const chunks=[];
    for await(const chunk of req)chunks.push(chunk);
    assert.deepEqual(Buffer.concat(chunks),Buffer.from([0,255,1]));
    if(++received===2)second();
    // Hold response deliberately until request is cancelled/times out.
  });
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  t.after(()=>{server.closeAllConnections();server.close();});
  const {r,attachments}=fixture('http://127.0.0.1:'+server.address().port+'/upload');
  await assert.rejects(executeHeadlessRequest(r,undefined,{attachments,timeoutMs:1000}),x=>x.kind==='timeout');
  assert.equal(received,1);
  const c=new AbortController();
  const pending=executeHeadlessRequest(r,undefined,{attachments,signal:c.signal,timeoutMs:10000});
  await secondReceived;c.abort();
  await assert.rejects(pending,x=>x.kind==='cancelled');
  assert.equal(received,2);
});
test('abort while materializing a selected file',async()=>{
  const {r,attachments}=fixture('http://127.0.0.1:4311/upload');
  const ac=new AbortController(),prior=global.FileReader;
  try{
    global.FileReader=class{
      readyState=0;
      readAsArrayBuffer(){this.readyState=1;}
      abort(){this.readyState=2;}
    };
    const materializing=materializeAttachments(r,attachments,ac.signal);
    ac.abort();
    await assert.rejects(materializing,/cancelled/i);
  }finally{global.FileReader=prior;}
});
test('environment is snapshotted during materialization, not redirected by an edit',async()=>{
  const r={...freshRequest(),url:'{{base}}/upload',method:'POST',bodyMode:'binary',body:''};
  const env={id:'e',name:'Local',variables:[{id:'v',enabled:true,key:'base',value:'http://127.0.0.1:4311'}]};
  const registry=new AttachmentRegistry();
  registry.set(r,BINARY_SLOT,new Blob([new Uint8Array([1,2,3])]),'test.bin',env);
  let release;
  const materialization=new Promise(done=>{release=done;});
  const fetched=[];
  const pending=executeHeadlessRequest(r,env,{attachments:registry.snapshot(),materialize:async(_d,resolver,_s,_e)=>{
    await materialization;return resolver;
  }},async(url,init)=>{fetched.push(url);assert.equal((await init.body.arrayBuffer()).byteLength,3);return new Response('ok');});
  env.variables[0].value='http://should-not-receive.example';
  r.url='http://should-not-receive.example';
  release();await pending;
  assert.deepEqual(fetched,['http://127.0.0.1:4311/upload']);
});
