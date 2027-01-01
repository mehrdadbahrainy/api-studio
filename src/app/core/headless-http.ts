import type {AttachmentResolver} from './attachments';
import { Environment, HttpResult, RequestDraft,copyRequest } from './models';
import { prepareRequest,RequestValidationError,AttachmentValidationError } from './request-utils';
import { RequestTransportError } from './network-errors';

import {readBoundedResponse,MAX_RESPONSE_BYTES} from './bounded-response';
export const MAX_HEADLESS_RESPONSE_BYTES = MAX_RESPONSE_BYTES;
export interface HeadlessOptions { attachments?:AttachmentResolver; materialize?:(draft:RequestDraft,resolver:AttachmentResolver|undefined,signal:AbortSignal,environment?:Environment)=>Promise<AttachmentResolver|undefined>; signal?: AbortSignal; timeoutMs?: number; }

/** Node fetch adapter for the existing scenario engine. No Tauri or window imports.
 * Redirects are deliberately rejected: a portable project may carry secrets in
 * arbitrary headers or bodies, which must not be forwarded to another origin.
 */
export async function executeHeadlessRequest(draft: RequestDraft, environment?: Environment,
  options: HeadlessOptions = {}, fetcher: typeof fetch = globalThis.fetch, supportsPerRequestTlsOptOut = false): Promise<HttpResult> {
  // Capture the same inputs used to validate and materialize our files.
  // An asynchronous read must not permit a later edit to change the target.
  draft=copyRequest(draft);
  environment=environment?{...environment,variables:environment.variables.map(v=>({...v}))}:undefined;
  const prepared = prepareRequest(draft, environment,options.attachments);
  const {url} = prepared;
  if(draft.skipTlsVerification===true && new URL(url).protocol==='https:' && !supportsPerRequestTlsOptOut)
    throw new RequestTransportError('tls','SSL verification opt-out is unavailable in this transport.');
  const timeoutMs = options.timeoutMs ?? 30000;
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 600000)
    throw new Error('Invalid request timeout.');
  const controller = new AbortController();
  const cancel = () => controller.abort();
  let timedOut = false;
  options.signal?.addEventListener('abort',cancel,{once:true});
  if (options.signal?.aborted) cancel();
  const timer = setTimeout(()=>{timedOut=true;controller.abort();},timeoutMs);
  const start = performance.now();
  try {
    let effective=prepared;
    if(prepared.fileUpload&&options.materialize){
      let attachments:AttachmentResolver|undefined;
      try{attachments=await options.materialize(draft,options.attachments,controller.signal,environment);}
      catch{if(controller.signal.aborted)throw new Error('Cancelled');throw new AttachmentValidationError('File could not be read or changed. Select it again before sending.');}
      effective=prepareRequest(draft,environment,attachments);
    }
    const response = await fetcher(url,{...effective.init,redirect:'manual',credentials:'omit',signal:controller.signal});
    if (response.type === 'opaqueredirect' || (response.status >= 300 && response.status < 400 && response.headers.has('location'))) {
      await response.body?.cancel();
      throw new RequestTransportError('unreachable','Redirects are disabled in headless mode.');
    }
    return await readBoundedResponse(response,controller.signal,start);
  } catch (error) {
    if (options.signal?.aborted) throw new RequestTransportError('cancelled','Request cancelled.');
    if (timedOut) throw new RequestTransportError('timeout','Request timed out.');
    if (error instanceof RequestTransportError || error instanceof RequestValidationError) throw error;
    throw new RequestTransportError('unreachable','Could not connect to the API.');
  } finally {
    clearTimeout(timer);
    options.signal?.removeEventListener('abort',cancel);
  }
}
