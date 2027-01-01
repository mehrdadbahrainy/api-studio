import {Component,Input,Output,EventEmitter} from '@angular/core';
import {CommonModule} from '@angular/common';
import {AuthMode,BodyMode,EditorTab,Environment,HttpMethod,KeyValue,RequestDraft} from '../../core/models';
import {BINARY_SLOT,sessionAttachments} from '../../core/attachments';
import {canSendBody,addEditableRow,removeEditableRow} from '../../core/request-utils';

@Component({selector:'app-request-editor',standalone:true,imports:[CommonModule],
 templateUrl:'./request-editor.component.html'})
export class RequestEditorComponent {
  @Input({required:true}) draft!:RequestDraft;
  @Input({required:true}) editorTab!:EditorTab;
  @Input() running=false;
  @Input() environment?:Environment;
  @Input() isDesktop=false;
  @Output() tabChange=new EventEmitter<EditorTab>();
  @Output() sendRequested=new EventEmitter<void>();
  @Output() cancel=new EventEmitter<void>();
  @Output() importCurlRequested=new EventEmitter<void>();
  @Output() exportCurlRequested=new EventEmitter<void>();
  @Output() notice=new EventEmitter<string>();
  readonly methods:HttpMethod[]=['GET','POST','PUT','PATCH','DELETE','HEAD','OPTIONS'];
  get canHaveBody():boolean{return canSendBody(this.draft.method);}
  methodStyle(method:HttpMethod):string{return method.toLowerCase();}
  changeMethod(method:HttpMethod):void{if(this.methods.includes(method))this.draft.method=method;}
  readonly binarySlot=BINARY_SLOT;
  changeBodyMode(mode:BodyMode):void{
    if(!this.canHaveBody||this.running)return;
    if(mode!==this.draft.bodyMode)sessionAttachments.removeRequest(this.draft.id);
    this.draft.bodyMode=mode;
    if(mode==='binary')this.draft.body='';
  }
  changeFormKind(item:KeyValue,isFile:boolean):void{
    if(this.running)return;
    sessionAttachments.remove(this.draft,item.id);
    item.value='';
    if(isFile)item.file=true;else delete item.file;
  }
  chooseAttachment(event:Event,slot:string):void{
    const input=event.target as HTMLInputElement,file=input.files?.[0];input.value='';
    if(!file || this.running)return;
    // Replacing a file that fails validation leaves the slot empty, not the older file.
    sessionAttachments.remove(this.draft,slot);
    try{sessionAttachments.set(this.draft,slot,file,file.name,this.environment);}
    catch(error){this.notice.emit(error instanceof Error?error.message:'Could not select the file.');}
  }
  attachmentName(slot:string):string{return sessionAttachments.resolve(this.draft,slot,this.environment)?.filename??'';}
  clearAttachment(slot:string):void{if(!this.running)sessionAttachments.remove(this.draft,slot);}
  clearAllAttachments():void{if(!this.running){sessionAttachments.clear();this.notice.emit('All session files cleared. Select again before sending.');}}

  changeAuthMode(mode:AuthMode):void{if(mode==='none'||mode==='bearer'||mode==='basic')this.draft.authMode=mode;}
  changeTlsVerification(verify:boolean):void{
    if(this.running)return;
    if(verify){delete this.draft.skipTlsVerification;return;}
    if(this.isDesktop)this.draft.skipTlsVerification=true;
  }
  selectTab(tab:EditorTab):void{this.tabChange.emit(tab);}
  requestSend():void{if(!this.running)this.sendRequested.emit();}
  createRow(items:KeyValue[]):void{if(!addEditableRow(items))this.notice.emit('Row limit reached (200).');}
  removeRow(items:KeyValue[],id:string):void{if(items===this.draft.formData)sessionAttachments.remove(this.draft,id);removeEditableRow(items,id);}
}
