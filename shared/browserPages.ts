const PROTECTED_URL_PATTERN = /^(chrome|edge|about|moz-extension|chrome-extension):/;

export function isProtectedPageUrl(url: string): boolean {
  return PROTECTED_URL_PATTERN.test(url);
}
