// Esquemas de páginas internas del navegador o pseudo-URLs donde
// chrome.scripting / la inyección de contenido no está permitida.
// Se compara solo el esquema (case-insensitive, tras trim) para no bloquear
// URLs web válidas que contengan esos nombres en el host o la ruta
// (p. ej. https://chrome.example.com/ o https://example.com/view-source).
const BLOCKED_SCHEMES = new Set([
  'chrome',
  'chrome-extension',
  'chrome-search',
  'chrome-native',
  'chrome-untrusted',
  'edge',
  'edge-search',
  'brave',
  'opera',
  'arc',
  'vivaldi',
  'about',
  'moz-extension',
  'moz-safe-about',
  'safari-web-extension',
  'devtools',
  'view-source',
  'data',
  'blob',
  'filesystem',
  'javascript',
  'resource',
  'jar',
  'file',
]);

export function isProtectedPageUrl(url: unknown): boolean {
  if (typeof url !== 'string') return true;
  const trimmed = url.trim();
  if (!trimmed) return true;
  const match = /^[a-z0-9+.-]+:/i.exec(trimmed);
  if (!match) return false;
  return BLOCKED_SCHEMES.has(match[0].slice(0, -1).toLowerCase());
}
