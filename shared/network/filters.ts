import type { NetworkRequest, NetworkRequestState } from '../types';
import { isPlaceholderBody } from './requestBody';

export type NetworkCategory = 'all' | 'fetch' | 'document' | 'js' | 'css' | 'image' | 'font' | 'media' | 'websocket' | 'other';
export type NetworkSort = 'newest' | 'oldest' | 'duration' | 'size' | 'status';
export type StatusClass = '2xx' | '3xx' | '4xx' | '5xx' | 'error' | 'pending' | 'other';

export const NETWORK_FILTERS: { id: NetworkCategory; label: string }[] = [
  { id: 'all', label: 'Todo' },
  { id: 'fetch', label: 'Fetch/XHR' },
  { id: 'document', label: 'Doc' },
  { id: 'js', label: 'JS' },
  { id: 'css', label: 'CSS' },
  { id: 'image', label: 'Img' },
  { id: 'font', label: 'Font' },
  { id: 'media', label: 'Media' },
  { id: 'websocket', label: 'WebSocket' },
  { id: 'other', label: 'Otro' },
];

export const TYPE_ALIASES: Record<string, NetworkCategory> = {
  xhr: 'fetch',
  xh: 'fetch',
  fetch: 'fetch',
  js: 'js',
  javascript: 'js',
  script: 'js',
  css: 'css',
  stylesheet: 'css',
  img: 'image',
  image: 'image',
  images: 'image',
  font: 'font',
  fonts: 'font',
  media: 'media',
  video: 'media',
  audio: 'media',
  ws: 'websocket',
  socket: 'websocket',
  websocket: 'websocket',
  doc: 'document',
  document: 'document',
  html: 'document',
  other: 'other',
};

export function requestCategory(type: string): NetworkCategory {
  if (type === 'xmlhttprequest' || type === 'fetch') return 'fetch';
  if (type === 'main_frame' || type === 'sub_frame' || type === 'document') return 'document';
  if (type === 'script') return 'js';
  if (type === 'stylesheet') return 'css';
  if (type === 'image') return 'image';
  if (type === 'font') return 'font';
  if (type === 'media') return 'media';
  if (type === 'websocket' || type === 'web_socket') return 'websocket';
  return 'other';
}

export function statusClass(status?: number, state?: NetworkRequestState): StatusClass {
  if (state === 'error') return 'error';
  if (status === undefined) return state === 'pending' ? 'pending' : 'other';
  if (status >= 200 && status < 300) return '2xx';
  if (status >= 300 && status < 400) return '3xx';
  if (status >= 400 && status < 500) return '4xx';
  if (status >= 500 && status < 600) return '5xx';
  if (state === 'pending') return 'pending';
  return 'other';
}

export function countByCategory(requests: NetworkRequest[]): Record<NetworkCategory, number> {
  const counts: Record<NetworkCategory, number> = {
    all: requests.length, fetch: 0, document: 0, js: 0, css: 0, image: 0, font: 0, media: 0, websocket: 0, other: 0,
  };
  for (const request of requests) {
    const category = requestCategory(request.type);
    counts[category] += 1;
  }
  return counts;
}

export function countByStatusClass(requests: NetworkRequest[]): Record<StatusClass, number> {
  const counts: Record<StatusClass, number> = { '2xx': 0, '3xx': 0, '4xx': 0, '5xx': 0, error: 0, pending: 0, other: 0 };
  for (const request of requests) {
    counts[statusClass(request.status, request.state)] += 1;
  }
  return counts;
}

export function mergeStatusToken(query: string, cls: StatusClass | 'all'): string {
  const tokens = query.trim().match(/(?:[^\s"]+|"[^"]*")+/g) ?? [];
  const kept = tokens.filter((token) => {
    const bare = token.startsWith('-') ? token.slice(1) : token;
    const lower = bare.toLowerCase();
    if (lower.startsWith('status:')) return false;
    if (lower === 'is:error' || lower === 'is:pending') return false;
    return true;
  });
  if (cls === 'all') return kept.join(' ');
  if (cls === 'error') return [...kept, 'is:error'].join(' ').trim();
  if (cls === 'pending') return [...kept, 'is:pending'].join(' ').trim();
  return [...kept, `status:${cls}`].join(' ').trim();
}

export function filterRequests(requests: NetworkRequest[], category: NetworkCategory, query: string): NetworkRequest[] {
  const tokens = tokenize(query);
  return requests.filter((request) => {
    if (category !== 'all' && requestCategory(request.type) !== category) return false;
    return tokens.every((token) => matchesToken(request, token));
  });
}

export function sortRequests(requests: NetworkRequest[], sort: NetworkSort): NetworkRequest[] {
  return [...requests].sort((first, second) => {
    if (sort === 'oldest') return first.startedAt - second.startedAt;
    if (sort === 'duration') return (second.duration ?? -1) - (first.duration ?? -1);
    if (sort === 'size') return requestSize(second) - requestSize(first);
    if (sort === 'status') return (second.status ?? 0) - (first.status ?? 0);
    return second.startedAt - first.startedAt;
  });
}

export function captureBounds(requests: NetworkRequest[]): { start: number; end: number; duration: number } {
  if (!requests.length) return { start: 0, end: 0, duration: 0 };
  let start = Infinity;
  let end = -Infinity;
  for (const request of requests) {
    if (request.startedAt < start) start = request.startedAt;
    const finished = request.completedAt ?? request.startedAt;
    if (finished > end) end = finished;
  }
  return { start, end, duration: Math.max(1, end - start) };
}

export function waterfallPosition(request: NetworkRequest, bounds: ReturnType<typeof captureBounds>) {
  const left = ((request.startedAt - bounds.start) / bounds.duration) * 100;
  const width = ((request.duration ?? Math.max(1, bounds.end - request.startedAt)) / bounds.duration) * 100;
  return { left: clamp(left, 0, 99), width: clamp(width, 0.75, 100 - left) };
}

export interface WaterfallSegment {
  key: 'blocked' | 'dns' | 'connect' | 'ssl' | 'send' | 'wait' | 'receive';
  left: number;
  width: number;
  duration: number;
}

const SEGMENT_KEYS: WaterfallSegment['key'][] = ['blocked', 'dns', 'connect', 'ssl', 'send', 'wait', 'receive'];

export function waterfallSegments(
  request: NetworkRequest,
  bounds: ReturnType<typeof captureBounds>,
): WaterfallSegment[] | undefined {
  if (!request.timings || bounds.duration <= 0) return undefined;
  const total = SEGMENT_KEYS.reduce((sum, key) => sum + Math.max(0, request.timings?.[key] ?? 0), 0);
  if (total <= 0) return undefined;
  const segments: WaterfallSegment[] = [];
  let offsetMs = request.startedAt - bounds.start;
  for (const key of SEGMENT_KEYS) {
    const duration = Math.max(0, request.timings[key] ?? 0);
    if (duration <= 0) continue;
    const left = clamp((offsetMs / bounds.duration) * 100, 0, 100);
    const rawWidth = (duration / bounds.duration) * 100;
    const width = clamp(rawWidth, 0.5, 100 - left);
    segments.push({ key, left, width, duration });
    offsetMs += duration;
  }
  return segments.length ? segments : undefined;
}

function tokenize(query: string): string[] {
  return query.trim().toLowerCase().match(/(?:[^\s"]+|"[^"]*")+/g) ?? [];
}

function matchesToken(request: NetworkRequest, rawToken: string): boolean {
  const excluded = rawToken.startsWith('-');
  const token = excluded ? rawToken.slice(1) : rawToken;
  const separator = token.indexOf(':');
  const field = separator > 0 ? token.slice(0, separator) : '';
  const value = (separator > 0 ? token.slice(separator + 1) : token).replace(/^"|"$/g, '');
  let matches: boolean;

  if (field === 'method') matches = request.method.toLowerCase() === value;
  else if (field === 'status') matches = matchesStatus(request.status, value);
  else if (field === 'domain') matches = safeHost(request.url).includes(value);
  else if (field === 'type') {
    const alias = TYPE_ALIASES[value];
    matches = alias
      ? requestCategory(request.type) === alias
      : requestCategory(request.type) === (value as NetworkCategory) || request.type.toLowerCase().includes(value);
  }
  else if (field === 'larger') matches = requestSize(request) > parseSize(value);
  else if (field === 'smaller') matches = requestSize(request) < parseSize(value);
  else if (field === 'slower') {
    const threshold = parseDuration(value);
    matches = threshold === Number.POSITIVE_INFINITY ? false : (request.duration ?? 0) > threshold;
  }
  else if (field === 'faster') {
    const threshold = parseDuration(value);
    matches = threshold === Number.POSITIVE_INFINITY ? false : (request.duration ?? 0) < threshold;
  }
  else if (field === 'has' && value === 'body') matches = request.responseBody?.state === 'available' || (Boolean(request.requestBody) && !isPlaceholderBody(request.requestBody));
  else if (field === 'is' && value === 'error') matches = request.state === 'error' || (request.status ?? 0) >= 400;
  else if (field === 'is' && value === 'pending') matches = request.state === 'pending';
  else if (field === 'is' && (value === 'cache' || value === 'cached')) matches = request.fromCache;
  else matches = `${request.method} ${request.status ?? ''} ${request.url} ${request.type} ${request.mimeType ?? ''}`.toLowerCase().includes(value);

  return excluded ? !matches : matches;
}

function matchesStatus(status: number | undefined, value: string): boolean {
  if (status === undefined) return false;
  if (/^[1-5]xx$/.test(value)) return Math.floor(status / 100) === Number(value[0]);
  return status === Number(value);
}

export function parseSize(value: string): number {
  const match = /^\s*([\d.]+)\s*(b|kb?|mb?|gb?)?\s*$/i.exec(value);
  if (!match?.[1]) return Number.POSITIVE_INFINITY;
  const amount = Number.parseFloat(match[1]);
  if (!Number.isFinite(amount)) return Number.POSITIVE_INFINITY;
  const unit = (match[2] ?? '').toLowerCase();
  if (!unit || unit === 'b') return amount;
  if (unit === 'k' || unit === 'kb') return amount * 1024;
  if (unit === 'm' || unit === 'mb') return amount * 1024 * 1024;
  if (unit === 'g' || unit === 'gb') return amount * 1024 * 1024 * 1024;
  return Number.POSITIVE_INFINITY;
}

export function parseDuration(value: string): number {
  const match = /^\s*([\d.]+)\s*(ms|s|m)?\s*$/i.exec(value.trim());
  if (!match?.[1]) return Number.POSITIVE_INFINITY;
  // Reject bare unknown-unit suffixes: tokenize lowercases, so any trailing
  // alpha that is not ms/s/m fails the regex above → no match.
  const raw = value.trim().toLowerCase();
  const unitPart = /[a-z]+$/.exec(raw)?.[0];
  if (unitPart && unitPart !== 'ms' && unitPart !== 's' && unitPart !== 'm') return Number.POSITIVE_INFINITY;
  const amount = Number.parseFloat(match[1]);
  if (!Number.isFinite(amount)) return Number.POSITIVE_INFINITY;
  const unit = (match[2] ?? '').toLowerCase();
  if (unit === 'ms' || unit === '') {
    // Bare numbers are ambiguous; treat a value with an explicit unknown
    // suffix as no-match (handled above). Bare number → ms (legacy).
    if (unit === '' && unitPart) return Number.POSITIVE_INFINITY;
    return amount;
  }
  if (unit === 's') return amount * 1000;
  if (unit === 'm') return amount * 60 * 1000;
  return Number.POSITIVE_INFINITY;
}

function requestSize(request: NetworkRequest): number {
  return request.resourceSize ?? request.encodedDataLength ?? 0;
}

function safeHost(value: string): string {
  try { return new URL(value).host.toLowerCase(); } catch { return ''; }
}

function clamp(value: number, minimum: number, maximum: number) {
  return Math.max(minimum, Math.min(maximum, value));
}
