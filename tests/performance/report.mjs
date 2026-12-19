import {mkdir,writeFile} from 'node:fs/promises';
import {cpus,totalmem} from 'node:os';
export function stats(samplesMs){
 const s=[...samplesMs].sort((a,b)=>a-b);
 if(!s.length)return {count:0,samplesMs};
 const q=p=>s[Math.max(0,Math.ceil(p*s.length)-1)];
 return {count:s.length,minMs:s[0],medianMs:q(.5),p95Ms:q(.95),maxMs:s.at(-1),meanMs:s.reduce((a,b)=>a+b,0)/s.length,samplesMs};
}
export async function writePerformance(name,values,extra={}){
 const report={schemaVersion:1,name,node:process.version,platform:process.platform,arch:process.arch,logicalCpus:cpus().length,cpuModel:cpus()[0]?.model,totalMemoryBytes:totalmem(),commit:process.env.GITHUB_SHA??null,runId:process.env.GITHUB_RUN_ID??null,measurements:Object.fromEntries(Object.entries(values).map(([k,v])=>[k,stats(v)])),...extra};
 await mkdir('test-results/performance',{recursive:true});await writeFile('test-results/performance/'+name+'.json',JSON.stringify(report,null,2)+'\n');console.log('PERFORMANCE_BASELINE '+JSON.stringify(report));
}
