import type { InspectCategory, PageFinding, PageFindingStatus, PageInspection } from './types';

const CATEGORIES: InspectCategory[] = ['Rendimiento', 'Accesibilidad', 'Seguridad', 'Calidad', 'Stack'];

function result(
  id: string,
  category: InspectCategory,
  status: PageFindingStatus,
  title: string,
  detail: string,
  recommendation: string,
  weight: number,
  docsUrl?: string,
): PageFinding {
  return { id, category, status, title, detail, recommendation, weight, ...(docsUrl ? { docsUrl } : {}) };
}

const mb = (bytes: number) => `${(bytes / 1024 / 1024).toFixed(1)} MB`;

// Allowlist de eventos para `q-inline-handlers`: evita falsos positivos como
// `<div only>` (el atributo `only` empieza por `on` pero no es un handler).
// El recolector en `InspectorTool.tsx` debe usar `isInlineHandlerAttribute`.
export const INLINE_EVENT_ALLOWLIST: ReadonlySet<string> = new Set([
  'abort', 'afterprint', 'animationcancel', 'animationend', 'animationiteration', 'animationstart',
  'auxclick', 'beforeinput', 'beforeprint', 'beforeunload', 'begin', 'blur', 'bounce', 'cancel',
  'canplay', 'canplaythrough', 'change', 'click', 'close', 'contextlost', 'contextmenu', 'contextrestored',
  'copy', 'cuechange', 'cut', 'dblclick', 'drag', 'dragend', 'dragenter', 'dragleave', 'dragover',
  'dragstart', 'drop', 'durationchange', 'emptied', 'end', 'ended', 'error', 'finish', 'focus',
  'focusin', 'focusout', 'formdata', 'hashchange', 'input', 'invalid', 'keydown', 'keypress', 'keyup',
  'languagechange', 'load', 'loadeddata', 'loadedmetadata', 'loadstart', 'message', 'messageerror',
  'mousedown', 'mouseenter', 'mouseleave', 'mousemove', 'mouseout', 'mouseover', 'mouseup',
  'mousewheel', 'offline', 'online', 'pagehide', 'pageshow', 'paste', 'pause', 'play', 'playing',
  'pointercancel', 'pointerdown', 'pointerenter', 'pointerleave', 'pointermove', 'pointerout',
  'pointerover', 'pointerup', 'popstate', 'progress', 'ratechange', 'rejectionhandled', 'repeat',
  'reset', 'resize', 'scroll', 'scrollend', 'search', 'seeked', 'seeking', 'select', 'selectionchange',
  'selectstart', 'show', 'slotchange', 'stalled', 'storage', 'submit', 'suspend', 'timeupdate',
  'toggle', 'touchcancel', 'touchend', 'touchmove', 'touchstart', 'transitioncancel', 'transitionend',
  'transitionrun', 'transitionstart', 'unhandledrejection', 'unload', 'volumechange', 'waiting',
  'webkitanimationend', 'webkitanimationiteration', 'webkitanimationstart', 'webkittransitionend',
  'wheel',
]);

export function isInlineHandlerAttribute(name: unknown): boolean {
  if (typeof name !== 'string') return false;
  const lowered = name.trim().toLowerCase();
  if (!/^on[a-z]+$/.test(lowered)) return false;
  return INLINE_EVENT_ALLOWLIST.has(lowered.slice(2));
}

// Etiquetas obsoletas que el recolector debe detectar (paridad con InspectorTool).
export const DEPRECATED_TAGS: readonly string[] = [
  'acronym', 'applet', 'basefont', 'bgsound', 'big', 'blink', 'center', 'dir',
  'font', 'frame', 'frameset', 'isindex', 'keygen', 'listing', 'marquee',
  'menuitem', 'multicol', 'nextid', 'nobr', 'noembed', 'noframes', 'plaintext',
  'spacer', 'strike', 'tt', 'u', 'xmp',
];

export function auditPage(data: PageInspection): PageFinding[] {
  const findings: PageFinding[] = [];
  const add = (...args: Parameters<typeof result>) => findings.push(result(...args));
  const perf = data.performance;
  const probe = data.probe;
  const isHttps = data.url.startsWith('https://');
  const headers = probe.headers;

  // ---- Rendimiento --------------------------------------------------------

  add(
    'ttfb', 'Rendimiento',
    perf.ttfb === null ? 'info' : perf.ttfb > 1800 ? 'error' : perf.ttfb > 800 ? 'warning' : 'passed',
    'Time to First Byte',
    perf.ttfb === null ? 'La página no expuso timing de navegación.' : `${perf.ttfb} ms hasta el primer byte.`,
    'Objetivo < 800 ms. Mejora backend, caché de servidor/CDN y usa HTTP/2 o HTTP/3.',
    7,
    'https://web.dev/articles/ttfb',
  );

  const gradeLcp = (lcp: number | null): PageFindingStatus | null => {
    if (lcp === null) return null;
    if (lcp > 4000) return 'error';
    if (lcp > 2500) return 'warning';
    return 'passed';
  };
  const gradeCls = (cls: number | null): PageFindingStatus | null => {
    if (cls === null) return null;
    if (cls > 0.25) return 'error';
    if (cls > 0.1) return 'warning';
    return 'passed';
  };
  const gradeInp = (inp: number | null): PageFindingStatus | null => {
    if (inp === null || inp === undefined) return null;
    if (inp > 500) return 'error';
    if (inp > 200) return 'warning';
    return 'passed';
  };
  const inpValue = perf.inp ?? null;
  const renderGrades = [gradeLcp(perf.lcp), gradeCls(perf.cls), gradeInp(inpValue)].filter(
    (grade): grade is PageFindingStatus => grade !== null,
  );
  // No sustituir métricas ausentes por 0: un valor ausente no es un aprobado.
  // Si alguna métrica medida falla, manda el peor resultado; si todas las
  // medidas pasan pero falta alguna, queda como informativo (no verificado).
  // El INP necesita interacción real: en laboratorio suele estar ausente.
  const renderIncomplete = perf.lcp === null || perf.cls === null || inpValue === null;
  const renderStatus: PageFindingStatus = renderGrades.length === 0
    ? 'info'
    : renderGrades.includes('error')
      ? 'error'
      : renderGrades.includes('warning')
        ? 'warning'
        : renderIncomplete
          ? 'info'
          : 'passed';
  const observationLabel = perf.observationMs ? ` · muestra ${perf.observationMs} ms` : '';
  add(
    'render-timing', 'Rendimiento',
    renderStatus,
    'Métricas de pintado (lab)',
    `FCP ${perf.fcp ?? '—'} ms · LCP ${perf.lcp ?? '—'} ms · CLS ${perf.cls ?? '—'} · INP ${inpValue ?? '—'}${typeof inpValue === 'number' ? ' ms' : ''} · DCL ${perf.domContentLoaded} ms · Load ${perf.load} ms${observationLabel}`,
    'Objetivos de laboratorio: LCP ≤ 2500 ms, CLS ≤ 0,1, INP ≤ 200 ms. El INP requiere interacción; confirma en campo con PageSpeed Insights / CrUX.',
    6,
    'https://web.dev/articles/vitals',
  );

  add(
    'long-tasks', 'Rendimiento',
    perf.longTasks === 0 ? 'passed' : perf.longTaskTime > 1500 || perf.longTasks > 8 ? 'warning' : 'info',
    `Tareas largas del hilo principal${perf.observationMs ? ` (muestra ${perf.observationMs} ms)` : ' (muestra ~900 ms)'}`,
    perf.longTasks === 0
      ? `No se registraron tareas largas (> 50 ms) durante la observación${perf.observationMs ? ` de ${perf.observationMs} ms` : ' de ~900 ms'}.`
      : `${perf.longTasks} tareas largas, ${perf.longTaskTime} ms bloqueando el hilo principal durante ${perf.observationMs ? `${perf.observationMs} ms de observación` : '~900 ms de observación'}. Ventana corta de laboratorio: confirma con una traza más larga si hay dudas.`,
    'Divide el JavaScript, difiere lo no crítico y usa web workers para el trabajo pesado. Las tareas largas empeoran el INP.',
    5,
    'https://web.dev/articles/long-tasks-devtools',
  );

  add(
    'js-heap', 'Rendimiento',
    perf.jsHeapUsedMb === null ? 'info'
      : perf.jsHeapUsedMb > 100 ? 'warning'
      : perf.jsHeapUsedMb > 50 ? 'info'
      : 'passed',
    'Memoria JS',
    perf.jsHeapUsedMb === null
      ? 'El navegador no expuso performance.memory.'
      : `${perf.jsHeapUsedMb} MB usados${perf.jsHeapLimitMb ? ` de ${perf.jsHeapLimitMb} MB` : ''}.`,
    'Un heap alto en carga suele indicar fugas, listas sin virtualizar o librerías duplicadas.',
    3,
  );

  add(
    'page-weight', 'Rendimiento',
    data.resources.transferSize > 6 * 1024 * 1024 ? 'error'
      : data.resources.transferSize > 3 * 1024 * 1024 ? 'warning'
      : 'passed',
    'Peso transferido',
    `${mb(data.resources.transferSize)} en ${data.resources.total} recursos.`,
    'Comprime imágenes, aplica code-splitting y elimina dependencias no usadas. Objetivo móvil < 1,5-2 MB.',
    5,
  );

  const thirdShare = data.resources.transferSize ? perf.thirdPartyBytes / data.resources.transferSize : 0;
  add(
    'third-party', 'Rendimiento',
    thirdShare > 0.6 ? 'warning' : thirdShare > 0.35 ? 'info' : 'passed',
    'Peso de terceros',
    `${mb(perf.thirdPartyBytes)} (${Math.round(thirdShare * 100)}%) desde ${data.resources.externalDomains.length} dominios externos (primera vista; la caché reduce estas cifras en visitas repetidas).`,
    'Audita etiquetas de marketing y widgets; cárgalos con `async`/`defer` o bajo demanda.',
    4,
  );

  add(
    'request-count', 'Rendimiento',
    data.resources.total > 150 ? 'warning' : data.resources.total > 80 ? 'info' : 'passed',
    'Número de peticiones',
    `${data.resources.total} recursos cargados.`,
    'Agrupa bundles, usa sprites/íconos SVG en línea y aprovecha la caché para reducir peticiones.',
    3,
  );

  add(
    'render-blocking', 'Rendimiento',
    perf.renderBlocking > 5 ? 'warning' : perf.renderBlocking > 2 ? 'info' : 'passed',
    'Recursos que bloquean el render',
    `${perf.renderBlocking} hojas de estilo o scripts síncronos en el <head>.`,
    'Inserta el CSS crítico en línea, difiere el resto y añade `defer`/`async` a los scripts.',
    4,
  );

  add(
    'dom-size', 'Rendimiento',
    data.dom.nodes > 1500 || data.dom.maxDepth > 32 ? 'warning' : data.dom.nodes > 800 ? 'info' : 'passed',
    'Tamaño del DOM',
    `${data.dom.nodes} nodos · profundidad ${data.dom.maxDepth} · ${data.dom.iframes} iframes.`,
    'Un DOM grande ralentiza estilos, layout y el INP. Objetivo < 1500 nodos y < 32 niveles.',
    3,
  );

  // ---- Accesibilidad ----------------------------------------------------

  add(
    'a11y-lang', 'Accesibilidad',
    !data.language ? 'error' : 'passed',
    'Idioma del documento',
    data.language ? `lang="${data.language}"${data.dir ? ` dir="${data.dir}"` : ''}` : 'El elemento <html> no declara lang.',
    'Declara <html lang> para que los lectores de pantalla usen la pronunciación correcta.',
    6,
    'https://dequeuniversity.com/rules/axe/4.9/html-has-lang',
  );

  add(
    'a11y-title', 'Accesibilidad',
    !data.title.trim() ? 'error' : 'passed',
    'Título del documento',
    data.title.trim() || 'La página no tiene <title>.',
    'Cada página necesita un <title> único y descriptivo.',
    5,
  );

  add(
    'a11y-landmark-main', 'Accesibilidad',
    data.a11y.landmarks.main === 0 ? 'warning' : data.a11y.landmarks.main > 1 ? 'warning' : 'passed',
    'Región principal',
    `main: ${data.a11y.landmarks.main} · nav: ${data.a11y.landmarks.nav} · header: ${data.a11y.landmarks.header} · footer: ${data.a11y.landmarks.footer}`,
    'Usa un único <main> y landmarks (<nav>, <header>, <footer>) para permitir la navegación por regiones.',
    4,
  );

  add(
    'a11y-h1', 'Accesibilidad',
    data.headings.h1.length === 0 ? 'error' : data.headings.h1.length > 1 ? 'warning' : 'passed',
    'Encabezado H1',
    `${data.headings.h1.length} encabezados H1.`,
    'Usa un H1 por página que describa su contenido.',
    4,
  );

  add(
    'a11y-heading-order', 'Accesibilidad',
    data.headingOrderJumps ? 'warning' : 'passed',
    'Orden de encabezados',
    data.headingOrderJumps ? `${data.headingOrderJumps} saltos de nivel (p. ej. H2 → H4).` : 'Sin saltos de nivel.',
    'No te saltes niveles de encabezado; la jerarquía guía a los lectores de pantalla.',
    3,
  );

  add(
    'a11y-img-alt', 'Accesibilidad',
    data.images.missingAlt ? 'error' : 'passed',
    'Imágenes sin alt',
    data.images.missingAlt
      ? `${data.images.missingAlt} de ${data.images.total} imágenes no declaran alt.`
      : `Las ${data.images.total} imágenes declaran alt.`,
    'Añade alt descriptivo; usa alt="" solo para imágenes decorativas.',
    5,
    'https://dequeuniversity.com/rules/axe/4.9/image-alt',
  );

  add(
    'a11y-control-name', 'Accesibilidad',
    data.a11y.controlsNoName > 0 ? 'error' : 'passed',
    'Controles sin nombre accesible',
    data.a11y.controlsNoName > 0
      ? `${data.a11y.controlsNoName} botones o enlaces sin texto, aria-label ni title.`
      : 'Todos los botones y enlaces tienen nombre accesible.',
    'Cada control interactivo necesita un nombre: texto visible, aria-label o aria-labelledby.',
    5,
    'https://dequeuniversity.com/rules/axe/4.9/button-name',
  );

  add(
    'a11y-input-label', 'Accesibilidad',
    data.a11y.inputsNoLabel > 0 ? 'error' : 'passed',
    'Campos de formulario sin etiqueta',
    data.a11y.inputsNoLabel > 0
      ? `${data.a11y.inputsNoLabel} campos sin <label>, aria-label ni aria-labelledby.`
      : 'Todos los campos tienen etiqueta.',
    'Asocia cada input con un <label for> o proporciona aria-label.',
    5,
    'https://dequeuniversity.com/rules/axe/4.9/label',
  );

  add(
    'a11y-aria-refs', 'Accesibilidad',
    data.a11y.ariaRefsBroken > 0 ? 'error' : 'passed',
    'Referencias ARIA rotas',
    data.a11y.ariaRefsBroken > 0
      ? `${data.a11y.ariaRefsBroken} atributos aria-labelledby/aria-describedby apuntan a un id inexistente.`
      : 'Las referencias ARIA apuntan a elementos existentes.',
    'Corrige los ids referenciados o elimina el atributo; una referencia rota deja el elemento sin nombre.',
    4,
  );

  add(
    'a11y-tabindex', 'Accesibilidad',
    data.a11y.positiveTabindex > 0 ? 'warning' : 'passed',
    'tabindex positivo',
    data.a11y.positiveTabindex > 0
      ? `${data.a11y.positiveTabindex} elementos usan tabindex > 0.`
      : 'No se usa tabindex positivo.',
    'Evita tabindex > 0: rompe el orden natural de foco. Usa 0 o reordena el DOM.',
    3,
  );

  add(
    'a11y-skip-link', 'Accesibilidad',
    data.a11y.skipLink ? 'passed' : 'info',
    'Enlace para saltar al contenido',
    data.a11y.skipLink ? 'Se detectó un enlace "saltar al contenido".' : 'No se detectó un skip link.',
    'Añade un enlace inicial que salte al <main> para usuarios de teclado.',
    2,
  );

  add(
    'a11y-viewport-zoom', 'Accesibilidad',
    data.viewportBlocksZoom ? 'warning' : 'passed',
    'Zoom del usuario',
    data.viewportBlocksZoom ? `El viewport bloquea el zoom: ${data.viewportContent}` : 'El viewport permite hacer zoom.',
    'No uses user-scalable=no ni maximum-scale=1: impide ampliar a personas con baja visión.',
    3,
  );

  add(
    'a11y-autofocus', 'Accesibilidad',
    data.a11y.autofocus > 0 ? 'warning' : 'passed',
    'Atributo autofocus',
    data.a11y.autofocus > 0
      ? `${data.a11y.autofocus} elemento(s) usan autofocus: mueve el foco sin pedirlo y desorienta a lectores de pantalla.`
      : 'Ningún elemento usa autofocus.',
    'Evita autofocus: deja que el usuario controle el foco inicial. Si necesitas guiar, hazlo tras una acción explícita y gestiona el foco con JS.',
    2,
    'https://dequeuniversity.com/rules/axe/4.9/autofocus',
  );

  // ---- Seguridad ------------------------------------------------------

  add(
    'sec-https', 'Seguridad',
    isHttps ? 'passed' : 'error',
    'HTTPS',
    isHttps ? 'La página se sirve por HTTPS.' : 'La página no usa HTTPS.',
    'Sirve todo el sitio por HTTPS con un certificado válido y redirige el tráfico http.',
    8,
  );

  add(
    'sec-mixed-content', 'Seguridad',
    data.security.mixedContent > 0 ? 'error' : 'passed',
    'Contenido mixto',
    data.security.mixedContent > 0
      ? `${data.security.mixedContent} recursos http:// dentro de una página https.`
      : 'Sin contenido mixto.',
    'Actualiza todas las URLs de recursos a https:// o usa rutas relativas al protocolo.',
    isHttps ? 6 : 1,
  );

  add(
    'sec-csp', 'Seguridad',
    !probe.fetched ? 'info'
      : !headers.csp && !headers.cspReportOnly ? 'warning'
      : !headers.csp && headers.cspReportOnly ? 'info'
      : /script-src[^;]*'unsafe-inline'/.test(headers.csp) ? 'info'
      : 'passed',
    'Content-Security-Policy',
    !probe.fetched ? 'No se pudo leer la respuesta HTTP.'
      : headers.csp ? `CSP presente${/'unsafe-inline'/.test(headers.csp) ? " (contiene 'unsafe-inline')" : ''}.`
      : headers.cspReportOnly ? 'Solo CSP en modo report-only.'
      : 'Sin cabecera Content-Security-Policy.',
    'Define una CSP que restrinja script-src y object-src; es la mejor mitigación contra XSS.',
    6,
    'https://developer.mozilla.org/docs/Web/HTTP/CSP',
  );

  add(
    'sec-nosniff', 'Seguridad',
    !probe.fetched ? 'info' : /nosniff/i.test(headers.xContentTypeOptions) ? 'passed' : 'warning',
    'X-Content-Type-Options',
    !probe.fetched ? 'No verificado.' : headers.xContentTypeOptions ? headers.xContentTypeOptions : 'Ausente.',
    'Envía `X-Content-Type-Options: nosniff` para impedir el MIME sniffing.',
    3,
  );

  add(
    'sec-framing', 'Seguridad',
    !probe.fetched ? 'info'
      : headers.xFrameOptions || /frame-ancestors/i.test(headers.csp) ? 'passed'
      : 'warning',
    'Protección contra clickjacking',
    !probe.fetched ? 'No verificado.'
      : headers.xFrameOptions ? `X-Frame-Options: ${headers.xFrameOptions}`
      : /frame-ancestors/i.test(headers.csp) ? 'CSP frame-ancestors presente.'
      : 'Sin X-Frame-Options ni CSP frame-ancestors.',
    'Añade `frame-ancestors` en la CSP (o X-Frame-Options: DENY/SAMEORIGIN) salvo que necesites ser embebido.',
    4,
  );

  add(
    'sec-hsts', 'Seguridad',
    !probe.fetched ? 'info' : !isHttps ? 'info' : headers.hsts ? 'passed' : 'warning',
    'HSTS',
    !probe.fetched ? 'No verificado.' : headers.hsts ? `Strict-Transport-Security: ${headers.hsts}` : 'Sin cabecera HSTS.',
    'Envía `Strict-Transport-Security` con max-age largo para forzar HTTPS.',
    3,
  );

  add(
    'sec-referrer-policy', 'Seguridad',
    !probe.fetched ? 'info' : headers.referrerPolicy ? 'passed' : 'info',
    'Referrer-Policy',
    !probe.fetched ? 'No verificado.' : headers.referrerPolicy || 'Sin cabecera Referrer-Policy explícita.',
    'Declara `Referrer-Policy: strict-origin-when-cross-origin` (o más estricta) para no filtrar URLs.',
    2,
  );

  add(
    'sec-permissions-policy', 'Seguridad',
    !probe.fetched ? 'info' : headers.permissionsPolicy ? 'passed' : 'info',
    'Permissions-Policy',
    !probe.fetched ? 'No verificado.' : headers.permissionsPolicy || 'Sin cabecera Permissions-Policy.',
    'Restringe APIs potentes (cámara, micrófono, geolocalización) que la página no necesite.',
    2,
  );

  add(
    'sec-coop-coep', 'Seguridad',
    !probe.fetched ? 'info'
      : headers.coop && headers.coep ? 'passed'
      : !headers.coop && !headers.coep ? 'warning'
      : 'info',
    'Aislamiento cross-origin (COOP/COEP)',
    !probe.fetched ? 'No verificado.'
      : headers.coop && headers.coep
        ? `COOP: ${headers.coop} · COEP: ${headers.coep}.`
        : !headers.coop && !headers.coep
          ? 'Sin cabeceras Cross-Origin-Opener-Policy ni Cross-Origin-Embedder-Policy.'
          : `Parcial: COOP ${headers.coop || 'ausente'} · COEP ${headers.coep || 'ausente'}.`,
    'Declara COOP y COEP para habilitar el aislamiento cross-origin (SharedArrayBuffer, alto rendimiento) y endurecer Spectre. Si no los necesitas, este aviso es informativo.',
    2,
    'https://developer.mozilla.org/docs/Web/HTTP/Headers/Cross-Origin-Opener-Policy',
  );

  add(
    'sec-unsafe-blank', 'Seguridad',
    data.links.unsafeBlank > 0 ? 'warning' : 'passed',
    'target="_blank" sin rel',
    data.links.unsafeBlank > 0
      ? `${data.links.unsafeBlank} enlaces con target="_blank" sin noopener/noreferrer.`
      : 'Los enlaces a nueva pestaña declaran noopener.',
    'Añade rel="noopener" (los navegadores modernos lo aplican por defecto, pero no todos).',
    3,
  );

  add(
    'sec-js-url', 'Seguridad',
    data.links.jsUrl > 0 ? 'warning' : 'passed',
    'Enlaces javascript:',
    data.links.jsUrl > 0 ? `${data.links.jsUrl} enlaces usan href="javascript:".` : 'Sin enlaces javascript:.',
    'Sustituye href="javascript:" por botones con manejadores de eventos; suele chocar con la CSP.',
    2,
  );

  add(
    'sec-sri', 'Seguridad',
    data.quality.scriptsNoSri > 0 ? 'info' : 'passed',
    'Subresource Integrity',
    data.quality.scriptsNoSri > 0
      ? `${data.quality.scriptsNoSri} scripts de otros orígenes sin atributo integrity.`
      : 'Los scripts de terceros usan integrity o son del mismo origen.',
    'Añade integrity + crossorigin a los scripts de CDN para detectar manipulaciones.',
    2,
  );

  add(
    'sec-password-http', 'Seguridad',
    data.security.passwordFormsOnHttp > 0 ? 'error' : 'passed',
    'Contraseñas sobre HTTP',
    data.security.passwordFormsOnHttp > 0
      ? `${data.security.passwordFormsOnHttp} campos de contraseña servidos por HTTP.`
      : 'Sin campos de contraseña inseguros.',
    'Nunca sirvas formularios con contraseña por HTTP.',
    7,
  );

  add(
    'sec-form-action-http', 'Seguridad',
    data.security.formsToHttp > 0 ? 'error' : 'passed',
    'Formularios que envían a HTTP',
    data.security.formsToHttp > 0
      ? `${data.security.formsToHttp} formularios tienen action con http://.`
      : 'Los formularios envían por HTTPS.',
    'El destino de cualquier formulario debe ser https://.',
    5,
  );

  const insecureCookies = probe.cookies.filter((cookie) => !cookie.secure || cookie.sameSite === 'no_restriction' || cookie.sameSite === '');
  add(
    'sec-cookies', 'Seguridad',
    !probe.cookiesAvailable ? 'info' : insecureCookies.length ? 'warning' : probe.cookies.length ? 'passed' : 'info',
    'Atributos de cookies',
    !probe.cookiesAvailable ? 'No se pudo leer el almacén de cookies.'
      : !probe.cookies.length ? 'La página no tiene cookies.'
      : insecureCookies.length
        ? `${insecureCookies.length} de ${probe.cookies.length} cookies sin Secure o con SameSite laxo: ${insecureCookies.slice(0, 6).map((cookie) => cookie.name).join(', ')}.`
        : `Las ${probe.cookies.length} cookies usan Secure y SameSite.`,
    'Marca las cookies con Secure, HttpOnly (si no las lee JS) y SameSite=Lax o Strict.',
    4,
  );

  add(
    'sec-version-disclosure', 'Seguridad',
    !probe.fetched ? 'info' : headers.xPoweredBy || /\/\d/.test(headers.server) ? 'info' : 'passed',
    'Divulgación de versiones',
    !probe.fetched ? 'No verificado.'
      : [headers.server && `Server: ${headers.server}`, headers.xPoweredBy && `X-Powered-By: ${headers.xPoweredBy}`].filter(Boolean).join(' · ') || 'Sin cabeceras que revelen versiones.',
    'Oculta o generaliza las cabeceras Server y X-Powered-By para no exponer software y versión.',
    1,
  );

  // ---- Calidad -----------------------------------------------------

  add(
    'q-doctype', 'Calidad',
    data.quirksMode ? 'error' : data.doctype !== 'html5' ? 'warning' : 'passed',
    'DOCTYPE y modo de renderizado',
    data.quirksMode
      ? 'El navegador está en quirks mode (DOCTYPE ausente o incorrecto).'
      : data.doctype === 'html5' ? '<!DOCTYPE html> presente; standards mode.'
      : data.doctype === 'legacy' ? 'DOCTYPE antiguo (HTML 4 / XHTML).'
      : 'Sin DOCTYPE.',
    'Empieza el documento con <!DOCTYPE html> para forzar el standards mode.',
    4,
  );

  add(
    'q-charset', 'Calidad',
    !data.charset ? 'warning' : 'passed',
    'Codificación de caracteres',
    data.charset || 'Sin codificación declarada.',
    'Declara <meta charset="utf-8"> como primer elemento del <head>.',
    2,
  );

  add(
    'q-duplicate-ids', 'Calidad',
    data.dom.duplicateIds.length ? 'warning' : 'passed',
    'IDs duplicados',
    data.dom.duplicateIds.length
      ? `${data.dom.duplicateIds.length} ids repetidos: ${data.dom.duplicateIds.slice(0, 8).join(', ')}${data.dom.duplicateIds.length > 8 ? '…' : ''}`
      : 'Todos los id son únicos.',
    'Los id duplicados rompen label[for], aria-* y document.getElementById.',
    3,
  );

  add(
    'q-deprecated-tags', 'Calidad',
    data.quality.deprecatedTags.length ? 'warning' : 'passed',
    'Elementos obsoletos',
    data.quality.deprecatedTags.length
      ? `Se usan: ${data.quality.deprecatedTags.join(', ')}.`
      : 'Sin elementos HTML obsoletos.',
    'Sustituye <center>, <font>, <marquee>, <b>/<i> semánticos, etc. por CSS y HTML moderno.',
    2,
  );

  add(
    'q-inline-handlers', 'Calidad',
    data.quality.inlineEventHandlers > 15 ? 'warning' : data.quality.inlineEventHandlers > 0 ? 'info' : 'passed',
    'Manejadores de eventos en línea',
    `${data.quality.inlineEventHandlers} atributos on* en el HTML · ${data.quality.inlineStyles} atributos style.`,
    'Mueve la lógica a scripts y los estilos a hojas de estilo; los handlers en línea chocan con la CSP.',
    2,
  );

  add(
    'q-iframe-sandbox', 'Calidad',
    data.dom.crossOriginIframesNoSandbox > 0 ? 'info' : 'passed',
    'iframes de otros orígenes sin sandbox',
    data.dom.crossOriginIframesNoSandbox > 0
      ? `${data.dom.crossOriginIframesNoSandbox} de ${data.dom.iframes} iframes son de otro origen y no usan sandbox.`
      : `${data.dom.iframes} iframes; los de otro origen usan sandbox.`,
    'Aplica el atributo sandbox con la lista mínima de permisos a los iframes de terceros.',
    2,
  );

  // ---- Stack -----------------------------------------------------

  add(
    'stack-frameworks', 'Stack',
    'info',
    'Frameworks y librerías',
    [
      data.tech.frameworks.length ? `Frameworks: ${data.tech.frameworks.join(', ')}` : '',
      data.tech.libraries.length ? `Librerías: ${data.tech.libraries.join(', ')}` : '',
      data.metaGenerator ? `generator: ${data.metaGenerator}` : '',
    ].filter(Boolean).join(' · ') || 'No se detectó un framework conocido.',
    'Informativo: detección por globales y marcadores del DOM.',
    0,
  );

  add(
    'stack-third-parties', 'Stack',
    'info',
    'Terceros detectados',
    [
      data.tech.analytics.length ? `Analítica: ${data.tech.analytics.join(', ')}` : '',
      data.tech.cdns.length ? `CDN: ${data.tech.cdns.join(', ')}` : '',
      `Dominios externos: ${data.resources.externalDomains.length}`,
    ].filter(Boolean).join(' · '),
    'Revisa qué terceros cargan en tu página y su impacto en privacidad y rendimiento.',
    0,
  );

  add(
    'stack-fonts', 'Stack',
    data.fonts.count > 4 ? 'warning' : 'info',
    'Fuentes web',
    data.fonts.count
      ? `${data.fonts.count} familias${data.fonts.families.length ? `: ${data.fonts.families.slice(0, 6).join(', ')}` : ''}${data.fonts.providers.length ? ` · vía ${data.fonts.providers.join(', ')}` : ''}`
      : 'No se detectaron @font-face ni fuentes alojadas.',
    'Limita el número de familias y variantes, usa `font-display: swap` y precarga la fuente principal.',
    2,
  );

  add(
    'stack-service-worker', 'Stack',
    data.serviceWorker ? 'passed' : 'info',
    'Service worker',
    data.serviceWorker ? 'Hay un service worker registrado.' : 'Sin service worker.',
    'Un service worker permite caché offline y control fino de la red; opcional según el proyecto.',
    1,
  );

  add(
    'stack-pwa-manifest', 'Stack',
    data.manifest ? 'passed' : 'info',
    'Manifiesto de aplicación web',
    data.manifest || 'Sin <link rel="manifest">.',
    'Añade un manifest para permitir la instalación como PWA (nombre, iconos, theme-color).',
    1,
  );

  return findings;
}

export function calculatePageScore(findings: PageFinding[]): number {
  const scored = findings.filter((finding) => finding.status !== 'info' && finding.weight > 0);
  const possible = scored.reduce((sum, finding) => sum + finding.weight, 0);
  if (!possible) return 0;
  const earned = scored.reduce(
    (sum, finding) => sum + finding.weight * (finding.status === 'passed' ? 1 : finding.status === 'warning' ? 0.5 : 0),
    0,
  );
  return Math.round((earned / possible) * 100);
}

export function scoreByCategory(findings: PageFinding[]): { category: InspectCategory; score: number; count: number }[] {
  return CATEGORIES.map((category) => {
    const subset = findings.filter((finding) => finding.category === category);
    return { category, score: calculatePageScore(subset), count: subset.length };
  });
}

export function sortFindings(findings: PageFinding[]): PageFinding[] {
  const rank: Record<PageFindingStatus, number> = { error: 0, warning: 1, info: 2, passed: 3 };
  return [...findings].sort((a, b) => rank[a.status] - rank[b.status] || b.weight - a.weight);
}
