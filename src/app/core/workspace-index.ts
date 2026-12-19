import {Collection,RequestDraft,Workspace} from './models';
export interface WorkspaceIndex {
  requests:ReadonlyMap<string,RequestDraft>;
  collections:ReadonlyMap<string,Collection>;
  requestList:RequestDraft[];
}
export function indexWorkspace(workspace:Workspace):WorkspaceIndex{
  const requests=new Map<string,RequestDraft>(),collections=new Map<string,Collection>(),requestList:RequestDraft[]=[];
  for(const collection of workspace.collections){
    collections.set(collection.id,collection);
    for(const request of collection.requests){requests.set(request.id,request);requestList.push(request);}
  }
  return {requests,collections,requestList};
}
