import { beforeEach, describe, expect, it, vi } from 'vitest';
import { consumeToolTransfer, detectTool } from './smartInput';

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

  it('routes CSS colors to the color tool', () => {
    expect(detectTool('#ff0000')).toBe('color');
    expect(detectTool('rgb(255, 0, 0)')).toBe('color');
    expect(detectTool('red')).toBe('color');
  });
});

describe('consumeToolTransfer', () => {
  beforeEach(() => {
    vi.unstubAllGlobals();
  });

  function mockTransfer(stored: unknown) {
    const get = vi.fn(() => Promise.resolve({ devToolboxTransfer: stored }));
    const remove = vi.fn(() => Promise.resolve());
    vi.stubGlobal('browser', { storage: { local: { get, remove } } });
    return { get, remove };
  }

  it('rechaza transfers con toolId invalido sin romper el shell', async () => {
    mockTransfer({ toolId: 'inexistente', value: 'x', createdAt: Date.now() });
    await expect(consumeToolTransfer()).resolves.toBeNull();
  });

  it('rechaza transfers con forma rota o expirados', async () => {
    mockTransfer(null);
    await expect(consumeToolTransfer()).resolves.toBeNull();
    mockTransfer({ toolId: 'json', value: 42, createdAt: Date.now() });
    await expect(consumeToolTransfer()).resolves.toBeNull();
    mockTransfer({ toolId: 'json', value: '{}', createdAt: Date.now() - 61_000 });
    await expect(consumeToolTransfer()).resolves.toBeNull();
  });

  it('acepta un transfer valido', async () => {
    const now = Date.now();
    mockTransfer({ toolId: 'color', value: '#ff0000', createdAt: now });
    await expect(consumeToolTransfer()).resolves.toEqual({ toolId: 'color', value: '#ff0000', createdAt: now });
  });
});
