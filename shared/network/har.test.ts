import { describe, expect, it } from 'vitest';
import type { NetworkRequest, NetworkResponseBody } from '../types';
import { buildHar, byteLength, normalizeHttpVersion, parseCookieHeader, parseSetCookieHeaders } from './har';

const request: NetworkRequest = {
  id: 'request-1', url: 'https://example.com/api?q=one', method: 'POST', type: 'fetch',
  startedAt: 1_700_000_000_000, completedAt: 1_700_000_000_125, duration: 125,
  status: 201, statusText: 'Created', state: 'complete', fromCache: false,
  protocol: 'h2', requestHeaders: [{ name: 'content-type', value: 'application/json' }],
  responseHeaders: [{ name: 'content-type', value: 'application/json' }], requestBody: '{"name":"Ada"}',
};

describe('HAR export', () => {
  it('creates a valid entry with request payload and query string', () => {
    const har = buildHar([request], 'Example');
    const entry = har.log.entries[0]!;
    expect(entry.request.queryString).toEqual([{ name: 'q', value: 'one' }]);
    expect(entry.request.postData?.text).toBe('{"name":"Ada"}');
    expect(entry.response.httpVersion).toBe('HTTP/2');
  });

  it('includes a response body only when explicitly supplied', () => {
    const body: NetworkResponseBody = { state: 'available', text: 'eyJvayI6dHJ1ZX0=', base64Encoded: true, mimeType: 'application/json' };
    const har = buildHar([request], 'Example', new Map([[request.id, body]]));
    expect(har.log.entries[0]!.response.content).toMatchObject({ text: body.text, encoding: 'base64' });
    expect(buildHar([request], 'Example').log.entries[0]!.response.content).not.toHaveProperty('text');
  });

  it('never throws on NaN/invalid startedAt and emits valid ISO dates', () => {
    const invalid = { ...request, id: 'bad-date', startedAt: Number.NaN };
    const har = buildHar([invalid], 'Example');
    expect(() => buildHar([invalid], 'Example')).not.toThrow();
    expect(Number.isNaN(Date.parse(har.log.pages[0]!.startedDateTime))).toBe(false);
    expect(Number.isNaN(Date.parse(har.log.entries[0]!.startedDateTime))).toBe(false);
  });

  it('uses the earliest startedAt for the page date regardless of request order', () => {
    const early = { ...request, id: 'early', startedAt: 1_700_000_000_000 };
    const late = { ...request, id: 'late', startedAt: 1_700_000_100_000 };
    const har = buildHar([late, early], 'Example');
    expect(har.log.pages[0]!.startedDateTime).toBe(new Date(early.startedAt).toISOString());
  });

  it('emits pageTimings with -1 sentinels', () => {
    const har = buildHar([request], 'Example');
    expect(har.log.pages[0]!.pageTimings).toEqual({ onContentLoad: -1, onLoad: -1 });
  });

  it('emits full timings with -1 defaults and real values when present', () => {
    const plain = buildHar([request], 'Example').log.entries[0]!.timings;
    expect(plain).toMatchObject({ blocked: -1, dns: -1, connect: -1, ssl: -1, send: 0, wait: 125, receive: 0 });
    const timed = { ...request, id: 'timed', timings: { blocked: 1, dns: 2, connect: 3, ssl: 4, send: 5, wait: 120, receive: 6 } };
    const entry = buildHar([timed], 'Example').log.entries[0]!;
    expect(entry.timings).toMatchObject({ blocked: 1, dns: 2, connect: 3, ssl: 4, send: 5, wait: 120, receive: 6 });
  });

  it('normalizes HTTP versions', () => {
    expect(normalizeHttpVersion('h2')).toBe('HTTP/2');
    expect(normalizeHttpVersion('h3')).toBe('HTTP/3');
    expect(normalizeHttpVersion('http/1.1')).toBe('HTTP/1.1');
    expect(normalizeHttpVersion('http/1.0')).toBe('HTTP/1.0');
    expect(normalizeHttpVersion('http/2+quic')).toBe('HTTP/2');
    expect(normalizeHttpVersion(undefined)).toBe('HTTP/1.1');
    expect(normalizeHttpVersion('garbage')).toBe('HTTP/1.1');
  });

  it('parses Cookie and Set-Cookie headers', () => {
    expect(parseCookieHeader([{ name: 'Cookie', value: 'a=1; b=2' }])).toEqual([{ name: 'a', value: '1' }, { name: 'b', value: '2' }]);
    expect(parseSetCookieHeaders(['id=a; Path=/', 'theme=light; Path=/'])).toEqual([{ name: 'id', value: 'a' }, { name: 'theme', value: 'light' }]);
    const withRaw = { ...request, id: 'cookies', requestHeaders: [{ name: 'Cookie', value: 'a=1; b=2' }], responseHeaders: [{ name: 'content-type', value: 'text/html' }], responseSetCookies: ['id=a; Path=/'] } as NetworkRequest;
    const entry = buildHar([withRaw], 'Example').log.entries[0]!;
    expect(entry.request.cookies).toEqual([{ name: 'a', value: '1' }, { name: 'b', value: '2' }]);
    expect(entry.response.cookies).toEqual([{ name: 'id', value: 'a' }]);
  });

  it('omits placeholder and binary bodies from postData', () => {
    const placeholder = { ...request, id: 'ph', requestBody: '[cuerpo binario: 42 bytes]' };
    expect(buildHar([placeholder], 'Example').log.entries[0]!.request).not.toHaveProperty('postData');
    const binary = { ...request, id: 'bin', hasBinaryRequestBody: true, requestBodyPlaceholderBytes: 42 };
    expect(buildHar([binary], 'Example').log.entries[0]!.request).not.toHaveProperty('postData');
  });

  it('measures bodySize in bytes, not UTF-16 units', () => {
    expect(byteLength('á')).toBe(2);
    expect(byteLength('😀')).toBe(4);
    const emoji = { ...request, id: 'emoji', requestBody: '😀' };
    expect(buildHar([emoji], 'Example').log.entries[0]!.request.bodySize).toBe(4);
  });

  it('falls back to application/octet-stream for missing mimeType', () => {
    const bare = { ...request, id: 'bare', responseHeaders: [] };
    expect(buildHar([bare], 'Example').log.entries[0]!.response.content.mimeType).toBe('application/octet-stream');
  });

  it('omits serverIPAddress when no IP is known', () => {
    expect(buildHar([request], 'Example').log.entries[0]!).not.toHaveProperty('serverIPAddress');
    const withIp = { ...request, id: 'ip', ip: '93.184.216.34' };
    expect(buildHar([withIp], 'Example').log.entries[0]!.serverIPAddress).toBe('93.184.216.34');
  });

  it('marks redacted bulk exports in creator comment and _redacted', () => {
    const har = buildHar([request], 'Example', undefined, { redacted: true });
    expect(har.log.creator).toMatchObject({ name: 'Dev Toolbox' });
    expect(JSON.stringify(har)).toContain('redacted');
    expect((har.log as Record<string, unknown>)._redacted).toBe(true);
  });
});
