const {test}=require('node:test');
const assert=require('node:assert/strict');
test('renderer memory sampling requests explicit GC and validates all counters',async()=>{
 const {collectRendererSample}=await import('./memory/renderer-metrics.mjs');
 const calls=[];
 const session={send:async name=>{calls.push(name);return name==='Runtime.getHeapUsage'?{usedSize:100,totalSize:200}:name==='Memory.getDOMCounters'?{documents:1,nodes:20,jsEventListeners:3}:{};}};
 assert.deepEqual(await collectRendererSample(session,'warm'),{label:'warm',heapUsedBytes:100,heapTotalBytes:200,documents:1,nodes:20,listeners:3});
 assert.deepEqual(calls,['HeapProfiler.collectGarbage','HeapProfiler.collectGarbage','Runtime.getHeapUsage','Memory.getDOMCounters']);
 await assert.rejects(collectRendererSample({send:async()=>({})},'invalid'),/Invalid memory metric/);
});
test('memory summary preserves signed deltas and peaks',async()=>{
 const {summarizeSamples}=await import('./memory/renderer-metrics.mjs');
 const s=[{heapUsedBytes:100,documents:1,nodes:20,listeners:3},{heapUsedBytes:200,documents:2,nodes:30,listeners:5},{heapUsedBytes:90,documents:1,nodes:19,listeners:3}];
 assert.deepEqual(summarizeSamples(s).heapUsedBytes,{baseline:100,final:90,delta:-10,peak:200});
 assert.throws(()=>summarizeSamples([]),/two samples/);
});

test('diagnostic increments distinguish steady accumulation from a plateau',async()=>{
 const {batchDelta}=await import('./memory/renderer-metrics.mjs');
 assert.deepEqual(batchDelta([{nodes:10},{nodes:12},{nodes:14}],'nodes'),{initial:10,final:14,delta:4,increments:[2,2]});
 assert.deepEqual(batchDelta([{nodes:10},{nodes:12},{nodes:12}],'nodes').increments,[2,0]);
 assert.throws(()=>batchDelta([{nodes:10},{nodes:NaN}],'nodes'),/Invalid diagnostic metric/);
});

test('detached node census exposes counts only and explicitly handles unsupported protocol',async()=>{
 const {collectDetachedNodeSummary}=await import('./memory/renderer-metrics.mjs');
 const result=await collectDetachedNodeSummary({send:async()=>({detachedNodes:[{treeNode:{nodeName:'BUTTON',nodeValue:'secret'},retainedNodeIds:[1,2]}]})});
 assert.equal(result.roots,1);assert.equal(result.retainedIds,2);assert.equal(result.types.BUTTON,1);
 assert.equal(JSON.stringify(result).includes('secret'),false);
 assert.deepEqual(await collectDetachedNodeSummary({send:async()=>{throw Error('Method not found');}}),{available:false});
 await assert.rejects(collectDetachedNodeSummary({send:async()=>({})}),/Invalid detached/);
});

test('growth windows use actual cycle intervals and preserve shrinking slopes',async()=>{
 const {growthWindows}=await import('./memory/renderer-metrics.mjs');
 assert.deepEqual(growthWindows([{cycle:0,nodes:100},{cycle:10,nodes:120},{cycle:50,nodes:110}],'nodes'),{earlyPerCycle:2,latePerCycle:-0.25,delta:10});
 assert.throws(()=>growthWindows([{cycle:0,nodes:1},{cycle:0,nodes:2},{cycle:2,nodes:3}],'nodes'),/Invalid growth/);
 assert.throws(()=>growthWindows([{cycle:0,nodes:1}],'nodes'),/three samples/);
});
