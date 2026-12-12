export interface DialogRequest {
  readonly title:string;
  readonly message:string;
  readonly initialValue?:string;
  readonly acceptLabel:string;
  readonly cancelLabel:string;
}
export class DialogController {
  request:DialogRequest|null=null;
  value='';
  private settle:((value:string|null)=>void)|null=null;
  private disposed=false;
  private releaseAbort:(()=>void)|null=null;
  ask(request:DialogRequest,signal?:AbortSignal):Promise<string|null>{
    if(this.disposed || this.settle || signal?.aborted)return Promise.resolve(null);
    this.request=Object.freeze({...request});this.value=request.initialValue??'';
    return new Promise(resolve=>{
      this.settle=resolve;
      if(signal){
        const abort=()=>this.cancel();
        signal.addEventListener('abort',abort,{once:true});
        this.releaseAbort=()=>signal.removeEventListener('abort',abort);
      }
    });
  }
  async confirm(message:string,title='Confirm action',acceptLabel='Confirm',cancelLabel='Cancel',signal?:AbortSignal):Promise<boolean>{
    const answer=await this.ask({title,message,acceptLabel,cancelLabel},signal);
    return answer!==null && !this.disposed && !signal?.aborted;
  }
  async prompt(message:string,initialValue:string,signal?:AbortSignal):Promise<string|null>{
    const answer=await this.ask({title:'Enter value',message,initialValue,acceptLabel:'Confirm',cancelLabel:'Cancel'},signal);
    return this.disposed||signal?.aborted?null:answer;
  }
  accept():void{this.finish(this.value);}
  cancel():void{this.finish(null);}
  dispose():void{this.disposed=true;this.cancel();}
  private finish(value:string|null):void{
    const settle=this.settle;
    this.releaseAbort?.();this.releaseAbort=null;
    this.settle=null;this.request=null;this.value='';
    settle?.(value);
  }
}
