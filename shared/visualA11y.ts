// Accesibilidad visual: lógica pura y testeable (sin APIs de navegador).
// Cubre contraste de texto, tamaño táctil, visibilidad del foco,
// movimiento y bloqueo de zoom. Todo el acceso al DOM vive en
// `entrypoints/sidepanel/tools/VisualA11yTool.tsx`; aquí solo hay
// cálculo, auditoría y saneamiento (nunca lanza).
import { compositeOver, hslaToRgba, rgbaToHsla } from './color';

export interface VisualRgb {
  r: number;
  g: number;
  b: number;
  a?: number;
}

export interface VisualTextSample {
  id: string;
  selector: string;
  tag: string;
  text: string;
  fontSizePx: number;
  fontWeight: number;
  fg: VisualRgb;
  bg: VisualRgb;
  unmeasurable?: boolean;
  bgSource?: string;
}

export interface VisualRgba extends VisualRgb {
  a: number;
}

export interface SampleCoverage {
  texts: number;
  totalTexts: number;
  targets: number;
  totalTargets: number;
  focus: number;
  totalFocus: number;
  skippedSheets: number;
}

export interface VisualTarget {
  id: string;
  selector: string;
  tag: string;
  width: number;
  height: number;
}

export interface VisualFocusSample {
  id: string;
  selector: string;
  tag: string;
  outlineNone: boolean;
}

export interface VisualMotion {
  animatedCount: number;
  transitionCount: number;
  hasReducedMotionRule: boolean;
}

export interface VisualSnapshot {
  url: string;
  viewportBlocksZoom: boolean;
  texts: VisualTextSample[];
  targets: VisualTarget[];
  focus: VisualFocusSample[];
  focusRuleCount: number;
  motion: VisualMotion;
  sampleCoverage?: SampleCoverage;
}

export type VisualCategory = 'Contraste' | 'Táctil' | 'Foco' | 'Movimiento' | 'Viewport';
export type VisualSeverity = 'error' | 'warning' | 'passed' | 'info';

export interface VisualFinding {
  id: string;
  category: VisualCategory;
  severity: VisualSeverity;
  title: string;
  detail: string;
  recommendation: string;
  weight: number;
  docsUrl?: string;
}

export interface VisualTextResult {
  id: string;
  selector: string;
  ratio: number;
  large: boolean;
  required: number;
  passesAA: boolean;
}

export interface VisualHighlight {
  id?: string;
  selector: string;
  kind: 'contrast' | 'target' | 'focus';
  label: string;
}

export const MIN_TARGET_AA = 24;
export const ENHANCED_TARGET = 44;
export const MAX_SAMPLES = 200;
export const MAX_HIGHLIGHTS = 100;
export const VISUAL_A11Y_HIGHLIGHT_ATTR = 'data-dev-toolbox-visual-a11y';

const SELECTOR_LIMIT = 512;
const TEXT_LIMIT = 160;
const TAG_LIMIT = 32;
const URL_LIMIT = 2048;

function clampChannel(value: number): number {
  if (!Number.isFinite(value)) return 0;
  if (value <= 0) return 0;
  if (value >= 255) return 255;
  return Math.round(value);
}

function clampSize(value: number, max: number): number {
  if (!Number.isFinite(value)) return 0;
  if (value <= 0) return 0;
  if (value >= max) return max;
  return value;
}

function clampCount(value: number, max: number): number {
  if (!Number.isFinite(value)) return 0;
  if (value <= 0) return 0;
  if (value >= max) return max;
  return Math.floor(value);
}

function truncate(value: unknown, limit: number): string {
  if (typeof value !== 'string') return '';
  const trimmed = value.trim();
  if (!trimmed) return '';
  return trimmed.length > limit ? trimmed.slice(0, limit) : trimmed;
}

function sanitizeId(value: unknown, fallback: string): string {
  const text = truncate(value, 128);
  return text || fallback;
}

export function sanitizeRgb(input: unknown): VisualRgb | null {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  const candidate = input as Record<string, unknown>;
  if (typeof candidate.r !== 'number' || typeof candidate.g !== 'number' || typeof candidate.b !== 'number') return null;
  if (!Number.isFinite(candidate.r) || !Number.isFinite(candidate.g) || !Number.isFinite(candidate.b)) return null;
  return { r: clampChannel(candidate.r), g: clampChannel(candidate.g), b: clampChannel(candidate.b) };
}

// Umbral 0.04045 según la errata vigente de WCAG (antes 0.03928).
// La diferencia es sub-0.01 en ratio; se fija 0.04045 y se documenta.
function linearizeChannel(channel: number): number {
  const value = clampChannel(channel) / 255;
  if (value <= 0.04045) return value / 12.92;
  return Math.pow((value + 0.055) / 1.055, 2.4);
}

function parseAlphaToken(token: string): number | null {
  const trimmed = token.trim();
  if (!trimmed) return null;
  if (trimmed.endsWith('%')) {
    const amount = Number(trimmed.slice(0, -1).trim());
    if (!Number.isFinite(amount)) return null;
    return Math.min(Math.max(amount / 100, 0), 1);
  }
  const amount = Number(trimmed);
  if (!Number.isFinite(amount)) return null;
  return Math.min(Math.max(amount, 0), 1);
}

function parseChannelToken(token: string): number | null {
  const trimmed = token.trim();
  if (!trimmed) return null;
  if (trimmed.endsWith('%')) {
    const amount = Number(trimmed.slice(0, -1).trim());
    if (!Number.isFinite(amount)) return null;
    return clampChannel((amount / 100) * 255);
  }
  const amount = Number(trimmed);
  if (!Number.isFinite(amount)) return null;
  return clampChannel(amount);
}

/**
 * Interpreta `rgb()`/`rgba()` en sintaxis de comas o moderna con `/`
 * (`rgb(255 0 0 / 0.5)`), devolviendo el alfa (1 por defecto).
 */
export function parseRgb(input: unknown): VisualRgba | null {
  if (typeof input !== 'string') return null;
  const trimmed = input.trim();
  if (!trimmed) return null;
  const match = trimmed.match(/^rgba?\(\s*(.+)\s*\)$/i);
  if (!match) return null;
  const inner = match[1] ?? '';
  const slashIndex = inner.indexOf('/');
  let main = inner;
  let alphaToken: string | null = null;
  if (slashIndex >= 0) {
    main = inner.slice(0, slashIndex);
    alphaToken = inner.slice(slashIndex + 1);
    if (!alphaToken.trim()) return null;
  }
  let tokens: string[];
  if (main.includes(',')) {
    if (alphaToken !== null) return null;
    tokens = main.split(',').map((part) => part.trim());
    if (tokens.length !== 3 && tokens.length !== 4) return null;
    if (tokens.some((part) => !part)) return null;
  } else {
    tokens = main.trim().split(/\s+/).filter(Boolean);
    if (tokens.length !== 3) return null;
    if (alphaToken !== null) tokens.push(alphaToken.trim());
  }
  if (tokens.length !== 3 && tokens.length !== 4) return null;
  const r = parseChannelToken(tokens[0] ?? '');
  const g = parseChannelToken(tokens[1] ?? '');
  const b = parseChannelToken(tokens[2] ?? '');
  if (r === null || g === null || b === null) return null;
  if (tokens.length === 3) return { r, g, b, a: 1 };
  const a = parseAlphaToken(tokens[3] ?? '');
  if (a === null) return null;
  return { r, g, b, a };
}

export function isUnmeasurableBackground(value: unknown): boolean {
  if (typeof value !== 'string') return false;
  const lowered = value.toLowerCase();
  return (
    lowered.includes('gradient') ||
    lowered.includes('url(') ||
    lowered.includes('color-mix') ||
    lowered.includes('oklch') ||
    lowered.includes('oklab') ||
    lowered.includes('color(') ||
    lowered.includes('lab(')
  );
}

function toOpaqueRgb(color: VisualRgb): VisualRgb {
  return { r: clampChannel(color.r), g: clampChannel(color.g), b: clampChannel(color.b) };
}

/**
 * Compone el color de primer plano sobre la cadena de fondos ancestrales
 * (el primero es el más cercano al elemento) usando `compositeOver`.
 * La base es blanco opaco, como el canvas por defecto del navegador.
 */
export function resolveEffectiveColors(
  fg: VisualRgb,
  bgChain: VisualRgb[],
): { fg: VisualRgb; bg: VisualRgb } {
  let bg = { r: 255, g: 255, b: 255, a: 1 };
  const chain = Array.isArray(bgChain) ? [...bgChain].reverse() : [];
  for (const layer of chain) {
    if (!layer || typeof layer !== 'object') continue;
    const candidate = {
      r: clampChannel((layer as VisualRgb).r),
      g: clampChannel((layer as VisualRgb).g),
      b: clampChannel((layer as VisualRgb).b),
      a: typeof (layer as VisualRgb).a === 'number' && Number.isFinite((layer as VisualRgb).a) ? (layer as VisualRgb).a as number : 1,
    };
    bg = compositeOver(candidate, bg);
  }
  const fgRgba = {
    r: clampChannel(fg.r),
    g: clampChannel(fg.g),
    b: clampChannel(fg.b),
    a: typeof fg.a === 'number' && Number.isFinite(fg.a) ? fg.a : 1,
  };
  const effectiveFg = compositeOver(fgRgba, bg);
  return { fg: toOpaqueRgb(effectiveFg), bg: toOpaqueRgb({ ...bg, a: 1 }) };
}

export function relativeLuminance(color: VisualRgb): number {
  const sanitized = sanitizeRgb(color);
  const safe = sanitized ?? { r: 0, g: 0, b: 0 };
  return 0.2126 * linearizeChannel(safe.r) + 0.7152 * linearizeChannel(safe.g) + 0.0722 * linearizeChannel(safe.b);
}

export function contrastRatio(fg: VisualRgb, bg: VisualRgb): number {
  const first = relativeLuminance(fg);
  const second = relativeLuminance(bg);
  const lighter = Math.max(first, second);
  const darker = Math.min(first, second);
  return (lighter + 0.05) / (darker + 0.05);
}

export function roundRatio(ratio: number): number {
  if (!Number.isFinite(ratio)) return 1;
  if (ratio < 1) return 1;
  if (ratio > 21) return 21;
  return Math.round(ratio * 100) / 100;
}

function sanitizeFontSize(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 16;
  if (value <= 0) return 16;
  if (value >= 200) return 200;
  return Math.round(value * 10) / 10;
}

function sanitizeFontWeight(value: unknown): number {
  if (typeof value === 'string') {
    const lowered = value.trim().toLowerCase();
    if (lowered === 'bold') return 700;
    if (lowered === 'normal') return 400;
    const parsed = Number(lowered);
    if (Number.isFinite(parsed)) return sanitizeFontWeight(parsed);
    return 400;
  }
  if (typeof value !== 'number' || !Number.isFinite(value)) return 400;
  if (value <= 0) return 400;
  if (value >= 1000) return 1000;
  return Math.round(value);
}

export function isLargeText(fontSizePx: number, fontWeight: number): boolean {
  const size = Number.isFinite(fontSizePx) ? fontSizePx : 16;
  const weight = Number.isFinite(fontWeight) ? fontWeight : 400;
  if (size >= 24) return true;
  // 14pt ≈ 18.66px; se usa 18.5 como épsilon para el redondeo de navegadores.
  return size >= 18.5 && weight >= 700;
}

export function requiredContrastRatio(large: boolean): number {
  return large ? 3 : 4.5;
}

export function gradeTextContrast(ratio: number, large: boolean): VisualSeverity {
  if (!Number.isFinite(ratio)) return 'info';
  const required = requiredContrastRatio(large);
  if (ratio < required) return 'error';
  const enhanced = large ? 4.5 : 7;
  if (ratio < enhanced) return 'warning';
  return 'passed';
}

export function sanitizeTextSample(input: unknown, index: number): VisualTextSample | null {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  const candidate = input as Record<string, unknown>;
  const unmeasurable = candidate.unmeasurable === true;
  const fg = sanitizeRgb(candidate.fg);
  const bg = unmeasurable ? { r: 255, g: 255, b: 255 } : sanitizeRgb(candidate.bg);
  if (!fg || !bg) return null;
  const withAlpha = (base: { r: number; g: number; b: number }, raw: unknown): VisualRgb => {
    const out: VisualRgb = { ...base };
    if (raw && typeof raw === 'object' && !Array.isArray(raw) && typeof (raw as { a?: unknown }).a === 'number') {
      const a = (raw as { a: number }).a;
      if (Number.isFinite(a)) out.a = Math.min(Math.max(a, 0), 1);
    }
    return out;
  };
  const fontSizePx = sanitizeFontSize(candidate.fontSizePx);
  const fontWeight = sanitizeFontWeight(candidate.fontWeight);
  return {
    id: sanitizeId(candidate.id, `text-${index}`),
    selector: truncate(candidate.selector, SELECTOR_LIMIT),
    tag: truncate(candidate.tag, TAG_LIMIT).toLowerCase() || 'texto',
    text: truncate(candidate.text, TEXT_LIMIT),
    fontSizePx,
    fontWeight,
    fg: withAlpha(fg, candidate.fg),
    bg: withAlpha(bg, candidate.bg),
    ...(unmeasurable ? { unmeasurable: true as const, bgSource: typeof candidate.bgSource === 'string' ? candidate.bgSource.slice(0, 64) : 'unknown' } : {}),
  };
}

export function sanitizeTarget(input: unknown, index: number): VisualTarget | null {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  const candidate = input as Record<string, unknown>;
  const width = typeof candidate.width === 'number' ? clampSize(candidate.width, 10000) : 0;
  const height = typeof candidate.height === 'number' ? clampSize(candidate.height, 10000) : 0;
  if (width <= 0 || height <= 0) return null;
  return {
    id: sanitizeId(candidate.id, `target-${index}`),
    selector: truncate(candidate.selector, SELECTOR_LIMIT),
    tag: truncate(candidate.tag, TAG_LIMIT).toLowerCase() || 'control',
    width: Math.round(width * 10) / 10,
    height: Math.round(height * 10) / 10,
  };
}

export function sanitizeFocusSample(input: unknown, index: number): VisualFocusSample | null {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  const candidate = input as Record<string, unknown>;
  return {
    id: sanitizeId(candidate.id, `focus-${index}`),
    selector: truncate(candidate.selector, SELECTOR_LIMIT),
    tag: truncate(candidate.tag, TAG_LIMIT).toLowerCase() || 'control',
    outlineNone: candidate.outlineNone === true,
  };
}

export function sanitizeMotion(input: unknown): VisualMotion {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return { animatedCount: 0, transitionCount: 0, hasReducedMotionRule: false };
  }
  const candidate = input as Record<string, unknown>;
  return {
    animatedCount: clampCount(typeof candidate.animatedCount === 'number' ? candidate.animatedCount : 0, 10000),
    transitionCount: clampCount(typeof candidate.transitionCount === 'number' ? candidate.transitionCount : 0, 10000),
    hasReducedMotionRule: candidate.hasReducedMotionRule === true,
  };
}

export function sanitizeSnapshot(input: unknown): VisualSnapshot {
  const fallback: VisualSnapshot = {
    url: '',
    viewportBlocksZoom: false,
    texts: [],
    targets: [],
    focus: [],
    focusRuleCount: 0,
    motion: { animatedCount: 0, transitionCount: 0, hasReducedMotionRule: false },
  };
  if (!input || typeof input !== 'object' || Array.isArray(input)) return fallback;
  const candidate = input as Record<string, unknown>;
  const textsRaw = Array.isArray(candidate.texts) ? candidate.texts.slice(0, MAX_SAMPLES) : [];
  const targetsRaw = Array.isArray(candidate.targets) ? candidate.targets.slice(0, MAX_SAMPLES) : [];
  const focusRaw = Array.isArray(candidate.focus) ? candidate.focus.slice(0, MAX_SAMPLES) : [];
  const texts: VisualTextSample[] = [];
  for (let index = 0; index < textsRaw.length; index += 1) {
    const sample = sanitizeTextSample(textsRaw[index], index);
    if (sample) texts.push(sample);
    if (texts.length >= MAX_SAMPLES) break;
  }
  const targets: VisualTarget[] = [];
  for (let index = 0; index < targetsRaw.length; index += 1) {
    const target = sanitizeTarget(targetsRaw[index], index);
    if (target) targets.push(target);
    if (targets.length >= MAX_SAMPLES) break;
  }
  const focus: VisualFocusSample[] = [];
  for (let index = 0; index < focusRaw.length; index += 1) {
    const sample = sanitizeFocusSample(focusRaw[index], index);
    if (sample) focus.push(sample);
    if (focus.length >= MAX_SAMPLES) break;
  }
  const coverageRaw = candidate.sampleCoverage && typeof candidate.sampleCoverage === 'object' && !Array.isArray(candidate.sampleCoverage)
    ? candidate.sampleCoverage as Record<string, unknown>
    : null;
  const num = (value: unknown): number => (typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.floor(value) : 0);
  return {
    url: truncate(candidate.url, URL_LIMIT),
    viewportBlocksZoom: candidate.viewportBlocksZoom === true,
    texts,
    targets,
    focus,
    focusRuleCount: clampCount(typeof candidate.focusRuleCount === 'number' ? candidate.focusRuleCount : 0, 10000),
    motion: sanitizeMotion(candidate.motion),
    ...(coverageRaw ? {
      sampleCoverage: {
        texts: num(coverageRaw.texts),
        totalTexts: num(coverageRaw.totalTexts),
        targets: num(coverageRaw.targets),
        totalTargets: num(coverageRaw.totalTargets),
        focus: num(coverageRaw.focus),
        totalFocus: num(coverageRaw.totalFocus),
        skippedSheets: num(coverageRaw.skippedSheets),
      },
    } : {}),
  };
}

function finding(
  id: string,
  category: VisualCategory,
  severity: VisualSeverity,
  title: string,
  detail: string,
  recommendation: string,
  weight: number,
  docsUrl?: string,
): VisualFinding {
  return { id, category, severity, title, detail, recommendation, weight, ...(docsUrl ? { docsUrl } : {}) };
}

export function analyzeTextSamples(texts: VisualTextSample[]): VisualTextResult[] {
  const results: VisualTextResult[] = [];
  for (const sample of texts) {
    if (!sample || sample.unmeasurable) continue;
    const large = isLargeText(sample.fontSizePx, sample.fontWeight);
    const effective = typeof sample.fg.a === 'number' && sample.fg.a < 1
      ? resolveEffectiveColors(sample.fg, [sample.bg])
      : { fg: sample.fg, bg: sample.bg };
    const ratio = roundRatio(contrastRatio(effective.fg, effective.bg));
    const required = requiredContrastRatio(large);
    results.push({ id: sample.id, selector: sample.selector, ratio, large, required, passesAA: ratio >= required });
  }
  return results;
}

export function countUnmeasurableSamples(texts: VisualTextSample[]): number {
  if (!Array.isArray(texts)) return 0;
  return texts.filter((sample) => sample && sample.unmeasurable).length;
}

export interface ContrastSuggestion {
  fg: VisualRgb;
  bg: VisualRgb;
  ratio: number;
}

/**
 * Sugiere un par fg/bg que cumpla `required` con ≤20 pasos HSL (N4).
 * Prueba a oscurecer el texto / aclarar el fondo (y a la inversa para
 * texto claro sobre fondo oscuro). Devuelve null si ya pasa o no hay fix.
 */
export function suggestContrastFix(fg: VisualRgb, bg: VisualRgb, required: number): ContrastSuggestion | null {
  const baseFg = toOpaqueRgb(fg);
  const baseBg = toOpaqueRgb(bg);
  if (!Number.isFinite(required) || required <= 0) return null;
  if (roundRatio(contrastRatio(baseFg, baseBg)) >= required) return null;
  try {
    const fgHsl = rgbaToHsla({ r: baseFg.r, g: baseFg.g, b: baseFg.b, a: 1 });
    const bgHsl = rgbaToHsla({ r: baseBg.r, g: baseBg.g, b: baseBg.b, a: 1 });
    for (let step = 1; step <= 10; step += 1) {
      const darkFg = toOpaqueRgb(hslaToRgba({ h: fgHsl.h, s: fgHsl.s, l: Math.max(0, fgHsl.l - step * 5), a: 1 }));
      const ratioDark = roundRatio(contrastRatio(darkFg, baseBg));
      if (ratioDark >= required) return { fg: darkFg, bg: baseBg, ratio: ratioDark };
      const lightBg = toOpaqueRgb(hslaToRgba({ h: bgHsl.h, s: bgHsl.s, l: Math.min(100, bgHsl.l + step * 5), a: 1 }));
      const ratioLight = roundRatio(contrastRatio(baseFg, lightBg));
      if (ratioLight >= required) return { fg: baseFg, bg: lightBg, ratio: ratioLight };
    }
    for (let step = 1; step <= 10; step += 1) {
      const lightFg = toOpaqueRgb(hslaToRgba({ h: fgHsl.h, s: fgHsl.s, l: Math.min(100, fgHsl.l + step * 5), a: 1 }));
      const ratioLightFg = roundRatio(contrastRatio(lightFg, baseBg));
      if (ratioLightFg >= required) return { fg: lightFg, bg: baseBg, ratio: ratioLightFg };
      const darkBg = toOpaqueRgb(hslaToRgba({ h: bgHsl.h, s: bgHsl.s, l: Math.max(0, bgHsl.l - step * 5), a: 1 }));
      const ratioDarkBg = roundRatio(contrastRatio(baseFg, darkBg));
      if (ratioDarkBg >= required) return { fg: baseFg, bg: darkBg, ratio: ratioDarkBg };
    }
  } catch {
    return null;
  }
  return null;
}

export function auditTextContrast(texts: VisualTextSample[]): VisualFinding {
  const list = Array.isArray(texts) ? texts : [];
  const unmeasurable = countUnmeasurableSamples(list);
  const results = analyzeTextSamples(list);
  const unmeasurableSuffix = unmeasurable ? ` ${unmeasurable} muestra(s) no medible(s) (gradiente/imagen/color-mix): verifícalas manualmente.` : '';
  if (!results.length) {
    if (unmeasurable) {
      return finding(
        'visual-contrast', 'Contraste', 'info',
        'Contraste de texto',
        `Solo hay ${unmeasurable} muestra(s) con fondo no medible (gradiente, imagen o color-mix). No se puede calcular el ratio automáticamente.${unmeasurableSuffix}`,
        'Verifica el contraste manualmente con un cuentagotas sobre el fondo real o simplifica el fondo a un color sólido.',
        0,
        'https://www.w3.org/WAI/WCAG21/Understanding/contrast-minimum.html',
      );
    }
    return finding(
      'visual-contrast', 'Contraste', 'info',
      'Contraste de texto',
      'No se encontraron muestras de texto visibles para medir.',
      'El análisis necesita texto renderizado con color y fondo computados.',
      0,
    );
  }
  const failures = results.filter((result) => !result.passesAA);
  const worst = results.reduce((min, result) => (result.ratio < min ? result.ratio : min), results[0]?.ratio ?? 21);
  if (!failures.length) {
    const aaaFailures = results.filter((result) => gradeTextContrast(result.ratio, result.large) === 'warning').length;
    if (!aaaFailures) {
      return finding(
        'visual-contrast', 'Contraste', 'passed',
        'Contraste de texto',
        `${results.length} muestras cumplen WCAG AA (peor ratio ${worst}:1).${unmeasurableSuffix}`,
        'Mantén estos ratios al cambiar la paleta o el modo oscuro.',
        8,
        'https://www.w3.org/WAI/WCAG21/Understanding/contrast-minimum.html',
      );
    }
    return finding(
      'visual-contrast', 'Contraste', 'warning',
      'Contraste de texto',
      `${results.length} muestras cumplen AA, pero ${aaaFailures} no llegan a AAA (peor ${worst}:1).${unmeasurableSuffix}`,
      'Para texto crítico apunta a 7:1 (4,5:1 en texto grande). Aumenta el peso o aclara/oscurece el fondo.',
      8,
      'https://www.w3.org/WAI/WCAG21/Understanding/contrast-enhanced.html',
    );
  }
  const examples = failures.slice(0, 3).map((item) => `${item.ratio}:1 (mín. ${item.required}:1)`).join(' · ');
  return finding(
    'visual-contrast', 'Contraste', 'error',
    'Contraste de texto',
    `${failures.length} de ${results.length} muestras no cumplen AA (peor ${worst}:1). Ej.: ${examples}.${unmeasurableSuffix}`,
    'Sube el contraste a ≥ 4,5:1 (≥ 3:1 en texto grande): aclara el texto sobre fondos oscuros u oscurece sobre fondos claros.',
    8,
    'https://www.w3.org/WAI/WCAG21/Understanding/contrast-minimum.html',
  );
}

export function auditTouchTargets(targets: VisualTarget[]): VisualFinding {
  const list = Array.isArray(targets) ? targets : [];
  if (!list.length) {
    return finding(
      'visual-targets', 'Táctil', 'info',
      'Tamaño táctil',
      'No se encontraron controles interactivos visibles para medir.',
      'El análisis necesita botones, enlaces o campos renderizados.',
      0,
    );
  }
  const tooSmall = list.filter((target) => target.width < MIN_TARGET_AA || target.height < MIN_TARGET_AA);
  const belowEnhanced = list.filter((target) => {
    const failsEnhanced = target.width < ENHANCED_TARGET || target.height < ENHANCED_TARGET;
    const passesMinimum = target.width >= MIN_TARGET_AA && target.height >= MIN_TARGET_AA;
    return failsEnhanced && passesMinimum;
  });
  if (tooSmall.length) {
    const smallest = tooSmall.reduce((min, target) => Math.min(min, target.width, target.height), Number.POSITIVE_INFINITY);
    const shown = Number.isFinite(smallest) ? `${Math.round(smallest)}px` : '—';
    return finding(
      'visual-targets', 'Táctil', 'error',
      'Tamaño táctil',
      `${tooSmall.length} de ${list.length} controles miden menos de ${MIN_TARGET_AA}×${MIN_TARGET_AA}px (mínimo ${shown}).`,
      `Amplía el área de toque a ≥ ${MIN_TARGET_AA}px (ideal ≥ ${ENHANCED_TARGET}px) con padding en lugar de solo font-size. Excepciones WCAG 2.2: controles en línea dentro del texto, tamaño fijado por el agente de usuario o esenciales para la información mostrada.`,
      5,
      'https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html',
    );
  }
  if (belowEnhanced.length) {
    return finding(
      'visual-targets', 'Táctil', 'warning',
      'Tamaño táctil',
      `${belowEnhanced.length} de ${list.length} controles cumplen el mínimo de ${MIN_TARGET_AA}px pero no llegan a ${ENHANCED_TARGET}px.`,
      `Si el diseño lo permite, lleva los controles principales a ${ENHANCED_TARGET}×${ENHANCED_TARGET}px y separa objetivos cercanos ≥ 8px. Excepciones WCAG 2.2: en línea, agente de usuario o esencial.`,
      5,
      'https://www.w3.org/WAI/WCAG22/Understanding/target-size-enhanced.html',
    );
  }
  return finding(
    'visual-targets', 'Táctil', 'passed',
    'Tamaño táctil',
    `${list.length} controles miden ≥ ${ENHANCED_TARGET}×${ENHANCED_TARGET}px.`,
    'Verifica también el espaciado en pantallas densas y con zoom al 200%.',
    5,
    'https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html',
  );
}

export function auditFocusVisibility(focus: VisualFocusSample[], focusRuleCount: number): VisualFinding {
  const list = Array.isArray(focus) ? focus : [];
  const rules = Number.isFinite(focusRuleCount) && focusRuleCount > 0 ? Math.floor(focusRuleCount) : 0;
  if (!list.length) {
    return finding(
      'visual-focus', 'Foco', 'info',
      'Visibilidad del foco',
      'No se encontraron controles enfocables para revisar.',
      'El análisis necesita elementos con tabindex, enlaces o botones.',
      0,
    );
  }
  const withoutRing = list.filter((sample) => sample.outlineNone).length;
  if (!rules && withoutRing > 0) {
    return finding(
      'visual-focus', 'Foco', 'error',
      'Visibilidad del foco',
      `${withoutRing} de ${list.length} controles usan outline:none y no se detectaron reglas :focus visibles.`,
      'No elimines el outline sin alternativa: usa :focus-visible con un anillo de ≥ 2px y contraste ≥ 3:1.',
      5,
      'https://www.w3.org/WAI/WCAG22/Understanding/focus-appearance.html',
    );
  }
  if (!rules) {
    return finding(
      'visual-focus', 'Foco', 'warning',
      'Visibilidad del foco',
      `No se detectaron reglas :focus/:focus-visible en ${list.length} controles revisados.`,
      'Añade un estilo de foco consistente (:focus-visible con outline o box-shadow) y pruébalo solo con teclado.',
      5,
      'https://www.w3.org/WAI/WCAG22/Understanding/focus-appearance.html',
    );
  }
  if (withoutRing > 0) {
    return finding(
      'visual-focus', 'Foco', 'warning',
      'Visibilidad del foco',
      `${withoutRing} de ${list.length} controles usan outline:none, pero hay ${rules} reglas :focus que pueden compensarlo.`,
      'Verifica que cada outline:none tenga un reemplazo visible (box-shadow, borde o fondo) con contraste suficiente.',
      5,
      'https://www.w3.org/WAI/WCAG22/Understanding/focus-appearance.html',
    );
  }
  return finding(
    'visual-focus', 'Foco', 'passed',
    'Visibilidad del foco',
    `${list.length} controles conservan indicador de foco y hay ${rules} reglas :focus.`,
    'Confirma el anillo con teclado (Tab/Shift+Tab) y en modo de alto contraste.',
    5,
  );
}

export function auditMotion(motion: VisualMotion): VisualFinding {
  const safe = sanitizeMotion(motion);
  const total = safe.animatedCount + safe.transitionCount;
  if (!total) {
    return finding(
      'visual-motion', 'Movimiento', 'passed',
      'Movimiento y animación',
      'No se detectaron animaciones ni transiciones en la muestra.',
      'Si añades movimiento, respeta prefers-reduced-motion.',
      2,
    );
  }
  if (safe.hasReducedMotionRule) {
    return finding(
      'visual-motion', 'Movimiento', 'passed',
      'Movimiento y animación',
      `${total} efectos con alternativa para movimiento reducido.`,
      'Mantén la alternativa: desactiva parallax y autoplay ante prefers-reduced-motion.',
      2,
    );
  }
  return finding(
    'visual-motion', 'Movimiento', 'warning',
    'Movimiento y animación',
    `${total} animaciones/transiciones sin regla prefers-reduced-motion detectada.`,
    'Envuelve el movimiento en @media (prefers-reduced-motion: reduce) { * { animation: none; transition: none; } } y evita autoplay.',
    2,
    'https://www.w3.org/WAI/WCAG21/Understanding/animation-from-interactions.html',
  );
}

export function auditViewportZoom(blocksZoom: boolean): VisualFinding {
  if (blocksZoom === true) {
    return finding(
      'visual-viewport', 'Viewport', 'warning',
      'Zoom del usuario',
      'El viewport bloquea el zoom (user-scalable=no o maximum-scale=1).',
      'Permite el zoom: usa width=device-width, initial-scale=1 sin limitar la escala máxima.',
      3,
      'https://dequeuniversity.com/rules/axe/4.9/meta-viewport',
    );
  }
  return finding(
    'visual-viewport', 'Viewport', 'passed',
    'Zoom del usuario',
    'El viewport permite hacer zoom hasta el 200% o más.',
    'Comprueba que el layout no rompa al 200% y que no aparezca scroll horizontal.',
    3,
  );
}

export function auditVisualSnapshot(snapshot: VisualSnapshot): VisualFinding[] {
  const safe = sanitizeSnapshot(snapshot);
  return [
    auditTextContrast(safe.texts),
    auditTouchTargets(safe.targets),
    auditFocusVisibility(safe.focus, safe.focusRuleCount),
    auditMotion(safe.motion),
    auditViewportZoom(safe.viewportBlocksZoom),
  ];
}

export function calculateVisualScore(findings: VisualFinding[]): number {
  if (!Array.isArray(findings) || !findings.length) return 0;
  let possible = 0;
  let earned = 0;
  for (const item of findings) {
    if (!item || item.severity === 'info' || !(item.weight > 0)) continue;
    possible += item.weight;
    if (item.severity === 'passed') earned += item.weight;
    else if (item.severity === 'warning') earned += item.weight * 0.5;
  }
  if (!possible) return 0;
  return Math.round((earned / possible) * 100);
}

const SEVERITY_RANK: Record<VisualSeverity, number> = { error: 0, warning: 1, info: 2, passed: 3 };

export function sortVisualFindings(findings: VisualFinding[]): VisualFinding[] {
  if (!Array.isArray(findings)) return [];
  return [...findings].sort((a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity] || b.weight - a.weight);
}

export function buildHighlightPlan(snapshot: VisualSnapshot, max = MAX_HIGHLIGHTS): VisualHighlight[] {
  const safe = sanitizeSnapshot(snapshot);
  const limit = Number.isInteger(max) && max > 0 ? Math.min(max, 500) : MAX_HIGHLIGHTS;
  const plan: VisualHighlight[] = [];
  const seen = new Set<string>();
  const push = (id: string, selector: string, kind: VisualHighlight['kind'], label: string) => {
    const clean = truncate(selector, SELECTOR_LIMIT);
    const cleanId = truncate(id, 128);
    if ((!clean && !cleanId) || seen.has(`${kind}::${cleanId || clean}`)) return;
    if (plan.length >= limit) return;
    seen.add(`${kind}::${cleanId || clean}`);
    plan.push({ id: cleanId || undefined, selector: clean, kind, label: truncate(label, TEXT_LIMIT) || kind });
  };
  for (const result of analyzeTextSamples(safe.texts)) {
    if (!result.passesAA) push(result.id, result.selector, 'contrast', `${result.ratio}:1 < ${result.required}:1`);
  }
  for (const target of safe.targets) {
    if (target.width < MIN_TARGET_AA || target.height < MIN_TARGET_AA) {
      push(target.id, target.selector, 'target', `${Math.round(target.width)}×${Math.round(target.height)}px`);
    }
  }
  for (const sample of safe.focus) {
    if (sample.outlineNone && (sample.selector || sample.id)) push(sample.id, sample.selector, 'focus', 'outline:none');
  }
  return plan;
}

export function buildVisualMarkdown(snapshot: VisualSnapshot, findings: VisualFinding[], score: number): string {
  const safe = sanitizeSnapshot(snapshot);
  const sorted = sortVisualFindings(Array.isArray(findings) ? findings : []);
  const icon: Record<VisualSeverity, string> = { error: '❌', warning: '⚠️', info: 'ℹ️', passed: '✅' };
  const safeScore = Number.isFinite(score) ? Math.max(0, Math.min(100, Math.round(score))) : 0;
  const lines = [
    `# Visual A11y — ${safe.url || 'página activa'}`,
    '',
    `**Puntuación visual:** ${safeScore}/100`,
    `**Muestra:** ${safe.texts.length} textos · ${safe.targets.length} objetivos táctiles · ${safe.focus.length} focos`,
    '',
    '## Hallazgos',
    '',
  ];
  for (const item of sorted) {
    lines.push(`- ${icon[item.severity]} **${item.title}** (${item.category}) — ${item.detail}`);
    if (item.severity !== 'passed') lines.push(`  - Cómo mejorarlo: ${item.recommendation}`);
  }
  return lines.join('\n');
}
