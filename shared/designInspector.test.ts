import { describe, expect, it } from 'vitest';
import {
  analyzeSpacingScale,
  buildDesignCss,
  buildDesignMarkdown,
  buildDesignTokensJson,
  collectSpacingValues,
  formatPx,
  isCancelledDesignPick,
  parseCssLength,
  parseFontFamilies,
  parseLengthPx,
  parseSpacingList,
  resolveToPx,
  sanitizeBoxSides,
  sanitizeDesignColors,
  sanitizeDesignSnapshot,
} from './designInspector';

const validSnapshot = {
  selector: 'main > .card',
  tag: 'DIV',
  rect: { x: 8, y: 16, width: 320.5, height: 240 },
  margin: { top: '8px', right: 16, bottom: '16px', left: 8 },
  border: { top: 0, right: 0, bottom: 0, left: 0 },
  padding: { top: '16px', right: '16px', bottom: '16px', left: '16px' },
  typography: {
    fontFamily: 'Inter, "Helvetica Neue", sans-serif',
    fontSize: '16px',
    fontWeight: '600',
    lineHeight: '24px',
    letterSpacing: 'normal',
    textTransform: 'none',
  },
  colors: [
    { label: 'color', value: 'rgb(15, 23, 42)' },
    { label: 'background-color', value: '#ffffff' },
  ],
  borderRadius: '12px',
  boxShadow: 'none',
  display: 'block',
  position: 'static',
};

describe('parseCssLength', () => {
  it('interpreta longitudes con unidad', () => {
    expect(parseCssLength('12px')).toEqual({ value: 12, unit: 'px' });
    expect(parseCssLength(' 1.5REM ')).toEqual({ value: 1.5, unit: 'rem' });
    expect(parseCssLength('50%')).toEqual({ value: 50, unit: '%' });
    expect(parseCssLength('-4px')).toEqual({ value: -4, unit: 'px' });
  });

  it('acepta números finitos y el cero sin unidad', () => {
    expect(parseCssLength(8)).toEqual({ value: 8, unit: 'px' });
    expect(parseCssLength('0')).toEqual({ value: 0, unit: '' });
  });

  it('rechaza palabras clave y entradas no válidas', () => {
    expect(parseCssLength('auto')).toBeNull();
    expect(parseCssLength('none')).toBeNull();
    expect(parseCssLength('')).toBeNull();
    expect(parseCssLength('12')).toEqual({ value: 12, unit: '' });
    expect(parseCssLength('abc')).toBeNull();
    expect(parseCssLength(null)).toBeNull();
    expect(parseCssLength(Number.NaN)).toBeNull();
    expect(parseCssLength(Number.POSITIVE_INFINITY)).toBeNull();
  });
});

describe('parseLengthPx', () => {
  it('extrae píxeles de valores px', () => {
    expect(parseLengthPx('16px')).toBe(16);
    expect(parseLengthPx('16.456px')).toBe(16.46);
    expect(parseLengthPx(24)).toBe(24);
    expect(parseLengthPx('0')).toBe(0);
  });

  it('rechaza otras unidades y basura', () => {
    expect(parseLengthPx('1.5rem')).toBeNull();
    expect(parseLengthPx('50%')).toBeNull();
    expect(parseLengthPx('auto')).toBeNull();
    expect(parseLengthPx('')).toBeNull();
    expect(parseLengthPx(null)).toBeNull();
    expect(parseLengthPx(Number.NaN)).toBeNull();
  });
});

describe('parseFontFamilies', () => {
  it('divide por comas y limpia comillas', () => {
    expect(parseFontFamilies('Inter, "Helvetica Neue", sans-serif')).toEqual(['Inter', 'Helvetica Neue', 'sans-serif']);
    expect(parseFontFamilies("'Gill Sans, MT', serif")).toEqual(['Gill Sans, MT', 'serif']);
  });

  it('filtra vacíos y limita la salida', () => {
    expect(parseFontFamilies(' , , ')).toEqual([]);
    expect(parseFontFamilies(null)).toEqual([]);
    expect(parseFontFamilies(42)).toEqual([]);
    const many = Array.from({ length: 30 }, (_, index) => `Font${index}`).join(', ');
    expect(parseFontFamilies(many)).toHaveLength(12);
  });
});

describe('sanitizeBoxSides y colores', () => {
  it('normaliza lados con mezcla de string y número', () => {
    expect(sanitizeBoxSides({ top: '8px', right: 16, bottom: 'mal', left: null })).toEqual({ top: 8, right: 16, bottom: 0, left: 0 });
  });

  it('devuelve ceros ante entradas no objeto', () => {
    expect(sanitizeBoxSides(null)).toEqual({ top: 0, right: 0, bottom: 0, left: 0 });
    expect(sanitizeBoxSides([1, 2])).toEqual({ top: 0, right: 0, bottom: 0, left: 0 });
  });

  it('sanea colores con dedup y tope', () => {
    const colors = sanitizeDesignColors([
      { label: 'color', value: '#fff' },
      { label: 'color', value: '#FFF' },
      { label: '', value: '#000' },
      { label: 'fondo', value: '' },
      null,
    ]);
    expect(colors).toEqual([{ label: 'color', value: '#fff' }]);
    expect(sanitizeDesignColors('no-array')).toEqual([]);
  });
});

describe('sanitizeDesignSnapshot', () => {
  it('acepta una instantánea válida', () => {
    const parsed = sanitizeDesignSnapshot(validSnapshot);
    expect(parsed?.tag).toBe('DIV');
    expect(parsed?.rect).toEqual({ x: 8, y: 16, width: 320.5, height: 240 });
    expect(parsed?.margin).toEqual({ top: 8, right: 16, bottom: 16, left: 8 });
    expect(parsed?.typography.families).toEqual(['Inter', 'Helvetica Neue', 'sans-serif']);
    expect(parsed?.typography.fontSizePx).toBe(16);
  });

  it('rechaza cancelaciones y formas inválidas', () => {
    expect(sanitizeDesignSnapshot({ cancelled: true })).toBeNull();
    expect(sanitizeDesignSnapshot(null)).toBeNull();
    expect(sanitizeDesignSnapshot({ selector: 'x' })).toBeNull();
    expect(isCancelledDesignPick({ cancelled: true })).toBe(true);
    expect(isCancelledDesignPick({ cancelled: false })).toBe(false);
  });

  it('sujeta rectángulos negativos y dimensiones absurdas', () => {
    const parsed = sanitizeDesignSnapshot({ ...validSnapshot, rect: { x: 0, y: 0, width: -10, height: 1e9 } });
    expect(parsed?.rect.width).toBe(0);
    expect(parsed?.rect.height).toBe(0);
  });
});

describe('analyzeSpacingScale', () => {
  it('detecta base 8 y base 4 automáticamente', () => {
    expect(analyzeSpacingScale([8, 16, 24]).base).toBe(8);
    expect(analyzeSpacingScale([4, 12, 20]).base).toBe(4);
    expect(analyzeSpacingScale([8, 12, 15]).base).toBeNull();
  });

  it('respeta la base preferida y lista fuera de retícula', () => {
    const analysis = analyzeSpacingScale([8, 16, 15], 8);
    expect(analysis.base).toBe(8);
    expect(analysis.total).toBe(3);
    expect(analysis.offGrid).toEqual([15]);
    expect(analysis.offGridCount).toBe(1);
  });

  it('ignora valores no finitos', () => {
    expect(analyzeSpacingScale(['a', null, 8, '16'])).toEqual({ base: 8, total: 2, offGridCount: 0, offGrid: [] });
    expect(analyzeSpacingScale(null)).toEqual({ base: null, total: 0, offGridCount: 0, offGrid: [] });
  });
});

describe('parseSpacingList y collectSpacingValues', () => {
  it('convierte texto libre en números', () => {
    expect(parseSpacingList('8, 12px 16;24')).toEqual([8, 12, 16, 24]);
    expect(parseSpacingList('8 foo 12')).toEqual([8, 12]);
    expect(parseSpacingList('')).toEqual([]);
    expect(parseSpacingList(10)).toEqual([10]);
  });

  it('extrae medidas de una instantánea válida', () => {
    const values = collectSpacingValues(validSnapshot);
    expect(values).toContain(8);
    expect(values).toContain(16);
    expect(values).not.toContain(320.5);
    expect(collectSpacingValues(validSnapshot, { includeSize: true })).toContain(320.5);
    expect(collectSpacingValues(null)).toEqual([]);
  });
});

describe('resolveToPx', () => {
  it('resuelve rem/em/% y unidades absolutas', () => {
    expect(resolveToPx('1.5rem', { rootPx: 16 })).toBe(24);
    expect(resolveToPx('2em', { rootPx: 16 })).toBe(32);
    expect(resolveToPx('50%', { parentPx: 200 })).toBe(100);
    expect(resolveToPx('50%')).toBeNull();
    expect(resolveToPx('12pt')).toBeCloseTo(16, 1);
    expect(resolveToPx('12px')).toBe(12);
    expect(resolveToPx('auto')).toBeNull();
  });

  it('sanea rem en el modelo de caja en lugar de poner 0', () => {
    expect(sanitizeBoxSides({ top: '1rem', right: '8px', bottom: 0, left: 0 })).toEqual({ top: 16, right: 8, bottom: 0, left: 0 });
  });
});

describe('buildDesignCss extendido', () => {
  it('emite color, background, shadow y letter-spacing', () => {
    const css = buildDesignCss(validSnapshot);
    expect(css).toContain('color: rgb(15, 23, 42);');
    expect(css).toContain('background-color: #ffffff;');
    expect(css).toContain('letter-spacing: normal;');
  });
});

describe('formatPx y constructores de exportación', () => {
  it('formatea píxeles o placeholder', () => {
    expect(formatPx(8)).toBe('8px');
    expect(formatPx(8.125)).toBe('8.13px');
    expect(formatPx(null)).toBe('—');
    expect(formatPx(Number.NaN)).toBe('—');
  });

  it('genera CSS, JSON y Markdown', () => {
    const css = buildDesignCss(validSnapshot);
    expect(css).toContain('width: 320.5px;');
    expect(css).toContain('font-size: 16px;');
    expect(buildDesignCss(null)).toBe('');

    const json = buildDesignTokensJson(validSnapshot);
    expect(JSON.parse(json).tag).toBe('DIV');
    expect(buildDesignTokensJson(null)).toBe('{}\n');

    const markdown = buildDesignMarkdown(validSnapshot, analyzeSpacingScale([8, 16]));
    expect(markdown).toContain('# Design Inspector');
    expect(markdown).toContain('base 8pt');
    expect(buildDesignMarkdown(null)).toBe('');
  });
});
