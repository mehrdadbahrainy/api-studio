const {test}=require('node:test');
const assert=require('node:assert/strict');
const {verifiedWrite,UncertainCommitError}=require('../.test-dist/verified-write.js');
test('successful write with lost acknowledgement is reconciled without a duplicate write',async()=>{
 let disk='old',writes=0;
 await verifiedWrite('new',async()=>disk,async()=>{writes++;disk='new';throw Error('IPC lost');});
 assert.equal(disk,'new');assert.equal(writes,1);
});
test('failed write with verified unchanged prior contents retains definite failure',async()=>{
 const failure=Error('write failed');let writes=0;
 await assert.rejects(verifiedWrite('new',async()=>'old',async()=>{writes++;throw failure;}),e=>e===failure);
 assert.equal(writes,1);
});
test('transient read failure after commit is reconciled with read-only retry',async()=>{
 let disk='old',reads=0,writes=0;
 await verifiedWrite('new',async()=>{if(++reads===2)throw Error('read');return disk;},async()=>{writes++;disk='new';});
 assert.equal(reads,3);assert.equal(writes,1);
});
test('unreadable or different post-commit contents require recovery without rewriting',async()=>{
 for(const mode of ['unreadable','different','unchanged']){
  let reads=0,writes=0;
  await assert.rejects(verifiedWrite('new',async()=>{if(++reads===1)return 'old';if(mode==='unreadable')throw Error('read');return mode==='different'?'unexpected':'old';},async()=>{writes++;}),UncertainCommitError);
  assert.equal(writes,1);assert.equal(reads,3);
 }
});
test('failed pre-read never initiates write',async()=>{
 let writes=0;await assert.rejects(verifiedWrite('new',async()=>{throw Error('read');},async()=>{writes++;}),/read/);assert.equal(writes,0);
});
test('protection marker uses same reconciliation for enable and disable',async()=>{
 for(const target of [true,false]){
  let marker=!target,writes=0;
  await verifiedWrite(target,async()=>marker,async()=>{writes++;marker=target;throw Error('lost acknowledgement');});
  assert.equal(marker,target);assert.equal(writes,1);
 }
});
