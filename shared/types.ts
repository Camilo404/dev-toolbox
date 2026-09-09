export type ToolId = 'json' | 'jwt' | 'encoders' | 'time-uuid' | 'diff' | 'regex' | 'url' | 'hash' | 'snippets' | 'inspector' | 'seo' | 'network' | 'color' | 'design' | 'visual-a11y' | 'site-storage';
export type Theme = 'light' | 'dark' | 'system';
export type LanguagePreference = 'system' | 'es' | 'en';

export interface Snippet {
  id: string;
  title: string;
  content: string;
  language: string;
  tags: string[];
  createdAt: number;
  updatedAt: number;
}

export interface AppState {
  // Widened from the `3` literal so stored payloads from older/newer
  // versions typecheck; runtime stamping uses CURRENT_STATE_VERSION.
  version: number;
  theme: Theme;
  language: LanguagePreference;
  activeTool: ToolId;
  snippets: Snippet[];
  colorHistory: string[];
  colorPalette: string[];
}

export interface InspectCookie {
  name: string;
  domain: string;
  secure: boolean;
  httpOnly: boolean;
  sameSite: string;
  session: boolean;
}

export interface InspectProbe {
  fetched: boolean;
  status: number;
  headers: {
    csp: string;
    cspReportOnly: string;
    xContentTypeOptions: string;
    xFrameOptions: string;
    referrerPolicy: string;
    permissionsPolicy: string;
    hsts: string;
    coop: string;
    coep: string;
    server: string;
    xPoweredBy: string;
    cacheControl: string;
  };
  cookies: InspectCookie[];
  cookiesAvailable: boolean;
}

export interface PageInspection {
  url: string;
  title: string;
  description: string;
  language: string;
  dir: string;
  canonical: string;
  charset: string;
  doctype: 'html5' | 'legacy' | 'none';
  quirksMode: boolean;
  metaGenerator: string;
  viewportContent: string;
  viewportBlocksZoom: boolean;
  serviceWorker: boolean;
  manifest: string;
  openGraph: Record<string, string>;
  headings: Record<'h1' | 'h2' | 'h3', string[]>;
  headingOrderJumps: number;
  viewport: { width: number; height: number; devicePixelRatio: number };
  dom: { nodes: number; maxDepth: number; duplicateIds: string[]; iframes: number; crossOriginIframesNoSandbox: number };
  links: { total: number; external: number; empty: number; insecure: number; unsafeBlank: number; jsUrl: number };
  images: { total: number; missingAlt: number };
  forms: number;
  scripts: string[];
  stylesheets: string[];
  resources: { total: number; externalDomains: string[]; transferSize: number };
  performance: {
    domContentLoaded: number;
    load: number;
    ttfb: number | null;
    fcp: number | null;
    lcp: number | null;
    cls: number | null;
    inp?: number | null;
    observationMs?: number;
    longTasks: number;
    longTaskTime: number;
    jsHeapUsedMb: number | null;
    jsHeapLimitMb: number | null;
    renderBlocking: number;
    resourceByType: { type: string; count: number; bytes: number }[];
    thirdPartyBytes: number;
    largestResources: { url: string; type: string; bytes: number; durationMs: number }[];
  };
  a11y: {
    landmarks: { main: number; nav: number; header: number; footer: number };
    controlsNoName: number;
    inputsNoLabel: number;
    positiveTabindex: number;
    skipLink: boolean;
    ariaRefsBroken: number;
    autofocus: number;
  };
  quality: {
    deprecatedTags: string[];
    inlineEventHandlers: number;
    inlineStyles: number;
    scriptsNoSri: number;
  };
  tech: { frameworks: string[]; analytics: string[]; cdns: string[]; libraries: string[] };
  fonts: { count: number; families: string[]; providers: string[] };
  security: { mixedContent: number; passwordFormsOnHttp: number; formsToHttp: number };
  cookiesClient: number;
  localStorage: Record<string, string>;
  sessionStorage: Record<string, string>;
  probe: InspectProbe;
}

export type InspectCategory = 'Rendimiento' | 'Accesibilidad' | 'Seguridad' | 'Calidad' | 'Stack';
export type PageFindingStatus = 'error' | 'warning' | 'passed' | 'info';

export interface PageFinding {
  id: string;
  category: InspectCategory;
  status: PageFindingStatus;
  title: string;
  detail: string;
  recommendation: string;
  weight: number;
  docsUrl?: string;
}

export type InspectMessage = { type: 'inspect:probe'; url: string };

export interface SeoHreflang {
  lang: string;
  href: string;
}

export interface SeoJsonLdBlock {
  valid: boolean;
  types: string[];
  error: string;
  deprecated: string[];
  missingProps: string[];
}

export interface SeoVitals {
  lcp: number | null;
  cls: number | null;
  inp: number | null;
  fcp: number | null;
  ttfb: number | null;
}

export interface SeoProbe {
  fetched: boolean;
  http: {
    status: number;
    redirected: boolean;
    finalUrl: string;
    headers: {
      xRobotsTag: string;
      hsts: boolean;
      contentEncoding: string;
      contentType: string;
      cacheControl: string;
      server: string;
    };
  };
  robotsTxt: {
    found: boolean;
    fetchError: string;
    blocksThisUrl: boolean;
    sitemaps: string[];
    blockedAiBots: string[];
  };
  sitemap: {
    found: boolean;
    valid: boolean;
    includesThisUrl: boolean;
    urlCount: number;
  };
  llmsTxt: { found: boolean };
  rawWordCount: number;
}

export interface SeoPageData {
  url: string;
  title: string;
  description: string;
  canonical: string;
  canonicalCount: number;
  language: string;
  charset: string;
  charsetEarly: boolean;
  viewport: string;
  viewportBlocksZoom: boolean;
  robots: string;
  metaRobotsGooglebot: string;
  metaRefresh: string;
  favicon: string;
  headings: { level: number; text: string }[];
  images: {
    total: number;
    missingAlt: number;
    emptyAlt: number;
    missingDimensions: number;
    lazyLoaded: number;
    nextGen: number;
  };
  links: {
    total: number;
    internal: number;
    external: number;
    emptyText: number;
    missingHref: number;
    nofollow: number;
    genericText: number;
    insecure: number;
  };
  openGraph: Record<string, string>;
  twitter: Record<string, string>;
  hreflang: SeoHreflang[];
  jsonLd: SeoJsonLdBlock[];
  wordCount: number;
  textHtmlRatio: number;
  domNodes: number;
  domDepth: number;
  author: string;
  publishedDate: string;
  modifiedDate: string;
  breadcrumb: boolean;
  firstParagraph: string;
  vitals: SeoVitals;
}

export type SeoSnapshot = SeoPageData & {
  titleWidthPx: number;
  descriptionWidthPx: number;
  probe: SeoProbe;
};

export type SeoFindingStatus = 'error' | 'warning' | 'passed' | 'info';

export type SeoCategory = 'Esencial' | 'Contenido' | 'Social' | 'Técnico' | 'IA';

export interface SeoFinding {
  id: string;
  category: SeoCategory;
  status: SeoFindingStatus;
  title: string;
  detail: string;
  recommendation: string;
  weight: number;
  docsUrl?: string;
}

export type SeoMessage = { type: 'seo:probe'; url: string };

export interface ToolTransfer {
  toolId: ToolId;
  value: string;
  createdAt: number;
}

export type NetworkRequestState = 'pending' | 'complete' | 'error';

export interface NetworkHeader {
  name: string;
  value: string;
}

export interface NetworkRequest {
  id: string;
  url: string;
  method: string;
  type: string;
  startedAt: number;
  completedAt?: number;
  duration?: number;
  status?: number;
  statusText?: string;
  state: NetworkRequestState;
  fromCache: boolean;
  ip?: string;
  initiator?: string;
  error?: string;
  requestHeaders: NetworkHeader[];
  responseHeaders: NetworkHeader[];
  requestBody?: string;
  hasBinaryRequestBody?: boolean;
  requestBodyPlaceholderBytes?: number;
  redirectLeg?: number;
  timings?: {
    blocked?: number;
    dns?: number;
    connect?: number;
    ssl?: number;
    send?: number;
    wait?: number;
    receive?: number;
  };
  encodedDataLength?: number;
  cdpRequestId?: string;
  protocol?: string;
  mimeType?: string;
  resourceSize?: number;
  responseBody?: NetworkResponseBody;
}

export type NetworkBodyState = 'not-requested' | 'loading' | 'available' | 'omitted' | 'unavailable' | 'error';

export interface NetworkResponseBody {
  state: NetworkBodyState;
  text?: string;
  base64Encoded?: boolean;
  mimeType?: string;
  charset?: string;
  originalSize?: number;
  capturedSize?: number;
  truncated?: boolean;
  reason?: string;
}

export interface NetworkCapabilities {
  responseBodies: boolean;
  reason?: string;
}

export type NetworkMessage =
  | { type: 'network:start'; tabId: number; captureBodies?: boolean }
  | { type: 'network:stop'; tabId: number }
  | { type: 'network:clear'; tabId: number }
  | { type: 'network:snapshot'; tabId: number }
  | { type: 'network:capabilities' }
  | { type: 'network:get-body'; tabId: number; requestId: string }
  | { type: 'network:update'; tabId: number; request: NetworkRequest }
  | { type: 'network:body-state'; tabId: number; requestId: string; body: NetworkResponseBody }
  | { type: 'network:cleared'; tabId: number };

// Additive contract for wave B1: shape of the `network:snapshot`
// response. `epoch`/`wasRestarted` let the UI notice a service-worker
// restart that wiped the in-memory capture.
export interface NetworkSnapshot {
  recording: boolean;
  captureBodies: boolean;
  requests: NetworkRequest[];
  epoch?: number;
  wasRestarted?: boolean;
}
