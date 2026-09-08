import { describe, expect, it } from 'vitest';
import {
  analyzeDescriptionLength,
  analyzeSocialPreview,
  analyzeTitleLength,
  buildSocialPreviewExport,
  buildSocialPreviewFilename,
  checkLength,
  findMissingKeys,
  findMissingOpenGraph,
  findMissingTwitter,
  isAbsoluteHttpUrl,
  isValidTwitterCard,
  normalizeMetaMap,
  resolveSocialPreviews,
  sanitizeSocialPreview,
  truncateText,
} from './socialPreview';

const healthy = sanitizeSocialPreview({
  url: 'https://example.com/guia',
  title: 'Guía práctica para mejorar el SEO de tu sitio web',
  description: 'Aprende a revisar el SEO técnico y on-page de tu sitio con recomendaciones prácticas para mejorar su visibilidad en buscadores.',
  canonical: 'https://example.com/guia',
  canonicalCount: 1,
  openGraph: {
    'og:title': 'Guía SEO',
    'og:description': 'Descripción social de la guía con contexto suficiente.',
    'og:image': 'https://example.com/img.jpg',
    'og:url': 'https://example.com/guia',
  },
  twitter: {
    'twitter:card': 'summary_large_image',
    'twitter:title': 'Guía SEO',
    'twitter:description': 'Descripción social de la guía con contexto suficiente.',
    'twitter:image': 'https://example.com/img.jpg',
  },
});

describe('sanitizeSocialPreview', () => {
  it('devuelve vacío ante entradas no objeto (fail-closed, nunca lanza)', () => {
    for (const input of [null, undefined, 42, 'x', [], true]) {
      expect(sanitizeSocialPreview(input)).toEqual({
        url: '',
        title: '',
        description: '',
        canonical: '',
        canonicalCount: 0,
        openGraph: {},
        twitter: {},
      });
    }
  });

  it('recorta, minúsculas en claves e ignora valores no string', () => {
    const data = sanitizeSocialPreview({
      url: '  https://example.com/  ',
      title: '  Hola  ',
      description: '  Desc  ',
      canonical: 'https://example.com/x',
      canonicalCount: 2.9,
      openGraph: { 'OG:Title': '  T  ', 'og:empty': '   ', bad: 42, '': 'x' },
      twitter: { 'Twitter:Card': ' Summary ' },
    });
    expect(data.url).toBe('https://example.com/');
    expect(data.title).toBe('Hola');
    expect(data.canonicalCount).toBe(2);
    expect(data.openGraph['og:title']).toBe('T');
    expect(data.openGraph['og:empty']).toBe('');
    expect(data.twitter['twitter:card']).toBe('Summary');
  });

  it('limita canonicalCount inválido a 0', () => {
    expect(sanitizeSocialPreview({ canonicalCount: NaN }).canonicalCount).toBe(0);
    expect(sanitizeSocialPreview({ canonicalCount: -3 }).canonicalCount).toBe(0);
    expect(sanitizeSocialPreview({ canonicalCount: '2' }).canonicalCount).toBe(0);
  });
});

describe('normalizeMetaMap', () => {
  it('devuelve {} ante no objetos', () => {
    expect(normalizeMetaMap(null)).toEqual({});
    expect(normalizeMetaMap([])).toEqual({});
    expect(normalizeMetaMap('og:title')).toEqual({});
  });
});

describe('checkLength', () => {
  it('clasifica missing/short/ok/long', () => {
    expect(checkLength('', 30, 60).status).toBe('missing');
    expect(checkLength('   ', 30, 60).status).toBe('missing');
    expect(checkLength('x'.repeat(10), 30, 60).status).toBe('short');
    expect(checkLength('x'.repeat(40), 30, 60).status).toBe('ok');
    expect(checkLength('x'.repeat(80), 30, 60).status).toBe('long');
  });

  it('incluye límites en los bordes', () => {
    expect(checkLength('x'.repeat(30), 30, 60).status).toBe('ok');
    expect(checkLength('x'.repeat(60), 30, 60).status).toBe('ok');
  });

  it('analiza título y descripción con rangos recomendados', () => {
    expect(analyzeTitleLength('x'.repeat(45)).status).toBe('ok');
    expect(analyzeTitleLength('').status).toBe('missing');
    expect(analyzeDescriptionLength('x'.repeat(140)).status).toBe('ok');
    expect(analyzeDescriptionLength('corta').status).toBe('short');
  });
});

describe('faltantes', () => {
  it('detecta claves ausentes', () => {
    expect(findMissingKeys({ 'og:title': 'x' }, ['og:title', 'og:image'])).toEqual(['og:image']);
    expect(findMissingKeys({}, ['a'])).toEqual(['a']);
    expect(findMissingKeys(null, ['a'])).toEqual(['a']);
  });

  it('lista faltantes OG y Twitter y trata nulos como todo faltante', () => {
    expect(findMissingOpenGraph(healthy)).toEqual([]);
    expect(findMissingTwitter(healthy)).toEqual([]);
    expect(findMissingOpenGraph(null)).toEqual(['og:title', 'og:description', 'og:image', 'og:url']);
    expect(findMissingTwitter(undefined)).toEqual(['twitter:card', 'twitter:title', 'twitter:description', 'twitter:image']);
    expect(findMissingOpenGraph({ ...healthy, openGraph: {} })).toContain('og:image');
  });
});

describe('urls y cards', () => {
  it('valida URLs absolutas http(s)', () => {
    expect(isAbsoluteHttpUrl('https://example.com/x.jpg')).toBe(true);
    expect(isAbsoluteHttpUrl('http://example.com/')).toBe(true);
    expect(isAbsoluteHttpUrl('HTTPS://EXAMPLE.COM/')).toBe(true);
    expect(isAbsoluteHttpUrl('  https://example.com/  ')).toBe(true);
    for (const bad of ['/relativa.jpg', 'imagen.jpg', 'javascript:void(0)', 'data:image/png;base64,x', '', '   ', null, 42, 'ftp://example.com/x']) {
      expect(isAbsoluteHttpUrl(bad)).toBe(false);
    }
  });

  it('valida twitter:card (insensible a mayúsculas)', () => {
    expect(isValidTwitterCard('summary_large_image')).toBe(true);
    expect(isValidTwitterCard('Summary')).toBe(true);
    expect(isValidTwitterCard('invalida')).toBe(false);
    expect(isValidTwitterCard('')).toBe(false);
    expect(isValidTwitterCard(null)).toBe(false);
  });
});

describe('truncateText', () => {
  it('respeta textos cortos y trunca largos con elipsis', () => {
    expect(truncateText('corto', 10)).toBe('corto');
    const long = truncateText('hola mundo cruel', 6);
    expect(long.endsWith('…')).toBe(true);
    expect(long.length).toBeLessThan('hola mundo cruel'.length);
  });

  it('casos borde fail-closed', () => {
    expect(truncateText('', 10)).toBe('');
    expect(truncateText(null, 10)).toBe('');
    expect(truncateText('hola', 0)).toBe('…');
  });
});

describe('resolveSocialPreviews', () => {
  it('aplica fallbacks og -> title y twitter -> og -> title', () => {
    const previews = resolveSocialPreviews(healthy);
    expect(previews.google.title).toBe(healthy.title);
    expect(previews.facebook.title).toBe('Guía SEO');
    expect(previews.twitter.title).toBe('Guía SEO');
    expect(previews.twitter.card).toBe('summary_large_image');
  });

  it('usa el título de la página cuando faltan tags sociales', () => {
    const previews = resolveSocialPreviews({ ...healthy, openGraph: {}, twitter: {} });
    expect(previews.facebook.title).toBe(healthy.title);
    expect(previews.facebook.description).toBe(healthy.description);
    expect(previews.twitter.image).toBe('');
  });

  it('nunca lanza ante nulos', () => {
    const previews = resolveSocialPreviews(null);
    expect(previews.google.title).toBe('');
    expect(previews.facebook.image).toBe('');
  });
});

describe('analyzeSocialPreview', () => {
  it('aprueba una página sana', () => {
    const checks = analyzeSocialPreview(healthy);
    expect(checks).toHaveLength(6);
    expect(checks.every((item) => item.status === 'passed')).toBe(true);
  });

  it('marca título ausente como error y description ausente como warning', () => {
    const checks = analyzeSocialPreview({ ...healthy, title: '', description: '' });
    expect(checks.find((item) => item.id === 'title')?.status).toBe('error');
    expect(checks.find((item) => item.id === 'description')?.status).toBe('warning');
  });

  it('avisa por título corto o largo', () => {
    expect(analyzeSocialPreview({ ...healthy, title: 'Corto' }).find((item) => item.id === 'title')?.status).toBe('warning');
    expect(analyzeSocialPreview({ ...healthy, title: 'x'.repeat(90) }).find((item) => item.id === 'title')?.status).toBe('warning');
  });

  it('detecta canonical múltiple, ausente y relativa', () => {
    expect(analyzeSocialPreview({ ...healthy, canonicalCount: 2 }).find((item) => item.id === 'canonical')?.status).toBe('error');
    expect(analyzeSocialPreview({ ...healthy, canonical: '', canonicalCount: 0 }).find((item) => item.id === 'canonical')?.status).toBe('warning');
    expect(analyzeSocialPreview({ ...healthy, canonical: '/guia' }).find((item) => item.id === 'canonical')?.status).toBe('warning');
  });

  it('detecta OG incompleto e imagen relativa', () => {
    expect(analyzeSocialPreview({ ...healthy, openGraph: {} }).find((item) => item.id === 'open-graph')?.status).toBe('warning');
    const relative = { ...healthy, openGraph: { ...healthy.openGraph, 'og:image': '/img.jpg' } };
    expect(analyzeSocialPreview(relative).find((item) => item.id === 'open-graph')?.status).toBe('warning');
    expect(analyzeSocialPreview(relative).find((item) => item.id === 'social-images')?.status).toBe('warning');
  });

  it('detecta Twitter incompleto y card inválida', () => {
    expect(analyzeSocialPreview({ ...healthy, twitter: {} }).find((item) => item.id === 'twitter-card')?.status).toBe('warning');
    const invalid = { ...healthy, twitter: { ...healthy.twitter, 'twitter:card': 'foto' } };
    expect(analyzeSocialPreview(invalid).find((item) => item.id === 'twitter-card')?.status).toBe('warning');
  });

  it('avisa sin imágenes sociales', () => {
    const noImages = { ...healthy, openGraph: { ...healthy.openGraph, 'og:image': '' }, twitter: { ...healthy.twitter, 'twitter:image': '' } };
    // Al faltar og:image/twitter:image también faltan claves requeridas.
    expect(analyzeSocialPreview(noImages).find((item) => item.id === 'social-images')?.status).toBe('warning');
  });
});

describe('buildSocialPreviewExport', () => {
  it('produce JSON válido con longitudes y faltantes', () => {
    const parsed = JSON.parse(buildSocialPreviewExport(healthy)) as Record<string, unknown>;
    expect(parsed.url).toBe('https://example.com/guia');
    expect(parsed.titleLength).toBe(healthy.title.length);
    expect(parsed.missingOpenGraph).toEqual([]);
    expect(typeof parsed.exportedAt).toBe('string');
  });

  it('nunca lanza y serializa entradas rotas', () => {
    expect(() => JSON.parse(buildSocialPreviewExport(null))).not.toThrow();
    expect(JSON.parse(buildSocialPreviewExport(undefined)).url).toBe('');
    const circular: Record<string, unknown> = {};
    circular.self = circular;
    expect(() => buildSocialPreviewExport(circular)).not.toThrow();
  });
});

describe('buildSocialPreviewFilename', () => {
  it('deriva el host y cae a genérico', () => {
    expect(buildSocialPreviewFilename('https://example.com/guia')).toBe('social-preview-example-com.json');
    expect(buildSocialPreviewFilename('no-es-url')).toBe('social-preview.json');
    expect(buildSocialPreviewFilename('')).toBe('social-preview.json');
    expect(buildSocialPreviewFilename(null)).toBe('social-preview.json');
  });
});
