// Synthetic CI snapshots only. Never write raw heap snapshots to disk or logs.
// Snapshot names for string/code/number nodes are omitted from reports.
const MAX_SNAPSHOT_BYTES=128*1024*1024;
export async function captureSnapshot(session){
 let bytes=0,overflow=false;const chunks=[];
 const receive=({chunk})=>{
  bytes+=Buffer.byteLength(chunk);
  if(bytes>MAX_SNAPSHOT_BYTES){overflow=true;chunks.length=0;return;}
  if(!overflow)chunks.push(chunk);
 };
 session.on('HeapProfiler.addHeapSnapshotChunk',receive);
 try{
  await session.send('HeapProfiler.collectGarbage');
  await session.send('HeapProfiler.collectGarbage');
  await session.send('HeapProfiler.takeHeapSnapshot',{reportProgress:false});
  if(overflow)throw Error('Heap snapshot exceeds diagnostic budget');
  return JSON.parse(chunks.join(''));
 }finally{session.off('HeapProfiler.addHeapSnapshotChunk',receive);}
}
function graph(snapshot){
 const {meta}=snapshot.snapshot;
 const nf=meta.node_fields,ef=meta.edge_fields,nt=meta.node_types[nf.indexOf('type')],et=meta.edge_types[ef.indexOf('type')];
 const {nodes,edges,strings}=snapshot;
 const n=nf.length,e=ef.length;
 const ni=Object.fromEntries(nf.map((f,i)=>[f,i])),ei=Object.fromEntries(ef.map((f,i)=>[f,i]));
 if(!n||!e||nodes.length%n||edges.length%e||!nt||!et||['type','name','id','self_size','edge_count'].some(k=>ni[k]===undefined)||['type','to_node'].some(k=>ei[k]===undefined))throw Error('Unsupported heap snapshot schema');
 const count=nodes.length/n,starts=new Uint32Array(count+1);
 for(let i=0;i<count;i++)starts[i+1]=starts[i]+nodes[i*n+ni.edge_count]*e;
 if(starts[count]!==edges.length)throw Error('Inconsistent snapshot edge count');
 const type=i=>nt[nodes[i*n+ni.type]];
 const name=i=>['object','native','closure','synthetic','hidden','array'].includes(type(i))?String(strings[nodes[i*n+ni.name]]??'').slice(0,100):'';
 const label=i=>type(i)+(name(i)?':'+name(i):'');
 const id=i=>nodes[i*n+ni.id],size=i=>nodes[i*n+ni.self_size];
 return {count,starts,edges,e,n,ei,et,label,id,size};
}
export function snapshotIndex(snapshot){
 const g=graph(snapshot),ids=new Set(),groups=new Map();
 for(let i=0;i<g.count;i++){
  ids.add(g.id(i));const label=g.label(i),v=groups.get(label)??{count:0,bytes:0};
  v.count++;v.bytes+=g.size(i);groups.set(label,v);
 }
 return {ids,groups};
}
export function compareSnapshots(before,after,trackedLabels=[]){
 const g=graph(after),groups=new Map(),newGroups=new Map();
 // One breadth-first traversal from the synthetic root, excluding weak edges.
 // These are shortest observed strong-reference paths, not dominators or retained sizes.
 const prev=new Int32Array(g.count);prev.fill(-2);prev[0]=-1;
 const via=new Uint8Array(g.count),queue=new Uint32Array(g.count);
 let head=0,tail=1;queue[0]=0;
 while(head<tail){
  const i=queue[head++];
  for(let p=g.starts[i];p<g.starts[i+1];p+=g.e){
   const kind=g.edges[p+g.ei.type],to=g.edges[p+g.ei.to_node]/g.n;
   if(g.et[kind]==='weak')continue;
   if(!Number.isInteger(to)||to<0||to>=g.count)throw Error('Invalid heap edge target');
   if(prev[to]!==-2)continue;
   prev[to]=i;via[to]=kind;queue[tail++]=to;
  }
 }
 for(let i=0;i<g.count;i++){
  const label=g.label(i),v=groups.get(label)??{count:0,bytes:0};
  v.count++;v.bytes+=g.size(i);groups.set(label,v);
  if(before.ids.has(g.id(i)))continue;
  const a=newGroups.get(label)??{count:0,bytes:0,example:i};
  a.count++;a.bytes+=g.size(i);
  if(prev[a.example]===-2&&prev[i]!==-2)a.example=i;
  newGroups.set(label,a);
 }
 const path=i=>{
  if(prev[i]===-2)return null;
  const result=[];let steps=0;
  while(i>=0&&steps++<40){result.push({node:g.label(i),via:prev[i]>=0?g.et[via[i]]:null});i=prev[i];}
  return {truncated:i>=0,nodes:result.reverse()};
 };
 const changes=[...new Set([...before.groups.keys(),...groups.keys()])].map(label=>{
  const a=before.groups.get(label)??{count:0,bytes:0},b=groups.get(label)??{count:0,bytes:0},added=newGroups.get(label);
  return {label,countDelta:b.count-a.count,selfBytesDelta:b.bytes-a.bytes,newCount:added?.count??0,newSelfBytes:added?.bytes??0,exampleStrongPath:added?path(added.example):null};
 });
 return {tracked:Object.fromEntries(trackedLabels.map(label=>[label,changes.find(x=>x.label===label)??{label,countDelta:0,selfBytesDelta:0,newCount:0,newSelfBytes:0,exampleStrongPath:null}])),beforeNodes:before.ids.size,afterNodes:g.count,strongReachableNodes:tail,topByBytes:changes.filter(x=>x.selfBytesDelta>0).sort((a,b)=>b.selfBytesDelta-a.selfBytesDelta).slice(0,20),topByCount:changes.filter(x=>x.countDelta>0).sort((a,b)=>b.countDelta-a.countDelta).slice(0,20)};
}
