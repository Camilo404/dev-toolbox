import { describe, expect, it } from 'vitest';
import type { InspectProbe, PageInspection } from './types';
import { auditPage, calculatePageScore, isInlineHandlerAttribute, scoreByCategory, sortFindings } from './pageAudit';

const healthyProbe: InspectProbe = {
  fetched: true,
  status: 200,
  headers: {
    csp: "default-src 'self'; frame-ancestors 'none'",
    cspReportOnly: '',
    xContentTypeOptions: 'nosniff',
    xFrameOptions: 'DENY',
    referrerPolicy: 'strict-origin-when-cross-origin',
    permissionsPolicy: 'geolocation=()',
    hsts: 'max-age=63072000',
    coop: 'same-origin',
    coep: 'require-corp',
    server: 'cloudflare',
    xPoweredBy: '',
    cacheControl: 'public, max-age=3600',
  },
  cookies: [{ name: 'sid', domain: 'example.com', secure: true, httpOnly: true, sameSite: 'lax', session: true }],
  cookiesAvailable: true,
};

const healthyPage: PageInspection = {
  url: 'https://example.com/',
  title: 'Example — página de inicio',
  description: 'Una página de ejemplo bien construida.',
  language: 'es',
  dir: 'ltr',
  canonical: 'https://example.com/',
  charset: 'UTF-8',
  doctype: 'html5',
  quirksMode: false,
  metaGenerator: '',
  viewportContent: 'width=device-width, initial-scale=1',
  viewportBlocksZoom: false,
  serviceWorker: true,
  manifest: 'https://example.com/manifest.webmanifest',
  openGraph: {},
  headings: { h1: ['Bienvenido'], h2: ['Sección'], h3: [] },
  headingOrderJumps: 0,
  viewport: { width: 1280, height: 800, devicePixelRatio: 2 },
  dom: { nodes: 420, maxDepth: 12, duplicateIds: [], iframes: 0, crossOriginIframesNoSandbox: 0 },
  links: { total: 20, external: 3, empty: 0, insecure: 0, unsafeBlank: 0, jsUrl: 0 },
  images: { total: 8, missingAlt: 0 },
  forms: 1,
  scripts: ['https://example.com/app.js'],
  stylesheets: ['https://example.com/app.css'],
  resources: { total: 40, externalDomains: ['fonts.gstatic.com'], transferSize: 1_500_000 },
  performance: {
    domContentLoaded: 900,
    load: 1800,
    ttfb: 300,
    fcp: 1100,
    lcp: 1800,
    cls: 0.03,
    longTasks: 0,
    longTaskTime: 0,
    jsHeapUsedMb: 28,
    jsHeapLimitMb: 2048,
    renderBlocking: 1,
    resourceByType: [{ type: 'js', count: 10, bytes: 800_000 }, { type: 'img', count: 20, bytes: 500_000 }],
    thirdPartyBytes: 180_000,
    largestResources: [{ url: 'app.js', type: 'js', bytes: 400_000, durationMs: 120 }],
  },
  a11y: {
    landmarks: { main: 1, nav: 1, header: 1, footer: 1 },
    controlsNoName: 0,
    inputsNoLabel: 0,
    positiveTabindex: 0,
    skipLink: true,
    ariaRefsBroken: 0,
    autofocus: 0,
  },
  quality: { deprecatedTags: [], inlineEventHandlers: 0, inlineStyles: 3, scriptsNoSri: 0 },
  tech: { frameworks: ['React'], analytics: [], cdns: [], libraries: [] },
  fonts: { count: 2, families: ['Inter', 'JetBrains Mono'], providers: ['Google Fonts'] },
  security: { mixedContent: 0, passwordFormsOnHttp: 0, formsToHttp: 0 },
  cookiesClient: 0,
  localStorage: {},
  sessionStorage: {},
  probe: healthyProbe,
};

const withProbe = (overrides: Partial<InspectProbe>): InspectProbe => ({
  ...healthyProbe,
  ...overrides,
  headers: { ...healthyProbe.headers, ...overrides.headers },
});

const find = (data: PageInspection, id: string) => auditPage(data).find((finding) => finding.id === id);

describe('page audit', () => {
  it('awards a full score for a healthy page', () => {
    const findings = auditPage(healthyPage);
    expect(findings.every((finding) => finding.status === 'passed' || finding.status === 'info')).toBe(true);
    expect(calculatePageScore(findings)).toBe(100);
  });

  it('flags accessibility blockers', () => {
    const data: PageInspection = {
      ...healthyPage,
      language: '',
      a11y: { ...healthyPage.a11y, controlsNoName: 4, inputsNoLabel: 2, ariaRefsBroken: 1 },
    };
    expect(find(data, 'a11y-lang')?.status).toBe('error');
    expect(find(data, 'a11y-control-name')?.status).toBe('error');
    expect(find(data, 'a11y-input-label')?.status).toBe('error');
    expect(find(data, 'a11y-aria-refs')?.status).toBe('error');
    expect(calculatePageScore(auditPage(data))).toBeLessThan(90);
  });

  it('warns when security headers are missing', () => {
    const data = { ...healthyPage, probe: withProbe({ headers: { ...healthyProbe.headers, csp: '', xContentTypeOptions: '', xFrameOptions: '', hsts: '' } }) };
    expect(find(data, 'sec-csp')?.status).toBe('warning');
    expect(find(data, 'sec-nosniff')?.status).toBe('warning');
    expect(find(data, 'sec-framing')?.status).toBe('warning');
    expect(find(data, 'sec-hsts')?.status).toBe('warning');
  });

  it('notes unsafe-inline in the CSP without failing hard', () => {
    const data = { ...healthyPage, probe: withProbe({ headers: { ...healthyProbe.headers, csp: "script-src 'self' 'unsafe-inline'" } }) };
    expect(find(data, 'sec-csp')?.status).toBe('info');
  });

  it('errors on quirks mode and mixed content', () => {
    expect(find({ ...healthyPage, quirksMode: true }, 'q-doctype')?.status).toBe('error');
    expect(find({ ...healthyPage, security: { ...healthyPage.security, mixedContent: 3 } }, 'sec-mixed-content')?.status).toBe('error');
  });

  it('flags insecure cookies', () => {
    const data = { ...healthyPage, probe: withProbe({ cookies: [{ name: 'a', domain: 'x', secure: false, httpOnly: false, sameSite: '', session: true }] }) };
    expect(find(data, 'sec-cookies')?.status).toBe('warning');
  });

  it('grades render timing against thresholds', () => {
    expect(find({ ...healthyPage, performance: { ...healthyPage.performance, lcp: 5000 } }, 'render-timing')?.status).toBe('error');
    expect(find({ ...healthyPage, performance: { ...healthyPage.performance, lcp: 3000 } }, 'render-timing')?.status).toBe('warning');
  });

  it('does not grade missing vitals as passed', () => {
    const noVitals = { ...healthyPage, performance: { ...healthyPage.performance, lcp: null, cls: null } };
    expect(find(noVitals, 'render-timing')?.status).toBe('info');
    // Parcial con la métrica presente en rango: no puede ser "passed" sin la otra.
    const partialOk = { ...healthyPage, performance: { ...healthyPage.performance, lcp: 1800, cls: null } };
    expect(find(partialOk, 'render-timing')?.status).toBe('info');
    // Un fallo medido manda aunque la otra métrica falte.
    const partialBad = { ...healthyPage, performance: { ...healthyPage.performance, lcp: 5000, cls: null } };
    expect(find(partialBad, 'render-timing')?.status).toBe('error');
    const partialWarn = { ...healthyPage, performance: { ...healthyPage.performance, lcp: null, cls: 0.2 } };
    expect(find(partialWarn, 'render-timing')?.status).toBe('warning');
  });

  it('warns about heavy pages and long tasks', () => {
    expect(find({ ...healthyPage, resources: { ...healthyPage.resources, transferSize: 7_000_000 } }, 'page-weight')?.status).toBe('error');
    expect(find({ ...healthyPage, performance: { ...healthyPage.performance, longTasks: 12, longTaskTime: 2400 } }, 'long-tasks')?.status).toBe('warning');
  });

  it('keeps probe-dependent findings informational when the probe fails', () => {
    const findings = auditPage({ ...healthyPage, probe: { ...healthyProbe, fetched: false } });
    expect(findings.find((finding) => finding.id === 'sec-csp')?.status).toBe('info');
    expect(findings.find((finding) => finding.id === 'sec-hsts')?.status).toBe('info');
  });

  it('exposes per-category scores and severity sorting', () => {
    const scores = scoreByCategory(auditPage(healthyPage));
    expect(scores.map((entry) => entry.category)).toEqual(['Rendimiento', 'Accesibilidad', 'Seguridad', 'Calidad', 'Stack']);
    const sorted = sortFindings(auditPage({ ...healthyPage, quirksMode: true, language: '' }));
    const firstNonError = sorted.findIndex((finding) => finding.status !== 'error');
    expect(sorted.slice(0, firstNonError).every((finding) => finding.status === 'error')).toBe(true);
  });

  it('trata report-only sin enforcement como informativo, no aprobado', () => {
    const data = { ...healthyPage, probe: withProbe({ headers: { ...healthyProbe.headers, csp: '', cspReportOnly: 'default-src https:' } }) };
    expect(find(data, 'sec-csp')?.status).toBe('info');
  });

  it('gradúa COOP/COEP y autofocus muertos antes', () => {
    expect(find(healthyPage, 'sec-coop-coep')?.status).toBe('passed');
    const noCoop = { ...healthyPage, probe: withProbe({ headers: { ...healthyProbe.headers, coop: '', coep: '' } }) };
    expect(find(noCoop, 'sec-coop-coep')?.status).toBe('warning');
    const partial = { ...healthyPage, probe: withProbe({ headers: { ...healthyProbe.headers, coop: 'same-origin', coep: '' } }) };
    expect(find(partial, 'sec-coop-coep')?.status).toBe('info');
    expect(find(healthyPage, 'a11y-autofocus')?.status).toBe('passed');
    expect(find({ ...healthyPage, a11y: { ...healthyPage.a11y, autofocus: 2 } }, 'a11y-autofocus')?.status).toBe('warning');
  });

  it('extiende render-timing a la terna LCP/CLS/INP', () => {
    const withInp = { ...healthyPage, performance: { ...healthyPage.performance, inp: 120, observationMs: 900 } };
    expect(find(withInp, 'render-timing')?.status).toBe('passed');
    const badInp = { ...healthyPage, performance: { ...healthyPage.performance, lcp: 1800, cls: 0.03, inp: 600, observationMs: 900 } };
    expect(find(badInp, 'render-timing')?.status).toBe('error');
    const warnInp = { ...healthyPage, performance: { ...healthyPage.performance, lcp: 1800, cls: 0.03, inp: 300, observationMs: 900 } };
    expect(find(warnInp, 'render-timing')?.status).toBe('warning');
    const missingInp = { ...healthyPage, performance: { ...healthyPage.performance, lcp: 1800, cls: 0.03, inp: null, observationMs: 900 } };
    expect(find(missingInp, 'render-timing')?.status).toBe('info');
  });

  it('etiqueta long-tasks con la ventana de observación', () => {
    const withWindow = { ...healthyPage, performance: { ...healthyPage.performance, longTasks: 2, longTaskTime: 300, observationMs: 900 } };
    expect(find(withWindow, 'long-tasks')?.title).toContain('900 ms');
  });

  it('filtra on* con allowlist (only no es handler)', () => {
    expect(isInlineHandlerAttribute('onclick')).toBe(true);
    expect(isInlineHandlerAttribute('onClick')).toBe(true);
    expect(isInlineHandlerAttribute('only')).toBe(false);
    expect(isInlineHandlerAttribute('once')).toBe(false);
    expect(isInlineHandlerAttribute('on')).toBe(false);
    expect(isInlineHandlerAttribute('data-x')).toBe(false);
  });
});
