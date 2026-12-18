import {HttpResult,row} from './models';

export const MAX_RESPONSE_BYTES=5*1024*1024;
const OVERSIZED='Response exceeds the 5 MB preview limit. Body not displayed.';
const BINARY='Binary response received. Body preview is not available in this version.';

/** Keep only bounded decoded payloads. Always release the reader, even on failure. */
export async function readBoundedResponse(response:Response,signal:AbortSignal,start:number):Promise<HttpResult>{
  const contentType=response.headers.get('content-type')??'';
  const declared=Number(response.headers.get('content-length')??'0');
  const mediaBinary=/(?:application\/octet-stream|image\/|audio\/|video\/|application\/pdf)/i.test(contentType);
  let sizeBytes=0,oversized=false,body='';
  signal.throwIfAborted();
  if(response.body && Number.isFinite(declared) && declared>MAX_RESPONSE_BYTES){
    oversized=true;sizeBytes=declared;
    try{await response.body.cancel();}catch{/* transport may already be closed */}
  }else if(response.body){
    const reader=response.body.getReader();
    const decoder=new TextDecoder('utf-8');
    // Keep at most the allowed payload, not a list of arbitrary incoming chunks.
    let bytes:Uint8Array|undefined;
    let complete=false;
    const cancel=()=>{void reader.cancel().catch(()=>undefined);};
    signal.addEventListener('abort',cancel,{once:true});
    try{
      signal.throwIfAborted();
      while(true){
        const {done,value}=await reader.read();
        signal.throwIfAborted();
        if(done){complete=true;break;}
        sizeBytes+=value.byteLength;
        if(sizeBytes>MAX_RESPONSE_BYTES){oversized=true;break;}
        if(!mediaBinary && value.byteLength){
          if(!bytes){
            bytes=new Uint8Array(Math.min(MAX_RESPONSE_BYTES,Math.max(4096,sizeBytes)));
          }else if(sizeBytes>bytes.length){
            const next=new Uint8Array(Math.min(MAX_RESPONSE_BYTES,Math.max(sizeBytes,bytes.length*2)));
            next.set(bytes);bytes=next;
          }
          bytes.set(value,sizeBytes-value.byteLength);
        }
      }
      if(!oversized&&!mediaBinary&&bytes)body=decoder.decode(bytes.subarray(0,sizeBytes));
    }finally{
      signal.removeEventListener('abort',cancel);
      if(!complete){try{await reader.cancel();}catch{/* preserve original failure */}}
      reader.releaseLock();
    }
  }
  signal.throwIfAborted();
  return {status:response.status,statusText:response.statusText,durationMs:Math.round(performance.now()-start),
    sizeBytes,headers:[...response.headers.entries()].map(([key,value])=>row(key,value)),
    body:oversized?OVERSIZED:mediaBinary?BINARY:body,contentType,binary:oversized||mediaBinary};
}
