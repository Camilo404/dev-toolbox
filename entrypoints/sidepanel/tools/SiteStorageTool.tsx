import { Database, Download, Eraser, HardDrive, RefreshCw, Search, Trash2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { isProtectedPageUrl } from '@/shared/browserPages';
import { formatBytes } from '@/shared/format';
import { useLocalized } from '@/shared/i18n';
import {
  buildCookieRemovalUrl,
  buildSiteStorageExport,
  filterSiteCookies,
  filterStorageEntries,
  getSiteOrigin,
  sanitizeSiteCookies,
  sortSiteCookies,
  sortStorageEntries,
  summarizeStorage,
  toStorageEntries,
  truncateDisplay,
  type SiteCookie,
  type StorageEntry,
} from '@/shared/siteStorage';
import { CopyButton, EmptyState, ErrorMessage, SectionHeader, Stat, ToolHeader } from '@/shared/ui';

type StorageView = 'cookies' | 'local' | 'session';

interface PageSnapshot {
  local: Record<string, string>;
  session: Record<string, string>;
  clientCookieCount: number;
}

// Funciones autocontenidas para executeScript: no deben cerrar sobre nada.
function readWebStorageInPage(): PageSnapshot {
  const MAX_ITEMS = 500;
  const MAX_VALUE = 4096;
  const snapshot: PageSnapshot = { local: {}, session: {}, clientCookieCount: 0 };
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

export function SiteStorageTool() {
  const l = useLocalized();
  const [url, setUrl] = useState('');
  const [cookies, setCookies] = useState<SiteCookie[]>([]);
  const [cookiesAvailable, setCookiesAvailable] = useState(true);
  const [clientCookieCount, setClientCookieCount] = useState(0);
  const [localEntries, setLocalEntries] = useState<StorageEntry[]>([]);
  const [sessionEntries, setSessionEntries] = useState<StorageEntry[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [view, setView] = useState<StorageView>('cookies');
  const [query, setQuery] = useState('');
  const [confirmClear, setConfirmClear] = useState(false);

  const origin = getSiteOrigin(url);
  const localSummary = useMemo(() => summarizeStorage(localEntries), [localEntries]);
  const sessionSummary = useMemo(() => summarizeStorage(sessionEntries), [sessionEntries]);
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

  const readSite = async () => {
    setLoading(true);
    setError('');
    setNotice('');
    setConfirmClear(false);
    try {
      const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
      if (!tab?.id || !tab.url || isProtectedPageUrl(tab.url)) {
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
      let snapshot: PageSnapshot = { local: {}, session: {}, clientCookieCount: 0 };
      try {
        const results = await browser.scripting.executeScript({ target: { tabId: tab.id }, func: readWebStorageInPage });
        const first = results?.[0]?.result as PageSnapshot | undefined;
        if (first && typeof first === 'object') snapshot = first;
      } catch {
        throw new Error(
          l('No se pudo leer el almacenamiento web de la pestaña (¿origen opaco o sin permiso de scripting?).', 'Could not read the tab web storage (opaque origin or missing scripting permission?).'),
        );
      }
      setUrl(pageUrl);
      setCookies(nextCookies);
      setCookiesAvailable(nextCookiesAvailable);
      setClientCookieCount(typeof snapshot.clientCookieCount === 'number' ? snapshot.clientCookieCount : 0);
      setLocalEntries(toStorageEntries(snapshot.local));
      setSessionEntries(toStorageEntries(snapshot.session));
      setLoaded(true);
      if (!nextCookiesAvailable) {
        setNotice(
          l('Almacén de cookies no disponible: se muestran conteo visible para JS y storages.', 'Cookie store unavailable: showing JS-visible count and web storages.'),
        );
      }
    } catch (reason) {
      setLoaded(false);
      setError(reason instanceof Error ? reason.message : l('No fue posible leer el almacenamiento del sitio.', 'Could not read the site storage.'));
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
    if (!confirmClear) {
      setConfirmClear(true);
      return;
    }
    setConfirmClear(false);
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
    if (!confirmClear) {
      setConfirmClear(true);
      return;
    }
    setConfirmClear(false);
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

  const downloadText = (filename: string, content: string, mime: string) => {
    const blob = new Blob([content], { type: mime });
    const objectUrl = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = objectUrl;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
  };

  const switchView = (next: StorageView) => {
    setView(next);
    setConfirmClear(false);
  };

  return <>
    <ToolHeader
      title={l('Almacenamiento del sitio', 'Site storage')}
      description={l('Lee cookies, localStorage y sessionStorage de la pestaña activa. Los valores sensibles se ocultan y nada sale de este navegador.', 'Read cookies, localStorage, and sessionStorage of the active tab. Sensitive values are masked and nothing leaves this browser.')}
      actions={<div className="flex flex-wrap gap-2">
        {loaded && <CopyButton value={exportJson} label={l('Copiar JSON', 'Copy JSON')} />}
        {loaded && <button className="btn-secondary" onClick={() => downloadText('dev-toolbox-site-storage.json', exportJson, 'application/json')}><Download size={16} />JSON</button>}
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
        <div className="segmented">
          {(['cookies', 'local', 'session'] as StorageView[]).map((item) => (
            <button key={item} onClick={() => switchView(item)} className={`segmented-btn ${view === item ? 'segmented-btn-active' : ''}`}>
              {item === 'cookies' ? l('Cookies', 'Cookies') : item === 'local' ? 'localStorage' : 'sessionStorage'}
            </button>
          ))}
        </div>
        <label className="relative block w-full max-w-xs">
          <Search size={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
          <input className="field w-full pl-8" value={query} onChange={(event) => setQuery(event.target.value)} spellCheck={false} placeholder={l('Filtrar por nombre, dominio o valor…', 'Filter by name, domain, or value…')} aria-label={l('Filtrar entradas', 'Filter entries')} />
        </label>
      </div>

      {view === 'cookies' && <section className="card p-4">
        <SectionHeader
          title={l(`Cookies (${visibleCookies.length})`, `Cookies (${visibleCookies.length})`)}
          description={l('Eliminar una cookie cierra su sesión en este sitio. Vaciar elimina todas las visibles para esta URL.', 'Removing a cookie ends its session on this site. Clearing removes all visible cookies for this URL.')}
          action={cookies.length ? <button className="btn-secondary" onClick={() => void clearCookies()}><Eraser size={15} />{confirmClear ? l('Confirmar vaciado', 'Confirm clear') : l('Vaciar', 'Clear')}</button> : undefined}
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
            <td className="py-1.5 pr-3 text-slate-500">{cookie.session ? l('sesión', 'session') : cookie.expirationDate ? new Date(cookie.expirationDate * 1000).toLocaleDateString() : l('persistente', 'persistent')}</td>
            <td className="py-1.5 text-right"><button className="icon-btn" onClick={() => void deleteCookie(cookie)} aria-label={`${l('Eliminar', 'Remove')} ${cookie.name}`}><Trash2 size={14} /></button></td>
          </tr>)}</tbody>
        </table></div> : <p className="mt-3 text-sm text-slate-400">{l('Sin cookies para este filtro.', 'No cookies for this filter.')}</p>}
      </section>}

      {view !== 'cookies' && <StorageList
        kind={view}
        entries={view === 'local' ? visibleLocal : visibleSession}
        total={view === 'local' ? localEntries.length : sessionEntries.length}
        confirmClear={confirmClear}
        onDelete={(key) => void deleteStorageKey(view, key)}
        onClear={() => void clearStorage(view)}
      />}
    </>}
  </>;
}

function StorageList({ kind, entries, total, confirmClear, onDelete, onClear }: {
  kind: 'local' | 'session';
  entries: StorageEntry[];
  total: number;
  confirmClear: boolean;
  onDelete: (key: string) => void;
  onClear: () => void;
}) {
  const l = useLocalized();
  return <section className="card p-4">
    <SectionHeader
      title={kind === 'local' ? l(`localStorage (${entries.length}/${total})`, `localStorage (${entries.length}/${total})`) : l(`sessionStorage (${entries.length}/${total})`, `sessionStorage (${entries.length}/${total})`)}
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
