import type { SeoCategory, SeoFinding, SeoFindingStatus, SeoSnapshot } from './types';
import {
  SERP_DESC_MAX_PX,
  SERP_DESC_MIN_PX,
  SERP_DESC_MOBILE_MAX_PX,
  SERP_TITLE_MAX_PX,
  SERP_TITLE_MIN_PX,
} from './seoPixels';

const CATEGORIES: SeoCategory[] = ['Esencial', 'Contenido', 'Técnico', 'Social', 'IA'];

// Tipos que siguen generando resultados enriquecidos en Google (los tipos
// descontinuados se detectan en el recolector del DOM).
const RICH_RESULT_SCHEMA = new Set([
  'Article', 'NewsArticle', 'BlogPosting', 'Product', 'ProductGroup', 'Recipe',
  'Review', 'AggregateRating', 'VideoObject', 'Event', 'JobPosting', 'Organization',
  'LocalBusiness', 'Store', 'Restaurant', 'BreadcrumbList', 'Dataset', 'Book',
  'SoftwareApplication', 'MobileApplication', 'Movie', 'ProfilePage', 'QAPage',
  'Person', 'WebSite',
]);

function result(
  id: string,
  category: SeoCategory,
  status: SeoFindingStatus,
  title: string,
  detail: string,
  recommendation: string,
  weight: number,
  docsUrl?: string,
): SeoFinding {
  return { id, category, status, title, detail, recommendation, weight, ...(docsUrl ? { docsUrl } : {}) };
}

function normalizeUrl(value: string): string {
  try {
    const url = new URL(value);
    return `${url.protocol}//${url.host.toLowerCase()}${url.pathname.replace(/\/+$/, '') || '/'}${url.search}`;
  } catch {
    return value.trim().replace(/\/+$/, '');
  }
}

const between = (value: number, min: number, max: number) => value >= min && value <= max;

function decodedPathLength(pathname: string): number {
  try {
    return decodeURIComponent(pathname).length;
  } catch {
    return pathname.length;
  }
}

export function auditSeo(data: SeoSnapshot): SeoFinding[] {
  const findings: SeoFinding[] = [];
  const add = (...args: Parameters<typeof result>) => findings.push(result(...args));

  const titleLength = data.title.trim().length;
  const descriptionLength = data.description.trim().length;
  const h1 = data.headings.filter((heading) => heading.level === 1);
  const h1Text = h1[0]?.text ?? '';
  const headingJumps = data.headings.filter(
    (heading, index) => index > 0 && heading.level > data.headings[index - 1]!.level + 1,
  ).length;
  const robots = data.robots.toLowerCase();
  const googlebot = data.metaRobotsGooglebot.toLowerCase();
  const probe = data.probe;
  const isHttps = data.url.startsWith('https://');

  const parsedUrl = (() => {
    try { return new URL(data.url); } catch { return null; }
  })();

  // ---- Esencial ---------------------------------------------------------------

  add(
    'title', 'Esencial',
    !titleLength ? 'error' : !between(data.titleWidthPx, SERP_TITLE_MIN_PX, SERP_TITLE_MAX_PX) ? 'warning' : 'passed',
    'Título de la página',
    !titleLength
      ? 'No se encontró un elemento <title>.'
      : `${data.titleWidthPx} px (${titleLength} caracteres): ${data.title}`,
    `Mantén el título entre ${SERP_TITLE_MIN_PX} y ${SERP_TITLE_MAX_PX} px de ancho (≈ 50-60 caracteres). Google trunca por píxeles, no por caracteres; coloca lo importante al principio.`,
    10,
    'https://developers.google.com/search/docs/appearance/title-link',
  );

  add(
    'description', 'Esencial',
    !descriptionLength ? 'warning'
      : data.descriptionWidthPx > SERP_DESC_MAX_PX ? 'warning'
      : data.descriptionWidthPx < SERP_DESC_MIN_PX ? 'warning'
      : 'passed',
    'Meta description',
    !descriptionLength
      ? 'No se encontró una meta description; Google generará un fragmento automático.'
      : `${data.descriptionWidthPx} px (${descriptionLength} caracteres)${data.descriptionWidthPx > SERP_DESC_MOBILE_MAX_PX ? ' · se truncará en móvil' : ''}: ${data.description}`,
    `Resume el contenido en ≈ ${SERP_DESC_MIN_PX}-${SERP_DESC_MAX_PX} px (≈ 120-160 caracteres). Front-load la palabra clave y el beneficio porque el móvil trunca antes (${SERP_DESC_MOBILE_MAX_PX} px).`,
    8,
    'https://developers.google.com/search/docs/appearance/snippet',
  );

  add(
    'canonical', 'Esencial',
    data.canonicalCount > 1 ? 'error'
      : !data.canonical ? 'warning'
      : !/^https?:\/\//i.test(data.canonical) ? 'warning'
      : 'passed',
    'URL canónica',
    data.canonicalCount > 1
      ? `Se declararon ${data.canonicalCount} etiquetas rel="canonical" en conflicto.`
      : !data.canonical ? 'No se declaró una URL canónica.'
      : !/^https?:\/\//i.test(data.canonical) ? `La canónica no es absoluta: ${data.canonical}`
      : data.canonical,
    'Declara una única URL canónica absoluta y autorreferente para consolidar señales de páginas equivalentes.',
    6,
    'https://developers.google.com/search/docs/crawling-indexing/consolidate-duplicate-urls',
  );

  if (data.canonical && /^https?:\/\//i.test(data.canonical)) {
    const mismatch = normalizeUrl(data.canonical) !== normalizeUrl(data.url);
    add(
      'canonical-target', 'Esencial',
      mismatch ? 'info' : 'passed',
      'Destino de la canónica',
      mismatch
        ? `La canónica apunta a otra URL (${data.canonical}); esta página pide no ser indexada por sí misma.`
        : 'La canónica coincide con la URL actual.',
      'Si la diferencia es intencional (paginación, parámetros, variantes), ignóralo. Si no, apunta la canónica a esta misma URL.',
      3,
    );
  }

  add(
    'robots', 'Esencial',
    /(?:^|,)\s*noindex\b/.test(robots) || /(?:^|,)\s*noindex\b/.test(googlebot) ? 'error' : 'passed',
    'Directivas de indexación (meta)',
    data.robots || data.metaRobotsGooglebot
      ? `robots: ${data.robots || '—'}${data.metaRobotsGooglebot ? ` · googlebot: ${data.metaRobotsGooglebot}` : ''}`
      : 'Sin meta robots; se asume index, follow.',
    'Comprueba que cualquier noindex sea intencional antes de publicar.',
    8,
    'https://developers.google.com/search/docs/crawling-indexing/robots-meta-tag',
  );

  const xRobots = probe.http.headers.xRobotsTag.toLowerCase();
  add(
    'x-robots-tag', 'Esencial',
    !probe.fetched ? 'info'
      : /\bnoindex\b|\bnone\b/.test(xRobots) ? 'error'
      : /\bnofollow\b/.test(xRobots) ? 'warning'
      : 'passed',
    'Cabecera X-Robots-Tag',
    !probe.fetched ? 'No se pudo leer la respuesta HTTP para comprobar la cabecera.'
      : xRobots ? `X-Robots-Tag: ${probe.http.headers.xRobotsTag}`
      : 'La respuesta no incluye X-Robots-Tag.',
    'El noindex también puede llegar por cabecera HTTP, no solo por meta. Revisa la configuración del servidor/CDN.',
    8,
    'https://developers.google.com/search/docs/crawling-indexing/robots-meta-tag#xrobotstag',
  );

  add(
    'http-status', 'Esencial',
    !probe.fetched ? 'info'
      : probe.http.status >= 400 ? 'error'
      : probe.http.status >= 300 || probe.http.redirected ? 'warning'
      : probe.http.status === 200 ? 'passed'
      : 'warning',
    'Código de estado HTTP',
    !probe.fetched ? 'No se pudo obtener la respuesta HTTP de la URL.'
      : probe.http.redirected ? `${probe.http.status} tras redirección a ${probe.http.finalUrl}`
      : `${probe.http.status}`,
    'Sirve la URL canónica con 200. Desde diciembre de 2025 Google puede excluir del renderizado las páginas que no devuelven 200, y cada redirección gasta presupuesto de rastreo.',
    9,
    'https://developers.google.com/search/docs/crawling-indexing/http-network-errors',
  );

  add(
    'robots-txt', 'Esencial',
    !probe.fetched ? 'info'
      : probe.robotsTxt.blocksThisUrl ? 'error'
      : !probe.robotsTxt.found ? 'warning'
      : 'passed',
    'robots.txt',
    !probe.fetched ? 'No se pudo comprobar robots.txt.'
      : probe.robotsTxt.blocksThisUrl ? 'robots.txt bloquea el rastreo de esta URL para Googlebot.'
      : !probe.robotsTxt.found ? `No se encontró /robots.txt (${probe.robotsTxt.fetchError || 'sin archivo'}).`
      : `robots.txt presente${probe.robotsTxt.sitemaps.length ? ` · ${probe.robotsTxt.sitemaps.length} sitemap(s) declarados` : ' · sin línea Sitemap:'}.`,
    'Publica un robots.txt que no bloquee páginas indexables y que declare la ubicación del sitemap.',
    6,
    'https://developers.google.com/search/docs/crawling-indexing/robots/intro',
  );

  add(
    'sitemap', 'Esencial',
    !probe.fetched ? 'info'
      : !probe.sitemap.found ? 'warning'
      : !probe.sitemap.valid ? 'warning'
      : probe.sitemap.includesThisUrl ? 'passed'
      : 'warning',
    'Sitemap XML',
    !probe.fetched ? 'No se pudo comprobar el sitemap.'
      : !probe.sitemap.found ? 'No se encontró un sitemap (ni en robots.txt ni en /sitemap.xml).'
      : !probe.sitemap.valid ? 'Se encontró un sitemap pero no es XML válido.'
      : `Sitemap con ${probe.sitemap.urlCount} URL${probe.sitemap.includesThisUrl ? '; incluye esta página' : '; NO incluye esta página'}.`,
    'Mantén un sitemap XML válido, enlazado desde robots.txt, que liste las URL canónicas indexables.',
    5,
    'https://developers.google.com/search/docs/crawling-indexing/sitemaps/overview',
  );

  // ---- Contenido ------------------------------------------------------------

  add(
    'h1', 'Contenido',
    h1.length === 0 ? 'error' : h1.length > 1 ? 'warning' : 'passed',
    'Encabezado H1',
    `Se encontraron ${h1.length} encabezados H1.`,
    'Usa un único H1 que describa con claridad el tema de la página.',
    8,
  );

  add(
    'heading-order', 'Contenido',
    headingJumps ? 'warning' : 'passed',
    'Jerarquía de encabezados',
    headingJumps ? `Hay ${headingJumps} saltos de nivel en la jerarquía.` : 'No se detectaron saltos de nivel.',
    'Mantén una jerarquía lógica y evita saltar, por ejemplo, de H2 a H4.',
    4,
  );

  if (h1Text && data.title) {
    const tokenize = (text: string) =>
      text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((word) => word.length > 3);
    const words = tokenize(h1Text);
    const titleLower = data.title.toLowerCase();
    const overlap = words.some((word) => titleLower.includes(word));
    add(
      'title-h1', 'Contenido',
      overlap ? 'passed' : 'info',
      'Coherencia título / H1',
      overlap ? 'El H1 y el <title> comparten el tema principal.' : `H1 «${h1Text}» y <title> apenas coinciden.`,
      'El H1 y el título deben tratar del mismo tema, redactados para contextos distintos (SERP frente a página).',
      3,
    );
  }

  add(
    'image-alt', 'Contenido',
    data.images.missingAlt ? 'error' : 'passed',
    'Texto alternativo',
    data.images.missingAlt
      ? `${data.images.missingAlt} de ${data.images.total} imágenes no tienen atributo alt.`
      : `Las ${data.images.total} imágenes declaran alt.`,
    'Añade alt descriptivo a imágenes informativas; usa alt="" solo en imágenes decorativas.',
    7,
    'https://developers.google.com/search/docs/appearance/google-images',
  );

  add(
    'image-size', 'Contenido',
    data.images.missingDimensions ? 'warning' : 'passed',
    'Dimensiones de imágenes',
    data.images.missingDimensions
      ? `${data.images.missingDimensions} imágenes no declaran width o height.`
      : 'Todas las imágenes declaran dimensiones.',
    'Declara width y height (o aspect-ratio) para reducir el CLS durante la carga.',
    3,
  );

  if (data.images.total > 2) {
    add(
      'image-lazy', 'Contenido',
      data.images.lazyLoaded === 0 ? 'warning' : 'passed',
      'Carga diferida de imágenes',
      data.images.lazyLoaded === 0
        ? `Ninguna de las ${data.images.total} imágenes usa loading="lazy".`
        : `${data.images.lazyLoaded} de ${data.images.total} imágenes usan carga diferida.`,
      'Aplica loading="lazy" a las imágenes fuera de la primera pantalla (no a la imagen LCP).',
      2,
    );
    add(
      'image-format', 'Contenido',
      data.images.nextGen / data.images.total < 0.5 ? 'info' : 'passed',
      'Formatos de imagen modernos',
      `${data.images.nextGen} de ${data.images.total} imágenes usan WebP o AVIF.`,
      'Sirve WebP/AVIF con <picture> o negociación de contenido para reducir peso y mejorar el LCP.',
      2,
    );
  }

  add(
    'link-text', 'Contenido',
    data.links.emptyText ? 'warning' : 'passed',
    'Texto de enlaces',
    data.links.emptyText
      ? `${data.links.emptyText} enlaces no tienen un nombre accesible.`
      : 'Todos los enlaces tienen texto o nombre accesible.',
    'Usa texto, aria-label o una imagen con alt que describa el destino.',
    4,
  );

  add(
    'generic-anchors', 'Contenido',
    data.links.genericText > 2 ? 'warning' : data.links.genericText ? 'info' : 'passed',
    'Anclas descriptivas',
    data.links.genericText
      ? `${data.links.genericText} enlaces usan texto genérico («aquí», «leer más», «click»).`
      : 'No se detectaron anclas genéricas.',
    'Usa anchor text corto y descriptivo: ayuda a usuarios, a Google y a los motores de IA a entender el destino.',
    3,
  );

  add(
    'content-depth', 'Contenido',
    data.wordCount < 300 ? 'warning' : data.wordCount < 600 ? 'info' : 'passed',
    'Profundidad de contenido',
    `${data.wordCount} palabras visibles.`,
    'El contenido «people-first» responde por completo a la intención. Menos de ~300 palabras suele indicar contenido escaso salvo en páginas transaccionales.',
    5,
    'https://developers.google.com/search/docs/fundamentals/creating-helpful-content',
  );

  add(
    'text-html-ratio', 'Contenido',
    data.textHtmlRatio < 0.08 ? 'info' : 'passed',
    'Ratio texto / HTML',
    `${Math.round(data.textHtmlRatio * 100)}% del HTML es texto visible.`,
    'Un ratio muy bajo apunta a plantillas pesadas o contenido inyectado por JS. Reduce el marcado superfluo.',
    2,
  );

  const uglyUrl = !parsedUrl ? false : (
    parsedUrl.search.length > 1
    || /[A-Z]/.test(parsedUrl.pathname)
    || /\/\d{5,}(?:\/|$)/.test(parsedUrl.pathname)
    || /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}/i.test(parsedUrl.pathname)
    || decodedPathLength(parsedUrl.pathname) > 115
    || /[_ %]/.test(parsedUrl.pathname)
  );
  add(
    'descriptive-url', 'Contenido',
    uglyUrl ? 'warning' : 'passed',
    'URL descriptiva',
    uglyUrl ? `La URL usa parámetros, IDs o caracteres poco legibles: ${data.url}` : 'La URL es corta y legible.',
    'Usa rutas cortas con palabras separadas por guiones, sin IDs ni parámetros de seguimiento indexables.',
    4,
    'https://developers.google.com/search/docs/crawling-indexing/url-structure',
  );

  add(
    'eeat-signals', 'Contenido',
    !data.author && !data.publishedDate ? 'info' : 'passed',
    'Señales de autoría y fecha (E-E-A-T)',
    data.author || data.publishedDate
      ? `${data.author ? `Autor: ${data.author}. ` : ''}${data.publishedDate ? `Publicado: ${data.publishedDate}. ` : ''}${data.modifiedDate ? `Actualizado: ${data.modifiedDate}.` : ''}`.trim()
      : 'No se detectó autor ni fecha de publicación en el marcado.',
    'Muestra autor, biografía y fechas de publicación/actualización visibles y en datos estructurados para reforzar la confianza.',
    4,
  );

  add(
    'breadcrumb', 'Contenido',
    data.breadcrumb ? 'passed' : 'info',
    'Migas de pan',
    data.breadcrumb ? 'Se detectó una estructura de breadcrumb.' : 'No se detectó breadcrumb (BreadcrumbList ni nav de migas).',
    'Las migas ayudan a la navegación y pueden mostrarse en la SERP mediante BreadcrumbList.',
    2,
    'https://developers.google.com/search/docs/appearance/structured-data/breadcrumb',
  );

  // ---- Técnico ------------------------------------------------------------

  add(
    'language', 'Técnico',
    !data.language ? 'error' : 'passed',
    'Idioma del documento',
    data.language || 'El elemento <html> no declara lang.',
    'Declara el idioma principal mediante el atributo lang de <html>.',
    5,
  );

  add(
    'viewport', 'Técnico',
    !data.viewport ? 'warning' : 'passed',
    'Viewport móvil',
    data.viewport || 'No se encontró meta viewport.',
    'Incluye width=device-width, initial-scale=1 para una presentación adaptable.',
    4,
  );

  add(
    'viewport-zoom', 'Técnico',
    data.viewportBlocksZoom ? 'warning' : 'passed',
    'Zoom del usuario',
    data.viewportBlocksZoom
      ? 'El viewport bloquea el zoom (user-scalable=no o maximum-scale=1).'
      : 'El viewport permite hacer zoom.',
    'No desactives el zoom: perjudica la accesibilidad y las señales de usabilidad móvil.',
    3,
  );

  add(
    'charset', 'Técnico',
    !data.charset ? 'warning' : !data.charsetEarly ? 'warning' : 'passed',
    'Codificación',
    !data.charset ? 'No se detectó una codificación declarada.'
      : !data.charsetEarly ? `${data.charset} declarada, pero fuera de los primeros 1024 bytes del <head>.`
      : `${data.charset}`,
    'Declara <meta charset="utf-8"> como primer elemento del <head>.',
    3,
  );

  add(
    'https', 'Técnico',
    isHttps ? 'passed' : 'error',
    'HTTPS',
    isHttps ? 'La página usa HTTPS.' : 'La página no usa HTTPS.',
    'Sirve todas las páginas públicas mediante HTTPS con un certificado válido.',
    7,
  );

  add(
    'mixed-content', 'Técnico',
    data.links.insecure ? 'warning' : 'passed',
    'Contenido mixto',
    data.links.insecure
      ? `${data.links.insecure} enlaces o recursos apuntan a http:// desde una página https.`
      : 'No se detectaron enlaces http:// en la página.',
    'Actualiza los enlaces y recursos internos a https:// para evitar advertencias del navegador.',
    isHttps ? 5 : 1,
  );

  add(
    'hsts', 'Técnico',
    !probe.fetched ? 'info' : !isHttps ? 'info' : probe.http.headers.hsts ? 'passed' : 'info',
    'HSTS',
    !probe.fetched ? 'No se pudo comprobar la cabecera.'
      : probe.http.headers.hsts ? 'La respuesta incluye Strict-Transport-Security.'
      : 'Sin cabecera Strict-Transport-Security.',
    'Añade Strict-Transport-Security para forzar HTTPS y evitar el salto inicial por http.',
    2,
  );

  add(
    'compression', 'Técnico',
    !probe.fetched ? 'info'
      : /\b(gzip|br|deflate|zstd)\b/.test(probe.http.headers.contentEncoding.toLowerCase()) ? 'passed'
      : 'warning',
    'Compresión de texto',
    !probe.fetched ? 'No se pudo leer la cabecera Content-Encoding.'
      : probe.http.headers.contentEncoding ? `Content-Encoding: ${probe.http.headers.contentEncoding}`
      : 'El HTML se sirve sin compresión (gzip/brotli).',
    'Activa Brotli o gzip para el HTML y demás recursos de texto.',
    4,
  );

  add(
    'meta-refresh', 'Técnico',
    data.metaRefresh ? 'error' : 'passed',
    'Redirección por meta refresh',
    data.metaRefresh ? `<meta http-equiv="refresh"> presente: ${data.metaRefresh}` : 'Sin meta refresh.',
    'Sustituye las redirecciones por meta refresh por redirecciones 301/302 del servidor.',
    5,
  );

  add(
    'favicon', 'Técnico',
    data.favicon ? 'passed' : 'warning',
    'Favicon',
    data.favicon || 'No se encontró un icono enlazado.',
    'Enlaza un favicon reconocible; Google lo muestra junto al resultado en móvil.',
    2,
    'https://developers.google.com/search/docs/appearance/favicon-in-search',
  );

  add(
    'dom-size', 'Técnico',
    data.domNodes > 1500 || data.domDepth > 32 ? 'warning' : data.domNodes > 800 ? 'info' : 'passed',
    'Tamaño del DOM',
    `${data.domNodes} nodos · profundidad máxima ${data.domDepth}.`,
    'Un DOM grande (> 1500 nodos o > 32 niveles) ralentiza el renderizado y empeora el INP. Simplifica el marcado.',
    2,
  );

  if (data.hreflang.length) {
    const selfRef = data.hreflang.some((entry) => normalizeUrl(entry.href) === normalizeUrl(data.url));
    const xDefault = data.hreflang.some((entry) => entry.lang.toLowerCase() === 'x-default');
    add(
      'hreflang', 'Técnico',
      !selfRef || !xDefault ? 'warning' : 'passed',
      'Anotaciones hreflang',
      `${data.hreflang.length} variantes${selfRef ? '' : ' · falta la autorreferencia'}${xDefault ? '' : ' · falta x-default'}.`,
      'Cada variante debe incluir un hreflang que se apunte a sí misma, un x-default y URLs absolutas y canónicas (sin redirecciones).',
      5,
      'https://developers.google.com/search/docs/specialty/international/localized-versions',
    );
  }

  const v = data.vitals;
  const gradeVital = (value: number | null, errorAt: number, warnAt: number): SeoFindingStatus | null => {
    if (value === null) return null;
    if (value > errorAt) return 'error';
    if (value > warnAt) return 'warning';
    return 'passed';
  };
  const vitalsGrades = [
    gradeVital(v.lcp, 4000, 2500),
    gradeVital(v.cls, 0.25, 0.1),
    gradeVital(v.inp, 500, 200),
  ].filter((grade): grade is SeoFindingStatus => grade !== null);
  // No sustituir métricas ausentes por 0: un valor ausente no es un aprobado.
  // Un fallo medido manda (error/warning); datos parciales que pasan quedan
  // como informativos hasta contar con la terna LCP/CLS/INP completa.
  const vitalsIncomplete = v.lcp === null || v.cls === null || v.inp === null;
  const vitalsStatus: SeoFindingStatus = vitalsGrades.length === 0
    ? 'info'
    : vitalsGrades.includes('error')
      ? 'error'
      : vitalsGrades.includes('warning')
        ? 'warning'
        : vitalsIncomplete
          ? 'info'
          : 'passed';
  add(
    'core-web-vitals', 'Técnico',
    vitalsStatus,
    'Core Web Vitals (lab)',
    `LCP ${v.lcp ?? '—'} ms · CLS ${v.cls ?? '—'} · INP ${v.inp ?? '—'} ms · TTFB ${v.ttfb ?? '—'} ms · FCP ${v.fcp ?? '—'} ms`,
    'Objetivos: LCP ≤ 2500 ms, CLS ≤ 0,1, INP ≤ 200 ms (p75 de tráfico real). El INP necesita interacción; confírmalo en campo con PageSpeed Insights / CrUX.',
    8,
    'https://web.dev/articles/vitals',
  );

  // ---- Social ------------------------------------------------------------

  const requiredOpenGraph = ['og:title', 'og:description', 'og:image', 'og:url'];
  const missingOpenGraph = requiredOpenGraph.filter((key) => !data.openGraph[key]);
  const ogImage = data.openGraph['og:image'] ?? '';
  add(
    'open-graph', 'Social',
    missingOpenGraph.length ? 'warning' : ogImage && !/^https?:\/\//i.test(ogImage) ? 'warning' : 'passed',
    'Open Graph',
    missingOpenGraph.length
      ? `Faltan: ${missingOpenGraph.join(', ')}.`
      : ogImage && !/^https?:\/\//i.test(ogImage)
        ? `og:image no es una URL absoluta: ${ogImage}`
        : 'Están presentes las etiquetas Open Graph principales.',
    'Declara og:title, og:description, og:image (URL absoluta, ≥ 1200×630) y og:url para controlar las vistas previas.',
    5,
  );

  add(
    'og-type', 'Social',
    data.openGraph['og:type'] ? 'passed' : 'info',
    'og:type',
    data.openGraph['og:type'] || 'No se declaró og:type (por defecto se asume "website").',
    'Declara og:type ("article", "product"…) y, en artículos, article:published_time y article:author.',
    2,
  );

  const requiredTwitter = ['twitter:card', 'twitter:title', 'twitter:description', 'twitter:image'];
  const missingTwitter = requiredTwitter.filter((key) => !data.twitter[key]);
  add(
    'twitter-card', 'Social',
    missingTwitter.length ? 'warning' : 'passed',
    'Twitter Card',
    missingTwitter.length
      ? `Faltan: ${missingTwitter.join(', ')}.`
      : 'Están presentes las etiquetas principales de Twitter Card.',
    'Declara twitter:card, title, description e image para las vistas previas en X y otras plataformas.',
    3,
  );

  const invalidJsonLd = data.jsonLd.filter((item) => !item.valid).length;
  add(
    'structured-data', 'Social',
    !data.jsonLd.length ? 'warning' : invalidJsonLd ? 'error' : 'passed',
    'Datos estructurados',
    !data.jsonLd.length
      ? 'No se encontró JSON-LD.'
      : `${data.jsonLd.length} bloques; ${invalidJsonLd} inválidos. Tipos: ${[...new Set(data.jsonLd.flatMap((item) => item.types))].join(', ') || '—'}.`,
    'Añade JSON-LD válido acorde al contenido; los motores de IA se apoyan en él aún más que la búsqueda clásica.',
    3,
    'https://developers.google.com/search/docs/appearance/structured-data/search-gallery',
  );

  if (data.jsonLd.length) {
    const deprecated = [...new Set(data.jsonLd.flatMap((item) => item.deprecated))];
    add(
      'structured-data-deprecated', 'Social',
      deprecated.length ? 'warning' : 'passed',
      'Tipos de schema sin resultados enriquecidos',
      deprecated.length
        ? `Estos tipos ya no generan rich results: ${deprecated.join(', ')}.`
        : 'Ningún tipo declarado está descontinuado.',
      'FAQ y HowTo dejaron de mostrar rich results (salvo gov/health), igual que los 7 tipos retirados en 2025. Mantén el marcado solo si aporta a otros consumidores.',
      3,
    );

    const missingProps = [...new Set(data.jsonLd.flatMap((item) => item.missingProps))];
    add(
      'structured-data-props', 'Social',
      missingProps.length ? 'warning' : 'passed',
      'Propiedades obligatorias de schema',
      missingProps.length
        ? `Faltan propiedades requeridas: ${missingProps.join(', ')}.`
        : 'Los bloques con tipos conocidos incluyen sus propiedades obligatorias.',
      'Completa las propiedades que Google exige por tipo (p. ej. Product necesita name, image y offers/review/aggregateRating).',
      4,
    );

    const eligible = data.jsonLd.some((item) => item.types.some((type) => RICH_RESULT_SCHEMA.has(type)));
    add(
      'structured-data-eligible', 'Social',
      eligible ? 'passed' : 'info',
      'Elegibilidad para resultados enriquecidos',
      eligible ? 'Hay al menos un tipo que puede generar resultados enriquecidos.' : 'Ningún tipo declarado es elegible para rich results de Google.',
      'Si el contenido encaja (Article, Product, Recipe, Event, Video…), añade el tipo correspondiente y valídalo con la Prueba de resultados enriquecidos.',
      2,
    );
  }

  // ---- IA (motores generativos) --------------------------------------------

  add(
    'ai-bots', 'IA',
    !probe.fetched ? 'info' : probe.robotsTxt.blockedAiBots.length ? 'info' : 'passed',
    'Acceso de bots de IA',
    !probe.fetched ? 'No se pudo comprobar robots.txt.'
      : probe.robotsTxt.blockedAiBots.length
        ? `robots.txt bloquea: ${probe.robotsTxt.blockedAiBots.join(', ')}.`
        : 'robots.txt no bloquea a los rastreadores de IA habituales.',
    'Decide de forma consciente: bloquear GPTBot, ClaudeBot, PerplexityBot, Google-Extended… evita el entrenamiento pero también las citas en respuestas de IA.',
    3,
  );

  add(
    'llms-txt', 'IA',
    !probe.fetched ? 'info' : probe.llmsTxt.found ? 'passed' : 'info',
    'Archivo llms.txt',
    !probe.fetched ? 'No se pudo comprobar /llms.txt.'
      : probe.llmsTxt.found ? 'Se encontró /llms.txt.'
      : 'No se encontró /llms.txt.',
    'Publica /llms.txt en la raíz con un resumen en Markdown y enlaces a tus páginas clave para orientar a los agentes de IA.',
    2,
  );

  const rendered = data.wordCount;
  const raw = probe.rawWordCount;
  add(
    'ssr-content', 'IA',
    !probe.fetched ? 'info'
      : rendered > 120 && raw < rendered * 0.3 ? 'warning'
      : 'passed',
    'Contenido en el HTML inicial (SSR)',
    !probe.fetched ? 'No se pudo comparar el HTML de origen con el renderizado.'
      : `HTML de origen ≈ ${raw} palabras · DOM renderizado ≈ ${rendered} palabras.`,
    'La mayoría de rastreadores de IA no ejecutan JavaScript. Renderiza el contenido principal en el servidor o con prerender.',
    5,
  );

  const answerable = between(data.firstParagraph.length, 40, 360) && data.headings.length >= 2;
  add(
    'answerable-format', 'IA',
    answerable ? 'passed' : 'info',
    'Formato apto para respuestas de IA',
    answerable
      ? 'La página abre con un párrafo-respuesta y usa varios encabezados.'
      : `El primer párrafo (${data.firstParagraph.length} caracteres) y la estructura de encabezados no siguen el patrón pregunta → respuesta directa.`,
    'Empieza cada sección con una respuesta directa de 2-3 frases, usa encabezados en forma de pregunta y HTML semántico (<article>, <section>).',
    3,
  );

  return findings;
}

export function calculateSeoScore(findings: SeoFinding[]): number {
  const scored = findings.filter((finding) => finding.status !== 'info');
  const possible = scored.reduce((sum, finding) => sum + finding.weight, 0);
  if (!possible) return 0;
  const earned = scored.reduce(
    (sum, finding) => sum + finding.weight * (finding.status === 'passed' ? 1 : finding.status === 'warning' ? 0.5 : 0),
    0,
  );
  return Math.round((earned / possible) * 100);
}

export function scoreByCategory(findings: SeoFinding[]): { category: SeoCategory; score: number; count: number }[] {
  return CATEGORIES.map((category) => {
    const subset = findings.filter((finding) => finding.category === category);
    return { category, score: calculateSeoScore(subset), count: subset.length };
  });
}

export function sortFindings(findings: SeoFinding[]): SeoFinding[] {
  const rank: Record<SeoFindingStatus, number> = { error: 0, warning: 1, info: 2, passed: 3 };
  return [...findings].sort((a, b) => rank[a.status] - rank[b.status] || b.weight - a.weight);
}
