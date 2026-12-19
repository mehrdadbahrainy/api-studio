const {test}=require('node:test');
const assert=require('node:assert/strict');
const {freshRequest,initialWorkspace}=require('../.test-dist/models.js');
const {indexWorkspace}=require('../.test-dist/workspace-index.js');
test('workspace index retains request identity and order across 2,000 requests',()=>{
 const w=initialWorkspace();w.collections[0].requests=Array.from({length:2000},(_,i)=>({...freshRequest(),id:'r-'+i}));
 const index=indexWorkspace(w);
 assert.equal(index.requests.size,2000);assert.equal(index.requestList.length,2000);
 assert.equal(index.requests.get('r-1999'),w.collections[0].requests[1999]);assert.equal(index.requestList[0],w.collections[0].requests[0]);
 w.collections[0].requests=[];const next=indexWorkspace(w);assert.equal(next.requests.size,0);
});
