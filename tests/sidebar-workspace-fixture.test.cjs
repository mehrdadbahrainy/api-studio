const {test}=require('node:test');
const assert=require('node:assert/strict');
const {parseWorkspace}=require('../.test-dist/workspace-utils.js');
test('sidebar benchmark fixtures validate at each tested workspace size',async()=>{
 const {sidebarWorkspace}=await import('./helpers/sidebar-workspace.mjs');
 for(const size of [13,150,503,2000]){
  const raw=sidebarWorkspace(size,'AB');
  const w=parseWorkspace(JSON.parse(JSON.stringify(raw)));
  assert.equal(w.collections.length,1);assert.equal(w.collections[0].requests.length,size);
  assert.equal(w.collections[0].requests[0].name,'AB request 0');
  assert.equal(new Set(w.collections[0].requests.map(r=>r.id)).size,size);
  assert.ok(w.collections[0].requests.every(r=>r.collectionId===w.collections[0].id));
 }
 assert.throws(()=>sidebarWorkspace(2001));assert.throws(()=>sidebarWorkspace(0));
});
