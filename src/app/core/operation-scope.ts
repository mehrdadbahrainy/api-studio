/** A component-owned cancellation scope. Closing is idempotent and aborts
 * pending work without affecting another component's scope. */
export class OperationScope {
  private readonly controller=new AbortController();
  get signal():AbortSignal{return this.controller.signal;}
  get closed():boolean{return this.signal.aborted;}
  close():void{this.controller.abort();}
  /** Link a cancellable operation; dispose its parent listener on completion. */
  operation():{controller:AbortController;release:()=>void}{
    const controller=new AbortController();
    const abort=()=>controller.abort();
    if(this.closed)abort();else this.signal.addEventListener('abort',abort,{once:true});
    return {controller,release:()=>this.signal.removeEventListener('abort',abort)};
  }
}
