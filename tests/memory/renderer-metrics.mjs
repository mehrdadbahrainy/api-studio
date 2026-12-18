// CDP heap counters describe the current Chromium renderer, not native RSS.
export async function collectRendererSample(session, label){
  await session.send('HeapProfiler.collectGarbage');
  await session.send('HeapProfiler.collectGarbage');
  const heap=await session.send('Runtime.getHeapUsage');
  const dom=await session.send('Memory.getDOMCounters');
  const sample={label,heapUsedBytes:heap.usedSize,heapTotalBytes:heap.totalSize,documents:dom.documents,nodes:dom.nodes,listeners:dom.jsEventListeners};
  for(const [key,value] of Object.entries(sample)){
    if(key!=='label'&&(!Number.isFinite(value)||value<0))throw Error('Invalid memory metric: '+key);
  }
  return sample;
}
export function summarizeSamples(samples){
  if(samples.length<2)throw Error('At least two samples required');
  const first=samples[0],last=samples.at(-1),metrics=['heapUsedBytes','documents','nodes','listeners'];
  return Object.fromEntries(metrics.map(key=>[key,{baseline:first[key],final:last[key],delta:last[key]-first[key],peak:Math.max(...samples.map(s=>s[key]))}]));
}

/** Count connected DOM nodes without retaining any remote element handles.
 * CDP counters include detached nodes and other documents in the renderer. */
export async function collectConnectedNodes(page){
  return page.evaluate(()=>{
    let count=0;
    const walker=document.createTreeWalker(document,NodeFilter.SHOW_ALL);
    while(walker.nextNode())count++;
    return count+1;
  });
}
export function batchDelta(samples,key){
  if(samples.length<2)throw Error('At least two samples required');
  const values=samples.map(s=>s[key]);
  if(values.some(v=>!Number.isFinite(v)))throw Error('Invalid diagnostic metric: '+key);
  return {initial:values[0],final:values.at(-1),delta:values.at(-1)-values[0],increments:values.slice(1).map((v,i)=>v-values[i])};
}

export async function collectDetachedNodeSummary(session){
  try{
    const result=await session.send('DOM.getDetachedDomNodes');
    if(!Array.isArray(result.detachedNodes))throw Error('Invalid detached node response');
    const types=Object.create(null);
    let retainedIds=0;
    for(const entry of result.detachedNodes){
      const name=entry.treeNode?.nodeName??'unknown';
      types[name]=(types[name]??0)+1;
      retainedIds+=entry.retainedNodeIds?.length??0;
    }
    return {available:true,roots:result.detachedNodes.length,retainedIds,types};
  }catch(error){
    if(/not found|wasn't found|not supported|Method not found/i.test(String(error)))return {available:false};
    throw error;
  }
}

/** Compare the late measurement window with the early window in bytes/cycle.
 * A declining rate is evidence of settling, not proof of no memory leak. */
export function growthWindows(samples,key){
  if(samples.length<3)throw Error('At least three samples required');
  for(let i=0;i<samples.length;i++){
    const s=samples[i];
    if(!Number.isFinite(s[key])||!Number.isInteger(s.cycle)||s.cycle<0||(i&&s.cycle<=samples[i-1].cycle))throw Error('Invalid growth sample');
  }
  const first=samples[0],middle=samples[Math.floor((samples.length-1)/2)],last=samples.at(-1);
  return {earlyPerCycle:(middle[key]-first[key])/(middle.cycle-first.cycle),latePerCycle:(last[key]-middle[key])/(last.cycle-middle.cycle),delta:last[key]-first[key]};
}
