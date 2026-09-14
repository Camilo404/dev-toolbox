import { AlertTriangle, CheckCircle2, Download, ExternalLink, Info, RefreshCw, SearchCheck, XCircle } from 'lucide-react';
import { useMemo, useState } from 'react';
import { explainInjectionError, isProtectedPageUrl, isStoreListingUrl } from '@/shared/browserPages';
import { downloadText } from '@/shared/download';
import { useLocalized } from '@/shared/i18n';
import { auditSeo, calculateSeoScore, scoreByCategory, sortFindings } from '@/shared/seoAudit';
import {
  SERP_DESC_FONT_PX,
  SERP_DESC_MAX_PX,
  SERP_TITLE_FONT_PX,
  SERP_TITLE_MAX_PX,
  descriptionWidthPx,
  titleWidthPx,
  truncateToPx,
} from '@/shared/seoPixels';
import { buildAuditFilename } from '@/shared/socialMeta';
import type { SeoCategory, SeoFinding, SeoPageData, SeoProbe, SeoSnapshot } from '@/shared/types';
import { CopyButton, ErrorMessage, ToolHeader } from '@/shared/ui';
import {
  buildSocialPreviewExport,
  buildSocialPreviewFilename,
  findMissingOpenGraph,
  findMissingTwitter,
  resolveSocialPreviews,
  truncateText,
} from './socialPreview';

type SeoView = 'summary' | SeoCategory;

const SEO_VIEWS: SeoView[] = ['summary', 'essential', 'content', 'technical', 'social', 'ai'];

const SEO_CATEGORY_LABEL: Record<SeoCategory, readonly [string, string]> = {
  essential: ['Esencial', 'Essential'],
  content: ['Contenido', 'Content'],
  technical: ['Técnico', 'Technical'],
  social: ['Social', 'Social'],
  ai: ['IA', 'AI'],
};

function seoViewLabel(view: SeoView, l: LocalizeFn): string {
  return view === 'summary' ? l('Resumen', 'Summary') : l(...SEO_CATEGORY_LABEL[view]);
}

const emptyProbe: SeoProbe = {
  fetched: false,
  http: { status: 0, redirected: false, finalUrl: '', headers: { xRobotsTag: '', hsts: false, contentEncoding: '', contentType: '', cacheControl: '', server: '' } },
  robotsTxt: { found: false, fetchError: '', blocksThisUrl: false, sitemaps: [], blockedAiBots: [] },
  sitemap: { found: false, valid: false, includesThisUrl: false, urlCount: 0 },
  llmsTxt: { found: false },
  rawWordCount: 0,
};

async function collectPageData(): Promise<SeoPageData> {
  const meta = (selector: string) => document.querySelector<HTMLMetaElement>(selector)?.content.trim() ?? '';
  const collectMeta = (attribute: 'name' | 'property', prefix: string) => {
    const values: Record<string, string> = {};
    document.querySelectorAll<HTMLMetaElement>(`meta[${attribute}^="${prefix}"]`).forEach((item) => {
      const key = item.getAttribute(attribute)?.toLowerCase();
      if (key) values[key] = item.content.trim();
    });
    return values;
  };

  const DEPRECATED = ['FAQPage', 'HowTo', 'ClaimReview', 'Course', 'EstimatedSalary', 'LearningVideo', 'SpecialAnnouncement', 'VehicleListing'];
  const REQUIRED: Record<string, string[]> = {
    Article: ['headline'], NewsArticle: ['headline'], BlogPosting: ['headline'],
    Product: ['name', 'image'], Recipe: ['name', 'image'], Event: ['name', 'startDate', 'location'],
    JobPosting: ['title', 'datePosted', 'hiringOrganization'], VideoObject: ['name', 'thumbnailUrl', 'uploadDate'],
    Organization: ['name'], LocalBusiness: ['name'], BreadcrumbList: ['itemListElement'], Review: ['reviewRating'],
  };

  const schemaTypes = (value: unknown): string[] => {
    if (!value || typeof value !== 'object') return [];
    if (Array.isArray(value)) return value.flatMap(schemaTypes);
    const item = value as Record<string, unknown>;
    const own = typeof item['@type'] === 'string'
      ? [item['@type'] as string]
      : Array.isArray(item['@type']) ? (item['@type'] as unknown[]).filter((type): type is string => typeof type === 'string') : [];
    return [...own, ...schemaTypes(item['@graph'])];
  };
  const schemaNodes = (value: unknown): Record<string, unknown>[] => {
    if (!value || typeof value !== 'object') return [];
    if (Array.isArray(value)) return value.flatMap(schemaNodes);
    const node = value as Record<string, unknown>;
    const nested = ['@graph', 'itemListElement', 'mainEntity', 'author', 'publisher', 'offers', 'itemReviewed', 'about']
      .flatMap((key) => (node[key] ? schemaNodes(node[key]) : []));
    return [...(node['@type'] ? [node] : []), ...nested];
  };
  const typeList = (node: Record<string, unknown>): string[] =>
    typeof node['@type'] === 'string' ? [node['@type'] as string]
      : Array.isArray(node['@type']) ? (node['@type'] as unknown[]).filter((t): t is string => typeof t === 'string') : [];

  const jsonLd = [...document.querySelectorAll<HTMLScriptElement>('script[type="application/ld+json"]')].map((script) => {
    try {
      const parsed: unknown = JSON.parse(script.textContent ?? '');
      const nodes = schemaNodes(parsed);
      const deprecated = [...new Set(nodes.flatMap(typeList).filter((type) => DEPRECATED.includes(type)))];
      const missingProps: string[] = [];
      for (const node of nodes) {
        for (const type of typeList(node)) {
          for (const prop of REQUIRED[type] ?? []) {
            if (node[prop] === undefined) missingProps.push(`${type}.${prop}`);
          }
          if (type === 'Product' && node.offers === undefined && node.review === undefined && node.aggregateRating === undefined) {
            missingProps.push('Product.offers');
          }
        }
      }
      return { valid: true, types: [...new Set(schemaTypes(parsed))], error: '', deprecated, missingProps: [...new Set(missingProps)] };
    } catch (reason) {
      return { valid: false, types: [], error: reason instanceof Error ? reason.message : 'JSON inválido', deprecated: [], missingProps: [] };
    }
  });

  const links = [...document.querySelectorAll<HTMLAnchorElement>('a')];
  const images = [...document.images];
  const headings = [...document.querySelectorAll<HTMLHeadingElement>('h1,h2,h3,h4,h5,h6')].map((item) => ({
    level: Number(item.tagName.slice(1)),
    text: item.textContent?.trim() ?? '',
  }));
  const isInternal = (link: HTMLAnchorElement) => {
    try { return new URL(link.href).origin === location.origin; } catch { return false; }
  };
  const linkName = (link: HTMLAnchorElement) =>
    `${link.textContent ?? ''}${link.getAttribute('aria-label') ?? ''}${link.querySelector('img')?.alt ?? ''}`.trim();
  const GENERIC = ['aqui', 'aquí', 'clic aqui', 'clic aquí', 'click aqui', 'click aquí', 'leer mas', 'leer más', 'ver mas', 'ver más', 'saber mas', 'saber más', 'mas informacion', 'más información', 'more', 'read more', 'learn more', 'click here', 'here', 'link', 'este enlace', 'enlace'];
  const isGeneric = (link: HTMLAnchorElement) => GENERIC.includes(linkName(link).toLowerCase().replace(/\s+/g, ' '));
  const insecure = [
    ...[...links].map((el) => el.getAttribute('href')),
    ...[...document.querySelectorAll('img[src],script[src],link[href]')].map((el) => el.getAttribute('src') ?? el.getAttribute('href')),
  ].filter((value) => value && value.startsWith('http://')).length;

  const isNextGen = (image: HTMLImageElement) => /\.(webp|avif)(?:$|[?#])/i.test(image.currentSrc || image.src);

  const canonicalLinks = [...document.querySelectorAll<HTMLLinkElement>('link[rel="canonical"]')];
  const headHtml = (document.head?.innerHTML ?? '').slice(0, 1024).toLowerCase();
  const viewport = meta('meta[name="viewport"]');

  const bodyText = (document.body?.innerText ?? '').trim();
  const wordCount = bodyText.split(/\s+/).filter(Boolean).length;
  const htmlLength = document.documentElement.outerHTML.length || 1;

  let domDepth = 0;
  try {
    const stack: { element: Element; depth: number }[] = [{ element: document.documentElement, depth: 1 }];
    while (stack.length) {
      const current = stack.pop()!;
      if (current.depth > domDepth) domDepth = current.depth;
      const children = current.element.children;
      for (let index = 0; index < children.length; index++) {
        stack.push({ element: children[index] as Element, depth: current.depth + 1 });
      }
    }
  } catch { /* árboles patológicos */ }

  const ldParsed = [...document.querySelectorAll<HTMLScriptElement>('script[type="application/ld+json"]')]
    .flatMap((script) => { try { return schemaNodes(JSON.parse(script.textContent ?? '')); } catch { return []; } });
  const readField = (field: string) => {
    for (const node of ldParsed) {
      const value = node[field];
      if (typeof value === 'string' && value.trim()) return value.trim();
      if (value && typeof value === 'object') {
        const name = (value as Record<string, unknown>).name;
        if (typeof name === 'string' && name.trim()) return name.trim();
      }
    }
    return '';
  };

  const author = meta('meta[name="author"]')
    || document.querySelector('[rel="author"]')?.textContent?.trim()
    || readField('author');
  const publishedDate = meta('meta[property="article:published_time"]')
    || readField('datePublished')
    || document.querySelector<HTMLTimeElement>('time[datetime]')?.getAttribute('datetime')?.trim()
    || '';
  const modifiedDate = meta('meta[property="article:modified_time"]') || readField('dateModified') || '';

  const breadcrumb = jsonLd.some((block) => block.types.includes('BreadcrumbList'))
    || !!document.querySelector('[aria-label*="breadcrumb" i], [class*="breadcrumb" i], nav ol[itemtype*="BreadcrumbList" i]');

  const vitals = await new Promise<SeoPageData['vitals']>((resolve) => {
    const value: SeoPageData['vitals'] = { lcp: null, cls: null, inp: null, fcp: null, ttfb: null };
    try {
      const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
      if (nav) value.ttfb = Math.round(nav.responseStart);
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
      try { lcpObserver.observe({ type: 'largest-contentful-paint', buffered: true }); } catch { /* no soportado */ }
      try { clsObserver.observe({ type: 'layout-shift', buffered: true }); } catch { /* no soportado */ }
      try { inpObserver.observe({ type: 'event', buffered: true, durationThreshold: 16 } as PerformanceObserverInit); } catch { /* no soportado */ }

      setTimeout(() => {
        lcpObserver.disconnect();
        clsObserver.disconnect();
        inpObserver.disconnect();
        resolve(value);
      }, 900);
    } catch {
      resolve(value);
    }
  });

  return {
    url: location.href,
    title: document.title.trim(),
    description: meta('meta[name="description"]'),
    canonical: canonicalLinks[0]?.href ?? '',
    canonicalCount: canonicalLinks.length,
    language: document.documentElement.lang.trim(),
    charset: document.characterSet || document.querySelector<HTMLMetaElement>('meta[charset]')?.getAttribute('charset') || '',
    charsetEarly: headHtml.includes('charset'),
    viewport,
    viewportBlocksZoom: /user-scalable\s*=\s*(no|0)/i.test(viewport) || /maximum-scale\s*=\s*1(\.0)?\b/i.test(viewport),
    robots: meta('meta[name="robots"]'),
    metaRobotsGooglebot: meta('meta[name="googlebot"]'),
    metaRefresh: document.querySelector<HTMLMetaElement>('meta[http-equiv="refresh" i]')?.content.trim() ?? '',
    favicon: document.querySelector<HTMLLinkElement>('link[rel~="icon"]')?.href ?? '',
    headings,
    images: {
      total: images.length,
      missingAlt: images.filter((image) => !image.hasAttribute('alt')).length,
      emptyAlt: images.filter((image) => image.hasAttribute('alt') && !image.alt.trim()).length,
      missingDimensions: images.filter((image) => !image.hasAttribute('width') || !image.hasAttribute('height')).length,
      lazyLoaded: images.filter((image) => image.getAttribute('loading') === 'lazy').length,
      nextGen: images.filter(isNextGen).length,
    },
    links: {
      total: links.length,
      internal: links.filter((link) => link.hasAttribute('href') && isInternal(link)).length,
      external: links.filter((link) => link.hasAttribute('href') && !isInternal(link) && /^https?:/i.test(link.href)).length,
      emptyText: links.filter((link) => !linkName(link)).length,
      missingHref: links.filter((link) => !link.hasAttribute('href') || !link.getAttribute('href')?.trim()).length,
      nofollow: links.filter((link) => link.relList.contains('nofollow')).length,
      genericText: links.filter(isGeneric).length,
      insecure,
    },
    openGraph: collectMeta('property', 'og:'),
    twitter: collectMeta('name', 'twitter:'),
    hreflang: [...document.querySelectorAll<HTMLLinkElement>('link[rel="alternate"][hreflang]')].map((link) => ({
      lang: link.getAttribute('hreflang')?.trim() ?? '',
      href: link.href,
    })),
    jsonLd,
    wordCount,
    textHtmlRatio: bodyText.length / htmlLength,
    domNodes: document.getElementsByTagName('*').length,
    domDepth,
    author,
    publishedDate,
    modifiedDate,
    breadcrumb,
    firstParagraph: (document.querySelector('article p, main p, [class*="content" i] p, p')?.textContent ?? '').trim().slice(0, 400),
    vitals,
  };
}

export function SeoTool() {
  const l = useLocalized();
  const [data, setData] = useState<SeoSnapshot | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [view, setView] = useState<SeoView>('summary');
  const [onlyIssues, setOnlyIssues] = useState(false);

  const findings = useMemo(() => (data ? sortFindings(auditSeo(data)) : []), [data]);
  const score = calculateSeoScore(findings);
  const categoryScores = useMemo(() => scoreByCategory(findings), [findings]);
  const markdown = useMemo(() => (data ? buildMarkdown(data, findings, score, categoryScores, l) : ''), [data, findings, score, categoryScores, l]);
  const csv = useMemo(() => buildCsv(findings), [findings]);
  const jsonExport = useMemo(() => (data ? JSON.stringify({ url: data.url, score, findings, snapshot: data }, null, 2) : ''), [data, findings, score]);

  const isSummary = view === 'summary';
  const visibleFindings = findings
    .filter((finding) => isSummary || finding.category === view)
    .filter((finding) => !onlyIssues || finding.status === 'error' || finding.status === 'warning');

  const inspect = async () => {
    setLoading(true);
    setError('');
    try {
      const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
      if (!tab?.id || !tab.url || isProtectedPageUrl(tab.url)) {
        if (tab?.url && isStoreListingUrl(tab.url)) throw new Error(explainInjectionError({ message: 'chromewebstore' }).es);
        throw new Error(l('Esta página está protegida por el navegador y no puede auditarse.', 'This page is protected by the browser and cannot be audited.'));
      }
      const results = await browser.scripting.executeScript({ target: { tabId: tab.id }, func: collectPageData });
      const pageData = results[0]?.result as SeoPageData | undefined;
      if (!pageData) throw new Error(l('La página no devolvió datos para la auditoría.', 'The page did not return audit data.'));
      let probe = emptyProbe;
      try {
        probe = (await browser.runtime.sendMessage({ type: 'seo:probe', url: pageData.url })) as SeoProbe;
      } catch { /* el sondeo de red es opcional; la auditoría del DOM sigue funcionando */ }
      setData({
        ...pageData,
        titleWidthPx: titleWidthPx(pageData.title),
        descriptionWidthPx: descriptionWidthPx(pageData.description),
        probe: probe ?? emptyProbe,
      });
      setView('summary');
      setOnlyIssues(false);
    } catch (reason) {
      setData(null);
      setError(explainInjectionError(reason).es);
    } finally {
      setLoading(false);
    }
  };

  return <>
    <ToolHeader title={l('Auditoría SEO', 'SEO Audit')} description={l('Auditoría on-page, social, técnica y para motores de IA de la pestaña activa, con vista previa de Google, Facebook y X. El análisis del DOM es local; el sondeo de red (robots.txt, sitemap, cabeceras) lo hace la extensión.', 'On-page, social, technical, and AI-search audit of the active tab, with Google, Facebook, and X previews. DOM analysis is local; the extension performs the network probe (robots.txt, sitemap, headers).')} actions={<button className="btn-primary" onClick={() => void inspect()} disabled={loading}>{loading ? <RefreshCw className="animate-spin" size={16}/> : <SearchCheck size={16}/>}{loading ? l('Auditando…', 'Auditing…') : l('Auditar pestaña', 'Audit tab')}</button>}/>
    {error && <ErrorMessage message={error}/>}
    {!data && !error && <EmptyState l={l}/>}
    {data && <div className="space-y-4">
      <section className="card grid gap-5 p-5 sm:grid-cols-[auto_1fr_auto] sm:items-center">
        <Score value={score}/>
        <div className="min-w-0">
          <p className="text-xs font-bold uppercase tracking-wide text-slate-400">{l('Resultado para', 'Result for')}</p>
          <h2 className="mt-1 truncate text-lg font-extrabold">{data.title || l('Página sin título', 'Untitled page')}</h2>
          <a className="mt-1 flex items-center gap-1 break-all text-xs text-brand-600 hover:underline" href={data.url} target="_blank" rel="noreferrer">{data.url}<ExternalLink className="shrink-0" size={12}/></a>
          <p className="mt-2 text-xs text-slate-500">{l('Crédito completo a aprobados, medio a advertencias, cero a errores. Los avisos informativos no puntúan.', 'Full credit for passes, half for warnings, zero for errors. Informational notices do not score.')}{!data.probe.fetched && l(' El sondeo de red falló: algunas reglas técnicas quedan como informativas.', ' Network probe failed: some technical rules stay informational.')}</p>
        </div>
        <div className="flex flex-col gap-2">
          <CopyButton value={markdown} label={l('Copiar informe', 'Copy report')}/>
          <CopyButton value={csv} label={l('Copiar CSV', 'Copy CSV')}/>
          <button className="btn-secondary" onClick={() => downloadText(markdown, buildAuditFilename('seo-audit', data.url, 'md'), 'text/markdown')}><Download size={16}/>{l('Descargar MD', 'Download MD')}</button>
          <button className="btn-secondary" onClick={() => downloadText(jsonExport, buildAuditFilename('seo-audit', data.url, 'json'), 'application/json')}><Download size={16}/>{l('Descargar JSON', 'Download JSON')}</button>
        </div>
      </section>

      <div className="grid grid-cols-3 gap-3">{statusCount(l('Errores', 'Errors'), findings, 'error')}{statusCount(l('Advertencias', 'Warnings'), findings, 'warning')}{statusCount(l('Aprobados', 'Passed'), findings, 'passed')}</div>

      <section className="grid grid-cols-2 gap-2 sm:grid-cols-5">{categoryScores.map((entry) => <CategoryScore key={entry.category} entry={entry} l={l}/>)}</section>

      <SerpPreview data={data} l={l}/>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <nav aria-label={l('Secciones SEO', 'SEO sections')} className="flex gap-1.5 overflow-x-auto pb-1">{SEO_VIEWS.map((item) => <button key={item} onClick={() => setView(item)} className={`shrink-0 rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${view === item ? 'bg-brand-600 text-white' : 'border border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-slate-800 dark:text-slate-300 dark:hover:bg-slate-800'}`}>{seoViewLabel(item, l)}</button>)}</nav>
        <label className="flex shrink-0 items-center gap-2 text-sm text-slate-600 dark:text-slate-300"><input type="checkbox" className="accent-brand-600" checked={onlyIssues} onChange={(event) => setOnlyIssues(event.target.checked)}/>{l('Solo problemas', 'Issues only')}</label>
      </div>

      {isSummary && <Overview data={data} l={l}/>}
      <section className="space-y-3" aria-label={l('Hallazgos SEO', 'SEO findings')}>
        {visibleFindings.length ? visibleFindings.map((finding) => <FindingCard finding={finding} key={finding.id} l={l}/>) : <p className="card p-4 text-sm text-slate-400">{l('Sin hallazgos para este filtro.', 'No findings for this filter.')}</p>}
      </section>

      {(isSummary || view === 'content') && <HeadingTree headings={data.headings} l={l}/>}
      {(isSummary || view === 'social') && <SocialPreviews data={data}/>}
      {(isSummary || view === 'social') && <SocialData data={data}/>}
    </div>}
  </>;
}

function EmptyState({ l }: { l: (es: string, en: string) => string }) {
  return <div className="rounded-2xl border border-dashed border-slate-300 py-20 text-center dark:border-slate-700"><SearchCheck className="mx-auto mb-3 text-slate-400" size={36}/><p className="font-semibold">{l('Listo para auditar', 'Ready to audit')}</p><p className="mt-1 text-sm text-slate-500">{l('El análisis comienza únicamente cuando lo solicitas.', 'Analysis starts only when you ask.')}</p></div>;
}

function Score({ value }: { value: number }) {
  const tone = value >= 85 ? 'text-emerald-600 border-emerald-200 bg-emerald-50 dark:border-emerald-500/30 dark:bg-emerald-500/10' : value >= 60 ? 'text-amber-600 border-amber-200 bg-amber-50 dark:border-amber-500/30 dark:bg-amber-500/10' : 'text-red-600 border-red-200 bg-red-50 dark:border-red-500/30 dark:bg-red-500/10';
  return <div className={`grid size-20 shrink-0 place-items-center rounded-full border-4 ${tone}`}><div className="text-center"><strong className="block font-mono text-2xl leading-none">{value}</strong><span className="text-[10px] font-medium uppercase tracking-wide">/ 100</span></div></div>;
}

function CategoryScore({ entry, l }: { entry: { category: SeoCategory; score: number; count: number }; l: LocalizeFn }) {
  const tone = entry.score >= 85 ? 'text-emerald-600' : entry.score >= 60 ? 'text-amber-600' : 'text-red-600';
  return <div className="rounded-xl bg-slate-50 p-3 text-center dark:bg-slate-800/60"><span className="text-xs text-slate-500">{l(...SEO_CATEGORY_LABEL[entry.category])}</span><p className={`mt-1 font-mono text-lg font-bold ${tone}`}>{entry.count ? entry.score : '—'}</p></div>;
}

function statusCount(label: string, findings: SeoFinding[], status: SeoFinding['status']) {
  const value = findings.filter((finding) => finding.status === status).length;
  const tone = status === 'error' ? 'text-red-600' : status === 'warning' ? 'text-amber-600' : 'text-emerald-600';
  return <div className="card p-3 text-center"><strong className={`text-2xl ${tone}`}>{value}</strong><p className="text-xs text-slate-500">{label}</p></div>;
}

type LocalizeFn = (es: string, en: string) => string;

function SerpPreview({ data, l }: { data: SeoSnapshot; l: LocalizeFn }) {
  let host = data.url;
  try { host = new URL(data.url).host; } catch { /* usar la URL completa */ }
  const title = truncateToPx(data.title || l('Sin título', 'Untitled'), SERP_TITLE_MAX_PX, SERP_TITLE_FONT_PX);
  const description = data.description
    ? truncateToPx(data.description, SERP_DESC_MAX_PX, SERP_DESC_FONT_PX)
    : l('Sin meta description: Google generará un fragmento a partir del contenido.', 'No meta description: Google will generate a snippet from the content.');
  return <section className="card p-4">
    <h2 className="mb-3 font-bold">{l('Vista previa en Google', 'Google preview')}</h2>
    <div className="max-w-xl rounded-lg border border-slate-200 p-4 dark:border-slate-800">
      <p className="truncate text-xs text-slate-600 dark:text-slate-400">{host}</p>
      <p className="mt-1 text-lg leading-snug text-[#1a0dab] dark:text-[#8ab4f8]">{title}</p>
      <p className="mt-1 text-sm leading-6 text-slate-600 dark:text-slate-400">{description}</p>
    </div>
    <p className="mt-2 text-xs text-slate-500">{l(`Título ${data.titleWidthPx} px / ${SERP_TITLE_MAX_PX} px · Descripción ${data.descriptionWidthPx} px / ${SERP_DESC_MAX_PX} px. Anchos estimados para la familia Arial.`, `Title ${data.titleWidthPx} px / ${SERP_TITLE_MAX_PX} px · Description ${data.descriptionWidthPx} px / ${SERP_DESC_MAX_PX} px. Estimated widths for Arial.` )}</p>
  </section>;
}

function Overview({ data, l }: { data: SeoSnapshot; l: LocalizeFn }) {
  const chainLength = (data.probe.http as { chainLength?: number }).chainLength ?? 0;
  const probeContext = (data.probe as { context?: string }).context;
  const metrics: [string, string | number][] = [
    [l('Palabras', 'Words'), data.wordCount],
    [l('Enlaces internos', 'Internal links'), data.links.internal],
    [l('Enlaces externos', 'External links'), data.links.external],
    [l('Imágenes', 'Images'), data.images.total],
    [l('Encabezados', 'Headings'), data.headings.length],
    ['JSON-LD', data.jsonLd.length],
    [l('Estado HTTP', 'HTTP status'), data.probe.fetched ? `${data.probe.http.status}${chainLength ? ` · ${chainLength} saltos` : ''}` : '—'],
    [l('Contexto sondeo', 'Probe context'), data.probe.fetched ? (probeContext ?? '—') : '—'],
    ['LCP (ms)', data.vitals.lcp ?? '—'],
    ['CLS', data.vitals.cls ?? '—'],
    ['TTFB (ms)', data.vitals.ttfb ?? '—'],
    ['Sitemap', data.probe.sitemap.found ? data.probe.sitemap.urlCount : '—'],
    ['hreflang', data.hreflang.length],
  ];
  return <section className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">{metrics.map(([label, value]) => <div className="rounded-xl bg-slate-50 p-3 dark:bg-slate-800/60" key={label}><span className="text-xs text-slate-500">{label}</span><p className="mt-1 text-xl font-bold">{value}</p></div>)}</section>;
}

function FindingCard({ finding, l }: { finding: SeoFinding; l: LocalizeFn }) {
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
          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold uppercase text-slate-500 dark:bg-white/10">{finding.category} · peso {finding.weight}</span>
        </div>
        <p className="mt-1 break-words text-sm text-slate-600 dark:text-slate-300">{finding.detail}</p>
        {finding.status !== 'passed' && <p className="mt-2 text-xs text-slate-500"><b>{l('Cómo mejorarlo:', 'How to fix:')}</b> {finding.recommendation}</p>}
        {finding.docsUrl && <a className="mt-2 inline-flex items-center gap-1 text-xs text-brand-600 hover:underline" href={finding.docsUrl} target="_blank" rel="noreferrer">{l('Documentación', 'Documentation')}<ExternalLink size={11}/></a>}
      </div>
    </div>
  </article>;
}

function HeadingTree({ headings, l }: { headings: SeoSnapshot['headings']; l: LocalizeFn }) {
  return <section className="card p-4"><h2 className="mb-3 font-bold">{l('Jerarquía de encabezados', 'Heading outline')}</h2>{headings.length ? <ol className="space-y-1.5">{headings.map((heading, index) => <li className="flex items-start gap-2 rounded-lg bg-slate-50 px-3 py-2 text-sm dark:bg-slate-800/60" style={{ marginLeft: `${Math.min(heading.level - 1, 4) * 12}px` }} key={`${heading.level}-${heading.text}-${index}`}><span className="font-mono text-xs font-bold text-brand-600">H{heading.level}</span><span>{heading.text || <i className="text-slate-400">{l('Vacío', 'Empty')}</i>}</span></li>)}</ol> : <p className="text-sm text-slate-400">{l('No se encontraron encabezados.', 'No headings found.')}</p>}</section>;
}

function SocialPreviews({ data }: { data: SeoSnapshot }) {
  const previews = useMemo(() => resolveSocialPreviews(data), [data]);
  const missingOg = useMemo(() => findMissingOpenGraph(data), [data]);
  const missingTwitter = useMemo(() => findMissingTwitter(data), [data]);
  const exportJson = useMemo(() => buildSocialPreviewExport(data), [data]);
  const filename = useMemo(() => buildSocialPreviewFilename(data.url), [data]);
  const [downloadError, setDownloadError] = useState('');

  const downloadJson = () => {
    if (!exportJson) return;
    try {
      setDownloadError('');
      const blob = new Blob([exportJson], { type: 'application/json' });
      const objectUrl = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = objectUrl;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
    } catch {
      setDownloadError('No se pudo generar el archivo JSON.');
    }
  };

  return <section className="card p-4" aria-label="Vista previa social">
    <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
      <div>
        <h2 className="font-bold">Vista previa social</h2>
        <p className="mt-1 text-xs leading-5 text-slate-500">Cómo se verá esta página al compartirla en Facebook y X, con los mismos datos OG/Twitter auditados arriba. Solo DOM local: las imágenes se muestran como URL, sin descargarlas.</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <CopyButton value={exportJson} label="Copiar JSON social" />
        <button className="btn-secondary" onClick={downloadJson}><Download size={16} />JSON</button>
      </div>
    </div>
    {downloadError && <div className="mb-3"><ErrorMessage message={downloadError} /></div>}
    <div className="grid gap-4 xl:grid-cols-2">
      <SocialPreviewCard
        title="Facebook · Open Graph"
        previewTitle={previews.facebook.title}
        previewDescription={previews.facebook.description}
        previewImage={previews.facebook.image}
        previewUrl={previews.facebook.url}
        missing={missingOg}
      />
      <SocialPreviewCard
        title="X · Twitter Card"
        previewTitle={previews.twitter.title}
        previewDescription={previews.twitter.description}
        previewImage={previews.twitter.image}
        previewUrl={previews.twitter.url}
        missing={missingTwitter}
        badge={previews.twitter.card || undefined}
      />
    </div>
  </section>;
}

function SocialPreviewCard({
  title,
  previewTitle,
  previewDescription,
  previewImage,
  previewUrl,
  missing,
  badge,
}: {
  title: string;
  previewTitle: string;
  previewDescription: string;
  previewImage: string;
  previewUrl: string;
  missing: string[];
  badge?: string;
}) {
  return <section className="rounded-lg border border-slate-200 p-3 dark:border-slate-800">
    <div className="mb-3 flex items-center justify-between gap-2">
      <h3 className="text-sm font-bold">{title}</h3>
      {badge && <span className="rounded-full bg-slate-100 px-2 py-0.5 font-mono text-[10px] font-bold uppercase text-slate-500 dark:bg-white/10">{badge}</span>}
    </div>
    <div className="overflow-hidden rounded-lg border border-slate-200 dark:border-slate-800">
      <div className="grid min-h-24 place-items-center bg-slate-100 px-3 py-4 text-center dark:bg-slate-800">
        {previewImage
          ? <p className="break-all font-mono text-[11px] text-slate-500">{previewImage}</p>
          : <p className="text-xs text-slate-400">Sin imagen social</p>}
      </div>
      <div className="p-3">
        <p className="break-words text-sm font-bold">{previewTitle || 'Sin título'}</p>
        <p className="mt-1 break-words text-xs leading-5 text-slate-500">{previewDescription ? truncateText(previewDescription, 200) : 'Sin descripción'}</p>
        <p className="mt-2 truncate font-mono text-[11px] uppercase text-slate-400">{previewUrl}</p>
      </div>
    </div>
    {missing.length > 0 && <p className="mt-2 text-xs text-amber-600">Faltan: {missing.join(', ')}</p>}
  </section>;
}

function SocialData({ data }: { data: SeoSnapshot }) {
  return <div className="grid gap-4 lg:grid-cols-2"><MetaSection title="Open Graph" values={data.openGraph}/><MetaSection title="Twitter Card" values={data.twitter}/><section className="card p-4 lg:col-span-2"><h2 className="mb-3 font-bold">Datos estructurados JSON-LD</h2>{data.jsonLd.length ? <div className="space-y-2">{data.jsonLd.map((item, index) => <div className="rounded-lg bg-slate-50 px-3 py-2 text-sm dark:bg-slate-800/60" key={index}><b className={item.valid ? 'text-emerald-600' : 'text-red-600'}>{item.valid ? 'JSON válido' : 'JSON inválido'}</b><p className="mt-1 text-xs text-slate-500">{item.valid ? item.types.join(', ') || 'Sin @type detectado' : item.error}</p>{!!item.deprecated.length && <p className="mt-1 text-xs text-amber-600">Sin rich results: {item.deprecated.join(', ')}</p>}{!!item.missingProps.length && <p className="mt-1 text-xs text-amber-600">Faltan: {item.missingProps.join(', ')}</p>}</div>)}</div> : <p className="text-sm text-slate-400">No se encontraron bloques JSON-LD.</p>}</section></div>;
}

function MetaSection({ title, values }: { title: string; values: Record<string, string> }) {
  return <section className="card p-4"><h2 className="mb-3 font-bold">{title}</h2>{Object.keys(values).length ? <dl className="space-y-2">{Object.entries(values).map(([key, value]) => <div className="rounded-lg bg-slate-50 px-3 py-2 dark:bg-slate-800/60" key={key}><dt className="text-xs font-bold text-slate-500">{key}</dt><dd className="mt-1 break-all text-sm">{value}</dd></div>)}</dl> : <p className="text-sm text-slate-400">Sin metadatos.</p>}</section>;
}

function buildCsv(findings: SeoFinding[]): string {
  const escape = (value: string) => `"${value.replace(/[\r\n]+/g, ' ').replace(/"/g, '""')}"`;
  const rows = findings.map((finding) => [finding.id, finding.category, finding.status, String(finding.weight), finding.title, finding.detail, finding.recommendation].map(escape).join(','));
  return ['id,category,status,weight,title,detail,recommendation', ...rows].join('\n');
}

function buildMarkdown(
  data: SeoSnapshot,
  findings: SeoFinding[],
  score: number,
  categoryScores: { category: SeoCategory; score: number; count: number }[],
  l: LocalizeFn,
): string {
  const icon: Record<SeoFinding['status'], string> = { error: '❌', warning: '⚠️', info: 'ℹ️', passed: '✅' };
  const chainLength = (data.probe.http as { chainLength?: number }).chainLength ?? 0;
  const probeContext = (data.probe as { context?: string }).context;
  const lines = [
    `# SEO Audit — ${data.url}`,
    '',
    l(`**Puntuación:** ${score}/100`, `**Score:** ${score}/100`),
    `**Por categoría:** ${categoryScores.filter((entry) => entry.count).map((entry) => `${entry.category} ${entry.score}`).join(' · ')}`,
    `**HTTP:** ${data.probe.fetched ? data.probe.http.status : l('no verificado', 'not checked')}${data.probe.http.redirected ? ` → ${data.probe.http.finalUrl}` : ''}${chainLength ? ` · ${chainLength} salto(s)` : ''}${probeContext ? ` · contexto ${probeContext}` : ''}`,
    `**Core Web Vitals (lab):** LCP ${data.vitals.lcp ?? '—'} ms · CLS ${data.vitals.cls ?? '—'} · INP ${data.vitals.inp ?? '—'} ms · TTFB ${data.vitals.ttfb ?? '—'} ms`,
    '',
    l('## Hallazgos', '## Findings'),
    '',
  ];
  for (const finding of findings) {
    lines.push(`- ${icon[finding.status]} **${finding.title}** (${finding.category}, peso ${finding.weight}) — ${finding.detail}`);
    if (finding.status !== 'passed') lines.push(`  - ${l('Cómo mejorarlo:', 'How to fix:')} ${finding.recommendation}`);
  }
  return lines.join('\n');
}
