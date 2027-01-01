import type {RequestDraft,Environment} from './models';
import {readOwnedFile} from './owned-file';

export const BINARY_SLOT='binary';
export const MAX_ATTACHMENT_BYTES=8*1024*1024;
export const MAX_REQUEST_ATTACHMENT_BYTES=16*1024*1024;
export const MAX_REQUEST_ATTACHMENTS=16;
const MAX_SESSION_BYTES=32*1024*1024;
const MAX_SESSION_ATTACHMENTS=64;
export interface SelectedAttachment {readonly blob:Blob;readonly filename:string;}
export type AttachmentResolver=(draft:RequestDraft,slot:string,environment?:Environment)=>SelectedAttachment|undefined;
export function validAttachmentName(name:string):boolean {
  // Only a basename, no control characters or header injection. Unicode names are supported.
  return Boolean(name && name.length<=255 && name!=='.' && name!=='..' && !/[\/\\:\u0000-\u001f\u007f]/.test(name));
}
function fingerprint(draft:RequestDraft,slot:string,environment?:Environment):string|undefined {
  if(draft.method==='GET'||draft.method==='HEAD')return undefined;
  const field=slot===BINARY_SLOT?undefined:draft.formData.find(r=>r.id===slot&&r.file===true);
  if(slot===BINARY_SLOT?draft.bodyMode!=='binary':draft.bodyMode!=='formdata'||!field||!field.key.trim())return undefined;
  // Never silently reuse a selected file after changing destination/method/field.
  const vars:Record<string,string>=Object.create(null);
  for(const item of environment?.variables??[])if(item.enabled&&item.key.trim())vars[item.key.trim()]=item.value;
  // Bound raw and expanded destination data before constructing the fingerprint.
  // A large repeated interpolation could otherwise allocate unbounded strings
  // per selection even though no file bytes have been read.
  const limit=64*1024;
  let used=0,valid=true;
  const account=(text:string)=>{used+=text.length;if(used>limit)valid=false;return text;};
  const expand=(text:string)=>{
    account(text);if(!valid)return '';
    let out='',last=0;
    for(const match of text.matchAll(/\{\{\s*([^{}]+?)\s*\}\}/g)){
      const key=match[1].trim(),index=match.index!;
      if(!Object.hasOwn(vars,key)){valid=false;return '';}
      const literal=account(text.slice(last,index)),value=account(vars[key]);
      if(!valid)return '';
      out+=literal+value;last=index+match[0].length;
    }
    const tail=account(text.slice(last));
    return valid?out+tail:'';
  };
  const target=[draft.method,draft.url,expand(draft.url),draft.params.filter(r=>r.enabled&&r.key.trim()).map(r=>[r.key,r.value,expand(r.key.trim()),expand(r.value)]),draft.bodyMode,field?.key??'',field?expand(field.key.trim()):''];
  return valid?JSON.stringify(target):undefined;
}
interface BoundAttachment extends SelectedAttachment {readonly fingerprint:string;}
/** Session-only, deliberately outside serializable request/backup/history state. */
export class AttachmentRegistry {
  private entries=new Map<string,BoundAttachment>();
  private key(draft:RequestDraft,slot:string):string{return JSON.stringify([draft.id,slot]);}
  set(draft:RequestDraft,slot:string,blob:Blob,filename:string,environment?:Environment):void {
    const fp=fingerprint(draft,slot,environment);
    if(fp===undefined)throw new Error('Choose a body-bearing request and enter the form field name before selecting a file; resolve all target and field variables first (64 Ki-character binding limit).');
    if(!validAttachmentName(filename))throw new Error('Unsupported attachment filename.');
    if(blob.size>MAX_ATTACHMENT_BYTES)throw new Error('File exceeds the 8 MiB attachment limit.');
    const key=this.key(draft,slot),previous=this.entries.get(key);
    const bytes=Array.from(this.entries.values()).reduce((n,item)=>n+item.blob.size,0);
    if((!previous&&this.entries.size>=MAX_SESSION_ATTACHMENTS)||bytes-(previous?.blob.size??0)+blob.size>MAX_SESSION_BYTES)
      throw new Error('Session attachment limit reached. Clear unused attachments and try again.');
    this.entries.set(key,{blob,filename,fingerprint:fp});
  }
  resolve(draft:RequestDraft,slot:string,environment?:Environment):SelectedAttachment|undefined {
    const item=this.entries.get(this.key(draft,slot));
    return item&&item.fingerprint===fingerprint(draft,slot,environment)?item:undefined;
  }
  remove(draft:RequestDraft,slot:string):void {this.entries.delete(this.key(draft,slot));}
  removeRequest(id:string):void {
    for(const key of this.entries.keys())if((JSON.parse(key) as [string,string])[0]===id)this.entries.delete(key);
  }
  rekeyRequest(from:string,to:string):void {
    for(const [key,value] of Array.from(this.entries)){
      const [id,slot]=JSON.parse(key) as [string,string];
      if(id!==from)continue;
      this.entries.delete(key);
      const dest=JSON.stringify([to,slot]);
      if(!this.entries.has(dest))this.entries.set(dest,value);
    }
  }
  clear():void {this.entries.clear();}
  snapshot():AttachmentResolver {
    const snapshot=new Map(this.entries);
    return (draft,slot,environment)=>{
      const item=snapshot.get(this.key(draft,slot));
      return item&&item.fingerprint===fingerprint(draft,slot,environment)?item:undefined;
    };
  }
}
export const sessionAttachments=new AttachmentRegistry();
/** Only selected enabled slots in the active body participate. */
export function uploadSlots(draft:RequestDraft):string[]{
  if(draft.method==='GET'||draft.method==='HEAD')return [];
  if(draft.bodyMode==='binary')return [BINARY_SLOT];
  if(draft.bodyMode!=='formdata')return [];
  return draft.formData.filter(row=>row.enabled&&row.file===true).map(row=>row.id);
}
/** A picker File may become inaccessible between selection and Send. Read
 * the bounded snapshot before *any* HTTP transfer; don't leak a partial file
 * if the backing path changes or disappears. Read only during Send/Run. */
export async function materializeAttachments(draft:RequestDraft,resolver:AttachmentResolver|undefined,signal:AbortSignal,environment?:Environment):Promise<AttachmentResolver|undefined>{
  const slots=uploadSlots(draft);
  if(!slots.length)return undefined;
  const ready=new Map<string,SelectedAttachment>();
  let total=0;
  if(slots.length>MAX_REQUEST_ATTACHMENTS)throw new Error('Attachment count limit exceeded.');
  for(const slot of slots){
    const selected=resolver?.(draft,slot,environment);
    if(!selected||selected.blob.size>MAX_ATTACHMENT_BYTES||(total+=selected.blob.size)>MAX_REQUEST_ATTACHMENT_BYTES)
      throw new Error('Required attachment is missing or exceeds size limits.');
    const bytes=await readOwnedFile(selected.blob,MAX_ATTACHMENT_BYTES,signal);
    if(bytes.byteLength!==selected.blob.size)throw new Error('Attachment changed. Select it again.');
    ready.set(slot,{blob:new Blob([bytes],{type:selected.blob.type}),filename:selected.filename});
  }
  return (request,slot,currentEnvironment)=>request.id===draft.id&&resolver?.(request,slot,currentEnvironment)?ready.get(slot):undefined;
}
