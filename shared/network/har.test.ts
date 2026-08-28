import { describe, expect, it } from 'vitest';
import type { NetworkRequest, NetworkResponseBody } from '../types';
import { buildHar } from './har';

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
    expect(entry.response.httpVersion).toBe('h2');
  });

  it('includes a response body only when explicitly supplied', () => {
    const body: NetworkResponseBody = { state: 'available', text: 'eyJvayI6dHJ1ZX0=', base64Encoded: true, mimeType: 'application/json' };
    const har = buildHar([request], 'Example', new Map([[request.id, body]]));
    expect(har.log.entries[0]!.response.content).toMatchObject({ text: body.text, encoding: 'base64' });
    expect(buildHar([request], 'Example').log.entries[0]!.response.content).not.toHaveProperty('text');
  });
});
