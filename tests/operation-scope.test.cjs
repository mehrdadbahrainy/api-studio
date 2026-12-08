const {test}=require('node:test');
const assert=require('node:assert/strict');
const {OperationScope}=require('../.test-dist/operation-scope.js');
test('closing a scope aborts only its linked operations, including future ones',()=>{
 const a=new OperationScope(),b=new OperationScope();const x=a.operation(),y=a.operation(),z=b.operation();
 a.close();a.close();assert.ok(x.controller.signal.aborted);assert.ok(y.controller.signal.aborted);
 assert.equal(z.controller.signal.aborted,false);assert.ok(a.operation().controller.signal.aborted);
});
test('completed operation removes parent listener and is not aborted later',()=>{
 const scope=new OperationScope(),done=scope.operation(),pending=scope.operation();
 done.release();done.release();scope.close();assert.equal(done.controller.signal.aborted,false);assert.ok(pending.controller.signal.aborted);
});

test('exclusive lease spans approval and work and cannot be released by an old owner',()=>{
 const {ExclusiveOperation}=require('../.test-dist/operation-scope.js');
 const scope=new OperationScope(),lease=new ExclusiveOperation(scope);
 const first=lease.acquire();assert.equal(lease.acquire(),null);first();
 const second=lease.acquire();first();assert.equal(lease.busy,true);assert.equal(lease.acquire(),null);
 scope.close();second();assert.equal(lease.busy,false);assert.equal(lease.acquire(),null);
});
