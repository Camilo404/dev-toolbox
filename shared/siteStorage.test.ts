import { describe, expect, it } from 'vitest';
import {
  buildCookieRemovalUrl,
  buildSiteStorageExport,
  filterSiteCookies,
  filterStorageEntries,
  getSiteOrigin,
  isSensitiveStorageKey,
  maskStorageValue,
  sanitizeSiteCookies,
  sortSiteCookies,
  sortStorageEntries,
  summarizeStorage,
  toStorageEntries,
  truncateDisplay,
} from './siteStorage';

describe('isSensitiveStorageKey', () => {
  it('detecta claves sensibles sin importar mayusculas', () => {
    expect(isSensitiveStorageKey('authToken')).toBe(true);
    expect(isSensitiveStorageKey('SESSION_id')).toBe(true);
    expect(isSensitiveStorageKey('api_key')).toBe(true);
    expect(isSensitiveStorageKey('theme')).toBe(false);
  });

  it('trata entradas no-string como no sensibles (fail-closed en el llamador)', () => {
    expect(isSensitiveStorageKey(null)).toBe(false);
    expect(isSensitiveStorageKey(42)).toBe(false);
    expect(isSensitiveStorageKey('')).toBe(false);
  });
});

describe('maskStorageValue', () => {
  it('oculta valores con clave sensible aunque el valor sea inocuo', () => {
    expect(maskStorageValue('password', 'hola')).toEqual({ value: '•••••• (valor sensible oculto)', masked: true });
  });

  it('oculta valores con forma de JWT aunque la clave sea inocua', () => {
    expect(maskStorageValue('theme', 'aaa.bbb.ccc').masked).toBe(true);
  });

  it('conserva valores normales y recorta valores gigantes', () => {
    expect(maskStorageValue('theme', 'dark')).toEqual({ value: 'dark', masked: false });
    const masked = maskStorageValue('data', 'x'.repeat(9000));
    expect(masked.masked).toBe(false);
    expect(masked.value.endsWith('…')).toBe(true);
    expect(masked.value.length).toBeLessThanOrEqual(4097);
  });

  it('serializa valores no-string sin lanzar', () => {
    expect(maskStorageValue('n', 42).value).toBe('42');
    expect(maskStorageValue('b', null).value).toBe('');
    expect(() => maskStorageValue('o', { a: 1 })).not.toThrow();
  });
});

describe('toStorageEntries', () => {
  it('devuelve [] ante entradas rotas', () => {
    expect(toStorageEntries(null)).toEqual([]);
    expect(toStorageEntries('x')).toEqual([]);
    expect(toStorageEntries([['a', 'b']])).toEqual([]);
  });

  it('omite claves vacias y calcula tamanos', () => {
    const entries = toStorageEntries({ theme: 'dark', '   ': 'x', token: 'abc' });
    expect(entries.map((entry) => entry.key)).toEqual(['theme', 'token']);
    expect(entries[1]!.masked).toBe(true);
    expect(entries[0]!.size).toBeGreaterThan(0);
  });

  it('limita el numero de entradas para no agotar memoria', () => {
    const big: Record<string, string> = {};
    for (let i = 0; i < 600; i++) big[`k${i}`] = 'v';
    expect(toStorageEntries(big)).toHaveLength(500);
  });
});

describe('sort/filter/summarize storage', () => {
  const entries = toStorageEntries({ zeta: '1', alpha: '2', medio: '3' });

  it('ordena sin mutar el arreglo original', () => {
    const sorted = sortStorageEntries(entries);
    expect(sorted.map((entry) => entry.key)).toEqual(['alpha', 'medio', 'zeta']);
    expect(entries[0]!.key).toBe('zeta');
    expect(sortStorageEntries(null)).toEqual([]);
  });

  it('filtra por clave o valor sin importar mayusculas', () => {
    expect(filterStorageEntries(entries, 'ALP').map((e) => e.key)).toEqual(['alpha']);
    expect(filterStorageEntries(entries, '  ').length).toBe(3);
    expect(filterStorageEntries(entries, null).length).toBe(3);
    expect(filterStorageEntries(null as never, 'a')).toEqual([]);
  });

  it('resume conteo, bytes y enmascarados', () => {
    expect(summarizeStorage(entries)).toEqual({ count: 3, bytes: expect.any(Number), masked: 0 });
    expect(summarizeStorage(null).count).toBe(0);
    const withSecret = toStorageEntries({ apiKey: 'x', ok: 'y' });
    expect(summarizeStorage(withSecret).masked).toBe(1);
  });

  it('truncateDisplay nunca lanza y respeta el limite', () => {
    expect(truncateDisplay('abcdef', 3)).toBe('abc…');
    expect(truncateDisplay('abc', 10)).toBe('abc');
    expect(truncateDisplay(null as never)).toBe('');
  });
});

describe('cookies del sitio', () => {
  it('sanea cookies rotas y descarta nombres vacios', () => {
    const cookies = sanitizeSiteCookies([
      { name: ' sid ', domain: 'example.com', secure: true, httpOnly: false, sameSite: 'lax', session: true },
      { name: '', domain: 'x' },
      null,
      { name: 'a', expirationDate: Number.NaN },
    ]);
    expect(cookies).toHaveLength(2);
    expect(cookies[0]).toMatchObject({ name: 'sid', domain: 'example.com', path: '/', secure: true, session: true });
    expect(cookies[1]!.expirationDate).toBeUndefined();
    expect(sanitizeSiteCookies('no-array')).toEqual([]);
  });

  it('ordena por nombre y filtra por nombre o dominio', () => {
    const cookies = sanitizeSiteCookies([
      { name: 'z', domain: 'b.com' },
      { name: 'a', domain: 'c.com' },
    ]);
    expect(sortSiteCookies(cookies).map((c) => c.name)).toEqual(['a', 'z']);
    expect(cookies[0]!.name).toBe('z');
    expect(filterSiteCookies(cookies, 'B.COM').map((c) => c.name)).toEqual(['z']);
    expect(filterSiteCookies(cookies, '').length).toBe(2);
  });
});

describe('origen y exportacion', () => {
  it('getSiteOrigin falla cerrado ante URLs rotas', () => {
    expect(getSiteOrigin('https://example.com/p?q=1')).toBe('https://example.com');
    expect(getSiteOrigin('no-url')).toBe('');
    expect(getSiteOrigin(null)).toBe('');
  });

  it('buildCookieRemovalUrl normaliza dominio y esquema', () => {
    expect(buildCookieRemovalUrl({ domain: '.example.com', path: '/app', secure: true }, 'http://example.com/')).toBe(
      'https://example.com/app',
    );
    expect(buildCookieRemovalUrl({ domain: 'example.com', path: 'rota', secure: false }, 'https://example.com/')).toBe(
      'http://example.com/',
    );
    expect(buildCookieRemovalUrl({ domain: '', path: '/', secure: false }, 'https://fallback.test/x')).toBe(
      'https://fallback.test/x',
    );
  });

  it('buildSiteStorageExport nunca lanza y produce JSON valido', () => {
    const json = buildSiteStorageExport({
      origin: 'https://example.com',
      url: 'https://example.com/',
      cookies: sanitizeSiteCookies([{ name: 'a' }]),
      local: toStorageEntries({ k: 'v' }),
      session: [],
    });
    expect(() => JSON.parse(json)).not.toThrow();
    expect(JSON.parse(json).origin).toBe('https://example.com');
    expect(JSON.parse(buildSiteStorageExport(null as never)).origin).toBe('');
    const circular: { self?: unknown } = {};
    circular.self = circular;
    expect(buildSiteStorageExport({ origin: 'x', url: 'y', cookies: [], local: [], session: [circular] as never })).toBe('{}');
  });
});
