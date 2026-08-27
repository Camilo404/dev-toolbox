import { describe, expect, it } from 'vitest';
import { descriptionWidthPx, measureTextPx, titleWidthPx, truncateToPx } from './seoPixels';

describe('seoPixels', () => {
  it('scales with font size and length', () => {
    expect(measureTextPx('AAAA', 20)).toBeGreaterThan(measureTextPx('AAAA', 10));
    expect(measureTextPx('AAAAAAAA', 20)).toBeGreaterThan(measureTextPx('AAAA', 20));
  });

  it('treats wide glyphs as wider than narrow ones', () => {
    expect(measureTextPx('WWWWW', 20)).toBeGreaterThan(measureTextPx('iiiii', 20));
  });

  it('ignores surrounding whitespace', () => {
    expect(measureTextPx('  hola  ', 20)).toBe(measureTextPx('hola', 20));
  });

  it('estimates a ~55 character title inside the 600px budget', () => {
    expect(titleWidthPx('Guía práctica para mejorar el SEO de tu sitio web hoy')).toBeLessThanOrEqual(600);
    expect(titleWidthPx('x'.repeat(120))).toBeGreaterThan(600);
  });

  it('flags an over-long description by pixels', () => {
    expect(descriptionWidthPx('x'.repeat(80))).toBeLessThan(920);
    expect(descriptionWidthPx('palabra '.repeat(60))).toBeGreaterThan(920);
  });

  it('truncates to whole words with an ellipsis', () => {
    const text = 'uno dos tres cuatro cinco seis siete ocho nueve diez once doce trece';
    const clipped = truncateToPx(text, 120, 14);
    expect(clipped.endsWith(' …')).toBe(true);
    expect(clipped.length).toBeLessThan(text.length);
    expect(truncateToPx('corto', 500, 14)).toBe('corto');
  });
});
