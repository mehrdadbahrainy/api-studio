/** Coalesce UI autosaves before snapshot allocation. Ordinary requests remain
 * immediate. Only explicitly opted-in history requests may wait for a batch.
 * Exact writes and flush barriers absorb pending history without changing
 * the underlying verified storage protocol. */
export class PersistenceCoordinator {
  private active:Promise<boolean>|null=null;
  private dirty=false;
  private immediate=false;
  private historyCount=0;
  private timer:ReturnType<typeof setTimeout>|null=null;
  private exact=false;
  private closed=false;
  private lastSucceeded=true;
  constructor(private readonly write:()=>Promise<boolean>,private readonly historyBatch?:{maxCount:number;maxDelayMs:number}){
    if(historyBatch&&(!Number.isInteger(historyBatch.maxCount)||historyBatch.maxCount<1||historyBatch.maxCount>10||
      !Number.isFinite(historyBatch.maxDelayMs)||historyBatch.maxDelayMs<1||historyBatch.maxDelayMs>3000))
      throw new Error('Invalid history batch policy.');
  }
  get pending():boolean{return !!this.active||this.dirty||this.exact;}
  request():void{
    if(this.closed)return;
    this.dirty=true;this.immediate=true;this.cancelTimer();
    this.maybeStart();
  }
  requestHistory():void{
    if(this.closed)return;
    if(!this.historyBatch){this.request();return;}
    this.dirty=true;this.historyCount++;
    if(this.historyCount>=this.historyBatch.maxCount){
      this.immediate=true;this.cancelTimer();
    }else if(!this.immediate&&this.timer===null){
      this.timer=setTimeout(()=>{
        this.timer=null;
        if(this.closed||!this.dirty)return;
        this.immediate=true;this.maybeStart();
      },this.historyBatch.maxDelayMs);
    }
    this.maybeStart();
  }
  private cancelTimer():void{
    if(this.timer!==null){clearTimeout(this.timer);this.timer=null;}
  }
  private resetDirty():void{
    this.cancelTimer();this.dirty=false;this.immediate=false;this.historyCount=0;
  }
  private maybeStart():void{
    if(this.dirty&&this.immediate&&!this.active&&!this.exact&&!this.closed)this.start();
  }
  private start():void{
    this.resetDirty();
    // Snapshot synchronously before a following exact mutation.
    let run:Promise<boolean>;
    try{run=this.write().catch(()=>false);}catch{run=Promise.resolve(false);}
    this.active=run;
    void run.then(ok=>{
      this.lastSucceeded=ok;
      if(this.active!==run)return;
      this.active=null;
      this.maybeStart();
    });
  }
  /** Exact write is authoritative and includes every edit up to invocation.
   * The UI must exclude concurrent structural mutations while this awaits. */
  async commit(write:()=>Promise<boolean>):Promise<boolean>{
    if(this.closed||this.exact)return false;
    this.exact=true;
    try{
      const prior=this.active;if(prior)await prior;
      if(this.closed)return false;
      this.resetDirty();
      this.lastSucceeded=await write();
      return this.lastSucceeded;
    }catch{this.lastSucceeded=false;return false;}
    finally{
      this.exact=false;
      this.maybeStart();
    }
  }
  /** Drain accepted history and autosaves before switching protection modes. */
  async flush():Promise<boolean>{
    if(this.exact)return false;
    while(!this.closed&&(this.active||this.dirty)){
      if(this.exact)return false;
      if(this.dirty){this.immediate=true;this.cancelTimer();this.maybeStart();}
      if(this.active)await this.active;
    }
    if(this.active)await this.active;
    return !this.exact&&this.lastSucceeded&&!this.dirty;
  }
  close():void{this.closed=true;this.resetDirty();}
}
