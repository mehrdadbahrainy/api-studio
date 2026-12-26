import { Environment, HttpResult, RequestDraft } from './models';
import { prepareRequest } from './request-utils';
import { RequestTransportError } from './network-errors';

import {readBoundedResponse,MAX_RESPONSE_BYTES} from './bounded-response';
export const MAX_HEADLESS_RESPONSE_BYTES = MAX_RESPONSE_BYTES;
export interface HeadlessOptions { signal?: AbortSignal; timeoutMs?: number; }

/** Node fetch adapter for the existing scenario engine. No Tauri or window imports.
 * Redirects are deliberately rejected: a portable project may carry secrets in
 * arbitrary headers or bodies, which must not be forwarded to another origin.
 */
export async function executeHeadlessRequest(draft: RequestDraft, environment?: Environment,
  options: HeadlessOptions = {}, fetcher: typeof fetch = globalThis.fetch, supportsPerRequestTlsOptOut = false): Promise<HttpResult> {
  const {url, init} = prepareRequest(draft, environment);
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
    const response = await fetcher(url,{...init,redirect:'manual',credentials:'omit',signal:controller.signal});
    if (response.type === 'opaqueredirect' || (response.status >= 300 && response.status < 400 && response.headers.has('location'))) {
      await response.body?.cancel();
      throw new RequestTransportError('unreachable','Redirects are disabled in headless mode.');
    }
    return await readBoundedResponse(response,controller.signal,start);
  } catch (error) {
    if (options.signal?.aborted) throw new RequestTransportError('cancelled','Request cancelled.');
    if (timedOut) throw new RequestTransportError('timeout','Request timed out.');
    if (error instanceof RequestTransportError) throw error;
    throw new RequestTransportError('unreachable','Could not connect to the API.');
  } finally {
    clearTimeout(timer);
    options.signal?.removeEventListener('abort',cancel);
  }
}
