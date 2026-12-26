const {test}=require('node:test');
const assert=require('node:assert/strict');
const {freshRequest}=require('../.test-dist/models.js');
const {scenarioProjectTemplate}=require('../.test-dist/project-template.js');
const {serializeProject}=require('../.test-dist/project-format.js');
function fixture(){
  const req={...freshRequest(),id:'r',collectionId:'c',name:'Request',url:'{{baseUrl}}/orders',authMode:'bearer',bearerToken:'{{token}}'};
  return {version:1,collections:[{id:'c',name:'Orders',requests:[req,{...req,id:'other',name:'Private unrelated request',bearerToken:'unrelated-secret'}]}],
    environments:[{id:'e',name:'Local',variables:[{id:'v',enabled:true,key:'token',value:'private-env-token'},{id:'b',enabled:true,key:'baseUrl',value:'http://private-host'}]}],
    selectedEnvironmentId:'e',history:[{private:'private-history'}],openTabState:{requestIds:['other'],activeRequestId:'other'},
    scenarios:[{id:'s',name:'Flow',stopOnFailure:true,steps:[{id:'step',requestId:'r',assertions:[{kind:'status-equals',expected:200}],extractions:[]}]}]};
}
test('template selects only referenced saved requests and never copies environment values or history',()=>{
  const w=fixture(),before=JSON.stringify(w),p=scenarioProjectTemplate(w,'s'),text=serializeProject(p);
  assert.equal(p.collections[0].requests.length,1);
  assert.deepEqual(p.environments[0].variables.map(v=>v.source),['env','env']);
  assert.doesNotMatch(text,/private-env-token|private-host|unrelated-secret|private-history|openTabState/);
  assert.equal(JSON.stringify(w),before);
});
test('template rejects literal credentials and missing scenarios without changing workspace',()=>{
  const w=fixture();w.collections[0].requests[0].bearerToken='literal-private';
  const before=JSON.stringify(w);
  assert.throws(()=>scenarioProjectTemplate(w,'s'),/credential/i);
  assert.throws(()=>scenarioProjectTemplate(w,'missing'),/Select/);
  assert.equal(JSON.stringify(w),before);
});

test('portable scenario templates never silently inherit an insecure saved TLS policy',()=>{
  const w=fixture();w.collections[0].requests[0].skipTlsVerification=true;
  assert.equal(scenarioProjectTemplate(w,'s').collections[0].requests[0].skipTlsVerification,undefined);
  assert.equal(w.collections[0].requests[0].skipTlsVerification,true);
});
