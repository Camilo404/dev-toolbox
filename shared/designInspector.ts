/**
 * Lógica pura del inspector de diseño (local-first, sin APIs de navegador).
 *
 * Todo lo que toca `browser`, DOM o React vive en
 * `entrypoints/sidepanel/tools/DesignInspectorTool.tsx`. Este módulo solo
 * valida, normaliza y resume instantáneas de diseño ya recolectadas.
 */

export interface DesignBoxSides {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export interface DesignRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface DesignTypography {
  families: string[];
  fontSizePx: number | null;
  fontWeight: string;
  lineHeight: string;
  letterSpacing: string;
  textTransform: string;
}

export interface DesignColorEntry {
  label: string;
  value: string;
}

export interface DesignElementSnapshot {
  selector: string;
  tag: string;
  rect: DesignRect;
  margin: DesignBoxSides;
  border: DesignBoxSides;
  padding: DesignBoxSides;
  typography: DesignTypography;
  colors: DesignColorEntry[];
  borderRadius: string;
  boxShadow: string;
  display: string;
  position: string;
}

export interface ParsedCssLength {
  value: number;
  unit: string;
}

export interface SpacingScaleAnalysis {
  base: 4 | 8 | null;
  total: number;
  offGridCount: number;
  offGrid: number[];
}

const ZERO_SIDES: DesignBoxSides = { top: 0, right: 0, bottom: 0, left: 0 };

const CSS_LENGTH_RE = /^(-?\d+(?:\.\d+)?|\.\d+)(px|rem|em|ex|ch|lh|rlh|vw|vh|vmin|vmax|svw|svh|dvw|dvh|%|pt|pc|cm|mm|in|q)?$/;

const SPACING_INPUT_LIMIT = 200;
const SPACING_OFFGRID_LIMIT = 50;
const FONT_FAMILY_LIMIT = 12;
const FONT_FAMILY_LENGTH = 128;
const COLOR_ENTRY_LIMIT = 12;
const COLOR_VALUE_LENGTH = 256;
const TEXT_FIELD_LENGTH = 256;
const SELECTOR_LENGTH = 512;
const TAG_LENGTH = 64;

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function toFiniteNumber(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  return value;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

/**
 * Interpreta una longitud CSS (`12px`, `1.5rem`, `50%`, `0`, …).
 * Devuelve null para valores no longitud (`auto`, `none`, `normal`, …).
 * Nota: un número sin unidad distinto de cero (p. ej. la cadena `'12'`)
 * se conserva como `{ value: 12, unit: '' }` para que el llamador decida;
 * `parseLengthPx` lo rechaza salvo que venga como número o vía `resolveToPx`.
 */
export function parseCssLength(input: unknown): ParsedCssLength | null {
  if (typeof input === 'number') {
    if (!Number.isFinite(input)) return null;
    return { value: input, unit: input === 0 ? '' : 'px' };
  }
  if (typeof input !== 'string') return null;
  const trimmed = input.trim().toLowerCase();
  if (!trimmed) return null;
  if (trimmed === 'auto' || trimmed === 'none' || trimmed === 'normal') return null;
  const match = trimmed.match(CSS_LENGTH_RE);
  if (!match) return null;
  const value = Number(match[1]);
  if (!Number.isFinite(value)) return null;
  const unit = match[2] ?? '';
  if (!unit && value !== 0) return { value, unit: '' };
  return { value, unit };
}

export interface ResolveToPxOptions {
  rootPx?: number;
  parentPx?: number;
}

/**
 * Resuelve una longitud CSS a px (`1.5rem` → 24 con rootPx 16).
 * Soporta `px`, `rem`/`em` (vía rootPx/parentPx), `%` (vía parentPx) y
 * unidades absolutas (`pt`, `pc`, `in`, `cm`, `mm`, `q`). El resto → null.
 */
export function resolveToPx(input: unknown, options: ResolveToPxOptions = {}): number | null {
  const rootPx = typeof options.rootPx === 'number' && Number.isFinite(options.rootPx) && options.rootPx > 0 ? options.rootPx : 16;
  const parentPx = typeof options.parentPx === 'number' && Number.isFinite(options.parentPx) && options.parentPx > 0 ? options.parentPx : null;
  if (typeof input === 'number') return Number.isFinite(input) ? round2(input) : null;
  if (typeof input !== 'string') return null;
  const trimmed = input.trim().toLowerCase();
  if (!trimmed) return null;
  if (trimmed === '0') return 0;
  const parsed = parseCssLength(trimmed);
  if (!parsed) return null;
  const { value, unit } = parsed;
  if (unit === 'px' || unit === '') return unit === '' && value !== 0 ? round2(value) : round2(value);
  if (unit === 'rem' || unit === 'em') return round2(value * (unit === 'rem' ? rootPx : (parentPx ?? rootPx)));
  if (unit === '%') return parentPx === null ? null : round2((value / 100) * parentPx);
  if (unit === 'pt') return round2((value * 96) / 72);
  if (unit === 'pc') return round2(value * 16);
  if (unit === 'in') return round2(value * 96);
  if (unit === 'cm') return round2((value * 96) / 2.54);
  if (unit === 'mm') return round2((value * 96) / 25.4);
  if (unit === 'q') return round2((value * 96) / 101.6);
  return null;
}

/**
 * Extrae píxeles de un valor CSS (`"12px"` → 12). Acepta números finitos y
 * el cero sin unidad. Todo lo demás → null. Para `rem`/`em`/`%` usa `resolveToPx`.
 */
export function parseLengthPx(input: unknown): number | null {
  if (typeof input === 'number') return Number.isFinite(input) ? round2(input) : null;
  if (typeof input !== 'string') return null;
  const trimmed = input.trim();
  if (!trimmed) return null;
  if (trimmed === '0') return 0;
  const parsed = parseCssLength(trimmed);
  if (!parsed || parsed.unit !== 'px') return null;
  return round2(parsed.value);
}

function sanitizeSideValue(input: unknown): number {
  const direct = parseLengthPx(input);
  const px = direct ?? resolveToPx(input, { rootPx: 16 });
  if (px === null) return 0;
  // Los valores absurdos (p. ej. errores de serialización) se sujetan para
  // no romper la visualización del modelo de caja.
  if (px < -100000 || px > 100000) return 0;
  return px;
}

export function sanitizeBoxSides(input: unknown): DesignBoxSides {
  if (!isRecord(input)) return { ...ZERO_SIDES };
  return {
    top: sanitizeSideValue(input.top),
    right: sanitizeSideValue(input.right),
    bottom: sanitizeSideValue(input.bottom),
    left: sanitizeSideValue(input.left),
  };
}

function sanitizeRect(input: unknown): DesignRect {
  const fallback: DesignRect = { x: 0, y: 0, width: 0, height: 0 };
  if (!isRecord(input)) return fallback;
  const pick = (key: string): number => {
    const value = toFiniteNumber(input[key]);
    if (value === null) return 0;
    if (value < -100000 || value > 100000) return 0;
    return round2(value);
  };
  const width = Math.max(0, pick('width'));
  const height = Math.max(0, pick('height'));
  return { x: pick('x'), y: pick('y'), width, height };
}

function splitFontList(input: string): string[] {
  const parts: string[] = [];
  let current = '';
  let quote: string | null = null;
  for (const char of input) {
    if (quote) {
      current += char;
      if (char === quote) quote = null;
      continue;
    }
    if (char === '"' || char === "'") {
      quote = char;
      current += char;
      continue;
    }
    if (char === ',') {
      parts.push(current);
      current = '';
      continue;
    }
    current += char;
  }
  parts.push(current);
  return parts;
}

/**
 * Normaliza una pila de fuentes CSS a una lista de familias limpias.
 * Respeta comas dentro de comillas (`"Gill Sans, MT"` es una familia).
 */
export function parseFontFamilies(input: unknown): string[] {
  if (typeof input !== 'string') return [];
  const result: string[] = [];
  for (const part of splitFontList(input)) {
    const cleaned = part.trim().replace(/^["']+|["']+$/g, '').trim();
    if (!cleaned) continue;
    result.push(cleaned.slice(0, FONT_FAMILY_LENGTH));
    if (result.length >= FONT_FAMILY_LIMIT) break;
  }
  return result;
}

function sanitizeTextField(input: unknown, fallback = ''): string {
  if (typeof input !== 'string') return fallback;
  const trimmed = input.trim();
  if (!trimmed) return fallback;
  return trimmed.slice(0, TEXT_FIELD_LENGTH);
}

export function sanitizeDesignColors(input: unknown): DesignColorEntry[] {
  if (!Array.isArray(input)) return [];
  const result: DesignColorEntry[] = [];
  const seen = new Set<string>();
  for (const entry of input) {
    if (!isRecord(entry)) continue;
    if (typeof entry.label !== 'string' || typeof entry.value !== 'string') continue;
    const label = entry.label.trim().slice(0, 64);
    const value = entry.value.trim().slice(0, COLOR_VALUE_LENGTH);
    if (!label || !value) continue;
    const key = `${label.toLowerCase()}::${value.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    result.push({ label, value });
    if (result.length >= COLOR_ENTRY_LIMIT) break;
  }
  return result;
}

function sanitizeTypography(input: unknown): DesignTypography {
  const fallback: DesignTypography = {
    families: [],
    fontSizePx: null,
    fontWeight: '',
    lineHeight: '',
    letterSpacing: '',
    textTransform: '',
  };
  if (!isRecord(input)) return fallback;
  const rawSize = input.fontSizePx ?? input.fontSize;
  const fontSizePx = parseLengthPx(rawSize) ?? resolveToPx(rawSize, { rootPx: 16 });
  return {
    families: parseFontFamilies(input.families ?? input.fontFamily),
    fontSizePx,
    fontWeight: sanitizeTextField(input.fontWeight),
    lineHeight: sanitizeTextField(input.lineHeight),
    letterSpacing: sanitizeTextField(input.letterSpacing),
    textTransform: sanitizeTextField(input.textTransform),
  };
}

/** Distingue una cancelación del usuario (Escape) de un dato corrupto. */
export function isCancelledDesignPick(input: unknown): boolean {
  return isRecord(input) && input.cancelled === true;
}

/**
 * Valida la carga cruda que devuelve la página inspeccionada.
 * Devuelve null si fue cancelada o si no tiene forma válida. Nunca lanza.
 */
export function sanitizeDesignSnapshot(input: unknown): DesignElementSnapshot | null {
  if (!isRecord(input)) return null;
  if (input.cancelled === true) return null;
  const selector = typeof input.selector === 'string' ? input.selector.trim().slice(0, SELECTOR_LENGTH) : '';
  const tag = typeof input.tag === 'string' ? input.tag.trim().slice(0, TAG_LENGTH) : '';
  if (!tag) return null;
  return {
    selector,
    tag,
    rect: sanitizeRect(input.rect),
    margin: sanitizeBoxSides(input.margin),
    border: sanitizeBoxSides(input.border),
    padding: sanitizeBoxSides(input.padding),
    typography: sanitizeTypography(input.typography),
    colors: sanitizeDesignColors(input.colors),
    borderRadius: sanitizeTextField(input.borderRadius),
    boxShadow: sanitizeTextField(input.boxShadow),
    display: sanitizeTextField(input.display),
    position: sanitizeTextField(input.position),
  };
}

function sanitizeSpacingValues(input: unknown): number[] {
  if (!Array.isArray(input)) return [];
  const result: number[] = [];
  for (const entry of input.slice(0, SPACING_INPUT_LIMIT)) {
    const value = typeof entry === 'string' && entry.trim() !== '' ? Number(entry) : entry;
    if (typeof value !== 'number' || !Number.isFinite(value)) continue;
    result.push(round2(value));
  }
  return result;
}

function isOnGrid(value: number, base: number): boolean {
  const quotient = value / base;
  return Math.abs(quotient - Math.round(quotient)) < 1e-9;
}

/**
 * Analiza si una lista de medidas (px) encaja en una retícula de 4 u 8 pt.
 * `preferredBase` fuerza la base; cualquier otro valor se ignora (auto).
 */
export function analyzeSpacingScale(input: unknown, preferredBase: unknown = 'auto'): SpacingScaleAnalysis {
  const values = sanitizeSpacingValues(input);
  const base: 4 | 8 | null = preferredBase === 4 ? 4 : preferredBase === 8 ? 8 : null;
  const resolved: 4 | 8 | null = base ?? (values.length && values.every((value) => isOnGrid(value, 8)) ? 8 : values.length && values.every((value) => isOnGrid(value, 4)) ? 4 : null);
  const offGrid = resolved === null ? [...values] : values.filter((value) => !isOnGrid(value, resolved));
  return {
    base: resolved,
    total: values.length,
    offGridCount: offGrid.length,
    offGrid: offGrid.slice(0, SPACING_OFFGRID_LIMIT),
  };
}

/**
 * Extrae medidas en px de una instantánea para analizar la retícula:
 * solo lados de margin + padding. Los bordes y el tamaño del rect se
 * excluyen por defecto (contaminan la retícula 4/8pt); usa
 * `includeSize: true` para incluir el tamaño del elemento.
 */
export function collectSpacingValues(snapshot: unknown, options: { includeSize?: boolean } = {}): number[] {
  const parsed = sanitizeDesignSnapshot(snapshot);
  if (!parsed) return [];
  const values: number[] = [];
  for (const sides of [parsed.margin, parsed.padding]) {
    values.push(sides.top, sides.right, sides.bottom, sides.left);
  }
  if (options.includeSize) values.push(parsed.rect.width, parsed.rect.height);
  if (parsed.typography.fontSizePx !== null) values.push(parsed.typography.fontSizePx);
  return values.map(round2);
}

/**
 * Convierte texto libre (`"8, 12px 16 24"`) en una lista de números (px).
 * Ignora tokens no numéricos en lugar de fallar.
 */
export function parseSpacingList(input: unknown): number[] {
  if (typeof input === 'number') return Number.isFinite(input) ? [round2(input)] : [];
  if (typeof input !== 'string') return [];
  const tokens = input.split(/[\s,;|]+/).map((token) => token.trim()).filter(Boolean).slice(0, SPACING_INPUT_LIMIT);
  const result: number[] = [];
  for (const token of tokens) {
    const px = parseLengthPx(token);
    if (px !== null) {
      result.push(px);
      continue;
    }
    const asNumber = Number(token);
    if (Number.isFinite(asNumber)) result.push(round2(asNumber));
  }
  return result;
}

export function formatPx(value: unknown): string {
  const num = toFiniteNumber(value);
  if (num === null) return '—';
  return `${round2(num)}px`;
}

function sidesToCss(label: string, sides: DesignBoxSides): string {
  return `  ${label}: ${formatPx(sides.top)} ${formatPx(sides.right)} ${formatPx(sides.bottom)} ${formatPx(sides.left)};`;
}

export function buildDesignCss(snapshot: unknown): string {
  const parsed = sanitizeDesignSnapshot(snapshot);
  if (!parsed) return '';
  const colorOf = (label: string): string | null => {
    const entry = parsed.colors.find((item) => item.label.toLowerCase() === label);
    return entry ? entry.value : null;
  };
  const lines = [
    `${parsed.selector || parsed.tag.toLowerCase()} {`,
    `  width: ${formatPx(parsed.rect.width)};`,
    `  height: ${formatPx(parsed.rect.height)};`,
    sidesToCss('margin', parsed.margin),
    sidesToCss('padding', parsed.padding),
  ];
  if (parsed.typography.families.length) lines.push(`  font-family: ${parsed.typography.families.join(', ')};`);
  if (parsed.typography.fontSizePx !== null) lines.push(`  font-size: ${formatPx(parsed.typography.fontSizePx)};`);
  if (parsed.typography.fontWeight) lines.push(`  font-weight: ${parsed.typography.fontWeight};`);
  if (parsed.typography.lineHeight) lines.push(`  line-height: ${parsed.typography.lineHeight};`);
  if (parsed.typography.letterSpacing) lines.push(`  letter-spacing: ${parsed.typography.letterSpacing};`);
  const fg = colorOf('color');
  const bg = colorOf('background-color');
  if (fg) lines.push(`  color: ${fg};`);
  if (bg) lines.push(`  background-color: ${bg};`);
  if (parsed.boxShadow && parsed.boxShadow.toLowerCase() !== 'none') lines.push(`  box-shadow: ${parsed.boxShadow};`);
  if (parsed.display) lines.push(`  display: ${parsed.display};`);
  if (parsed.position) lines.push(`  position: ${parsed.position};`);
  if (parsed.borderRadius) lines.push(`  border-radius: ${parsed.borderRadius};`);
  lines.push('}');
  return `${lines.join('\n')}\n`;
}

export function buildDesignTokensJson(snapshot: unknown): string {
  const parsed = sanitizeDesignSnapshot(snapshot);
  if (!parsed) return '{}\n';
  const tokens = {
    selector: parsed.selector,
    tag: parsed.tag,
    size: { width: parsed.rect.width, height: parsed.rect.height },
    margin: parsed.margin,
    padding: parsed.padding,
    border: parsed.border,
    typography: parsed.typography,
    colors: parsed.colors,
    borderRadius: parsed.borderRadius,
    display: parsed.display,
    position: parsed.position,
  };
  return `${JSON.stringify(tokens, null, 2)}\n`;
}

export function buildDesignMarkdown(snapshot: unknown, analysis?: SpacingScaleAnalysis | null): string {
  const parsed = sanitizeDesignSnapshot(snapshot);
  if (!parsed) return '';
  const lines = [
    `# Design Inspector — <${parsed.tag.toLowerCase()}> ${parsed.selector}`,
    '',
    `- Tamaño: ${formatPx(parsed.rect.width)} × ${formatPx(parsed.rect.height)} en (${parsed.rect.x}, ${parsed.rect.y})`,
    `- Margin: ${formatPx(parsed.margin.top)} ${formatPx(parsed.margin.right)} ${formatPx(parsed.margin.bottom)} ${formatPx(parsed.margin.left)}`,
    `- Padding: ${formatPx(parsed.padding.top)} ${formatPx(parsed.padding.right)} ${formatPx(parsed.padding.bottom)} ${formatPx(parsed.padding.left)}`,
    `- Tipografía: ${parsed.typography.families.join(', ') || '—'}${parsed.typography.fontSizePx !== null ? ` · ${formatPx(parsed.typography.fontSizePx)}` : ''}${parsed.typography.fontWeight ? ` · ${parsed.typography.fontWeight}` : ''}`,
  ];
  if (parsed.colors.length) {
    lines.push(`- Colores: ${parsed.colors.map((entry) => `${entry.label}=${entry.value}`).join(', ')}`);
  }
  if (analysis) {
    lines.push(`- Retícula: ${analysis.base ? `base ${analysis.base}pt (${analysis.total - analysis.offGridCount}/${analysis.total})` : `sin retícula 4/8pt (${analysis.offGridCount}/${analysis.total} fuera)`}`);
  }
  return `${lines.join('\n')}\n`;
}
