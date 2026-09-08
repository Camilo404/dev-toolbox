import { detectTool, queueToolTransfer } from '@/shared/smartInput';
import type { InspectProbe, NetworkCapabilities, NetworkHeader, NetworkMessage, NetworkRequest, NetworkResponseBody, SeoProbe } from '@/shared/types';

const MAX_REQUESTS = 1000;
const MAX_BODY_BYTES = 2 * 1024 * 1024;
const MAX_TAB_BODY_BYTES = 25 * 1024 * 1024;
const MAX_GLOBAL_BODY_BYTES = 50 * 1024 * 1024;

const capturedTabs = new Set<number>();
const cdpTabs = new Set<number>();
const cdpStartsByTab = new Map<number, Promise<void>>();
const cdpEventTabs = new Set<number>();
const requestsByTab = new Map<number, Map<string, NetworkRequest>>();
const bodiesByTab = new Map<number, Map<string, NetworkResponseBody>>();
const bodyBytesByTab = new Map<number, number>();
let globalBodyBytes = 0;

const headers = (items?: Browser.webRequest.HttpHeader[]): NetworkHeader[] =>
  (items ?? []).map((item) => ({ name: item.name, value: item.value ?? '[binary]' }));

const cdpHeaders = (items?: Record<string, unknown>): NetworkHeader[] => Object.entries(items ?? {})
  .map(([name, value]) => ({ name, value: Array.isArray(value) ? value.join(', ') : String(value) }));

function tabRequests(tabId: number) {
  let requests = requestsByTab.get(tabId);
  if (!requests) {
    requests = new Map();
    requestsByTab.set(tabId, requests);
  }
  return requests;
}

function visibleBody(body?: NetworkResponseBody): NetworkResponseBody | undefined {
  if (!body) return undefined;
  const { text: _text, ...metadata } = body;
  return metadata;
}

function visibleRequest(request: NetworkRequest): NetworkRequest {
  return { ...request, responseBody: visibleBody(request.responseBody) };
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
}

function usesCdpEvents(tabId: number) {
  return cdpTabs.has(tabId) && cdpEventTabs.has(tabId);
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
}

function updateRequest(tabId: number, requestId: string, update: (request: NetworkRequest) => NetworkRequest) {
  const request = requestsByTab.get(tabId)?.get(requestId);
  if (request) store(tabId, update(request));
}

function requestBody(details: Browser.webRequest.OnBeforeRequestDetails) {
  if (details.requestBody?.formData) return new URLSearchParams(Object.entries(details.requestBody.formData).flatMap(([key, values]) => values.map((value) => [key, String(value)]))).toString();
  const bytes = details.requestBody?.raw?.reduce((total, part) => total + (part.bytes?.byteLength ?? 0), 0) ?? 0;
  return bytes ? `[cuerpo binario: ${bytes} bytes]` : undefined;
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
  return { responseBodies: false, reason: 'La captura de responses solo está disponible en Chrome y Edge.' };
}

async function startCdp(tabId: number) {
  const available = capabilities();
  if (!available.responseBodies) throw new Error(available.reason);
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
  const tab = await browser.tabs.get(tabId);
  if (!tab.url || !/^https?:/i.test(tab.url)) throw new Error('Chrome no permite capturar responses en esta página. Abre una página HTTP o HTTPS.');
  const target = { tabId };
  try {
    await browser.debugger.attach(target, '1.3');
    await browser.debugger.sendCommand(target, 'Network.enable', { maxTotalBufferSize: MAX_TAB_BODY_BYTES, maxResourceBufferSize: MAX_BODY_BYTES });
    // La pestaña puede haberse cerrado (o detenido) mientras el attach estaba
    // en vuelo: sin esta comprobación se adoptaría una sesión huérfana y se
    // dejaría estado por tab tras el fallo. Al abortar, el catch hace detach.
    if (!capturedTabs.has(tabId)) throw new Error('La pestaña dejó de grabarse antes de completar la conexión.');
    await browser.tabs.get(tabId);
    cdpEventTabs.delete(tabId);
    cdpTabs.add(tabId);
  } catch (reason) {
    await browser.debugger.detach(target).catch(() => undefined);
    const detail = reason instanceof Error ? reason.message : String(reason);
    throw new Error(/another debugger|already attached/i.test(detail)
      ? 'Otra sesión de depuración está usando esta pestaña. Cierra DevTools o la otra sesión e inténtalo de nuevo.'
      : 'No se pudo conectar la captura de responses. El monitor seguirá mostrando metadatos.');
  }
}

async function stopCdp(tabId: number) {
  cdpEventTabs.delete(tabId);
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
    if (!cdpTabs.has(tabId) || typeof result?.body !== 'string') throw new Error('Body no disponible');
    const body = responseBodyMetadata(result.body, result.base64Encoded === true, request.mimeType);
    const tabBytes = bodyBytesByTab.get(tabId) ?? 0;
    if ((body.capturedSize ?? 0) > MAX_BODY_BYTES) {
      body.state = 'omitted';
      body.reason = 'Supera el límite de 2 MiB por response.';
      delete body.text;
    } else if (tabBytes + (body.capturedSize ?? 0) > MAX_TAB_BODY_BYTES) {
      body.state = 'omitted';
      body.reason = 'Se alcanzó el límite de 25 MiB de responses para esta pestaña.';
      delete body.text;
    } else if (globalBodyBytes + (body.capturedSize ?? 0) > MAX_GLOBAL_BODY_BYTES) {
      body.state = 'omitted';
      body.reason = 'Se alcanzó el límite global de 50 MiB de responses.';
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
    const unavailable: NetworkResponseBody = { state: 'unavailable', mimeType: request.mimeType, reason: 'Chrome no conservó este response (caché, redirect, stream o sesión desconectada).' };
    updateRequest(tabId, requestId, (current) => ({ ...current, responseBody: unavailable }));
    publishBodyState(tabId, requestId, unavailable);
  }
}

function handleCdpEvent(tabId: number, method: string, params: Record<string, unknown>) {
  if (!cdpTabs.has(tabId)) return;
  if (method === 'Network.requestWillBeSent' || method === 'Network.responseReceived' || method === 'Network.loadingFinished' || method === 'Network.loadingFailed' || method === 'Network.webSocketCreated' || method === 'Network.webSocketWillSendHandshakeRequest' || method === 'Network.webSocketHandshakeResponseReceived' || method === 'Network.webSocketClosed') cdpEventTabs.add(tabId);
  if (method === 'Network.requestWillBeSent') {
    const requestId = String(params.requestId ?? '');
    const request = params.request as Record<string, unknown> | undefined;
    if (!requestId || !request) return;
    store(tabId, {
      id: requestId,
      cdpRequestId: requestId,
      url: String(request.url ?? ''),
      method: String(request.method ?? 'GET'),
      type: cdpType(params.type),
      startedAt: Number(params.wallTime ?? 0) * 1000 || Date.now(),
      state: 'pending',
      fromCache: false,
      initiator: (params.initiator as Record<string, unknown> | undefined)?.type as string | undefined,
      requestHeaders: cdpHeaders(request.headers as Record<string, unknown> | undefined),
      responseHeaders: [],
      requestBody: typeof request.postData === 'string' ? request.postData : undefined,
      responseBody: { state: 'not-requested' },
    });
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
      error: String(params.errorText ?? 'Solicitud fallida.'),
      responseBody: { state: 'error', mimeType: request.mimeType, reason: 'La solicitud no terminó correctamente.' },
    }));
  }
  if (method === 'Network.webSocketCreated') {
    const requestId = String(params.requestId ?? '');
    if (!requestId) return;
    store(tabId, {
      id: requestId,
      cdpRequestId: requestId,
      url: String(params.url ?? ''),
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

// --- Auditoría SEO: sondeo de red desde el proceso de fondo ------------------

const SEO_TIMEOUT_MS = 7000;
const SEO_MAX_HTML_BYTES = 3 * 1024 * 1024;
const AI_BOTS = [
  'gptbot', 'oai-searchbot', 'chatgpt-user', 'perplexitybot', 'perplexity-user',
  'claudebot', 'anthropic-ai', 'claude-web', 'google-extended', 'applebot-extended',
  'ccbot', 'bytespider', 'meta-externalagent', 'amazonbot', 'cohere-ai', 'timpibot',
];

const emptyProbe = (): SeoProbe => ({
  fetched: false,
  http: { status: 0, redirected: false, finalUrl: '', headers: { xRobotsTag: '', hsts: false, contentEncoding: '', contentType: '', cacheControl: '', server: '' } },
  robotsTxt: { found: false, fetchError: '', blocksThisUrl: false, sitemaps: [], blockedAiBots: [] },
  sitemap: { found: false, valid: false, includesThisUrl: false, urlCount: 0 },
  llmsTxt: { found: false },
  rawWordCount: 0,
});

async function seoFetch(url: string, as: 'text' | 'head' = 'text') {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), SEO_TIMEOUT_MS);
  try {
    const response = await fetch(url, { signal: controller.signal, redirect: 'follow', credentials: 'omit', cache: 'no-cache' });
    let text = '';
    if (as === 'text' && response.body) {
      const reader = response.body.getReader();
      const chunks: Uint8Array[] = [];
      let total = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) { chunks.push(value); total += value.length; }
        if (total > SEO_MAX_HTML_BYTES) { void reader.cancel(); break; }
      }
      text = new TextDecoder('utf-8').decode(concatBytes(chunks));
    } else {
      void response.body?.cancel();
    }
    return { ok: response.ok, status: response.status, url: response.url, redirected: response.redirected, headers: response.headers, text };
  } catch (reason) {
    return { ok: false, status: 0, url, redirected: false, headers: null as Headers | null, text: '', error: reason instanceof Error ? reason.message : String(reason) };
  } finally {
    clearTimeout(timer);
  }
}

function concatBytes(chunks: Uint8Array[]): Uint8Array {
  const total = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { out.set(chunk, offset); offset += chunk.length; }
  return out;
}

function robotsPatternToRegExp(pattern: string): RegExp | null {
  if (!pattern) return null;
  const anchoredEnd = pattern.endsWith('$');
  const body = (anchoredEnd ? pattern.slice(0, -1) : pattern)
    .split('*')
    .map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&'))
    .join('.*');
  try { return new RegExp(`^${body}${anchoredEnd ? '$' : ''}`); } catch { return null; }
}

function parseRobots(text: string, targetPath: string) {
  const groups: { agents: string[]; allow: string[]; disallow: string[] }[] = [];
  const sitemaps: string[] = [];
  let current: (typeof groups)[number] | null = null;
  let lastWasAgent = false;

  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.replace(/#.*/, '').trim();
    if (!line) continue;
    const colon = line.indexOf(':');
    if (colon < 0) continue;
    const field = line.slice(0, colon).trim().toLowerCase();
    const value = line.slice(colon + 1).trim();
    if (field === 'sitemap') { if (value) sitemaps.push(value); continue; }
    if (field === 'user-agent') {
      if (!current || !lastWasAgent) { current = { agents: [], allow: [], disallow: [] }; groups.push(current); }
      current.agents.push(value.toLowerCase());
      lastWasAgent = true;
      continue;
    }
    lastWasAgent = false;
    if (!current) continue;
    if (field === 'disallow') current.disallow.push(value);
    else if (field === 'allow') current.allow.push(value);
  }

  const groupFor = (agent: string) =>
    groups.find((group) => group.agents.includes(agent)) ?? groups.find((group) => group.agents.includes('*'));
  const matches = (patterns: string[]) => patterns.some((pattern) => {
    if (pattern === '') return false;
    const rx = robotsPatternToRegExp(pattern);
    return rx ? rx.test(targetPath) : targetPath.startsWith(pattern);
  });

  const googleGroup = groupFor('googlebot');
  const blocksThisUrl = !!googleGroup && matches(googleGroup.disallow) && !matches(googleGroup.allow);

  const blockedAiBots = AI_BOTS.filter((bot) => {
    const group = groups.find((entry) => entry.agents.includes(bot));
    return !!group && group.disallow.some((pattern) => pattern === '/' || pattern === '/*');
  });

  return { sitemaps, blocksThisUrl, blockedAiBots };
}

function normalizeSitemapUrl(value: string): string {
  const inner = value.match(/<loc>\s*([^<\s]+)\s*<\/loc>/i)?.[1] ?? value;
  return inner.trim().replace(/&amp;/gi, '&').replace(/^https?:\/\//i, '').replace(/\/+$/, '').toLowerCase();
}

function inspectSitemap(text: string, targetUrl: string) {
  const valid = /<(urlset|sitemapindex)[\s>]/i.test(text);
  const locs = text.match(/<loc>\s*([^<\s]+)\s*<\/loc>/gi) ?? [];
  const normalized = normalizeSitemapUrl(targetUrl);
  const includesThisUrl = locs.some((loc) => normalizeSitemapUrl(loc) === normalized);
  return { valid, urlCount: locs.length, includesThisUrl };
}

function countWords(html: string): number {
  const text = html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&[a-z#0-9]+;/gi, ' ');
  return text.split(/\s+/).filter(Boolean).length;
}

async function probeSeo(rawUrl: string): Promise<SeoProbe> {
  const probe = emptyProbe();
  let origin = '';
  let targetPath = '/';
  try {
    const parsed = new URL(rawUrl);
    origin = parsed.origin;
    targetPath = parsed.pathname + parsed.search;
  } catch {
    return probe;
  }

  const [page, robots, llms] = await Promise.all([
    seoFetch(rawUrl, 'text'),
    seoFetch(`${origin}/robots.txt`, 'text'),
    seoFetch(`${origin}/llms.txt`, 'text'),
  ]);

  if (page.status || page.headers) {
    probe.fetched = true;
    probe.http.status = page.status;
    probe.http.redirected = page.redirected || (!!page.url && page.url !== rawUrl);
    probe.http.finalUrl = page.url || rawUrl;
    probe.rawWordCount = countWords(page.text);
    const headers = page.headers;
    if (headers) {
      probe.http.headers.xRobotsTag = headers.get('x-robots-tag') ?? '';
      probe.http.headers.hsts = headers.has('strict-transport-security');
      probe.http.headers.contentEncoding = headers.get('content-encoding') ?? '';
      probe.http.headers.contentType = headers.get('content-type') ?? '';
      probe.http.headers.cacheControl = headers.get('cache-control') ?? '';
      probe.http.headers.server = headers.get('server') ?? '';
    }
  }

  const llmsContentType = llms.headers?.get('content-type') ?? '';
  probe.llmsTxt.found = llms.ok
    && !/text\/html|application\/xhtml/i.test(llmsContentType)
    && (llms.text?.trim().length ?? 0) > 0
    && !/^\s*<(?:!doctype|html)/i.test(llms.text ?? '');

  if (robots.ok && robots.text.trim()) {
    probe.robotsTxt.found = true;
    const parsed = parseRobots(robots.text, targetPath);
    probe.robotsTxt.sitemaps = parsed.sitemaps;
    probe.robotsTxt.blocksThisUrl = parsed.blocksThisUrl;
    probe.robotsTxt.blockedAiBots = parsed.blockedAiBots;
  } else {
    probe.robotsTxt.fetchError = 'error' in robots ? robots.error ?? '' : `HTTP ${robots.status}`;
  }

  const sitemapUrl = probe.robotsTxt.sitemaps[0] ?? `${origin}/sitemap.xml`;
  const sitemap = await seoFetch(sitemapUrl, 'text');
  if (sitemap.ok && sitemap.text.trim()) {
    const info = inspectSitemap(sitemap.text, probe.http.finalUrl || rawUrl);
    probe.sitemap = { found: true, ...info };
  }

  return probe;
}

// --- Page Inspector: cabeceras de seguridad y cookies -----------------------

const emptyInspectProbe = (): InspectProbe => ({
  fetched: false,
  status: 0,
  headers: {
    csp: '', cspReportOnly: '', xContentTypeOptions: '', xFrameOptions: '', referrerPolicy: '',
    permissionsPolicy: '', hsts: '', coop: '', coep: '', server: '', xPoweredBy: '', cacheControl: '',
  },
  cookies: [],
  cookiesAvailable: false,
});

async function probeInspect(rawUrl: string): Promise<InspectProbe> {
  const probe = emptyInspectProbe();

  const page = await seoFetch(rawUrl, 'head');
  if (page.status || page.headers) {
    probe.fetched = true;
    probe.status = page.status;
    const headers = page.headers;
    if (headers) {
      probe.headers.csp = headers.get('content-security-policy') ?? '';
      probe.headers.cspReportOnly = headers.get('content-security-policy-report-only') ?? '';
      probe.headers.xContentTypeOptions = headers.get('x-content-type-options') ?? '';
      probe.headers.xFrameOptions = headers.get('x-frame-options') ?? '';
      probe.headers.referrerPolicy = headers.get('referrer-policy') ?? '';
      probe.headers.permissionsPolicy = headers.get('permissions-policy') ?? headers.get('feature-policy') ?? '';
      probe.headers.hsts = headers.get('strict-transport-security') ?? '';
      probe.headers.coop = headers.get('cross-origin-opener-policy') ?? '';
      probe.headers.coep = headers.get('cross-origin-embedder-policy') ?? '';
      probe.headers.server = headers.get('server') ?? '';
      probe.headers.xPoweredBy = headers.get('x-powered-by') ?? '';
      probe.headers.cacheControl = headers.get('cache-control') ?? '';
    }
  }

  try {
    const cookies = await browser.cookies.getAll({ url: rawUrl });
    probe.cookiesAvailable = true;
    probe.cookies = cookies.map((cookie) => ({
      name: cookie.name,
      domain: cookie.domain,
      secure: cookie.secure,
      httpOnly: cookie.httpOnly,
      sameSite: String(cookie.sameSite ?? ''),
      session: cookie.session,
    }));
  } catch {
    probe.cookiesAvailable = false;
  }

  return probe;
}

export default defineBackground(() => {
  browser.runtime.onMessage.addListener((message: unknown) => {
    const request = message as { type?: unknown; url?: unknown } | null;
    if (!request || typeof request.url !== 'string') return undefined;
    if (request.type === 'seo:probe') return probeSeo(request.url);
    if (request.type === 'inspect:probe') return probeInspect(request.url);
    return undefined;
  });

  browser.runtime.onConnect.addListener((port) => {
    if (port.name !== 'network-monitor') return;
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

  browser.runtime.onMessage.addListener((message: NetworkMessage) => {
    if (typeof message?.type !== 'string' || !message.type.startsWith('network:')) return undefined;
    if (message.type === 'network:capabilities') return Promise.resolve(capabilities());
    if (!('tabId' in message)) return undefined;
    if (message.type === 'network:start') return (async () => {
      capturedTabs.add(message.tabId);
      if (message.captureBodies) await startCdp(message.tabId);
      return { ok: true, captureBodies: cdpTabs.has(message.tabId) };
    })();
    if (message.type === 'network:stop') return (async () => {
      capturedTabs.delete(message.tabId);
      await stopCdp(message.tabId);
      return { ok: true };
    })();
    if (message.type === 'network:clear') {
      clearTab(message.tabId);
      void browser.runtime.sendMessage({ type: 'network:cleared', tabId: message.tabId } satisfies NetworkMessage).catch(() => undefined);
      return Promise.resolve({ ok: true });
    }
    if (message.type === 'network:snapshot') return Promise.resolve({
      recording: capturedTabs.has(message.tabId),
      captureBodies: cdpTabs.has(message.tabId),
      requests: [...tabRequests(message.tabId).values()].map(visibleRequest),
    });
    if (message.type === 'network:get-body') {
      const body = bodiesByTab.get(message.tabId)?.get(message.requestId)
        ?? requestsByTab.get(message.tabId)?.get(message.requestId)?.responseBody;
      return Promise.resolve({ body: body ? { ...body } : { state: 'unavailable', reason: 'El response ya no está disponible en memoria.' } satisfies NetworkResponseBody });
    }
    return Promise.resolve({ ok: true });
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
      for (const request of requestsByTab.get(source.tabId)?.values() ?? []) {
        if (request.responseBody?.state === 'loading') {
          const body = { ...request.responseBody, state: 'unavailable' as const, reason: 'Chrome desconectó la captura de responses.' };
          store(source.tabId, { ...request, responseBody: body });
          publishBodyState(source.tabId, request.id, body);
        }
      }
    });
  }

  browser.webRequest.onBeforeRequest.addListener((details) => {
    if (details.tabId < 0 || !capturedTabs.has(details.tabId) || usesCdpEvents(details.tabId)) return undefined;
    store(details.tabId, { id: details.requestId, url: details.url, method: details.method, type: details.type, startedAt: details.timeStamp, state: 'pending', fromCache: false, initiator: details.initiator, requestHeaders: [], responseHeaders: [], requestBody: requestBody(details), responseBody: { state: 'not-requested' } });
    return undefined;
  }, { urls: ['<all_urls>'] }, ['requestBody']);

  browser.webRequest.onBeforeSendHeaders.addListener((details) => {
    if (!usesCdpEvents(details.tabId)) updateRequest(details.tabId, details.requestId, (request) => ({ ...request, requestHeaders: headers(details.requestHeaders) }));
    return undefined;
  }, { urls: ['<all_urls>'] }, ['requestHeaders']);

  browser.webRequest.onHeadersReceived.addListener((details) => {
    if (!usesCdpEvents(details.tabId)) updateRequest(details.tabId, details.requestId, (request) => ({ ...request, status: details.statusCode, statusText: details.statusLine, responseHeaders: headers(details.responseHeaders) }));
    return undefined;
  }, { urls: ['<all_urls>'] }, ['responseHeaders']);

  browser.webRequest.onCompleted.addListener((details) => {
    if (usesCdpEvents(details.tabId)) return;
    updateRequest(details.tabId, details.requestId, (request) => {
      const responseHeaders = headers(details.responseHeaders);
      return { ...request, completedAt: details.timeStamp, duration: Math.max(0, details.timeStamp - request.startedAt), status: details.statusCode, statusText: details.statusLine, responseHeaders, fromCache: details.fromCache, ip: details.ip, state: 'complete', encodedDataLength: Number(responseHeaders.find((item) => item.name.toLowerCase() === 'content-length')?.value) || undefined };
    });
  }, { urls: ['<all_urls>'] }, ['responseHeaders']);

  browser.webRequest.onErrorOccurred.addListener((details) => {
    if (!usesCdpEvents(details.tabId)) updateRequest(details.tabId, details.requestId, (request) => ({ ...request, completedAt: details.timeStamp, duration: Math.max(0, details.timeStamp - request.startedAt), state: 'error', error: details.error }));
  }, { urls: ['<all_urls>'] });
});
