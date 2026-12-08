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
export function downloadText(text:string,filename:string,mime:string,port:DownloadPort=browserPort):void{
  const url=port.createUrl(new Blob([text],{type:mime}));
  let released=false;
  const release=():void=>{
    if(released)return;
    released=true;port.revokeUrl(url);
  };
  try{
    port.dispatch(url,filename);
    port.defer(release,DOWNLOAD_RELEASE_DELAY_MS);
  }catch(error){
    release();throw error;
  }
}
export function downloadJson(data:unknown,filename:string,port:DownloadPort=browserPort):void{
  const text=JSON.stringify(data,null,2);
  if(text===undefined)throw new Error('Invalid JSON download.');
  downloadText(text,filename,'application/json',port);
}
