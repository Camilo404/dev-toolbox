import { describe, expect, it } from 'vitest';
import { parseHarFile } from './harImport';

function harWith(entries: unknown[]) {
  return JSON.stringify({ log: { version: '1.2', entries } });
}

const entry = (overrides: Record<string, unknown> = {}) => ({
  startedDateTime: '2026-09-09T12:00:00.000Z',
  time: 120,
  request: {
    method: 'GET', url: 'https://example.com/a', httpVersion: 'HTTP/1.1',
    headers: [{ name: 'Accept', value: '*/*' }], queryString: [],
  },
  response: {
    status: 200, statusText: 'OK', httpVersion: 'HTTP/1.1',
    headers: [{ name: 'content-type', value: 'text/html' }],
    content: { size: 3, mimeType: 'text/html', text: 'hi!' },
  },
  ...overrides,
});

describe('har import', () => {
  it('parses entries into NetworkRequests with stable ids', () => {
    const first = parseHarFile(harWith([entry()]));
    const second = parseHarFile(harWith([entry()]));
    expect(first.requests).toHaveLength(1);
    expect(first.requests[0]!.id).toMatch(/^import-0-/);
    expect(first.requests[0]!.id).toBe(second.requests[0]!.id);
    expect(first.warnings).toEqual([]);
  });

  it('caps entries and warns', () => {
    const entries = Array.from({ length: 5 }, (_, index) => entry({ request: { method: 'GET', url: `https://example.com/${index}`, httpVersion: 'HTTP/1.1', headers: [] } }));
    const result = parseHarFile(harWith(entries), { maxEntries: 2 });
    expect(result.requests).toHaveLength(2);
    expect(result.warnings.join(' ')).toMatch(/Truncated to 2 of 5/);
  });

  it('warns on data: URLs and oversized base64', () => {
    const data = entry({ request: { method: 'GET', url: 'data:text/plain,hi', httpVersion: 'HTTP/1.1', headers: [] } });
    const big = entry({ response: { status: 200, statusText: 'OK', httpVersion: 'HTTP/1.1', headers: [], content: { size: 1, mimeType: 'text/plain', text: 'x'.repeat(2 * 1024 * 1024 + 1) } } });
    const result = parseHarFile(harWith([data, big]));
    expect(result.warnings.join(' ')).toMatch(/data:/);
    expect(result.warnings.join(' ')).toMatch(/exceeds 2 MiB/);
    expect(result.requests[1]!.responseBody).toBeUndefined();
  });

  it('rejects invalid JSON and invalid logs with coded errors', () => {
    expect(() => parseHarFile('not json')).toThrow('har-import-invalid-json');
    expect(() => parseHarFile(JSON.stringify({}))).toThrow('har-import-invalid-log');
  });
});
