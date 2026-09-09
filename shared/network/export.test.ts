import { describe, expect, it, vi } from 'vitest';
import type { NetworkRequest } from '../types';
import {
  buildRequestSnapshot,
  buildSingleRequestHar,
  ExportBudgetError,
  exportHarWithBodiesGuarded,
  isExportableRequest,
  isSensitiveHeader,
  REDACTED_VALUE,
  requestExportFileName,
  sanitizeRequestForExport,
  sanitizeRequestsForExport,
  SENSITIVE_HEADERS,
  serializeRequestSnapshot,
  serializeSingleRequestHar,
  validateSingleRequest,
} from './export';

const baseRequest: NetworkRequest = {
  id: 'req-1',
  url: 'https://api.example.com/users?q=ada',
  method: 'POST',
  type: 'fetch',
  startedAt: 1_700_000_000_000,
  completedAt: 1_700_000_000_120,
  duration: 120,
  status: 201,
  statusText: 'Created',
  state: 'complete',
  fromCache: false,
  protocol: 'h2',
  requestHeaders: [
    { name: 'content-type', value: 'application/json' },
    { name: 'Authorization', value: 'Bearer secret' },
    { name: 'Cookie', value: 'session=abc' },
  ],
  responseHeaders: [{ name: 'content-type', value: 'application/json' }],
  requestBody: '{"name":"Ada"}',
};

describe('request export validation', () => {
  it('accepts a well-formed request', () => {
    expect(validateSingleRequest(baseRequest)).toEqual([]);
    expect(isExportableRequest(baseRequest)).toBe(true);
  });

  it('rejects missing id, bad url, bad method and bad status', () => {
    expect(validateSingleRequest({ ...baseRequest, id: '  ' })[0]).toMatch(/id/);
    expect(validateSingleRequest({ ...baseRequest, url: 'data:text/plain,hi' })[0]).toMatch(/http\(s\)/);
    expect(validateSingleRequest({ ...baseRequest, url: 'not a url' })[0]).toMatch(/http\(s\)/);
    expect(validateSingleRequest({ ...baseRequest, method: '' })[0]).toMatch(/método/i);
    expect(validateSingleRequest({ ...baseRequest, status: 99 })[0]).toMatch(/status/);
    expect(validateSingleRequest({ ...baseRequest, requestHeaders: [{ name: '', value: 'x' }] })[0]).toMatch(/requestHeaders/);
    expect(validateSingleRequest(null)).toHaveLength(1);
  });

  it('rejects non-finite dates and oversized bodies', () => {
    expect(validateSingleRequest({ ...baseRequest, startedAt: Number.NaN })[0]).toMatch(/startedAt/);
    expect(validateSingleRequest({ ...baseRequest, duration: -1 })[0]).toMatch(/duration/);
    expect(validateSingleRequest({ ...baseRequest, requestBody: 'x'.repeat(1_000_001) })[0]).toMatch(/límite/);
  });
});

describe('request export redaction', () => {
  it('redacts sensitive headers by default and keeps them on opt-in', () => {
    const redacted = sanitizeRequestForExport(baseRequest);
    expect(redacted.requestHeaders.find((header) => header.name === 'Authorization')?.value).toBe(REDACTED_VALUE);
    expect(redacted.requestHeaders.find((header) => header.name === 'Cookie')?.value).toBe(REDACTED_VALUE);
    expect(redacted.requestHeaders.find((header) => header.name === 'content-type')?.value).toBe('application/json');

    const included = sanitizeRequestForExport(baseRequest, true);
    expect(included.requestHeaders.find((header) => header.name === 'Authorization')?.value).toBe('Bearer secret');
  });

  it('does not mutate the source request', () => {
    const original = structuredClone(baseRequest);
    sanitizeRequestForExport(baseRequest);
    expect(baseRequest).toEqual(original);
  });
});

describe('request snapshot', () => {
  it('builds a redacted snapshot that serializes to JSON', () => {
    const snapshot = buildRequestSnapshot(baseRequest, { title: 'Detalle' });
    expect(snapshot.redacted).toBe(true);
    expect(snapshot.title).toBe('Detalle');
    expect(snapshot.request.requestHeaders).not.toContainEqual({ name: 'Authorization', value: 'Bearer secret' });
    expect(() => JSON.parse(serializeRequestSnapshot(baseRequest))).not.toThrow();
  });

  it('includes an available body only when supplied and rejects oversized bodies', () => {
    const without = buildRequestSnapshot(baseRequest);
    expect(without).not.toHaveProperty('responseBody');
    const withBody = buildRequestSnapshot(baseRequest, {
      responseBody: { state: 'available', text: '{"ok":true}', mimeType: 'application/json' },
    });
    expect(withBody).toMatchObject({ responseBody: { text: '{"ok":true}' } });
    expect(() => buildRequestSnapshot(baseRequest, {
      responseBody: { state: 'available', text: 'x'.repeat(1_000_001) },
    })).toThrow(/límite/);
  });

  it('throws on invalid requests', () => {
    expect(() => buildRequestSnapshot({ ...baseRequest, url: 'ftp://example.com/x' })).toThrow(/no exportable/i);
  });
});

describe('single request HAR', () => {
  it('creates one entry with redaction by default', () => {
    const har = buildSingleRequestHar(baseRequest, { title: 'Solo una' });
    expect(har.log.entries).toHaveLength(1);
    expect(har.log.pages[0]).toMatchObject({ title: 'Solo una' });
    const entry = har.log.entries[0]!;
    expect(entry.request.queryString).toEqual([{ name: 'q', value: 'ada' }]);
    expect(JSON.stringify(entry)).not.toContain('Bearer secret');
    expect(JSON.stringify(buildSingleRequestHar(baseRequest, { includeSensitive: true }))).toContain('Bearer secret');
    expect(() => JSON.parse(serializeSingleRequestHar(baseRequest))).not.toThrow();
  });

  it('embeds the response body only when supplied', () => {
    const empty = buildSingleRequestHar(baseRequest);
    expect(empty.log.entries[0]!.response.content).not.toHaveProperty('text');
    const full = buildSingleRequestHar(baseRequest, {
      responseBody: { state: 'available', text: 'e30=', base64Encoded: true, mimeType: 'application/json' },
    });
    expect(full.log.entries[0]!.response.content).toMatchObject({ text: 'e30=', encoding: 'base64' });
  });
});

describe('request export file names', () => {
  it('generates filesystem-safe names', () => {
    const name = requestExportFileName(baseRequest, 'json');
    expect(name).toMatch(/^request-post-api\.example\.com-req-1\.json$/);
    const weird = requestExportFileName({ ...baseRequest, id: '../../A B', url: 'https://x.test/a' }, 'har');
    expect(weird).not.toMatch(/\.\.|\s|\//);
    expect(weird.endsWith('.har')).toBe(true);
  });
});

describe('bulk export privacy', () => {
  it('exposes the single sensitive-header source including set-cookie', () => {
    for (const name of ['authorization', 'cookie', 'cookie2', 'set-cookie', 'set-cookie2', 'proxy-authorization', 'proxy-authenticate', 'x-api-key', 'x-api-secret', 'x-auth-token', 'x-access-token', 'api-key']) {
      expect(SENSITIVE_HEADERS.has(name)).toBe(true);
      expect(isSensitiveHeader(name)).toBe(true);
      expect(isSensitiveHeader(name.toUpperCase())).toBe(true);
    }
    expect(isSensitiveHeader('content-type')).toBe(false);
  });

  it('redacts set-cookie response headers by default', () => {
    const withCookies: NetworkRequest = {
      ...baseRequest,
      responseHeaders: [{ name: 'Set-Cookie', value: 'session=abc; Path=/' }],
    };
    const redacted = sanitizeRequestForExport(withCookies);
    expect(redacted.responseHeaders[0]!.value).toBe(REDACTED_VALUE);
    expect(sanitizeRequestForExport(withCookies, true).responseHeaders[0]!.value).toBe('session=abc; Path=/');
  });

  it('sanitizeRequestsForExport deep-clones and redacts request and response', () => {
    const requests: NetworkRequest[] = [{ ...baseRequest, responseHeaders: [{ name: 'Set-Cookie', value: 's=1' }] }];
    const sanitized = sanitizeRequestsForExport(requests, false);
    expect(sanitized[0]!.requestHeaders.find((header) => header.name === 'Authorization')?.value).toBe(REDACTED_VALUE);
    expect(sanitized[0]!.responseHeaders[0]!.value).toBe(REDACTED_VALUE);
    // Source untouched (deep clone).
    expect(requests[0]!.requestHeaders.find((header) => header.name === 'Authorization')?.value).toBe('Bearer secret');
    const included = sanitizeRequestsForExport(requests, true);
    expect(included[0]!.requestHeaders.find((header) => header.name === 'Authorization')?.value).toBe('Bearer secret');
  });

  it('flags redacted single-request HAR exports', () => {
    const har = buildSingleRequestHar(baseRequest);
    expect((har.log as Record<string, unknown>)._redacted).toBe(true);
    expect(JSON.stringify(har.log.creator)).toContain('redacted');
  });

  it('guards bulk body export by count and bytes with progress', async () => {
    const one: NetworkRequest = { ...baseRequest, id: 'a', responseBody: { state: 'available', capturedSize: 10 } };
    const two: NetworkRequest = { ...baseRequest, id: 'b', responseBody: { state: 'available', capturedSize: 10 } };
    const getBody = vi.fn(async (id: string) => ({ state: 'available' as const, text: `body-${id}` }));
    const seen: [number, number][] = [];
    const bodies = await exportHarWithBodiesGuarded([one, two], getBody, { onProgress: (done, total) => { seen.push([done, total]); } });
    expect(bodies.size).toBe(2);
    expect(getBody).toHaveBeenCalledTimes(2);
    // Sequential: first call resolves before the second starts (single-threaded awaits in order).
    expect(getBody.mock.calls[0]![0]).toBe('a');
    expect(seen).toEqual([[1, 2], [2, 2]]);
  });

  it('rejects over-budget bulk exports naming counts and bytes', async () => {
    const many: NetworkRequest[] = Array.from({ length: 5 }, (_, index) => ({
      ...baseRequest, id: `r-${index}`, responseBody: { state: 'available' as const, capturedSize: 1024 },
    }));
    const getBody = vi.fn(async () => ({ state: 'available' as const, text: 'x' }));
    await expect(exportHarWithBodiesGuarded(many, getBody, { maxBodies: 2 })).rejects.toBeInstanceOf(ExportBudgetError);
    await expect(exportHarWithBodiesGuarded(many, getBody, { maxBodies: 2 })).rejects.toThrow(/5 cuerpos/);
    expect(getBody).not.toHaveBeenCalled();
    await expect(exportHarWithBodiesGuarded(many, getBody, { maxBytes: 100 })).rejects.toThrow(/bytes/);
  });
});
