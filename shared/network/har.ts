import type { NetworkHeader, NetworkRequest, NetworkResponseBody } from '../types';
import { isPlaceholderBody } from './requestBody';
import { APP_VERSION } from './version';

function toHarDateTime(value: unknown): string {
  const time = typeof value === 'number' && Number.isFinite(value) ? value : Date.now();
  const date = new Date(time);
  if (Number.isNaN(date.getTime())) return new Date(Date.now()).toISOString();
  return date.toISOString();
}

function pageStartedDateTime(requests: NetworkRequest[]): string {
  let earliest: number | undefined;
  for (const request of requests) {
    const startedAt = request?.startedAt;
    if (typeof startedAt === 'number' && Number.isFinite(startedAt)) {
      if (earliest === undefined || startedAt < earliest) earliest = startedAt;
    }
  }
  return toHarDateTime(earliest ?? Date.now());
}

export function normalizeHttpVersion(protocol?: string): string {
  if (!protocol) return 'HTTP/1.1';
  const normalized = protocol.trim().toLowerCase();
  if (normalized === 'h2' || normalized === 'http/2' || normalized === 'http/2+quic') return 'HTTP/2';
  if (normalized === 'h3' || normalized === 'http/3' || normalized === 'http3') return 'HTTP/3';
  if (normalized === 'http/1.1') return 'HTTP/1.1';
  if (normalized === 'http/1.0') return 'HTTP/1.0';
  if (normalized === 'http/2+quic') return 'HTTP/2';
  if (normalized.startsWith('http/')) return protocol.trim().toUpperCase().replace('HTTP', 'HTTP');
  return 'HTTP/1.1';
}

export function byteLength(text: string): number {
  return new TextEncoder().encode(text).byteLength;
}

export function parseCookieHeader(headers: NetworkHeader[]): { name: string; value: string }[] {
  const out: { name: string; value: string }[] = [];
  for (const header of headers) {
    if (header.name.toLowerCase() !== 'cookie') continue;
    for (const part of header.value.split(';')) {
      const separator = part.indexOf('=');
      if (separator <= 0) continue;
      const name = part.slice(0, separator).trim();
      const value = part.slice(separator + 1).trim();
      if (name) out.push({ name, value });
    }
  }
  return out;
}

function splitSetCookieValue(value: string): string[] {
  // Best-effort split of a joined Set-Cookie header. A raw array from the
  // background (responseSetCookies) is preferred; this fallback splits on
  // commas that start a new `name=` pair, avoiding `Expires=Wed, 21 Oct…`.
  const parts: string[] = [];
  let current = '';
  let i = 0;
  while (i < value.length) {
    const comma = value.indexOf(',', i);
    if (comma < 0) { current += value.slice(i); break; }
    const head = current + value.slice(i, comma);
    const rest = value.slice(comma + 1).trimStart();
    const pair = /^[^\s=;,]+=[^;]*/.exec(rest);
    if (pair && /expires/i.test(head) === false) {
      // Heuristic: a comma followed by `token=` likely starts a new cookie,
      // unless the comma belongs to an Expires date in the current segment.
      const expiresInHead = /expires\s*=\s*[a-z]{3},/i.test(head + ',');
      if (!expiresInHead) {
        parts.push(head.trim());
        current = '';
        i = comma + 1;
        continue;
      }
    }
    current += value.slice(i, comma + 1);
    i = comma + 1;
  }
  if (current.trim()) parts.push(current.trim());
  return parts.filter(Boolean);
}

function parseSetCookiePair(entry: string): { name: string; value: string } {
  const first = entry.split(';', 1)[0] ?? entry;
  const separator = first.indexOf('=');
  if (separator <= 0) return { name: first.trim(), value: '' };
  return { name: first.slice(0, separator).trim(), value: first.slice(separator + 1).trim() };
}

export function parseSetCookieHeaders(rawSetCookieArray?: string[]): { name: string; value: string }[] {
  if (!rawSetCookieArray) return [];
  const out: { name: string; value: string }[] = [];
  for (const entry of rawSetCookieArray) {
    if (!entry) continue;
    out.push(parseSetCookiePair(entry));
  }
  return out;
}

export function responseSetCookiesOf(request: NetworkRequest): string[] | undefined {
  const raw = (request as NetworkRequest & { responseSetCookies?: unknown }).responseSetCookies;
  return Array.isArray(raw) ? (raw as string[]) : undefined;
}

function responseCookies(request: NetworkRequest): { name: string; value: string }[] {
  const raw = responseSetCookiesOf(request);
  if (raw) return parseSetCookieHeaders(raw);
  const joined = request.responseHeaders.filter((header) => header.name.toLowerCase() === 'set-cookie');
  if (!joined.length) return [];
  // Fallback when only joined headers survived: best-effort split.
  const out: { name: string; value: string }[] = [];
  for (const header of joined) {
    for (const part of splitSetCookieValue(header.value)) out.push(parseSetCookiePair(part));
  }
  return out;
}

function requestContentType(request: NetworkRequest): string | undefined {
  return headerValue(request.requestHeaders, 'content-type') ?? undefined;
}

function parseFormParams(text: string): { name: string; value: string }[] {
  try {
    const params = new URLSearchParams(text);
    return [...params].map(([name, value]) => ({ name, value }));
  } catch { return []; }
}

export function buildHar(
  requests: NetworkRequest[],
  title: string,
  responseBodies?: Map<string, NetworkResponseBody>,
  options: { redacted?: boolean } = {},
) {
  const redacted = options.redacted ?? false;
  return {
    log: {
      version: '1.2',
      creator: {
        name: 'Dev Toolbox',
        version: APP_VERSION,
        ...(redacted ? { comment: 'redacted: sensitive headers redacted ([redacted])' } : {}),
      },
      pages: [{
        startedDateTime: pageStartedDateTime(requests),
        id: 'page_1',
        title,
        pageTimings: { onContentLoad: -1, onLoad: -1 },
      }],
      entries: requests.map((request) => buildEntry(request, responseBodies?.get(request.id))),
      ...(redacted ? { _redacted: true } : {}),
    },
  };
}

function buildEntry(request: NetworkRequest, body?: NetworkResponseBody) {
  const contentType = body?.mimeType ?? headerValue(request.responseHeaders, 'content-type') ?? 'application/octet-stream';
  const content = {
    size: body?.text !== undefined
      ? (body.base64Encoded ? Math.floor((body.text.length * 3) / 4) : byteLength(body.text))
      : (request.resourceSize ?? request.encodedDataLength ?? 0),
    mimeType: contentType || 'application/octet-stream',
    ...(body?.state === 'available' && body.text !== undefined
      ? { text: body.text, ...(body.base64Encoded ? { encoding: 'base64' } : {}) }
      : {}),
  };
  const canEmitPostData = Boolean(request.requestBody)
    && !isPlaceholderBody(request.requestBody)
    && !request.hasBinaryRequestBody;
  const postMime = requestContentType(request) ?? 'text/plain';
  const timings = {
    blocked: request.timings?.blocked ?? -1,
    dns: request.timings?.dns ?? -1,
    connect: request.timings?.connect ?? -1,
    ssl: request.timings?.ssl ?? -1,
    send: request.timings?.send ?? 0,
    wait: request.timings?.wait ?? request.duration ?? 0,
    receive: request.timings?.receive ?? 0,
  };
  return {
    startedDateTime: toHarDateTime(request.startedAt),
    time: request.duration ?? 0,
    request: {
      method: request.method,
      url: request.url,
      httpVersion: normalizeHttpVersion(request.protocol),
      headers: request.requestHeaders,
      queryString: queryString(request.url),
      cookies: parseCookieHeader(request.requestHeaders),
      headersSize: -1,
      bodySize: canEmitPostData && request.requestBody ? byteLength(request.requestBody) : 0,
      ...(canEmitPostData && request.requestBody
        ? {
          postData: {
            mimeType: postMime,
            text: request.requestBody,
            ...(postMime.toLowerCase().startsWith('application/x-www-form-urlencoded')
              ? { params: parseFormParams(request.requestBody) }
              : {}),
          },
        }
        : {}),
    },
    response: {
      status: request.status ?? 0,
      statusText: request.statusText ?? request.error ?? '',
      httpVersion: normalizeHttpVersion(request.protocol),
      headers: request.responseHeaders,
      cookies: responseCookies(request),
      content,
      redirectURL: headerValue(request.responseHeaders, 'location') ?? '',
      headersSize: -1,
      bodySize: request.resourceSize ?? request.encodedDataLength ?? -1,
    },
    cache: {},
    timings,
    pageref: 'page_1',
    ...(request.ip ? { serverIPAddress: request.ip } : {}),
  };
}

function queryString(value: string) {
  try { return [...new URL(value).searchParams].map(([name, entry]) => ({ name, value: entry })); }
  catch { return []; }
}

function headerValue(headers: { name: string; value: string }[], name: string) {
  return headers.find((header) => header.name.toLowerCase() === name)?.value;
}
