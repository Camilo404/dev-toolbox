import { describe, expect, it } from 'vitest';
import {
  buildPaletteCss,
  buildPaletteJson,
  cssVarName,
  getContainContentRect,
  getEyeDropperConstructor,
  getLoupeSourceRect,
  isEyeDropperCancel,
  isEyeDropperSupported,
  mapContainPointToImage,
  mapDisplayToImage,
  normalizeEyeDropperResult,
  sanitizeElementPick,
  sanitizePickedColors,
} from './colorPicker';

describe('mapDisplayToImage', () => {
  it('mapea el centro con escala 2x al pixel exacto', () => {
    expect(mapDisplayToImage(50, 100, 200)).toBe(100);
    expect(mapDisplayToImage(0, 400, 800)).toBe(0);
    expect(mapDisplayToImage(399.9, 400, 800)).toBe(799);
  });

  it('redondea en lugar de truncar (sin sesgo -0.5px)', () => {
    expect(mapDisplayToImage(0.6, 100, 200)).toBe(1);
    expect(mapDisplayToImage(0.4, 100, 200)).toBe(1);
    expect(mapDisplayToImage(10.5, 100, 200)).toBe(21);
  });

  it('sujeta bordes y entradas invalidas', () => {
    expect(mapDisplayToImage(-5, 100, 200)).toBe(0);
    expect(mapDisplayToImage(150, 100, 200)).toBe(199);
    expect(mapDisplayToImage(10, 0, 200)).toBe(0);
    expect(mapDisplayToImage(Number.NaN, 100, 200)).toBe(0);
    expect(mapDisplayToImage(10, 100, -1)).toBe(0);
  });
});

describe('getLoupeSourceRect', () => {
  it('centra la ventana de 11 celdas', () => {
    expect(getLoupeSourceRect(100, 60)).toEqual({ startX: 95, startY: 55, size: 11 });
  });

  it('limita tamanos invalidos', () => {
    expect(getLoupeSourceRect(10, 10, 0).size).toBe(11);
    expect(getLoupeSourceRect(10, 10, 200).size).toBe(51);
  });
});

describe('getContainContentRect y mapContainPointToImage', () => {
  it('calcula bandas laterales con object-fit contain', () => {
    // Caja 1000x420 con imagen 800x600: escala 0.7 -> contenido 560x420 centrado.
    const rect = getContainContentRect(1000, 420, 800, 600);
    expect(rect.width).toBeCloseTo(560, 5);
    expect(rect.height).toBeCloseTo(420, 5);
    expect(rect.x).toBeCloseTo(220, 5);
    expect(rect.y).toBeCloseTo(0, 5);
  });

  it('mapea el borde izquierdo del contenido al pixel 0, no al letterbox', () => {
    // Regresión: antes se mapeaba clientX-rect.left directamente y el punto
    // x=220 (inicio real) devolvía 176 en lugar de 0.
    expect(mapContainPointToImage(220, 210, 1000, 420, 800, 600)).toEqual({ x: 0, y: 300 });
    expect(mapContainPointToImage(220 + 280, 210, 1000, 420, 800, 600)).toEqual({ x: 400, y: 300 });
  });

  it('devuelve null en las bandas de letterboxing', () => {
    expect(mapContainPointToImage(0, 210, 1000, 420, 800, 600)).toBeNull();
    expect(mapContainPointToImage(999, 210, 1000, 420, 800, 600)).toBeNull();
  });

  it('mapea bandas superiores con imagen panoramica', () => {
    // Caja 400x400 con imagen 800x200: contenido 400x100 centrado verticalmente.
    const rect = getContainContentRect(400, 400, 800, 200);
    expect(rect.y).toBeCloseTo(150, 5);
    expect(mapContainPointToImage(200, 150, 400, 400, 800, 200)).toEqual({ x: 400, y: 0 });
    expect(mapContainPointToImage(200, 0, 400, 400, 800, 200)).toBeNull();
  });

  it('rechaza dimensiones invalidas sin lanzar', () => {
    expect(getContainContentRect(0, 420, 800, 600)).toEqual({ x: 0, y: 0, width: 0, height: 0 });
    expect(mapContainPointToImage(10, 10, 0, 0, 800, 600)).toBeNull();
    expect(mapContainPointToImage(Number.NaN, 10, 400, 400, 800, 600)).toBeNull();
  });
});

describe('cssVarName y exportaciones', () => {
  it('genera variables 1-based', () => {
    expect(cssVarName(0)).toBe('--color-1');
    expect(cssVarName(11)).toBe('--color-12');
    expect(cssVarName(-3)).toBe('--color-1');
  });

  it('exporta CSS con variables y salto final', () => {
    expect(buildPaletteCss(['#FF0000', 'red', 'nope'])).toBe(':root {\n  --color-1: #ff0000;\n}\n');
    expect(buildPaletteCss([])).toBe(':root {\n}\n');
  });

  it('exporta JSON canonico con salto final', () => {
    expect(buildPaletteJson(['RED', '#00ff00', 'nope'])).toBe('[\n  "#ff0000",\n  "#00ff00"\n]\n');
    expect(buildPaletteJson('no-array')).toBe('[]\n');
  });
});

describe('sanitizePickedColors', () => {
  it('filtra etiquetas y colores invalidos', () => {
    expect(sanitizePickedColors([
      { label: 'color', value: 'rgb(255, 0, 0)' },
      { label: '', value: 'red' },
      { label: 'fondo', value: 'nope' },
      { label: 'color', value: 'rgb(255, 0, 0)' },
      'x',
    ])).toEqual([{ label: 'color', value: 'rgb(255, 0, 0)' }]);
  });

  it('devuelve vacio si no es array y topa en 12', () => {
    expect(sanitizePickedColors(null)).toEqual([]);
    const many = Array.from({ length: 20 }, (_, i) => ({ label: `c${i}`, value: '#ff0000' }));
    expect(sanitizePickedColors(many)).toHaveLength(12);
  });
});

describe('sanitizeElementPick', () => {
  it('acepta cancelacion sin exigir selector', () => {
    expect(sanitizeElementPick({ cancelled: true })).toEqual({ cancelled: true, selector: '', tag: '', colors: [] });
  });

  it('sanea un pick valido y rechaza formas rotas', () => {
    expect(sanitizeElementPick({
      cancelled: false,
      selector: 'div.box',
      tag: 'DIV',
      colors: [{ label: 'color', value: '#ff0000' }],
    })).toEqual({ cancelled: false, selector: 'div.box', tag: 'DIV', colors: [{ label: 'color', value: '#ff0000' }] });
    expect(sanitizeElementPick(null)).toBeNull();
    expect(sanitizeElementPick({})).toBeNull();
    expect(sanitizeElementPick([])).toBeNull();
  });
});

describe('EyeDropper nativo (Chromium)', () => {
  it('detecta soporte solo cuando hay constructor', () => {
    function FakeEyeDropper() {}
    expect(isEyeDropperSupported({ EyeDropper: FakeEyeDropper })).toBe(true);
    expect(getEyeDropperConstructor({ EyeDropper: FakeEyeDropper })).toBe(FakeEyeDropper);
    expect(isEyeDropperSupported({})).toBe(false);
    expect(isEyeDropperSupported(null)).toBe(false);
    expect(isEyeDropperSupported(undefined)).toBe(false);
    expect(isEyeDropperSupported({ EyeDropper: 'no-funcion' })).toBe(false);
    expect(getEyeDropperConstructor(null)).toBeNull();
    expect(getEyeDropperConstructor(42)).toBeNull();
  });

  it('normaliza el sRGBHex a hex canonico', () => {
    expect(normalizeEyeDropperResult({ sRGBHex: '#FF0000' })).toBe('#ff0000');
    expect(normalizeEyeDropperResult({ sRGBHex: '#2563eb' })).toBe('#2563eb');
    expect(normalizeEyeDropperResult({ sRGBHex: 'nope' })).toBeNull();
    expect(normalizeEyeDropperResult({})).toBeNull();
    expect(normalizeEyeDropperResult(null)).toBeNull();
    expect(normalizeEyeDropperResult([])).toBeNull();
  });

  it('distingue cancelacion (AbortError) de fallos reales', () => {
    const abort = new DOMException('cancel', 'AbortError');
    expect(isEyeDropperCancel(abort)).toBe(true);
    expect(isEyeDropperCancel({ name: 'AbortError' })).toBe(true);
    expect(isEyeDropperCancel(new Error('boom'))).toBe(false);
    expect(isEyeDropperCancel({ name: 'NotAllowedError' })).toBe(false);
    expect(isEyeDropperCancel(null)).toBe(false);
    expect(isEyeDropperCancel('AbortError')).toBe(false);
  });
});
