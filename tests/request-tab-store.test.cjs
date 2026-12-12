const {test}=require('node:test');
const assert=require('node:assert/strict');
const {freshRequest}=require('../.test-dist/models.js');
const {RequestTabStore,createRequestTab,responseRetentionBytes,MAX_RETAINED_RESPONSE_BYTES}=require('../.test-dist/request-tab-store.js');
test('tab drafts and view state are isolated and switching needs no copy-back',()=>{
 const store=new RequestTabStore(),draft=freshRequest();
 const a=createRequestTab(draft,null,null),b=createRequestTab(draft,null,null);
 store.tabs=[a,b];store.select(a);store.current.draft.url='https://example.test/a';store.current.responseMode='raw';store.current.editorTab='auth';
 store.select(b);store.current.draft.url='https://example.test/b';store.current.editorTab='body';
 store.select(a);assert.equal(store.current.draft.url,'https://example.test/a');assert.equal(store.current.responseMode,'raw');assert.equal(store.current.editorTab,'auth');
 assert.equal(b.draft.url,'https://example.test/b');assert.equal(b.responseMode,'formatted');assert.notEqual(a.draft.headers,b.draft.headers);
});
test('response and error updates stay with their originating tab',()=>{
 const store=new RequestTabStore(),a=createRequestTab(freshRequest(),null,null),b=createRequestTab(freshRequest(),null,null);
 store.tabs=[a,b];store.select(a);const origin=store.current;store.select(b);origin.error='cancelled';store.setResponse(origin,result('ok'));
 assert.equal(store.current.error,'');assert.equal(store.current.response,null);store.select(a);assert.equal(store.current.error,'cancelled');assert.equal(store.current.response.status,200);
});
test('detached tab cannot be selected and startup is not added to saved tabs',()=>{
 const store=new RequestTabStore();assert.equal(store.tabs.length,0);assert.ok(store.current.draft);
 assert.throws(()=>store.select(createRequestTab(freshRequest(),null,null)),/detached/);
});

function result(body,extra={}){
 return {status:200,statusText:'OK',durationMs:1,sizeBytes:Buffer.byteLength(body),headers:[],body,contentType:'text/plain',binary:false,...extra};
}
test('budget refuses excess response without evicting any earlier response',()=>{
 const r=result('x'.repeat(100));const cost=responseRetentionBytes(r);
 const store=new RequestTabStore(cost*2),tabs=Array.from({length:12},()=>createRequestTab(freshRequest(),null,null));
 store.tabs=tabs;
 assert.equal(store.setResponse(tabs[0],r),true);assert.equal(store.setResponse(tabs[1],r),true);
 assert.equal(store.setResponse(tabs[2],r),false);assert.equal(tabs[2].response,null);
 assert.match(tabs[2].responseNotice,/memory budget/);assert.equal(tabs[0].response,r);assert.equal(tabs[1].response,r);
 assert.equal(store.retainedResponseBytes,cost*2);
 store.clearResponse(tabs[0]);assert.equal(store.setResponse(tabs[2],r),true);assert.equal(tabs[2].responseNotice,'');
});
test('twelve maximum-sized response bodies cannot exceed default retained budget',()=>{
 const store=new RequestTabStore(),tabs=Array.from({length:12},()=>createRequestTab(freshRequest(),null,null));store.tabs=tabs;
 const r=result('x'.repeat(5*1024*1024));
 for(const tab of tabs)store.setResponse(tab,r);
 assert.equal(tabs.filter(t=>t.response).length,3);assert.ok(store.retainedResponseBytes<=MAX_RETAINED_RESPONSE_BYTES);
 assert.equal(tabs.filter(t=>t.responseNotice).length,9);
 store.clearResponses();assert.equal(store.retainedResponseBytes,0);assert.ok(tabs.every(t=>!t.response&&!t.responseNotice));
});
test('retention estimate accounts for Unicode and headers rather than reported wire bytes',()=>{
 const a=result('سلام🙂',{sizeBytes:1}),b=result('سلام🙂',{sizeBytes:999999999});
 assert.equal(responseRetentionBytes(a),responseRetentionBytes(b));
 b.headers=[{id:'h',key:'x',value:'secret',enabled:true}];assert.ok(responseRetentionBytes(b)>responseRetentionBytes(a));
});
test('replacement uses net budget, detached results are ignored, dispose releases all responses',()=>{
 const r=result('a'),store=new RequestTabStore(responseRetentionBytes(r)),a=createRequestTab(freshRequest(),null,null);
 store.tabs=[a];store.select(a);assert.ok(store.setResponse(a,r));assert.ok(store.setResponse(a,result('b')));
 assert.equal(store.setResponse(a,result('too big')),false);assert.equal(a.response.body,'b');
 assert.equal(store.setResponse(createRequestTab(freshRequest(),null,null),r),false);
 store.dispose();assert.equal(a.response,null);assert.equal(store.retainedResponseBytes,0);assert.equal(store.tabs.length,0);
});
