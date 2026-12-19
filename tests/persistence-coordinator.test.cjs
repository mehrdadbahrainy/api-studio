const {test}=require('node:test');
const assert=require('node:assert/strict');
const {PersistenceCoordinator}=require('../.test-dist/persistence-coordinator.js');
function gate(){let resolve;const promise=new Promise(ok=>resolve=ok);return {promise,resolve};}
test('10000 autosave events retain one active snapshot and latest dirty state',async()=>{
 const hold=gate(),writes=[];let value=0;
 const c=new PersistenceCoordinator(async()=>{writes.push(value);if(writes.length===1)await hold.promise;return true;});
 for(let i=0;i<5000;i++){value=i;c.request();}
 await Promise.resolve();assert.deepEqual(writes,[0]);
 for(let i=5000;i<10000;i++){value=i;c.request();}
 assert.equal(c.pending,true);hold.resolve();assert.equal(await c.flush(),true);
 assert.deepEqual(writes,[0,9999]);assert.equal(c.pending,false);
});
test('exact commit absorbs dirty autosaves and waits for active verification',async()=>{
 const hold=gate(),writes=[];let value=1;
 const c=new PersistenceCoordinator(async()=>{writes.push(value);await hold.promise;return true;});
 c.request();await Promise.resolve();value=2;c.request();
 const exact=c.commit(async()=>{writes.push(value);return true;});
 assert.equal(await c.commit(async()=>true),false);assert.deepEqual(writes,[1]);
 hold.resolve();assert.equal(await exact,true);assert.deepEqual(writes,[1,2]);assert.equal(c.pending,false);
});
test('failed autosave flush reports failure and explicit commit can retry',async()=>{
 let attempts=0;const c=new PersistenceCoordinator(async()=>++attempts>1);
 c.request();assert.equal(await c.flush(),false);assert.equal(await c.flush(),false);
 assert.equal(await c.commit(async()=>true),true);
 assert.equal(c.pending,false);
});
test('closing coordinator stops waiting autosave and does not interrupt accepted write',async()=>{
 const hold=gate();let writes=0;const c=new PersistenceCoordinator(async()=>{writes++;await hold.promise;return true;});
 c.request();await Promise.resolve();c.request();c.close();hold.resolve();await c.flush();c.request();
 assert.equal(writes,1);assert.equal(await c.commit(async()=>true),false);
});

test('active autosave snapshots before following exact mutation and failure does not auto-write it',async()=>{
 const hold=gate(),writes=[];let value='original';
 const c=new PersistenceCoordinator(async()=>{writes.push(value);await hold.promise;return true;});
 c.request();value='uncommitted';const exact=c.commit(async()=>false);
 assert.deepEqual(writes,['original']);hold.resolve();assert.equal(await exact,false);
 value='rolled back';assert.equal(await c.flush(),false);assert.deepEqual(writes,['original']);
 assert.equal(await c.commit(async()=>{writes.push(value);return true;}),true);
 assert.deepEqual(writes,['original','rolled back']);
});

test('opt-in history batch writes at count limit and flushes remainder',async()=>{
 const writes=[];let value=0;
 const c=new PersistenceCoordinator(async()=>{writes.push(value);return true;},{maxCount:10,maxDelayMs:3000});
 for(let i=1;i<=9;i++){value=i;c.requestHistory();}
 assert.deepEqual(writes,[]);assert.equal(c.pending,true);
 value=10;c.requestHistory();assert.deepEqual(writes,[10]);
 value=11;c.requestHistory();assert.equal(await c.flush(),true);
 assert.deepEqual(writes,[10,11]);assert.equal(c.pending,false);c.close();
});
test('history delay starts from first entry and flushes below count limit',async()=>{
 const written=gate();let count=0;
 const c=new PersistenceCoordinator(async()=>{count++;written.resolve();return true;},{maxCount:10,maxDelayMs:15});
 try{
  c.requestHistory();c.requestHistory();assert.equal(count,0);
  let timeout;try{await Promise.race([written.promise,new Promise((_,reject)=>{timeout=setTimeout(()=>reject(Error('history deadline missed')),1000);})]);}finally{clearTimeout(timeout);}
  assert.equal(await c.flush(),true);assert.equal(count,1);
 }finally{c.close();}
});
test('ordinary autosave immediately absorbs pending history',async()=>{
 let count=0;const c=new PersistenceCoordinator(async()=>{count++;return true;},{maxCount:10,maxDelayMs:3000});
 c.requestHistory();assert.equal(count,0);c.request();assert.equal(count,1);
 assert.equal(await c.flush(),true);assert.equal(count,1);c.close();
});
test('exact commit absorbs scheduled history without a redundant autosave',async()=>{
 let count=0;const c=new PersistenceCoordinator(async()=>{count++;return true;},{maxCount:10,maxDelayMs:3000});
 c.requestHistory();assert.equal(await c.commit(async()=>{count++;return true;}),true);
 assert.equal(await c.flush(),true);assert.equal(count,1);c.close();
});
test('batch waits for an active write and flush drains latest snapshot',async()=>{
 const hold=gate(),writes=[];let value=0;
 const c=new PersistenceCoordinator(async()=>{writes.push(value);if(writes.length===1)await hold.promise;return true;},{maxCount:2,maxDelayMs:3000});
 c.request();value=1;c.requestHistory();value=2;c.requestHistory();value=3;c.requestHistory();
 assert.deepEqual(writes,[0]);const flushing=c.flush();hold.resolve();assert.equal(await flushing,true);
 assert.deepEqual(writes,[0,3]);c.close();
});
test('history batching defaults to immediate and invalid policies are rejected',async()=>{
 let count=0;const c=new PersistenceCoordinator(async()=>{count++;return true;});
 c.requestHistory();assert.equal(count,1);assert.equal(await c.flush(),true);c.close();
 for(const policy of [{maxCount:0,maxDelayMs:1},{maxCount:11,maxDelayMs:1},{maxCount:2.5,maxDelayMs:1},{maxCount:10,maxDelayMs:3001},{maxCount:10,maxDelayMs:NaN}])
  assert.throws(()=>new PersistenceCoordinator(async()=>true,policy),/Invalid history batch policy/);
});
test('closing coordinator cancels delayed history and failed flush stays visible',async()=>{
 let count=0;const c=new PersistenceCoordinator(async()=>{count++;return false;},{maxCount:10,maxDelayMs:3000});
 c.requestHistory();assert.equal(await c.flush(),false);assert.equal(await c.flush(),false);
 c.requestHistory();c.close();assert.equal(await c.flush(),false);assert.equal(count,1);
});
