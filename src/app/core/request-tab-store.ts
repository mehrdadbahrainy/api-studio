import {EditorTab,ResponseTab,RequestDraft,HttpResult,copyRequest,freshRequest,makeId} from './models';
import {ResponseMode} from './response-viewer';
export interface OpenRequestTab {
  key: string;
  savedId: string | null;
  draft: RequestDraft;
  collectionId: string | null;
  response: HttpResult | null;
  error: string;
  editorTab: EditorTab;
  responseTab: ResponseTab;
  responseMode:ResponseMode;
}

export function createRequestTab(draft:RequestDraft,savedId:string|null,collectionId:string|null):OpenRequestTab{
  return {key:makeId(),savedId,draft:copyRequest(draft),collectionId,response:null,error:'',editorTab:'params',responseTab:'body',responseMode:'formatted'};
}
/** Single owner of active editor state. The startup tab is never persisted as a saved tab. */
export class RequestTabStore {
  tabs:OpenRequestTab[]=[];
  activeKey='';
  private readonly startup=createRequestTab(freshRequest(),null,null);
  get active():OpenRequestTab|undefined{return this.tabs.find(t=>t.key===this.activeKey);}
  get current():OpenRequestTab{return this.active??this.startup;}
  select(tab:OpenRequestTab):void{
    if(!this.tabs.includes(tab))throw new Error('Cannot select a detached request tab.');
    this.activeKey=tab.key;
  }
}
