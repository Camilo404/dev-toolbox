export const VALID_TWITTER_CARDS = ['summary', 'summary_large_image', 'app', 'player'] as const;

const MAX_URL_CHARS = 2048;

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

const TRACKING_PARAMS = new Set([
  'utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content', 'utm_id',
  'gclid', 'gbraid', 'wbraid', 'fbclid', 'msclkid', 'ttclid', 'li_fat_id',
  'mc_cid', 'mc_eid', 'igshid', '_ga', '_gl', 'yclid', 'dclid', 'zanpid',
]);

export function stripTrackingParams(url: string): string {
  try {
    const parsed = new URL(url);
    let changed = false;
    for (const key of [...parsed.searchParams.keys()]) {
      if (TRACKING_PARAMS.has(key.toLowerCase())) {
        parsed.searchParams.delete(key);
        changed = true;
      }
    }
    if (changed) return parsed.toString();
    return url;
  } catch {
    return url;
  }
}

export function buildAuditFilename(kind: string, pageUrl: unknown, extension: string): string {
  try {
    if (typeof pageUrl !== 'string' || !pageUrl.trim()) return `${kind}.${extension}`;
    const host = new URL(pageUrl.trim()).hostname.toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
    return host ? `${kind}-${host}.${extension}` : `${kind}.${extension}`;
  } catch {
    return `${kind}.${extension}`;
  }
}
