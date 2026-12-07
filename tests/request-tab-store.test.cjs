const {test}=require('node:test');
const assert=require('node:assert/strict');
const {freshRequest}=require('../.test-dist/models.js');
const {RequestTabStore,createRequestTab}=require('../.test-dist/request-tab-store.js');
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
 store.tabs=[a,b];store.select(a);const origin=store.current;store.select(b);origin.error='cancelled';origin.response={status:200};
 assert.equal(store.current.error,'');assert.equal(store.current.response,null);store.select(a);assert.equal(store.current.error,'cancelled');assert.equal(store.current.response.status,200);
});
test('detached tab cannot be selected and startup is not added to saved tabs',()=>{
 const store=new RequestTabStore();assert.equal(store.tabs.length,0);assert.ok(store.current.draft);
 assert.throws(()=>store.select(createRequestTab(freshRequest(),null,null)),/detached/);
});
