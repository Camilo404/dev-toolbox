import { normalizeColorHex, parseColor, sanitizeColorPalette } from './color';

export const LOUPE_CELLS = 11;
export const LOUPE_SCALE = 12;

/**
 * Tipos mínimos de la API EyeDropper nativa (Chromium).
 * No requiere permisos de extensión y debe invocarse por gesto de usuario.
 * @see https://developer.mozilla.org/en-US/docs/Web/API/EyeDropper
 */
export interface EyeDropperOpenResult {
  /** Color muestreado en formato `#rrggbb`. */
  sRGBHex: string;
}

export interface EyeDropperInstance {
  open(options?: { signal?: AbortSignal }): Promise<EyeDropperOpenResult>;
}

export interface EyeDropperConstructor {
  new (): EyeDropperInstance;
}

/** Ventana (o global) que puede exponer `EyeDropper` en Chromium. */
export interface EyeDropperWindowLike {
  EyeDropper?: unknown;
}

/**
 * Devuelve el constructor nativo si existe, o null en navegadores
 * sin soporte (p. ej. Firefox). Nunca lanza.
 */
export function getEyeDropperConstructor(source: unknown): EyeDropperConstructor | null {
  if (!source || (typeof source !== 'object' && typeof source !== 'function')) return null;
  const candidate = (source as EyeDropperWindowLike).EyeDropper;
  if (typeof candidate !== 'function') return null;
  return candidate as EyeDropperConstructor;
}

/** Indica si el cuentagotas nativo está disponible en el global dado. */
export function isEyeDropperSupported(source?: unknown): boolean {
  const target = source === undefined ? (globalThis as unknown) : source;
  return getEyeDropperConstructor(target) !== null;
}

/**
 * Normaliza el resultado de `EyeDropper.open()` a hex canónico
 * (`#rrggbb` o `#rrggbbaa`). Devuelve null si no es válido.
 */
export function normalizeEyeDropperResult(result: unknown): string | null {
  if (!result || typeof result !== 'object' || Array.isArray(result)) return null;
  const hex = (result as Partial<EyeDropperOpenResult>).sRGBHex;
  return normalizeColorHex(hex);
}

/**
 * Detecta la cancelación por el usuario (Escape). Debe tratarse como
 * aviso, no como error: el fallback (captura/inspección) sigue disponible.
 */
export function isEyeDropperCancel(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  return (error as { name?: unknown }).name === 'AbortError';
}

export interface PickedComputedColor {
  label: string;
  value: string;
}

export interface ElementPickResult {
  cancelled: boolean;
  selector: string;
  tag: string;
  colors: PickedComputedColor[];
}

export function mapDisplayToImage(displayOffset: number, displaySize: number, naturalSize: number): number {
  if (!Number.isFinite(displayOffset) || !Number.isFinite(displaySize) || !Number.isFinite(naturalSize)) return 0;
  if (displaySize <= 0 || naturalSize <= 0) return 0;
  const ratio = naturalSize / displaySize;
  const mapped = Math.round(displayOffset * ratio);
  const maxIndex = Math.max(0, Math.ceil(naturalSize) - 1);
  if (mapped < 0) return 0;
  if (mapped > maxIndex) return maxIndex;
  return mapped;
}

export interface LoupeSourceRect {
  startX: number;
  startY: number;
  size: number;
}

export interface ContainContentRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Calcula el rectángulo pintado por `object-fit: contain` dentro de la caja
 * del elemento <img>. Sin esto, el mapeo display->imagen ignora las bandas
 * de letterboxing y muestrea el píxel equivocado (desplazado cientos de px).
 * El ratio natural/display ya absorbe el DPR: no se necesita factor aparte.
 */
export function getContainContentRect(
  displayWidth: number,
  displayHeight: number,
  naturalWidth: number,
  naturalHeight: number,
): ContainContentRect {
  if (
    !Number.isFinite(displayWidth) ||
    !Number.isFinite(displayHeight) ||
    !Number.isFinite(naturalWidth) ||
    !Number.isFinite(naturalHeight)
  ) {
    return { x: 0, y: 0, width: 0, height: 0 };
  }
  if (displayWidth <= 0 || displayHeight <= 0 || naturalWidth <= 0 || naturalHeight <= 0) {
    return { x: 0, y: 0, width: 0, height: 0 };
  }
  const scale = Math.min(displayWidth / naturalWidth, displayHeight / naturalHeight);
  if (!Number.isFinite(scale) || scale <= 0) return { x: 0, y: 0, width: 0, height: 0 };
  const width = naturalWidth * scale;
  const height = naturalHeight * scale;
  return { x: (displayWidth - width) / 2, y: (displayHeight - height) / 2, width, height };
}

/**
 * Mapea un punto en coordenadas del elemento <img> (p. ej. clientX - rect.left)
 * al píxel de la imagen natural teniendo en cuenta el letterboxing de
 * `object-fit: contain`. Devuelve null si el punto cae en las bandas vacías.
 */
export function mapContainPointToImage(
  pointX: number,
  pointY: number,
  displayWidth: number,
  displayHeight: number,
  naturalWidth: number,
  naturalHeight: number,
): { x: number; y: number } | null {
  if (!Number.isFinite(pointX) || !Number.isFinite(pointY)) return null;
  const content = getContainContentRect(displayWidth, displayHeight, naturalWidth, naturalHeight);
  if (content.width <= 0 || content.height <= 0) return null;
  const offsetX = pointX - content.x;
  const offsetY = pointY - content.y;
  if (offsetX < 0 || offsetY < 0 || offsetX >= content.width || offsetY >= content.height) return null;
  return {
    x: mapDisplayToImage(offsetX, content.width, naturalWidth),
    y: mapDisplayToImage(offsetY, content.height, naturalHeight),
  };
}

export function getLoupeSourceRect(centerX: number, centerY: number, cells = LOUPE_CELLS): LoupeSourceRect {
  const safeCells = Number.isInteger(cells) && cells > 0 ? Math.min(cells, 51) : LOUPE_CELLS;
  const half = Math.floor(safeCells / 2);
  return { startX: Math.round(centerX) - half, startY: Math.round(centerY) - half, size: safeCells };
}

export function cssVarName(index: number): string {
  const safe = Number.isInteger(index) && index >= 0 ? index : 0;
  return `--color-${safe + 1}`;
}

export function buildPaletteCss(palette: unknown): string {
  const colors = sanitizeColorPalette(palette);
  if (!colors.length) return ':root {\n}\n';
  const lines = colors.map((color, index) => `  ${cssVarName(index)}: ${color};`);
  return `:root {\n${lines.join('\n')}\n}\n`;
}

export function buildPaletteJson(palette: unknown): string {
  return `${JSON.stringify(sanitizeColorPalette(palette), null, 2)}\n`;
}

const PICK_LABEL_LIMIT = 64;

function sanitizeLabel(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim().slice(0, PICK_LABEL_LIMIT);
  return trimmed ? trimmed : null;
}

export function sanitizePickedColors(input: unknown): PickedComputedColor[] {
  if (!Array.isArray(input)) return [];
  const result: PickedComputedColor[] = [];
  const seen = new Set<string>();
  for (const entry of input) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
    const candidate = entry as Record<string, unknown>;
    const label = sanitizeLabel(candidate.label);
    if (!label || typeof candidate.value !== 'string') continue;
    const value = candidate.value.trim();
    if (!value || !parseColor(value)) continue;
    const key = `${label}::${value.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    result.push({ label, value });
    if (result.length >= 12) break;
  }
  return result;
}

export function sanitizeElementPick(input: unknown): ElementPickResult | null {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  const candidate = input as Record<string, unknown>;
  if (typeof candidate.cancelled !== 'boolean') return null;
  if (candidate.cancelled) return { cancelled: true, selector: '', tag: '', colors: [] };
  const selector = typeof candidate.selector === 'string' ? candidate.selector.slice(0, 512) : '';
  const tag = typeof candidate.tag === 'string' ? candidate.tag.slice(0, 64) : '';
  return { cancelled: false, selector, tag, colors: sanitizePickedColors(candidate.colors) };
}
