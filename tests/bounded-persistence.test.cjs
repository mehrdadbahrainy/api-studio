const {test}=require('node:test');
const assert=require('node:assert/strict');
const {BoundedPersistenceQueue}=require('../.test-dist/bounded-persistence.js');
const {UncertainCommitError}=require('../.test-dist/verified-write.js');
function gate(){let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b;});return {promise,resolve,reject};}
test('a thousand autosaves retain only active and latest waiting snapshot',async()=>{
 const first=gate(),writes=[];const q=new BoundedPersistenceQueue(async s=>{writes.push(s);if(s===0)await first.promise;});
 const a=q.enqueue(0,'autosave');const b=q.enqueue(1,'autosave');
 for(let i=2;i<=1000;i++){assert.equal(q.enqueue(i,'autosave'),b);assert.equal(q.pendingSnapshots,2);}
 assert.deepEqual(writes,[0]);first.resolve();await Promise.all([a,b,q.flush()]);
 assert.deepEqual(writes,[0,1000]);assert.equal(q.pendingSnapshots,0);
});
test('exact waiting snapshot is never replaced by autosave or another exact write',async()=>{
 const first=gate(),writes=[];const q=new BoundedPersistenceQueue(async s=>{writes.push(s);if(s==='a')await first.promise;});
 const a=q.enqueue('a'),b=q.enqueue('b');
 await assert.rejects(q.enqueue('c','autosave'),/busy/);await assert.rejects(q.enqueue('d'),/busy/);
 first.resolve();await Promise.all([a,b]);assert.deepEqual(writes,['a','b']);
});
test('exact write can supersede waiting autosave but waits for verification',async()=>{
 const first=gate(),second=gate(),writes=[];const q=new BoundedPersistenceQueue(async s=>{writes.push(s);await (s===0?first.promise:second.promise);});
 const a=q.enqueue(0),b=q.enqueue(1,'autosave'),c=q.enqueue(2);
 assert.equal(b,c);let finished=false;c.then(()=>finished=true);
 first.resolve();await a;assert.deepEqual(writes,[0,2]);assert.equal(finished,false);
 second.resolve();await q.flush();assert.equal(finished,true);
});
test('failed write rejects its own promise and does not poison next write',async()=>{
 const first=gate(),writes=[];const q=new BoundedPersistenceQueue(async s=>{writes.push(s);if(s===1)await first.promise;});
 const a=q.enqueue(1),b=q.enqueue(2);const failed=assert.rejects(a,/disk/);first.reject(Error('disk'));await failed;await b;await q.flush();
 assert.deepEqual(writes,[1,2]);assert.equal(q.pendingSnapshots,0);
});
test('verification failure rejects all coalesced waiters and flush',async()=>{
 const first=gate(),second=gate();const q=new BoundedPersistenceQueue(async s=>{await(s===0?first.promise:second.promise);});
 const a=q.enqueue(0),b=q.enqueue(1,'autosave'),c=q.enqueue(2,'autosave');
 const f=assert.rejects(q.flush(),/verify/);const g=assert.rejects(b,/verify/);assert.equal(b,c);
 first.resolve();await a;second.reject(Error('verify'));await Promise.all([f,g]);assert.equal(q.pendingSnapshots,0);
});
test('flush is an acceptance barrier and subsequent retry can succeed',async()=>{
 const q=new BoundedPersistenceQueue(async s=>{if(s===1)throw Error('failed');});
 await assert.rejects(q.enqueue(1),/failed/);await assert.rejects(q.flush(),/failed/);
 await q.enqueue(2);await q.flush();assert.equal(q.pendingSnapshots,0);
});

test('saturated exact queue rejects before allocating a snapshot',async()=>{
 const first=gate();const q=new BoundedPersistenceQueue(async s=>{if(s===1)await first.promise;});
 const a=q.enqueue(1),b=q.enqueue(2);let calls=0;
 await assert.rejects(q.enqueueSnapshot(()=>{calls++;return 3;},'autosave'),/busy/);
 assert.equal(calls,0);first.resolve();await Promise.all([a,b]);
});
test('failed snapshot preparation leaves accepted waiting work unchanged',async()=>{
 const first=gate(),writes=[];const q=new BoundedPersistenceQueue(async s=>{writes.push(s);if(s===1)await first.promise;});
 const a=q.enqueue(1),b=q.enqueue(2,'autosave');
 await assert.rejects(q.enqueueSnapshot(()=>{throw Error('invalid');},'exact'),/invalid/);
 first.resolve();await Promise.all([a,b]);assert.deepEqual(writes,[1,2]);
});

test('uncertain commit quarantines queue and rejects waiting and future writes without allocation',async()=>{
 const hold=gate(),writes=[];const q=new BoundedPersistenceQueue(async s=>{writes.push(s);await hold.promise;throw new UncertainCommitError();});
 const a=q.enqueue(1),b=q.enqueue(2);const aa=assert.rejects(a,UncertainCommitError),bb=assert.rejects(b,UncertainCommitError);
 hold.resolve();await Promise.all([aa,bb]);let allocations=0;
 await assert.rejects(q.enqueueSnapshot(()=>{allocations++;return 3;}),UncertainCommitError);
 await assert.rejects(q.flush(),UncertainCommitError);
 assert.equal(allocations,0);assert.deepEqual(writes,[1]);assert.equal(q.pendingSnapshots,0);
});
