import {AttachmentResolver,materializeAttachments} from './attachments';
import { isTauri } from '@tauri-apps/api/core';
import { fetch as nativeFetch } from '@tauri-apps/plugin-http';
import { Environment, HttpResult, RequestDraft,copyRequest } from './models';
import { PreparedRequest, prepareRequest,RequestValidationError,AttachmentValidationError } from './request-utils';
import { describeNetworkError, RequestTransportError } from './network-errors';
import { executeHeadlessRequest } from './headless-http';

import {readBoundedResponse} from './bounded-response';
export interface SendOptions { attachments?:AttachmentResolver; signal?: AbortSignal; timeoutMs?: number; onPrepared?: (request:PreparedRequest,skipTls:boolean)=>void; }
export async function executeRequest(draft: RequestDraft, environment?: Environment, options: SendOptions = {}): Promise<HttpResult> {
  // Editor controls can remain interactive while an upload is being buffered.
  // Keep the prepared endpoint and its variables immutable for this operation.
  draft=copyRequest(draft);
  environment=environment?{...environment,variables:environment.variables.map(v=>({...v}))}:undefined;
  const prepared = prepareRequest(draft,environment,options.attachments);
  const {url}=prepared;
  const skipTls = draft.skipTlsVerification===true && new URL(url).protocol==='https:';
  if(skipTls && !isTauri())throw new RequestTransportError('tls','SSL verification can only be disabled in the desktop app or CLI.');
  const start = performance.now();
  const controller = new AbortController();
  const timeoutMs = options.timeoutMs ?? 30_000;
  let timedOut = false;
  const onCancel = (): void => controller.abort();
  options.signal?.addEventListener('abort', onCancel, {once:true});
  if (options.signal?.aborted) controller.abort();
  const timeout = setTimeout(() => {timedOut=true;controller.abort();}, timeoutMs);
  try {
    let effective=prepared;
    if(prepared.fileUpload){
      let attachments:AttachmentResolver|undefined;
      try{attachments=await materializeAttachments(draft,options.attachments,controller.signal,environment);}
      catch{if(controller.signal.aborted)throw new Error('Cancelled');throw new AttachmentValidationError('File could not be read or changed. Select it again before sending.');}
      effective=prepareRequest(draft,environment,attachments);
    }
    options.onPrepared?.(effective,skipTls);
    return await sendWithController(url, effective.init, controller.signal, start, skipTls,effective.fileUpload===true);
  } catch (error) {
    if(error instanceof RequestValidationError||error instanceof RequestTransportError)throw error;
    throw describeNetworkError(error, {cancelled:!!options.signal?.aborted, timedOut, browser:!isTauri()});
  } finally {
    clearTimeout(timeout);
    options.signal?.removeEventListener('abort', onCancel);
  }
}
async function sendWithController(url: string, init: RequestInit, signal: AbortSignal, start: number, skipTls: boolean,fileUpload:boolean): Promise<HttpResult> {
  // Each native fetch creates its own client. Never relax verification globally or follow redirects with this policy.
  const response = await (isTauri()
    ? nativeFetch(url, {...init, signal, ...(skipTls ? {danger:{acceptInvalidCerts:true,acceptInvalidHostnames:true},maxRedirections:0} : fileUpload?{maxRedirections:0}:{})})
    : window.fetch(url, {...init,signal}));
  if(fileUpload && response.status>=300 && response.status<400 && response.headers.has('location')) {
    await response.body?.cancel();
    throw new RequestTransportError('unreachable','Redirects are disabled for file uploads.');
  }
  return readBoundedResponse(response,signal,start);
}

/** Portable projects never follow redirects or use ambient browser credentials. */
export function executePortableRequest(draft: RequestDraft, environment?: Environment, options: SendOptions = {}): Promise<HttpResult> {
  const desktop=isTauri(),skipTls=draft.skipTlsVerification===true;
  const sender: typeof fetch = desktop
    ? (input, init) => nativeFetch(input, {...init, maxRedirections: 0, ...(skipTls && new URL(String(input)).protocol==='https:' ? {danger:{acceptInvalidCerts:true,acceptInvalidHostnames:true}} : {})})
    : (input, init) => window.fetch(input, init);
  return executeHeadlessRequest(draft, environment, {...options,materialize:materializeAttachments}, sender, desktop);
}
