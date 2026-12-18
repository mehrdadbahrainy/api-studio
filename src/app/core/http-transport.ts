import { isTauri } from '@tauri-apps/api/core';
import { fetch as nativeFetch } from '@tauri-apps/plugin-http';
import { Environment, HttpResult, RequestDraft } from './models';
import { prepareRequest } from './request-utils';
import { describeNetworkError } from './network-errors';
import { executeHeadlessRequest } from './headless-http';

import {readBoundedResponse} from './bounded-response';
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
  return readBoundedResponse(response,signal,start);
}

/** Portable projects never follow redirects or use ambient browser credentials. */
export function executePortableRequest(draft: RequestDraft, environment?: Environment, options: SendOptions = {}): Promise<HttpResult> {
  const sender: typeof fetch = isTauri()
    ? (input, init) => nativeFetch(input, {...init, maxRedirections: 0})
    : (input, init) => window.fetch(input, init);
  return executeHeadlessRequest(draft, environment, options, sender);
}
