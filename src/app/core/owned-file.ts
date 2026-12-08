/** FileReader has cancellation support unlike Blob.text()/arrayBuffer().
 * Never decode or return bytes after the owning component is destroyed. */
export type OwnedFileReader=Pick<FileReader,'readyState'|'result'|'error'|'onload'|'onerror'|'onabort'|'readAsArrayBuffer'|'abort'>;
export function readOwnedFile(file:Blob,maxBytes:number,signal:AbortSignal,createReader:()=>OwnedFileReader=()=>new FileReader()):Promise<ArrayBuffer>{
  if(signal.aborted)return Promise.reject(new DOMException('Read cancelled','AbortError'));
  if(file.size>maxBytes)return Promise.reject(new Error('File size limit exceeded.'));
  return new Promise((resolve,reject)=>{
    const reader=createReader();let settled=false;
    const finish=(error:unknown,bytes?:ArrayBuffer):void=>{
      if(settled)return;settled=true;
      signal.removeEventListener('abort',cancel);
      reader.onload=reader.onerror=reader.onabort=null;
      if(error)reject(error);else resolve(bytes!);
    };
    const cancel=():void=>{
      if(settled)return;
      finish(new DOMException('Read cancelled','AbortError'));
      if(reader.readyState===1)reader.abort();
    };
    reader.onload=()=>{
      if(settled)return;
      if(signal.aborted){cancel();return;}
      if(!(reader.result instanceof ArrayBuffer)){finish(new Error('Invalid file read result.'));return;}
      finish(null,reader.result);
    };
    reader.onerror=()=>finish(reader.error??new Error('File read failed.'));
    reader.onabort=()=>finish(new DOMException('Read cancelled','AbortError'));
    signal.addEventListener('abort',cancel,{once:true});
    try{reader.readAsArrayBuffer(file);}catch(error){finish(error);}
  });
}
