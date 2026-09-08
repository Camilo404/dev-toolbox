import { describe, expect, it } from 'vitest';
import { detectTool } from './smartInput';

describe('smart input detection', () => {
  it.each([
    ['{"name":"toolbox"}', 'json'],
    ['eyJhbGciOiJub25lIn0.eyJzdWIiOiIxIn0.signature', 'jwt'],
    ['https://example.com/path?q=1', 'url'],
    ['1700000000', 'time-uuid'],
    ['SG9sYSBtdW5kbw==', 'encoders'],
    ['plain text with spaces', 'diff'],
  ])('routes %s to %s', (value, expected) => expect(detectTool(value)).toBe(expected));

  it.each(['password', 'abcdefgh', 'PassWord', 'contraseña'])('does not misclassify plain text %s as base64', (value) => {
    expect(detectTool(value)).toBe('diff');
  });

  it('does not classify 12345678 as base64', () => {
    expect(detectTool('12345678')).not.toBe('encoders');
  });

  it.each([
    'SG9sYSBtdW5kbw==',
    'SG9sYSBtdW5kby',
    'aGVsbG8td29ybGRfdGVzdA',
    'aGVsbG8td29ybGRfdGVzdA==',
  ])('accepts real base64/base64url %s', (value) => {
    expect(detectTool(value)).toBe('encoders');
  });

  it('never throws on malformed base64-like input', () => {
    expect(() => detectTool('100%_off')).not.toThrow();
    expect(detectTool('100%_off')).toBe('diff');
    expect(() => detectTool('====')).not.toThrow();
    expect(detectTool('====')).toBe('diff');
  });
});
