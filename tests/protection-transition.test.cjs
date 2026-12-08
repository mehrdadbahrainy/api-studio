const {test}=require('node:test');
const assert=require('node:assert/strict');
const {transitionProtection,cleanupPasswordlessCopy}=require('../.test-dist/protection-transition.js');
const {UncertainCommitError}=require('../.test-dist/verified-write.js');
function fixture(enabled,fail){
 let marker=!enabled,canonical='old',dest=false,old=true,events=[];
 const port={
  prepare:async()=>{events.push('prepare');if(fail==='prepare')throw Error('prepare');dest=true;return 'new';},
  readMode:async()=>{if(fail==='verify'&&events.includes('marker'))throw Error('read');return marker;},
  writeMode:async value=>{events.push('marker');if(fail==='marker')throw Error('marker');marker=value;},
  committed:vault=>{events.push('commit');canonical=vault;},
  ...(enabled?{cleanup:async()=>{events.push('cleanup');if(fail==='cleanup')throw Error('cleanup');old=false;}}:{})
 };
 return {port,state:()=>({marker,canonical,dest,old,events})};
}
for(const enabled of [true,false]){
 test('destination preparation failure leaves old mode canonical '+enabled,async()=>{
  const f=fixture(enabled,'prepare');await assert.rejects(transitionProtection(enabled,f.port),/prepare/);
  assert.deepEqual(f.state(),{marker:!enabled,canonical:'old',dest:false,old:true,events:['prepare']});
 });
 test('marker failure retains old writer and verified destination '+enabled,async()=>{
  const f=fixture(enabled,'marker');await assert.rejects(transitionProtection(enabled,f.port),/marker/);
  assert.deepEqual(f.state(),{marker:!enabled,canonical:'old',dest:true,old:true,events:['prepare','marker']});
 });
 test('uncertain marker never publishes or cleans previous copy '+enabled,async()=>{
  const f=fixture(enabled,'verify');await assert.rejects(transitionProtection(enabled,f.port),UncertainCommitError);
  assert.deepEqual(f.state(),{marker:enabled,canonical:'old',dest:true,old:true,events:['prepare','marker']});
 });
 test('successful transition publishes only after verified mode '+enabled,async()=>{
  const f=fixture(enabled);assert.equal(await transitionProtection(enabled,f.port),'committed');
  assert.deepEqual(f.state(),{marker:enabled,canonical:'new',dest:true,old:!enabled,events:enabled?['prepare','marker','commit','cleanup']:['prepare','marker','commit']});
 });
}
test('cleanup failure after commit keeps new canonical writer',async()=>{
 const f=fixture(true,'cleanup');assert.equal(await transitionProtection(true,f.port),'cleanup-required');
 assert.deepEqual(f.state(),{marker:true,canonical:'new',dest:true,old:true,events:['prepare','marker','commit','cleanup']});
});
test('startup cleanup is idempotent and reports failure without deleting unrelated state',async()=>{
 let exists=true,calls=0;
 const remove=async()=>{calls++;if(calls===1)throw Error('denied');exists=false;};
 assert.equal(await cleanupPasswordlessCopy(async()=>exists,remove),false);
 assert.equal(await cleanupPasswordlessCopy(async()=>exists,remove),true);
 assert.equal(await cleanupPasswordlessCopy(async()=>exists,remove),true);
 assert.equal(calls,2);
});
