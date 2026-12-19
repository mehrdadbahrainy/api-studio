const {test}=require('node:test');
const assert=require('node:assert/strict');
const {readBoundedResponse,MAX_RESPONSE_BYTES:L}=require('../.test-dist/bounded-response.js');
const read=(response,signal=new AbortController().signal)=>readBoundedResponse(response,signal,performance.now());
function stream(chunks,headers={}){
 let count=0,cancelled=0;
 const body=new ReadableStream({pull(controller){if(count===chunks.length)controller.close();else controller.enqueue(chunks[count++]);},cancel(){cancelled++;}},{highWaterMark:0});
 return {response:new Response(body,{headers}),body,count:()=>count,cancelled:()=>cancelled};
}
test('exact response limit is accepted and original UTF-8 is preserved across chunks',async()=>{
 const b=new TextEncoder().encode('سلام🙂');const s=stream([b.subarray(0,3),b.subarray(3)],{'content-type':'text/plain'});
 assert.equal((await read(s.response)).body,'سلام🙂');assert.equal(s.body.locked,false);
 const exact=stream([new Uint8Array(L).fill(120)]);const r=await read(exact.response);assert.equal(r.sizeBytes,L);assert.equal(r.body.length,L);assert.equal(r.binary,false);
});
test('unknown or understated length stops at first oversized chunk without draining remaining body',async()=>{
 for(const headers of [{},{'content-length':'1'}]){
  const s=stream([new Uint8Array(L),new Uint8Array(1),new Uint8Array(1024)],headers);
  const r=await read(s.response);assert.equal(r.binary,true);assert.match(r.body,/5 MB preview limit/);assert.equal(r.sizeBytes,L+1);
  assert.equal(s.count(),2);assert.equal(s.cancelled(),1);assert.equal(s.body.locked,false);
 }
});
test('declared oversize cancels without reading and preserves reported size',async()=>{
 const s=stream([new Uint8Array(1)],{'content-length':String(L+10)});
 const r=await read(s.response);assert.equal(r.sizeBytes,L+10);assert.equal(s.count(),0);assert.equal(s.cancelled(),1);assert.equal(r.binary,true);
});
test('binary response is counted but not returned as text; empty response remains empty',async()=>{
 const s=stream([new Uint8Array([0,255,1])],{'content-type':'application/octet-stream'});
 const r=await read(s.response);assert.equal(r.sizeBytes,3);assert.equal(r.binary,true);assert.match(r.body,/Binary response/);
 const empty=await read(new Response(null,{status:204}));assert.equal(empty.body,'');assert.equal(empty.sizeBytes,0);
});
test('abort interrupts pending stream read and releases lock',async()=>{
 const controller=new AbortController();let cancelled=false;
 const body=new ReadableStream({pull(){return new Promise(()=>{});},cancel(){cancelled=true;}},{highWaterMark:0});
 const pending=read(new Response(body),controller.signal);controller.abort();
 await assert.rejects(pending,{name:'AbortError'});assert.equal(body.locked,false);assert.equal(cancelled,true);
});
test('stream failure releases reader lock',async()=>{
 const body=new ReadableStream({pull(c){c.error(new Error('broken stream'));}},{highWaterMark:0});
 await assert.rejects(read(new Response(body)),/broken stream/);assert.equal(body.locked,false);
});
