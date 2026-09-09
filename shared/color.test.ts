import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  COLOR_HISTORY_LIMIT,
  COLOR_PALETTE_LIMIT,
  addColorToHistory,
  addColorToPalette,
  compositeOver,
  flattenToOpaque,
  formatColor,
  getBestTextColor,
  getContrastRatio,
  getWcagResults,
  hslaToRgba,
  isCanonicalColorHex,
  isOpaque,
  isRgba,
  labToRgba,
  meetsWcagContrast,
  normalizeColorHex,
  normalizeRgba,
  oklabToRgba,
  oklchToRgba,
  parseColor,
  relativeLuminance,
  removeColorFromPalette,
  rgbaToHex,
  rgbaToHsla,
  rgbaToHslString,
  rgbaToOklch,
  rgbaToOklchString,
  rgbaToRgbString,
  sanitizeColorHistory,
  sanitizeColorList,
  sanitizeColorPalette,
  toggleColorInPalette,
} from './color';
import { DEFAULT_STATE, loadState, saveState } from './storage';

function mockBrowser(getImpl: () => Promise<Record<string, unknown>>, setImpl?: () => Promise<void>) {
  const get = vi.fn(getImpl);
  const set = vi.fn(setImpl ?? (() => Promise.resolve()));
  vi.stubGlobal('browser', { storage: { local: { get, set } } });
  return { get, set };
}

beforeEach(() => {
  vi.unstubAllGlobals();
});

describe('isRgba y normalizacion', () => {
  it('acepta un RGBA valido', () => {
    expect(isRgba({ r: 255, g: 0, b: 128, a: 0.5 })).toBe(true);
  });

  it('rechaza canales fuera de rango o no enteros', () => {
    expect(isRgba({ r: 256, g: 0, b: 0, a: 1 })).toBe(false);
    expect(isRgba({ r: 1.5, g: 0, b: 0, a: 1 })).toBe(false);
    expect(isRgba({ r: 0, g: 0, b: 0, a: 2 })).toBe(false);
    expect(isRgba({ r: 0, g: 0, b: 0 })).toBe(false);
    expect(isRgba(null)).toBe(false);
    expect(isRgba('red')).toBe(false);
  });

  it('sujeta canales y alfa al normalizar', () => {
    expect(normalizeRgba({ r: 300, g: -4, b: 128.6, a: 1.7 })).toEqual({ r: 255, g: 0, b: 129, a: 1 });
    expect(normalizeRgba({ r: 0, g: 0, b: 0, a: -0.2 })).toEqual({ r: 0, g: 0, b: 0, a: 0 });
  });

  it('detecta opacidad', () => {
    expect(isOpaque({ r: 0, g: 0, b: 0, a: 1 })).toBe(true);
    expect(isOpaque({ r: 0, g: 0, b: 0, a: 0.99 })).toBe(false);
  });
});

describe('parseColor hexadecimal', () => {
  it('interpreta #rgb, #rrggbb y variantes con alfa', () => {
    expect(parseColor('#f00')).toEqual({ r: 255, g: 0, b: 0, a: 1 });
    expect(parseColor('#FF0000')).toEqual({ r: 255, g: 0, b: 0, a: 1 });
    expect(parseColor('#ff000080')).toEqual({ r: 255, g: 0, b: 0, a: 0.502 });
    expect(parseColor('#0f08')).toEqual({ r: 0, g: 255, b: 0, a: 0.533 });
  });

  it('acepta hex sin almohadilla y con espacios', () => {
    expect(parseColor('  #00ff00  ')).toEqual({ r: 0, g: 255, b: 0, a: 1 });
    expect(parseColor('00ff00')).toEqual({ r: 0, g: 255, b: 0, a: 1 });
  });

  it('rechaza hex invalidos', () => {
    expect(parseColor('#12')).toBeNull();
    expect(parseColor('#gggggg')).toBeNull();
    expect(parseColor('#12345')).toBeNull();
    expect(parseColor('')).toBeNull();
    expect(parseColor(42)).toBeNull();
  });
});

describe('parseColor nombres y transparent', () => {
  it('resuelve nombres CSS y transparent', () => {
    expect(parseColor('red')).toEqual({ r: 255, g: 0, b: 0, a: 1 });
    expect(parseColor('  Rebeccapurple ')).toEqual({ r: 102, g: 51, b: 153, a: 1 });
    expect(parseColor('TRANSPARENT')).toEqual({ r: 0, g: 0, b: 0, a: 0 });
  });

  it('rechaza nombres desconocidos', () => {
    expect(parseColor('noexiste')).toBeNull();
  });
});

describe('parseColor rgb()', () => {
  it('interpreta comas y porcentajes', () => {
    expect(parseColor('rgb(255, 0, 0)')).toEqual({ r: 255, g: 0, b: 0, a: 1 });
    expect(parseColor('rgba(255, 0, 0, 0.5)')).toEqual({ r: 255, g: 0, b: 0, a: 0.5 });
    expect(parseColor('rgb(100%, 0%, 0%)')).toEqual({ r: 255, g: 0, b: 0, a: 1 });
    expect(parseColor('rgba(255, 0, 0, 50%)')).toEqual({ r: 255, g: 0, b: 0, a: 0.5 });
  });

  it('interpreta sintaxis moderna con espacios y barra', () => {
    expect(parseColor('rgb(255 0 0 / 0.5)')).toEqual({ r: 255, g: 0, b: 0, a: 0.5 });
    expect(parseColor('rgb(255 0 0)')).toEqual({ r: 255, g: 0, b: 0, a: 1 });
  });

  it('sujeta canales fuera de rango en lugar de rechazar', () => {
    expect(parseColor('rgb(300, -10, 0)')).toEqual({ r: 255, g: 0, b: 0, a: 1 });
  });

  it('rechaza rgb malformados', () => {
    expect(parseColor('rgb(255, 0)')).toBeNull();
    expect(parseColor('rgb(255, 0, x)')).toBeNull();
    expect(parseColor('rgb()')).toBeNull();
    expect(parseColor('rgba(1,2,3,)')).toBeNull();
  });
});

describe('parseColor hsl()', () => {
  it('convierte primarios HSL a RGB', () => {
    expect(parseColor('hsl(0, 100%, 50%)')).toEqual({ r: 255, g: 0, b: 0, a: 1 });
    expect(parseColor('hsl(120, 100%, 50%)')).toEqual({ r: 0, g: 255, b: 0, a: 1 });
    expect(parseColor('hsl(240, 100%, 50%)')).toEqual({ r: 0, g: 0, b: 255, a: 1 });
    expect(parseColor('hsla(0, 100%, 50%, 0.25)')).toEqual({ r: 255, g: 0, b: 0, a: 0.25 });
  });

  it('envuelve el tono y acepta sintaxis con barra', () => {
    expect(parseColor('hsl(360, 100%, 50%)')).toEqual({ r: 255, g: 0, b: 0, a: 1 });
    expect(parseColor('hsl(-120, 100%, 50%)')).toEqual({ r: 0, g: 0, b: 255, a: 1 });
    expect(parseColor('hsl(0 100% 50% / 50%)')).toEqual({ r: 255, g: 0, b: 0, a: 0.5 });
  });

  it('acepta turn, rad y grad en el tono', () => {
    expect(parseColor('hsl(0.5turn, 100%, 50%)')).toEqual({ r: 0, g: 255, b: 255, a: 1 });
    expect(parseColor('hsl(0turn, 100%, 50%)')).toEqual({ r: 255, g: 0, b: 0, a: 1 });
    expect(parseColor('hsl(3.14159rad, 100%, 50%)')).toEqual({ r: 0, g: 255, b: 255, a: 1 });
    expect(parseColor('hsl(100grad, 100%, 50%)')).not.toBeNull();
    expect(parseColor('hsl(0.25turn 100% 50%)')).not.toBeNull();
  });

  it('rechaza hsl sin porcentajes', () => {
    expect(parseColor('hsl(0, 1, 0.5)')).toBeNull();
    expect(parseColor('hsl(0, 100%)')).toBeNull();
    expect(parseColor('hsl(x, 100%, 50%)')).toBeNull();
  });
});

describe('conversion de formatos web', () => {
  it('emite hex canonico con control de alfa', () => {
    expect(rgbaToHex({ r: 255, g: 0, b: 0, a: 1 })).toBe('#ff0000');
    expect(rgbaToHex({ r: 255, g: 0, b: 0, a: 0.5 })).toBe('#ff000080');
    expect(rgbaToHex({ r: 255, g: 0, b: 0, a: 0.5 }, { alpha: 'never' })).toBe('#ff0000');
    expect(rgbaToHex({ r: 255, g: 0, b: 0, a: 1 }, { alpha: 'always' })).toBe('#ff0000ff');
  });

  it('emite cadenas rgb y hsl', () => {
    expect(rgbaToRgbString({ r: 255, g: 0, b: 0, a: 1 })).toBe('rgb(255, 0, 0)');
    expect(rgbaToRgbString({ r: 255, g: 0, b: 0, a: 0.5 })).toBe('rgba(255, 0, 0, 0.5)');
    expect(rgbaToHslString({ r: 255, g: 0, b: 0, a: 1 })).toBe('hsl(0, 100%, 50%)');
    expect(rgbaToHslString({ r: 255, g: 0, b: 0, a: 0.5 })).toBe('hsla(0, 100%, 50%, 0.5)');
  });

  it('convierte RGB a HSL y de vuelta sin perdida relevante', () => {
    const hsla = rgbaToHsla({ r: 255, g: 0, b: 0, a: 1 });
    expect(hsla.h).toBeCloseTo(0, 5);
    expect(hsla.s).toBeCloseTo(100, 5);
    expect(hsla.l).toBeCloseTo(50, 5);
    expect(hslaToRgba({ h: 120, s: 100, l: 50, a: 1 })).toEqual({ r: 0, g: 255, b: 0, a: 1 });
    expect(hslaToRgba({ h: 0, s: 0, l: 0, a: 1 })).toEqual({ r: 0, g: 0, b: 0, a: 1 });
    expect(hslaToRgba({ h: 0, s: 0, l: 100, a: 1 })).toEqual({ r: 255, g: 255, b: 255, a: 1 });
  });

  it('formatea segun el formato pedido y hace round-trip por parseo', () => {
    const color = { r: 32, g: 64, b: 128, a: 1 };
    expect(formatColor(color, 'hex')).toBe('#204080');
    expect(formatColor(color, 'rgb')).toBe('rgb(32, 64, 128)');
    expect(parseColor(formatColor(color, 'hex'))).toEqual(color);
    expect(parseColor(formatColor(color, 'rgb'))).toEqual(color);
    expect(parseColor(formatColor(color, 'hsl'))).not.toBeNull();
  });
});

describe('contraste WCAG 2.1', () => {
  const black = { r: 0, g: 0, b: 0, a: 1 };
  const white = { r: 255, g: 255, b: 255, a: 1 };

  it('calcula luminancia de extremos y primarios', () => {
    expect(relativeLuminance(black)).toBeCloseTo(0, 5);
    expect(relativeLuminance(white)).toBeCloseTo(1, 5);
    expect(relativeLuminance({ r: 255, g: 0, b: 0, a: 1 })).toBeCloseTo(0.2126, 4);
    expect(relativeLuminance({ r: 0, g: 255, b: 0, a: 1 })).toBeCloseTo(0.7152, 4);
  });

  it('calcula ratio 21 entre negro y blanco y 1 para iguales', () => {
    expect(getContrastRatio(black, white)).toBeCloseTo(21, 2);
    expect(getContrastRatio(white, black)).toBeCloseTo(21, 2);
    expect(getContrastRatio(white, white)).toBeCloseTo(1, 5);
  });

  it('aplica umbrales AA y AAA para texto normal y grande', () => {
    expect(meetsWcagContrast(4.5, 'AA', 'normal')).toBe(true);
    expect(meetsWcagContrast(4.49, 'AA', 'normal')).toBe(false);
    expect(meetsWcagContrast(3, 'AA', 'large')).toBe(true);
    expect(meetsWcagContrast(2.99, 'AA', 'large')).toBe(false);
    expect(meetsWcagContrast(7, 'AAA', 'normal')).toBe(true);
    expect(meetsWcagContrast(6.99, 'AAA', 'normal')).toBe(false);
    expect(meetsWcagContrast(4.5, 'AAA', 'large')).toBe(true);
    expect(meetsWcagContrast(Number.NaN, 'AA', 'normal')).toBe(false);
  });

  it('resume resultados WCAG para negro sobre blanco', () => {
    const results = getWcagResults(black, white);
    expect(results.ratio).toBeCloseTo(21, 1);
    expect(results).toMatchObject({ aaNormal: true, aaLarge: true, aaaNormal: true, aaaLarge: true });
  });

  it('elige texto legible segun el fondo', () => {
    expect(getBestTextColor(black).color).toBe('#ffffff');
    expect(getBestTextColor(white).color).toBe('#000000');
    expect(getBestTextColor({ r: 255, g: 255, b: 0, a: 1 }).color).toBe('#000000');
  });

  it('compone el alfa antes de medir el contraste', () => {
    const translucentWhite = { r: 255, g: 255, b: 255, a: 0.5 };
    const overBlack = getContrastRatio(translucentWhite, black);
    // Blanco al 50% sobre negro equivale a gris ~#808080, ratio muy inferior a 21.
    expect(overBlack).toBeLessThan(6);
    expect(overBlack).toBeGreaterThan(3);
  });
});

describe('composicion alfa', () => {
  it('respeta fg opaco y fg transparente', () => {
    expect(compositeOver({ r: 255, g: 0, b: 0, a: 1 }, { r: 0, g: 0, b: 255, a: 1 }))
      .toEqual({ r: 255, g: 0, b: 0, a: 1 });
    expect(compositeOver({ r: 255, g: 0, b: 0, a: 0 }, { r: 0, g: 0, b: 255, a: 1 }))
      .toEqual({ r: 0, g: 0, b: 255, a: 1 });
  });

  it('mezcla rojo semitransparente sobre blanco', () => {
    expect(compositeOver({ r: 255, g: 0, b: 0, a: 0.5 }, { r: 255, g: 255, b: 255, a: 1 }))
      .toEqual({ r: 255, g: 128, b: 128, a: 1 });
  });

  it('devuelve transparente al componer dos transparentes', () => {
    expect(compositeOver({ r: 10, g: 20, b: 30, a: 0 }, { r: 40, g: 50, b: 60, a: 0 }))
      .toEqual({ r: 0, g: 0, b: 0, a: 0 });
  });

  it('aplana a opaco contra blanco cuando el fondo es translucido', () => {
    const flat = flattenToOpaque({ r: 0, g: 0, b: 0, a: 0.5 }, { r: 255, g: 0, b: 0, a: 0.5 });
    expect(flat.a).toBe(1);
    expect(flat.r).toBeGreaterThan(100);
  });
});

describe('listas puras de historial y paleta', () => {
  it('expone limites de 50 y 12', () => {
    expect(COLOR_HISTORY_LIMIT).toBe(50);
    expect(COLOR_PALETTE_LIMIT).toBe(12);
  });

  it('normaliza a hex canonico y valida', () => {
    expect(normalizeColorHex('red')).toBe('#ff0000');
    expect(normalizeColorHex('#FF0000')).toBe('#ff0000');
    expect(normalizeColorHex('rgba(255,0,0,0.5)')).toBe('#ff000080');
    expect(normalizeColorHex('nope')).toBeNull();
    expect(normalizeColorHex(42)).toBeNull();
    expect(isCanonicalColorHex('#ff0000')).toBe(true);
    expect(isCanonicalColorHex('#ff000080')).toBe(true);
    expect(isCanonicalColorHex('#FF0000')).toBe(false);
    expect(isCanonicalColorHex('red')).toBe(false);
  });

  it('sanea listas con deduplicado, normalizado y tope', () => {
    expect(sanitizeColorList(['red', '#FF0000', 'nope', 42, null, '#00ff00'], 10))
      .toEqual(['#ff0000', '#00ff00']);
    expect(sanitizeColorList('no-array', 10)).toEqual([]);
    expect(sanitizeColorHistory(['red'])).toEqual(['#ff0000']);
    expect(sanitizeColorPalette(['red'])).toEqual(['#ff0000']);
    const long = Array.from({ length: 60 }, (_, i) => `#${i.toString(16).padStart(6, '0')}`);
    expect(sanitizeColorHistory(long)).toHaveLength(50);
    expect(sanitizeColorPalette(long)).toHaveLength(12);
  });

  it('anade al historial al frente sin duplicados ni mutar', () => {
    const base = ['#00ff00'];
    const next = addColorToHistory(base, 'red');
    expect(next).toEqual(['#ff0000', '#00ff00']);
    expect(base).toEqual(['#00ff00']);
    expect(addColorToHistory(['#ff0000', '#00ff00'], '#FF0000')).toEqual(['#ff0000', '#00ff00']);
    expect(addColorToHistory(base, 'nope')).toEqual(['#00ff00']);
    const full = Array.from({ length: 50 }, (_, i) => `#${(i + 1).toString(16).padStart(6, '0')}`);
    expect(addColorToHistory(full, 'red')).toHaveLength(50);
    expect(addColorToHistory(full, 'red')[0]).toBe('#ff0000');
  });

  it('gestiona la paleta sin duplicados ni desbordar', () => {
    expect(addColorToPalette([], 'red')).toEqual(['#ff0000']);
    expect(addColorToPalette(['#ff0000'], 'RED')).toEqual(['#ff0000']);
    expect(addColorToPalette([], 'nope')).toEqual([]);
    const full = Array.from({ length: 12 }, (_, i) => `#${(i + 1).toString(16).padStart(6, '0')}`);
    expect(addColorToPalette(full, 'red')).toEqual(full);
    expect(removeColorFromPalette(['#ff0000', '#00ff00'], 'RED')).toEqual(['#00ff00']);
    expect(removeColorFromPalette(['#ff0000'], 'nope')).toEqual(['#ff0000']);
    expect(toggleColorInPalette([], 'red')).toEqual(['#ff0000']);
    expect(toggleColorInPalette(['#ff0000'], 'red')).toEqual([]);
    expect(toggleColorInPalette(full, 'red')).toEqual(full);
  });
});

describe('oklch/oklab/lab (N5)', () => {
  it('convierte oklch negro y blanco sin clip', () => {
    expect(oklchToRgba(0, 0, 0).color).toEqual({ r: 0, g: 0, b: 0, a: 1 });
    expect(oklchToRgba(0, 0, 0).clipped).toBe(false);
    const white = oklchToRgba(1, 0, 0);
    expect(white.color.r).toBeGreaterThan(250);
    expect(white.clipped).toBe(false);
  });

  it('marca clipped fuera de gama', () => {
    const wild = oklchToRgba(0.5, 0.5, 20);
    expect(typeof wild.clipped).toBe('boolean');
    expect(oklabToRgba(0.5, 0.5, 0.5).color).not.toBeNull();
    expect(labToRgba(50, 80, 80).color).not.toBeNull();
  });

  it('parsea oklch/oklab/lab y hace round-trip', () => {
    expect(parseColor('oklch(0 0 0)')).toEqual({ r: 0, g: 0, b: 0, a: 1 });
    expect(parseColor('oklch(50% 0.1 180)')).not.toBeNull();
    expect(parseColor('oklab(0.5 0.1 -0.1)')).not.toBeNull();
    expect(parseColor('lab(50% 20 -30)')).not.toBeNull();
    expect(parseColor('oklch(0.5 0.1 180 / 50%)')).toMatchObject({ a: 0.5 });
    const oklch = rgbaToOklch({ r: 255, g: 0, b: 0, a: 1 });
    expect(oklch.l).toBeGreaterThan(0);
    expect(rgbaToOklchString({ r: 255, g: 0, b: 0, a: 1 })).toMatch(/^oklch\(/);
    expect(rgbaToOklchString({ r: 255, g: 0, b: 0, a: 0.5 })).toContain('/');
    expect(parseColor(rgbaToOklchString({ r: 32, g: 64, b: 128, a: 1 }))).not.toBeNull();
  });
});

describe('persistencia v3 de color', () => {
  it('migra un estado v2 sin color a listas vacias', async () => {
    mockBrowser(() => Promise.resolve({ devToolboxState: { theme: 'dark', snippets: [] } }));
    const state = await loadState();
    expect(state.version).toBe(3);
    expect(state.colorHistory).toEqual([]);
    expect(state.colorPalette).toEqual([]);
  });

  it('sanea historial y paleta corruptos con tope y normalizado', async () => {
    const history = ['#FF0000', 'red', 'nope', 42, null, '#00ff00', '#ff0000'];
    const palette = ['#0000ff', 'BLUE', {}, '#0000ff'];
    mockBrowser(() => Promise.resolve({ devToolboxState: { colorHistory: history, colorPalette: palette } }));
    const state = await loadState();
    expect(state.colorHistory).toEqual(['#ff0000', '#00ff00']);
    expect(state.colorPalette).toEqual(['#0000ff']);
  });

  it('trunca historial a 50 y paleta a 12', async () => {
    const many = (count: number) => Array.from({ length: count }, (_, i) => `#${(i + 1).toString(16).padStart(6, '0')}`);
    mockBrowser(() => Promise.resolve({ devToolboxState: { colorHistory: many(80), colorPalette: many(20) } }));
    const state = await loadState();
    expect(state.colorHistory).toHaveLength(50);
    expect(state.colorPalette).toHaveLength(12);
  });

  it('saveState sanea antes de persistir y fija version 3', async () => {
    const { set } = mockBrowser(() => Promise.resolve({}));
    await saveState({
      ...DEFAULT_STATE,
      colorHistory: ['#FF0000', 'nope', '#ff0000', '#00ff00'] as unknown as string[],
      colorPalette: ['BLUE', 'nope'] as unknown as string[],
    });
    expect(set).toHaveBeenCalledTimes(1);
    const firstCall = set.mock.calls[0] as unknown[] | undefined;
    const arg = (firstCall?.[0] ?? {}) as Record<string, { colorHistory: string[]; colorPalette: string[]; version: number } | undefined>;
    const payload = arg.devToolboxState;
    expect(payload?.version).toBe(3);
    expect(payload?.colorHistory).toEqual(['#ff0000', '#00ff00']);
    expect(payload?.colorPalette).toEqual(['#0000ff']);
  });
});
