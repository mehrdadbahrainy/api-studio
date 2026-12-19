const {test}=require('node:test');
const assert=require('node:assert/strict');
const {freshRequest,row}=require('../.test-dist/models.js');
const {canSendBody,prepareRequest,addEditableRow,removeEditableRow,MAX_EDITABLE_ROWS}=require('../.test-dist/request-utils.js');
test('body policy agrees with transport for all supported HTTP methods',()=>{
 for(const method of ['GET','HEAD','POST','PUT','PATCH','DELETE','OPTIONS']){
  const draft={...freshRequest(),method,bodyMode:'text',body:'payload'};
  const allowed=!['GET','HEAD'].includes(method);
  assert.equal(canSendBody(method),allowed);
  assert.equal(prepareRequest(draft).init.body,allowed?'payload':undefined);
 }
});
test('editor row capacity matches workspace limit and removal never affects unrelated rows',()=>{
 const rows=Array.from({length:MAX_EDITABLE_ROWS-1},(_,i)=>({...row('k'+i,'v'),id:'r'+i}));
 assert.equal(addEditableRow(rows),true);assert.equal(rows.length,200);
 const snapshot=JSON.stringify(rows);assert.equal(addEditableRow(rows),false);assert.equal(JSON.stringify(rows),snapshot);
 assert.equal(removeEditableRow(rows,'missing'),false);assert.equal(JSON.stringify(rows),snapshot);
 assert.equal(removeEditableRow(rows,'r0'),true);assert.equal(rows[0].id,'r1');assert.equal(addEditableRow(rows),true);
 assert.equal(new Set(rows.map(r=>r.id)).size,200);
});
