import { describe, expect, it } from 'vitest';
import type { NetworkRequest } from '../types';
import { generateRequestCode } from './codegen';

const request: NetworkRequest = {
  id: '1', url: 'https://example.com/api', method: 'POST', type: 'fetch', startedAt: 1,
  state: 'complete', fromCache: false, requestHeaders: [
    { name: 'content-type', value: 'application/json' },
    { name: 'authorization', value: 'Bearer secret' },
  ], responseHeaders: [], requestBody: '{"ok":true}',
};

describe('request code generation', () => {
  it('redacts sensitive headers by default', () => {
    const result = generateRequestCode(request, 'curl');
    expect(result).toContain('content-type');
    expect(result).not.toContain('Bearer secret');
  });

  it('can include sensitive headers explicitly', () => {
    expect(generateRequestCode(request, 'fetch', true)).toContain('Bearer secret');
  });

  it('generates safe fetch code that does not assume JSON', () => {
    const result = generateRequestCode(request, 'fetch');
    expect(result).not.toMatch(/const data = await response\.json\(\);/);
    expect(result).toContain('if (!response.ok)');
    expect(result).toContain("response.status === 204");
    expect(result).toContain("content-type");
    expect(result).toContain('await response.text()');
    expect(result).toContain('await response.json()');
  });

  it('keeps fetch header redaction working with the safe shape', () => {
    expect(generateRequestCode(request, 'fetch')).not.toContain('Bearer secret');
    expect(generateRequestCode(request, 'fetch', true)).toContain('Bearer secret');
  });
  it('generates axios and Python examples', () => {
    expect(generateRequestCode(request, 'axios')).toContain("import axios from 'axios'");
    expect(generateRequestCode(request, 'python')).toContain('requests.request');
  });
});
