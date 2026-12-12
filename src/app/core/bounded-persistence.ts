import {UncertainCommitError} from './verified-write';
export type PersistenceMode='exact'|'autosave';
interface Batch<T>{
  snapshot:T;
  mode:PersistenceMode;
  promise:Promise<void>;
  resolve:()=>void;
  reject:(error:unknown)=>void;
}
function batch<T>(snapshot:T,mode:PersistenceMode):Batch<T>{
  let resolve!:()=>void,reject!:(error:unknown)=>void;
  const promise=new Promise<void>((ok,fail)=>{resolve=ok;reject=fail;});
  return {snapshot,mode,promise,resolve,reject};
}
/** One active write and one waiting snapshot. Exact writes are never replaced.
 * Waiting autosaves share completion of the newest accepted complete snapshot.
 * Saturated exact slots reject new work explicitly. */
export class BoundedPersistenceQueue<T>{
  private active=false;
  private uncertain:UncertainCommitError|null=null;
  private waiting:Batch<T>|null=null;
  private latest:Promise<void>=Promise.resolve();
  constructor(private readonly write:(snapshot:T)=>Promise<void>){}
  get pendingSnapshots():number{return Number(this.active)+Number(this.waiting!==null);}
  enqueue(snapshot:T,mode:PersistenceMode='exact'):Promise<void>{
    return this.enqueueSnapshot(()=>snapshot,mode);
  }
  enqueueSnapshot(prepare:()=>T,mode:PersistenceMode='exact'):Promise<void>{
    if(this.uncertain)return Promise.reject(this.uncertain);
    if(this.waiting?.mode==='exact')return Promise.reject(new Error('Workspace save queue is busy. Retry after the current save.'));
    let snapshot:T;
    try{snapshot=prepare();}catch(error){return Promise.reject(error);}
    if(this.waiting){
      this.waiting.snapshot=snapshot;this.waiting.mode=mode;
      return this.waiting.promise;
    }
    const next=batch(snapshot,mode);
    this.latest=next.promise;
    if(this.active)this.waiting=next;
    else{this.active=true;void this.drain(next);}
    return next.promise;
  }
  private async drain(first:Batch<T>):Promise<void>{
    let current:Batch<T>|null=first;
    while(current){
      try{await this.write(current.snapshot);current.resolve();}
      catch(error){
        current.reject(error);
        if(error instanceof UncertainCommitError){
          this.uncertain=error;
          this.waiting?.reject(error);this.waiting=null;
        }
      }
      current=this.waiting;this.waiting=null;
    }
    this.active=false;
  }
  /** Barrier for work accepted at the moment of this call. */
  flush():Promise<void>{return this.uncertain?Promise.reject(this.uncertain):this.latest;}
}
