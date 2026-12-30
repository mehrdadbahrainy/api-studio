import {Component,Input,Output,EventEmitter} from '@angular/core';
import {CommonModule} from '@angular/common';
import {AuthMode,BodyMode,EditorTab,HttpMethod,KeyValue,RequestDraft} from '../../core/models';
import {canSendBody,addEditableRow,removeEditableRow} from '../../core/request-utils';

@Component({selector:'app-request-editor',standalone:true,imports:[CommonModule],
 templateUrl:'./request-editor.component.html'})
export class RequestEditorComponent {
  @Input({required:true}) draft!:RequestDraft;
  @Input({required:true}) editorTab!:EditorTab;
  @Input() running=false;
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
  changeBodyMode(mode:BodyMode):void{if(this.canHaveBody)this.draft.bodyMode=mode;}
  changeAuthMode(mode:AuthMode):void{if(mode==='none'||mode==='bearer'||mode==='basic')this.draft.authMode=mode;}
  changeTlsVerification(verify:boolean):void{
    if(this.running)return;
    if(verify){delete this.draft.skipTlsVerification;return;}
    if(this.isDesktop)this.draft.skipTlsVerification=true;
  }
  selectTab(tab:EditorTab):void{this.tabChange.emit(tab);}
  requestSend():void{if(!this.running)this.sendRequested.emit();}
  createRow(items:KeyValue[]):void{if(!addEditableRow(items))this.notice.emit('Row limit reached (200).');}
  removeRow(items:KeyValue[],id:string):void{removeEditableRow(items,id);}
}
