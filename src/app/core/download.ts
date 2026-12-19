/** A single browser download boundary. Success means dispatch, not disk completion.
 * Keep successful URLs alive briefly for WebView2/browser download consumers.
 * Failed dispatches release synchronously; timer callbacks retain only their URL.
 */
export interface DownloadPort {
  createUrl(blob:Blob):string;
  revokeUrl(url:string):void;
  dispatch(url:string,filename:string):void;
  defer(release:()=>void,delayMs:number):void;
}
const browserPort:DownloadPort={
  createUrl:blob=>URL.createObjectURL(blob),
  revokeUrl:url=>URL.revokeObjectURL(url),
  dispatch:(url,filename)=>{
    const anchor=document.createElement('a');
    anchor.href=url;anchor.download=filename;
    try{anchor.click();}finally{anchor.remove();}
  },
  defer:(release,delayMs)=>{setTimeout(release,delayMs);}
};
export const DOWNLOAD_RELEASE_DELAY_MS=500;
export class ExportPreparationError extends Error {
  constructor(cause:unknown){super('Export content could not be prepared.',{cause});this.name='ExportPreparationError';}
}
export class DownloadDispatchError extends Error {
  constructor(cause:unknown){super('Download could not be dispatched.',{cause});this.name='DownloadDispatchError';}
}
export interface ExportPayload {text:string;filename:string;mime:string;}
/** Preparation runs before any browser allocation. Callers may validate, redact
 * and serialize within this boundary; error classes distinguish the two phases. */
export function exportFile(prepare:()=>ExportPayload,port:DownloadPort=browserPort):void{
  let payload:ExportPayload;
  try{payload=prepare();}catch(error){throw new ExportPreparationError(error);}
  downloadText(payload.text,payload.filename,payload.mime,port);
}
export function jsonPayload(data:unknown,filename:string):ExportPayload{
  const text=JSON.stringify(data,null,2);
  if(text===undefined)throw new Error('Invalid JSON download.');
  return {text,filename,mime:'application/json'};
}
export function downloadText(text:string,filename:string,mime:string,port:DownloadPort=browserPort):void{
  let url:string;
  try{url=port.createUrl(new Blob([text],{type:mime}));}
  catch(error){throw new DownloadDispatchError(error);}
  let released=false;
  const release=():void=>{
    if(released)return;
    released=true;port.revokeUrl(url);
  };
  try{
    port.dispatch(url,filename);
    port.defer(release,DOWNLOAD_RELEASE_DELAY_MS);
  }catch(error){
    release();throw new DownloadDispatchError(error);
  }
}
export function downloadJson(data:unknown,filename:string,port:DownloadPort=browserPort):void{
  exportFile(()=>jsonPayload(data,filename),port);
}
