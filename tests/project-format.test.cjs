const {test} = require('node:test');
const assert = require('node:assert/strict');
const {parseProject,serializeProject,projectRuntime,MAX_PROJECT_BYTES} = require('../.test-dist/project-format.js');
function fixture() {
  return {format:'api-studio-project',version:1,folders:[],collections:[{id:'c',name:'Collection',requests:[{
    id:'r',name:'Request',method:'GET',url:'{{baseUrl}}/orders',params:[],headers:[],bodyMode:'none',body:'',
    formData:[],authMode:'bearer',bearerToken:'{{token}}',basicUsername:'',basicPassword:''
  }]}],environments:[{id:'local',name:'Local',variables:[
    {id:'v1',enabled:true,key:'baseUrl',source:'public',value:'http://127.0.0.1:4311'},
    {id:'v2',enabled:true,key:'token',source:'env',env:'TEST_TOKEN'}
  ]}],scenarios:[{id:'s',name:'Scenario',stopOnFailure:true,steps:[
    {id:'step',requestId:'r',assertions:[{kind:'status-equals',expected:200}],extractions:[]}
  ]}]};
}
const parse = x => parseProject(JSON.stringify(x));
test('portable project round trips deterministically without generated ids',()=>{
  const p=parse(fixture()); const text=serializeProject(p);
  assert.equal(serializeProject(parseProject(text)),text);
  assert.equal(p.collections[0].requests[0].collectionId,'c');
  assert.equal(p.environments[0].variables[1].env,'TEST_TOKEN');
});
test('runtime resolves selected secret without mutating project',()=>{
  const p=parse(fixture()); const before=serializeProject(p);
  const runtime=projectRuntime(p,'local',name=>name==='TEST_TOKEN'?'synthetic-secret':undefined);
  assert.equal(runtime.environments[0].variables[1].value,'synthetic-secret');
  assert.equal(serializeProject(p),before); assert.doesNotMatch(before,/synthetic-secret/);
  assert.throws(()=>projectRuntime(p,'local',()=>undefined),/missing or invalid/);
  assert.throws(()=>projectRuntime(p,'wrong',()=>{throw Error('must not resolve');}),/Select/);
});
test('disabled external references do not require a secret',()=>{
  const x=fixture();x.environments[0].variables[1].enabled=false;
  const w=projectRuntime(parse(x),'local',()=>{throw Error('must not resolve');});
  assert.equal(w.environments[0].variables[1].value,'');
});
test('literal credentials and public sensitive values are rejected',()=>{
  for (const mutate of [
    x=>x.collections[0].requests[0].bearerToken='literal',
    x=>x.collections[0].requests[0].headers=[{id:'h',enabled:false,key:'Authorization',value:'Bearer literal'}],
    x=>x.environments[0].variables[1]={id:'v2',enabled:true,key:'token',source:'public',value:'literal'},
    x=>x.collections[0].requests[0].url='https://user:pass@example.com'
  ]) {const x=fixture();mutate(x);assert.throws(()=>parse(x));}
});
test('strict parser rejects unknown fields, missing identifiers and wrong types',()=>{
  for (const mutate of [
    x=>x.history=[],x=>x.version=2,x=>delete x.collections[0].requests[0].id,
    x=>x.collections[0].requests[0].method='INVALID',x=>x.scenarios[0].id=123,
    x=>x.environments[0].variables[0].enabled='true',
    x=>x.scenarios[0].steps[0].assertions[0].response='private'
  ]) {const x=fixture();mutate(x);assert.throws(()=>parse(x));}
  assert.throws(()=>parseProject('{invalid'),/Invalid portable project JSON/);
  assert.throws(()=>parseProject(' '.repeat(MAX_PROJECT_BYTES+1)),/size limit/);
});
test('broken references, duplicates and folder cycles fail closed',()=>{
  for (const mutate of [
    x=>x.scenarios[0].steps[0].requestId='missing',
    x=>x.collections[0].folderId='missing',
    x=>x.collections[0].requests.push({...x.collections[0].requests[0]}),
    x=>x.environments[0].variables.push({...x.environments[0].variables[0],id:'v3'}),
    x=>x.folders=[{id:'a',name:'A',parentId:'b'},{id:'b',name:'B',parentId:'a'}]
  ]) {const x=fixture();mutate(x);assert.throws(()=>parse(x));}
});

test('portable TLS policy defaults to secure, accepts only booleans, and preserves explicit opt-out',()=>{
  const x=fixture(),r=x.collections[0].requests[0];
  assert.equal(parse(x).collections[0].requests[0].skipTlsVerification,undefined);
  r.skipTlsVerification='true';assert.throws(()=>parse(x));
  r.skipTlsVerification=false;assert.equal(parse(x).collections[0].requests[0].skipTlsVerification,undefined);
  r.skipTlsVerification=true;const canonical=parse(x);
  assert.equal(parseProject(serializeProject(canonical)).collections[0].requests[0].skipTlsVerification,true);
  assert.equal(projectRuntime(canonical,'local',()=> 'synthetic').collections[0].requests[0].skipTlsVerification,true);
});
