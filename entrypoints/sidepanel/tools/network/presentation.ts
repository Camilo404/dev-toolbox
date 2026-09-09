import type { NetworkRequest } from '@/shared/types';

export function safeUrl(value: string) { try { return new URL(value); } catch { return new URL('https://invalid.local/'); } }
export function trySafeUrl(value: string): URL | null { try { return new URL(value); } catch { return null; } }
export function decodeName(path: string) { try { return decodeURIComponent(path.split('/').filter(Boolean).at(-1) || '/'); } catch { return path || '/'; } }
export function formatDuration(value: number) { return value < 1000 ? `${Math.round(value)} ms` : `${(value / 1000).toFixed(2)} s`; }
export function isJsonMime(mimeType?: string) { return /(application\/json|text\/json|\+json)(?:;|$)/i.test(mimeType ?? ''); }
export function isRenderableImageMime(mimeType?: string) { return /^image\/(avif|apng|bmp|gif|jpeg|png|svg\+xml|webp|x-icon|vnd\.microsoft\.icon|pjpeg)(?:;|$)/i.test(mimeType ?? ''); }
export function isSvgMime(mimeType?: string) { return /svg\+xml/i.test(mimeType ?? ''); }
export function typeLabel(type: string) {
  if (type === 'xmlhttprequest') return 'XHR';
  if (type === 'websocket' || type === 'web_socket') return 'WebSocket';
  return type.replaceAll('_', ' ').replace(/\b\w/g, (letter) => letter.toUpperCase());
}
export function requestFailed(request: NetworkRequest) { return request.state === 'error' || (request.status ?? 0) >= 400; }
export function truncateMiddle(value: string, max = 200): string {
  if (value.length <= max) return value;
  const keep = Math.floor((max - 1) / 2);
  return `${value.slice(0, keep)}…${value.slice(value.length - keep)}`;
}
export function statusStyle(request: NetworkRequest) {
  if (requestFailed(request)) return 'bg-red-100 text-red-700 dark:bg-red-500/15 dark:text-red-300';
  if (request.status === undefined) return 'bg-slate-100 text-slate-600 dark:bg-white/8 dark:text-slate-300';
  if (request.status >= 300) return 'bg-amber-100 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300';
  return 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300';
}
