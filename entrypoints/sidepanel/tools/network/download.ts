import { buildSingleRequestHar, buildRequestSnapshot, requestExportFileName, type RequestExportOptions } from '@/shared/network/export';
import { buildHar } from '@/shared/network/har';
import type { NetworkRequest, NetworkResponseBody } from '@/shared/types';

export function downloadHar(requests: NetworkRequest[], title: string, bodies?: Map<string, NetworkResponseBody>) {
  downloadJson(buildHar(requests, title, bodies), `network-${timestamp()}.har`);
}

export function downloadRequestSnapshot(request: NetworkRequest, options: RequestExportOptions = {}) {
  downloadJson(buildRequestSnapshot(request, options), requestExportFileName(request, 'json'));
}

export function downloadSingleRequestHar(request: NetworkRequest, options: RequestExportOptions = {}) {
  downloadJson(buildSingleRequestHar(request, options), requestExportFileName(request, 'har'));
}

export function downloadBase64Image(value: string, mimeType: string, requestUrl: string) {
  const bytes = Uint8Array.from(atob(value), (character) => character.charCodeAt(0));
  const objectUrl = URL.createObjectURL(new Blob([bytes], { type: mimeType }));
  const anchor = document.createElement('a');
  anchor.href = objectUrl;
  anchor.download = imageFileName(requestUrl, mimeType);
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(objectUrl), 0);
}

function downloadJson(value: unknown, name: string) {
  const objectUrl = URL.createObjectURL(new Blob([JSON.stringify(value, null, 2)], { type: 'application/json' }));
  const anchor = document.createElement('a');
  anchor.href = objectUrl;
  anchor.download = name;
  anchor.click();
  URL.revokeObjectURL(objectUrl);
}

function imageFileName(requestUrl: string, mimeType: string) {
  try {
    const name = decodeURIComponent(new URL(requestUrl).pathname.split('/').filter(Boolean).at(-1) || '');
    if (/\.(avif|bmp|gif|jpe?g|png|svg|webp|ico)$/i.test(name)) return name;
  } catch { /* Use the generated name below. */ }
  const extension = mimeType.split('/')[1]?.replace('x-icon', 'ico') || 'png';
  return `response-image.${extension}`;
}

function timestamp() { return new Date().toISOString().replaceAll(':', '-'); }
