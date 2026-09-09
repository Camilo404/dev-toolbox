import { describe, expect, it } from 'vitest';
import type { NetworkRequest } from '../types';
import { generateRequestCode, mergeHeaderMap, psQuote, sanitizeHeaderValue } from './codegen';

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

  it('strips CRLF from header values', () => {
    expect(sanitizeHeaderValue('a\r\nb\nc')).toBe('a b c');
    const injected: NetworkRequest = {
      ...request, id: 'crlf', requestHeaders: [{ name: 'x-test', value: 'a\r\nInjected: yes' }],
    };
    for (const language of ['curl', 'fetch', 'axios', 'python', 'powershell'] as const) {
      const code = generateRequestCode(injected, language);
      expect(code).not.toContain('\r');
      // The value is folded onto one line so it cannot split headers.
      expect(code).toContain('a Injected: yes');
    }
    // The folded value must not create a second header line in curl.
    const curlLines = generateRequestCode(injected, 'curl').split('\n');
    expect(curlLines.filter((line) => line.includes('-H'))).toHaveLength(1);
  });

  it('omits placeholder and binary bodies with a comment', () => {
    const placeholder: NetworkRequest = { ...request, id: 'ph', requestBody: '[cuerpo binario: 12 bytes]' };
    expect(generateRequestCode(placeholder, 'curl')).not.toContain('--data-raw');
    expect(generateRequestCode(placeholder, 'curl')).toContain('binary body omitted (12 bytes)');
    expect(generateRequestCode(placeholder, 'fetch')).toContain('binary body omitted');
    const binary: NetworkRequest = { ...request, id: 'bin', hasBinaryRequestBody: true, requestBodyPlaceholderBytes: 99, requestBody: '[cuerpo binario: 99 bytes]' };
    expect(generateRequestCode(binary, 'axios')).not.toContain('99 bytes]\'');
    expect(generateRequestCode(binary, 'python')).toContain('binary body omitted (99 bytes)');
  });

  it('merges duplicate headers instead of last-wins', () => {
    const merged = mergeHeaderMap([
      { name: 'Accept', value: 'a' },
      { name: 'accept', value: 'b' },
      { name: 'Cookie', value: 'a=1' },
      { name: 'cookie', value: 'b=2' },
    ]);
    expect(merged['Accept']).toBe('a, b');
    expect(merged['Cookie']).toBe('a=1; b=2');
    expect(generateRequestCode({ ...request, id: 'dup', requestHeaders: [{ name: 'Accept', value: 'a' }, { name: 'Accept', value: 'b' }] }, 'fetch')).toContain('a, b');
  });

  it('emits -X only for non-GET', () => {
    const get: NetworkRequest = { ...request, id: 'get', method: 'GET', requestBody: undefined };
    expect(generateRequestCode(get, 'curl')).not.toContain('-X');
    const post: NetworkRequest = { ...request, id: 'post', method: 'POST' };
    expect(generateRequestCode(post, 'curl')).toContain('-X POST');
  });

  it('escapes single quotes in curl URLs and bodies', () => {
    const tricky: NetworkRequest = { ...request, id: 'q', url: "https://example.com/o'brien", requestBody: "it's" };
    const curl = generateRequestCode(tricky, 'curl');
    expect(curl).toContain("o'\\''brien");
    expect(curl).toContain("it'\\''s");
  });

  it('generates PowerShell with doubled single quotes', () => {
    expect(psQuote("O'Brien")).toBe("'O''Brien'");
    const tricky: NetworkRequest = { ...request, id: 'ps', url: "https://example.com/o'brien", requestBody: "it's", requestHeaders: [{ name: 'content-type', value: 'application/json' }] };
    const code = generateRequestCode(tricky, 'powershell');
    expect(code).toContain('Invoke-RestMethod');
    expect(code).toContain("'https://example.com/o''brien'");
    expect(code).toContain("-Body 'it''s'");
    expect(code).toContain('-Headers @{');
  });

  it('redacts the extended sensitive set', () => {
    const extended: NetworkRequest = {
      ...request, id: 'sens', requestHeaders: [
        { name: 'X-Auth-Token', value: 'tok' },
        { name: 'Set-Cookie', value: 'id=1' },
        { name: 'api-key', value: 'k' },
      ],
    };
    const curl = generateRequestCode(extended, 'curl');
    expect(curl).not.toContain('tok');
    expect(generateRequestCode(extended, 'curl', true)).toContain('tok');
  });
});
