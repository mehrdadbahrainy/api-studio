/** Coalesce UI autosave requests before snapshot allocation. One active write,
 * one dirty bit, no promise or callback per keystroke. Exact operations first
 * absorb pending autosaves into their complete workspace snapshot. */
export class PersistenceCoordinator {
  private active:Promise<boolean>|null=null;
  private dirty=false;
  private exact=false;
  private closed=false;
  private lastSucceeded=true;
  constructor(private readonly write:()=>Promise<boolean>){}
  get pending():boolean{return !!this.active||this.dirty||this.exact;}
  request():void{
    if(this.closed)return;
    this.dirty=true;
    if(!this.active&&!this.exact)this.start();
  }
  private start():void{
    this.dirty=false;
    // Start synchronously so an exact mutation in the next event cannot leak into this snapshot.
    let run:Promise<boolean>;
    try{run=this.write().catch(()=>false);}catch{run=Promise.resolve(false);}
    this.active=run;
    void run.then(ok=>{
      this.lastSucceeded=ok;
      if(this.active!==run)return;
      this.active=null;
      if(this.dirty&&!this.exact&&!this.closed)this.start();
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
      this.dirty=false;
      this.lastSucceeded=await write();
      return this.lastSucceeded;
    }catch{this.lastSucceeded=false;return false;}
    finally{
      this.exact=false;
      if(this.dirty&&!this.closed&&!this.active)this.start();
    }
  }
  /** Complete accepted autosaves before switching protection modes. */
  async flush():Promise<boolean>{
    if(this.exact)return false;
    while(this.active)await this.active;
    return this.lastSucceeded&&!this.dirty;
  }
  close():void{this.closed=true;this.dirty=false;}
}
