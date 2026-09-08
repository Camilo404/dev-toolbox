// Vista previa social y SEO: lógica pura y testeable (sin APIs de navegador).
// Todo el acceso al DOM vive en `SeoTool.tsx`; aquí solo hay
// saneamiento, medición de longitudes, detección de faltantes, resolución
// de previews con fallbacks y construcción del export JSON (nunca lanza).

export interface SocialPreviewData {
  url: string;
  title: string;
  description: string;
  canonical: string;
  canonicalCount: number;
  openGraph: Record<string, string>;
  twitter: Record<string, string>;
}

export type LengthStatus = 'missing' | 'short' | 'ok' | 'long';

export interface LengthCheck {
  length: number;
  min: number;
  max: number;
  status: LengthStatus;
}

export type SocialCheckStatus = 'passed' | 'warning' | 'error';

export interface SocialCheck {
  id: string;
  label: string;
  status: SocialCheckStatus;
  detail: string;
  recommendation: string;
}

export interface SocialPreviews {
  google: { title: string; url: string; description: string };
  facebook: { title: string; description: string; image: string; url: string };
  twitter: { card: string; title: string; description: string; image: string; url: string };
}

// Longitudes recomendadas (caracteres). El title corto (<30) desaprovecha la
// SERP; por encima de 60 Google trunca. La description rinde entre 120-160.
export const TITLE_MIN_CHARS = 30;
export const TITLE_MAX_CHARS = 60;
export const DESCRIPTION_MIN_CHARS = 120;
export const DESCRIPTION_MAX_CHARS = 160;

export const REQUIRED_OPEN_GRAPH = ['og:title', 'og:description', 'og:image', 'og:url'] as const;
export const REQUIRED_TWITTER = ['twitter:card', 'twitter:title', 'twitter:description', 'twitter:image'] as const;
export const VALID_TWITTER_CARDS = ['summary', 'summary_large_image', 'app', 'player'] as const;

const MAX_TEXT_CHARS = 2000;
const MAX_URL_CHARS = 2048;
const MAX_META_ENTRIES = 100;
const MAX_META_VALUE_CHARS = 2000;

function toTrimmedText(value: unknown, limit: number): string {
  if (typeof value !== 'string') return '';
  const trimmed = value.trim();
  if (!trimmed) return '';
  const safeLimit = Number.isInteger(limit) && limit > 0 ? Math.min(limit, 10000) : MAX_TEXT_CHARS;
  return trimmed.length > safeLimit ? trimmed.slice(0, safeLimit) : trimmed;
}

function toCanonicalCount(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 0;
  if (value <= 0) return 0;
  if (value >= MAX_META_ENTRIES) return MAX_META_ENTRIES;
  return Math.floor(value);
}

export function normalizeMetaMap(input: unknown): Record<string, string> {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return {};
  const out: Record<string, string> = {};
  const entries = Object.entries(input as Record<string, unknown>).slice(0, MAX_META_ENTRIES);
  for (const [rawKey, rawValue] of entries) {
    if (typeof rawKey !== 'string') continue;
    const key = rawKey.trim().toLowerCase();
    if (!key) continue;
    if (typeof rawValue !== 'string') continue;
    const value = rawValue.trim();
    if (!value) {
      if (!(key in out)) out[key] = '';
      continue;
    }
    out[key] = value.length > MAX_META_VALUE_CHARS ? value.slice(0, MAX_META_VALUE_CHARS) : value;
    if (Object.keys(out).length >= MAX_META_ENTRIES) break;
  }
  return out;
}

export function sanitizeSocialPreview(input: unknown): SocialPreviewData {
  const fallback: SocialPreviewData = {
    url: '',
    title: '',
    description: '',
    canonical: '',
    canonicalCount: 0,
    openGraph: {},
    twitter: {},
  };
  if (!input || typeof input !== 'object' || Array.isArray(input)) return fallback;
  try {
    const candidate = input as Record<string, unknown>;
    return {
      url: toTrimmedText(candidate.url, MAX_URL_CHARS),
      title: toTrimmedText(candidate.title, MAX_TEXT_CHARS),
      description: toTrimmedText(candidate.description, MAX_TEXT_CHARS),
      canonical: toTrimmedText(candidate.canonical, MAX_URL_CHARS),
      canonicalCount: toCanonicalCount(candidate.canonicalCount),
      openGraph: normalizeMetaMap(candidate.openGraph),
      twitter: normalizeMetaMap(candidate.twitter),
    };
  } catch {
    return fallback;
  }
}

export function checkLength(value: unknown, min: unknown, max: unknown): LengthCheck {
  const text = typeof value === 'string' ? value.trim() : '';
  const length = text.length;
  const safeMin = typeof min === 'number' && Number.isFinite(min) && min >= 0 ? Math.floor(min) : 0;
  const safeMax = typeof max === 'number' && Number.isFinite(max) && max >= safeMin ? Math.floor(max) : safeMin;
  if (length === 0) return { length: 0, min: safeMin, max: safeMax, status: 'missing' };
  if (length < safeMin) return { length, min: safeMin, max: safeMax, status: 'short' };
  if (length > safeMax) return { length, min: safeMin, max: safeMax, status: 'long' };
  return { length, min: safeMin, max: safeMax, status: 'ok' };
}

export function analyzeTitleLength(title: unknown): LengthCheck {
  return checkLength(title, TITLE_MIN_CHARS, TITLE_MAX_CHARS);
}

export function analyzeDescriptionLength(description: unknown): LengthCheck {
  return checkLength(description, DESCRIPTION_MIN_CHARS, DESCRIPTION_MAX_CHARS);
}

export function findMissingKeys(actual: unknown, required: readonly string[]): string[] {
  if (!Array.isArray(required)) return [];
  const map = normalizeMetaMap(actual);
  return required.filter((key) => typeof key === 'string' && !map[key]?.trim());
}

export function findMissingOpenGraph(data: unknown): string[] {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return [...REQUIRED_OPEN_GRAPH];
  try {
    return findMissingKeys((data as SocialPreviewData).openGraph, REQUIRED_OPEN_GRAPH);
  } catch {
    return [...REQUIRED_OPEN_GRAPH];
  }
}

export function findMissingTwitter(data: unknown): string[] {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return [...REQUIRED_TWITTER];
  try {
    return findMissingKeys((data as SocialPreviewData).twitter, REQUIRED_TWITTER);
  } catch {
    return [...REQUIRED_TWITTER];
  }
}

export function isAbsoluteHttpUrl(value: unknown): boolean {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > MAX_URL_CHARS) return false;
  if (!/^https?:\/\//i.test(trimmed)) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function isValidTwitterCard(value: unknown): boolean {
  if (typeof value !== 'string') return false;
  return (VALID_TWITTER_CARDS as readonly string[]).includes(value.trim().toLowerCase());
}

export function truncateText(value: unknown, maxChars: unknown): string {
  if (typeof value !== 'string') return '';
  const text = value.trim();
  if (!text) return '';
  const limit = typeof maxChars === 'number' && Number.isFinite(maxChars) ? Math.floor(maxChars) : 0;
  if (limit <= 0) return '…';
  if (text.length <= limit) return text;
  if (limit === 1) return '…';
  return `${text.slice(0, limit - 1).trimEnd()}…`;
}

function firstNonEmpty(...values: unknown[]): string {
  for (const value of values) {
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return '';
}

export function resolveSocialPreviews(data: unknown): SocialPreviews {
  const safe = sanitizeSocialPreview(data);
  const url = safe.url || safe.canonical || '';
  const facebookUrl = firstNonEmpty(safe.openGraph['og:url'], safe.canonical, safe.url);
  const image = firstNonEmpty(safe.openGraph['og:image']);
  const twitterImage = firstNonEmpty(safe.twitter['twitter:image'], image);
  return {
    google: {
      title: safe.title,
      url,
      description: safe.description,
    },
    facebook: {
      title: firstNonEmpty(safe.openGraph['og:title'], safe.title),
      description: firstNonEmpty(safe.openGraph['og:description'], safe.description),
      image,
      url: facebookUrl,
    },
    twitter: {
      card: toTrimmedText(safe.twitter['twitter:card'], 64),
      title: firstNonEmpty(safe.twitter['twitter:title'], safe.openGraph['og:title'], safe.title),
      description: firstNonEmpty(safe.twitter['twitter:description'], safe.openGraph['og:description'], safe.description),
      image: twitterImage,
      url: facebookUrl,
    },
  };
}

function check(
  id: string,
  label: string,
  status: SocialCheckStatus,
  detail: string,
  recommendation: string,
): SocialCheck {
  return { id, label, status, detail, recommendation };
}

export function analyzeSocialPreview(data: unknown): SocialCheck[] {
  const safe = sanitizeSocialPreview(data);
  const title = checkLength(safe.title, TITLE_MIN_CHARS, TITLE_MAX_CHARS);
  const description = checkLength(safe.description, DESCRIPTION_MIN_CHARS, DESCRIPTION_MAX_CHARS);
  const missingOg = findMissingKeys(safe.openGraph, REQUIRED_OPEN_GRAPH);
  const missingTwitter = findMissingKeys(safe.twitter, REQUIRED_TWITTER);
  const ogImage = safe.openGraph['og:image']?.trim() ?? '';
  const twitterImage = safe.twitter['twitter:image']?.trim() ?? '';
  const twitterCard = safe.twitter['twitter:card']?.trim() ?? '';

  const titleCheck =
    title.status === 'missing'
      ? check('title', 'Título SEO', 'error', 'No se encontró <title>.', `Añade un <title> único de ${TITLE_MIN_CHARS}-${TITLE_MAX_CHARS} caracteres con la palabra clave al inicio.`)
      : title.status === 'ok'
        ? check('title', 'Título SEO', 'passed', `${title.length} caracteres (rango ${TITLE_MIN_CHARS}-${TITLE_MAX_CHARS}).`, 'Mantén este rango para evitar truncados en Google.')
        : check(
            'title',
            'Título SEO',
            'warning',
            `${title.length} caracteres (rango ${TITLE_MIN_CHARS}-${TITLE_MAX_CHARS}): «${truncateText(safe.title, 90)}».`,
            title.status === 'short'
              ? `Alarga el título hasta ${TITLE_MIN_CHARS}-${TITLE_MAX_CHARS} caracteres: incluye beneficio o contexto.`
              : `Acorta el título a ${TITLE_MAX_CHARS} caracteres como máximo y coloca lo importante al principio.`,
          );

  const descriptionCheck =
    description.status === 'missing'
      ? check('description', 'Meta description', 'warning', 'No se encontró meta description; Google generará un fragmento automático.', `Resume la página en ${DESCRIPTION_MIN_CHARS}-${DESCRIPTION_MAX_CHARS} caracteres con palabra clave y beneficio.`)
      : description.status === 'ok'
        ? check('description', 'Meta description', 'passed', `${description.length} caracteres (rango ${DESCRIPTION_MIN_CHARS}-${DESCRIPTION_MAX_CHARS}).`, 'Mantén este rango para controlar el fragmento en la SERP.')
        : check(
            'description',
            'Meta description',
            'warning',
            `${description.length} caracteres (rango ${DESCRIPTION_MIN_CHARS}-${DESCRIPTION_MAX_CHARS}).`,
            description.status === 'short'
              ? `Amplía la description hasta ${DESCRIPTION_MIN_CHARS} caracteres para no desaprovechar la SERP.`
              : `Recorta la description a ${DESCRIPTION_MAX_CHARS} caracteres: Google trunca el resto.`,
          );

  const canonicalCheck = safe.canonicalCount > 1
    ? check('canonical', 'URL canónica', 'error', `Hay ${safe.canonicalCount} etiquetas rel="canonical" en conflicto.`, 'Deja una única canonical absoluta y autorreferente.')
    : !safe.canonical
      ? check('canonical', 'URL canónica', 'warning', 'No se declaró canonical.', 'Declara una canonical absoluta para consolidar duplicados.')
      : !isAbsoluteHttpUrl(safe.canonical)
        ? check('canonical', 'URL canónica', 'warning', `La canónica no es absoluta: ${truncateText(safe.canonical, 120)}.`, 'Usa una URL absoluta https://… en la canonical.')
        : check('canonical', 'URL canónica', 'passed', safe.canonical, 'La canonical es absoluta y única.');

  const openGraphCheck = missingOg.length
    ? check('open-graph', 'Open Graph', 'warning', `Faltan: ${missingOg.join(', ')}.`, 'Declara og:title, og:description, og:image (absoluta ≥1200×630) y og:url.')
    : ogImage && !isAbsoluteHttpUrl(ogImage)
      ? check('open-graph', 'Open Graph', 'warning', `og:image no es una URL absoluta: ${truncateText(ogImage, 120)}.`, 'Usa una URL absoluta https://… para og:image.')
      : check('open-graph', 'Open Graph', 'passed', 'og:title, og:description, og:image y og:url presentes.', 'Verifica que la imagen mida al menos 1200×630 y tenga alt textual cercano.');

  const twitterCheck = missingTwitter.length
    ? check('twitter-card', 'Twitter Card', 'warning', `Faltan: ${missingTwitter.join(', ')}.`, 'Declara twitter:card, twitter:title, twitter:description y twitter:image.')
    : twitterCard && !isValidTwitterCard(twitterCard)
      ? check('twitter-card', 'Twitter Card', 'warning', `twitter:card no válido: ${truncateText(twitterCard, 64)}.`, `Usa uno de: ${VALID_TWITTER_CARDS.join(', ')}.`)
      : check('twitter-card', 'Twitter Card', 'passed', `twitter:card ${twitterCard || 'presente'} con título, descripción e imagen.`, 'Usa summary_large_image para piezas con imagen destacada.');

  const imagesCheck = !ogImage && !twitterImage
    ? check('social-images', 'Imágenes sociales', 'warning', 'Sin og:image ni twitter:image: el enlace se compartirá sin miniatura.', 'Añade una imagen absoluta https://… de al menos 1200×630.')
    : (ogImage && !isAbsoluteHttpUrl(ogImage)) || (twitterImage && !isAbsoluteHttpUrl(twitterImage))
      ? check('social-images', 'Imágenes sociales', 'warning', 'Alguna imagen social no es una URL absoluta https://….', 'Sirve las imágenes sociales con URL absoluta https://… accesible sin login.')
      : check('social-images', 'Imágenes sociales', 'passed', 'Imágenes sociales con URL absoluta.', 'Confirma que la imagen devuelve 200 y pesa menos de ~1 MB.');

  return [titleCheck, descriptionCheck, canonicalCheck, openGraphCheck, twitterCheck, imagesCheck];
}

export function buildSocialPreviewExport(data: unknown): string {
  try {
    const safe = sanitizeSocialPreview(data);
    const payload = {
      url: safe.url,
      title: safe.title,
      titleLength: safe.title.trim().length,
      description: safe.description,
      descriptionLength: safe.description.trim().length,
      canonical: safe.canonical,
      canonicalCount: safe.canonicalCount,
      openGraph: safe.openGraph,
      twitter: safe.twitter,
      missingOpenGraph: findMissingKeys(safe.openGraph, REQUIRED_OPEN_GRAPH),
      missingTwitter: findMissingKeys(safe.twitter, REQUIRED_TWITTER),
      exportedAt: new Date().toISOString(),
    };
    return JSON.stringify(payload, null, 2);
  } catch {
    return '{}';
  }
}

export function buildSocialPreviewFilename(pageUrl: unknown): string {
  try {
    if (typeof pageUrl !== 'string' || !pageUrl.trim()) return 'social-preview.json';
    const host = new URL(pageUrl.trim()).hostname.toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
    return host ? `social-preview-${host}.json` : 'social-preview.json';
  } catch {
    return 'social-preview.json';
  }
}
