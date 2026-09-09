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
  'chrome-devtools',
  'edge',
  'edge-search',
  'brave',
  'brave-search',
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
  'wyciwyg',
  'reader',
]);

export function isProtectedPageUrl(url: unknown): boolean {
  if (typeof url !== 'string') return true;
  const trimmed = url.trim();
  if (!trimmed) return true;
  const match = /^[a-z0-9+.-]+:/i.exec(trimmed);
  if (!match) return false;
  return BLOCKED_SCHEMES.has(match[0].slice(0, -1).toLowerCase());
}

const STORE_LISTING_HOSTS = new Set(['chromewebstore.google.com', 'addons.mozilla.org']);

export function isStoreListingUrl(url: unknown): boolean {
  if (typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.toLowerCase();
    if (!STORE_LISTING_HOSTS.has(host)) return false;
    if (host === 'addons.mozilla.org') return /^\/(?:[a-z-]+(?:-[a-z-]+)*\/)?firefox\/addon\//i.test(parsed.pathname);
    return true;
  } catch {
    return false;
  }
}

export type InjectionErrorCode =
  | 'store-listing'
  | 'missing-host-permission'
  | 'cannot-access'
  | 'opaque-origin'
  | 'protected-page'
  | 'unknown';

export interface InjectionErrorExplanation {
  code: InjectionErrorCode;
  es: string;
  en: string;
}

export function explainInjectionError(error: unknown): InjectionErrorExplanation {
  const message = error instanceof Error
    ? error.message
    : typeof error === 'string'
      ? error
      : error && typeof error === 'object' && typeof (error as { message?: unknown }).message === 'string'
        ? (error as { message: string }).message
        : String(error ?? '');
  const lowered = message.toLowerCase();
  if (/chromewebstore|addons\.mozilla|web store|tienda web/i.test(message)) {
    return {
      code: 'store-listing',
      es: 'Las páginas de la Chrome Web Store y de AMO bloquean la inyección por política del navegador. Abre el sitio del desarrollador para auditarlo.',
      en: 'Chrome Web Store and AMO pages block injection by browser policy. Open the developer site to audit it.',
    };
  }
  if (/missing host permission/i.test(message)) {
    return {
      code: 'missing-host-permission',
      es: 'Falta el permiso de host para esta página. Recarga la pestaña y acepta los permisos de la extensión.',
      en: 'Missing host permission for this page. Reload the tab and accept the extension permissions.',
    };
  }
  if (/cannot access|no se puede acceder|cannot access contents/i.test(message)) {
    return {
      code: 'cannot-access',
      es: 'El navegador bloqueó el acceso a esta página (protegida o con CSP restrictiva). Prueba con una URL http(s) normal.',
      en: 'The browser blocked access to this page (protected or restrictive CSP). Try a regular http(s) URL.',
    };
  }
  if (/opaque|opaco|scripting|permiso/i.test(message)) {
    return {
      code: 'opaque-origin',
      es: 'No se pudo inyectar en la pestaña (origen opaco o sin permiso de scripting). Recarga la página e inténtalo de nuevo.',
      en: 'Could not inject into the tab (opaque origin or missing scripting permission). Reload the page and try again.',
    };
  }
  if (/protect|proteg/i.test(message)) {
    return {
      code: 'protected-page',
      es: 'Esta página está protegida por el navegador y no puede auditarse.',
      en: 'This page is protected by the browser and cannot be audited.',
    };
  }
  return {
    code: 'unknown',
    es: message || 'No fue posible acceder a la pestaña activa.',
    en: message || 'Could not access the active tab.',
  };
}
