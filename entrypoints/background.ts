import { detectTool, queueToolTransfer } from '@/shared/smartInput';
import type { NetworkCapabilities, NetworkHeader, NetworkMessage, NetworkRequest, NetworkResponseBody } from '@/shared/types';
import {
  BACKGROUND_ERROR_CODES,
  BackgroundError,
  createMessageRouter,
  isCapturableUrl,
  probeInspect,
  probeSeo,
} from '@/shared/background/helpers';
import type { BackgroundErrorCode, CookieLike } from '@/shared/background/helpers';

export { BACKGROUND_ERROR_CODES };
export type { BackgroundErrorCode };

const MAX_REQUESTS = 1000;
const MAX_BODY_BYTES = 2 * 1024 * 1024;
const MAX_TAB_BODY_BYTES = 25 * 1024 * 1024;
const MAX_GLOBAL_BODY_BYTES = 50 * 1024 * 1024;
const SNAPSHOT_PERSIST_DEBOUNCE_MS = 500;

// Raw Set-Cookie values ride on the stored request only: joining them with
// ', ' would corrupt `Expires=Wed, 21 Oct…`, so the raw array is kept
// separate from the display headers and stripped from every snapshot/persist.
interface StoredNetworkRequest extends NetworkRequest {
  responseSetCookies?: string[];
}

const capturedTabs = new Set<number>();
const cdpTabs = new Set<number>();
const cdpStartsByTab = new Map<number, Promise<void>>();
const cdpAttachAt = new Map<number, number>();
// cdpTabs is the source of truth for CDP ownership; cdpEventTabs tracks which
// tabs already produced CDP events (kept for diagnostics only).
const cdpEventTabs = new Set<number>();
const requestsByTab = new Map<number, Map<string, NetworkRequest>>();
const bodiesByTab = new Map<number, Map<string, NetworkResponseBody>>();
const bodyBytesByTab = new Map<number, number>();
const epochByTab = new Map<number, number>();
const skippedByTab = new Map<number, number>();
const redirectLegsByTab = new Map<number, Map<string, number>>();
const persistTimers = new Map<number, ReturnType<typeof setTimeout>>();
let globalBodyBytes = 0;

const snapshotKey = (tabId: number) => `network:snapshot:${tabId}`;

const headers = (items?: Browser.webRequest.HttpHeader[]): NetworkHeader[] =>
  (items ?? []).map((item) => ({ name: item.name, value: item.value ?? '[binary]' }));

const cdpHeaders = (items?: Record<string, unknown>): NetworkHeader[] => Object.entries(items ?? {})
  .map(([name, value]) => ({ name, value: Array.isArray(value) ? value.join(', ') : String(value) }));

function extraInfoHeaders(raw: unknown): { headers: NetworkHeader[]; setCookies: string[] } {
  const headers: NetworkHeader[] = [];
  const setCookies: string[] = [];
  const list = Array.isArray(raw)
    ? raw
    : Object.entries((raw ?? {}) as Record<string, unknown>).map(([name, value]) => ({ name, value }));
  for (const item of list) {
    const entry = item as { name?: unknown; value?: unknown };
    const name = String(entry.name ?? '');
    const values = Array.isArray(entry.value) ? entry.value.map((part) => String(part)) : [String(entry.value ?? '')];
    for (const value of values) {
      headers.push({ name, value });
      if (name.toLowerCase() === 'set-cookie') setCookies.push(value);
    }
  }
  return { headers, setCookies };
}

function tabRequests(tabId: number) {
  let requests = requestsByTab.get(tabId);
  if (!requests) {
    requests = new Map();
    requestsByTab.set(tabId, requests);
  }
  return requests;
}

function redirectLegs(tabId: number) {
  let legs = redirectLegsByTab.get(tabId);
  if (!legs) {
    legs = new Map();
    redirectLegsByTab.set(tabId, legs);
  }
  return legs;
}

function visibleBody(body?: NetworkResponseBody): NetworkResponseBody | undefined {
  if (!body) return undefined;
  const { text: _text, ...metadata } = body;
  return metadata;
}

function visibleRequest(request: NetworkRequest): NetworkRequest {
  const visible = { ...request, responseBody: visibleBody(request.responseBody) };
  delete (visible as Partial<StoredNetworkRequest>).responseSetCookies;
  return visible;
}

function publish(tabId: number, request: NetworkRequest) {
  void browser.runtime.sendMessage({ type: 'network:update', tabId, request: visibleRequest(request) } satisfies NetworkMessage).catch(() => undefined);
}

function publishBodyState(tabId: number, requestId: string, body: NetworkResponseBody) {
  void browser.runtime.sendMessage({ type: 'network:body-state', tabId, requestId, body: visibleBody(body)! } satisfies NetworkMessage).catch(() => undefined);
}

function releaseBody(tabId: number, requestId: string) {
  const bodies = bodiesByTab.get(tabId);
  const body = bodies?.get(requestId);
  if (!bodies || !body) return;
  const size = body.capturedSize ?? 0;
  globalBodyBytes -= size;
  bodyBytesByTab.set(tabId, Math.max(0, (bodyBytesByTab.get(tabId) ?? 0) - size));
  bodies.delete(requestId);
  if (!bodies.size) bodiesByTab.delete(tabId);
}

function clearTab(tabId: number) {
  for (const requestId of bodiesByTab.get(tabId)?.keys() ?? []) releaseBody(tabId, requestId);
  requestsByTab.delete(tabId);
  bodyBytesByTab.delete(tabId);
  skippedByTab.delete(tabId);
  redirectLegsByTab.delete(tabId);
  if (persistTimers.has(tabId)) clearTimeout(persistTimers.get(tabId));
  persistTimers.delete(tabId);
  try {
    void browser.storage.session.remove(snapshotKey(tabId)).catch(() => undefined);
  } catch { /* storage unavailable; in-memory state is already cleared. */ }
}

function store(tabId: number, request: NetworkRequest) {
  const requests = tabRequests(tabId);
  requests.set(request.id, request);
  if (requests.size > MAX_REQUESTS) {
    const oldestId = requests.keys().next().value;
    if (oldestId) {
      requests.delete(oldestId);
      releaseBody(tabId, oldestId);
    }
  }
  publish(tabId, request);
  schedulePersist(tabId);
}

// bodies do not survive SW suspension by design: only the visibleRequest
// metadata shape (headers, status, timing, sizes — no body text) is persisted.
function schedulePersist(tabId: number) {
  if (persistTimers.has(tabId)) return;
  persistTimers.set(tabId, setTimeout(() => {
    persistTimers.delete(tabId);
    void persistSnapshot(tabId);
  }, SNAPSHOT_PERSIST_DEBOUNCE_MS));
}

async function persistSnapshot(tabId: number) {
  try {
    const requests = requestsByTab.get(tabId);
    if (!requests || requests.size === 0) return;
    await browser.storage.session.set({
      [snapshotKey(tabId)]: {
        epoch: epochByTab.get(tabId) ?? 0,
        skippedNonHttp: skippedByTab.get(tabId) ?? 0,
        requests: [...requests.values()].slice(-MAX_REQUESTS).map(visibleRequest),
      },
    });
  } catch { /* storage unavailable; in-memory capture continues. */ }
}

async function restoreSnapshot(tabId: number): Promise<boolean> {
  try {
    const stored = await browser.storage.session.get(snapshotKey(tabId));
    const payload = stored[snapshotKey(tabId)] as { epoch?: number; skippedNonHttp?: number; requests?: NetworkRequest[] } | undefined;
    if (!payload || !Array.isArray(payload.requests) || payload.requests.length === 0) return false;
    const requests = tabRequests(tabId);
    for (const request of payload.requests.slice(-MAX_REQUESTS)) {
      if (!request || typeof request.id !== 'string') continue;
      const body = request.responseBody;
      requests.set(request.id, {
        ...request,
        responseBody: body && (body.state === 'available' || body.state === 'loading')
          ? { state: 'unavailable', mimeType: body.mimeType, reason: 'cdp-detached' } satisfies NetworkResponseBody
          : body,
      });
    }
    if (typeof payload.epoch === 'number') epochByTab.set(tabId, payload.epoch);
    if (typeof payload.skippedNonHttp === 'number') skippedByTab.set(tabId, payload.skippedNonHttp);
    return requests.size > 0;
  } catch {
    return false;
  }
}

function updateRequest(tabId: number, requestId: string, update: (request: NetworkRequest) => NetworkRequest) {
  const request = requestsByTab.get(tabId)?.get(requestId);
  if (request) store(tabId, update(request));
}

function skipNonHttp(tabId: number) {
  skippedByTab.set(tabId, (skippedByTab.get(tabId) ?? 0) + 1);
}

function requestBody(details: Browser.webRequest.OnBeforeRequestDetails): { text?: string; hasBinary?: boolean; bytes?: number } {
  if (details.requestBody?.formData) return { text: new URLSearchParams(Object.entries(details.requestBody.formData).flatMap(([key, values]) => values.map((value) => [key, String(value)]))).toString() };
  const bytes = details.requestBody?.raw?.reduce((total, part) => total + (part.bytes?.byteLength ?? 0), 0) ?? 0;
  if (!bytes) return {};
  return { hasBinary: true, bytes };
}

function bodySize(body: string, base64Encoded: boolean) {
  if (!base64Encoded) return new TextEncoder().encode(body).byteLength;
  const padding = body.endsWith('==') ? 2 : body.endsWith('=') ? 1 : 0;
  return Math.max(0, Math.floor(body.length * 3 / 4) - padding);
}

function storedSize(body: string) { return new TextEncoder().encode(body).byteLength; }

function mimeParts(value?: string) {
  const [mimeType = '', ...parameters] = value?.split(';') ?? [];
  const charset = parameters.map((parameter) => parameter.trim()).find((parameter) => parameter.toLowerCase().startsWith('charset='))?.slice(8);
  return { mimeType: mimeType.trim(), charset };
}

function cdpType(value: unknown) {
  const type = String(value ?? 'other').toLowerCase();
  return type === 'xhr' ? 'xmlhttprequest' : type;
}

function capabilities(): NetworkCapabilities {
  if (typeof browser.debugger?.attach === 'function') return { responseBodies: true };
  return { responseBodies: false, reason: 'cdp-unavailable' };
}

async function startCdp(tabId: number) {
  const available = capabilities();
  if (!available.responseBodies) throw new BackgroundError('cdp-unavailable');
  if (cdpTabs.has(tabId)) return;
  const pending = cdpStartsByTab.get(tabId);
  if (pending) return pending;
  const start = startCdpSession(tabId);
  cdpStartsByTab.set(tabId, start);
  try {
    await start;
  } finally {
    if (cdpStartsByTab.get(tabId) === start) cdpStartsByTab.delete(tabId);
  }
}

async function startCdpSession(tabId: number) {
  let tab: { url?: string };
  try {
    tab = await browser.tabs.get(tabId);
  } catch {
    throw new BackgroundError('no-active-tab');
  }
  if (!tab.url || !/^https?:/i.test(tab.url)) throw new BackgroundError('protected-page');
  const target = { tabId };
  try {
    await browser.debugger.attach(target, '1.3');
    await browser.debugger.sendCommand(target, 'Network.enable', { maxTotalBufferSize: MAX_TAB_BODY_BYTES, maxResourceBufferSize: MAX_BODY_BYTES });
    // La pestaña puede haberse cerrado (o detenido) mientras el attach estaba
    // en vuelo: sin esta comprobación se adoptaría una sesión huérfana y se
    // dejaría estado por tab tras el fallo. Al abortar, el catch hace detach.
    if (!capturedTabs.has(tabId)) throw new BackgroundError('no-active-tab');
    await browser.tabs.get(tabId);
    cdpEventTabs.delete(tabId);
    cdpTabs.add(tabId);
    cdpAttachAt.set(tabId, Date.now());
  } catch (reason) {
    await browser.debugger.detach(target).catch(() => undefined);
    if (reason instanceof BackgroundError) throw reason;
    const detail = reason instanceof Error ? reason.message : String(reason);
    if (/another debugger|already attached/i.test(detail)) throw new BackgroundError('debugger-busy');
    throw new BackgroundError('cdp-attach-failed');
  }
}

async function stopCdp(tabId: number) {
  cdpEventTabs.delete(tabId);
  cdpAttachAt.delete(tabId);
  if (!cdpTabs.delete(tabId)) return;
  await browser.debugger.detach({ tabId }).catch(() => undefined);
}

function responseBodyMetadata(body: string, base64Encoded: boolean, mimeType?: string): NetworkResponseBody {
  const originalSize = bodySize(body, base64Encoded);
  const capturedSize = storedSize(body);
  const { mimeType: parsedMime, charset } = mimeParts(mimeType);
  return { state: 'available', text: body, base64Encoded, mimeType: parsedMime || mimeType, charset, originalSize, capturedSize };
}

async function captureResponseBody(tabId: number, requestId: string) {
  if (!cdpTabs.has(tabId)) return;
  const request = requestsByTab.get(tabId)?.get(requestId);
  if (!request) return;
  const loading: NetworkResponseBody = { state: 'loading', mimeType: request.mimeType };
  store(tabId, { ...request, responseBody: loading });
  publishBodyState(tabId, requestId, loading);
  try {
    const result = await browser.debugger.sendCommand({ tabId }, 'Network.getResponseBody', { requestId }) as { body?: unknown; base64Encoded?: unknown } | undefined;
    // La pestaña puede haberse limpiado/cerrado (o el request expulsado) mientras
    // la captura estaba en vuelo: no aceptar ni contabilizar bodies obsoletos.
    if (!requestsByTab.get(tabId)?.has(requestId)) return;
    if (!cdpTabs.has(tabId) || typeof result?.body !== 'string') throw new BackgroundError('body-unavailable');
    const body = responseBodyMetadata(result.body, result.base64Encoded === true, request.mimeType);
    const tabBytes = bodyBytesByTab.get(tabId) ?? 0;
    if ((body.capturedSize ?? 0) > MAX_BODY_BYTES) {
      body.state = 'omitted';
      body.reason = 'body-too-large';
      delete body.text;
    } else if (tabBytes + (body.capturedSize ?? 0) > MAX_TAB_BODY_BYTES) {
      body.state = 'omitted';
      body.reason = 'tab-body-quota';
      delete body.text;
    } else if (globalBodyBytes + (body.capturedSize ?? 0) > MAX_GLOBAL_BODY_BYTES) {
      body.state = 'omitted';
      body.reason = 'global-body-quota';
      delete body.text;
    } else {
      releaseBody(tabId, requestId);
      let bodies = bodiesByTab.get(tabId);
      if (!bodies) {
        bodies = new Map();
        bodiesByTab.set(tabId, bodies);
      }
      bodies.set(requestId, body);
      const size = body.capturedSize ?? 0;
      bodyBytesByTab.set(tabId, (bodyBytesByTab.get(tabId) ?? 0) + size);
      globalBodyBytes += size;
    }
    updateRequest(tabId, requestId, (current) => ({ ...current, responseBody: visibleBody(body) }));
    publishBodyState(tabId, requestId, body);
  } catch {
    const unavailable: NetworkResponseBody = { state: 'unavailable', mimeType: request.mimeType, reason: 'body-unavailable' };
    updateRequest(tabId, requestId, (current) => ({ ...current, responseBody: unavailable }));
    publishBodyState(tabId, requestId, unavailable);
  }
}

function finalizeRedirectLeg(tabId: number, requestId: string, leg: number, redirectResponse: Record<string, unknown>) {
  const previous = requestsByTab.get(tabId)?.get(requestId);
  if (!previous) return;
  const now = Date.now();
  const rawHeaders = (redirectResponse as { headers?: unknown }).headers;
  const { headers: responseHeaders } = extraInfoHeaders(rawHeaders);
  store(tabId, {
    ...previous,
    id: `${requestId}#r${leg}`,
    redirectLeg: leg,
    status: Number(redirectResponse.status ?? previous.status),
    statusText: String(redirectResponse.statusText ?? previous.statusText ?? ''),
    responseHeaders: responseHeaders.length ? responseHeaders : cdpHeaders(rawHeaders as Record<string, unknown> | undefined),
    fromCache: redirectResponse.fromDiskCache === true || previous.fromCache,
    ip: typeof redirectResponse.remoteIPAddress === 'string' ? redirectResponse.remoteIPAddress : previous.ip,
    protocol: typeof redirectResponse.protocol === 'string' ? redirectResponse.protocol : previous.protocol,
    completedAt: now,
    duration: Math.max(0, now - previous.startedAt),
    state: 'complete',
  });
}

function handleCdpEvent(tabId: number, method: string, params: Record<string, unknown>) {
  if (!cdpTabs.has(tabId)) return;
  if (method === 'Network.requestWillBeSent' || method === 'Network.responseReceived' || method === 'Network.loadingFinished' || method === 'Network.loadingFailed' || method === 'Network.webSocketCreated' || method === 'Network.webSocketWillSendHandshakeRequest' || method === 'Network.webSocketHandshakeResponseReceived' || method === 'Network.webSocketClosed') cdpEventTabs.add(tabId);
  if (method === 'Network.requestWillBeSent') {
    const requestId = String(params.requestId ?? '');
    const request = params.request as Record<string, unknown> | undefined;
    if (!requestId || !request) return;
    const url = String(request.url ?? '');
    if (!isCapturableUrl(url)) { skipNonHttp(tabId); return; }
    // Redirect legs: finalize the previous leg under `${requestId}#r${n}`
    // instead of clobbering it, then record the new leg under requestId.
    // A requestWillBeSent without redirectResponse always opens a fresh leg
    // chain, so stale counters for a reused requestId are dropped here.
    const redirectResponse = params.redirectResponse as Record<string, unknown> | undefined;
    let leg: number | undefined;
    if (redirectResponse) {
      const legs = redirectLegs(tabId);
      leg = legs.get(requestId) ?? 0;
      finalizeRedirectLeg(tabId, requestId, leg, redirectResponse);
      legs.set(requestId, leg + 1);
    } else {
      redirectLegsByTab.get(tabId)?.delete(requestId);
    }
    const postData = typeof request.postData === 'string' ? request.postData : undefined;
    store(tabId, {
      id: requestId,
      cdpRequestId: requestId,
      url,
      method: String(request.method ?? 'GET'),
      type: cdpType(params.type),
      startedAt: Number(params.wallTime ?? 0) * 1000 || Date.now(),
      state: 'pending',
      fromCache: false,
      initiator: (params.initiator as Record<string, unknown> | undefined)?.type as string | undefined,
      requestHeaders: cdpHeaders(request.headers as Record<string, unknown> | undefined),
      responseHeaders: [],
      requestBody: postData,
      ...(leg !== undefined ? { redirectLeg: leg + 1 } : {}),
      responseBody: { state: 'not-requested' },
    });
  }
  if (method === 'Network.requestWillBeSentExtraInfo') {
    const requestId = String(params.requestId ?? params.associatedNetworkRequestId ?? '');
    if (!requestId) return;
    const { headers: authoritative } = extraInfoHeaders(params.headers);
    if (authoritative.length) updateRequest(tabId, requestId, (request) => ({ ...request, requestHeaders: authoritative }));
  }
  if (method === 'Network.responseReceivedExtraInfo') {
    const requestId = String(params.requestId ?? '');
    if (!requestId) return;
    const { headers: authoritative, setCookies } = extraInfoHeaders(params.headers);
    if (!authoritative.length && !setCookies.length) return;
    updateRequest(tabId, requestId, (request) => ({
      ...request,
      responseHeaders: authoritative.length ? authoritative : request.responseHeaders,
      ...(setCookies.length ? { responseSetCookies: setCookies } satisfies Partial<StoredNetworkRequest> : {}),
    }));
  }
  if (method === 'Network.responseReceived') {
    const requestId = String(params.requestId ?? '');
    const response = params.response as Record<string, unknown> | undefined;
    if (!requestId || !response) return;
    updateRequest(tabId, requestId, (request) => ({
      ...request,
      status: Number(response.status),
      statusText: String(response.statusText ?? ''),
      responseHeaders: cdpHeaders(response.headers as Record<string, unknown> | undefined),
      fromCache: response.fromDiskCache === true || response.fromPrefetchCache === true || response.fromServiceWorker === true,
      ip: typeof response.remoteIPAddress === 'string' ? response.remoteIPAddress : undefined,
      protocol: typeof response.protocol === 'string' ? response.protocol : undefined,
      mimeType: typeof response.mimeType === 'string' ? response.mimeType : undefined,
    }));
  }
  if (method === 'Network.loadingFinished') {
    const requestId = String(params.requestId ?? '');
    updateRequest(tabId, requestId, (request) => ({
      ...request,
      completedAt: Date.now(),
      duration: Math.max(0, Date.now() - request.startedAt),
      state: 'complete',
      resourceSize: Number(params.encodedDataLength) || 0,
      encodedDataLength: Number(params.encodedDataLength) || request.encodedDataLength,
    }));
    void captureResponseBody(tabId, requestId);
  }
  if (method === 'Network.loadingFailed') {
    const requestId = String(params.requestId ?? '');
    updateRequest(tabId, requestId, (request) => ({
      ...request,
      completedAt: Date.now(),
      duration: Math.max(0, Date.now() - request.startedAt),
      state: 'error',
      error: 'request-failed',
      responseBody: { state: 'error', mimeType: request.mimeType, reason: 'request-failed' },
    }));
  }
  if (method === 'Network.webSocketCreated') {
    const requestId = String(params.requestId ?? '');
    const url = String(params.url ?? '');
    if (!requestId) return;
    if (!isCapturableUrl(url)) { skipNonHttp(tabId); return; }
    store(tabId, {
      id: requestId,
      cdpRequestId: requestId,
      url,
      method: 'GET',
      type: 'websocket',
      startedAt: Date.now(),
      state: 'pending',
      fromCache: false,
      initiator: (params.initiator as Record<string, unknown> | undefined)?.type as string | undefined,
      requestHeaders: [],
      responseHeaders: [],
      responseBody: { state: 'not-requested' },
    });
  }
  if (method === 'Network.webSocketWillSendHandshakeRequest') {
    const requestId = String(params.requestId ?? '');
    const request = params.request as Record<string, unknown> | undefined;
    if (!requestId || !request) return;
    updateRequest(tabId, requestId, (current) => ({ ...current, requestHeaders: cdpHeaders(request.headers as Record<string, unknown> | undefined) }));
  }
  if (method === 'Network.webSocketHandshakeResponseReceived') {
    const requestId = String(params.requestId ?? '');
    const response = params.response as Record<string, unknown> | undefined;
    if (!requestId || !response) return;
    updateRequest(tabId, requestId, (current) => ({
      ...current,
      status: Number(response.status),
      statusText: String(response.statusText ?? ''),
      responseHeaders: cdpHeaders(response.headers as Record<string, unknown> | undefined),
      protocol: typeof response.protocol === 'string' ? response.protocol : undefined,
      state: 'complete',
    }));
  }
  if (method === 'Network.webSocketClosed') {
    const requestId = String(params.requestId ?? '');
    updateRequest(tabId, requestId, (current) => ({ ...current, completedAt: Date.now(), duration: Math.max(0, Date.now() - current.startedAt), state: 'complete' }));
  }
}

// --- Stateful capture engine (injected into the pure router) -------------------

async function startCapture(tabId: number, captureBodies?: boolean) {
  capturedTabs.add(tabId);
  epochByTab.set(tabId, (epochByTab.get(tabId) ?? 0) + 1);
  skippedByTab.set(tabId, 0);
  if (!captureBodies) return { ok: true as const, captureBodies: false };
  try {
    await startCdp(tabId);
    return { ok: true as const, captureBodies: cdpTabs.has(tabId) };
  } catch (reason) {
    // Non-fatal: keep the webRequest metadata fallback active and let the
    // sidepanel show an amber warning instead of a red error.
    const warning: BackgroundErrorCode = reason instanceof BackgroundError ? reason.code : 'cdp-attach-failed';
    return { ok: true as const, captureBodies: false, warning };
  }
}

async function snapshotCapture(tabId: number): Promise<Record<string, unknown>> {
  let requests = requestsByTab.get(tabId);
  let wasRestarted = false;
  if (!requests || requests.size === 0) {
    wasRestarted = await restoreSnapshot(tabId);
    requests = requestsByTab.get(tabId);
  }
  return {
    recording: capturedTabs.has(tabId),
    captureBodies: cdpTabs.has(tabId),
    requests: [...(requests?.values() ?? [])].map(visibleRequest),
    epoch: epochByTab.get(tabId) ?? 0,
    wasRestarted,
    skippedNonHttp: skippedByTab.get(tabId) ?? 0,
  };
}

function getCookies(url: string): Promise<CookieLike[]> {
  return browser.cookies.getAll({ url }).then((cookies) => cookies.map((cookie) => ({
    name: cookie.name,
    domain: cookie.domain,
    secure: cookie.secure,
    httpOnly: cookie.httpOnly,
    sameSite: cookie.sameSite,
    session: cookie.session,
  })));
}

export default defineBackground(() => {
  const route = createMessageRouter({
    runtimeId: browser.runtime.id,
    probes: {
      seo: (url) => probeSeo(url),
      inspect: (url) => probeInspect(url, fetch, getCookies),
    },
    network: {
      capabilities: () => capabilities(),
      start: (tabId, captureBodies) => startCapture(tabId, captureBodies),
      stop: async (tabId) => {
        capturedTabs.delete(tabId);
        await stopCdp(tabId);
        return { ok: true as const };
      },
      clear: async (tabId) => {
        clearTab(tabId);
        void browser.runtime.sendMessage({ type: 'network:cleared', tabId } satisfies NetworkMessage).catch(() => undefined);
        return { ok: true as const };
      },
      snapshot: (tabId) => snapshotCapture(tabId),
      getBody: async (tabId, requestId) => {
        const body = bodiesByTab.get(tabId)?.get(requestId)
          ?? requestsByTab.get(tabId)?.get(requestId)?.responseBody;
        return { body: body ? { ...body } : { state: 'unavailable', reason: 'body-unavailable' } satisfies NetworkResponseBody };
      },
    },
  });

  browser.runtime.onMessage.addListener((message: unknown, sender: Browser.runtime.MessageSender) => route(message, { id: sender.id }));

  // Snapshot-on-connect: the sidepanel holds a `network-monitor` port for
  // keep-alive; push a hello so it can pull a fresh snapshot right after
  // (re)connecting — this is how the UI recovers after an SW restart.
  browser.runtime.onConnect.addListener((port) => {
    if (port.name !== 'network-monitor') return;
    try {
      port.postMessage({ type: 'network:port-ready', ok: true });
    } catch { /* port already gone; the client reconnect loop retries. */ }
    port.onMessage.addListener(() => undefined);
  });

  browser.runtime.onInstalled.addListener(() => {
    void browser.contextMenus.removeAll().then(() => browser.contextMenus.create({ id: 'open-selection', title: 'Abrir selección en Dev Toolbox', contexts: ['selection'] }));
  });

  browser.contextMenus.onClicked.addListener((info, tab) => {
    const selection = info.selectionText;
    if (info.menuItemId !== 'open-selection' || !selection) return;
    void (async () => {
      try {
        await queueToolTransfer(detectTool(selection), selection);
      } catch {
        return;
      }
      try {
        if (tab?.windowId) await browser.sidePanel.open({ windowId: tab.windowId });
      } catch {
        // La ventana/pestaña se cerró antes de abrir el panel; no hay nada que mostrar.
      }
    })();
  });

  browser.tabs.onRemoved.addListener((tabId) => {
    capturedTabs.delete(tabId);
    void stopCdp(tabId);
    clearTab(tabId);
  });

  if (typeof browser.debugger?.onEvent !== 'undefined') {
    browser.debugger.onEvent.addListener((source, method, params) => {
      if (source.tabId !== undefined) handleCdpEvent(source.tabId, method, (params ?? {}) as Record<string, unknown>);
    });
    browser.debugger.onDetach.addListener((source) => {
      if (source.tabId === undefined || !cdpTabs.delete(source.tabId)) return;
      cdpEventTabs.delete(source.tabId);
      const attachedAt = cdpAttachAt.get(source.tabId) ?? 0;
      cdpAttachAt.delete(source.tabId);
      for (const request of requestsByTab.get(source.tabId)?.values() ?? []) {
        if (request.responseBody?.state === 'loading') {
          const body = { ...request.responseBody, state: 'unavailable' as const, reason: 'cdp-detached' };
          store(source.tabId, { ...request, responseBody: body });
          publishBodyState(source.tabId, request.id, body);
        } else if (request.state === 'pending' && request.startedAt < attachedAt) {
          const body = { state: 'unavailable' as const, mimeType: request.mimeType, reason: 'cdp-detached' };
          store(source.tabId, { ...request, responseBody: body });
          publishBodyState(source.tabId, request.id, body);
        }
      }
    });
  }

  browser.webRequest.onBeforeRequest.addListener((details) => {
    if (details.tabId < 0 || !capturedTabs.has(details.tabId) || cdpTabs.has(details.tabId)) return undefined;
    if (!isCapturableUrl(details.url)) { skipNonHttp(details.tabId); return undefined; }
    const body = requestBody(details);
    store(details.tabId, {
      id: details.requestId,
      url: details.url,
      method: details.method,
      type: details.type,
      startedAt: details.timeStamp,
      state: 'pending',
      fromCache: false,
      initiator: details.initiator,
      requestHeaders: [],
      responseHeaders: [],
      requestBody: body.text,
      ...(body.hasBinary ? { hasBinaryRequestBody: true, requestBodyPlaceholderBytes: body.bytes } : {}),
      responseBody: { state: 'not-requested' },
    });
    return undefined;
  }, { urls: ['<all_urls>'] }, ['requestBody']);

  browser.webRequest.onBeforeSendHeaders.addListener((details) => {
    if (details.tabId < 0 || (capturedTabs.has(details.tabId) && cdpTabs.has(details.tabId))) return undefined;
    updateRequest(details.tabId, details.requestId, (request) => ({ ...request, requestHeaders: headers(details.requestHeaders) }));
    return undefined;
  // 'extraHeaders' exposes privileged headers (Cookie, Referer, Authorization)
  // on Chrome; it needs no extra permission, only this extraInfoSpec flag.
  }, { urls: ['<all_urls>'] }, ['requestHeaders', 'extraHeaders']);

  browser.webRequest.onHeadersReceived.addListener((details) => {
    if (details.tabId < 0 || (capturedTabs.has(details.tabId) && cdpTabs.has(details.tabId))) return undefined;
    updateRequest(details.tabId, details.requestId, (request) => ({ ...request, status: details.statusCode, statusText: details.statusLine, responseHeaders: headers(details.responseHeaders) }));
    return undefined;
  // 'extraHeaders' exposes privileged response headers (Set-Cookie) on Chrome;
  // it needs no extra permission, only this extraInfoSpec flag.
  }, { urls: ['<all_urls>'] }, ['responseHeaders', 'extraHeaders']);

  browser.webRequest.onCompleted.addListener((details) => {
    if (details.tabId < 0 || (capturedTabs.has(details.tabId) && cdpTabs.has(details.tabId))) return;
    updateRequest(details.tabId, details.requestId, (request) => {
      const responseHeaders = headers(details.responseHeaders);
      return { ...request, completedAt: details.timeStamp, duration: Math.max(0, details.timeStamp - request.startedAt), status: details.statusCode, statusText: details.statusLine, responseHeaders, fromCache: details.fromCache, ip: details.ip, state: 'complete', encodedDataLength: Number(responseHeaders.find((item) => item.name.toLowerCase() === 'content-length')?.value) || undefined };
    });
  // 'extraHeaders' keeps privileged response headers (Set-Cookie) visible on
  // Chrome; it needs no extra permission, only this extraInfoSpec flag.
  }, { urls: ['<all_urls>'] }, ['responseHeaders', 'extraHeaders']);

  browser.webRequest.onErrorOccurred.addListener((details) => {
    if (details.tabId < 0 || (capturedTabs.has(details.tabId) && cdpTabs.has(details.tabId))) return;
    updateRequest(details.tabId, details.requestId, (request) => ({ ...request, completedAt: details.timeStamp, duration: Math.max(0, details.timeStamp - request.startedAt), state: 'error', error: details.error }));
  }, { urls: ['<all_urls>'] });
});
