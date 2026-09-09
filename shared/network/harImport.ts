import type { NetworkRequest } from '../types';

export interface HarImportOptions {
  maxEntries?: number;
}

export interface HarImportResult {
  requests: NetworkRequest[];
  warnings: string[];
}

const MAX_BASE64_CHARS = 2 * 1024 * 1024;

function hashString(value: string): string {
  let hash = 0;
  for (let i = 0; i < value.length; i += 1) {
    hash = (Math.imul(hash, 31) + value.charCodeAt(i)) | 0;
  }
  return Math.abs(hash).toString(36);
}

function toHeaders(list: unknown): { name: string; value: string }[] {
  if (!Array.isArray(list)) return [];
  const out: { name: string; value: string }[] = [];
  for (const item of list) {
    const entry = item as { name?: unknown; value?: unknown };
    if (typeof entry?.name !== 'string' || typeof entry?.value !== 'string') continue;
    if (!entry.name.trim()) continue;
    out.push({ name: entry.name, value: entry.value });
  }
  return out;
}

function headerValue(headers: { name: string; value: string }[], name: string): string | undefined {
  return headers.find((header) => header.name.toLowerCase() === name)?.value;
}

function guessType(entry: Record<string, unknown>): string {
  const resourceType = (entry['_resourceType'] as string) || '';
  if (resourceType) return String(resourceType);
  const mime = String(headerValue(toHeaders((entry['response'] as Record<string, unknown> | undefined)?.['headers']), 'content-type') ?? '');
  if (/javascript|ecmascript/i.test(mime)) return 'script';
  if (/css/i.test(mime)) return 'stylesheet';
  if (/image/i.test(mime)) return 'image';
  if (/font/i.test(mime)) return 'font';
  if (/audio|video/i.test(mime)) return 'media';
  return 'fetch';
}

export function parseHarFile(text: string, options: HarImportOptions = {}): HarImportResult {
  const maxEntries = options.maxEntries ?? 1000;
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error('har-import-invalid-json');
  }
  const log = (parsed as Record<string, unknown> | null)?.['log'] as Record<string, unknown> | undefined;
  if (!log || !Array.isArray(log['entries'])) throw new Error('har-import-invalid-log');
  const entries = log['entries'] as Record<string, unknown>[];
  const warnings: string[] = [];
  const requests: NetworkRequest[] = [];
  const total = Math.min(entries.length, maxEntries);
  if (entries.length > maxEntries) warnings.push(`Truncated to ${maxEntries} of ${entries.length} entries.`);
  for (let i = 0; i < total; i += 1) {
    const entry = entries[i] ?? {};
    const req = (entry['request'] as Record<string, unknown> | undefined) ?? {};
    const res = (entry['response'] as Record<string, unknown> | undefined) ?? {};
    const url = typeof req['url'] === 'string' ? req['url'] : '';
    if (!url) { warnings.push(`Entry ${i} skipped: missing url.`); continue; }
    if (url.startsWith('data:')) warnings.push(`Entry ${i} uses a data: URL; display only.`);
    const started = typeof entry['startedDateTime'] === 'string' ? Date.parse(entry['startedDateTime']) : Number.NaN;
    const startedAt = Number.isFinite(started) ? started : Date.now();
    const duration = typeof entry['time'] === 'number' && Number.isFinite(entry['time']) && entry['time'] >= 0 ? entry['time'] : 0;
    const method = typeof req['method'] === 'string' && req['method'].trim() ? req['method'] : 'GET';
    const status = typeof res['status'] === 'number' && Number.isInteger(res['status']) ? res['status'] : undefined;
    const content = (res['content'] as Record<string, unknown> | undefined) ?? {};
    const responseText = typeof content['text'] === 'string' ? content['text'] : undefined;
    if (responseText && responseText.length > MAX_BASE64_CHARS) {
      warnings.push(`Entry ${i} body exceeds 2 MiB; marked unavailable.`);
    }
    const postData = req['postData'] as Record<string, unknown> | undefined;
    const requestBody = typeof postData?.['text'] === 'string' ? (postData['text'] as string) : undefined;
    const id = `import-${i}-${hashString(`${url}|${typeof entry['startedDateTime'] === 'string' ? entry['startedDateTime'] : startedAt}`)}`;
    const mimeType = typeof content['mimeType'] === 'string' ? (content['mimeType'] as string) : headerValue(toHeaders(res['headers']), 'content-type');
    requests.push({
      id,
      url,
      method,
      type: guessType(entry),
      startedAt,
      completedAt: startedAt + duration,
      duration,
      status,
      statusText: typeof res['statusText'] === 'string' ? (res['statusText'] as string) : undefined,
      state: status === undefined ? 'pending' : status >= 400 ? 'error' : 'complete',
      fromCache: false,
      requestHeaders: toHeaders(req['headers']),
      responseHeaders: toHeaders(res['headers']),
      ...(requestBody ? { requestBody } : {}),
      protocol: typeof req['httpVersion'] === 'string' ? (req['httpVersion'] as string) : 'HTTP/1.1',
      mimeType: mimeType ?? undefined,
      resourceSize: typeof content['size'] === 'number' ? (content['size'] as number) : undefined,
      responseBody: responseText && responseText.length <= MAX_BASE64_CHARS
        ? {
          state: 'available',
          text: responseText,
          base64Encoded: (content['encoding'] as string) === 'base64',
          mimeType: mimeType ?? undefined,
        }
        : undefined,
    });
  }
  return { requests, warnings };
}
