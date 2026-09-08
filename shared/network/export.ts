import type { NetworkHeader, NetworkRequest, NetworkResponseBody } from '../types';
import { buildHar } from './har';

export const REDACTED_VALUE = '[redacted]';
export const REQUEST_EXPORT_MAX_BODY_CHARS = 1_000_000;

const SENSITIVE_HEADERS = new Set(['authorization', 'cookie', 'proxy-authorization', 'x-api-key']);

export interface RequestExportOptions {
  includeSensitive?: boolean;
  title?: string;
  responseBody?: NetworkResponseBody;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isValidHeaders(value: unknown): value is NetworkHeader[] {
  if (!Array.isArray(value)) return false;
  return value.every((header) => isRecord(header)
    && typeof header['name'] === 'string'
    && (header['name'] as string).trim().length > 0
    && typeof header['value'] === 'string');
}

function isHttpUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch { return false; }
}

export function validateSingleRequest(request: unknown): string[] {
  const errors: string[] = [];
  if (!isRecord(request)) return ['La petición no es un objeto válido.'];
  const candidate = request as Record<string, unknown>;

  if (typeof candidate['id'] !== 'string' || !(candidate['id'] as string).trim()) {
    errors.push('La petición necesita un id no vacío.');
  }
  if (typeof candidate['url'] !== 'string' || !(candidate['url'] as string).trim()) {
    errors.push('La petición necesita una URL no vacía.');
  } else if (!isHttpUrl(candidate['url'] as string)) {
    errors.push('La URL debe ser http(s) válida para exportar.');
  }
  if (typeof candidate['method'] !== 'string' || !(candidate['method'] as string).trim()) {
    errors.push('La petición necesita un método HTTP.');
  } else if (!/^[A-Za-z][A-Za-z0-9!#$&'*+.^_`|~-]{0,31}$/.test((candidate['method'] as string).trim())) {
    errors.push('El método HTTP no es válido.');
  }
  if (typeof candidate['type'] !== 'string' || !(candidate['type'] as string).trim()) {
    errors.push('La petición necesita un tipo de recurso.');
  }
  if (typeof candidate['startedAt'] !== 'number' || !Number.isFinite(candidate['startedAt'] as number)) {
    errors.push('La petición necesita un startedAt numérico válido.');
  }
  if (candidate['completedAt'] !== undefined
    && (typeof candidate['completedAt'] !== 'number' || !Number.isFinite(candidate['completedAt'] as number))) {
    errors.push('completedAt debe ser un número finito.');
  }
  if (candidate['duration'] !== undefined
    && (typeof candidate['duration'] !== 'number' || !Number.isFinite(candidate['duration'] as number) || (candidate['duration'] as number) < 0)) {
    errors.push('duration debe ser un número finito mayor o igual a 0.');
  }
  if (candidate['status'] !== undefined) {
    const status = candidate['status'] as unknown;
    if (typeof status !== 'number' || !Number.isInteger(status) || status < 100 || status > 699) {
      errors.push('status debe ser un entero entre 100 y 699.');
    }
  }
  if (!isValidHeaders(candidate['requestHeaders'])) {
    errors.push('requestHeaders debe ser una lista de {name, value}.');
  }
  if (!isValidHeaders(candidate['responseHeaders'])) {
    errors.push('responseHeaders debe ser una lista de {name, value}.');
  }
  if (candidate['requestBody'] !== undefined) {
    if (typeof candidate['requestBody'] !== 'string') {
      errors.push('requestBody debe ser texto.');
    } else if ((candidate['requestBody'] as string).length > REQUEST_EXPORT_MAX_BODY_CHARS) {
      errors.push(`requestBody supera el límite de ${REQUEST_EXPORT_MAX_BODY_CHARS} caracteres.`);
    }
  }
  return errors;
}

export function isExportableRequest(request: unknown): boolean {
  return validateSingleRequest(request).length === 0;
}

export function sanitizeHeaders(headers: NetworkHeader[], includeSensitive = false): NetworkHeader[] {
  return headers.map((header) => ({
    name: header.name,
    value: !includeSensitive && SENSITIVE_HEADERS.has(header.name.toLowerCase()) ? REDACTED_VALUE : header.value,
  }));
}

export function sanitizeRequestForExport(request: NetworkRequest, includeSensitive = false): NetworkRequest {
  return {
    ...request,
    requestHeaders: sanitizeHeaders(request.requestHeaders, includeSensitive),
    responseHeaders: sanitizeHeaders(request.responseHeaders, includeSensitive),
  };
}

function assertExportable(request: NetworkRequest): void {
  const errors = validateSingleRequest(request);
  if (errors.length) throw new Error(`Petición no exportable: ${errors[0]}`);
}

function sanitizeExportBody(body: NetworkResponseBody | undefined): NetworkResponseBody | undefined {
  if (!body || body.state !== 'available' || body.text === undefined) return undefined;
  if (body.text.length > REQUEST_EXPORT_MAX_BODY_CHARS) {
    throw new Error(`El cuerpo supera el límite de ${REQUEST_EXPORT_MAX_BODY_CHARS} caracteres.`);
  }
  return {
    state: body.state,
    text: body.text,
    ...(body.base64Encoded !== undefined ? { base64Encoded: body.base64Encoded } : {}),
    ...(body.mimeType !== undefined ? { mimeType: body.mimeType } : {}),
    ...(body.charset !== undefined ? { charset: body.charset } : {}),
    ...(body.originalSize !== undefined ? { originalSize: body.originalSize } : {}),
    ...(body.capturedSize !== undefined ? { capturedSize: body.capturedSize } : {}),
    ...(body.truncated !== undefined ? { truncated: body.truncated } : {}),
  };
}

export function buildRequestSnapshot(request: NetworkRequest, options: RequestExportOptions = {}) {
  assertExportable(request);
  const includeSensitive = options.includeSensitive ?? false;
  const sanitized = sanitizeRequestForExport(request, includeSensitive);
  return {
    exportedAt: new Date(sanitized.startedAt && Number.isFinite(sanitized.startedAt) ? sanitized.startedAt : Date.now()).toISOString(),
    generator: { name: 'Dev Toolbox', version: '0.1.1' },
    title: options.title ?? sanitized.url,
    redacted: !includeSensitive,
    request: sanitized,
    ...(sanitizeExportBody(options.responseBody) ? { responseBody: sanitizeExportBody(options.responseBody) } : {}),
  };
}

export function serializeRequestSnapshot(request: NetworkRequest, options: RequestExportOptions = {}): string {
  return JSON.stringify(buildRequestSnapshot(request, options), null, 2);
}

export function buildSingleRequestHar(request: NetworkRequest, options: RequestExportOptions = {}) {
  assertExportable(request);
  const includeSensitive = options.includeSensitive ?? false;
  const sanitized = sanitizeRequestForExport(request, includeSensitive);
  const bodies = sanitizeExportBody(options.responseBody)
    ? new Map<string, NetworkResponseBody>([[sanitized.id, sanitizeExportBody(options.responseBody)!]])
    : undefined;
  return buildHar([sanitized], options.title ?? sanitized.url, bodies);
}

export function serializeSingleRequestHar(request: NetworkRequest, options: RequestExportOptions = {}): string {
  return JSON.stringify(buildSingleRequestHar(request, options), null, 2);
}

export function requestExportFileName(request: NetworkRequest, extension: 'json' | 'har'): string {
  const method = (request.method || 'request').toLowerCase().replace(/[^a-z0-9]+/g, '') || 'request';
  let host = 'unknown-host';
  try { host = new URL(request.url).host.toLowerCase().replace(/[^a-z0-9.-]+/g, '-').replace(/^-+|-+$/g, '') || host; }
  catch { /* keep fallback host */ }
  const safeId = request.id.toLowerCase().replace(/[^a-z0-9-_]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'request';
  return `request-${method}-${host}-${safeId}.${extension}`;
}
