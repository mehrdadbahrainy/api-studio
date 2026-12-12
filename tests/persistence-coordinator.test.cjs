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
