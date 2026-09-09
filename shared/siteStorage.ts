export const MASKED_STORAGE_VALUE = '•••••• (valor sensible oculto)';

export const MAX_STORAGE_ENTRIES = 500;
export const MAX_STORAGE_KEY_CHARS = 256;
export const MAX_STORAGE_VALUE_CHARS = 4096;
export const MAX_DISPLAY_CHARS = 500;
export const MAX_FILTER_QUERY_CHARS = 120;
export const MAX_SITE_COOKIES = 1000;

export interface StorageEntry {
  key: string;
  value: string;
  size: number;
  masked: boolean;
}

export interface SiteCookie {
  name: string;
  domain: string;
  path: string;
  secure: boolean;
  httpOnly: boolean;
  sameSite: string;
  session: boolean;
  expirationDate?: number;
  storeId?: string;
}

export interface SiteStorageSummary {
  count: number;
  bytes: number;
  masked: number;
  truncatedFrom?: number;
}

export interface CacheCensusEntry {
  name: string;
  count: number | null;
}

export interface StorageCensus {
  idbNames: string[];
  caches: CacheCensusEntry[];
}

const SENSITIVE_KEY_PATTERN =
  /(token|secret|password|passwd|pwd|passport|session|auth|credential|api[-_ ]?key|private[-_ ]?key|client[-_ ]?secret|access[-_ ]?key|refresh[-_ ]?token|bearer|cookie|ssn|card|cvv|jwt|(?<![a-z])pass(word|wd|phrase)?(?![a-z]))/i;
const JWT_PATTERN = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;

export function isSensitiveStorageKey(key: unknown): boolean {
  return typeof key === 'string' && key.length > 0 && SENSITIVE_KEY_PATTERN.test(key);
}

function byteLength(value: string): number {
  try {
    return new TextEncoder().encode(value).byteLength;
  } catch {
    return value.length;
  }
}

function toDisplayString(value: unknown): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean' || typeof value === 'bigint') return String(value);
  if (value === null || value === undefined) return '';
  try {
    const json = JSON.stringify(value);
    return typeof json === 'string' ? json : String(value);
  } catch {
    return '[no serializable]';
  }
}

export function truncateDisplay(value: string, max = MAX_DISPLAY_CHARS): string {
  if (typeof value !== 'string') return '';
  const limit = Number.isInteger(max) && max >= 0 ? max : MAX_DISPLAY_CHARS;
  if (value.length <= limit) return value;
  if (limit === 0) return '…';
  return `${value.slice(0, limit)}…`;
}

export function maskStorageValue(key: unknown, value: unknown): { value: string; masked: boolean } {
  const raw = toDisplayString(value);
  const text = raw.length > MAX_STORAGE_VALUE_CHARS ? `${raw.slice(0, MAX_STORAGE_VALUE_CHARS)}…` : raw;
  if (typeof key === 'string' && SENSITIVE_KEY_PATTERN.test(key)) {
    return { value: MASKED_STORAGE_VALUE, masked: true };
  }
  if (JWT_PATTERN.test(text)) return { value: MASKED_STORAGE_VALUE, masked: true };
  return { value: text, masked: false };
}

function sanitizeKey(key: string): string {
  const trimmed = key.trim();
  if (!trimmed) return '';
  return trimmed.length > MAX_STORAGE_KEY_CHARS ? trimmed.slice(0, MAX_STORAGE_KEY_CHARS) : trimmed;
}

export interface StorageEntriesResult {
  entries: StorageEntry[];
  truncated: boolean;
  totalSeen: number;
}

export function toStorageEntries(input: unknown): StorageEntriesResult {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return { entries: [], truncated: false, totalSeen: 0 };
  const allPairs = Object.entries(input as Record<string, unknown>);
  const totalSeen = allPairs.length;
  const pairs = allPairs.slice(0, MAX_STORAGE_ENTRIES);
  const entries: StorageEntry[] = [];
  for (const [rawKey, rawValue] of pairs) {
    const key = sanitizeKey(rawKey);
    if (!key) continue;
    const raw = toDisplayString(rawValue);
    const { value, masked } = maskStorageValue(rawKey, rawValue);
    entries.push({ key, value, size: byteLength(raw), masked });
  }
  return { entries, truncated: totalSeen > MAX_STORAGE_ENTRIES, totalSeen };
}

export function toStorageEntryList(input: unknown): StorageEntry[] {
  return toStorageEntries(input).entries;
}

export function sortStorageEntries(entries: unknown): StorageEntry[] {
  if (!Array.isArray(entries)) return [];
  return [...entries].sort((a, b) => {
    const left = typeof a?.key === 'string' ? a.key : '';
    const right = typeof b?.key === 'string' ? b.key : '';
    if (left < right) return -1;
    if (left > right) return 1;
    return 0;
  });
}

export function filterStorageEntries(entries: unknown, query: unknown): StorageEntry[] {
  if (!Array.isArray(entries)) return [];
  if (typeof query !== 'string') return [...entries];
  const needle = query.trim().slice(0, MAX_FILTER_QUERY_CHARS).toLowerCase();
  if (!needle) return [...entries];
  return entries.filter((entry) => {
    const key = typeof entry?.key === 'string' ? entry.key.toLowerCase() : '';
    const value = typeof entry?.value === 'string' ? entry.value.toLowerCase() : '';
    return key.includes(needle) || value.includes(needle);
  });
}

export function summarizeStorage(entries: unknown, truncatedFrom?: unknown): SiteStorageSummary {
  if (!Array.isArray(entries)) return { count: 0, bytes: 0, masked: 0 };
  let bytes = 0;
  let masked = 0;
  for (const entry of entries) {
    if (!entry || typeof entry !== 'object') continue;
    bytes += typeof (entry as { size?: unknown }).size === 'number' && Number.isFinite((entry as { size: number }).size) && (entry as { size: number }).size > 0 ? (entry as { size: number }).size : 0;
    if ((entry as { masked?: unknown }).masked) masked += 1;
  }
  const summary: SiteStorageSummary = { count: entries.length, bytes, masked };
  if (typeof truncatedFrom === 'number' && Number.isFinite(truncatedFrom) && truncatedFrom > entries.length) {
    summary.truncatedFrom = Math.floor(truncatedFrom);
  }
  return summary;
}

const MAX_CENSUS_NAMES = 50;
const MAX_CENSUS_NAME_CHARS = 256;

export function sanitizeIdbNames(input: unknown): string[] {
  if (!Array.isArray(input)) return [];
  const result: string[] = [];
  const seen = new Set<string>();
  for (const entry of input.slice(0, MAX_CENSUS_NAMES)) {
    if (typeof entry !== 'string') continue;
    const name = entry.trim().slice(0, MAX_CENSUS_NAME_CHARS);
    if (!name || seen.has(name)) continue;
    seen.add(name);
    result.push(name);
  }
  return result;
}

export function sanitizeCacheCensus(input: unknown): CacheCensusEntry[] {
  if (!Array.isArray(input)) return [];
  const result: CacheCensusEntry[] = [];
  const seen = new Set<string>();
  for (const entry of input.slice(0, MAX_CENSUS_NAMES)) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
    const candidate = entry as Record<string, unknown>;
    if (typeof candidate.name !== 'string') continue;
    const name = candidate.name.trim().slice(0, MAX_CENSUS_NAME_CHARS);
    if (!name || seen.has(name)) continue;
    seen.add(name);
    const count = typeof candidate.count === 'number' && Number.isFinite(candidate.count) && candidate.count >= 0
      ? Math.floor(candidate.count)
      : null;
    result.push({ name, count });
  }
  return result;
}

export function sanitizeStorageCensus(input: unknown): StorageCensus {
  const fallback: StorageCensus = { idbNames: [], caches: [] };
  if (!input || typeof input !== 'object' || Array.isArray(input)) return fallback;
  const candidate = input as Record<string, unknown>;
  return {
    idbNames: sanitizeIdbNames(candidate.idbNames),
    caches: sanitizeCacheCensus(candidate.caches),
  };
}

function toFiniteNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

export function sanitizeSiteCookies(input: unknown): SiteCookie[] {
  if (!Array.isArray(input)) return [];
  const cookies: SiteCookie[] = [];
  for (const item of input.slice(0, MAX_SITE_COOKIES)) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const candidate = item as Record<string, unknown>;
    const name = typeof candidate.name === 'string' ? candidate.name.trim().slice(0, MAX_STORAGE_KEY_CHARS) : '';
    if (!name) continue;
    const domain = typeof candidate.domain === 'string' && candidate.domain ? candidate.domain.slice(0, MAX_STORAGE_KEY_CHARS) : '';
    const path = typeof candidate.path === 'string' && candidate.path ? candidate.path.slice(0, MAX_STORAGE_KEY_CHARS) : '/';
    cookies.push({
      name,
      domain,
      path,
      secure: candidate.secure === true,
      httpOnly: candidate.httpOnly === true,
      sameSite: typeof candidate.sameSite === 'string' ? candidate.sameSite.slice(0, 32) : '',
      session: candidate.session === true,
      ...(toFiniteNumber(candidate.expirationDate) !== undefined ? { expirationDate: candidate.expirationDate as number } : {}),
      ...(typeof candidate.storeId === 'string' && candidate.storeId ? { storeId: candidate.storeId.slice(0, 128) } : {}),
    });
  }
  return cookies;
}

export function sortSiteCookies(cookies: unknown): SiteCookie[] {
  if (!Array.isArray(cookies)) return [];
  return [...cookies].sort((a, b) => {
    const byName = (a?.name ?? '') < (b?.name ?? '') ? -1 : (a?.name ?? '') > (b?.name ?? '') ? 1 : 0;
    if (byName !== 0) return byName;
    return (a?.domain ?? '') < (b?.domain ?? '') ? -1 : (a?.domain ?? '') > (b?.domain ?? '') ? 1 : 0;
  });
}

export function filterSiteCookies(cookies: unknown, query: unknown): SiteCookie[] {
  if (!Array.isArray(cookies)) return [];
  if (typeof query !== 'string') return [...cookies];
  const needle = query.trim().slice(0, MAX_FILTER_QUERY_CHARS).toLowerCase();
  if (!needle) return [...cookies];
  return cookies.filter((cookie) => {
    const name = typeof cookie?.name === 'string' ? cookie.name.toLowerCase() : '';
    const domain = typeof cookie?.domain === 'string' ? cookie.domain.toLowerCase() : '';
    return name.includes(needle) || domain.includes(needle);
  });
}

export function getSiteOrigin(pageUrl: unknown): string {
  if (typeof pageUrl !== 'string' || !pageUrl.trim()) return '';
  try {
    return new URL(pageUrl).origin;
  } catch {
    return '';
  }
}

export function buildCookieRemovalUrl(cookie: Pick<SiteCookie, 'domain' | 'path' | 'secure'>, pageUrl: unknown): string {
  const fallback = typeof pageUrl === 'string' && pageUrl ? pageUrl : 'https://localhost/';
  const domain = typeof cookie?.domain === 'string' ? cookie.domain.replace(/^\./, '') : '';
  const path = typeof cookie?.path === 'string' && cookie.path.startsWith('/') ? cookie.path : '/';
  if (!domain) return fallback;
  const scheme = cookie?.secure === true ? 'https' : 'http';
  return `${scheme}://${domain}${path}`;
}

export function buildSiteStorageExport(input: {
  origin: unknown;
  url: unknown;
  cookies: SiteCookie[];
  local: StorageEntry[];
  session: StorageEntry[];
}): string {
  try {
    const payload = {
      origin: typeof input?.origin === 'string' ? input.origin : '',
      url: typeof input?.url === 'string' ? input.url : '',
      exportedAt: new Date().toISOString(),
      cookies: Array.isArray(input?.cookies) ? input.cookies.slice(0, MAX_SITE_COOKIES) : [],
      localStorage: Array.isArray(input?.local) ? input.local.slice(0, MAX_STORAGE_ENTRIES) : [],
      sessionStorage: Array.isArray(input?.session) ? input.session.slice(0, MAX_STORAGE_ENTRIES) : [],
    };
    return JSON.stringify(payload, null, 2);
  } catch {
    return '{}';
  }
}
