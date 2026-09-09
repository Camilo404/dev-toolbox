import { downloadBlob } from '@/shared/download';
import { buildSingleRequestHar, buildRequestSnapshot, requestExportFileName, sanitizeRequestsForExport, type RequestExportOptions } from '@/shared/network/export';
import { buildHar } from '@/shared/network/har';
import type { NetworkRequest, NetworkResponseBody } from '@/shared/types';

export class DownloadImageError extends Error {
  code = 'response-image-invalid-base64';
  constructor() {
    super('response-image-invalid-base64');
    this.name = 'DownloadImageError';
  }
}

export interface BulkHarOptions {
  includeSensitive?: boolean;
}

export function downloadHar(requests: NetworkRequest[], title: string, bodies?: Map<string, NetworkResponseBody>, opts: BulkHarOptions = {}) {
  const includeSensitive = opts.includeSensitive ?? false;
  const sanitized = sanitizeRequestsForExport(requests, includeSensitive);
  downloadJson(buildHar(sanitized, title, bodies, { redacted: !includeSensitive }), `network-${timestamp()}.har`);
}

export function downloadRequestSnapshot(request: NetworkRequest, options: RequestExportOptions = {}) {
  downloadJson(buildRequestSnapshot(request, options), requestExportFileName(request, 'json'));
}

export function downloadSingleRequestHar(request: NetworkRequest, options: RequestExportOptions = {}) {
  downloadJson(buildSingleRequestHar(request, options), requestExportFileName(request, 'har'));
}

export function downloadBase64Image(value: string, mimeType: string, requestUrl: string) {
  let bytes: Uint8Array;
  try {
    const clean = value.includes(',') ? (value.split(',').pop() ?? value) : value;
    bytes = Uint8Array.from(atob(clean.replace(/\s+/g, '')), (character) => character.charCodeAt(0));
  } catch {
    throw new DownloadImageError();
  }
  downloadBlob(new Blob([bytes as unknown as BlobPart], { type: mimeType }), imageFileName(requestUrl, mimeType));
}

function downloadJson(value: unknown, name: string) {
  downloadBlob(new Blob([JSON.stringify(value, null, 2)], { type: 'application/json' }), name);
}

const EXTENSION_OVERRIDES: Record<string, string> = {
  'svg+xml': 'svg',
  'x-icon': 'ico',
  'vnd.microsoft.icon': 'ico',
  pjpeg: 'jpg',
};

export function imageFileName(requestUrl: string, mimeType: string) {
  try {
    const name = decodeURIComponent(new URL(requestUrl).pathname.split('/').filter(Boolean).at(-1) || '');
    if (/\.(avif|bmp|gif|jpe?g|png|svg|webp|ico)$/i.test(name)) return name;
  } catch { /* Use the generated name below. */ }
  const raw = mimeType.split('/')[1]?.split(';')[0]?.trim().toLowerCase() || 'png';
  const extension = EXTENSION_OVERRIDES[raw] ?? raw.replace('x-icon', 'ico');
  return `response-image.${extension}`;
}

function timestamp() { return new Date().toISOString().replaceAll(':', '-').replace('.', '-'); }
