import { describe, expect, it } from 'vitest';
import { BINARY_BODY_PREFIX, isPlaceholderBody, parsePlaceholderBytes } from './requestBody';

describe('isPlaceholderBody', () => {
  it('detecta el marcador de cuerpo binario del background', () => {
    expect(isPlaceholderBody('[cuerpo binario: 128 bytes]')).toBe(true);
    expect(isPlaceholderBody(`${BINARY_BODY_PREFIX} 0 bytes]`)).toBe(true);
  });

  it('rechaza texto normal y valores ausentes', () => {
    expect(isPlaceholderBody('{"ok":true}')).toBe(false);
    expect(isPlaceholderBody('')).toBe(false);
    expect(isPlaceholderBody(undefined)).toBe(false);
  });
});

describe('parsePlaceholderBytes', () => {
  it('extrae el conteo de bytes del marcador', () => {
    expect(parsePlaceholderBytes('[cuerpo binario: 128 bytes]')).toBe(128);
    expect(parsePlaceholderBytes('[cuerpo binario: 0 bytes]')).toBe(0);
    expect(parsePlaceholderBytes('[cuerpo binario:   4096   bytes] extra')).toBe(4096);
  });

  it('devuelve undefined si no es un marcador válido', () => {
    expect(parsePlaceholderBytes('{"ok":true}')).toBeUndefined();
    expect(parsePlaceholderBytes('[cuerpo binario: bytes]')).toBeUndefined();
    expect(parsePlaceholderBytes('[cuerpo binario: -5 bytes]')).toBeUndefined();
    expect(parsePlaceholderBytes('[cuerpo binario: 1.5 bytes]')).toBeUndefined();
  });
});
