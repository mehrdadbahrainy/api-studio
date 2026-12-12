import {performance} from 'node:perf_hooks';
export const COLLECTOR_TIMEOUT_MS=45000;
export const COLLECTOR_MAX_ATTEMPTS=2;
export function isCollectorTimeout(error){
 return error?.killed===true&&error?.signal==='SIGTERM'&&error?.code===null;
}
// PowerShell emits this exact terminating error when a process disappears
// between CIM enumeration and Get-Process. Retry the entire snapshot, never
// accept a partial tree. All identity and metric validation still applies.
export function isCollectorProcessExit(error){
 return error?.code===1 && typeof error.stderr==='string' &&
   /FullyQualifiedErrorId\s*:\s*Owned process exited during collection\s*$/m.test(error.stderr);
}
export async function collectWithRetry(run,{now=()=>performance.now(),onAttempt=()=>{}}={}){
 const attempts=[];
 for(let attempt=1;attempt<=COLLECTOR_MAX_ATTEMPTS;attempt++){
  const start=now();
  try{
   const value=await run();
   const record={attempt,elapsedMs:now()-start,status:'success'};
   attempts.push(record);onAttempt(record);
   return {value,attempts};
  }catch(error){
   const timeout=isCollectorTimeout(error);
   const ancestry=error instanceof ProcessAncestryError&&error.details.reason==='parent-newer-than-child';
   const exited=isCollectorProcessExit(error);
   const transient=ancestry||exited;
   const record={attempt,elapsedMs:now()-start,status:timeout?'timeout':ancestry?'unstable-ancestry':exited?'process-exited':'error',...(error instanceof ProcessAncestryError?{ancestry:error.details}:{})};
   attempts.push(record);onAttempt(record);
   if((!timeout&&!transient)||attempt===COLLECTOR_MAX_ATTEMPTS)throw new Error('Native process collection failed: '+record.status+' at attempt '+attempt,{cause:error});
  }
 }
 throw Error('Unreachable collector retry state');
}
export class ProcessAncestryError extends Error{
 constructor(reason,child,parent){
  super('Invalid native process ancestry: '+reason);
  this.name='ProcessAncestryError';
  const identity=p=>p?{pid:p.pid,parentPid:p.parentPid,kind:p.kind,startedAtUnixMs:p.startedAtUnixMs}:null;
  this.details={reason,child:identity(child),parent:identity(parent)};
 }
}
export function validateNativeProcesses(processes,rootPid){
 if(!Array.isArray(processes)||!processes.some(p=>p.pid===rootPid&&p.kind==='host')||!processes.some(p=>p.kind==='webview-renderer'))throw Error('Missing host or WebView2 renderer in owned process tree');
 const ids=new Set();
 for(const p of processes){
  if(!Number.isInteger(p.pid)||p.pid<=0||ids.has(p.pid)||!Number.isInteger(p.parentPid)||p.parentPid<0||typeof p.kind!=='string'||!Number.isFinite(p.startedAtUnixMs)||p.startedAtUnixMs<=0)throw Error('Invalid native process identity');
  ids.add(p.pid);
  for(const k of ['privateBytes','workingSetBytes','handles','threads'])if(!Number.isFinite(p[k])||p[k]<0)throw Error('Invalid native process metric '+k);
 }
 const host=processes.find(p=>p.pid===rootPid);
 for(const p of processes){
  if(p===host)continue;
  const seen=new Set([p.pid]);let current=p;
  while(current.pid!==rootPid){
   const parent=processes.find(x=>x.pid===current.parentPid);
   if(!parent)throw new ProcessAncestryError('missing-parent',current,parent);
   if(seen.has(parent.pid))throw new ProcessAncestryError('cycle',current,parent);
   if(parent.startedAtUnixMs>current.startedAtUnixMs)throw new ProcessAncestryError('parent-newer-than-child',current,parent);
   seen.add(parent.pid);current=parent;
  }
 }
 return processes;
}
