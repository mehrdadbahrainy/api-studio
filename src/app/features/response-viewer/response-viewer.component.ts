import {Component,Input,Output,EventEmitter,OnChanges,OnDestroy,SimpleChanges,inject} from '@angular/core';
import {CommonModule} from '@angular/common';
import {HttpResult,ResponseTab} from '../../core/models';
import {ResponseMode,ResponsePreview,responsePreview,responseFileName,responseClipboardText,responseStatusClass,canExportResponse} from '../../core/response-viewer';
import {readableBytes} from '../../core/request-utils';
import {OperationScope} from '../../core/operation-scope';
import {exportFile,ExportPreparationError} from '../../core/download';
import {DialogService} from '../../shared/dialog/dialog.service';

@Component({selector:'app-response-viewer',standalone:true,imports:[CommonModule],
 templateUrl:'./response-viewer.component.html'})
export class ResponseViewerComponent implements OnChanges,OnDestroy {
  @Input({required:true}) tabKey='';
  @Input() response:HttpResult|null=null;
  @Input() responseNotice='';
  @Input() retainedBytes=0;
  @Input() budgetBytes=0;
  @Output() clearResponse=new EventEmitter<void>();
  @Output() clearAll=new EventEmitter<void>();
  @Input() responseTab:ResponseTab='body';
  @Input() responseMode:ResponseMode='formatted';
  @Input() running=false;
  @Input() error='';
  @Output() tabChange=new EventEmitter<ResponseTab>();
  @Output() modeChange=new EventEmitter<ResponseMode>();
  @Output() notice=new EventEmitter<string>();
  private readonly dialogs=inject(DialogService);
  private readonly scope=new OperationScope();
  private tabScope=new OperationScope();
  ngOnDestroy():void{this.scope.close();this.tabScope.close();this.response=null;this.currentResponsePreview=null;}
  readonly bytes=readableBytes;
  currentResponsePreview:ResponsePreview|null=null;
  ngOnChanges(changes:SimpleChanges):void{
    if(this.scope.closed)return;
    if(changes['tabKey']){this.tabScope.close();this.tabScope=new OperationScope();}
    if(!changes['tabKey']&&!changes['response']&&!changes['responseTab']&&!changes['responseMode'])return;
    this.currentResponsePreview=this.response && this.responseTab==='body'?responsePreview(this.response,this.responseMode):null;
  }
  responseStatus():string{return responseStatusClass(this.response?.status);}
  async copyResponse():Promise<void>{
    const response=this.response;
    if(!response||this.scope.closed)return;
    const owner=this.tabScope;
    try{await navigator.clipboard.writeText(responseClipboardText(response,this.responseTab));owner.publish(()=>{if(this.response===response)this.notice.emit('Full response copied to clipboard');});}
    catch{owner.publish(()=>{if(this.response===response)this.notice.emit('Could not copy; select the text manually');});}
  }
  async saveResponse():Promise<void>{
    const response=this.response;
    if(!response||this.scope.closed)return;
    if(!canExportResponse(response)){this.notice.emit('Binary response export is not available in this version.');return;}
    const owner=this.tabScope;
    if(!await this.dialogs.confirm('Response files may contain API keys or private data. Save the full, unencrypted response to your device?','Confirm action','Confirm','Cancel',owner.signal))return;
    if(this.scope.closed||owner.closed||this.response!==response)return;
    try{
      exportFile(()=>({text:response.body,filename:responseFileName(response),mime:'text/plain;charset=utf-8'}));
      this.notice.emit('Response saved');
    }catch(error){this.notice.emit(error instanceof ExportPreparationError?'Could not prepare response file. The response remains available.':'Could not start response download. The response remains available.');}
  }
}
