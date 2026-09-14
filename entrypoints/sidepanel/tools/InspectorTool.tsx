import { AlertTriangle, CheckCircle2, Download, ExternalLink, Info, RefreshCw, ScanSearch, XCircle } from 'lucide-react';
import { useMemo, useState } from 'react';
import { explainInjectionError, isProtectedPageUrl, isStoreListingUrl } from '@/shared/browserPages';
import { downloadText } from '@/shared/download';
import { formatBytes } from '@/shared/format';
import { useLocalized } from '@/shared/i18n';
import { auditPage, calculatePageScore, scoreByCategory, sortFindings } from '@/shared/pageAudit';
import { MASKED_STORAGE_VALUE, isSensitiveStorageKey, maskStorageValue } from '@/shared/siteStorage';
import { buildAuditFilename } from '@/shared/socialMeta';
import type { InspectCategory, InspectProbe, PageFinding, PageInspection } from '@/shared/types';
import { CopyButton, ErrorMessage, ToolHeader } from '@/shared/ui';

type InspectView = 'summary' | InspectCategory;

const VIEWS: InspectView[] = ['summary', 'performance', 'accessibility', 'security', 'quality', 'stack'];

const CATEGORY_LABEL: Record<InspectCategory, readonly [string, string]> = {
  performance: ['Rendimiento', 'Performance'],
  accessibility: ['Accesibilidad', 'Accessibility'],
  security: ['Seguridad', 'Security'],
  quality: ['Calidad', 'Quality'],
  stack: ['Stack', 'Stack'],
};

function viewLabel(view: InspectView, l: LocalizeFn): string {
  return view === 'summary' ? l('Resumen', 'Summary') : l(...CATEGORY_LABEL[view]);
}

const emptyProbe: InspectProbe = {
  fetched: false,
  status: 0,
  headers: {
    csp: '', cspReportOnly: '', xContentTypeOptions: '', xFrameOptions: '', referrerPolicy: '',
    permissionsPolicy: '', hsts: '', coop: '', coep: '', server: '', xPoweredBy: '', cacheControl: '',
  },
  cookies: [],
  cookiesAvailable: false,
};

type PageData = Omit<PageInspection, 'probe'>;

function collectMainWorldTech(): { frameworks: string[]; libraries: string[]; analytics: string[] } {
  const win = window as unknown as Record<string, unknown>;
  const has = (key: string) => typeof win[key] !== 'undefined' && win[key] !== null;
  const frameworks: string[] = [];
  const libraries: string[] = [];
  const analytics: string[] = [];
  if (has('React') || has('__NEXT_DATA__') || has('__REACT_DEVTOOLS_GLOBAL_HOOK__')) frameworks.push('React');
  if (has('__NEXT_DATA__') || has('next')) frameworks.push('Next.js');
  if (has('Vue') || has('__VUE__')) frameworks.push('Vue');
  if (has('__NUXT__')) frameworks.push('Nuxt');
  if (has('ng') || has('getAllAngularRootElements')) frameworks.push('Angular');
  if (has('__svelte') || has('__SVELTE_DEVTOOLS_GLOBAL_HOOK__')) frameworks.push('Svelte');
  if (has('Shopify')) frameworks.push('Shopify');
  if (has('wp') && has('wpApiSettings')) frameworks.push('WordPress');
  const jq = win.jQuery as { fn?: { jquery?: string } } | undefined;
  if (jq?.fn?.jquery) libraries.push(`jQuery ${jq.fn.jquery}`);
  else if (has('jQuery') || has('$')) libraries.push('jQuery');
  if (has('gsap')) libraries.push('GSAP');
  if (has('THREE')) libraries.push('three.js');
  if (has('d3')) libraries.push('D3');
  if (has('Alpine')) libraries.push('Alpine.js');
  if (has('htmx')) libraries.push('htmx');
  if (has('Stimulus')) libraries.push('Stimulus');
  if (has('__REDUX_DEVTOOLS_EXTENSION__') || has('Redux')) libraries.push('Redux');
  if (has('dataLayer')) analytics.push('Google Tag Manager');
  if (has('gtag') || has('ga')) analytics.push('Google Analytics');
  if (has('fbq')) analytics.push('Meta Pixel');
  if (has('hj')) analytics.push('Hotjar');
  if (has('clarity')) analytics.push('Microsoft Clarity');
  if (has('mixpanel')) analytics.push('Mixpanel');
  if (has('plausible')) analytics.push('Plausible');
  return { frameworks, libraries, analytics };
}

async function collectPageData(): Promise<PageData> {
  const readStorage = (storage: Storage) => {
    const values: Record<string, string> = {};
    for (let index = 0; index < storage.length && index < 500; index++) {
      const key = storage.key(index);
      if (!key) continue;
      const value = (storage.getItem(key) ?? '').slice(0, 4096);
      values[key] = value;
    }
    return values;
  };
  const depthIterative = (root: Element): number => {
    let max = 1;
    const stack: { element: Element; depth: number }[] = [{ element: root, depth: 1 }];
    while (stack.length) {
      const current = stack.pop()!;
      if (current.depth > max) max = current.depth;
      const children = current.element.children;
      for (let index = 0; index < children.length; index++) {
        stack.push({ element: children[index] as Element, depth: current.depth + 1 });
      }
    }
    return max;
  };
  const meta = (selector: string) => document.querySelector<HTMLMetaElement>(selector)?.content ?? '';
  const accessibleName = (element: Element) => {
    const labelled = element.getAttribute('aria-labelledby');
    const tag = element.tagName.toLowerCase();
    let valueText = '';
    if (tag === 'input') {
      const type = (element.getAttribute('type') || 'text').toLowerCase();
      if (type === 'submit' || type === 'button' || type === 'reset' || type === 'image') {
        valueText = (element as HTMLInputElement).value ?? '';
      }
    }
    const named = `${element.textContent ?? ''}${element.getAttribute('aria-label') ?? ''}${element.getAttribute('title') ?? ''}${element.querySelector('img')?.getAttribute('alt') ?? ''}${valueText}`.trim();
    return named || (labelled ? labelled.split(/\s+/).some((id) => document.getElementById(id)) : false);
  };

  const links = [...document.querySelectorAll<HTMLAnchorElement>('a[href]')];
  const images = [...document.images];
  const scripts = [...document.scripts].map((item) => item.src).filter(Boolean);
  const stylesheets = [...document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]')].map((item) => item.href).filter(Boolean);
  const resources = performance.getEntriesByType('resource') as PerformanceResourceTiming[];
  const navigation = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
  const sameOrigin = (url: string) => { try { return new URL(url).origin === location.origin; } catch { return true; } };

  const ids = [...document.querySelectorAll<HTMLElement>('[id]')].map((item) => item.id).filter(Boolean);
  const duplicateIds = [...new Set(ids.filter((id, index) => ids.indexOf(id) !== index))];

  const resourceUrls = resources.map((resource) => resource.name);
  const externalDomains = [...new Set(resourceUrls.flatMap((url) => {
    try { const parsed = new URL(url); return parsed.origin === location.origin ? [] : [parsed.hostname]; } catch { return []; }
  }))].sort();

  const mixedContent = location.protocol === 'https:' ? [...document.querySelectorAll<HTMLElement>('[src],[href]')].filter((item) => {
    const value = item.getAttribute('src') || item.getAttribute('href') || '';
    return /^http:\/\//i.test(value);
  }).length : 0;
  const formsToHttp = [...document.forms].filter((form) => /^http:\/\//i.test(form.getAttribute('action') ?? '')).length;

  const openGraph: Record<string, string> = {};
  document.querySelectorAll<HTMLMetaElement>('meta[property^="og:"]').forEach((item) => {
    const key = item.getAttribute('property');
    if (key) openGraph[key] = item.content;
  });

  const headingEls = [...document.querySelectorAll<HTMLHeadingElement>('h1,h2,h3,h4,h5,h6')];
  const headingLevels = headingEls.map((item) => Number(item.tagName.slice(1)));
  const headingOrderJumps = headingLevels.filter((level, index) => index > 0 && level > headingLevels[index - 1]! + 1).length;

  const iframes = [...document.querySelectorAll<HTMLIFrameElement>('iframe')];
  const crossOriginIframesNoSandbox = iframes.filter((frame) => frame.src && !sameOrigin(frame.src) && !frame.hasAttribute('sandbox')).length;

  const controls = [...document.querySelectorAll('button, a[href], [role="button"], [role="link"]')];
  const controlsNoName = controls.filter((element) => !accessibleName(element)).length;
  const fields = [...document.querySelectorAll<HTMLElement>('input:not([type="hidden"]):not([type="submit"]):not([type="button"]):not([type="reset"]):not([type="image"]), select, textarea')];
  const inputsNoLabel = fields.filter((field) => {
    const id = field.getAttribute('id');
    if (id) {
      try {
        if (document.querySelector(`label[for="${escapeId(id)}"]`)) return false;
      } catch { /* selector inválido: sigue comprobando */ }
      try {
        if (document.querySelector(`label[for="${id.replace(/["\\]/g, '\\$&')}"]`)) return false;
      } catch { /* sigue comprobando */ }
    }
    if (field.closest('label')) return false;
    return !(field.getAttribute('aria-label') || field.getAttribute('aria-labelledby') || field.getAttribute('title'));
  }).length;
  const positiveTabindex = [...document.querySelectorAll('[tabindex]')].filter((element) => Number(element.getAttribute('tabindex')) > 0).length;
  const escapeId = (value: string): string => {
    try {
      const css = (window as unknown as { CSS?: { escape?: (v: string) => string } }).CSS;
      if (css && typeof css.escape === 'function') return css.escape(value);
    } catch { /* sin CSS.escape */ }
    return value.replace(/[^a-zA-Z0-9_-]/g, (ch) => `\\${ch}`);
  };
  const skipLink = [...document.querySelectorAll<HTMLAnchorElement>('a[href^="#"]')].slice(0, 50).some((link) =>
    /saltar|skip|ir al contenido|contenido principal|main content/i.test(link.textContent ?? '') || /^#(main|content|main-content|contenido)$/i.test(link.getAttribute('href') ?? ''));
  const ariaRefsBroken = [...document.querySelectorAll('[aria-labelledby], [aria-describedby]')].filter((element) => {
    const refs = `${element.getAttribute('aria-labelledby') ?? ''} ${element.getAttribute('aria-describedby') ?? ''}`.trim().split(/\s+/).filter(Boolean);
    return refs.some((id) => !document.getElementById(id));
  }).length;
  const autofocus = document.querySelectorAll('[autofocus]').length;

  const DEPRECATED = ['center', 'font', 'marquee', 'big', 'strike', 'tt', 'frame', 'frameset', 'acronym', 'applet', 'blink', 'bgsound', 'keygen', 'menuitem', 'basefont', 'dir', 'isindex', 'listing', 'nextid', 'nobr', 'noembed', 'noframes', 'plaintext', 'spacer', 'u', 'xmp'];
  const deprecatedTags = DEPRECATED.filter((tag) => document.getElementsByTagName(tag).length > 0);
  const KNOWN_EVENTS = new Set(['abort', 'afterprint', 'animationcancel', 'animationend', 'animationiteration', 'animationstart', 'auxclick', 'beforeinput', 'beforeprint', 'beforeunload', 'blur', 'cancel', 'canplay', 'canplaythrough', 'change', 'click', 'close', 'contextmenu', 'copy', 'cuechange', 'cut', 'dblclick', 'drag', 'dragend', 'dragenter', 'dragleave', 'dragover', 'dragstart', 'drop', 'durationchange', 'emptied', 'ended', 'error', 'focus', 'focusin', 'focusout', 'formdata', 'hashchange', 'input', 'invalid', 'keydown', 'keypress', 'keyup', 'languagechange', 'load', 'loadeddata', 'loadedmetadata', 'loadstart', 'message', 'mousedown', 'mouseenter', 'mouseleave', 'mousemove', 'mouseout', 'mouseover', 'mouseup', 'mousewheel', 'offline', 'online', 'pagehide', 'pageshow', 'paste', 'pause', 'play', 'playing', 'pointercancel', 'pointerdown', 'pointerenter', 'pointerleave', 'pointermove', 'pointerout', 'pointerover', 'pointerup', 'popstate', 'progress', 'ratechange', 'reset', 'resize', 'scroll', 'search', 'seeked', 'seeking', 'select', 'show', 'slotchange', 'stalled', 'storage', 'submit', 'suspend', 'timeupdate', 'toggle', 'touchcancel', 'touchend', 'touchmove', 'touchstart', 'transitioncancel', 'transitionend', 'transitionrun', 'transitionstart', 'unload', 'volumechange', 'waiting', 'wheel']);
  const isInlineHandler = (name: string): boolean => {
    const lowered = name.trim().toLowerCase();
    if (!/^on[a-z]+$/.test(lowered)) return false;
    return KNOWN_EVENTS.has(lowered.slice(2));
  };
  let inlineEventHandlers = 0;
  const allElements = document.getElementsByTagName('*');
  for (let index = 0; index < allElements.length; index++) {
    for (const name of allElements[index]!.getAttributeNames()) {
      if (isInlineHandler(name)) inlineEventHandlers++;
    }
  }
  const inlineStyles = document.querySelectorAll('[style]').length;
  const scriptsNoSri = [...document.querySelectorAll<HTMLScriptElement>('script[src]')].filter((script) => !sameOrigin(script.src) && !script.hasAttribute('integrity')).length;

  const fontFamilies = [...new Set([...(document.fonts as unknown as FontFace[])].map((face) => face.family.replace(/["']/g, '')))];
  const styleHrefs = [...document.querySelectorAll<HTMLLinkElement>('link[href]')].map((link) => link.href);
  const fontProviders = [...new Set(styleHrefs.flatMap((href) => {
    if (/fonts\.googleapis\.com|fonts\.gstatic\.com/.test(href)) return ['Google Fonts'];
    if (/use\.typekit\.net|p\.typekit\.net/.test(href)) return ['Adobe Fonts'];
    if (/kit\.fontawesome\.com|use\.fontawesome\.com/.test(href)) return ['Font Awesome'];
    return [];
  }))];

  const bucket = (type: string) => {
    if (type === 'link' || type === 'css') return 'css';
    if (type === 'script') return 'js';
    if (type === 'img' || type === 'image') return 'img';
    if (type === 'font') return 'font';
    if (type === 'fetch' || type === 'xmlhttprequest' || type === 'beacon') return 'xhr';
    if (type === 'video' || type === 'audio') return 'media';
    return 'otro';
  };
  const byType = new Map<string, { count: number; bytes: number }>();
  let thirdPartyBytes = 0;
  for (const resource of resources) {
    const key = bucket(resource.initiatorType);
    const entry = byType.get(key) ?? { count: 0, bytes: 0 };
    entry.count++;
    entry.bytes += resource.transferSize || 0;
    byType.set(key, entry);
    if (!sameOrigin(resource.name)) thirdPartyBytes += resource.transferSize || 0;
  }
  const resourceByType = [...byType.entries()].map(([type, value]) => ({ type, ...value })).sort((a, b) => b.bytes - a.bytes);
  const largestResources = [...resources]
    .sort((a, b) => (b.transferSize || 0) - (a.transferSize || 0))
    .slice(0, 8)
    .map((resource) => {
      let label = resource.name;
      try { const parsed = new URL(resource.name); label = (parsed.pathname.split('/').pop() || parsed.hostname); } catch { /* usar la URL completa */ }
      return { url: label, type: bucket(resource.initiatorType), bytes: resource.transferSize || 0, durationMs: Math.max(0, Math.round(resource.responseEnd - resource.startTime)) };
    });

  const renderBlockingByStatus = resources.filter((resource) => (resource as PerformanceResourceTiming & { renderBlockingStatus?: string }).renderBlockingStatus === 'blocking').length;
  const headBlocking = [
    ...[...document.querySelectorAll<HTMLLinkElement>('head link[rel="stylesheet"]')].filter((link) => link.media !== 'print'),
    ...[...document.querySelectorAll<HTMLScriptElement>('head script[src]')].filter((script) => !script.async && !script.defer && script.type !== 'module'),
  ].length;
  const renderBlocking = renderBlockingByStatus || headBlocking;

  const doctypeNode = document.doctype;
  const doctype: PageData['doctype'] = !doctypeNode
    ? 'none'
    : doctypeNode.name === 'html' && !doctypeNode.publicId && !doctypeNode.systemId ? 'html5' : 'legacy';

  const viewportContent = meta('meta[name="viewport"]');
  const memory = (performance as Performance & { memory?: { usedJSHeapSize: number; jsHeapSizeLimit: number } }).memory;

  const domToTech = () => {
    const frameworks: string[] = [];
    const libraries: string[] = [];
    const analytics: string[] = [];
    const cdns: string[] = [];
    if (document.querySelector('#__next')) frameworks.push('Next.js');
    if (document.querySelector('#__nuxt, #__layout')) frameworks.push('Nuxt');
    if (document.querySelector('[ng-version]')) frameworks.push(`Angular ${document.querySelector('[ng-version]')?.getAttribute('ng-version') ?? ''}`.trim());
    if (document.querySelector('[data-reactroot]') || document.querySelector('#gatsby-focus-wrapper')) frameworks.push(document.querySelector('#gatsby-focus-wrapper') ? 'Gatsby' : 'React');
    if (document.querySelector('[data-v-app], [data-server-rendered]')) frameworks.push('Vue');
    if ([...document.querySelectorAll('*')].slice(0, 400).some((element) => [...element.attributes].some((attribute) => attribute.name.startsWith('data-svelte')))) frameworks.push('Svelte');
    if ([...document.querySelectorAll('*')].slice(0, 400).some((element) => [...element.attributes].some((attribute) => attribute.name.startsWith('data-astro')))) frameworks.push('Astro');
    if (document.querySelector('link[href*="wp-content"], link[href*="wp-includes"], body[class*="wp-"]')) frameworks.push('WordPress');
    if (document.querySelector('[href*="cdn.shopify.com"]')) frameworks.push('Shopify');
    for (const src of scripts) {
      if (/jquery/i.test(src)) libraries.push('jQuery');
      if (/bootstrap/i.test(src)) libraries.push('Bootstrap');
      if (/gsap|greensock/i.test(src)) libraries.push('GSAP');
      if (/(^|\/)three(\.min)?\.js/i.test(src)) libraries.push('three.js');
      if (/(^|\/)d3(\.min)?\.js/i.test(src)) libraries.push('D3');
      if (/alpinejs|alpine\.js/i.test(src)) libraries.push('Alpine.js');
      if (/htmx/i.test(src)) libraries.push('htmx');
      if (/googletagmanager\.com/i.test(src)) analytics.push('Google Tag Manager');
      if (/google-analytics\.com|analytics\.js|gtag\/js/i.test(src)) analytics.push('Google Analytics');
      if (/connect\.facebook\.net/i.test(src)) analytics.push('Meta Pixel');
      if (/static\.hotjar\.com/i.test(src)) analytics.push('Hotjar');
      if (/clarity\.ms/i.test(src)) analytics.push('Microsoft Clarity');
      if (/cdn\.segment\.com/i.test(src)) analytics.push('Segment');
      if (/plausible\.io/i.test(src)) analytics.push('Plausible');
      if (/matomo|piwik/i.test(src)) analytics.push('Matomo');
    }
    for (const domain of externalDomains) {
      if (/cdnjs\.cloudflare\.com/.test(domain)) cdns.push('cdnjs');
      if (/jsdelivr\.net/.test(domain)) cdns.push('jsDelivr');
      if (/unpkg\.com/.test(domain)) cdns.push('unpkg');
      if (/cloudfront\.net/.test(domain)) cdns.push('CloudFront');
      if (/akamai/.test(domain)) cdns.push('Akamai');
      if (/fastly/.test(domain)) cdns.push('Fastly');
    }
    return {
      frameworks: [...new Set(frameworks)],
      libraries: [...new Set(libraries)],
      analytics: [...new Set(analytics)],
      cdns: [...new Set(cdns)],
    };
  };
  const tech = domToTech();

  const OBSERVATION_MS = 900;
  const vitals = await new Promise<{ ttfb: number | null; fcp: number | null; lcp: number | null; cls: number | null; inp: number | null; observationMs: number; longTasks: number; longTaskTime: number }>((resolve) => {
    const value = { ttfb: null as number | null, fcp: null as number | null, lcp: null as number | null, cls: null as number | null, inp: null as number | null, observationMs: OBSERVATION_MS, longTasks: 0, longTaskTime: 0 };
    try {
      if (navigation) value.ttfb = Math.round(navigation.responseStart);
      const fcp = performance.getEntriesByType('paint').find((entry) => entry.name === 'first-contentful-paint');
      if (fcp) value.fcp = Math.round(fcp.startTime);
      if (typeof PerformanceObserver !== 'function') { resolve(value); return; }
      const lcpObserver = new PerformanceObserver((list) => {
        const entries = list.getEntries();
        const last = entries[entries.length - 1] as (PerformanceEntry & { renderTime?: number; loadTime?: number }) | undefined;
        if (last) value.lcp = Math.round(last.startTime || last.renderTime || last.loadTime || 0);
      });
      let clsValue = 0;
      const clsObserver = new PerformanceObserver((list) => {
        for (const entry of list.getEntries() as (PerformanceEntry & { value: number; hadRecentInput: boolean })[]) {
          if (!entry.hadRecentInput) clsValue += entry.value;
        }
        value.cls = Math.round(clsValue * 1000) / 1000;
      });
      let maxInp = 0;
      const inpObserver = new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          if (entry.duration > maxInp) maxInp = entry.duration;
        }
        if (maxInp) value.inp = Math.round(maxInp);
      });
      const longObserver = new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) { value.longTasks++; value.longTaskTime += Math.round(entry.duration); }
      });
      try { lcpObserver.observe({ type: 'largest-contentful-paint', buffered: true }); } catch { /* no soportado */ }
      try { clsObserver.observe({ type: 'layout-shift', buffered: true }); } catch { /* no soportado */ }
      try { inpObserver.observe({ type: 'event', buffered: true, durationThreshold: 16 } as PerformanceObserverInit); } catch { /* no soportado */ }
      try { longObserver.observe({ type: 'longtask', buffered: true }); } catch { /* no soportado */ }
      setTimeout(() => {
        lcpObserver.disconnect();
        clsObserver.disconnect();
        try { inpObserver.disconnect(); } catch { /* no soportado */ }
        longObserver.disconnect();
        resolve(value);
      }, OBSERVATION_MS);
    } catch {
      resolve(value);
    }
  });

  let serviceWorker = !!(navigator.serviceWorker && navigator.serviceWorker.controller);
  try {
    if (!serviceWorker && navigator.serviceWorker) {
      serviceWorker = (await navigator.serviceWorker.getRegistrations()).length > 0;
    }
  } catch { /* algunos contextos lo bloquean */ }

  return {
    url: location.href,
    title: document.title,
    description: meta('meta[name="description"]'),
    language: document.documentElement.lang,
    dir: document.documentElement.dir || document.body?.dir || '',
    canonical: document.querySelector<HTMLLinkElement>('link[rel="canonical"]')?.href ?? '',
    charset: document.characterSet,
    doctype,
    quirksMode: document.compatMode === 'BackCompat',
    metaGenerator: meta('meta[name="generator"]'),
    viewportContent,
    viewportBlocksZoom: /user-scalable\s*=\s*(no|0)/i.test(viewportContent) || /maximum-scale\s*=\s*1(\.0)?\b/i.test(viewportContent),
    serviceWorker,
    manifest: document.querySelector<HTMLLinkElement>('link[rel="manifest"]')?.href ?? '',
    openGraph,
    headings: {
      h1: [...document.querySelectorAll('h1')].map((item) => item.textContent?.trim() ?? '').filter(Boolean),
      h2: [...document.querySelectorAll('h2')].map((item) => item.textContent?.trim() ?? '').filter(Boolean),
      h3: [...document.querySelectorAll('h3')].map((item) => item.textContent?.trim() ?? '').filter(Boolean),
    },
    headingOrderJumps,
    viewport: { width: innerWidth, height: innerHeight, devicePixelRatio },
    dom: { nodes: document.querySelectorAll('*').length, maxDepth: depthIterative(document.documentElement), duplicateIds, iframes: iframes.length, crossOriginIframesNoSandbox },
    links: {
      total: links.length,
      external: links.filter((item) => !sameOrigin(item.href)).length,
      empty: links.filter((item) => !`${item.textContent ?? ''}${item.getAttribute('aria-label') ?? ''}${item.querySelector('img')?.alt ?? ''}`.trim()).length,
      insecure: links.filter((item) => /^http:\/\//i.test(item.href)).length,
      unsafeBlank: links.filter((item) => item.target === '_blank' && !item.relList.contains('noopener') && !item.relList.contains('noreferrer')).length,
      jsUrl: links.filter((item) => /^javascript:/i.test(item.getAttribute('href') ?? '')).length,
    },
    images: { total: images.length, missingAlt: images.filter((item) => !item.hasAttribute('alt')).length },
    forms: document.forms.length,
    scripts,
    stylesheets,
    resources: { total: resources.length, externalDomains, transferSize: resources.reduce((sum, item) => sum + (item.transferSize || 0), 0) },
    performance: {
      domContentLoaded: navigation ? Math.max(0, Math.round(navigation.domContentLoadedEventEnd - navigation.startTime)) : 0,
      load: navigation ? Math.max(0, Math.round(navigation.loadEventEnd - navigation.startTime)) : 0,
      ttfb: vitals.ttfb,
      fcp: vitals.fcp,
      lcp: vitals.lcp,
      cls: vitals.cls,
      inp: vitals.inp,
      observationMs: vitals.observationMs,
      longTasks: vitals.longTasks,
      longTaskTime: vitals.longTaskTime,
      jsHeapUsedMb: memory ? Math.round(memory.usedJSHeapSize / 1024 / 1024) : null,
      jsHeapLimitMb: memory ? Math.round(memory.jsHeapSizeLimit / 1024 / 1024) : null,
      renderBlocking,
      resourceByType,
      thirdPartyBytes,
      largestResources,
    },
    a11y: {
      landmarks: {
        main: document.querySelectorAll('main, [role="main"]').length,
        nav: document.querySelectorAll('nav, [role="navigation"]').length,
        header: document.querySelectorAll('body header, [role="banner"]').length,
        footer: document.querySelectorAll('body footer, [role="contentinfo"]').length,
      },
      controlsNoName,
      inputsNoLabel,
      positiveTabindex,
      skipLink,
      ariaRefsBroken,
      autofocus,
    },
    quality: { deprecatedTags, inlineEventHandlers, inlineStyles, scriptsNoSri },
    tech: { frameworks: tech.frameworks, analytics: tech.analytics, cdns: tech.cdns, libraries: tech.libraries },
    fonts: { count: fontFamilies.length, families: fontFamilies, providers: fontProviders },
    security: {
      mixedContent,
      passwordFormsOnHttp: location.protocol === 'http:' ? document.querySelectorAll('form input[type="password"]').length : 0,
      formsToHttp,
    },
    cookiesClient: document.cookie ? document.cookie.split(';').filter(Boolean).length : 0,
    localStorage: readStorage(localStorage),
    sessionStorage: readStorage(sessionStorage),
  };
}

function maskRecord(raw: Record<string, string> | undefined): Record<string, string> {
  if (!raw || typeof raw !== 'object') return {};
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(raw)) {
    try {
      if (isSensitiveStorageKey(key)) {
        out[key] = MASKED_STORAGE_VALUE;
        continue;
      }
      out[key] = maskStorageValue(key, value).value;
    } catch {
      out[key] = typeof value === 'string' ? value : '';
    }
  }
  return out;
}

export function InspectorTool() {
  const l = useLocalized();
  const [data, setData] = useState<PageInspection | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [view, setView] = useState<InspectView>('summary');
  const [onlyIssues, setOnlyIssues] = useState(false);

  const findings = useMemo(() => (data ? sortFindings(auditPage(data)) : []), [data]);
  const score = calculatePageScore(findings);
  const categoryScores = useMemo(() => scoreByCategory(findings), [findings]);
  const markdown = useMemo(() => (data ? buildMarkdown(data, findings, score, l) : ''), [data, findings, score, l]);
  const jsonExport = useMemo(() => (data ? JSON.stringify(data, null, 2) : ''), [data]);
  const visibleFindings = findings
    .filter((finding) => view === 'summary' || finding.category === view)
    .filter((finding) => !onlyIssues || finding.status === 'error' || finding.status === 'warning');

  const inspect = async () => {
    setLoading(true);
    setError('');
    try {
      const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
      if (!tab?.id || !tab.url || isProtectedPageUrl(tab.url)) {
        if (tab?.url && isStoreListingUrl(tab.url)) throw new Error(explainInjectionError({ message: 'chromewebstore' }).es);
        throw new Error(l('Esta página está protegida por el navegador y no puede inspeccionarse.', 'This page is protected by the browser and cannot be inspected.'));
      }
      const results = await browser.scripting.executeScript({ target: { tabId: tab.id }, func: collectPageData });
      const pageData = results[0]?.result as PageData | undefined;
      if (!pageData) throw new Error(l('La página no devolvió datos para la inspección.', 'The page did not return inspection data.'));

      try {
        const main = await browser.scripting.executeScript({ target: { tabId: tab.id }, world: 'MAIN', func: collectMainWorldTech });
        const tech = main[0]?.result as { frameworks: string[]; libraries: string[]; analytics: string[] } | undefined;
        if (tech) {
          pageData.tech.frameworks = [...new Set([...pageData.tech.frameworks, ...tech.frameworks])];
          pageData.tech.libraries = [...new Set([...pageData.tech.libraries, ...tech.libraries])];
          pageData.tech.analytics = [...new Set([...pageData.tech.analytics, ...tech.analytics])];
        }
      } catch { /* el mundo MAIN puede estar bloqueado por CSP; la detección por DOM sigue disponible */ }

      let probe = emptyProbe;
      try {
        probe = (await browser.runtime.sendMessage({ type: 'inspect:probe', url: pageData.url })) as InspectProbe;
      } catch { /* el sondeo de red es opcional */ }

      setData({ ...pageData, localStorage: maskRecord(pageData.localStorage), sessionStorage: maskRecord(pageData.sessionStorage), probe: probe ?? emptyProbe });
      setView('summary');
      setOnlyIssues(false);
    } catch (reason) {
      setData(null);
      setError(explainInjectionError(reason).es);
    } finally {
      setLoading(false);
    }
  };

  const downloadMarkdown = () => {
    if (!data || !markdown) return;
    downloadText(markdown, buildAuditFilename('inspector', data.url, 'md'), 'text/markdown');
  };
  const downloadJson = () => {
    if (!data || !jsonExport) return;
    downloadText(jsonExport, buildAuditFilename('inspector', data.url, 'json'), 'application/json');
  };

  return <>
    <ToolHeader
      title={l('Inspector de página', 'Page Inspector')}
      description={l('Radiografía técnica de la pestaña activa: rendimiento, accesibilidad, cabeceras de seguridad, cookies, calidad del DOM y stack detectado.', 'Technical snapshot of the active tab: performance, accessibility, security headers, cookies, DOM quality, and detected stack.')}
      actions={<div className="flex flex-wrap gap-2">
        {data && <CopyButton value={markdown} label={l('Copiar informe', 'Copy report')}/>}
        {data && <button className="btn-secondary" onClick={downloadMarkdown}><Download size={16}/>{l('MD', 'MD')}</button>}
        {data && <button className="btn-secondary" onClick={downloadJson}><Download size={16}/>JSON</button>}
        <button className="btn-primary" onClick={() => void inspect()} disabled={loading}>{loading ? <RefreshCw className="animate-spin" size={16}/> : <ScanSearch size={16}/>}{loading ? l('Inspeccionando…', 'Inspecting…') : l('Inspeccionar pestaña', 'Inspect tab')}</button>
      </div>}
    />
    {error && <ErrorMessage message={error}/>}
    {!data && !error && <div className="rounded-2xl border border-dashed border-slate-300 py-20 text-center dark:border-slate-700"><ScanSearch className="mx-auto mb-3 text-slate-400" size={36}/><p className="font-semibold">{l('Listo para inspeccionar', 'Ready to inspect')}</p><p className="mt-1 text-sm text-slate-500">{l('No se accede a la página hasta que lo solicites.', 'The page is not touched until you ask.')}</p></div>}
    {data && <div className="space-y-4">
      <section className="card grid gap-5 p-5 sm:grid-cols-[auto_1fr] sm:items-center">
        <Score value={score}/>
        <div className="min-w-0">
          <h2 className="truncate text-lg font-bold">{data.title || l('Sin título', 'Untitled')}</h2>
          <a className="mt-1 flex items-center gap-1 break-all text-sm text-brand-600 hover:underline" href={data.url} target="_blank" rel="noreferrer">{data.url}<ExternalLink className="shrink-0" size={13}/></a>
          <p className="mt-2 text-xs text-slate-500">{data.description || l('Sin meta description', 'No meta description')}</p>
          {!data.probe.fetched && <p className="mt-1 text-xs text-amber-600">{l('El sondeo de cabeceras falló: las reglas de seguridad basadas en cabeceras quedan como informativas.', 'Header probe failed: header-based security rules stay informational.')}</p>}
        </div>
      </section>

      <div className="grid grid-cols-3 gap-3">{statusCount(l('Errores', 'Errors'), findings, 'error')}{statusCount(l('Advertencias', 'Warnings'), findings, 'warning')}{statusCount(l('Aprobados', 'Passed'), findings, 'passed')}</div>
      <section className="grid grid-cols-2 gap-2 sm:grid-cols-5">{categoryScores.map((entry) => <CategoryScore key={entry.category} entry={entry} l={l}/>)}</section>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <nav aria-label={l('Secciones', 'Sections')} className="flex gap-1.5 overflow-x-auto pb-1">{VIEWS.map((item) => <button key={item} onClick={() => setView(item)} className={`shrink-0 rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${view === item ? 'bg-brand-600 text-white' : 'border border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-slate-800 dark:text-slate-300 dark:hover:bg-slate-800'}`}>{viewLabel(item, l)}</button>)}</nav>
        <label className="flex shrink-0 items-center gap-2 text-sm text-slate-600 dark:text-slate-300"><input type="checkbox" className="accent-brand-600" checked={onlyIssues} onChange={(event) => setOnlyIssues(event.target.checked)}/>{l('Solo problemas', 'Issues only')}</label>
      </div>

      <section className="space-y-3" aria-label={l('Hallazgos', 'Findings')}>
        {visibleFindings.length ? visibleFindings.map((finding) => <FindingCard finding={finding} key={finding.id} l={l}/>) : <p className="card p-4 text-sm text-slate-400">{l('Sin hallazgos para este filtro.', 'No findings for this filter.')}</p>}
      </section>

      {view === 'summary' && <>
        <RawMetrics data={data} l={l}/>
        <PerfBreakdown data={data} l={l}/>
        <TechPanel data={data} l={l}/>
        <CookiePanel probe={data.probe} clientCount={data.cookiesClient} l={l}/>
        {data.resources.externalDomains.length > 0 && <section className="card p-4"><h2 className="mb-3 font-bold">{l('Dominios de recursos externos', 'External resource domains')}</h2><div className="flex flex-wrap gap-2">{data.resources.externalDomains.map((domain) => <span className="rounded-lg bg-slate-100 px-2.5 py-1 font-mono text-xs dark:bg-slate-800" key={domain}>{domain}</span>)}</div></section>}
        <DataSection title={l('Local storage (valores sensibles ocultos)', 'Local storage (sensitive values masked)')} data={data.localStorage}/>
        <DataSection title={l('Session storage (valores sensibles ocultos)', 'Session storage (sensitive values masked)')} data={data.sessionStorage}/>
      </>}
    </div>}
  </>;
}

function Score({ value }: { value: number }) {
  const tone = value >= 85 ? 'text-emerald-600 border-emerald-200 bg-emerald-50 dark:border-emerald-500/30 dark:bg-emerald-500/10' : value >= 60 ? 'text-amber-600 border-amber-200 bg-amber-50 dark:border-amber-500/30 dark:bg-amber-500/10' : 'text-red-600 border-red-200 bg-red-50 dark:border-red-500/30 dark:bg-red-500/10';
  return <div className={`grid size-20 shrink-0 place-items-center rounded-full border-4 ${tone}`}><div className="text-center"><strong className="block font-mono text-2xl leading-none">{value}</strong><span className="text-[10px] font-medium uppercase tracking-wide">de 100</span></div></div>;
}

function CategoryScore({ entry, l }: { entry: { category: InspectCategory; score: number; count: number }; l: LocalizeFn }) {
  const tone = entry.score >= 85 ? 'text-emerald-600' : entry.score >= 60 ? 'text-amber-600' : 'text-red-600';
  return <div className="rounded-xl bg-slate-50 p-3 text-center dark:bg-slate-800/60"><span className="text-xs text-slate-500">{l(...CATEGORY_LABEL[entry.category])}</span><p className={`mt-1 font-mono text-lg font-bold ${tone}`}>{entry.count ? entry.score : '—'}</p></div>;
}

function statusCount(label: string, findings: PageFinding[], status: PageFinding['status']) {
  const value = findings.filter((finding) => finding.status === status).length;
  const tone = status === 'error' ? 'text-red-600' : status === 'warning' ? 'text-amber-600' : 'text-emerald-600';
  return <div className="card p-3 text-center"><strong className={`text-2xl ${tone}`}>{value}</strong><p className="text-xs text-slate-500">{label}</p></div>;
}

type LocalizeFn = (es: string, en: string) => string;

function FindingCard({ finding, l }: { finding: PageFinding; l: LocalizeFn }) {
  const Icon = finding.status === 'passed' ? CheckCircle2 : finding.status === 'warning' ? AlertTriangle : finding.status === 'info' ? Info : XCircle;
  const tone = finding.status === 'passed' ? 'border-emerald-200/80 text-emerald-600 dark:border-emerald-500/20'
    : finding.status === 'warning' ? 'border-amber-200/80 text-amber-600 dark:border-amber-500/20'
    : finding.status === 'info' ? 'border-slate-200 text-slate-500 dark:border-slate-700'
    : 'border-red-200/80 text-red-600 dark:border-red-500/20';
  return <article className={`card border p-4 ${tone}`}>
    <div className="flex items-start gap-3">
      <Icon className="mt-0.5 shrink-0" size={19}/>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-bold text-slate-900 dark:text-white">{finding.title}</h3>
          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold uppercase text-slate-500 dark:bg-white/10">{finding.category}{finding.weight > 0 ? ` · peso ${finding.weight}` : ''}</span>
        </div>
        <p className="mt-1 break-words text-sm text-slate-600 dark:text-slate-300">{finding.detail}</p>
        {finding.status !== 'passed' && finding.weight > 0 && <p className="mt-2 text-xs text-slate-500"><b>{l('Cómo mejorarlo:', 'How to fix:')}</b> {finding.recommendation}</p>}
        {finding.docsUrl && <a className="mt-2 inline-flex items-center gap-1 text-xs text-brand-600 hover:underline" href={finding.docsUrl} target="_blank" rel="noreferrer">{l('Documentación', 'Documentation')}<ExternalLink size={11}/></a>}
      </div>
    </div>
  </article>;
}

function RawMetrics({ data, l }: { data: PageInspection; l: LocalizeFn }) {
  return <>
    <section><h2 className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-400">{l('Documento y DOM', 'Document & DOM')}</h2><div className="grid grid-cols-2 gap-3 sm:grid-cols-4">{metric(l('Nodos DOM', 'DOM nodes'), data.dom.nodes)}{metric(l('Profundidad', 'Depth'), data.dom.maxDepth, data.dom.maxDepth > 32)}{metric(l('IDs duplicados', 'Duplicate IDs'), data.dom.duplicateIds.length, true)}{metric('Iframes', data.dom.iframes)}{metric(l('Formularios', 'Forms'), data.forms)}{metric('Viewport', `${data.viewport.width}×${data.viewport.height}`)}{metric('DPR', data.viewport.devicePixelRatio)}{metric(l('Imágenes sin alt', 'Images without alt'), data.images.missingAlt, true)}</div></section>
    <section><h2 className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-400">{l('Recursos y rendimiento', 'Resources & performance')}</h2><div className="grid grid-cols-2 gap-3 sm:grid-cols-4">{metric(l('Recursos', 'Resources'), data.resources.total)}{metric(l('Transferido', 'Transferred'), formatBytes(data.resources.transferSize))}{metric('TTFB', data.performance.ttfb === null ? '—' : `${data.performance.ttfb} ms`, (data.performance.ttfb ?? 0) > 800)}{metric('LCP', data.performance.lcp === null ? '—' : `${data.performance.lcp} ms`, (data.performance.lcp ?? 0) > 2500)}{metric('DOMContentLoaded', `${data.performance.domContentLoaded} ms`, data.performance.domContentLoaded > 2500)}{metric(l('Carga', 'Load'), `${data.performance.load} ms`, data.performance.load > 4000)}{metric(l('Tareas largas', 'Long tasks'), data.performance.longTasks, data.performance.longTasks > 0)}{metric('Heap JS', data.performance.jsHeapUsedMb === null ? '—' : `${data.performance.jsHeapUsedMb} MB`, (data.performance.jsHeapUsedMb ?? 0) > 50)}</div></section>
    <section><h2 className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-400">{l('Enlaces y seguridad', 'Links & security')}</h2><div className="grid grid-cols-2 gap-3 sm:grid-cols-4">{metric(l('Enlaces', 'Links'), data.links.total)}{metric(l('Externos', 'External'), data.links.external)}{metric(l('Sin nombre', 'Unnamed'), data.links.empty, true)}{metric('HTTP', data.links.insecure, true)}{metric('target=_blank', data.links.unsafeBlank, true)}{metric(l('Contenido mixto', 'Mixed content'), data.security.mixedContent, true)}{metric(l('Password sobre HTTP', 'Password over HTTP'), data.security.passwordFormsOnHttp, true)}{metric('Cookies', data.probe.cookiesAvailable ? data.probe.cookies.length : data.cookiesClient)}</div></section>
  </>;
}

function PerfBreakdown({ data, l }: { data: PageInspection; l: LocalizeFn }) {
  const perf = data.performance;
  const max = Math.max(1, ...perf.resourceByType.map((entry) => entry.bytes));
  return <section className="card p-4">
    <h2 className="mb-3 font-bold">{l('Desglose de recursos', 'Resource breakdown')}</h2>
    <div className="space-y-1.5">{perf.resourceByType.map((entry) => <div className="flex items-center gap-3 text-xs" key={entry.type}>
      <span className="w-12 shrink-0 font-mono uppercase text-slate-500">{entry.type}</span>
      <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800"><div className="h-full rounded-full bg-brand-500" style={{ width: `${Math.round((entry.bytes / max) * 100)}%` }}/></div>
      <span className="w-24 shrink-0 text-right tabular-nums text-slate-500">{entry.count} · {formatBytes(entry.bytes)}</span>
    </div>)}</div>
    {perf.largestResources.length > 0 && <>
      <h3 className="mb-2 mt-4 text-xs font-bold uppercase tracking-wide text-slate-400">{l('Recursos más pesados', 'Heaviest resources')}</h3>
      <ul className="space-y-1 text-xs">{perf.largestResources.map((resource, index) => <li className="flex items-center justify-between gap-3 rounded-lg bg-slate-50 px-3 py-1.5 dark:bg-slate-800/60" key={`${resource.url}-${index}`}>
        <span className="truncate font-mono">{resource.url}</span>
        <span className="shrink-0 tabular-nums text-slate-500">{formatBytes(resource.bytes)} · {resource.durationMs} ms</span>
      </li>)}</ul>
    </>}
  </section>;
}

function TechPanel({ data, l }: { data: PageInspection; l: LocalizeFn }) {
  const groups: [string, string[]][] = [
    ['Frameworks', data.tech.frameworks],
    [l('Librerías', 'Libraries'), data.tech.libraries],
    [l('Analítica', 'Analytics'), data.tech.analytics],
    ['CDN', data.tech.cdns],
    [l('Fuentes', 'Fonts'), data.fonts.families.slice(0, 10)],
    [l('Proveedores de fuentes', 'Font providers'), data.fonts.providers],
  ];
  return <section className="card p-4">
    <h2 className="mb-3 font-bold">{l('Stack detectado', 'Detected stack')}</h2>
    <div className="grid gap-3 sm:grid-cols-2">
      {groups.filter(([, values]) => values.length).map(([label, values]) => <div key={label}>
        <p className="text-xs font-bold text-slate-500">{label}</p>
        <div className="mt-1 flex flex-wrap gap-1.5">{values.map((value) => <span className="rounded-lg bg-slate-100 px-2 py-0.5 text-xs dark:bg-slate-800" key={value}>{value}</span>)}</div>
      </div>)}
    </div>
    <p className="mt-3 text-xs text-slate-500">{data.metaGenerator && `generator: ${data.metaGenerator} · `}Service worker: {data.serviceWorker ? l('sí', 'yes') : 'no'} · Manifest: {data.manifest ? l('sí', 'yes') : 'no'} · DOCTYPE: {data.doctype}{data.quirksMode ? ' (quirks mode)' : ''}</p>
  </section>;
}

function CookiePanel({ probe, clientCount, l }: { probe: InspectProbe; clientCount: number; l: LocalizeFn }) {
  if (!probe.cookiesAvailable) {
    return <section className="card p-4"><h2 className="mb-2 font-bold">Cookies</h2><p className="text-sm text-slate-400">{l(`No se pudo leer el almacén de cookies. Visibles para JS: ${clientCount}.`, `Could not read the cookie store. JS-visible: ${clientCount}.`)}</p></section>;
  }
  return <section className="card p-4">
    <h2 className="mb-3 font-bold">Cookies ({probe.cookies.length})</h2>
    {probe.cookies.length ? <div className="overflow-x-auto"><table className="w-full text-left text-xs">
      <thead className="text-slate-500"><tr><th className="pb-2 pr-3 font-semibold">{l('Nombre', 'Name')}</th><th className="pb-2 pr-3 font-semibold">{l('Dominio', 'Domain')}</th><th className="pb-2 pr-3 font-semibold">Secure</th><th className="pb-2 pr-3 font-semibold">HttpOnly</th><th className="pb-2 pr-3 font-semibold">SameSite</th><th className="pb-2 font-semibold">{l('Sesión', 'Session')}</th></tr></thead>
      <tbody className="font-mono">{probe.cookies.map((cookie) => <tr className="border-t border-slate-100 dark:border-slate-800" key={`${cookie.domain}-${cookie.name}`}>
        <td className="py-1.5 pr-3">{cookie.name}</td>
        <td className="py-1.5 pr-3 text-slate-500">{cookie.domain}</td>
        <td className={`py-1.5 pr-3 ${cookie.secure ? 'text-emerald-600' : 'text-amber-600'}`}>{cookie.secure ? l('sí', 'yes') : 'no'}</td>
        <td className="py-1.5 pr-3 text-slate-500">{cookie.httpOnly ? l('sí', 'yes') : 'no'}</td>
        <td className={`py-1.5 pr-3 ${cookie.sameSite && cookie.sameSite !== 'no_restriction' ? 'text-emerald-600' : 'text-amber-600'}`}>{cookie.sameSite || '—'}</td>
        <td className="py-1.5 text-slate-500">{cookie.session ? l('sí', 'yes') : 'no'}</td>
      </tr>)}</tbody>
    </table></div> : <p className="text-sm text-slate-400">{l('La página no tiene cookies.', 'The page has no cookies.')}</p>}
  </section>;
}

function metric(label: string, value: number | string, alert = false) {
  const showAlert = alert && (typeof value === 'string' ? value !== '—' && value !== '0' : value > 0);
  return <div className="rounded-xl bg-slate-50 p-3 dark:bg-slate-800/60"><span className="text-xs text-slate-500">{label}</span><p className={`mt-1 text-xl font-bold ${showAlert ? 'text-amber-600' : ''}`}>{value}</p></div>;
}

function DataSection({ title, data }: { title: string; data: Record<string, string> }) {
  return <section className="card p-4"><h2 className="mb-3 font-bold">{title}</h2>{Object.keys(data).length ? <dl className="space-y-2">{Object.entries(data).map(([key, value]) => <div className="rounded-lg bg-slate-50 px-3 py-2 text-sm dark:bg-slate-800/60" key={key}><dt className="font-semibold">{key}</dt><dd className="mt-1 break-all font-mono text-xs text-slate-500">{value}</dd></div>)}</dl> : <p className="text-sm text-slate-400">Sin datos accesibles.</p>}</section>;
}

function buildMarkdown(data: PageInspection, findings: PageFinding[], score: number, l: LocalizeFn): string {
  const icon: Record<PageFinding['status'], string> = { error: '❌', warning: '⚠️', info: 'ℹ️', passed: '✅' };
  const lines = [
    `# Page Inspector — ${data.url}`,
    '',
    l(`**Puntuación:** ${score}/100`, `**Score:** ${score}/100`),
    `**Rendimiento:** TTFB ${data.performance.ttfb ?? '—'} ms · LCP ${data.performance.lcp ?? '—'} ms · CLS ${data.performance.cls ?? '—'} · INP ${data.performance.inp ?? '—'}${typeof data.performance.inp === 'number' ? ' ms' : ''} · ${formatBytes(data.resources.transferSize)} en ${data.resources.total} recursos`,
    `**Stack:** ${[...data.tech.frameworks, ...data.tech.libraries].join(', ') || '—'}`,
    `**Cabeceras:** CSP ${data.probe.headers.csp ? l('sí', 'yes') : 'no'} · HSTS ${data.probe.headers.hsts ? l('sí', 'yes') : 'no'} · X-Frame-Options ${data.probe.headers.xFrameOptions || 'no'}`,
    '',
    l('## Hallazgos', '## Findings'),
    '',
  ];
  for (const finding of findings) {
    lines.push(`- ${icon[finding.status]} **${finding.title}** (${finding.category}) — ${finding.detail}`);
    if (finding.status !== 'passed' && finding.weight > 0) lines.push(`  - ${l('Cómo mejorarlo:', 'How to fix:')} ${finding.recommendation}`);
  }
  return lines.join('\n');
}
