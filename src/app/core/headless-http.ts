import { Environment, HttpResult, RequestDraft, row } from './models';
import { prepareRequest } from './request-utils';
import { RequestTransportError } from './network-errors';

export const MAX_HEADLESS_RESPONSE_BYTES = 5 * 1024 * 1024;
export interface HeadlessOptions { signal?: AbortSignal; timeoutMs?: number; }

/** Node fetch adapter for the existing scenario engine. No Tauri or window imports.
 * Redirects are deliberately rejected: a portable project may carry secrets in
 * arbitrary headers or bodies, which must not be forwarded to another origin.
 */
export async function executeHeadlessRequest(draft: RequestDraft, environment?: Environment,
  options: HeadlessOptions = {}, fetcher: typeof fetch = globalThis.fetch): Promise<HttpResult> {
  const {url, init} = prepareRequest(draft, environment);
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
    const contentType = response.headers.get('content-type') ?? '';
    const limit = MAX_HEADLESS_RESPONSE_BYTES;
    const declared = Number(response.headers.get('content-length') ?? '0');
    let sizeBytes = 0, oversized = false;
    const chunks: Uint8Array[] = [];
    if (declared > limit && response.body) {
      oversized = true; sizeBytes = declared;
      await response.body.cancel();
    } else if (response.body) {
      const reader = response.body.getReader();
      try {
        while (true) {
          const {done,value} = await reader.read();
          if (done) break;
          sizeBytes += value.byteLength;
          if (sizeBytes > limit) {oversized=true; await reader.cancel(); break;}
          chunks.push(value);
        }
      } finally {reader.releaseLock();}
    }
    const binary = oversized || /(?:application\/octet-stream|image\/|audio\/|video\/|application\/pdf)/i.test(contentType);
    let body = '';
    if (oversized) body = 'Response exceeds the 5 MB preview limit. Body not displayed.';
    else if (binary) body = 'Binary response received. Body preview is not available in this version.';
    else {
      const decoder = new TextDecoder('utf-8');
      body = chunks.map(c=>decoder.decode(c,{stream:true})).join('') + decoder.decode();
    }
    if (controller.signal.aborted) throw new Error('Aborted');
    return {status:response.status,statusText:response.statusText,durationMs:Math.round(performance.now()-start),
      sizeBytes,headers:[...response.headers.entries()].map(([key,value])=>row(key,value)),body,contentType,binary};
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
