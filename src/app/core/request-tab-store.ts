import type {CurlSource} from './curl';
import {EditorTab,ResponseTab,RequestDraft,HttpResult,copyRequest,freshRequest,makeId} from './models';
import {ResponseMode} from './response-viewer';
export const MAX_RETAINED_RESPONSE_BYTES=32*1024*1024;
export function responseRetentionBytes(response:HttpResult):number{
  let chars=response.body.length+response.statusText.length+response.contentType.length;
  for(const header of response.headers)chars+=header.id.length+header.key.length+header.value.length;
  // Conservative string storage estimate plus fixed per-result/header overhead.
  return chars*2+256+response.headers.length*128;
}
export interface OpenRequestTab {
  key: string;
  savedId: string | null;
  draft: RequestDraft;
  collectionId: string | null;
  response: HttpResult | null;
  lastCurl: CurlSource | null;
  responseNotice:string;
  error: string;
  editorTab: EditorTab;
  responseTab: ResponseTab;
  responseMode:ResponseMode;
}

export function createRequestTab(draft:RequestDraft,savedId:string|null,collectionId:string|null):OpenRequestTab{
  return {key:makeId(),savedId,draft:copyRequest(draft),collectionId,response:null,lastCurl:null,responseNotice:'',error:'',editorTab:'params',responseTab:'body',responseMode:'formatted'};
}
/** Single owner of active editor state. The startup tab is never persisted as a saved tab. */
export class RequestTabStore {
  tabs:OpenRequestTab[]=[];
  activeKey='';
  private startup:OpenRequestTab|null=createRequestTab(freshRequest(),null,null);
  constructor(private readonly responseBudget=MAX_RETAINED_RESPONSE_BYTES){}
  get retainedResponseBytes():number{return this.tabs.reduce((total,t)=>total+(t.response?responseRetentionBytes(t.response):0),0);}
  get maxResponseBytes():number{return this.responseBudget;}
  setResponse(tab:OpenRequestTab,response:HttpResult):boolean{
    if(!this.tabs.includes(tab))return false;
    const prior=tab.response?responseRetentionBytes(tab.response):0;
    if(this.retainedResponseBytes-prior+responseRetentionBytes(response)>this.responseBudget){
      tab.responseNotice='Response not retained: open tabs reached the response memory budget. Clear responses in other tabs before a future request. The HTTP request has already executed.';
      return false;
    }
    tab.response=response;tab.responseNotice='';return true;
  }
  clearResponse(tab:OpenRequestTab):void{
    if(!this.tabs.includes(tab))return;
    tab.response=null;tab.lastCurl=null;tab.responseNotice='';
  }
  clearResponses():void{for(const tab of this.tabs)this.clearResponse(tab);}
  dispose():void{this.clearResponses();this.tabs=[];this.activeKey='';this.startup=null;}
  get active():OpenRequestTab|undefined{return this.tabs.find(t=>t.key===this.activeKey);}
  get current():OpenRequestTab{return this.active??(this.startup??=createRequestTab(freshRequest(),null,null));}
  select(tab:OpenRequestTab):void{
    if(!this.tabs.includes(tab))throw new Error('Cannot select a detached request tab.');
    this.activeKey=tab.key;this.startup=null;
  }
}
