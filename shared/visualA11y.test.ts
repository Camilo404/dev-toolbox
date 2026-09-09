import { describe, expect, it } from 'vitest';
import {
  analyzeTextSamples,
  auditFocusVisibility,
  auditMotion,
  auditTextContrast,
  auditTouchTargets,
  auditViewportZoom,
  auditVisualSnapshot,
  buildHighlightPlan,
  buildVisualMarkdown,
  calculateVisualScore,
  contrastRatio,
  countUnmeasurableSamples,
  gradeTextContrast,
  isLargeText,
  isUnmeasurableBackground,
  parseRgb,
  relativeLuminance,
  requiredContrastRatio,
  resolveEffectiveColors,
  roundRatio,
  sanitizeMotion,
  sanitizeRgb,
  sanitizeSnapshot,
  sortVisualFindings,
  suggestContrastFix,
} from './visualA11y';

const BLACK = { r: 0, g: 0, b: 0 };
const WHITE = { r: 255, g: 255, b: 255 };

describe('visualA11y contrast', () => {
  it('calcula luminancia y ratio en casos conocidos', () => {
    expect(relativeLuminance(BLACK)).toBeCloseTo(0, 5);
    expect(relativeLuminance(WHITE)).toBeCloseTo(1, 5);
    expect(roundRatio(contrastRatio(BLACK, WHITE))).toBe(21);
    expect(roundRatio(contrastRatio(BLACK, BLACK))).toBe(1);
    expect(roundRatio(contrastRatio(WHITE, WHITE))).toBe(1);
  });

  it('sanea rgb inválidos sin lanzar', () => {
    expect(sanitizeRgb(null)).toBeNull();
    expect(sanitizeRgb([])).toBeNull();
    expect(sanitizeRgb({ r: 1, g: 2 })).toBeNull();
    expect(sanitizeRgb({ r: Number.NaN, g: 0, b: 0 })).toBeNull();
    expect(sanitizeRgb({ r: 300, g: -20, b: 128 })).toEqual({ r: 255, g: 0, b: 128 });
    expect(roundRatio(Number.NaN)).toBe(1);
    expect(roundRatio(Number.POSITIVE_INFINITY)).toBe(1);
  });

  it('clasifica texto grande y umbrales AA', () => {
    expect(isLargeText(24, 400)).toBe(true);
    expect(isLargeText(19, 700)).toBe(true);
    expect(isLargeText(19, 400)).toBe(false);
    expect(isLargeText(12, 700)).toBe(false);
    expect(isLargeText(18.6, 700)).toBe(true);
    expect(requiredContrastRatio(true)).toBe(3);
    expect(requiredContrastRatio(false)).toBe(4.5);
    expect(gradeTextContrast(2.9, true)).toBe('error');
    expect(gradeTextContrast(3, true)).toBe('warning');
    expect(gradeTextContrast(4.4, false)).toBe('error');
    expect(gradeTextContrast(4.5, false)).toBe('warning');
    expect(gradeTextContrast(7, false)).toBe('passed');
    expect(gradeTextContrast(Number.NaN, false)).toBe('info');
  });

  it('parsea rgb con alfa en sintaxis moderna', () => {
    expect(parseRgb('rgb(255, 0, 0)')).toEqual({ r: 255, g: 0, b: 0, a: 1 });
    expect(parseRgb('rgba(255, 0, 0, 0.5)')).toEqual({ r: 255, g: 0, b: 0, a: 0.5 });
    expect(parseRgb('rgb(255 0 0 / 0.5)')).toEqual({ r: 255, g: 0, b: 0, a: 0.5 });
    expect(parseRgb('rgb(255 0 0 / 50%)')).toEqual({ r: 255, g: 0, b: 0, a: 0.5 });
    expect(parseRgb('red')).toBeNull();
  });

  it('detecta fondos no medibles', () => {
    expect(isUnmeasurableBackground('linear-gradient(red, blue)')).toBe(true);
    expect(isUnmeasurableBackground('url(image.jpg)')).toBe(true);
    expect(isUnmeasurableBackground('color-mix(in srgb, red, blue)')).toBe(true);
    expect(isUnmeasurableBackground('rgb(255, 255, 255)')).toBe(false);
  });

  it('compone la cadena de fondos con alfa', () => {
    const { bg } = resolveEffectiveColors({ r: 0, g: 0, b: 0 }, [{ r: 255, g: 0, b: 0, a: 0.5 }]);
    expect(bg.r).toBeGreaterThan(200);
    const opaque = resolveEffectiveColors({ r: 0, g: 0, b: 0 }, [{ r: 255, g: 255, b: 255, a: 1 }]);
    expect(opaque.bg).toEqual({ r: 255, g: 255, b: 255 });
  });

  it('no descarta muestras no medibles: las cuenta como info', () => {
    const samples = [
      { id: 'u1', selector: 'p', tag: 'p', text: 'x', fontSizePx: 14, fontWeight: 400, fg: { r: 0, g: 0, b: 0 }, bg: { r: 255, g: 255, b: 255 }, unmeasurable: true, bgSource: 'gradient' },
    ];
    expect(countUnmeasurableSamples(samples)).toBe(1);
    expect(analyzeTextSamples(samples)).toEqual([]);
    expect(auditTextContrast(samples).severity).toBe('info');
    expect(auditTextContrast(samples).detail).toContain('no medible');
  });

  it('sugiere un fix de contraste en ≤20 pasos', () => {
    const suggestion = suggestContrastFix({ r: 119, g: 119, b: 119 }, { r: 255, g: 255, b: 255 }, 4.5);
    expect(suggestion).not.toBeNull();
    expect(suggestion!.ratio).toBeGreaterThanOrEqual(4.5);
    expect(suggestContrastFix({ r: 0, g: 0, b: 0 }, { r: 255, g: 255, b: 255 }, 4.5)).toBeNull();
  });

  it('audita contraste: error cuando falla AA, warning cuando solo falla AAA', () => {
    const failing = auditTextContrast([
      { id: 'a', selector: 'p.a', tag: 'p', text: 'hola', fontSizePx: 14, fontWeight: 400, fg: { r: 119, g: 119, b: 119 }, bg: WHITE },
    ]);
    expect(failing.severity).toBe('error');
    const aaaOnly = auditTextContrast([
      { id: 'b', selector: 'p.b', tag: 'p', text: 'hola', fontSizePx: 14, fontWeight: 400, fg: { r: 95, g: 95, b: 95 }, bg: WHITE },
    ]);
    // #5f5f5f sobre blanco ≈ 6.39:1 → pasa AA pero no AAA.
    expect(aaaOnly.severity).toBe('warning');
    const passing = auditTextContrast([
      { id: 'c', selector: 'p.c', tag: 'p', text: 'hola', fontSizePx: 14, fontWeight: 400, fg: BLACK, bg: WHITE },
    ]);
    expect(passing.severity).toBe('passed');
    expect(auditTextContrast([]).severity).toBe('info');
    expect(auditTextContrast('no-array' as unknown as []).severity).toBe('info');
  });

  it('analiza muestras con ratio y requisito por tamaño', () => {
    const results = analyzeTextSamples([
      { id: 't1', selector: 'h1', tag: 'h1', text: 'Título', fontSizePx: 32, fontWeight: 700, fg: BLACK, bg: WHITE },
    ]);
    expect(results).toHaveLength(1);
    expect(results[0]?.large).toBe(true);
    expect(results[0]?.required).toBe(3);
    expect(results[0]?.passesAA).toBe(true);
  });
});

describe('visualA11y táctil y foco', () => {
  it('exige 24px mínimo y avisa bajo 44px', () => {
    expect(auditTouchTargets([]).severity).toBe('info');
    const error = auditTouchTargets([{ id: 'b1', selector: 'button', tag: 'button', width: 20, height: 40 }]);
    expect(error.severity).toBe('error');
    const warning = auditTouchTargets([{ id: 'b2', selector: 'button', tag: 'button', width: 32, height: 32 }]);
    expect(warning.severity).toBe('warning');
    const passed = auditTouchTargets([{ id: 'b3', selector: 'button', tag: 'button', width: 48, height: 48 }]);
    expect(passed.severity).toBe('passed');
  });

  it('foco: error con outline:none sin reglas, warning sin reglas, passed con anillo', () => {
    expect(auditFocusVisibility([], 0).severity).toBe('info');
    expect(auditFocusVisibility([{ id: 'f1', selector: 'a', tag: 'a', outlineNone: true }], 0).severity).toBe('error');
    expect(auditFocusVisibility([{ id: 'f2', selector: 'a', tag: 'a', outlineNone: false }], 0).severity).toBe('warning');
    expect(auditFocusVisibility([{ id: 'f3', selector: 'a', tag: 'a', outlineNone: true }], 4).severity).toBe('warning');
    expect(auditFocusVisibility([{ id: 'f4', selector: 'a', tag: 'a', outlineNone: false }], 4).severity).toBe('passed');
  });

  it('movimiento y viewport', () => {
    expect(auditMotion({ animatedCount: 0, transitionCount: 0, hasReducedMotionRule: false }).severity).toBe('passed');
    expect(auditMotion({ animatedCount: 3, transitionCount: 2, hasReducedMotionRule: true }).severity).toBe('passed');
    expect(auditMotion({ animatedCount: 3, transitionCount: 0, hasReducedMotionRule: false }).severity).toBe('warning');
    expect(sanitizeMotion(null)).toEqual({ animatedCount: 0, transitionCount: 0, hasReducedMotionRule: false });
    expect(auditViewportZoom(true).severity).toBe('warning');
    expect(auditViewportZoom(false).severity).toBe('passed');
  });
});

describe('visualA11y snapshot y puntuación', () => {
  it('sanea snapshots desconocidos sin lanzar y limita muestras', () => {
    expect(sanitizeSnapshot(null).texts).toEqual([]);
    expect(sanitizeSnapshot([]).targets).toEqual([]);
    const many = Array.from({ length: 500 }, (_, index) => ({
      id: `t${index}`, selector: 'p', tag: 'p', text: 'x', fontSizePx: 14, fontWeight: 400, fg: BLACK, bg: WHITE,
    }));
    const sanitized = sanitizeSnapshot({
      url: 'https://example.com/',
      viewportBlocksZoom: false,
      texts: many,
      targets: [{ id: 'ok', selector: 'button', tag: 'button', width: 48, height: 48 }],
      focus: [{ id: 'f', selector: 'a', tag: 'a', outlineNone: false }],
      focusRuleCount: 2,
      motion: { animatedCount: 1, transitionCount: 0, hasReducedMotionRule: true },
    });
    expect(sanitized.texts.length).toBeLessThanOrEqual(200);
    expect(sanitized.url).toBe('https://example.com/');
    // Muestras sin colores válidos se descartan.
    expect(sanitizeSnapshot({ texts: [{ id: 'x' }], targets: [{ id: 'y', width: 0, height: 0 }] }).texts).toEqual([]);
  });

  it('audita un snapshot sano con 100 y ordena por severidad', () => {
    const snapshot = sanitizeSnapshot({
      url: 'https://example.com/',
      viewportBlocksZoom: false,
      texts: [{ id: 't1', selector: 'p', tag: 'p', text: 'Hola', fontSizePx: 16, fontWeight: 400, fg: BLACK, bg: WHITE }],
      targets: [{ id: 'b1', selector: 'button.cta', tag: 'button', width: 48, height: 48 }],
      focus: [{ id: 'f1', selector: 'a', tag: 'a', outlineNone: false }],
      focusRuleCount: 3,
      motion: { animatedCount: 0, transitionCount: 0, hasReducedMotionRule: false },
    });
    const findings = auditVisualSnapshot(snapshot);
    expect(findings).toHaveLength(5);
    expect(calculateVisualScore(findings)).toBe(100);
    const mixed = sortVisualFindings([
      ...findings.filter((item) => item.id !== 'visual-contrast'),
      { id: 'visual-contrast', category: 'Contraste', severity: 'error', title: 'x', detail: 'y', recommendation: 'z', weight: 8 } as const,
    ]);
    expect(mixed[0]?.severity).toBe('error');
    expect(calculateVisualScore([])).toBe(0);
  });

  it('el plan de resaltado solo incluye problemas y está acotado', () => {
    const snapshot = sanitizeSnapshot({
      url: 'https://example.com/',
      viewportBlocksZoom: false,
      texts: [
        { id: 'bad', selector: 'p.bad', tag: 'p', text: 'mal', fontSizePx: 14, fontWeight: 400, fg: { r: 180, g: 180, b: 180 }, bg: WHITE },
        { id: 'good', selector: 'p.good', tag: 'p', text: 'bien', fontSizePx: 14, fontWeight: 400, fg: BLACK, bg: WHITE },
      ],
      targets: [{ id: 'small', selector: 'button.small', tag: 'button', width: 16, height: 16 }],
      focus: [{ id: 'nofocus', selector: 'a.nav', tag: 'a', outlineNone: true }],
      focusRuleCount: 0,
      motion: { animatedCount: 0, transitionCount: 0, hasReducedMotionRule: false },
    });
    const plan = buildHighlightPlan(snapshot);
    expect(plan.some((item) => item.selector === 'p.bad' && item.kind === 'contrast')).toBe(true);
    expect(plan.some((item) => item.selector === 'p.good')).toBe(false);
    expect(plan.some((item) => item.selector === 'button.small' && item.kind === 'target')).toBe(true);
    expect(plan.some((item) => item.selector === 'a.nav' && item.kind === 'focus')).toBe(true);
    expect(buildHighlightPlan(snapshot, 1)).toHaveLength(1);
  });

  it('el markdown incluye puntuación y hallazgos', () => {
    const snapshot = sanitizeSnapshot({ url: 'https://example.com/', texts: [], targets: [], focus: [], focusRuleCount: 0, motion: {} });
    const findings = auditVisualSnapshot(snapshot);
    const markdown = buildVisualMarkdown(snapshot, findings, calculateVisualScore(findings));
    expect(markdown).toContain('# Visual A11y');
    expect(markdown).toContain('## Hallazgos');
    expect(markdown).toContain('https://example.com/');
  });
});
