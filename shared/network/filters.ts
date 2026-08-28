import type { NetworkRequest } from '../types';

export type NetworkCategory = 'all' | 'fetch' | 'document' | 'js' | 'css' | 'image' | 'font' | 'media' | 'websocket' | 'other';
export type NetworkSort = 'newest' | 'oldest' | 'duration' | 'size' | 'status';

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
  const start = Math.min(...requests.map((request) => request.startedAt));
  const end = Math.max(...requests.map((request) => request.completedAt ?? request.startedAt));
  return { start, end, duration: Math.max(1, end - start) };
}

export function waterfallPosition(request: NetworkRequest, bounds: ReturnType<typeof captureBounds>) {
  const left = ((request.startedAt - bounds.start) / bounds.duration) * 100;
  const width = ((request.duration ?? Math.max(1, bounds.end - request.startedAt)) / bounds.duration) * 100;
  return { left: clamp(left, 0, 99), width: clamp(width, 0.75, 100 - left) };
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
  else if (field === 'type') matches = requestCategory(request.type) === value || request.type.toLowerCase().includes(value);
  else if (field === 'larger') matches = requestSize(request) > parseSize(value);
  else if (field === 'slower') matches = (request.duration ?? 0) > parseDuration(value);
  else if (field === 'has' && value === 'body') matches = request.responseBody?.state === 'available' || Boolean(request.requestBody);
  else if (field === 'is' && value === 'error') matches = request.state === 'error' || (request.status ?? 0) >= 400;
  else if (field === 'is' && (value === 'cache' || value === 'cached')) matches = request.fromCache;
  else matches = `${request.method} ${request.status ?? ''} ${request.url} ${request.type} ${request.mimeType ?? ''}`.toLowerCase().includes(value);

  return excluded ? !matches : matches;
}

function matchesStatus(status: number | undefined, value: string): boolean {
  if (status === undefined) return false;
  if (/^[1-5]xx$/.test(value)) return Math.floor(status / 100) === Number(value[0]);
  return status === Number(value);
}

function parseSize(value: string): number {
  const amount = Number.parseFloat(value);
  if (!Number.isFinite(amount)) return Number.POSITIVE_INFINITY;
  if (value.endsWith('mb')) return amount * 1024 * 1024;
  if (value.endsWith('kb')) return amount * 1024;
  return amount;
}

function parseDuration(value: string): number {
  const amount = Number.parseFloat(value);
  if (!Number.isFinite(amount)) return Number.POSITIVE_INFINITY;
  return value.endsWith('s') && !value.endsWith('ms') ? amount * 1000 : amount;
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
