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
