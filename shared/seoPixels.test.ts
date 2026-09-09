import { describe, expect, it } from 'vitest';
import { descriptionWidthPx, measureTextPx, SERP_DESC_FONT_PX, SERP_DESC_MAX_PX, titleWidthPx, truncateToPx } from './seoPixels';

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

  it('truncates a single long word by characters instead of returning only an ellipsis', () => {
    const word = 'Supercalifragilisticoespialidoso'.repeat(4);
    const clipped = truncateToPx(word, 120, 14);
    expect(clipped).not.toBe(' …');
    expect(clipped.trim()).not.toBe('…');
    expect(clipped.endsWith('…')).toBe(true);
    expect(clipped.length).toBeGreaterThan(2);
    expect(clipped.length).toBeLessThan(word.length);
    expect(measureTextPx(clipped, 14)).toBeLessThanOrEqual(120);
  });

  it('keeps character fallback within a tight pixel budget', () => {
    const word = 'x'.repeat(200);
    const clipped = truncateToPx(word, SERP_DESC_MAX_PX, SERP_DESC_FONT_PX);
    expect(clipped.length).toBeLessThan(word.length);
    expect(measureTextPx(clipped, SERP_DESC_FONT_PX)).toBeLessThanOrEqual(SERP_DESC_MAX_PX);
  });

  it('mide CJK y emoji a 1em (no 0.5em)', () => {
    expect(measureTextPx('漢字', 20)).toBe(40);
    expect(measureTextPx('😀', 20)).toBe(20);
  });
});
