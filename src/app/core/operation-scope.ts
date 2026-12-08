/** A component-owned cancellation scope. Closing is idempotent and aborts
 * pending work without affecting another component's scope. */
export class OperationScope {
  private readonly controller=new AbortController();
  get signal():AbortSignal{return this.controller.signal;}
  private disposed=false;
  get closed():boolean{return this.disposed;}
  close():void{
    if(this.disposed)return;
    this.disposed=true;
    this.controller.abort();
  }
  /** Publish UI state only while owner is live. Cleanup/rollback belongs outside this gate. */
  publish(action:()=>void):boolean{
    if(this.disposed)return false;
    action();return true;
  }
  /** Link a cancellable operation; dispose its parent listener on completion. */
  operation():{controller:AbortController;release:()=>void}{
    const controller=new AbortController();
    const abort=()=>controller.abort();
    if(this.closed)abort();else this.signal.addEventListener('abort',abort,{once:true});
    return {controller,release:()=>this.signal.removeEventListener('abort',abort)};
  }
}

/** A single-flight lease spans approval, execution and cleanup, not only I/O.
 * Closing the owner prevents new leases; an outstanding lease releases once. */
export class ExclusiveOperation {
  private active=false;
  constructor(private readonly scope:OperationScope){}
  get busy():boolean{return this.active;}
  acquire(): (()=>void)|null {
    if(this.active||this.scope.closed)return null;
    this.active=true;let released=false;
    return ()=>{if(!released){released=true;this.active=false;}};
  }
}
