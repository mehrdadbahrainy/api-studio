import { isTauri } from '@tauri-apps/api/core';
import { fetch as nativeFetch } from '@tauri-apps/plugin-http';
import { Environment, HttpResult, RequestDraft, row } from './models';
import { prepareRequest } from './request-utils';
import { describeNetworkError } from './network-errors';
import { executeHeadlessRequest } from './headless-http';

const MAX_DISPLAY_BYTES = 5 * 1024 * 1024;
export interface SendOptions { signal?: AbortSignal; timeoutMs?: number; }
export async function executeRequest(draft: RequestDraft, environment?: Environment, options: SendOptions = {}): Promise<HttpResult> {
  const {url,init} = prepareRequest(draft,environment);
  const start = performance.now();
  const controller = new AbortController();
  const timeoutMs = options.timeoutMs ?? 30_000;
  let timedOut = false;
  const onCancel = (): void => controller.abort();
  options.signal?.addEventListener('abort', onCancel, {once:true});
  if (options.signal?.aborted) controller.abort();
  const timeout = setTimeout(() => {timedOut=true;controller.abort();}, timeoutMs);
  try {
    return await sendWithController(url, init, controller.signal, start);
  } catch (error) {
    throw describeNetworkError(error, {cancelled:!!options.signal?.aborted, timedOut, browser:!isTauri()});
  } finally {
    clearTimeout(timeout);
    options.signal?.removeEventListener('abort', onCancel);
  }
}
async function sendWithController(url: string, init: RequestInit, signal: AbortSignal, start: number): Promise<HttpResult> {
  const response = await (isTauri() ? nativeFetch : window.fetch)(url, {...init, signal});
  const contentType = response.headers.get('content-type') ?? '';
  const reportedLength = Number(response.headers.get('content-length') ?? '0');
  let body: string;
  let sizeBytes: number;
  let binary = false;
  if (reportedLength > MAX_DISPLAY_BYTES) {
    try { await response.body?.cancel(); } catch { /* some native streams do not support cancellation */ }
    body = `Response exceeds the ${MAX_DISPLAY_BYTES / 1048576} MB preview limit. Body not displayed.`;
    sizeBytes = reportedLength;
    binary = true;
  } else {
    const buffer = await response.arrayBuffer();
    sizeBytes = buffer.byteLength;
    if (sizeBytes > MAX_DISPLAY_BYTES) {
      body = `Response exceeds the ${MAX_DISPLAY_BYTES / 1048576} MB preview limit. Body not displayed.`;
      binary = true;
    } else {
      binary = /(?:application\/octet-stream|image\/|audio\/|video\/|application\/pdf)/i.test(contentType);
      body = binary ? 'Binary response received. Body preview is not available in this version.'
        : new TextDecoder('utf-8').decode(buffer);
    }
  }
  const elapsed = Math.round(performance.now() - start);
  return {status:response.status,statusText:response.statusText,durationMs:elapsed,sizeBytes,headers:[...response.headers.entries()].map(([key,value])=>row(key,value)),body,contentType,binary};
}

/** Portable projects never follow redirects or use ambient browser credentials. */
export function executePortableRequest(draft: RequestDraft, environment?: Environment, options: SendOptions = {}): Promise<HttpResult> {
  const sender: typeof fetch = isTauri()
    ? (input, init) => nativeFetch(input, {...init, maxRedirections: 0})
    : (input, init) => window.fetch(input, init);
  return executeHeadlessRequest(draft, environment, options, sender);
}
