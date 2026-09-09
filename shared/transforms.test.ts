import { describe, expect, it } from 'vitest';
import { classifyTimestamp, decodeBase64, decodeBase64Url, decodeJwt, diffLines, encodeBase64, encodeBase64Url, formatJson, jsonToTypescript, minifyJson, normalizeJsonForDiff, sortJson, TIMESTAMP_MS_THRESHOLD, timestampToDate } from './transforms';

describe('JSON tools', () => {
  it('formats and minifies valid JSON', () => {
    expect(formatJson('{"ok":true}')).toBe('{\n  "ok": true\n}');
    expect(minifyJson('{ "ok": true }')).toBe('{"ok":true}');
  });

  it('creates TypeScript interfaces for nested data', () => {
    const result = jsonToTypescript('{"user":{"id":1,"active":true}}');
    expect(result).toContain('export interface Root');
    expect(result).toContain('user: User;');
    expect(result).toContain('id: number;');
  });

  it('rejects invalid JSON', () => {
    expect(() => formatJson('{nope}')).toThrow();
  });

  it('sorts object keys recursively without reordering arrays', () => {
    expect(sortJson('{"z":{"b":1,"a":2},"a":[{"d":1,"c":2}]}')).toBe(`{
  "a": [
    {
      "c": 2,
      "d": 1
    }
  ],
  "z": {
    "a": 2,
    "b": 1
  }
}`);
  });
});

describe('JWT tools', () => {
  it('decodes UTF-8 Base64URL claims', () => {
    const header = encodeBase64(JSON.stringify({ alg: 'none' })).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
    const payload = encodeBase64(JSON.stringify({ name: 'José', exp: 2_000_000_000 })).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
    expect(decodeJwt(`${header}.${payload}.signature`).payload.name).toBe('José');
  });

  it('rejects malformed tokens', () => expect(() => decodeJwt('not-a-token')).toThrow('header, payload y firma'));

  it('accepts a JWT without signature when header and payload are valid objects', () => {
    const header = encodeBase64(JSON.stringify({ alg: 'none' })).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
    const payload = encodeBase64(JSON.stringify({ sub: '123' })).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
    const decoded = decodeJwt(`${header}.${payload}.`);
    expect(decoded.header.alg).toBe('none');
    expect(decoded.payload.sub).toBe('123');
    expect(decoded.signature).toBe('');
  });

  it('rejects a JWT with primitive payload', () => {
    const header = encodeBase64(JSON.stringify({ alg: 'none' })).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
    const payload = encodeBase64(JSON.stringify(123)).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
    expect(() => decodeJwt(`${header}.${payload}.signature`)).toThrow('JSON Base64URL válido');
  });

  it('rejects a JWT with array payload', () => {
    const header = encodeBase64(JSON.stringify({ alg: 'none' })).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
    const payload = encodeBase64(JSON.stringify([1, 2, 3])).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
    expect(() => decodeJwt(`${header}.${payload}.signature`)).toThrow('JSON Base64URL válido');
  });
});

describe('encoders and timestamps', () => {
  it('round-trips Unicode through Base64', () => expect(decodeBase64(encodeBase64('¡Hola, 世界!'))).toBe('¡Hola, 世界!'));
  it('round-trips ASCII and emoji through Base64URL with and without padding', () => {
    expect(decodeBase64Url(encodeBase64Url('hello'))).toBe('hello');
    expect(decodeBase64Url(encodeBase64Url('🎉 fiesta 🎉'))).toBe('🎉 fiesta 🎉');
    expect(decodeBase64Url('YWI=')).toBe('ab');
    expect(decodeBase64Url('YWI')).toBe('ab');
    expect(encodeBase64Url('ab')).not.toContain('=');
  });
  it('decodes Base64 and Base64URL wrapped in whitespace', () => {
    const wrapped = `  ${encodeBase64('hola mundo').replace(/(.{4})/g, '$1\n')}  `;
    expect(decodeBase64(wrapped)).toBe('hola mundo');
    const wrappedUrl = `\n${encodeBase64Url('¡Hola, 世界!').replace(/(.{6})/g, '$1\r\n')}\n`;
    expect(decodeBase64Url(wrappedUrl)).toBe('¡Hola, 世界!');
  });
  it('rejects Base64 with an impossible remainder', () => {
    expect(() => decodeBase64('abcde')).toThrow('Base64');
    expect(() => decodeBase64Url('abcde')).toThrow('Base64');
  });
  it('accepts timestamps in seconds and milliseconds', () => {
    expect(timestampToDate('0').toISOString()).toBe('1970-01-01T00:00:00.000Z');
    expect(timestampToDate('1700000000000').getTime()).toBe(1_700_000_000_000);
  });
  it('rejects an empty timestamp', () => expect(() => timestampToDate('  ')).toThrow('numérico'));
  it('rejects non-decimal timestamp representations', () => {
    for (const invalid of ['0x10', '0Xff', '1e3', '1E10', '1.5', '+1.0', 'Infinity', 'NaN', '12px', '--5']) {
      expect(() => timestampToDate(invalid)).toThrow('numérico');
    }
  });
  it('classifies negative seconds and milliseconds by magnitude', () => {
    expect(timestampToDate('-1').getTime()).toBe(-1_000);
    expect(timestampToDate('-1700000000').getTime()).toBe(-1_700_000_000_000);
    expect(timestampToDate('-1700000000000').getTime()).toBe(-1_700_000_000_000);
  });
  it('classifies timestamps at the shared threshold boundary', () => {
    expect(TIMESTAMP_MS_THRESHOLD).toBe(100_000_000_000);
    expect(classifyTimestamp('99999999999')).toBe('seconds');
    expect(classifyTimestamp('100000000000')).toBe('milliseconds');
    expect(classifyTimestamp('-100000000000')).toBe('milliseconds');
    expect(classifyTimestamp('  1700000000  ')).toBe('seconds');
    expect(classifyTimestamp('1700000000000')).toBe('milliseconds');
  });
  it('sorts keys by code unit, not by locale collation', () => {
    expect(Object.keys(JSON.parse(sortJson('{"o":1,"ñ":2,"n":3}')))).toEqual(['n', 'o', 'ñ']);
    expect(Object.keys(JSON.parse(sortJson('{"z":1,"ä":2,"a":3}')))).toEqual(['a', 'z', 'ä']);
  });
  it('quotes reserved words and odd keys in generated interfaces', () => {
    const result = jsonToTypescript('{"class":"x","type":1,"normal":true,"with-dash":2}');
    expect(result).toContain('"class": string;');
    expect(result).toContain('"type": number;');
    expect(result).toContain('normal: boolean;');
    expect(result).toContain('"with-dash": number;');
  });
});

describe('diff tools', () => {
  it('classifies added, removed and unchanged lines', () => {
    expect(diffLines('one\ntwo', 'one\nthree')).toEqual([
      { kind: 'same', value: 'one' },
      { kind: 'removed', value: 'two' },
      { kind: 'added', value: 'three' },
    ]);
  });

  it('normalizes JSON before comparison', () => {
    expect(normalizeJsonForDiff('{"ok":true}')).toBe('{\n  "ok": true\n}');
  });
  it('treats CRLF and LF inputs as identical', () => {
    expect(diffLines('one\r\ntwo\r\n', 'one\ntwo\n')).toEqual([
      { kind: 'same', value: 'one' },
      { kind: 'same', value: 'two' },
      { kind: 'same', value: '' },
    ]);
    expect(diffLines('a\rb', 'a\nb')).toEqual([
      { kind: 'same', value: 'a' },
      { kind: 'same', value: 'b' },
    ]);
  });
  it('rejects excessively large comparisons before allocating the matrix', () => {
    const big = `${'x\n'.repeat(2_500)}end`;
    expect(() => diffLines(big, 'short')).toThrow(/líneas/);
    expect(() => diffLines('short', big)).toThrow(/líneas/);
  });
  it('counts carriage-return-only input in the large-input guard', () => {
    const bigCr = `${'x\r'.repeat(2_500)}end`;
    expect(() => diffLines(bigCr, 'short')).toThrow(/líneas/);
    expect(() => diffLines('short', bigCr)).toThrow(/líneas/);
  });
  it('emits unique interface names when keys normalize to the same name', () => {
    const result = jsonToTypescript('{"user-name":{"id":1},"userName":{"id":2}}');
    const names = [...result.matchAll(/export interface (\w+)/g)].map((match) => match[1]!);
    expect(names).toHaveLength(3);
    expect(new Set(names).size).toBe(names.length);
    expect(result).toContain('UserName2');
  });
});
