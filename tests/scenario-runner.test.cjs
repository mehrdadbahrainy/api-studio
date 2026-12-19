const { test } = require('node:test');
const assert = require('node:assert/strict');
const { initialWorkspace, freshRequest, row } = require('../.test-dist/models.js');
const { prepareRequest } = require('../.test-dist/request-utils.js');
const { runScenario, validateScenario } = require('../.test-dist/scenario-runner.js');

function request(id, method, url, body) {
  const draft = freshRequest();
  draft.id = id;
  draft.name = id;
  draft.method = method;
  draft.url = url;
  draft.headers = [];
  draft.params = [];
  draft.bodyMode = body ? 'json' : 'none';
  draft.body = body ?? '';
  draft.authMode = 'none';
  return draft;
}
function response(status, body, headers = [], durationMs = 11) {
  return {
    status, statusText: 'Fixture', durationMs,
    sizeBytes: Buffer.byteLength(body),
    headers: headers.map(([key, value]) => row(key, value)),
    body, contentType: 'application/json', binary: false
  };
}
function fixture() {
  const workspace = initialWorkspace();
  const login = request('login', 'POST', 'http://localhost:3000/auth/login', '{"username":"fake"}');
  const order = request('order', 'POST', 'http://localhost:3000/orders', '{"title":"test"}');
  order.authMode = 'bearer';
  order.bearerToken = '{{token}}';
  const show = request('show', 'GET', 'http://localhost:3000/orders/{{orderId}}');
  show.authMode = 'bearer';
  show.bearerToken = '{{token}}';
  const patch = request('patch', 'PATCH', 'http://localhost:3000/orders/{{orderId}}', '{"state":"shipped"}');
  patch.authMode = 'bearer';
  patch.bearerToken = '{{token}}';
  workspace.collections[0].requests = [login, order, show, patch];
  workspace.selectedEnvironmentId = null;
  return workspace;
}
const scenario = {
  id: 'order-flow',
  name: 'Order flow',
  stopOnFailure: true,
  steps: [
    { id: 'step-login', requestId: 'login', assertions: [{ kind: 'status-equals', expected: 200 }],
      extractions: [{ source: 'json', path: '$.token', variable: 'token', secret: true }] },
    { id: 'step-order', requestId: 'order', assertions: [{ kind: 'status-equals', expected: 201 }],
      extractions: [{ source: 'json', path: '$.id', variable: 'orderId' }] },
    { id: 'step-show', requestId: 'show', assertions: [
      { kind: 'status-equals', expected: 200 }, { kind: 'json-equals', path: '$.state', expected: 'placed' },
      { kind: 'header-contains', name: 'X-Test', expected: 'ok' }, { kind: 'duration-below', milliseconds: 1000 }
    ], extractions: [] },
    { id: 'step-patch', requestId: 'patch', assertions: [
      { kind: 'status-equals', expected: 200 }, { kind: 'json-equals', path: '$.state', expected: 'shipped' }
    ], extractions: [] }
  ]
};

test('script-free four-step login -> token -> orderId -> get -> patch actually sends ordered requests', async () => {
  const workspace = fixture();
  const before = JSON.stringify(workspace);
  const wire = [];
  const transport = async (draft, env, options) => {
    const prepared = prepareRequest(draft, env);
    wire.push({ method: prepared.init.method, url: prepared.url,
      authorization: prepared.init.headers.get('authorization'), body: prepared.init.body });
    assert.equal(options.timeoutMs, 30000);
    const url = new URL(prepared.url);
    if (url.pathname === '/auth/login') return response(200, '{"token":"ultra-private-fake-token"}');
    assert.equal(prepared.init.headers.get('authorization'), 'Bearer ultra-private-fake-token');
    if (url.pathname === '/orders' && prepared.init.method === 'POST') return response(201, '{"id":901}');
    assert.equal(url.pathname, '/orders/901');
    if (prepared.init.method === 'GET') return response(200, '{"state":"placed"}', [['x-test', 'all-ok']]);
    return response(200, '{"state":"shipped"}');
  };
  const result = await runScenario(scenario, workspace, transport);
  assert.deepEqual(result.steps.map(item => item.state), ['passed', 'passed', 'passed', 'passed']);
  assert.equal(result.passed, 4);assert.equal(result.failed, 0);
  assert.equal(wire.length, 4);
  assert.deepEqual(wire.map(item => item.method), ['POST', 'POST', 'GET', 'PATCH']);
  assert.equal(wire[2].url, 'http://localhost:3000/orders/901');
  assert.equal(JSON.stringify(workspace), before, 'the saved workspace must remain immutable');
  assert.ok(!JSON.stringify(result).includes('ultra-private-fake-token'));
  assert.ok(!JSON.stringify(result).includes('901'));
});

test('missing extracted token fails closed and skips dependent requests without sending them', async () => {
  const calls = [];
  const result = await runScenario(scenario, fixture(), async draft => {
    calls.push(draft.id);
    return response(200, '{"missing":"token"}');
  });
  assert.deepEqual(calls, ['login']);
  assert.deepEqual(result.steps.map(item => item.state), ['failed', 'skipped', 'skipped', 'skipped']);
  assert.equal(result.failed, 1);
  assert.equal(result.steps[0].message, 'A response value could not be extracted.');
});

test('invalid expected status fails, but stopOnFailure=false permits independent later requests', async () => {
  const workspace = fixture();
  const two = { ...scenario, stopOnFailure: false, steps: [
    { id: 'first', requestId: 'login', assertions: [{ kind: 'status-equals', expected: 200 }], extractions: [] },
    { id: 'second', requestId: 'login', assertions: [{ kind: 'status-equals', expected: 500 }], extractions: [] }
  ] };
  let count = 0;
  const result = await runScenario(two, workspace, async () => {
    count++;
    return response(200, '{}');
  });
  assert.equal(count, 2);
  assert.deepEqual(result.steps.map(item => item.state), ['passed', 'failed']);
  assert.equal(result.steps[1].checks[0].passed, false);
});

test('default success policy rejects unasserted HTTP failures but allows explicitly asserted expected 401', async () => {
  const workspace = fixture();
  const def = { id: 'status-test', name: 'Status', stopOnFailure: false, steps: [
    { id: 'one', requestId: 'login', assertions: [], extractions: [] },
    { id: 'two', requestId: 'login', assertions: [{ kind: 'status-equals', expected: 401 }], extractions: [] }
  ] };
  const result = await runScenario(def, workspace, async () => response(401, '{}'));
  assert.deepEqual(result.steps.map(item => item.state), ['failed', 'passed']);
});

test('missing runtime variable rejects before transport instead of sending a wrong URL or bearer token', async () => {
  const workspace = fixture();
  const def = { id: 'missing-token', name: 'Missing token', stopOnFailure: true, steps: [
    { id: 'without-login', requestId: 'show', assertions: [], extractions: [] }
  ] };
  let network = 0;
  const result = await runScenario(def, workspace, async () => { network++; return response(200, '{}'); });
  assert.equal(network, 0);
  assert.equal(result.failed, 1);
  assert.equal(result.steps[0].message, 'Required request input or scenario variable is invalid or missing.');
});

test('cancelled run stops all further network calls without exporting values', async () => {
  const controller = new AbortController();
  const workspace = fixture();
  let calls = 0;
  const result = await runScenario(scenario, workspace, async () => {
    calls++;
    controller.abort();
    return response(200, '{"token":"never-export-me"}');
  }, { signal: controller.signal });
  assert.equal(calls, 1);
  assert.deepEqual(result.steps.map(item => item.state), ['cancelled', 'skipped', 'skipped', 'skipped']);
  assert.equal(result.cancelled, 1);
  assert.ok(!JSON.stringify(result).includes('never-export-me'));
});

test('partial extraction never makes an unavailable variable available for later steps', async () => {
  const workspace = fixture();
  const def = { id: 'partial', name: 'Partial', stopOnFailure: false, steps: [
    { id: 'first', requestId: 'login', assertions: [],
      extractions: [{ source: 'json', path: '$.token', variable: 'token', secret: true },
        { source: 'json', path: '$.missing', variable: 'orderId' }] },
    { id: 'second', requestId: 'show', assertions: [], extractions: [] }
  ] };
  let calls = 0;
  const result = await runScenario(def, workspace, async () => {
    calls++;
    return response(200, '{"token":"do-not-leak"}');
  });
  assert.equal(calls, 1, 'the dependent request must never be sent');
  assert.deepEqual(result.steps.map(item => item.state), ['failed', 'failed']);
  assert.ok(!JSON.stringify(result).includes('do-not-leak'));
});

test('header and status extraction work with case-insensitive names', async () => {
  const workspace = fixture();
  const def = { id: 'header-status', name: 'Header status', stopOnFailure: true, steps: [
    { id: 'one', requestId: 'login', assertions: [],
      extractions: [{ source: 'header', name: 'x-run-id', variable: 'runId' },
        { source: 'status', variable: 'statusCode' }] },
    { id: 'two', requestId: 'login', assertions: [], extractions: [] }
  ] };
  let count = 0;
  await runScenario(def, workspace, async (_req, env) => {
    count++;
    if (count === 2) {
      assert.equal(env.variables.find(x => x.key === 'runId')?.value, 'dummy-123');
      assert.equal(env.variables.find(x => x.key === 'statusCode')?.value, '200');
    }
    return response(200, '{}', [['X-Run-ID', 'dummy-123']]);
  });
  assert.equal(count, 2);
});

test('reject invalid/malicious scenario rules and out-of-bounds steps before any network call', async () => {
  const template = JSON.parse(JSON.stringify(scenario));
  for (const invalid of [
    { ...template, steps: [] },
    { ...template, steps: [...template.steps, ...Array(20).fill(template.steps[0])] },
    { ...template, steps: [template.steps[0], template.steps[0]] },
    { ...template, steps: [{ ...template.steps[0], assertions: [{kind:'json-exists',path:'$.__proto__.token()'}] }] },
    { ...template, steps: [{ ...template.steps[0], extractions: [{source:'json',path:'$.token',variable:'__proto__'}] }] },
    { ...template, steps: [{ ...template.steps[0], assertions: [{kind:'untrusted-javascript'}] }] }
  ]) assert.throws(() => validateScenario(invalid));
  let count = 0;
  await assert.rejects(() => runScenario({ ...template, steps: [] }, fixture(), async () => { count++; }));
  assert.equal(count, 0);
});

test('missing saved request produces a redacted failure with no outbound call', async () => {
  const workspace = fixture();
  const def = { id: 'missing', name: 'Missing', stopOnFailure: true, steps: [
    { id: 'step', requestId: 'nonexistent', assertions: [], extractions: [] }
  ] };
  const result = await runScenario(def, workspace, async () => { throw new Error('must not send'); });
  assert.equal(result.failed, 1);
  assert.equal(result.steps[0].message, 'Saved request not found.');
});

test('transport exceptions never expose their raw URL or secrets in scenario reports', async () => {
  const workspace = fixture();
  const def = { id: 'failure', name: 'Failure', stopOnFailure: true, steps: [
    { id: 'one', requestId: 'login', assertions: [], extractions: [] }
  ] };
  const result = await runScenario(def, workspace, async () => {
    throw new Error('https://user:secrets@example.org/?token=even-more-secrets');
  });
  assert.equal(result.failed, 1);
  assert.ok(!JSON.stringify(result).includes('secret'));
});

test('editing a saved draft or selected environment mid-run does not rewrite later network requests', async () => {
  const workspace = fixture();
  workspace.collections[0].requests[0].url = '{{baseUrl}}/auth/login';
  workspace.selectedEnvironmentId = workspace.environments[0].id;
  const run = { id: 'snapshot', name: 'Snapshots', stopOnFailure: true, steps: [
    { id: 'one', requestId: 'login', assertions: [], extractions: [] },
    { id: 'two', requestId: 'login', assertions: [], extractions: [] }
  ] };
  const sentUrls = [];
  const result = await runScenario(run, workspace, async (draft, environment) => {
    sentUrls.push(prepareRequest(draft, environment).url);
    if (sentUrls.length === 1) {
      workspace.collections[0].requests[0].url = 'http://unsafe.example/changed';
      workspace.environments[0].variables.find(variable => variable.key === 'baseUrl').value = 'http://unsafe.example';
    }
    return response(200, '{}');
  });
  assert.deepEqual(sentUrls, ['http://localhost:3000/auth/login', 'http://localhost:3000/auth/login']);
  assert.equal(result.passed, 2);
});

test('redacted scenario report contains only allowlisted summary fields', () => {
  const { redactedScenarioReport } = require('../.test-dist/scenario-report.js');
  const result = {scenarioId:'PRIVATE-ID', passed:1, failed:0, skipped:0, cancelled:0,
    steps:[{stepId:'PRIVATE-STEP',state:'passed',durationMs:12,message:'PRIVATE-MESSAGE',
      checks:[{kind:'status-equals',passed:true,expected:'PRIVATE-EXPECTED'}],
      response:'PRIVATE-RESPONSE'}], token:'PRIVATE-TOKEN'};
  const exported=redactedScenarioReport(result);
  assert.deepEqual(exported,{version:1,passed:1,failed:0,skipped:0,cancelled:0,
    steps:[{step:1,state:'passed',durationMs:12,checks:[{kind:'status-equals',passed:true}]}]});
  assert.ok(!JSON.stringify(exported).includes('PRIVATE'));
});

test('large workspace snapshots only distinct referenced requests and preserves repeated send isolation',async()=>{
  const workspace=fixture();
  const login=workspace.collections[0].requests[0];
  let unusedReads=0,referencedReads=0;
  const original=login.params;
  Object.defineProperty(login,'params',{get(){referencedReads++;return original;},enumerable:true});
  const unused=Array.from({length:1999},(_,i)=>{
    const item=request('unused-'+i,'GET','http://localhost:3000/unused');
    Object.defineProperty(item,'params',{get(){unusedReads++;return [];},enumerable:true});
    return item;
  });
  workspace.collections[0].requests=[...unused,login];
  const def={id:'large-workspace',name:'Large',stopOnFailure:true,steps:[
    {id:'one',requestId:'login',assertions:[],extractions:[]},
    {id:'two',requestId:'login',assertions:[],extractions:[]}]};
  const urls=[];
  const result=await runScenario(def,workspace,async draft=>{
    urls.push(draft.url);draft.url='http://localhost:3000/mutated';
    return response(200,'{}');
  });
  assert.equal(unusedReads,0);assert.equal(referencedReads,2); // spread and explicit params copy
  assert.deepEqual(urls,[login.url,login.url]);assert.equal(result.passed,2);
});
test('scenario definition is frozen at start even when caller changes future rules and steps',async()=>{
  const def={id:'snapshot-plan',name:'Plan',stopOnFailure:true,steps:[
    {id:'one',requestId:'login',assertions:[],extractions:[]},
    {id:'two',requestId:'login',assertions:[{kind:'status-equals',expected:200}],extractions:[]}]};
  let calls=0;
  const result=await runScenario(def,fixture(),async()=>{
    if(++calls===1){def.steps[1].assertions[0].expected=500;def.steps.length=1;def.id='mutated';}
    return response(200,'{}');
  });
  assert.equal(calls,2);assert.equal(result.passed,2);assert.equal(result.scenarioId,'snapshot-plan');
});
test('JSON document is read and parsed once per step for all assertions and captures',async()=>{
  const body=JSON.stringify({payload:'x'.repeat(1024*1024),items:[{id:42}],token:'private-test'});
  let reads=0;
  const def={id:'parse-once',name:'Parse once',stopOnFailure:true,steps:[
    {id:'one',requestId:'login',assertions:Array.from({length:12},()=>({kind:'json-equals',path:'$.items[0].id',expected:42})),
      extractions:Array.from({length:8},(_,i)=>({source:'json',path:'$.token',variable:'token'+i}))},
    {id:'two',requestId:'login',assertions:[],extractions:[]}]};
  let calls=0;
  const result=await runScenario(def,fixture(),async(_draft,env)=>{
    if(++calls===2){assert.equal(env.variables.filter(x=>x.value==='private-test').length,8);return response(200,'{}');}
    const r=response(200,body);Object.defineProperty(r,'body',{get(){reads++;return body;}});return r;
  });
  assert.equal(reads,1);assert.equal(result.passed,2);assert.doesNotMatch(JSON.stringify(result),/private-test|payload/);
});
test('invalid JSON is cached as failure and status-only or binary steps never read body',async()=>{
  for(const [binary,assertions,expectedReads,expectedPassed] of [
    [false,[{kind:'json-exists',path:'$'},{kind:'json-exists',path:'$.a'}],1,0],
    [false,[{kind:'status-equals',expected:200}],0,1],
    [true,[{kind:'json-exists',path:'$'}],0,0]]){
    let reads=0;
    const r=response(200,'invalid');r.binary=binary;Object.defineProperty(r,'body',{get(){reads++;return 'invalid';}});
    const def={id:'lazy',name:'Lazy',stopOnFailure:true,steps:[{id:'one',requestId:'login',assertions,extractions:[]}]};
    const result=await runScenario(def,fixture(),async()=>r);
    assert.equal(reads,expectedReads);assert.equal(result.passed,expectedPassed);
  }
});
test('valid JSON null root remains distinct from malformed input',async()=>{
  const def={id:'null-root',name:'Null',stopOnFailure:true,steps:[{id:'one',requestId:'login',assertions:[
    {kind:'json-exists',path:'$'},{kind:'json-equals',path:'$',expected:null}],extractions:[]}]};
  assert.equal((await runScenario(def,fixture(),async()=>response(200,'null'))).passed,1);
});
test('already cancelled scenario avoids copying saved requests and performs no network calls',async()=>{
  const workspace=fixture();let reads=0,calls=0;
  Object.defineProperty(workspace.collections[0].requests[0],'params',{get(){reads++;return [];}});
  const controller=new AbortController();controller.abort();
  const result=await runScenario(scenario,workspace,async()=>{calls++;return response(200,'{}');},{signal:controller.signal});
  assert.equal(reads,0);assert.equal(calls,0);assert.equal(result.cancelled,1);assert.equal(result.skipped,3);
});
