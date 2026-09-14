import { describe, expect, it } from 'vitest';
import type { SeoProbe, SeoSnapshot } from './types';
import { auditSeo, calculateSeoScore, scoreByCategory, sortFindings } from './seoAudit';

const healthyProbe: SeoProbe = {
  fetched: true,
  http: {
    status: 200,
    redirected: false,
    finalUrl: 'https://example.com/guias/seo',
    headers: { xRobotsTag: '', hsts: true, contentEncoding: 'br', contentType: 'text/html', cacheControl: 'max-age=3600', server: 'nginx' },
  },
  robotsTxt: { found: true, fetchError: '', blocksThisUrl: false, sitemaps: ['https://example.com/sitemap.xml'], blockedAiBots: [] },
  sitemap: { found: true, valid: true, includesThisUrl: true, urlCount: 42 },
  llmsTxt: { found: true },
  rawWordCount: 850,
};

const healthyPage: SeoSnapshot = {
  url: 'https://example.com/guias/seo',
  title: 'Guía práctica para mejorar el SEO de tu sitio web',
  description: 'Aprende a revisar el SEO técnico y on-page de tu sitio con recomendaciones prácticas para mejorar su visibilidad en los buscadores hoy.',
  canonical: 'https://example.com/guias/seo',
  canonicalCount: 1,
  language: 'es',
  charset: 'UTF-8',
  charsetEarly: true,
  viewport: 'width=device-width, initial-scale=1',
  viewportBlocksZoom: false,
  robots: 'index, follow',
  metaRobotsGooglebot: '',
  metaRefresh: '',
  favicon: 'https://example.com/favicon.ico',
  headings: [{ level: 1, text: 'Guía SEO' }, { level: 2, text: 'SEO técnico' }],
  images: { total: 2, missingAlt: 0, emptyAlt: 0, missingDimensions: 0, lazyLoaded: 1, nextGen: 2 },
  links: { total: 3, internal: 2, external: 1, emptyText: 0, missingHref: 0, nofollow: 0, genericText: 0, insecure: 0 },
  openGraph: {
    'og:title': 'Guía SEO', 'og:description': 'Descripción', 'og:image': 'https://example.com/image.jpg',
    'og:url': 'https://example.com/guias/seo', 'og:type': 'article',
  },
  twitter: { 'twitter:card': 'summary_large_image', 'twitter:title': 'Guía SEO', 'twitter:description': 'Descripción', 'twitter:image': 'https://example.com/image.jpg' },
  hreflang: [],
  jsonLd: [{ valid: true, types: ['Article'], error: '', deprecated: [], missingProps: [] }],
  wordCount: 900,
  textHtmlRatio: 0.2,
  domNodes: 420,
  domDepth: 11,
  author: 'Redacción',
  publishedDate: '2026-01-10',
  modifiedDate: '2026-02-01',
  breadcrumb: true,
  firstParagraph: 'El SEO combina trabajo técnico y de contenido. Esta guía resume las comprobaciones que de verdad mueven la aguja.',
  titleWidthPx: 470,
  descriptionWidthPx: 720,
  vitals: { lcp: 1800, cls: 0.02, inp: 120, fcp: 1200, ttfb: 250 },
  probe: healthyProbe,
};

const withProbe = (overrides: Partial<SeoProbe>): SeoProbe => ({
  ...healthyProbe,
  ...overrides,
  http: { ...healthyProbe.http, ...overrides.http, headers: { ...healthyProbe.http.headers, ...overrides.http?.headers } },
  robotsTxt: { ...healthyProbe.robotsTxt, ...overrides.robotsTxt },
  sitemap: { ...healthyProbe.sitemap, ...overrides.sitemap },
  llmsTxt: { ...healthyProbe.llmsTxt, ...overrides.llmsTxt },
});

const find = (data: SeoSnapshot, id: string) => auditSeo(data).find((finding) => finding.id === id);

describe('SEO audit', () => {
  it('awards a full score when every rule passes', () => {
    const findings = auditSeo(healthyPage);
    expect(findings.every((finding) => finding.status === 'passed' || finding.status === 'info')).toBe(true);
    expect(calculateSeoScore(findings)).toBe(100);
  });

  it('reports essential failures and lowers the score', () => {
    const findings = auditSeo({
      ...healthyPage,
      title: '',
      language: '',
      url: 'http://example.com',
      robots: 'noindex, follow',
      probe: withProbe({ http: { ...healthyProbe.http, status: 500 } }),
    });
    expect(findings.find((finding) => finding.id === 'title')?.status).toBe('error');
    expect(findings.find((finding) => finding.id === 'language')?.status).toBe('error');
    expect(findings.find((finding) => finding.id === 'https')?.status).toBe('error');
    expect(findings.find((finding) => finding.id === 'robots')?.status).toBe('error');
    expect(findings.find((finding) => finding.id === 'http-status')?.status).toBe('error');
    expect(calculateSeoScore(findings)).toBeLessThan(80);
  });

  it('flags invalid JSON-LD', () => {
    expect(find({ ...healthyPage, jsonLd: [{ valid: false, types: [], error: 'JSON inválido', deprecated: [], missingProps: [] }] }, 'structured-data')?.status).toBe('error');
  });

  it('uses pixel width, not character count, for the title', () => {
    expect(find({ ...healthyPage, titleWidthPx: 640 }, 'title')?.status).toBe('warning');
    expect(find({ ...healthyPage, titleWidthPx: 120 }, 'title')?.status).toBe('warning');
  });

  it('detects noindex in the X-Robots-Tag header', () => {
    const data = { ...healthyPage, probe: withProbe({ http: { ...healthyProbe.http, headers: { ...healthyProbe.http.headers, xRobotsTag: 'noindex, nofollow' } } }) };
    expect(find(data, 'x-robots-tag')?.status).toBe('error');
  });

  it('flags a non-200 status and redirects', () => {
    expect(find({ ...healthyPage, probe: withProbe({ http: { ...healthyProbe.http, status: 404 } }) }, 'http-status')?.status).toBe('error');
    expect(find({ ...healthyPage, probe: withProbe({ http: { ...healthyProbe.http, status: 200, redirected: true, finalUrl: 'https://example.com/otra' } }) }, 'http-status')?.status).toBe('warning');
  });

  it('errors when robots.txt blocks the URL', () => {
    expect(find({ ...healthyPage, probe: withProbe({ robotsTxt: { ...healthyProbe.robotsTxt, blocksThisUrl: true } }) }, 'robots-txt')?.status).toBe('error');
  });

  it('warns about deprecated structured data types', () => {
    const data = { ...healthyPage, jsonLd: [{ valid: true, types: ['FAQPage'], error: '', deprecated: ['FAQPage'], missingProps: [] }] };
    expect(find(data, 'structured-data-deprecated')?.status).toBe('warning');
  });

  it('flags client-rendered content as bad for AI crawlers', () => {
    expect(find({ ...healthyPage, wordCount: 1200, probe: withProbe({ rawWordCount: 40 }) }, 'ssr-content')?.status).toBe('warning');
  });

  it('errors on meta refresh redirects', () => {
    expect(find({ ...healthyPage, metaRefresh: '0; url=/nueva' }, 'meta-refresh')?.status).toBe('error');
  });

  it('grades Core Web Vitals against the official thresholds', () => {
    expect(find({ ...healthyPage, vitals: { ...healthyPage.vitals, lcp: 4500 } }, 'core-web-vitals')?.status).toBe('error');
    expect(find({ ...healthyPage, vitals: { ...healthyPage.vitals, lcp: 3000 } }, 'core-web-vitals')?.status).toBe('warning');
    expect(find({ ...healthyPage, vitals: { lcp: null, cls: null, inp: null, fcp: null, ttfb: null } }, 'core-web-vitals')?.status).toBe('info');
  });

  it('does not grade missing Core Web Vitals as passed', () => {
    // LCP/CLS buenos pero INP ausente (habitual sin interacción): informativo, no passed.
    expect(find({ ...healthyPage, vitals: { ...healthyPage.vitals, inp: null } }, 'core-web-vitals')?.status).toBe('info');
    // Un fallo medido manda aunque falten las demás.
    expect(find({ ...healthyPage, vitals: { lcp: 4500, cls: null, inp: null, fcp: null, ttfb: null } }, 'core-web-vitals')?.status).toBe('error');
    expect(find({ ...healthyPage, vitals: { lcp: null, cls: 0.2, inp: null, fcp: null, ttfb: null } }, 'core-web-vitals')?.status).toBe('warning');
  });

  it('keeps informational findings out of the score', () => {
    const findings = auditSeo({ ...healthyPage, breadcrumb: false, probe: withProbe({ llmsTxt: { found: false } }) });
    expect(findings.find((finding) => finding.id === 'llms-txt')?.status).toBe('info');
    expect(calculateSeoScore(findings)).toBe(100);
  });

  it('falls back to informational technical findings when the probe fails', () => {
    const findings = auditSeo({ ...healthyPage, probe: { ...healthyProbe, fetched: false } });
    expect(findings.find((finding) => finding.id === 'http-status')?.status).toBe('info');
    expect(findings.find((finding) => finding.id === 'robots-txt')?.status).toBe('info');
  });

  it('exposes per-category scores', () => {
    const scores = scoreByCategory(auditSeo(healthyPage));
    expect(scores.map((entry) => entry.category)).toEqual(['essential', 'content', 'technical', 'social', 'ai']);
    expect(scores.every((entry) => entry.score === 100)).toBe(true);
  });

  it('sorts findings by severity then weight', () => {
    const findings = sortFindings(auditSeo({ ...healthyPage, title: '', metaRefresh: '0; url=/x' }));
    const firstReal = findings.findIndex((finding) => finding.status !== 'error');
    expect(findings.slice(0, firstReal).every((finding) => finding.status === 'error')).toBe(true);
  });

  it('detects title/H1 overlap with Unicode words (tildes)', () => {
    expect(find(healthyPage, 'title-h1')?.status).toBe('passed');
    const accented = {
      ...healthyPage,
      title: 'Guía definitiva del café de especialidad',
      headings: [{ level: 1, text: 'Guía definitiva de café' }, { level: 2, text: 'Métodos' }],
    } as SeoSnapshot;
    expect(find(accented, 'title-h1')?.status).toBe('passed');
  });

  it('does not throw on a pathname with invalid percent-encoding', () => {
    const malformed = { ...healthyPage, url: 'https://example.com/%E0%A4%A' };
    expect(() => auditSeo(malformed)).not.toThrow();
    expect(find(malformed, 'descriptive-url')).toBeDefined();
  });

  it('still reports title/H1 mismatch when topics differ', () => {
    const unrelated = {
      ...healthyPage,
      title: 'Gatos y felinos domésticos',
      headings: [{ level: 1, text: 'Perros de caza' }, { level: 2, text: 'Razas' }],
    } as SeoSnapshot;
    expect(find(unrelated, 'title-h1')?.status).toBe('info');
  });

  it('valida el valor de twitter:card', () => {
    const invalid = { ...healthyPage, twitter: { ...healthyPage.twitter, 'twitter:card': 'foto' } };
    expect(find(invalid, 'twitter-card')?.status).toBe('warning');
    expect(find(invalid, 'twitter-card')?.detail).toContain('foto');
  });

  it('detecta noindex sin coma obligatoria', () => {
    expect(find({ ...healthyPage, robots: 'index noindex' }, 'robots')?.status).toBe('error');
    expect(find({ ...healthyPage, robots: 'index, noindex' }, 'robots')?.status).toBe('error');
  });

  it('ignora encabezados vacíos en saltos y crea reglas N1', () => {
    const withEmpty = { ...healthyPage, headings: [{ level: 1, text: 'A' }, { level: 2, text: '' }, { level: 4, text: 'B' }] } as SeoSnapshot;
    expect(find(withEmpty, 'headings-empty')?.status).toBe('warning');
    const dupH2 = { ...healthyPage, headings: [{ level: 1, text: 'A' }, { level: 2, text: 'Guía' }, { level: 2, text: 'guía' }] } as SeoSnapshot;
    expect(find(dupH2, 'headings-duplicate-h2')?.status).toBe('info');
  });

  it('valida hreflang absoluto y lista malas entradas', () => {
    const bad = { ...healthyPage, hreflang: [{ lang: 'es', href: '/es' }, { lang: 'x-default', href: 'https://example.com/' }] };
    expect(find(bad, 'hreflang')?.status).toBe('warning');
    expect(find(bad, 'hreflang')?.detail).toContain('/es');
  });

  it('trata guion bajo como info, no warning', () => {
    expect(find({ ...healthyPage, url: 'https://example.com/mi_pagina' }, 'descriptive-url')?.status).toBe('info');
  });

  it('ignora tracking params al comparar canónica', () => {
    const withUtm = { ...healthyPage, url: 'https://example.com/guias/seo?utm_source=x', canonical: 'https://example.com/guias/seo' };
    expect(find(withUtm, 'canonical-target')?.status).toBe('passed');
  });

  it('avisa con cadena de redirects larga', () => {
    const longChain = { ...healthyPage, probe: withProbe({ http: { ...healthyProbe.http, status: 200, redirected: true, finalUrl: 'https://example.com/x' } }) };
    (longChain.probe.http as { chainLength?: number }).chainLength = 3;
    expect(find(longChain, 'http-status')?.status).toBe('warning');
  });

  it('usa fallback de titleWidthPx cuando falta', () => {
    const raw = { ...healthyPage } as unknown as Record<string, unknown>;
    delete raw.titleWidthPx;
    delete raw.descriptionWidthPx;
    expect(() => auditSeo(raw as unknown as SeoSnapshot)).not.toThrow();
    expect(find(raw as unknown as SeoSnapshot, 'title')?.status).toBeDefined();
  });
});
