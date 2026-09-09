export interface Rgba {
  r: number;
  g: number;
  b: number;
  a: number;
}

export interface Hsla {
  h: number;
  s: number;
  l: number;
  a: number;
}

export type ColorFormat = 'hex' | 'rgb' | 'hsl';

export const COLOR_HISTORY_LIMIT = 50;
export const COLOR_PALETTE_LIMIT = 12;

const HEX_6 = /^#[0-9a-f]{6}$/;
const HEX_8 = /^#[0-9a-f]{8}$/;

function clampChannel(value: number): number {
  if (!Number.isFinite(value)) return 0;
  if (value <= 0) return 0;
  if (value >= 255) return 255;
  return Math.round(value);
}

function clampAlpha(value: number): number {
  if (!Number.isFinite(value)) return 0;
  if (value <= 0) return 0;
  if (value >= 1) return 1;
  return Math.round(value * 1000) / 1000;
}

function clampPercent(value: number): number {
  if (!Number.isFinite(value)) return 0;
  if (value <= 0) return 0;
  if (value >= 100) return 100;
  return value;
}

function wrapHue(value: number): number {
  if (!Number.isFinite(value)) return 0;
  const wrapped = value % 360;
  return wrapped < 0 ? wrapped + 360 : wrapped;
}

export function isRgba(value: unknown): value is Rgba {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.r === 'number' &&
    Number.isInteger(candidate.r) &&
    candidate.r >= 0 &&
    candidate.r <= 255 &&
    typeof candidate.g === 'number' &&
    Number.isInteger(candidate.g) &&
    candidate.g >= 0 &&
    candidate.g <= 255 &&
    typeof candidate.b === 'number' &&
    Number.isInteger(candidate.b) &&
    candidate.b >= 0 &&
    candidate.b <= 255 &&
    typeof candidate.a === 'number' &&
    Number.isFinite(candidate.a) &&
    candidate.a >= 0 &&
    candidate.a <= 1
  );
}

export function normalizeRgba(color: Rgba): Rgba {
  return {
    r: clampChannel(color.r),
    g: clampChannel(color.g),
    b: clampChannel(color.b),
    a: clampAlpha(color.a),
  };
}

export function isOpaque(color: Rgba): boolean {
  return color.a >= 1;
}

const NAMED_COLORS: Record<string, string> = {
  aliceblue: '#f0f8ff',
  antiquewhite: '#faebd7',
  aqua: '#00ffff',
  aquamarine: '#7fffd4',
  azure: '#f0ffff',
  beige: '#f5f5dc',
  bisque: '#ffe4c4',
  black: '#000000',
  blanchedalmond: '#ffebcd',
  blue: '#0000ff',
  blueviolet: '#8a2be2',
  brown: '#a52a2a',
  burlywood: '#deb887',
  cadetblue: '#5f9ea0',
  chartreuse: '#7fff00',
  chocolate: '#d2691e',
  coral: '#ff7f50',
  cornflowerblue: '#6495ed',
  cornsilk: '#fff8dc',
  crimson: '#dc143c',
  cyan: '#00ffff',
  darkblue: '#00008b',
  darkcyan: '#008b8b',
  darkgoldenrod: '#b8860b',
  darkgray: '#a9a9a9',
  darkgreen: '#006400',
  darkgrey: '#a9a9a9',
  darkkhaki: '#bdb76b',
  darkmagenta: '#8b008b',
  darkolivegreen: '#556b2f',
  darkorange: '#ff8c00',
  darkorchid: '#9932cc',
  darkred: '#8b0000',
  darksalmon: '#e9967a',
  darkseagreen: '#8fbc8f',
  darkslateblue: '#483d8b',
  darkslategray: '#2f4f4f',
  darkslategrey: '#2f4f4f',
  darkturquoise: '#00ced1',
  darkviolet: '#9400d3',
  deeppink: '#ff1493',
  deepskyblue: '#00bfff',
  dimgray: '#696969',
  dimgrey: '#696969',
  dodgerblue: '#1e90ff',
  firebrick: '#b22222',
  floralwhite: '#fffaf0',
  forestgreen: '#228b22',
  fuchsia: '#ff00ff',
  gainsboro: '#dcdcdc',
  ghostwhite: '#f8f8ff',
  gold: '#ffd700',
  goldenrod: '#daa520',
  gray: '#808080',
  green: '#008000',
  greenyellow: '#adff2f',
  grey: '#808080',
  honeydew: '#f0fff0',
  hotpink: '#ff69b4',
  indianred: '#cd5c5c',
  indigo: '#4b0082',
  ivory: '#fffff0',
  khaki: '#f0e68c',
  lavender: '#e6e6fa',
  lavenderblush: '#fff0f5',
  lawngreen: '#7cfc00',
  lemonchiffon: '#fffacd',
  lightblue: '#add8e6',
  lightcoral: '#f08080',
  lightcyan: '#e0ffff',
  lightgoldenrodyellow: '#fafad2',
  lightgray: '#d3d3d3',
  lightgreen: '#90ee90',
  lightgrey: '#d3d3d3',
  lightpink: '#ffb6c1',
  lightsalmon: '#ffa07a',
  lightseagreen: '#20b2aa',
  lightskyblue: '#87cefa',
  lightslategray: '#778899',
  lightslategrey: '#778899',
  lightsteelblue: '#b0c4de',
  lightyellow: '#ffffe0',
  lime: '#00ff00',
  limegreen: '#32cd32',
  linen: '#faf0e6',
  magenta: '#ff00ff',
  maroon: '#800000',
  mediumaquamarine: '#66cdaa',
  mediumblue: '#0000cd',
  mediumorchid: '#ba55d3',
  mediumpurple: '#9370db',
  mediumseagreen: '#3cb371',
  mediumslateblue: '#7b68ee',
  mediumspringgreen: '#00fa9a',
  mediumturquoise: '#48d1cc',
  mediumvioletred: '#c71585',
  midnightblue: '#191970',
  mintcream: '#f5fffa',
  mistyrose: '#ffe4e1',
  moccasin: '#ffe4b5',
  navajowhite: '#ffdead',
  navy: '#000080',
  oldlace: '#fdf5e6',
  olive: '#808000',
  olivedrab: '#6b8e23',
  orange: '#ffa500',
  orangered: '#ff4500',
  orchid: '#da70d6',
  palegoldenrod: '#eee8aa',
  palegreen: '#98fb98',
  paleturquoise: '#afeeee',
  palevioletred: '#db7093',
  papayawhip: '#ffefd5',
  peachpuff: '#ffdab9',
  peru: '#cd853f',
  pink: '#ffc0cb',
  plum: '#dda0dd',
  powderblue: '#b0e0e6',
  purple: '#800080',
  rebeccapurple: '#663399',
  red: '#ff0000',
  rosybrown: '#bc8f8f',
  royalblue: '#4169e1',
  saddlebrown: '#8b4513',
  salmon: '#fa8072',
  sandybrown: '#f4a460',
  seagreen: '#2e8b57',
  seashell: '#fff5ee',
  sienna: '#a0522d',
  silver: '#c0c0c0',
  skyblue: '#87ceeb',
  slateblue: '#6a5acd',
  slategray: '#708090',
  slategrey: '#708090',
  snow: '#fffafa',
  springgreen: '#00ff7f',
  steelblue: '#4682b4',
  tan: '#d2b48c',
  teal: '#008080',
  thistle: '#d8bfd8',
  tomato: '#ff6347',
  turquoise: '#40e0d0',
  violet: '#ee82ee',
  wheat: '#f5deb3',
  white: '#ffffff',
  whitesmoke: '#f5f5f5',
  yellow: '#ffff00',
  yellowgreen: '#9acd32',
};

function hexPair(value: number): string {
  return clampChannel(value).toString(16).padStart(2, '0');
}

function parseHexColor(input: string): Rgba | null {
  const hex = input.startsWith('#') ? input.slice(1) : input;
  if (!/^[0-9a-fA-F]+$/.test(hex)) return null;
  if (hex.length === 3 || hex.length === 4) {
    const r = Number.parseInt(hex[0]! + hex[0], 16);
    const g = Number.parseInt(hex[1]! + hex[1], 16);
    const b = Number.parseInt(hex[2]! + hex[2], 16);
    if (hex.length === 3) return { r, g, b, a: 1 };
    const a = Number.parseInt(hex[3]! + hex[3], 16) / 255;
    return { r, g, b, a: clampAlpha(a) };
  }
  if (hex.length === 6 || hex.length === 8) {
    const r = Number.parseInt(hex.slice(0, 2), 16);
    const g = Number.parseInt(hex.slice(2, 4), 16);
    const b = Number.parseInt(hex.slice(4, 6), 16);
    if (!Number.isFinite(r) || !Number.isFinite(g) || !Number.isFinite(b)) return null;
    if (hex.length === 6) return { r, g, b, a: 1 };
    const a = Number.parseInt(hex.slice(6, 8), 16) / 255;
    if (!Number.isFinite(a)) return null;
    return { r, g, b, a: clampAlpha(a) };
  }
  return null;
}

function parseChannel(value: string): number | null {
  const trimmed = value.trim();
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

function parseAlphaValue(value: string): number | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (trimmed.endsWith('%')) {
    const amount = Number(trimmed.slice(0, -1).trim());
    if (!Number.isFinite(amount)) return null;
    return clampAlpha(amount / 100);
  }
  const amount = Number(trimmed);
  if (!Number.isFinite(amount)) return null;
  return clampAlpha(amount);
}

function splitFunctionalParts(inner: string): string[] | null {
  const slashIndex = inner.indexOf('/');
  let main = inner;
  let alpha: string | null = null;
  if (slashIndex >= 0) {
    main = inner.slice(0, slashIndex);
    alpha = inner.slice(slashIndex + 1);
    if (!alpha.trim()) return null;
  }
  const hasComma = main.includes(',');
  if (hasComma) {
    if (alpha !== null) return null;
    const parts = main.split(',').map((part) => part.trim());
    if (parts.some((part) => !part)) return null;
    return parts;
  }
  const parts = main.trim().split(/\s+/).filter((part) => part.length > 0);
  if (alpha !== null) parts.push(alpha.trim());
  return parts;
}

function parseRgbFunctional(input: string): Rgba | null {
  const match = input.match(/^rgba?\(\s*(.+)\s*\)$/i);
  if (!match) return null;
  const parts = splitFunctionalParts(match[1] ?? '');
  if (!parts || (parts.length !== 3 && parts.length !== 4)) return null;
  const r = parseChannel(parts[0] ?? '');
  const g = parseChannel(parts[1] ?? '');
  const b = parseChannel(parts[2] ?? '');
  if (r === null || g === null || b === null) return null;
  if (parts.length === 3) return { r, g, b, a: 1 };
  const a = parseAlphaValue(parts[3] ?? '');
  if (a === null) return null;
  return { r, g, b, a };
}

function parseHue(value: string): number | null {
  const trimmed = value.trim().toLowerCase();
  if (!trimmed) return null;
  let amount: number | null = null;
  const numeric = (text: string): number | null => {
    if (!text || /[^0-9.+-]/.test(text.replace(/^[+-]/, '').replace(/\./g, ''))) return null;
    const parsed = Number(text);
    return Number.isFinite(parsed) ? parsed : null;
  };
  if (trimmed.endsWith('turn')) {
    const raw = numeric(trimmed.slice(0, -4).trim());
    if (raw === null) return null;
    amount = raw * 360;
  } else if (trimmed.endsWith('grad')) {
    const raw = numeric(trimmed.slice(0, -4).trim());
    if (raw === null) return null;
    amount = raw * 0.9;
  } else if (trimmed.endsWith('rad')) {
    const raw = numeric(trimmed.slice(0, -3).trim());
    if (raw === null) return null;
    amount = (raw * 180) / Math.PI;
  } else {
    const withoutDeg = trimmed.endsWith('deg') ? trimmed.slice(0, -3).trim() : trimmed;
    const raw = numeric(withoutDeg);
    if (raw === null) return null;
    amount = raw;
  }
  return wrapHue(amount);
}

function parsePercentChannel(value: string): number | null {
  const trimmed = value.trim();
  if (!trimmed.endsWith('%')) return null;
  const amount = Number(trimmed.slice(0, -1).trim());
  if (!Number.isFinite(amount)) return null;
  return clampPercent(amount);
}

function parseHslFunctional(input: string): Rgba | null {
  const match = input.match(/^hsla?\(\s*(.+)\s*\)$/i);
  if (!match) return null;
  const parts = splitFunctionalParts(match[1] ?? '');
  if (!parts || (parts.length !== 3 && parts.length !== 4)) return null;
  const h = parseHue(parts[0] ?? '');
  const s = parsePercentChannel(parts[1] ?? '');
  const l = parsePercentChannel(parts[2] ?? '');
  if (h === null || s === null || l === null) return null;
  let a = 1;
  if (parts.length === 4) {
    const parsed = parseAlphaValue(parts[3] ?? '');
    if (parsed === null) return null;
    a = parsed;
  }
  return hslaToRgba({ h, s, l, a });
}

export interface GamutMappedColor {
  color: Rgba;
  clipped: boolean;
}

function srgbToLinear(channel: number): number {
  const value = clampChannel(channel) / 255;
  if (value <= 0.04045) return value / 12.92;
  return Math.pow((value + 0.055) / 1.055, 2.4);
}

function linearToSrgbChannel(linear: number): { channel: number; clipped: boolean } {
  const clamped = linear < 0 || linear > 1;
  const value = linear < 0 ? 0 : linear > 1 ? 1 : linear;
  const srgb = value <= 0.0031308 ? value * 12.92 : 1.055 * Math.pow(value, 1 / 2.4) - 0.055;
  return { channel: clampChannel(srgb * 255), clipped: clamped };
}

function linearRgbToOklab(r: number, g: number, b: number): { l: number; a: number; b2: number } {
  const lmsL = 0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b;
  const lmsM = 0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b;
  const lmsS = 0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b;
  const lp = Math.cbrt(Math.max(0, lmsL));
  const mp = Math.cbrt(Math.max(0, lmsM));
  const sp = Math.cbrt(Math.max(0, lmsS));
  return {
    l: 0.2104542553 * lp + 0.793617785 * mp - 0.0040720468 * sp,
    a: 1.9779984951 * lp - 2.428592205 * mp + 0.4505937099 * sp,
    b2: 0.0259040371 * lp + 0.7827717662 * mp - 0.808675766 * sp,
  };
}

function oklabToLinearRgb(l: number, a: number, b: number): { r: number; g: number; b: number } {
  const lp = l + 0.3963377774 * a + 0.2158037573 * b;
  const mp = l - 0.1055613458 * a - 0.0638541728 * b;
  const sp = l - 0.0894841775 * a - 1.291485548 * b;
  const lmsL = lp * lp * lp;
  const lmsM = mp * mp * mp;
  const lmsS = sp * sp * sp;
  return {
    r: 4.0767416621 * lmsL - 3.3077115913 * lmsM + 0.2309699292 * lmsS,
    g: -1.2684380046 * lmsL + 2.6097574011 * lmsM - 0.3413193965 * lmsS,
    b: -0.0041960863 * lmsL - 0.7034186147 * lmsM + 1.707614701 * lmsS,
  };
}

export function oklabToRgba(l: number, a: number, b: number, alpha = 1): GamutMappedColor {
  const safeL = Number.isFinite(l) ? Math.min(Math.max(l, 0), 1) : 0;
  const safeA = Number.isFinite(a) ? a : 0;
  const safeB = Number.isFinite(b) ? b : 0;
  const linear = oklabToLinearRgb(safeL, safeA, safeB);
  const r = linearToSrgbChannel(linear.r);
  const g = linearToSrgbChannel(linear.g);
  const bl = linearToSrgbChannel(linear.b);
  return { color: { r: r.channel, g: g.channel, b: bl.channel, a: clampAlpha(alpha) }, clipped: r.clipped || g.clipped || bl.clipped };
}

export function oklchToRgba(l: number, c: number, h: number, alpha = 1): GamutMappedColor {
  const safeL = Number.isFinite(l) ? l : 0;
  const safeC = Number.isFinite(c) ? Math.max(0, c) : 0;
  const hue = wrapHue(Number.isFinite(h) ? h : 0);
  const rad = (hue * Math.PI) / 180;
  return oklabToRgba(safeL, safeC * Math.cos(rad), safeC * Math.sin(rad), alpha);
}

function labToXyz(l: number, a: number, b: number): { x: number; y: number; z: number } {
  const fy = (l + 16) / 116;
  const fx = fy + a / 500;
  const fz = fy - b / 200;
  const finv = (t: number): number => (t * t * t > 0.008856 ? t * t * t : (t - 16 / 116) / 7.787);
  const yr = l > 8 ? Math.pow(fy, 3) : l / 903.3;
  return { x: 0.95047 * finv(fx), y: yr, z: 1.08883 * finv(fz) };
}

export function labToRgba(l: number, a: number, b: number, alpha = 1): GamutMappedColor {
  const safeL = Number.isFinite(l) ? Math.min(Math.max(l, 0), 100) : 0;
  const safeA = Number.isFinite(a) ? a : 0;
  const safeB = Number.isFinite(b) ? b : 0;
  const xyz = labToXyz(safeL, safeA, safeB);
  const rLin = 3.2404542 * xyz.x - 1.5371385 * xyz.y - 0.4985314 * xyz.z;
  const gLin = -0.969266 * xyz.x + 1.8760108 * xyz.y + 0.041556 * xyz.z;
  const bLin = 0.0556434 * xyz.x - 0.2040259 * xyz.y + 1.0572252 * xyz.z;
  const r = linearToSrgbChannel(rLin);
  const g = linearToSrgbChannel(gLin);
  const bl = linearToSrgbChannel(bLin);
  return { color: { r: r.channel, g: g.channel, b: bl.channel, a: clampAlpha(alpha) }, clipped: r.clipped || g.clipped || bl.clipped };
}

export function rgbaToOklch(color: Rgba): { l: number; c: number; h: number; a: number } {
  const normalized = normalizeRgba(color);
  const lab = linearRgbToOklab(srgbToLinear(normalized.r), srgbToLinear(normalized.g), srgbToLinear(normalized.b));
  const c = Math.sqrt(lab.a * lab.a + lab.b2 * lab.b2);
  let h = (Math.atan2(lab.b2, lab.a) * 180) / Math.PI;
  if (h < 0) h += 360;
  return {
    l: Math.round(lab.l * 10000) / 10000,
    c: Math.round(c * 10000) / 10000,
    h: Math.round(h * 100) / 100,
    a: clampAlpha(normalized.a),
  };
}

export function rgbaToOklchString(color: Rgba): string {
  const oklch = rgbaToOklch(color);
  const body = `${oklcTrim(oklch.l)} ${oklcTrim(oklch.c)} ${oklcTrim(oklch.h)}`;
  if (oklch.a >= 1) return `oklch(${body})`;
  return `oklch(${body} / ${formatAlphaValue(oklch.a)})`;
}

function oklcTrim(value: number): string {
  return String(Math.round(value * 10000) / 10000);
}

function parseOklchComponent(value: string, kind: 'l' | 'c'): number | null {
  const trimmed = value.trim().toLowerCase();
  if (!trimmed) return null;
  if (trimmed.endsWith('%')) {
    const amount = Number(trimmed.slice(0, -1).trim());
    if (!Number.isFinite(amount)) return null;
    if (kind === 'l') return Math.min(Math.max(amount / 100, 0), 1);
    return Math.max(0, amount / 100);
  }
  const amount = Number(trimmed);
  if (!Number.isFinite(amount)) return null;
  if (kind === 'l' && amount > 1) return Math.min(Math.max(amount / 100, 0), 1);
  return amount;
}

function parseLabLightness(value: string): number | null {
  const trimmed = value.trim().toLowerCase();
  if (!trimmed) return null;
  if (trimmed.endsWith('%')) {
    const amount = Number(trimmed.slice(0, -1).trim());
    if (!Number.isFinite(amount)) return null;
    return Math.min(Math.max(amount, 0), 100);
  }
  const amount = Number(trimmed);
  if (!Number.isFinite(amount)) return null;
  if (amount >= 0 && amount <= 1) return amount * 100;
  return Math.min(Math.max(amount, 0), 100);
}

function parseLabAxis(value: string): number | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const cleaned = trimmed.endsWith('%') ? trimmed.slice(0, -1).trim() : trimmed;
  const amount = Number(cleaned);
  if (!Number.isFinite(amount)) return null;
  return amount;
}

function parseOklchFunctional(input: string): Rgba | null {
  const match = input.match(/^oklch\(\s*(.+)\s*\)$/i);
  if (!match) return null;
  const parts = splitFunctionalParts(match[1] ?? '');
  if (!parts || (parts.length !== 3 && parts.length !== 4)) return null;
  const l = parseOklchComponent(parts[0] ?? '', 'l');
  const c = parseOklchComponent(parts[1] ?? '', 'c');
  const h = parseHue(parts[2] ?? '');
  if (l === null || c === null || h === null) return null;
  let a = 1;
  if (parts.length === 4) {
    const parsed = parseAlphaValue(parts[3] ?? '');
    if (parsed === null) return null;
    a = parsed;
  }
  return oklchToRgba(l, c, h, a).color;
}

function parseOklabFunctional(input: string): Rgba | null {
  const match = input.match(/^oklab\(\s*(.+)\s*\)$/i);
  if (!match) return null;
  const parts = splitFunctionalParts(match[1] ?? '');
  if (!parts || (parts.length !== 3 && parts.length !== 4)) return null;
  const l = parseOklchComponent(parts[0] ?? '', 'l');
  const a = parseLabAxis(parts[1] ?? '');
  const b = parseLabAxis(parts[2] ?? '');
  if (l === null || a === null || b === null) return null;
  let alpha = 1;
  if (parts.length === 4) {
    const parsed = parseAlphaValue(parts[3] ?? '');
    if (parsed === null) return null;
    alpha = parsed;
  }
  return oklabToRgba(l, a, b, alpha).color;
}

function parseLabFunctional(input: string): Rgba | null {
  const match = input.match(/^lab\(\s*(.+)\s*\)$/i);
  if (!match) return null;
  const parts = splitFunctionalParts(match[1] ?? '');
  if (!parts || (parts.length !== 3 && parts.length !== 4)) return null;
  const l = parseLabLightness(parts[0] ?? '');
  const a = parseLabAxis(parts[1] ?? '');
  const b = parseLabAxis(parts[2] ?? '');
  if (l === null || a === null || b === null) return null;
  let alpha = 1;
  if (parts.length === 4) {
    const parsed = parseAlphaValue(parts[3] ?? '');
    if (parsed === null) return null;
    alpha = parsed;
  }
  return labToRgba(l, a, b, alpha).color;
}

export function parseColor(input: unknown): Rgba | null {
  if (typeof input !== 'string') return null;
  const trimmed = input.trim();
  if (!trimmed) return null;
  const lower = trimmed.toLowerCase();
  if (lower === 'transparent') return { r: 0, g: 0, b: 0, a: 0 };
  const named = NAMED_COLORS[lower];
  if (named) {
    const parsed = parseHexColor(named);
    if (parsed) return parsed;
  }
  if (/^#?[0-9a-f]{3,4}$/i.test(trimmed) || /^#?[0-9a-f]{6}([0-9a-f]{2})?$/i.test(trimmed)) {
    const fromHex = parseHexColor(trimmed);
    if (fromHex) return fromHex;
  }
  if (/^rgba?\(/i.test(trimmed)) return parseRgbFunctional(trimmed);
  if (/^hsla?\(/i.test(trimmed)) return parseHslFunctional(trimmed);
  if (/^oklch\(/i.test(trimmed)) return parseOklchFunctional(trimmed);
  if (/^oklab\(/i.test(trimmed)) return parseOklabFunctional(trimmed);
  if (/^lab\(/i.test(trimmed)) return parseLabFunctional(trimmed);
  return null;
}

export function rgbaToHex(color: Rgba, options: { alpha?: 'auto' | 'always' | 'never' } = {}): string {
  const mode = options.alpha ?? 'auto';
  const normalized = normalizeRgba(color);
  const base = `#${hexPair(normalized.r)}${hexPair(normalized.g)}${hexPair(normalized.b)}`;
  if (mode === 'never') return base;
  if (mode === 'always') return `${base}${hexPair(normalized.a * 255)}`;
  if (normalized.a >= 1) return base;
  return `${base}${hexPair(normalized.a * 255)}`;
}

function formatAlphaValue(alpha: number): string {
  const clamped = clampAlpha(alpha);
  if (clamped >= 1) return '1';
  if (clamped <= 0) return '0';
  return String(Math.round(clamped * 1000) / 1000);
}

function formatNumber1(value: number): string {
  const rounded = Math.round(value * 10) / 10;
  return String(rounded);
}

export function rgbaToRgbString(color: Rgba): string {
  const normalized = normalizeRgba(color);
  if (normalized.a >= 1) return `rgb(${normalized.r}, ${normalized.g}, ${normalized.b})`;
  return `rgba(${normalized.r}, ${normalized.g}, ${normalized.b}, ${formatAlphaValue(normalized.a)})`;
}

export function rgbaToHsla(color: Rgba): Hsla {
  const r = clampChannel(color.r) / 255;
  const g = clampChannel(color.g) / 255;
  const b = clampChannel(color.b) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  let h = 0;
  let s = 0;
  if (max !== min) {
    const delta = max - min;
    s = l > 0.5 ? delta / (2 - max - min) : delta / (max + min);
    if (max === r) h = ((g - b) / delta + (g < b ? 6 : 0)) * 60;
    else if (max === g) h = ((b - r) / delta + 2) * 60;
    else h = ((r - g) / delta + 4) * 60;
  }
  return {
    h: Math.round(wrapHue(h) * 10) / 10,
    s: Math.round(clampPercent(s * 100) * 10) / 10,
    l: Math.round(clampPercent(l * 100) * 10) / 10,
    a: clampAlpha(color.a),
  };
}

export function hslaToRgba(color: Hsla): Rgba {
  const h = wrapHue(color.h);
  const s = clampPercent(color.s) / 100;
  const l = clampPercent(color.l) / 100;
  const a = clampAlpha(color.a);
  if (s === 0) {
    const channel = clampChannel(l * 255);
    return { r: channel, g: channel, b: channel, a };
  }
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const hueToChannel = (t: number): number => {
    let wrapped = t;
    if (wrapped < 0) wrapped += 1;
    if (wrapped > 1) wrapped -= 1;
    if (wrapped < 1 / 6) return p + (q - p) * 6 * wrapped;
    if (wrapped < 1 / 2) return q;
    if (wrapped < 2 / 3) return p + (q - p) * (2 / 3 - wrapped) * 6;
    return p;
  };
  const hk = h / 360;
  return {
    r: clampChannel(hueToChannel(hk + 1 / 3) * 255),
    g: clampChannel(hueToChannel(hk) * 255),
    b: clampChannel(hueToChannel(hk - 1 / 3) * 255),
    a,
  };
}

export function rgbaToHslString(color: Rgba): string {
  const hsla = rgbaToHsla(color);
  const h = formatNumber1(hsla.h);
  const s = formatNumber1(hsla.s);
  const l = formatNumber1(hsla.l);
  if (hsla.a >= 1) return `hsl(${h}, ${s}%, ${l}%)`;
  return `hsla(${h}, ${s}%, ${l}%, ${formatAlphaValue(hsla.a)})`;
}

export function formatColor(color: Rgba, format: ColorFormat): string {
  if (format === 'rgb') return rgbaToRgbString(color);
  if (format === 'hsl') return rgbaToHslString(color);
  return rgbaToHex(color);
}

// Umbral 0.04045 según la errata vigente de WCAG (antes 0.03928).
function linearizeChannel(channel: number): number {
  const value = clampChannel(channel) / 255;
  if (value <= 0.04045) return value / 12.92;
  return Math.pow((value + 0.055) / 1.055, 2.4);
}

export function relativeLuminance(color: Rgba): number {
  const r = linearizeChannel(color.r);
  const g = linearizeChannel(color.g);
  const b = linearizeChannel(color.b);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

const OPAQUE_WHITE: Rgba = { r: 255, g: 255, b: 255, a: 1 };

export function compositeOver(foreground: Rgba, background: Rgba): Rgba {
  const fg = normalizeRgba(foreground);
  const bg = normalizeRgba(background);
  const alpha = fg.a + bg.a * (1 - fg.a);
  if (alpha <= 0) return { r: 0, g: 0, b: 0, a: 0 };
  const r = (fg.r * fg.a + bg.r * bg.a * (1 - fg.a)) / alpha;
  const g = (fg.g * fg.a + bg.g * bg.a * (1 - fg.a)) / alpha;
  const b = (fg.b * fg.a + bg.b * bg.a * (1 - fg.a)) / alpha;
  return { r: clampChannel(r), g: clampChannel(g), b: clampChannel(b), a: clampAlpha(alpha) };
}

export function flattenToOpaque(foreground: Rgba, background: Rgba): Rgba {
  const merged = compositeOver(foreground, background);
  if (merged.a >= 1) return merged;
  return compositeOver(merged, OPAQUE_WHITE);
}

function opaqueLuminance(color: Rgba): number {
  if (color.a >= 1) return relativeLuminance(color);
  return relativeLuminance(flattenToOpaque(color, OPAQUE_WHITE));
}

export function getContrastRatio(foreground: Rgba, background: Rgba): number {
  const fg = normalizeRgba(foreground);
  const bg = normalizeRgba(background);
  const effectiveFg = fg.a >= 1 ? fg : flattenToOpaque(fg, bg);
  const effectiveBg: Rgba = bg.a >= 1 ? bg : flattenToOpaque(bg, OPAQUE_WHITE);
  const first = fg.a >= 1 ? relativeLuminance(effectiveFg) : opaqueLuminance(effectiveFg);
  const second = relativeLuminance(effectiveBg);
  const lighter = Math.max(first, second);
  const darker = Math.min(first, second);
  return (lighter + 0.05) / (darker + 0.05);
}

export type WcagLevel = 'AA' | 'AAA';
export type WcagSize = 'normal' | 'large';

export function meetsWcagContrast(ratio: number, level: WcagLevel = 'AA', size: WcagSize = 'normal'): boolean {
  if (!Number.isFinite(ratio)) return false;
  if (level === 'AA') return size === 'large' ? ratio >= 3 : ratio >= 4.5;
  return size === 'large' ? ratio >= 4.5 : ratio >= 7;
}

export interface WcagResults {
  ratio: number;
  aaNormal: boolean;
  aaLarge: boolean;
  aaaNormal: boolean;
  aaaLarge: boolean;
}

export function getWcagResults(foreground: Rgba, background: Rgba): WcagResults {
  const ratio = getContrastRatio(foreground, background);
  return {
    ratio: Math.round(ratio * 100) / 100,
    aaNormal: meetsWcagContrast(ratio, 'AA', 'normal'),
    aaLarge: meetsWcagContrast(ratio, 'AA', 'large'),
    aaaNormal: meetsWcagContrast(ratio, 'AAA', 'normal'),
    aaaLarge: meetsWcagContrast(ratio, 'AAA', 'large'),
  };
}

export function getBestTextColor(background: Rgba): { color: '#000000' | '#ffffff'; ratio: number } {
  const black: Rgba = { r: 0, g: 0, b: 0, a: 1 };
  const white: Rgba = { r: 255, g: 255, b: 255, a: 1 };
  const blackRatio = getContrastRatio(black, background);
  const whiteRatio = getContrastRatio(white, background);
  if (whiteRatio > blackRatio) return { color: '#ffffff', ratio: Math.round(whiteRatio * 100) / 100 };
  return { color: '#000000', ratio: Math.round(blackRatio * 100) / 100 };
}

export function isCanonicalColorHex(value: unknown): value is string {
  return typeof value === 'string' && (HEX_6.test(value) || HEX_8.test(value));
}

export function normalizeColorHex(input: unknown): string | null {
  const parsed = parseColor(input);
  if (!parsed) return null;
  return rgbaToHex(parsed);
}

function toSafeLimit(limit: number, fallback: number): number {
  if (!Number.isInteger(limit) || limit <= 0) return fallback;
  return Math.min(limit, 500);
}

export function sanitizeColorList(input: unknown, limit: number): string[] {
  const safeLimit = toSafeLimit(limit, COLOR_HISTORY_LIMIT);
  if (!Array.isArray(input)) return [];
  const result: string[] = [];
  const seen = new Set<string>();
  for (const entry of input) {
    const normalized = normalizeColorHex(entry);
    if (!normalized || seen.has(normalized)) continue;
    seen.add(normalized);
    result.push(normalized);
    if (result.length >= safeLimit) break;
  }
  return result;
}

export function sanitizeColorHistory(input: unknown): string[] {
  return sanitizeColorList(input, COLOR_HISTORY_LIMIT);
}

export function sanitizeColorPalette(input: unknown): string[] {
  return sanitizeColorList(input, COLOR_PALETTE_LIMIT);
}

export function addColorToHistory(history: unknown, color: unknown, limit: number = COLOR_HISTORY_LIMIT): string[] {
  const safeLimit = toSafeLimit(limit, COLOR_HISTORY_LIMIT);
  const current = sanitizeColorList(history, safeLimit);
  const normalized = normalizeColorHex(color);
  if (!normalized) return current;
  return [normalized, ...current.filter((entry) => entry !== normalized)].slice(0, safeLimit);
}

export function addColorToPalette(palette: unknown, color: unknown, limit: number = COLOR_PALETTE_LIMIT): string[] {
  const safeLimit = toSafeLimit(limit, COLOR_PALETTE_LIMIT);
  const current = sanitizeColorList(palette, safeLimit);
  const normalized = normalizeColorHex(color);
  if (!normalized) return current;
  if (current.includes(normalized)) return current;
  if (current.length >= safeLimit) return current;
  return [...current, normalized];
}

export function removeColorFromPalette(palette: unknown, color: unknown): string[] {
  const current = sanitizeColorPalette(palette);
  const normalized = normalizeColorHex(color);
  if (!normalized) return current;
  return current.filter((entry) => entry !== normalized);
}

export function toggleColorInPalette(palette: unknown, color: unknown, limit: number = COLOR_PALETTE_LIMIT): string[] {
  const safeLimit = toSafeLimit(limit, COLOR_PALETTE_LIMIT);
  const current = sanitizeColorList(palette, safeLimit);
  const normalized = normalizeColorHex(color);
  if (!normalized) return current;
  if (current.includes(normalized)) return current.filter((entry) => entry !== normalized);
  if (current.length >= safeLimit) return current;
  return [...current, normalized];
}
