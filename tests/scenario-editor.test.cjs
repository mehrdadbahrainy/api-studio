const {test}=require('node:test');
const assert=require('node:assert/strict');
const {initialWorkspace}=require('../.test-dist/models.js');
const {newScenario,newScenarioStep,defaultAssertion,changeExtraction,parseExpected,scenarioDirty,moveStep,removeStep,validatedScenario,upsertScenario,persistScenarioChange}=require('../.test-dist/scenario-editor.js');
test('new scenario requires saved request and respects capacity',()=>{
 const w=initialWorkspace();const s=newScenario(w);assert.equal(s.steps[0].requestId,w.collections[0].requests[0].id);assert.equal(s.stopOnFailure,true);
 w.scenarios=Array.from({length:100},(_,i)=>({...s,id:'s'+i}));assert.throws(()=>newScenario(w),/limit/);
 w.scenarios=[];w.collections=[];assert.throws(()=>newScenario(w),/Save at least one/);
});
test('all assertion defaults preserve type-specific fields',()=>{
 assert.deepEqual(defaultAssertion('status-equals'),{kind:'status-equals',expected:200});
 assert.deepEqual(defaultAssertion('json-equals'),{kind:'json-equals',path:'$.ok',expected:true});
 assert.deepEqual(defaultAssertion('json-exists'),{kind:'json-exists',path:'$.id'});
 assert.deepEqual(defaultAssertion('header-contains'),{kind:'header-contains',name:'content-type',expected:'application/json'});
 assert.deepEqual(defaultAssertion('duration-below'),{kind:'duration-below',milliseconds:30000});
});
test('changing extraction type keeps variable and secrecy but drops obsolete fields',()=>{
 const first={source:'json',path:'$.private',variable:'key',secret:true};const header=changeExtraction('header',first);
 assert.deepEqual(header,{source:'header',name:'x-request-id',variable:'key',secret:true});
 assert.deepEqual(changeExtraction('status',header),{source:'status',variable:'key',secret:true});
 assert.deepEqual(changeExtraction('json',header),{source:'json',path:'$.token',variable:'key',secret:true});
 assert.equal(first.path,'$.private');
});
test('expected values distinguish typed literals and strings',()=>{
 for(const [raw,value] of [['true',true],['false',false],['null',null],['42',42],['-2.5',-2.5],['001','001'],['placed','placed'],['',''],['1e2','1e2']])assert.equal(parseExpected(raw),value);
 assert.equal(parseExpected('9'.repeat(400)),'9'.repeat(400));
});
test('step reorder rejects invalid indices and final step cannot be removed',()=>{
 const s=[newScenarioStep('one'),newScenarioStep('two')];assert.equal(moveStep(s,0,-1),false);assert.equal(moveStep(s,-1,1),false);
 assert.equal(moveStep(s,0,1),true);assert.deepEqual(s.map(x=>x.requestId),['two','one']);
 assert.equal(removeStep(s,-1),false);assert.equal(removeStep(s,1),true);assert.equal(removeStep(s,0),false);
});
test('save validates references, canonicalizes draft and replaces only matching definition',()=>{
 const w=initialWorkspace(),s=newScenario(w);w.scenarios=[s];const edited={...s,name:' Updated '};
 const next=upsertScenario(w,edited);assert.equal(next.length,1);assert.equal(next[0].name,'Updated');assert.equal(w.scenarios[0].name,'New scenario');
 assert.equal(scenarioDirty(s,s),false);assert.equal(scenarioDirty(edited,s),true);assert.equal(scenarioDirty(s),true);
 assert.throws(()=>validatedScenario(w,{...s,steps:[newScenarioStep('missing')]}),/missing saved request/);
});
test('failed or rejected persistence restores exact original definitions; success commits',async()=>{
 const w=initialWorkspace(),s=newScenario(w);w.scenarios=[s];const original=w.scenarios,next=upsertScenario(w,{...s,name:'Updated'});
 assert.equal(await persistScenarioChange(w,next,async()=>false),false);assert.equal(w.scenarios,original);
 assert.equal(await persistScenarioChange(w,next,async()=>{throw Error('disk');}),false);assert.equal(w.scenarios,original);
 assert.equal(await persistScenarioChange(w,next,async()=>true),true);assert.equal(w.scenarios,next);
});
