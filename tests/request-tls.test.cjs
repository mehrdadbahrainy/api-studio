const {test}=require('node:test');
const assert=require('node:assert/strict');
const {freshRequest,copyRequest,initialWorkspace}=require('../.test-dist/models.js');
const {parseWorkspace,redactHistoryRequest}=require('../.test-dist/workspace-utils.js');
const {requestIsDirty}=require('../.test-dist/editor-tab-state.js');
const {executeHeadlessRequest}=require('../.test-dist/headless-http.js');
test('local TLS preference is request-local, persisted only by literal true, and not inherited by history',()=>{
  const w=initialWorkspace(),c=w.collections[0],r=c.requests[0],other=freshRequest();other.collectionId=c.id;c.requests.push(other);
  assert.equal(r.skipTlsVerification,undefined);
  const changed=copyRequest(r);changed.skipTlsVerification=true;assert.equal(requestIsDirty(changed,r,c.id),true);
  r.skipTlsVerification=true;other.skipTlsVerification='true';
  const saved=parseWorkspace(JSON.parse(JSON.stringify(w)));
  assert.equal(saved.collections[0].requests[0].skipTlsVerification,true);
  assert.equal(saved.collections[0].requests[1].skipTlsVerification,undefined);
  assert.equal(redactHistoryRequest(r).skipTlsVerification,undefined);
  assert.equal(requestIsDirty({...r,skipTlsVerification:false},{...r,skipTlsVerification:undefined},c.id),false);
});
test('unsupported headless/browser transport rejects opt-out before sending HTTPS',async()=>{
  const r={...freshRequest(),skipTlsVerification:true};
  let calls=0;
  await assert.rejects(executeHeadlessRequest(r,undefined,{},()=>{calls++;throw Error('network call');}),/opt-out is unavailable/);
  assert.equal(calls,0);
});
