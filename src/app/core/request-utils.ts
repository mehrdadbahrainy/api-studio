import { AttachmentResolver, BINARY_SLOT, MAX_ATTACHMENT_BYTES, MAX_REQUEST_ATTACHMENT_BYTES, MAX_REQUEST_ATTACHMENTS, validAttachmentName,uploadSlots } from './attachments';
import { AuthMode, Environment, HttpMethod, KeyValue, RequestDraft, row } from './models';

export class RequestValidationError extends Error { override name = 'RequestValidationError'; }
export class AttachmentValidationError extends RequestValidationError { override name = 'AttachmentValidationError'; }
export function activeVariables(environment: Environment | undefined): Record<string, string> {
  const vars: Record<string, string> = Object.create(null);
  for (const item of environment?.variables ?? []) {
    if (item.enabled && item.key.trim()) vars[item.key.trim()] = item.value;
  }
  return vars;
}
export function interpolate(text: string, variables: Record<string, string>): string {
  return text.replace(/\{\{\s*([^{}]+?)\s*\}\}/g, (_full, raw: string) => {
    const key = raw.trim();
    if (!Object.prototype.hasOwnProperty.call(variables, key)) throw new RequestValidationError(`Missing environment variable: ${key}`);
    return variables[key];
  });
}
function appendEntries(target: Headers, items: KeyValue[], variables: Record<string, string>): void {
  for (const entry of items) {
    if (!entry.enabled || !entry.key.trim()) continue;
    const key = interpolate(entry.key.trim(), variables);
    try { target.set(key, interpolate(entry.value, variables)); }
    catch { throw new RequestValidationError(`Invalid header: ${key}`); }
  }
}
function authHeader(mode: AuthMode, draft: RequestDraft, vars: Record<string,string>): string | null {
  if (mode === 'bearer') {
    const token = interpolate(draft.bearerToken, vars).trim();
    if (!token) throw new RequestValidationError('Bearer token is empty.');
    return `Bearer ${token}`;
  }
  if (mode === 'basic') {
    const username = interpolate(draft.basicUsername, vars);
    const password = interpolate(draft.basicPassword, vars);
    // UTF-8 before Base64 is needed for non-ASCII credentials.
    const bytes = new TextEncoder().encode(`${username}:${password}`);
    let binary = ''; for (const byte of bytes) binary += String.fromCharCode(byte);
    return `Basic ${btoa(binary)}`;
  }
  return null;
}
export interface PreparedRequest { url: string; init: RequestInit; fileUpload?:true; }
export function prepareRequest(draft: RequestDraft, environment?: Environment, attachments?:AttachmentResolver): PreparedRequest {
  const slots=uploadSlots(draft);
  if(slots.length>MAX_REQUEST_ATTACHMENTS||new Set(slots).size!==slots.length)
    throw new AttachmentValidationError('Attachment count or identifiers are invalid (16 files per request).');
  const bindings=new Map(slots.map(slot=>{
    const file=attachments?.(draft,slot,environment);
    if(!file)throw new AttachmentValidationError('Required attachment is missing. Select the file again before sending.');
    return [slot,file] as const;
  }));
  const vars = activeVariables(environment);
  let url: URL;
  try { url = new URL(interpolate(draft.url.trim(), vars)); }
  catch { throw new RequestValidationError('Enter a valid absolute HTTP or HTTPS URL.'); }
  if (!['http:', 'https:'].includes(url.protocol)) throw new RequestValidationError('Only HTTP and HTTPS requests are supported.');
  if (url.username || url.password) throw new RequestValidationError('Put credentials in the Auth tab, not inside the URL.');
  for (const param of draft.params) {
    if (param.enabled && param.key.trim()) url.searchParams.append(interpolate(param.key.trim(), vars), interpolate(param.value, vars));
  }
  const headers = new Headers();
  appendEntries(headers, draft.headers, vars);
  // Tauri's native transport supports unsafe headers, unlike browser fetch.
  // Never permit an upload to be rerouted to another virtual host/proxy.
  if(slots.length&&[...headers.keys()].some(key=>/^(?:host|forwarded|x-forwarded(?:-.*)?|proxy-.*|x-original-(?:url|host)|x-rewrite-url)$/i.test(key)))
    throw new AttachmentValidationError('Uploads cannot override Host or proxy routing headers. Use the intended endpoint URL.');
  const authorization = authHeader(draft.authMode, draft, vars);
  if (authorization) headers.set('Authorization', authorization);
  let body: BodyInit | undefined;
  let fileCount=0, fileBytes=0;
  const getFile=(slot:string)=>{
    const selected=bindings.get(slot);
    if(!selected)throw new AttachmentValidationError('Required attachment is missing. Select the file again before sending.');
    if(!validAttachmentName(selected.filename) || selected.blob.size>MAX_ATTACHMENT_BYTES ||
       ++fileCount>MAX_REQUEST_ATTACHMENTS || (fileBytes+=selected.blob.size)>MAX_REQUEST_ATTACHMENT_BYTES)
      throw new AttachmentValidationError('Attachment filename, count or size exceeds the upload limits (8 MiB/file, 16 files and 16 MiB/request).');
    if(draft.skipTlsVerification===true && url.protocol==='https:')
      throw new AttachmentValidationError('File uploads require verified HTTPS certificates.');
    return selected;
  };
  if (canSendBody(draft.method)) {
    switch (draft.bodyMode) {
      case 'none': break;
      case 'json': {
        body = interpolate(draft.body, vars);
        try { JSON.parse(body); } catch { throw new RequestValidationError('Request body is not valid JSON.'); }
        if (!headers.has('Content-Type')) headers.set('Content-Type','application/json');
        break;
      }
      case 'text': body = interpolate(draft.body, vars); if (!headers.has('Content-Type')) headers.set('Content-Type','text/plain; charset=utf-8'); break;
      case 'formdata': {
        const form = new FormData();
        if(draft.formData.some(item=>item.enabled&&item.file===true)&&(new Set(draft.formData.map(item=>item.id)).size!==draft.formData.length||draft.formData.some(item=>item.file===true&&item.id===BINARY_SLOT)))
          throw new AttachmentValidationError('File fields require unique valid identifiers.');
        for (const item of draft.formData) {
          if (!item.enabled) continue;
          if(item.file===true){
            if(!item.key.trim())throw new AttachmentValidationError('Enter a name for each enabled file field.');
            const name=interpolate(item.key.trim(),vars);
            if(!name.trim())throw new AttachmentValidationError('Enter a resolved name for each enabled file field.');
            const {blob,filename}=getFile(item.id);
            form.append(name,blob,filename);
          }else if(item.key.trim())form.append(interpolate(item.key.trim(), vars), interpolate(item.value, vars));
        }
        body = form;
        // Multipart boundaries must be generated by fetch. Don't set Content-Type here.
        headers.delete('Content-Type');
        break;
      }
      case 'binary': {
        const {blob}=getFile(BINARY_SLOT);
        body=blob;
        if(!headers.has('Content-Type'))headers.set('Content-Type',blob.type||'application/octet-stream');
        break;
      }
      case 'urlencoded': {
        const parsed = interpolate(draft.body,vars);
        // The editor accepts a=1&b=2, URLSearchParams handles escaping on the wire.
        body = new URLSearchParams(parsed).toString();
        if (!headers.has('Content-Type')) headers.set('Content-Type','application/x-www-form-urlencoded');
        break;
      }
    }
  }
  if(fileCount){headers.delete('Content-Length');headers.delete('Transfer-Encoding');}
  return { url: url.toString(), init: { method:draft.method, headers, ...(body === undefined ? {} : {body}), redirect:fileCount?'error':'follow' }, ...(fileCount?{fileUpload:true as const}:{}) };
}
export function toEditableRows(headers: Headers): KeyValue[] { return [...headers.entries()].map(([key,value]) => row(key,value)); }
export function prettyBody(text: string, contentType: string): string {
  if (!text) return '';
  if (contentType.includes('json') || /^\s*[\[{]/.test(text)) {
    try { return JSON.stringify(JSON.parse(text), null, 2); } catch { /* leave non-JSON as plain text */ }
  }
  return text;
}
export function readableBytes(bytes: number): string { return bytes < 1024 ? `${bytes} B` : bytes < 1048576 ? `${(bytes/1024).toFixed(1)} KB` : `${(bytes/1048576).toFixed(2)} MB`; }
export function sanitizeExport(workspace: WorkspaceLike): WorkspaceLike {
  // Explicitly keep this a complete local backup; the caller warns before export.
  return structuredClone(workspace);
}
type WorkspaceLike = { [key:string]: unknown };

/** Shared editor/transport rule: GET and HEAD never send a body. */
export function canSendBody(method:HttpMethod):boolean{return method!=='GET'&&method!=='HEAD';}
export const MAX_EDITABLE_ROWS=200;
export function addEditableRow(items:KeyValue[]):boolean{
  if(items.length>=MAX_EDITABLE_ROWS)return false;
  items.push(row());return true;
}
export function removeEditableRow(items:KeyValue[],id:string):boolean{
  const index=items.findIndex(item=>item.id===id);
  if(index<0)return false;
  items.splice(index,1);return true;
}
