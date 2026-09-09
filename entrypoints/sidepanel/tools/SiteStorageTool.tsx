import { Database, Download, Eraser, HardDrive, RefreshCw, Search, Trash2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { explainInjectionError, isProtectedPageUrl, isStoreListingUrl } from '@/shared/browserPages';
import { downloadText } from '@/shared/download';
import { formatBytes } from '@/shared/format';
import { useLocalized } from '@/shared/i18n';
import {
  buildCookieRemovalUrl,
  buildSiteStorageExport,
  filterSiteCookies,
  filterStorageEntries,
  getSiteOrigin,
  sanitizeCacheCensus,
  sanitizeIdbNames,
  sanitizeSiteCookies,
  sanitizeStorageCensus,
  sortSiteCookies,
  sortStorageEntries,
  summarizeStorage,
  toStorageEntries,
  truncateDisplay,
  type CacheCensusEntry,
  type SiteCookie,
  type StorageEntry,
} from '@/shared/siteStorage';
import { buildAuditFilename } from '@/shared/socialMeta';
import { CopyButton, EmptyState, ErrorMessage, SectionHeader, Stat, ToolHeader } from '@/shared/ui';

type StorageView = 'cookies' | 'local' | 'session' | 'census';

interface PageSnapshot {
  local: Record<string, string>;
  session: Record<string, string>;
  clientCookieCount: number;
  idbNames: string[];
  caches: { name: string; count: number | null }[];
}

// Funciones autocontenidas para executeScript: no deben cerrar sobre nada.
function readWebStorageInPage(): PageSnapshot {
  const MAX_ITEMS = 500;
  const MAX_VALUE = 4096;
  const snapshot: PageSnapshot = { local: {}, session: {}, clientCookieCount: 0, idbNames: [], caches: [] };
  const read = (storage: Storage | null | undefined): Record<string, string> => {
    const values: Record<string, string> = {};
    try {
      if (!storage) return values;
      const total = Math.min(storage.length, MAX_ITEMS);
      for (let index = 0; index < total; index++) {
        let key: string | null = null;
        try {
          key = storage.key(index);
        } catch {
          continue;
        }
        if (!key) continue;
        let value = '';
        try {
          value = storage.getItem(key) ?? '';
        } catch {
          continue;
        }
        values[key] = value.length > MAX_VALUE ? `${value.slice(0, MAX_VALUE)}…` : value;
      }
    } catch {
      return values;
    }
    return values;
  };
  let pageLocal: Storage | null = null;
  let pageSession: Storage | null = null;
  try {
    pageLocal = window.localStorage;
  } catch {
    pageLocal = null;
  }
  try {
    pageSession = window.sessionStorage;
  } catch {
    pageSession = null;
  }
  snapshot.local = read(pageLocal);
  snapshot.session = read(pageSession);
  try {
    snapshot.clientCookieCount = document.cookie ? document.cookie.split(';').filter(Boolean).length : 0;
  } catch {
    snapshot.clientCookieCount = 0;
  }
  return snapshot;
}

async function readStorageCensusInPage(): Promise<{ idbNames: string[]; caches: { name: string; count: number | null }[] }> {
  const MAX_NAMES = 50;
  const MAX_COUNT = 20;
  const idbNames: string[] = [];
  try {
    const idb = (window as unknown as { indexedDB?: { databases?: () => Promise<{ name?: string }[]> } }).indexedDB;
    if (idb && typeof idb.databases === 'function') {
      const list = await idb.databases().catch(() => [] as { name?: string }[]);
      for (const entry of (Array.isArray(list) ? list : []).slice(0, MAX_NAMES)) {
        if (entry && typeof entry.name === 'string' && entry.name.trim()) idbNames.push(entry.name.trim().slice(0, 256));
      }
    }
  } catch { /* IndexedDB no disponible */ }
  const caches: { name: string; count: number | null }[] = [];
  try {
    const cacheStorage = (window as unknown as { caches?: { keys?: () => Promise<string[]>; open?: (name: string) => Promise<{ keys?: () => Promise<unknown[]> }> } }).caches;
    if (cacheStorage && typeof cacheStorage.keys === 'function') {
      const names = await cacheStorage.keys().catch(() => [] as string[]);
      for (const name of (Array.isArray(names) ? names : []).slice(0, MAX_NAMES)) {
        if (typeof name !== 'string' || !name.trim()) continue;
        let count: number | null = null;
        try {
          if (typeof cacheStorage.open === 'function') {
            const cache = await cacheStorage.open(name);
            if (cache && typeof cache.keys === 'function') {
              const keys = await cache.keys().catch(() => [] as unknown[]);
              count = Array.isArray(keys) ? Math.min(keys.length, 100000) : null;
            }
          }
        } catch {
          count = null;
        }
        caches.push({ name: name.trim().slice(0, 256), count });
        if (caches.length >= MAX_COUNT) break;
      }
    }
  } catch { /* CacheStorage no disponible */ }
  return { idbNames, caches };
}

function removeWebStorageKeyInPage(kind: string, key: string): boolean {
  try {
    const storage = kind === 'session' ? window.sessionStorage : window.localStorage;
    storage.removeItem(key);
    return true;
  } catch {
    return false;
  }
}

function clearWebStorageInPage(kind: string): number {
  try {
    const storage = kind === 'session' ? window.sessionStorage : window.localStorage;
    const count = storage.length;
    storage.clear();
    return count;
  } catch {
    return 0;
  }
}

function buildSiteStorageMarkdown(input: { origin: string; url: string; cookies: SiteCookie[]; local: StorageEntry[]; session: StorageEntry[]; idbNames: string[]; caches: CacheCensusEntry[] }): string {
  const lines = [
    `# Site Storage — ${input.origin || input.url}`,
    '',
    `- Cookies: ${input.cookies.length}`,
    `- localStorage: ${input.local.length} · sessionStorage: ${input.session.length}`,
    `- IndexedDB: ${input.idbNames.length ? input.idbNames.join(', ') : '—'}`,
    `- CacheStorage: ${input.caches.length ? input.caches.map((entry) => `${entry.name}${entry.count !== null ? ` (${entry.count})` : ''}`).join(', ') : '—'}`,
    '',
    '## Cookies',
    '',
  ];
  for (const cookie of input.cookies.slice(0, 100)) {
    lines.push(`- ${cookie.name} · ${cookie.domain || '—'} · Secure ${cookie.secure ? 'sí' : 'no'} · SameSite ${cookie.sameSite || '—'}`);
  }
  return lines.join('\n');
}

export function SiteStorageTool() {
  const l = useLocalized();
  const [url, setUrl] = useState('');
  const [cookies, setCookies] = useState<SiteCookie[]>([]);
  const [cookiesAvailable, setCookiesAvailable] = useState(true);
  const [clientCookieCount, setClientCookieCount] = useState(0);
  const [localEntries, setLocalEntries] = useState<StorageEntry[]>([]);
  const [sessionEntries, setSessionEntries] = useState<StorageEntry[]>([]);
  const [localTruncated, setLocalTruncated] = useState({ truncated: false, totalSeen: 0 });
  const [sessionTruncated, setSessionTruncated] = useState({ truncated: false, totalSeen: 0 });
  const [idbNames, setIdbNames] = useState<string[]>([]);
  const [cacheCensus, setCacheCensus] = useState<CacheCensusEntry[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [view, setView] = useState<StorageView>('cookies');
  const [query, setQuery] = useState('');
  const [confirmClearFor, setConfirmClearFor] = useState<StorageView | null>(null);

  const origin = getSiteOrigin(url);
  const localSummary = useMemo(() => summarizeStorage(localEntries, localTruncated.truncated ? localTruncated.totalSeen : undefined), [localEntries, localTruncated]);
  const sessionSummary = useMemo(() => summarizeStorage(sessionEntries, sessionTruncated.truncated ? sessionTruncated.totalSeen : undefined), [sessionEntries, sessionTruncated]);
  const maskedTotal = localSummary.masked + sessionSummary.masked;

  const visibleCookies = useMemo(
    () => filterSiteCookies(sortSiteCookies(cookies), query),
    [cookies, query],
  );
  const visibleLocal = useMemo(
    () => filterStorageEntries(sortStorageEntries(localEntries), query),
    [localEntries, query],
  );
  const visibleSession = useMemo(
    () => filterStorageEntries(sortStorageEntries(sessionEntries), query),
    [sessionEntries, query],
  );

  const exportJson = useMemo(
    () => (loaded ? buildSiteStorageExport({ origin, url, cookies, local: localEntries, session: sessionEntries }) : ''),
    [loaded, origin, url, cookies, localEntries, sessionEntries],
  );
  const exportMarkdown = useMemo(
    () => (loaded ? buildSiteStorageMarkdown({ origin, url, cookies, local: localEntries, session: sessionEntries, idbNames, caches: cacheCensus }) : ''),
    [loaded, origin, url, cookies, localEntries, sessionEntries, idbNames, cacheCensus],
  );
  const filterPlaceholder = view === 'cookies'
    ? l('Filtrar por nombre o dominio…', 'Filter by name or domain…')
    : view === 'census'
      ? l('Filtrar censos por nombre…', 'Filter census by name…')
      : l('Filtrar por clave o valor…', 'Filter by key or value…');

  const readSite = async () => {
    setLoading(true);
    setError('');
    setNotice('');
    setConfirmClearFor(null);
    try {
      const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
      if (!tab?.id || !tab.url || isProtectedPageUrl(tab.url)) {
        if (tab?.url && isStoreListingUrl(tab.url)) throw new Error(explainInjectionError({ message: 'chromewebstore' }).es);
        throw new Error(
          l('Esta página está protegida por el navegador y su almacenamiento no se puede leer.', 'This page is protected by the browser and its storage cannot be read.'),
        );
      }
      const pageUrl = tab.url;
      let nextCookies: SiteCookie[] = [];
      let nextCookiesAvailable = true;
      try {
        const raw = await browser.cookies.getAll({ url: pageUrl });
        nextCookies = sanitizeSiteCookies(raw);
      } catch {
        nextCookiesAvailable = false;
        nextCookies = [];
      }
      let snapshot: PageSnapshot = { local: {}, session: {}, clientCookieCount: 0, idbNames: [], caches: [] };
      try {
        const results = await browser.scripting.executeScript({ target: { tabId: tab.id }, func: readWebStorageInPage });
        const first = results?.[0]?.result as PageSnapshot | undefined;
        if (first && typeof first === 'object') snapshot = { ...snapshot, ...first };
      } catch {
        throw new Error(explainInjectionError({ message: 'opaque-origin' }).es);
      }
      let census = { idbNames: [] as string[], caches: [] as { name: string; count: number | null }[] };
      try {
        const censusResults = await browser.scripting.executeScript({ target: { tabId: tab.id }, func: readStorageCensusInPage });
        const firstCensus = censusResults?.[0]?.result as { idbNames?: unknown; caches?: unknown } | undefined;
        if (firstCensus && typeof firstCensus === 'object') {
          const sanitized = sanitizeStorageCensus(firstCensus);
          census = sanitized;
        }
      } catch { /* censo opcional */ }
      setUrl(pageUrl);
      setCookies(nextCookies);
      setCookiesAvailable(nextCookiesAvailable);
      setClientCookieCount(typeof snapshot.clientCookieCount === 'number' ? snapshot.clientCookieCount : 0);
      const localResult = toStorageEntries(snapshot.local);
      const sessionResult = toStorageEntries(snapshot.session);
      setLocalEntries(localResult.entries);
      setLocalTruncated({ truncated: localResult.truncated, totalSeen: localResult.totalSeen });
      setSessionEntries(sessionResult.entries);
      setSessionTruncated({ truncated: sessionResult.truncated, totalSeen: sessionResult.totalSeen });
      setIdbNames(sanitizeIdbNames(census.idbNames));
      setCacheCensus(sanitizeCacheCensus(census.caches));
      setLoaded(true);
      if (!nextCookiesAvailable) {
        setNotice(
          l('Almacén de cookies no disponible: se muestran conteo visible para JS y storages.', 'Cookie store unavailable: showing JS-visible count and web storages.'),
        );
      } else if (localResult.truncated || sessionResult.truncated) {
        const parts: string[] = [];
        if (localResult.truncated) parts.push(`localStorage: primeros ${localResult.entries.length} de ${localResult.totalSeen}`);
        if (sessionResult.truncated) parts.push(`sessionStorage: primeros ${sessionResult.entries.length} de ${sessionResult.totalSeen}`);
        setNotice(l(`Truncado por límite de memoria: ${parts.join(' · ')}.`, `Truncated at memory cap: ${parts.join(' · ')}.`));
      }
    } catch (reason) {
      setLoaded(false);
      setError(explainInjectionError(reason).es);
    } finally {
      setLoading(false);
    }
  };

  const refreshCookies = async (pageUrl: string) => {
    try {
      setCookies(sanitizeSiteCookies(await browser.cookies.getAll({ url: pageUrl })));
      setCookiesAvailable(true);
    } catch {
      setCookiesAvailable(false);
    }
  };

  const deleteCookie = async (cookie: SiteCookie) => {
    setError('');
    setNotice('');
    try {
      const removalUrl = buildCookieRemovalUrl(cookie, url);
      await browser.cookies.remove({ url: removalUrl, name: cookie.name, ...(cookie.storeId ? { storeId: cookie.storeId } : {}) });
      setCookies((current) => current.filter((item) => !(item.name === cookie.name && item.domain === cookie.domain && item.path === cookie.path)));
      setNotice(l(`Cookie «${cookie.name}» eliminada.`, `Cookie "${cookie.name}" removed.`));
    } catch {
      setError(l('No se pudo eliminar la cookie (¿permiso de cookies o cookie HttpOnly de otro almacén?).', 'Could not remove the cookie (cookies permission or foreign-store HttpOnly cookie?).'));
    }
  };

  const clearCookies = async () => {
    if (confirmClearFor !== 'cookies') {
      setConfirmClearFor('cookies');
      return;
    }
    setConfirmClearFor(null);
    setError('');
    setNotice('');
    const results = await Promise.allSettled(
      cookies.map((cookie) => browser.cookies.remove({ url: buildCookieRemovalUrl(cookie, url), name: cookie.name, ...(cookie.storeId ? { storeId: cookie.storeId } : {}) })),
    );
    const removed = results.filter((result) => result.status === 'fulfilled').length;
    await refreshCookies(url);
    if (removed === 0 && cookies.length > 0) {
      setError(l('No se pudo eliminar ninguna cookie.', 'Could not remove any cookie.'));
      return;
    }
    setNotice(l(`Se eliminaron ${removed} de ${cookies.length} cookies.`, `Removed ${removed} of ${cookies.length} cookies.`));
  };

  const deleteStorageKey = async (kind: 'local' | 'session', key: string) => {
    setError('');
    setNotice('');
    try {
      const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
      if (!tab?.id || !tab.url || isProtectedPageUrl(tab.url)) throw new Error('protected');
      const results = await browser.scripting.executeScript({ target: { tabId: tab.id }, func: removeWebStorageKeyInPage, args: [kind, key] });
      if (!results?.[0]?.result) throw new Error('failed');
      if (kind === 'local') setLocalEntries((current) => current.filter((entry) => entry.key !== key));
      else setSessionEntries((current) => current.filter((entry) => entry.key !== key));
      setNotice(l(`Clave «${key}» eliminada.`, `Key "${key}" removed.`));
    } catch {
      setError(l('No se pudo eliminar la clave (¿la página la recrea o bloquea scripting?).', 'Could not remove the key (does the page recreate it or block scripting?).'));
    }
  };

  const clearStorage = async (kind: 'local' | 'session') => {
    if (confirmClearFor !== kind) {
      setConfirmClearFor(kind);
      return;
    }
    setConfirmClearFor(null);
    setError('');
    setNotice('');
    try {
      const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
      if (!tab?.id || !tab.url || isProtectedPageUrl(tab.url)) throw new Error('protected');
      const results = await browser.scripting.executeScript({ target: { tabId: tab.id }, func: clearWebStorageInPage, args: [kind] });
      const removed = typeof results?.[0]?.result === 'number' ? results[0].result : 0;
      if (kind === 'local') setLocalEntries([]);
      else setSessionEntries([]);
      setNotice(l(`Almacenamiento vaciado: ${removed} claves.`, `Storage cleared: ${removed} keys.`));
    } catch {
      setError(l('No se pudo vaciar el almacenamiento.', 'Could not clear the storage.'));
    }
  };

  const downloadJsonFile = () => {
    if (!exportJson) return;
    downloadText(exportJson, buildAuditFilename('site-storage', url, 'json'), 'application/json');
  };
  const downloadMarkdownFile = () => {
    if (!exportMarkdown) return;
    downloadText(exportMarkdown, buildAuditFilename('site-storage', url, 'md'), 'text/markdown');
  };

  const switchView = (next: StorageView) => {
    setView(next);
    setConfirmClearFor(null);
  };

  return <>
    <ToolHeader
      title={l('Almacenamiento del sitio', 'Site storage')}
      description={l('Lee cookies, localStorage y sessionStorage de la pestaña activa. Los valores sensibles se ocultan y nada sale de este navegador.', 'Read cookies, localStorage, and sessionStorage of the active tab. Sensitive values are masked and nothing leaves this browser.')}
      actions={<div className="flex flex-wrap gap-2">
        {loaded && <CopyButton value={exportMarkdown} label={l('Copiar MD', 'Copy MD')} />}
        {loaded && <CopyButton value={exportJson} label={l('Copiar JSON', 'Copy JSON')} />}
        {loaded && <button className="btn-secondary" onClick={downloadMarkdownFile}><Download size={16} />MD</button>}
        {loaded && <button className="btn-secondary" onClick={downloadJsonFile}><Download size={16} />JSON</button>}
        <button className="btn-primary" onClick={() => void readSite()} disabled={loading}><RefreshCw size={16} className={loading ? 'animate-spin' : ''} />{loading ? l('Leyendo…', 'Reading…') : l('Leer sitio', 'Read site')}</button>
      </div>}
    />
    {error && <div className="mb-4"><ErrorMessage message={error} /></div>}
    {notice && <p role="status" className="mb-4 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300">{notice}</p>}

    {!loaded && !error && <EmptyState icon={Database} title={l('Sin lectura todavía', 'No reading yet')} description={l('No se accede a la página hasta que lo solicites. Las páginas internas del navegador están protegidas.', 'The page is not touched until you ask. Browser internal pages are protected.')} action={<button className="btn-primary" onClick={() => void readSite()} disabled={loading}><Database size={16} />{l('Leer almacenamiento', 'Read storage')}</button>} />}

    {loaded && <>
      <p className="mb-3 break-all font-mono text-xs text-slate-500">{origin || url}</p>
      {!cookiesAvailable && <p className="mb-3 text-xs text-amber-600">{l(`Almacén de cookies no disponible. Visibles para JS: ${clientCookieCount}.`, `Cookie store unavailable. JS-visible: ${clientCookieCount}.`)}</p>}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Stat label={l('Cookies', 'Cookies')} value={cookiesAvailable ? cookies.length : clientCookieCount} hint={cookiesAvailable ? origin : l('solo JS', 'JS only')} />
        <Stat label="localStorage" value={`${localSummary.count} · ${formatBytes(localSummary.bytes)}`} hint={l('claves · bytes', 'keys · bytes')} />
        <Stat label="sessionStorage" value={`${sessionSummary.count} · ${formatBytes(sessionSummary.bytes)}`} hint={l('claves · bytes', 'keys · bytes')} />
        <Stat label={l('Sensibles', 'Sensitive')} value={maskedTotal} hint={l('valores ocultos', 'masked values')} />
      </div>

      <div className="mb-4 mt-4 flex flex-wrap items-center justify-between gap-3">
        <div className="segmented" role="group" aria-label={l('Vistas de almacenamiento', 'Storage views')}>
          {(['cookies', 'local', 'session', 'census'] as StorageView[]).map((item) => (
            <button key={item} onClick={() => switchView(item)} aria-pressed={view === item} className={`segmented-btn ${view === item ? 'segmented-btn-active' : ''}`}>
              {item === 'cookies' ? l('Cookies', 'Cookies') : item === 'local' ? 'localStorage' : item === 'session' ? 'sessionStorage' : l('Censos', 'Census')}
            </button>
          ))}
        </div>
        <label className="relative block w-full max-w-xs">
          <Search size={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
          <input className="field w-full pl-8" value={query} onChange={(event) => setQuery(event.target.value)} spellCheck={false} placeholder={filterPlaceholder} aria-label={l('Filtrar entradas', 'Filter entries')} />
        </label>
      </div>

      {view === 'cookies' && <section className="card p-4">
        <SectionHeader
          title={l(`Cookies (${visibleCookies.length})`, `Cookies (${visibleCookies.length})`)}
          description={l('Eliminar una cookie cierra su sesión en este sitio. Vaciar elimina todas las visibles para esta URL.', 'Removing a cookie ends its session on this site. Clearing removes all visible cookies for this URL.')}
          action={cookies.length ? <button className="btn-secondary" onClick={() => void clearCookies()}><Eraser size={15} />{confirmClearFor === 'cookies' ? l('Confirmar vaciado', 'Confirm clear') : l('Vaciar', 'Clear')}</button> : undefined}
        />
        {visibleCookies.length ? <div className="mt-3 overflow-x-auto"><table className="w-full text-left text-xs">
          <thead className="text-slate-500"><tr>
            <th className="pb-2 pr-3 font-semibold">{l('Nombre', 'Name')}</th>
            <th className="pb-2 pr-3 font-semibold">{l('Dominio', 'Domain')}</th>
            <th className="pb-2 pr-3 font-semibold">Secure</th>
            <th className="pb-2 pr-3 font-semibold">HttpOnly</th>
            <th className="pb-2 pr-3 font-semibold">SameSite</th>
            <th className="pb-2 pr-3 font-semibold">{l('Expira', 'Expires')}</th>
            <th className="pb-2 font-semibold"><span className="sr-only">{l('Acciones', 'Actions')}</span></th>
          </tr></thead>
          <tbody className="font-mono">{visibleCookies.map((cookie) => <tr className="border-t border-slate-100 dark:border-slate-800" key={`${cookie.domain}${cookie.path}${cookie.name}`}>
            <td className="max-w-44 truncate py-1.5 pr-3" title={cookie.name}>{cookie.name}</td>
            <td className="max-w-44 truncate py-1.5 pr-3 text-slate-500" title={cookie.domain}>{cookie.domain || '—'}</td>
            <td className={`py-1.5 pr-3 ${cookie.secure ? 'text-emerald-600' : 'text-amber-600'}`}>{cookie.secure ? l('sí', 'yes') : 'no'}</td>
            <td className="py-1.5 pr-3 text-slate-500">{cookie.httpOnly ? l('sí', 'yes') : 'no'}</td>
            <td className={`py-1.5 pr-3 ${cookie.sameSite && cookie.sameSite !== 'no_restriction' ? 'text-emerald-600' : 'text-amber-600'}`}>{cookie.sameSite || '—'}</td>
            <td className="py-1.5 pr-3 text-slate-500">{cookie.session ? l('sesión', 'session') : cookie.expirationDate ? new Date(cookie.expirationDate * 1000).toLocaleString() : l('persistente', 'persistent')}</td>
            <td className="py-1.5 text-right"><button className="icon-btn" onClick={() => void deleteCookie(cookie)} aria-label={`${l('Eliminar', 'Remove')} ${cookie.name}`}><Trash2 size={14} /></button></td>
          </tr>)}</tbody>
        </table></div> : <p className="mt-3 text-sm text-slate-400">{l('Sin cookies para este filtro.', 'No cookies for this filter.')}</p>}
      </section>}

      {(view === 'local' || view === 'session') && <StorageList
        kind={view}
        entries={view === 'local' ? visibleLocal : visibleSession}
        total={view === 'local' ? localEntries.length : sessionEntries.length}
        totalSeen={view === 'local' ? (localTruncated.truncated ? localTruncated.totalSeen : localEntries.length) : (sessionTruncated.truncated ? sessionTruncated.totalSeen : sessionEntries.length)}
        truncated={view === 'local' ? localTruncated.truncated : sessionTruncated.truncated}
        confirmClear={confirmClearFor === view}
        onDelete={(key) => void deleteStorageKey(view, key)}
        onClear={() => void clearStorage(view)}
      />}

      {view === 'census' && <CensusPanel idbNames={idbNames} caches={cacheCensus} query={query} />}
    </>}
  </>;
}

function StorageList({ kind, entries, total, totalSeen, truncated, confirmClear, onDelete, onClear }: {
  kind: 'local' | 'session';
  entries: StorageEntry[];
  total: number;
  totalSeen: number;
  truncated: boolean;
  confirmClear: boolean;
  onDelete: (key: string) => void;
  onClear: () => void;
}) {
  const l = useLocalized();
  const title = truncated
    ? l(`${kind === 'local' ? 'localStorage' : 'sessionStorage'} (primeros ${total} de ${totalSeen})`, `${kind === 'local' ? 'localStorage' : 'sessionStorage'} (first ${total} of ${totalSeen})`)
    : l(`${kind === 'local' ? 'localStorage' : 'sessionStorage'} (${entries.length}/${total})`, `${kind === 'local' ? 'localStorage' : 'sessionStorage'} (${entries.length}/${total})`);
  return <section className="card p-4">
    <SectionHeader
      title={title}
      description={l('Los valores sensibles aparecen ocultos. Eliminar una clave la borra en la página activa.', 'Sensitive values appear masked. Removing a key deletes it on the active page.')}
      action={total ? <button className="btn-secondary" onClick={onClear}><Eraser size={15} />{confirmClear ? l('Confirmar vaciado', 'Confirm clear') : l('Vaciar', 'Clear')}</button> : undefined}
    />
    {entries.length ? <dl className="mt-3 space-y-2">{entries.map((entry) => <div className="rounded-lg bg-slate-50 px-3 py-2 text-sm dark:bg-slate-800/60" key={entry.key}>
      <div className="flex items-start justify-between gap-2">
        <dt className="min-w-0 flex-1 truncate font-semibold" title={entry.key}>{entry.key}</dt>
        <span className="shrink-0 font-mono text-[11px] text-slate-400">{formatBytes(entry.size)}</span>
        <CopyButton value={entry.masked ? entry.key : entry.value} label={entry.masked ? entry.key : undefined} />
        <button className="icon-btn" onClick={() => onDelete(entry.key)} aria-label={`${l('Eliminar', 'Remove')} ${entry.key}`}><Trash2 size={14} /></button>
      </div>
      <dd className="mt-1 break-all font-mono text-xs text-slate-500" title={entry.masked ? undefined : entry.value}>{truncateDisplay(entry.value)}</dd>
    </div>)}</dl> : <p className="mt-3 flex items-center gap-2 text-sm text-slate-400"><HardDrive size={15} />{l('Sin entradas para este filtro.', 'No entries for this filter.')}</p>}
  </section>;
}

function CensusPanel({ idbNames, caches, query }: { idbNames: string[]; caches: CacheCensusEntry[]; query: string }) {
  const l = useLocalized();
  const needle = query.trim().toLowerCase();
  const filteredIdb = needle ? idbNames.filter((name) => name.toLowerCase().includes(needle)) : idbNames;
  const filteredCaches = needle ? caches.filter((entry) => entry.name.toLowerCase().includes(needle)) : caches;
  return <section className="card space-y-4 p-4">
    <SectionHeader
      title={l(`Censo de solo lectura (${filteredIdb.length + filteredCaches.length})`, `Read-only census (${filteredIdb.length + filteredCaches.length})`)}
      description={l('Nombres y conteos de IndexedDB y CacheStorage. Nunca se leen valores: solo censo para localizar peso oculto.', 'Names and counts from IndexedDB and CacheStorage. Values are never read: census only to locate hidden weight.')}
    />
    <div>
      <h3 className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-400">IndexedDB</h3>
      {filteredIdb.length ? <ul className="space-y-1.5">{filteredIdb.map((name) => <li key={name} className="flex items-center justify-between gap-2 rounded-lg bg-slate-50 px-3 py-2 text-sm dark:bg-slate-800/60">
        <span className="min-w-0 flex-1 truncate font-mono text-xs" title={name}>{name}</span>
        <CopyButton value={name} label={name} />
      </li>)}</ul> : <p className="text-sm text-slate-400">{l('Sin bases IndexedDB.', 'No IndexedDB databases.')}</p>}
    </div>
    <div>
      <h3 className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-400">CacheStorage</h3>
      {filteredCaches.length ? <ul className="space-y-1.5">{filteredCaches.map((entry) => <li key={entry.name} className="flex items-center justify-between gap-2 rounded-lg bg-slate-50 px-3 py-2 text-sm dark:bg-slate-800/60">
        <span className="min-w-0 flex-1 truncate font-mono text-xs" title={entry.name}>{entry.name} · {entry.count !== null ? `${entry.count}` : '—'}</span>
        <CopyButton value={entry.name} label={entry.name} />
      </li>)}</ul> : <p className="text-sm text-slate-400">{l('Sin cachés.', 'No caches.')}</p>}
    </div>
  </section>;
}
