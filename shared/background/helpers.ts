import type { InspectProbe, NetworkCapabilities, NetworkRequest, NetworkResponseBody, SeoProbe } from '@/shared/types';

// Pure, testable core for entrypoints/background.ts. This module must stay
// free of `browser.*` / `defineBackground` so entrypoints/background.router.test.ts
// can import it in plain node without booting the extension runtime.

// --- Stable error codes ------------------------------------------------------
// Background never sends localized sentences to the sidepanel; it emits one
// of these codes and later waves localize them in the UI.

export const BACKGROUND_ERROR_CODES = [
  'unknown-message',
  'sender-mismatch',
  'unsupported-url',
  'background-unavailable',
  'no-active-tab',
  'protected-page',
  'debugger-busy',
  'cdp-attach-failed',
  'cdp-detached',
  'cdp-unavailable',
  'body-too-large',
  'tab-body-quota',
  'global-body-quota',
  'body-unavailable',
  'request-failed',
  'network-timeout',
] as const;

export type BackgroundErrorCode = (typeof BACKGROUND_ERROR_CODES)[number];

export class BackgroundError extends Error {
  code: BackgroundErrorCode;
  constructor(code: BackgroundErrorCode, detail?: string) {
    super(detail ? `${code}: ${detail}` : code);
    this.name = 'BackgroundError';
    this.code = code;
  }
}

export function codedError(code: BackgroundErrorCode): { ok: false; error: { code: BackgroundErrorCode } } {
  return { ok: false, error: { code } };
}

// --- URL gating ---------------------------------------------------------------

export function isCapturableUrl(url: string): boolean {
  return /^https?:/i.test(url) || /^wss?:/i.test(url);
}

export function validateProbeUrl(rawUrl: unknown): { url: string } | { error: { code: BackgroundErrorCode } } {
  if (typeof rawUrl !== 'string') return { error: { code: 'unsupported-url' } };
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return { error: { code: 'unsupported-url' } };
    return { url: rawUrl };
  } catch {
    return { error: { code: 'unsupported-url' } };
  }
}

// --- Charset -------------------------------------------------------------------

export function charsetFromContentType(contentType?: string | null): string | undefined {
  if (!contentType) return undefined;
  const match = /charset\s*=\s*"?([^";\s]+)"?/i.exec(contentType);
  return match?.[1]?.toLowerCase();
}

export function decodeBytes(bytes: Uint8Array, contentType?: string | null): string {
  const charset = charsetFromContentType(contentType) ?? 'utf-8';
  try {
    return new TextDecoder(charset).decode(bytes);
  } catch {
    return new TextDecoder('utf-8').decode(bytes);
  }
}

// --- robots.txt ------------------------------------------------------------------

export const AI_BOTS = [
  'gptbot', 'oai-searchbot', 'chatgpt-user', 'perplexitybot', 'perplexity-user',
  'claudebot', 'anthropic-ai', 'claude-web', 'google-extended', 'applebot-extended',
  'ccbot', 'bytespider', 'meta-externalagent', 'amazonbot', 'cohere-ai', 'timpibot',
];

export interface AiBotBlock {
  bot: string;
  scope: 'full' | 'partial';
}

interface RobotsGroup {
  agents: string[];
  allow: string[];
  disallow: string[];
}

export function robotsPatternToRegExp(pattern: string): RegExp | null {
  if (!pattern) return null;
  const anchoredEnd = pattern.endsWith('$');
  const body = (anchoredEnd ? pattern.slice(0, -1) : pattern)
    .split('*')
    .map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&'))
    .join('.*');
  try { return new RegExp(`^${body}${anchoredEnd ? '$' : ''}`); } catch { return null; }
}

export function robotsPatternMatches(pattern: string, targetPath: string): boolean {
  if (pattern === '') return false;
  const rx = robotsPatternToRegExp(pattern);
  return rx ? rx.test(targetPath) : targetPath.startsWith(pattern);
}

// Scope of the disallow rules binding `targetPath` after Allow overrides.
// 'full' = Disallow: / (or /*); 'partial' = a narrower rule that still binds;
// null = nothing binds (explicit Allow wins over every Disallow).
export function classifyAiBotBlock(disallows: string[], allows: string[], targetPath: string): 'full' | 'partial' | null {
  if (allows.some((allow) => robotsPatternMatches(allow, targetPath))) return null;
  const bound = disallows.filter((pattern) => robotsPatternMatches(pattern, targetPath));
  if (!bound.length) return null;
  return bound.some((pattern) => pattern === '/' || pattern === '/*') ? 'full' : 'partial';
}

export function parseRobots(text: string, targetPath: string): { sitemaps: string[]; blocksThisUrl: boolean; blockedAiBots: AiBotBlock[] } {
  const groups: RobotsGroup[] = [];
  const sitemaps: string[] = [];
  let current: RobotsGroup | null = null;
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

  const star = groups.find((group) => group.agents.includes('*'));
  const googleGroup = groups.find((group) => group.agents.includes('googlebot')) ?? star;
  const blocksThisUrl = !!googleGroup
    && googleGroup.disallow.some((pattern) => robotsPatternMatches(pattern, targetPath))
    && !googleGroup.allow.some((pattern) => robotsPatternMatches(pattern, targetPath));

  // Each AI-bot family is evaluated against its own group AND the `*`
  // fallback group: star rules keep binding bots without a specific group.
  const blockedAiBots: AiBotBlock[] = [];
  for (const bot of AI_BOTS) {
    const specific = groups.find((group) => group.agents.includes(bot));
    const disallows = [...(specific?.disallow ?? []), ...(specific && specific !== star && star ? star.disallow : (!specific && star ? star.disallow : []))];
    const allows = [...(specific?.allow ?? []), ...(specific && specific !== star && star ? star.allow : (!specific && star ? star.allow : []))];
    const scope = classifyAiBotBlock(disallows, allows, targetPath);
    if (scope) blockedAiBots.push({ bot, scope });
  }

  return { sitemaps, blocksThisUrl, blockedAiBots };
}

// --- Sitemaps --------------------------------------------------------------------

export function normalizeSitemapUrl(value: string): string {
  const inner = value.match(/<loc>\s*([^<\s]+)\s*<\/loc>/i)?.[1] ?? value;
  return inner.trim().replace(/&amp;/gi, '&').replace(/^https?:\/\//i, '').replace(/\/+$/, '').toLowerCase();
}

export function inspectSitemap(text: string, targetUrl: string): { valid: boolean; urlCount: number; includesThisUrl: boolean } {
  const valid = /<(urlset|sitemapindex)[\s>]/i.test(text);
  const locs = text.match(/<loc>\s*([^<\s]+)\s*<\/loc>/gi) ?? [];
  const normalized = normalizeSitemapUrl(targetUrl);
  const includesThisUrl = locs.some((loc) => normalizeSitemapUrl(loc) === normalized);
  return { valid, urlCount: locs.length, includesThisUrl };
}

export function isSitemapIndex(text: string): boolean {
  return /<sitemapindex[\s>]/i.test(text);
}

export function childSitemapUrls(text: string): string[] {
  const urls: string[] = [];
  const blocks = text.match(/<sitemap[\s>][\s\S]*?<\/sitemap\s*>/gi) ?? [];
  for (const block of blocks) {
    const match = /<loc>\s*([^<\s]+)\s*<\/loc>/i.exec(block);
    if (match?.[1]) urls.push(match[1].trim());
  }
  return urls;
}

// Counts ONLY <url><loc> entries, ignoring the index's own <sitemap><loc>.
export function extractUrlLocs(xml: string): string[] {
  const out: string[] = [];
  const blocks = xml.match(/<url[\s>][\s\S]*?<\/url\s*>/gi) ?? [];
  for (const block of blocks) {
    const match = /<loc>\s*([^<\s]+)\s*<\/loc>/i.exec(block);
    if (match?.[1]) out.push(match[1]);
  }
  return out;
}

export interface SitemapChildResult {
  ok: boolean;
  contentType?: string;
  text?: string;
  bytes?: Uint8Array;
}

export type SitemapChildFetch = (url: string) => Promise<SitemapChildResult>;
export type Gunzip = (bytes: Uint8Array) => Promise<string>;

export interface SitemapIndexReport {
  found: boolean;
  valid: boolean | 'gzip-unsupported';
  includesThisUrl: boolean;
  urlCount: number;
}

function defaultGunzip(): Gunzip | null {
  try {
    if (typeof DecompressionStream === 'undefined') return null;
    return async (bytes: Uint8Array) => {
      const stream = new Blob([bytes as unknown as BlobPart]).stream().pipeThrough(new DecompressionStream('gzip'));
      return new Response(stream).text();
    };
  } catch {
    return null;
  }
}

export async function inspectSitemapIndex(
  rootText: string,
  targetUrl: string,
  fetchChild: SitemapChildFetch,
  opts?: { maxChildren?: number; gunzip?: Gunzip | null },
): Promise<SitemapIndexReport> {
  if (!isSitemapIndex(rootText)) {
    const info = inspectSitemap(rootText, targetUrl);
    return { found: info.valid, ...info };
  }
  const maxChildren = opts?.maxChildren ?? 5;
  const gunzip = opts?.gunzip !== undefined ? opts.gunzip : defaultGunzip();
  const children = childSitemapUrls(rootText).slice(0, maxChildren);
  const normalized = normalizeSitemapUrl(targetUrl);
  let urlCount = 0;
  let includesThisUrl = false;
  let parsedAny = false;
  let sawGzipUnsupported = false;
  for (const childUrl of children) {
    let result: SitemapChildResult;
    try {
      result = await fetchChild(childUrl);
    } catch {
      continue;
    }
    if (!result.ok) continue;
    let xml = result.text ?? '';
    if (/\.xml\.gz(\?|#|$)/i.test(childUrl)) {
      const bytes = result.bytes ?? new TextEncoder().encode(xml);
      if (!gunzip) { sawGzipUnsupported = true; continue; }
      try {
        xml = await gunzip(bytes);
      } catch {
        continue;
      }
    }
    if (isSitemapIndex(xml)) continue;
    parsedAny = true;
    const locs = extractUrlLocs(xml);
    urlCount += locs.length;
    if (!includesThisUrl) includesThisUrl = locs.some((loc) => normalizeSitemapUrl(loc) === normalized);
  }
  return { found: true, valid: parsedAny ? true : (sawGzipUnsupported ? 'gzip-unsupported' : children.length === 0), includesThisUrl, urlCount };
}

export function countWords(html: string): number {
  const text = html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&[a-z#0-9]+;/gi, ' ');
  return text.split(/\s+/).filter(Boolean).length;
}

// --- Fetch with manual redirect loop -----------------------------------------------

export type FetchImpl = typeof fetch;

export const SEO_TIMEOUT_MS = 7000;
export const SEO_MAX_HTML_BYTES = 3 * 1024 * 1024;
export const SEO_MAX_REDIRECT_HOPS = 5;
export const SITEMAP_MAX_CANDIDATES = 6;
export const SITEMAP_MAX_CHILDREN = 5;

export interface SeoFetchResult {
  ok: boolean;
  status: number;
  url: string;
  redirected: boolean;
  chainLength: number;
  headers: Headers | null;
  text: string;
  bytes: Uint8Array;
  error?: string;
}

function concatBytes(chunks: Uint8Array[]): Uint8Array {
  const total = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { out.set(chunk, offset); offset += chunk.length; }
  return out;
}

export async function seoFetch(rawUrl: string, as: 'text' | 'head' = 'text', fetchImpl: FetchImpl = fetch, opts?: { maxHops?: number; maxBytes?: number }): Promise<SeoFetchResult> {
  const maxHops = opts?.maxHops ?? SEO_MAX_REDIRECT_HOPS;
  const maxBytes = opts?.maxBytes ?? SEO_MAX_HTML_BYTES;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), SEO_TIMEOUT_MS);
  try {
    let url = rawUrl;
    let chainLength = 0;
    let response: Response | undefined;
    for (;;) {
      const attempt = await fetchImpl(url, { signal: controller.signal, redirect: 'manual', credentials: 'omit', cache: 'no-cache' });
      const location = attempt.headers.get('location');
      if (attempt.status >= 300 && attempt.status < 400 && location && chainLength < maxHops) {
        try { void attempt.body?.cancel(); } catch { /* body already consumed/closed */ }
        chainLength += 1;
        url = new URL(location, url).toString();
        continue;
      }
      response = attempt;
      break;
    }
    const headers = response.headers;
    const contentType = headers.get('content-type') ?? '';
    let bytes: Uint8Array = new Uint8Array(0);
    let text = '';
    if (as === 'text' && response.body) {
      const reader = response.body.getReader();
      const chunks: Uint8Array[] = [];
      let total = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) { chunks.push(value); total += value.length; }
        if (total > maxBytes) { try { await reader.cancel(); } catch { /* reader already closed */ } break; }
      }
      bytes = concatBytes(chunks);
      text = decodeBytes(bytes, contentType);
    } else {
      try { void response.body?.cancel(); } catch { /* body already consumed/closed */ }
    }
    return { ok: response.ok, status: response.status, url: response.url || url, redirected: chainLength > 0, chainLength, headers, text, bytes };
  } catch (reason) {
    return { ok: false, status: 0, url: rawUrl, redirected: false, chainLength: 0, headers: null, text: '', bytes: new Uint8Array(0), error: reason instanceof Error ? reason.message : String(reason) };
  } finally {
    clearTimeout(timer);
  }
}

// --- SEO / Inspector probes ----------------------------------------------------------

export interface SeoProbeEx extends SeoProbe {
  context: 'anonymous';
  http: SeoProbe['http'] & { chainLength: number };
  robotsTxt: SeoProbe['robotsTxt'] & { blockedAiBotsDetail: AiBotBlock[] };
  sitemap: SeoProbe['sitemap'] & { validDetail?: 'gzip-unsupported' };
}

export function emptyProbe(): SeoProbeEx {
  return {
    fetched: false,
    context: 'anonymous',
    http: { status: 0, redirected: false, finalUrl: '', chainLength: 0, headers: { xRobotsTag: '', hsts: false, contentEncoding: '', contentType: '', cacheControl: '', server: '' } },
    robotsTxt: { found: false, fetchError: '', blocksThisUrl: false, sitemaps: [], blockedAiBots: [], blockedAiBotsDetail: [] },
    sitemap: { found: false, valid: false, includesThisUrl: false, urlCount: 0 },
    llmsTxt: { found: false },
    rawWordCount: 0,
  };
}

async function fetchSitemapDocument(url: string, fetchImpl: FetchImpl): Promise<{ ok: boolean; xml?: string; gzipUnsupported?: boolean }> {
  const fetched = await seoFetch(url, 'text', fetchImpl);
  if (!fetched.ok || !fetched.text.trim()) return { ok: false };
  if (/\.xml\.gz(\?|#|$)/i.test(url)) {
    const gunzip = defaultGunzip();
    if (!gunzip) return { ok: true, gzipUnsupported: true };
    try {
      return { ok: true, xml: await gunzip(fetched.bytes.length ? fetched.bytes : new TextEncoder().encode(fetched.text)) };
    } catch {
      return { ok: false };
    }
  }
  return { ok: true, xml: fetched.text };
}

export async function probeSeo(rawUrl: string, fetchImpl: FetchImpl = fetch): Promise<SeoProbeEx> {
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
    seoFetch(rawUrl, 'text', fetchImpl),
    seoFetch(`${origin}/robots.txt`, 'text', fetchImpl),
    seoFetch(`${origin}/llms.txt`, 'text', fetchImpl),
  ]);

  if (page.status || page.headers) {
    probe.fetched = true;
    probe.http.status = page.status;
    probe.http.redirected = page.redirected || (!!page.url && page.url !== rawUrl);
    probe.http.chainLength = page.chainLength;
    probe.http.finalUrl = page.url || rawUrl;
    probe.rawWordCount = countWords(page.text);
    if (page.headers) {
      probe.http.headers.xRobotsTag = page.headers.get('x-robots-tag') ?? '';
      probe.http.headers.hsts = page.headers.has('strict-transport-security');
      probe.http.headers.contentEncoding = page.headers.get('content-encoding') ?? '';
      probe.http.headers.contentType = page.headers.get('content-type') ?? '';
      probe.http.headers.cacheControl = page.headers.get('cache-control') ?? '';
      probe.http.headers.server = page.headers.get('server') ?? '';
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
    // SeoProbe.blockedAiBots stays string[] for the shared contract (OLA A);
    // the scoped objects ride along additively for the IA audit wave.
    probe.robotsTxt.blockedAiBots = parsed.blockedAiBots.map((entry) => entry.bot);
    probe.robotsTxt.blockedAiBotsDetail = parsed.blockedAiBots;
  } else {
    probe.robotsTxt.fetchError = 'error' in robots ? robots.error ?? '' : `HTTP ${robots.status}`;
  }

  // Follow ALL Sitemap: lines from robots.txt (capped), not just the first.
  const candidates = (probe.robotsTxt.sitemaps.length ? probe.robotsTxt.sitemaps : [`${origin}/sitemap.xml`]).slice(0, SITEMAP_MAX_CANDIDATES);
  const target = probe.http.finalUrl || rawUrl;
  let found = false;
  let valid = false;
  let sawGzipUnsupported = false;
  let includesThisUrl = false;
  let urlCount = 0;
  for (const candidate of candidates) {
    let document: { ok: boolean; xml?: string; gzipUnsupported?: boolean };
    try {
      document = await fetchSitemapDocument(candidate, fetchImpl);
    } catch {
      continue;
    }
    if (!document.ok) continue;
    found = true;
    if (document.gzipUnsupported || !document.xml) { sawGzipUnsupported = true; continue; }
    const report = isSitemapIndex(document.xml)
      ? await inspectSitemapIndex(document.xml, target, async (childUrl) => {
        try {
          const child = await fetchSitemapDocument(childUrl, fetchImpl);
          return child.gzipUnsupported ? { ok: true, text: '', bytes: new Uint8Array(0) } : { ok: child.ok, text: child.xml ?? '', bytes: new TextEncoder().encode(child.xml ?? '') };
        } catch {
          return { ok: false };
        }
      }, { maxChildren: SITEMAP_MAX_CHILDREN })
      : inspectSitemap(document.xml, target);
    if (report.valid === 'gzip-unsupported') sawGzipUnsupported = true;
    else if (report.valid) valid = true;
    includesThisUrl = includesThisUrl || report.includesThisUrl;
    urlCount += report.urlCount;
  }
  probe.sitemap = {
    found,
    valid,
    includesThisUrl,
    urlCount,
    ...(!valid && sawGzipUnsupported ? { validDetail: 'gzip-unsupported' as const } : {}),
  };

  return probe;
}

export interface CookieLike {
  name: string;
  domain: string;
  secure: boolean;
  httpOnly: boolean;
  sameSite?: unknown;
  session: boolean;
}

export type CookieGetter = (url: string) => Promise<CookieLike[]>;

export function emptyInspectProbe(): InspectProbe {
  return {
    fetched: false,
    status: 0,
    headers: {
      csp: '', cspReportOnly: '', xContentTypeOptions: '', xFrameOptions: '', referrerPolicy: '',
      permissionsPolicy: '', hsts: '', coop: '', coep: '', server: '', xPoweredBy: '', cacheControl: '',
    },
    cookies: [],
    cookiesAvailable: false,
  };
}

export async function probeInspect(rawUrl: string, fetchImpl: FetchImpl = fetch, getCookies?: CookieGetter): Promise<InspectProbe> {
  const probe = emptyInspectProbe();

  const page = await seoFetch(rawUrl, 'head', fetchImpl);
  if (page.status || page.headers) {
    probe.fetched = true;
    probe.status = page.status;
    if (page.headers) {
      probe.headers.csp = page.headers.get('content-security-policy') ?? '';
      probe.headers.cspReportOnly = page.headers.get('content-security-policy-report-only') ?? '';
      probe.headers.xContentTypeOptions = page.headers.get('x-content-type-options') ?? '';
      probe.headers.xFrameOptions = page.headers.get('x-frame-options') ?? '';
      probe.headers.referrerPolicy = page.headers.get('referrer-policy') ?? '';
      probe.headers.permissionsPolicy = page.headers.get('permissions-policy') ?? page.headers.get('feature-policy') ?? '';
      probe.headers.hsts = page.headers.get('strict-transport-security') ?? '';
      probe.headers.coop = page.headers.get('cross-origin-opener-policy') ?? '';
      probe.headers.coep = page.headers.get('cross-origin-embedder-policy') ?? '';
      probe.headers.server = page.headers.get('server') ?? '';
      probe.headers.xPoweredBy = page.headers.get('x-powered-by') ?? '';
      probe.headers.cacheControl = page.headers.get('cache-control') ?? '';
    }
  }

  try {
    if (!getCookies) throw new BackgroundError('background-unavailable');
    const cookies = await getCookies(rawUrl);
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

// --- Unified message router --------------------------------------------------------
// Pure given `deps`: background.ts injects the stateful capture engine and the
// real fetch/cookies; tests inject mocks.

export interface ProbeEngine {
  seo(url: string): Promise<unknown>;
  inspect(url: string): Promise<unknown>;
}

export interface NetworkStartResult {
  ok: true;
  captureBodies: boolean;
  warning?: BackgroundErrorCode;
}

export interface NetworkEngine {
  capabilities(): NetworkCapabilities | Promise<NetworkCapabilities>;
  start(tabId: number, captureBodies?: boolean): Promise<NetworkStartResult>;
  stop(tabId: number): Promise<{ ok: true }>;
  clear(tabId: number): Promise<{ ok: true }>;
  snapshot(tabId: number): Promise<Record<string, unknown>>;
  getBody(tabId: number, requestId: string): Promise<{ body: NetworkResponseBody }>;
}

export interface RouterDeps {
  runtimeId?: string;
  probes: ProbeEngine;
  network: NetworkEngine;
}

export interface MessageSender {
  id?: string;
}

export async function routeMessage(message: unknown, sender: MessageSender | undefined, deps: RouterDeps): Promise<unknown> {
  if (deps.runtimeId !== undefined && sender?.id !== deps.runtimeId) return codedError('sender-mismatch');
  const request = message as { type?: unknown; url?: unknown; tabId?: unknown; captureBodies?: unknown; requestId?: unknown } | null;
  if (!request || typeof request.type !== 'string') return codedError('unknown-message');
  const { type } = request;
  if (type === 'seo:probe' || type === 'inspect:probe') {
    const checked = validateProbeUrl(request.url);
    if ('error' in checked) return { ok: false, ...checked };
    return type === 'seo:probe' ? deps.probes.seo(checked.url) : deps.probes.inspect(checked.url);
  }
  if (!type.startsWith('network:')) return codedError('unknown-message');
  if (type === 'network:capabilities') return deps.network.capabilities();
  if (typeof request.tabId !== 'number') return undefined;
  const tabId = request.tabId;
  switch (type) {
    case 'network:start':
      return deps.network.start(tabId, typeof request.captureBodies === 'boolean' ? request.captureBodies : undefined);
    case 'network:stop':
      return deps.network.stop(tabId);
    case 'network:clear':
      return deps.network.clear(tabId);
    case 'network:snapshot':
      return deps.network.snapshot(tabId);
    case 'network:get-body':
      if (typeof request.requestId !== 'string') return undefined;
      return deps.network.getBody(tabId, request.requestId);
    default:
      return codedError('unknown-message');
  }
}

export function createMessageRouter(deps: RouterDeps): (message: unknown, sender?: MessageSender) => Promise<unknown> {
  return (message, sender) => routeMessage(message, sender, deps);
}
