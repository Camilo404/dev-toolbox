import { Activity, ArrowDownUp, Braces, Check, ChevronRight, CircleAlert, Clock3, Copy, Download, Eraser, File, FileCode2, FileJson2, FileText, Globe2, HardDriveDownload, ImageIcon, Info, Paintbrush, RadioTower, Search, Type, Video, Wifi, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { NetworkCapabilities, NetworkHeader, NetworkMessage, NetworkRequest, NetworkResponseBody } from '@/shared/types';
import { formatBytes } from '@/shared/format';
import { ErrorMessage, ToolHeader } from '@/shared/ui';

type RequestFilter = 'all' | 'fetch' | 'document' | 'js' | 'css' | 'image' | 'font' | 'media' | 'websocket' | 'other';
type DetailTab = 'overview' | 'headers' | 'payload' | 'response';
type SortOrder = 'newest' | 'oldest';

const FILTERS: { id: RequestFilter; label: string }[] = [
  { id: 'all', label: 'Todo' }, { id: 'fetch', label: 'Fetch/XHR' }, { id: 'document', label: 'Doc' }, { id: 'js', label: 'JS' }, { id: 'css', label: 'CSS' }, { id: 'image', label: 'Img' }, { id: 'font', label: 'Font' }, { id: 'media', label: 'Media' }, { id: 'websocket', label: 'WebSocket' }, { id: 'other', label: 'Otro' },
];
const DETAIL_TABS: { id: DetailTab; label: string }[] = [
  { id: 'overview', label: 'Resumen' }, { id: 'headers', label: 'Cabeceras' }, { id: 'payload', label: 'Payload' }, { id: 'response', label: 'Response' },
];

async function sendNetworkMessage<T = unknown>(message: NetworkMessage, retry = true): Promise<T> {
  try {
    const response = await browser.runtime.sendMessage(message);
    if (response === undefined) throw new Error('El proceso de fondo no devolvió una respuesta.');
    return response as T;
  } catch (reason) {
    const messageText = reason instanceof Error ? reason.message : String(reason);
    if (retry && /receiving end does not exist|could not establish connection/i.test(messageText)) {
      await new Promise((resolve) => setTimeout(resolve, 150));
      return sendNetworkMessage<T>(message, false);
    }
    if (/receiving end does not exist|could not establish connection|extension context invalidated/i.test(messageText)) throw new Error('El proceso de fondo no está conectado. Recarga la extensión en chrome://extensions y vuelve a abrir el side panel.');
    throw reason;
  }
}

export function NetworkTool() {
  const [tabId, setTabId] = useState<number>();
  const activeTabRef = useRef<number | undefined>(undefined);
  const [tabTitle, setTabTitle] = useState('Pestaña activa');
  const [requests, setRequests] = useState<NetworkRequest[]>([]);
  const [recording, setRecording] = useState(false);
  const [captureBodies, setCaptureBodies] = useState(false);
  const [capabilities, setCapabilities] = useState<NetworkCapabilities>({ responseBodies: false });
  const [filter, setFilter] = useState<RequestFilter>('all');
  const [sortOrder, setSortOrder] = useState<SortOrder>('newest');
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string>();
  const [detailTab, setDetailTab] = useState<DetailTab>('overview');
  const [error, setError] = useState('');
  const [connectionEpoch, setConnectionEpoch] = useState(0);

  useEffect(() => {
    let disposed = false;
    let port: ReturnType<typeof browser.runtime.connect> | undefined;
    let heartbeat: number | undefined;
    let reconnect: number | undefined;
    const clearTimers = () => {
      if (heartbeat !== undefined) window.clearInterval(heartbeat);
      if (reconnect !== undefined) window.clearTimeout(reconnect);
    };
    const connect = () => {
      if (disposed) return;
      try {
        port = browser.runtime.connect({ name: 'network-monitor' });
        heartbeat = window.setInterval(() => {
          try { port?.postMessage({ type: 'network:keep-alive' }); } catch { /* onDisconnect reconnects the channel. */ }
        }, 20_000);
        port.onDisconnect.addListener(() => {
          clearTimers();
          if (disposed) return;
          reconnect = window.setTimeout(() => {
            setConnectionEpoch((current) => current + 1);
            connect();
          }, 250);
        });
      } catch {
        reconnect = window.setTimeout(connect, 250);
      }
    };
    connect();
    return () => {
      disposed = true;
      clearTimers();
      port?.disconnect();
    };
  }, []);

  useEffect(() => {
    let disposed = false;
    const selectActiveTab = async (requestedTabId?: number) => {
      const tab = requestedTabId === undefined
        ? (await browser.tabs.query({ active: true, currentWindow: true }))[0]
        : await browser.tabs.get(requestedTabId);
      if (disposed || !tab?.id) return;
      const previousTab = activeTabRef.current;
      if (previousTab !== undefined && previousTab !== tab.id) await sendNetworkMessage({ type: 'network:stop', tabId: previousTab }).catch(() => undefined);
      if (disposed) return;
      activeTabRef.current = tab.id;
      setTabId(tab.id);
      setTabTitle(tab.title || tab.url || 'Pestaña activa');
      setRequests([]);
      setSelectedId(undefined);
      setRecording(false);
      const [snapshot, networkCapabilities] = await Promise.all([
        sendNetworkMessage<{ recording: boolean; captureBodies: boolean; requests: NetworkRequest[] }>({ type: 'network:snapshot', tabId: tab.id }),
        sendNetworkMessage<NetworkCapabilities>({ type: 'network:capabilities' }),
      ]);
      if (disposed || activeTabRef.current !== tab.id) return;
      setRequests(snapshot.requests);
      setCaptureBodies(snapshot.captureBodies);
      setCapabilities(networkCapabilities);
      if (!snapshot.recording || (networkCapabilities.responseBodies && !snapshot.captureBodies)) {
        const started = await sendNetworkMessage<{ captureBodies: boolean }>({ type: 'network:start', tabId: tab.id, captureBodies: networkCapabilities.responseBodies });
        if (disposed || activeTabRef.current !== tab.id) {
          await sendNetworkMessage({ type: 'network:stop', tabId: tab.id }).catch(() => undefined);
          return;
        }
        setCaptureBodies(started.captureBodies);
      }
      setRecording(true);
    };
    const activated = ({ tabId: nextTabId }: { tabId: number }) => { void selectActiveTab(nextTabId); };
    void selectActiveTab().catch((reason) => { if (!disposed) setError(reason instanceof Error ? reason.message : 'No fue posible acceder a la pestaña activa.'); });
    browser.tabs.onActivated.addListener(activated);
    return () => {
      disposed = true;
      browser.tabs.onActivated.removeListener(activated);
      if (activeTabRef.current !== undefined) void sendNetworkMessage({ type: 'network:stop', tabId: activeTabRef.current }).catch(() => undefined);
    };
  }, [connectionEpoch]);

  useEffect(() => {
    const receive = (message: NetworkMessage) => {
      if (!tabId || !('tabId' in message) || message.tabId !== tabId) return;
      if (message.type === 'network:cleared') setRequests([]);
      if (message.type === 'network:update') setRequests((current) => {
        const index = current.findIndex((item) => item.id === message.request.id);
        if (index < 0) return [...current.slice(-999), message.request];
        const next = [...current];
        next[index] = message.request;
        return next;
      });
      if (message.type === 'network:body-state') setRequests((current) => current.map((request) => request.id === message.requestId ? { ...request, responseBody: message.body } : request));
    };
    browser.runtime.onMessage.addListener(receive);
    return () => browser.runtime.onMessage.removeListener(receive);
  }, [tabId]);

  const visible = useMemo(() => requests.filter((request) => {
    const matchesType = filter === 'all' || requestCategory(request.type) === filter;
    const term = query.trim().toLowerCase();
    return matchesType && (!term || `${request.method} ${request.status ?? ''} ${request.url} ${request.type}`.toLowerCase().includes(term));
  }).sort((first, second) => sortOrder === 'newest' ? second.startedAt - first.startedAt : first.startedAt - second.startedAt), [filter, query, requests, sortOrder]);
  const selected = requests.find((item) => item.id === selectedId);
  const errors = requests.filter((request) => request.state === 'error' || (request.status ?? 0) >= 400).length;
  const transferred = requests.reduce((sum, request) => sum + (request.encodedDataLength ?? 0), 0);
  const firstRequestAt = requests.reduce((first, request) => Math.min(first, request.startedAt), Infinity);
  const lastRequestAt = requests.reduce((last, request) => Math.max(last, request.completedAt ?? request.startedAt), 0);
  const totalTime = requests.length ? lastRequestAt - firstRequestAt : 0;
  const filterCounts = useMemo(() => Object.fromEntries(FILTERS.map(({ id }) => [id, id === 'all' ? requests.length : requests.filter((request) => requestCategory(request.type) === id).length])) as Record<RequestFilter, number>, [requests]);

  const exportHarWithBodies = async () => {
    if (tabId === undefined || !requests.length) return;
    if (!window.confirm('El archivo HAR incluirá los cuerpos disponibles y puede contener datos sensibles. ¿Deseas continuar?')) return;
    try {
      const entries = await Promise.all(requests.map(async (request) => {
        const result = await sendNetworkMessage<{ body: NetworkResponseBody }>({ type: 'network:get-body', tabId, requestId: request.id });
        return [request.id, result.body] as const;
      }));
      exportHar(requests, tabTitle, new Map(entries));
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'No fue posible exportar los cuerpos.'); }
  };
  const clear = async () => {
    if (tabId === undefined) return;
    try { await sendNetworkMessage({ type: 'network:clear', tabId }); setRequests([]); setSelectedId(undefined); }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'No fue posible limpiar la captura.'); }
  };

  return <>
    <ToolHeader title="Network Monitor" description="Observa el tráfico de la pestaña activa, con cuerpos de respuesta temporales y sin transferir datos fuera del navegador." actions={<div className="flex flex-wrap gap-2"><button className="btn-secondary" onClick={() => exportHar(requests, tabTitle)} disabled={!requests.length}><Download size={15}/>Exportar HAR</button>{capabilities.responseBodies && <button className="btn-secondary" onClick={() => void exportHarWithBodies()} disabled={!requests.length}><HardDriveDownload size={15}/>HAR + cuerpos</button>}<button className="btn-secondary" onClick={() => void clear()} disabled={!requests.length}><Eraser size={15}/>Limpiar</button></div>}/>
    {error && <div className="mb-4"><ErrorMessage message={error}/></div>}
    <section className="card overflow-hidden">
      <div className="border-b border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-900/60">
        <div className="flex flex-wrap items-center justify-between gap-3"><div className="flex min-w-0 items-center gap-3"><span className={`grid size-10 shrink-0 place-items-center rounded-xl ${recording ? 'bg-red-500 text-white shadow-lg shadow-red-500/20' : 'bg-slate-200 text-slate-500 dark:bg-white/10 dark:text-slate-400'}`}><Activity size={18}/></span><div className="min-w-0"><div className="flex items-center gap-2"><p className="text-sm font-extrabold text-slate-900 dark:text-white">{recording ? 'Capturando actividad' : 'Captura detenida'}</p><span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold ${recording ? 'bg-red-100 text-red-700 dark:bg-red-500/15 dark:text-red-300' : 'bg-slate-200 text-slate-600 dark:bg-white/10 dark:text-slate-400'}`}><span className={`size-1.5 rounded-full ${recording ? 'animate-pulse bg-red-500' : 'bg-slate-400'}`}/>{recording ? 'EN VIVO' : 'EN PAUSA'}</span></div><p className="mt-0.5 flex max-w-xl items-center gap-1.5 truncate text-xs text-slate-500 dark:text-slate-400"><Globe2 size={12} className="shrink-0"/><span className="truncate" title={tabTitle}>{tabTitle}</span></p></div></div><span className={`rounded-lg border px-2.5 py-1.5 text-xs font-semibold ${captureBodies ? 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-500/20 dark:bg-emerald-500/10 dark:text-emerald-300' : 'border-slate-200 bg-white/70 text-slate-500 dark:border-white/10 dark:bg-white/5 dark:text-slate-400'}`}><Braces className="mr-1 inline" size={13}/>{captureBodies ? 'Bodies activos' : 'Solo metadatos'}</span></div>
        <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4"><Metric label="Solicitudes" value={String(requests.length)} icon={<Activity size={14}/>}/><Metric label="Transferido" value={formatBytes(transferred)} icon={<HardDriveDownload size={14}/>}/><Metric label="Con error" value={String(errors)} icon={<CircleAlert size={14}/>} tone={errors ? 'danger' : undefined}/><Metric label="Ventana" value={formatDuration(Math.max(0, totalTime))} icon={<Clock3 size={14}/>}/></div>
      </div>
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200/80 p-3 dark:border-white/8"><div className="relative min-w-52 flex-1"><Search className="pointer-events-none absolute left-3 top-1/2 z-10 -translate-y-1/2 text-slate-400" size={15}/><input className="field py-2" style={{ paddingLeft: '2.35rem' }} value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Filtrar por URL, método, estado o tipo…" aria-label="Filtrar solicitudes"/></div><label className="flex shrink-0 items-center gap-2 text-xs font-semibold text-slate-500"><ArrowDownUp size={14}/><span className="sr-only">Ordenar solicitudes</span><select className="field w-auto py-2 pr-8 text-xs" value={sortOrder} onChange={(event) => setSortOrder(event.target.value as SortOrder)}><option value="newest">Más recientes</option><option value="oldest">Más antiguas</option></select></label></div>
      <div className="flex items-center gap-1 overflow-x-auto border-b border-slate-200/80 px-3 py-2.5 dark:border-white/8">{FILTERS.map((item) => <button key={item.id} className={`shrink-0 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition ${filter === item.id ? 'bg-brand-600 text-white shadow-sm' : 'text-slate-500 hover:bg-slate-100 hover:text-slate-800 dark:hover:bg-white/8 dark:hover:text-white'}`} onClick={() => setFilter(item.id)}>{item.label}<span className={`ml-1.5 text-[10px] ${filter === item.id ? 'text-white/70' : 'text-slate-400'}`}>{filterCounts[item.id]}</span></button>)}</div>
      <div className="h-[clamp(320px,52vh,540px)] overflow-auto"><div className="sticky top-0 z-10 grid min-w-[840px] grid-cols-[48px_minmax(300px,1fr)_72px_76px_92px_82px_80px_24px] border-b border-slate-200/80 bg-slate-50/95 px-3 py-2.5 text-[10px] font-bold uppercase tracking-[0.12em] text-slate-400 shadow-sm backdrop-blur dark:border-white/8 dark:bg-slate-900/95"><span>Vista</span><span>Recurso</span><span>Método</span><span>Estado</span><span>Tipo</span><span>Tamaño</span><span>Tiempo</span><span/></div>{visible.map((request) => <RequestRow key={request.id} request={request} tabId={tabId} selected={selectedId === request.id} onSelect={() => { setSelectedId(request.id); setDetailTab('overview'); }}/>) }{!visible.length && <EmptyState filtered={Boolean(requests.length)}/>}</div>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-1 border-t border-slate-200/80 bg-slate-50/70 px-3 py-2.5 text-xs text-slate-500 dark:border-white/8 dark:bg-white/[0.025]"><span><b className="text-slate-700 dark:text-slate-200">{visible.length}</b> de {requests.length} solicitudes</span><span>{errors ? <b className="text-red-600 dark:text-red-300">{errors} con error</b> : 'Sin errores HTTP'}</span><span className="ml-auto">Selecciona una fila para inspeccionar <ChevronRight className="inline" size={13}/></span></div>
    </section>
    <div className={`mt-3 flex items-start gap-2 rounded-xl border p-3 text-xs leading-5 ${captureBodies ? 'border-emerald-200/80 bg-emerald-50/70 text-emerald-800 dark:border-emerald-500/20 dark:bg-emerald-950/20 dark:text-emerald-200' : 'border-blue-200/70 bg-blue-50/70 text-blue-800 dark:border-blue-500/20 dark:bg-blue-950/20 dark:text-blue-200'}`}><Info className="mt-0.5 shrink-0" size={14}/><p>{captureBodies ? 'Los cuerpos se capturan automáticamente para las solicitudes que ocurren desde que abriste Network. Se guardan solo en memoria hasta limpiar, cambiar de pestaña o cerrar el panel.' : capabilities.reason || 'Esta versión puede mostrar metadatos de red, pero no el contenido de las respuestas.'}</p></div>
    {selected && tabId !== undefined && <RequestDetails request={selected} tabId={tabId} tab={detailTab} onTab={setDetailTab} onClose={() => setSelectedId(undefined)}/>} 
  </>;
}

function Metric({ label, value, icon, tone }: { label: string; value: string; icon: ReactNode; tone?: 'danger' }) {
  return <div className={`rounded-xl border px-3 py-2 ${tone === 'danger' ? 'border-red-200/80 bg-red-50/70 dark:border-red-500/20 dark:bg-red-500/10' : 'border-white/80 bg-white/70 dark:border-white/8 dark:bg-white/[0.035]'}`}><div className={`flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wide ${tone === 'danger' ? 'text-red-500' : 'text-slate-400'}`}>{icon}{label}</div><p className={`mt-1 font-mono text-sm font-bold ${tone === 'danger' ? 'text-red-700 dark:text-red-300' : 'text-slate-800 dark:text-slate-100'}`}>{value}</p></div>;
}

function EmptyState({ filtered }: { filtered: boolean }) {
  return <div className="grid min-h-72 place-items-center p-6 text-center"><div><span className="mx-auto mb-4 grid size-14 place-items-center rounded-2xl bg-slate-100 text-slate-400 dark:bg-white/5 dark:text-slate-500"><RadioTower size={27}/></span><p className="font-bold text-slate-800 dark:text-slate-100">{filtered ? 'No hay coincidencias' : 'Esperando actividad de red'}</p><p className="mt-1 max-w-md text-sm leading-6 text-slate-500">{filtered ? 'Prueba con otro filtro o limpia la búsqueda.' : 'La captura inicia al abrir esta herramienta. Recarga o navega la pestaña para registrar nuevas solicitudes.'}</p></div></div>;
}

function RequestRow({ request, tabId, selected, onSelect }: { request: NetworkRequest; tabId?: number; selected: boolean; onSelect: () => void }) {
  const parsed = safeUrl(request.url);
  const failed = request.state === 'error' || (request.status ?? 0) >= 400;
  const bodyState = request.responseBody?.state;
  return <button className={`group grid w-full min-w-[840px] grid-cols-[48px_minmax(300px,1fr)_72px_76px_92px_82px_80px_24px] items-center border-b border-slate-100 px-3 py-2 text-left text-xs transition dark:border-white/5 ${selected ? 'bg-brand-50/90 dark:bg-brand-950/35' : 'hover:bg-slate-50 dark:hover:bg-white/[0.035]'}`} onClick={onSelect}><RequestPreview request={request} tabId={tabId}/><span className="min-w-0"><b className="block truncate font-mono text-[11px] text-slate-800 dark:text-slate-100" title={request.url}>{decodeName(parsed.pathname)}</b><small className="mt-0.5 block truncate text-[10px] text-slate-400">{parsed.host}{parsed.search}</small></span><span><span className="rounded bg-slate-100 px-1.5 py-1 font-mono text-[10px] font-bold text-slate-600 dark:bg-white/8 dark:text-slate-300">{request.method}</span></span><span><span className={`rounded px-1.5 py-1 font-mono text-[10px] font-bold ${statusStyle(request, failed)}`}>{request.state === 'error' ? 'ERR' : request.status ?? '…'}</span></span><span className="truncate text-[11px] text-slate-500">{typeLabel(request.type)}</span><span className="text-[11px] text-slate-500">{formatBytes(request.encodedDataLength)}</span><span className="text-[11px] text-slate-500">{request.duration === undefined ? 'Pendiente' : formatDuration(request.duration)}</span><span className={bodyState === 'available' ? 'text-emerald-500' : 'text-slate-300 dark:text-slate-600'} title={bodyState === 'available' ? 'Cuerpo disponible' : 'Cuerpo no disponible'}>{bodyState === 'available' ? <FileJson2 size={15}/> : <ChevronRight className="transition group-hover:translate-x-0.5" size={15}/>}</span></button>;
}

function RequestPreview({ request, tabId }: { request: NetworkRequest; tabId?: number }) {
  const category = requestCategory(request.type);
  const image = category === 'image' || isRenderableImageMime(request.mimeType);
  const [source, setSource] = useState<string>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let cancelled = false;
    setSource(undefined);
    setFailed(false);
    if (!image || tabId === undefined || request.responseBody?.state !== 'available') return;
    void sendNetworkMessage<{ body: NetworkResponseBody }>({ type: 'network:get-body', tabId, requestId: request.id })
      .then(({ body }) => {
        if (cancelled || body.state !== 'available' || body.text === undefined || !isRenderableImageMime(body.mimeType ?? request.mimeType)) return;
        const mimeType = (body.mimeType ?? request.mimeType ?? 'image/png').split(';')[0];
        if (body.base64Encoded) setSource(`data:${mimeType};base64,${body.text}`);
        else if (mimeType === 'image/svg+xml') setSource(`data:${mimeType};charset=utf-8,${encodeURIComponent(body.text)}`);
      })
      .catch(() => undefined);
    return () => { cancelled = true; };
  }, [image, request.id, request.mimeType, request.responseBody?.state, tabId]);

  if (source && !failed) return <span className="grid size-9 place-items-center overflow-hidden rounded-lg border border-slate-200 bg-white shadow-sm dark:border-white/10 dark:bg-white/5" title="Vista previa de imagen"><img className="size-full object-cover" src={source} alt="" onError={() => setFailed(true)}/></span>;
  return <span className={`grid size-9 place-items-center rounded-lg border ${image ? 'border-cyan-200 bg-cyan-50 text-cyan-600 dark:border-cyan-500/20 dark:bg-cyan-500/10 dark:text-cyan-300' : 'border-slate-200 bg-slate-50 text-slate-400 dark:border-white/10 dark:bg-white/5 dark:text-slate-500'}`} title={`Vista previa: ${typeLabel(request.type)}`}>{requestIcon(category)}</span>;
}

function requestIcon(category: RequestFilter) {
  if (category === 'fetch') return <Braces size={16}/>;
  if (category === 'document') return <FileText size={16}/>;
  if (category === 'js') return <FileCode2 size={16}/>;
  if (category === 'css') return <Paintbrush size={16}/>;
  if (category === 'image') return <ImageIcon size={16}/>;
  if (category === 'font') return <Type size={16}/>;
  if (category === 'media') return <Video size={16}/>;
  if (category === 'websocket') return <Wifi size={16}/>;
  return <File size={16}/>;
}

function RequestDetails({ request, tabId, tab, onTab, onClose }: { request: NetworkRequest; tabId: number; tab: DetailTab; onTab: (tab: DetailTab) => void; onClose: () => void }) {
  const failed = request.state === 'error' || (request.status ?? 0) >= 400;
  return <div className="fixed inset-0 z-40 flex justify-end bg-slate-950/50 lg:left-60" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}><section role="dialog" aria-modal="true" aria-label="Detalle de solicitud" className="flex h-full w-full max-w-2xl flex-col border-l border-slate-200 bg-white shadow-xl dark:border-slate-800 dark:bg-slate-900"><header className="border-b border-slate-200 p-4 dark:border-white/10"><div className="flex items-start gap-3"><div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2"><span className="rounded bg-slate-100 px-1.5 py-1 font-mono text-[10px] font-bold text-slate-600 dark:bg-white/8 dark:text-slate-300">{request.method}</span><span className={`rounded px-1.5 py-1 font-mono text-[10px] font-bold ${statusStyle(request, failed)}`}>{request.state === 'error' ? 'ERR' : request.status ?? request.state}</span><span className="text-xs text-slate-400">{typeLabel(request.type)}</span></div><h2 className="mt-2 break-all font-mono text-sm font-bold leading-6 text-slate-800 dark:text-slate-100">{request.url}</h2></div><CopyTextButton value={curlFor(request)} compact label="Copiar cURL"/><button className="icon-btn" onClick={onClose} aria-label="Cerrar detalle"><X size={18}/></button></div></header><nav className="flex overflow-x-auto border-b border-slate-200 px-3 dark:border-white/10">{DETAIL_TABS.map((item) => <button key={item.id} className={`shrink-0 border-b-2 px-3 py-3 text-xs font-bold transition ${tab === item.id ? 'border-brand-600 text-brand-600' : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'}`} onClick={() => onTab(item.id)}>{item.label}</button>)}</nav><div className="min-h-0 flex-1 overflow-y-auto p-4">{tab === 'overview' && <Overview request={request}/>} {tab === 'headers' && <div className="space-y-5"><Headers title="Cabeceras de solicitud" values={request.requestHeaders}/><Headers title="Cabeceras de respuesta" values={request.responseHeaders}/></div>} {tab === 'payload' && <Payload request={request}/>} {tab === 'response' && <ResponseViewer tabId={tabId} request={request}/>}</div></section></div>;
}

function Overview({ request }: { request: NetworkRequest }) {
  const values = [['URL', request.url], ['Método', request.method], ['Estado', request.error || `${request.status ?? 'Pendiente'} ${request.statusText ?? ''}`], ['Tipo', typeLabel(request.type)], ['Duración', request.duration === undefined ? 'Pendiente' : formatDuration(request.duration)], ['Transferido', formatBytes(request.encodedDataLength)], ['Caché', request.fromCache ? 'Sí' : 'No'], ['IP remota', request.ip || 'No disponible'], ['Iniciador', request.initiator || 'No disponible']];
  return <dl className="grid gap-2 sm:grid-cols-2">{values.map(([name, value]) => <div className={`rounded-xl border p-3 ${name === 'URL' ? 'sm:col-span-2' : ''} border-slate-100 bg-slate-50/70 dark:border-white/5 dark:bg-white/[0.025]`} key={name}><dt className="text-[10px] font-bold uppercase tracking-wide text-slate-400">{name}</dt><dd className="mt-1 break-all font-mono text-xs text-slate-700 dark:text-slate-200">{value}</dd></div>)}</dl>;
}

function Headers({ title, values }: { title: string; values: NetworkHeader[] }) {
  return <section><h3 className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-400">{title} <span className="font-mono">({values.length})</span></h3>{values.length ? <dl className="overflow-hidden rounded-xl border border-slate-200 dark:border-white/10">{values.map((header, index) => <div className="grid grid-cols-[minmax(120px,35%)_1fr] border-b border-slate-100 p-2.5 text-xs last:border-0 dark:border-white/5" key={`${header.name}-${index}`}><dt className="break-all font-mono font-bold text-slate-700 dark:text-slate-200">{header.name}</dt><dd className="break-all font-mono text-slate-500 dark:text-slate-400">{header.value}</dd></div>)}</dl> : <p className="rounded-xl border border-dashed border-slate-200 p-4 text-sm text-slate-400 dark:border-white/10">No disponibles.</p>}</section>;
}

function Payload({ request }: { request: NetworkRequest }) {
  const parsed = safeUrl(request.url);
  return <div className="space-y-5"><section><h3 className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-400">Query string</h3>{[...parsed.searchParams].length ? <Headers title="Parámetros" values={[...parsed.searchParams].map(([name, value]) => ({ name, value }))}/> : <p className="rounded-xl border border-dashed border-slate-200 p-4 text-sm text-slate-400 dark:border-white/10">Sin parámetros.</p>}</section><section><div className="mb-2 flex items-center justify-between"><h3 className="text-xs font-bold uppercase tracking-wide text-slate-400">Cuerpo de solicitud</h3>{request.requestBody && <CopyTextButton value={request.requestBody} compact/>}</div><CodeBlock value={request.requestBody || 'No disponible o vacío.'}/></section></div>;
}

function ResponseViewer({ tabId, request }: { tabId: number; request: NetworkRequest }) {
  const [body, setBody] = useState<NetworkResponseBody>();
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    let cancelled = false;
    setBody(undefined);
    if (request.responseBody?.state !== 'available') return;
    setLoading(true);
    void sendNetworkMessage<{ body: NetworkResponseBody }>({ type: 'network:get-body', tabId, requestId: request.id }).then((result) => { if (!cancelled) setBody(result.body); }).catch(() => { if (!cancelled) setBody({ state: 'unavailable', reason: 'No fue posible recuperar el cuerpo desde la memoria temporal.' }); }).finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [request.id, request.responseBody?.state, tabId]);
  const metadata = body ?? request.responseBody;
  if (!metadata || metadata.state === 'not-requested') return <Notice icon={<Info size={16}/>} title="Body no capturado" description="Esta solicitud se registró sin un cuerpo disponible. Solo se pueden leer las respuestas que suceden mientras la captura avanzada está activa."/>;
  if (metadata.state === 'loading' || loading) return <Notice icon={<Activity className="animate-pulse" size={16}/>} title="Recuperando response" description="Leyendo el cuerpo desde la memoria temporal de la extensión."/>;
  if (metadata.state !== 'available' || body?.text === undefined) return <Notice icon={<CircleAlert size={16}/>} title="Body no disponible" description={metadata.reason || 'El cuerpo de esta respuesta no está disponible.'} detail={metadata.originalSize !== undefined ? `Tamaño original: ${formatBytes(metadata.originalSize)} · capturado: ${formatBytes(metadata.capturedSize)}` : undefined}/>;
  const image = metadata.base64Encoded && isRenderableImageMime(metadata.mimeType);
  const json = !metadata.base64Encoded && isJsonMime(metadata.mimeType);
  return <section className="space-y-3"><div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-slate-50/70 p-2.5 text-xs text-slate-500 dark:border-white/10 dark:bg-white/[0.025]"><span className={`inline-flex items-center gap-1 rounded-md px-2 py-1 font-mono font-semibold ${json ? 'bg-violet-100 text-violet-700 dark:bg-violet-500/15 dark:text-violet-200' : image ? 'bg-cyan-100 text-cyan-700 dark:bg-cyan-500/15 dark:text-cyan-200' : 'bg-slate-200 text-slate-600 dark:bg-white/10 dark:text-slate-300'}`}>{json && <FileJson2 size={13}/>} {image ? 'Vista previa de imagen' : metadata.base64Encoded ? 'Base64' : json ? 'JSON formateado' : metadata.mimeType || 'Texto'}</span><span>{formatBytes(metadata.originalSize)}{metadata.charset ? ` · ${metadata.charset}` : ''}</span><span className="ml-auto"><CopyTextButton value={body.text} compact label={metadata.base64Encoded ? 'Copiar Base64' : 'Copiar response'}/></span></div>{image ? <ImageResponse body={body.text} mimeType={metadata.mimeType} url={request.url}/> : json ? <JsonCode value={body.text}/> : <CodeBlock value={body.text}/>}</section>;
}

function ImageResponse({ body, mimeType, url }: { body: string; mimeType?: string; url: string }) {
  const type = mimeType || 'image/png';
  const source = `data:${type};base64,${body}`;
  return <div className="overflow-hidden rounded-2xl border border-slate-200 bg-[radial-gradient(#cbd5e1_1px,transparent_1px)] bg-[size:12px_12px] dark:border-white/10 dark:bg-[radial-gradient(#334155_1px,transparent_1px)]"><div className="grid max-h-[55vh] min-h-52 place-items-center overflow-auto p-5"><img className="max-h-[50vh] max-w-full rounded-lg object-contain shadow-xl" src={source} alt="Vista previa de la respuesta"/></div><div className="flex items-center justify-between gap-3 border-t border-slate-200 bg-white/90 px-3 py-2.5 text-xs dark:border-white/10 dark:bg-[#0b0f17]/90"><span className="truncate font-mono text-slate-500" title={type}>{type}</span><button className="btn-secondary py-1.5 text-xs" onClick={() => downloadBase64Image(body, type, url)}><Download size={14}/>Descargar imagen</button></div></div>;
}

function Notice({ icon, title, description, detail }: { icon: ReactNode; title: string; description: string; detail?: string }) {
  return <div className="rounded-2xl border border-dashed border-slate-300 p-5 text-sm dark:border-slate-700"><div className="flex gap-3"><span className="mt-0.5 text-slate-400">{icon}</span><div><p className="font-bold text-slate-700 dark:text-slate-200">{title}</p><p className="mt-1 leading-6 text-slate-500">{description}</p>{detail && <p className="mt-3 font-mono text-xs text-slate-400">{detail}</p>}</div></div></div>;
}

function CopyTextButton({ value, label = 'Copiar', compact = false }: { value: string; label?: string; compact?: boolean }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => { try { await navigator.clipboard.writeText(value); setCopied(true); setTimeout(() => setCopied(false), 1600); } catch { setCopied(false); } };
  return <button className={compact ? 'inline-flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-xs font-semibold text-slate-500 transition hover:bg-slate-100 hover:text-brand-700 dark:text-slate-400 dark:hover:bg-white/10 dark:hover:text-white' : 'btn-secondary'} onClick={() => void copy()} title={label}>{copied ? <Check size={14}/> : <Copy size={14}/>}<span>{copied ? 'Copiado' : label}</span></button>;
}

function CodeBlock({ value }: { value: string }) { return <pre className="min-h-28 max-h-[55vh] overflow-auto whitespace-pre-wrap break-all rounded-xl bg-[#0b0f17] p-3.5 font-mono text-xs leading-6 text-slate-200 shadow-inner">{value}</pre>; }

function JsonCode({ value }: { value: string }) {
  let formatted: string;
  try { formatted = JSON.stringify(JSON.parse(value), null, 2); } catch { return <CodeBlock value={value}/>; }
  const tokens: ReactNode[] = [];
  const expression = /("(?:\\.|[^"\\])*")(\s*:)?|(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)|\b(true|false)\b|\bnull\b/g;
  let end = 0;
  for (const match of formatted.matchAll(expression)) {
    const index = match.index ?? 0;
    if (index > end) tokens.push(formatted.slice(end, index));
    const [token, string, colon, number, boolean] = match;
    const color = colon ? 'text-violet-300' : string ? 'text-emerald-300' : number ? 'text-sky-300' : boolean ? 'text-amber-300' : 'text-pink-300';
    tokens.push(<span className={color} key={`${index}-${token}`}>{token}</span>);
    end = index + token.length;
  }
  if (end < formatted.length) tokens.push(formatted.slice(end));
  return <pre className="min-h-48 max-h-[55vh] overflow-auto whitespace-pre rounded-xl bg-[#0b0f17] p-3.5 font-mono text-xs leading-6 text-slate-300 shadow-inner">{tokens}</pre>;
}

function requestCategory(type: string): RequestFilter {
  if (type === 'xmlhttprequest' || type === 'fetch') return 'fetch';
  if (type === 'main_frame' || type === 'sub_frame' || type === 'document') return 'document';
  if (type === 'script') return 'js';
  if (type === 'stylesheet') return 'css';
  if (type === 'image') return 'image';
  if (type === 'font') return 'font';
  if (type === 'media') return 'media';
  if (type === 'websocket' || type === 'web_socket') return 'websocket';
  return 'other';
}
function statusStyle(request: NetworkRequest, failed: boolean) { return failed ? 'bg-red-100 text-red-700 dark:bg-red-500/15 dark:text-red-300' : request.status === undefined ? 'bg-slate-100 text-slate-600 dark:bg-white/8 dark:text-slate-300' : request.status >= 300 ? 'bg-amber-100 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300' : 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300'; }
function typeLabel(type: string) { return type === 'xmlhttprequest' ? 'XHR' : type === 'websocket' || type === 'web_socket' ? 'WebSocket' : type.replaceAll('_', ' '); }
function safeUrl(value: string) { try { return new URL(value); } catch { return new URL('https://invalid.local/'); } }
function decodeName(path: string) { try { return decodeURIComponent(path.split('/').filter(Boolean).at(-1) || '/'); } catch { return path || '/'; } }
function formatDuration(value: number) { return value < 1000 ? `${Math.round(value)} ms` : `${(value / 1000).toFixed(2)} s`; }
function isJsonMime(mimeType?: string) { return /(application\/json|\+json)(?:;|$)/i.test(mimeType ?? ''); }
function isRenderableImageMime(mimeType?: string) { return /^image\/(avif|bmp|gif|jpeg|png|svg\+xml|webp|x-icon)(?:;|$)/i.test(mimeType ?? ''); }
function downloadBase64Image(value: string, mimeType: string, requestUrl: string) {
  const binary = atob(value);
  const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
  const blob = new Blob([bytes], { type: mimeType });
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = objectUrl;
  anchor.download = imageFileName(requestUrl, mimeType);
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(objectUrl), 0);
}
function imageFileName(requestUrl: string, mimeType: string) {
  try {
    const name = decodeName(new URL(requestUrl).pathname);
    if (/\.(avif|bmp|gif|jpe?g|png|svg|webp|ico)$/i.test(name)) return name;
  } catch { /* Use the generated name below. */ }
  const extension = mimeType.split('/')[1]?.replace('x-icon', 'ico') || 'png';
  return `response-image.${extension}`;
}
function curlFor(request: NetworkRequest) { const headers = request.requestHeaders.map((header) => `-H ${shellQuote(`${header.name}: ${header.value}`)}`).join(' '); const body = request.requestBody ? ` --data-raw ${shellQuote(request.requestBody)}` : ''; return `curl ${shellQuote(request.url)} -X ${request.method}${headers ? ` ${headers}` : ''}${body}`; }
function shellQuote(value: string) { return `'${value.replaceAll("'", "'\\''")}'`; }

function exportHar(requests: NetworkRequest[], title: string, responseBodies?: Map<string, NetworkResponseBody>) {
  const har = { log: { version: '1.2', creator: { name: 'Dev Toolbox', version: '0.1.0' }, pages: [{ startedDateTime: new Date(requests[0]?.startedAt ?? Date.now()).toISOString(), id: 'page_1', title, pageTimings: {} }], entries: requests.map((request) => {
    const body = responseBodies?.get(request.id);
    const content = { size: request.encodedDataLength ?? 0, mimeType: body?.mimeType ?? request.responseHeaders.find((header) => header.name.toLowerCase() === 'content-type')?.value ?? '', ...(body?.state === 'available' && body.text !== undefined ? { text: body.text, ...(body.base64Encoded ? { encoding: 'base64' } : {}) } : {}) };
    return { startedDateTime: new Date(request.startedAt).toISOString(), time: request.duration ?? 0, request: { method: request.method, url: request.url, httpVersion: 'HTTP/1.1', headers: request.requestHeaders, queryString: [...safeUrl(request.url).searchParams].map(([name, value]) => ({ name, value })), cookies: [], headersSize: -1, bodySize: request.requestBody?.length ?? 0, ...(request.requestBody ? { postData: { mimeType: request.requestHeaders.find((header) => header.name.toLowerCase() === 'content-type')?.value ?? 'text/plain', text: request.requestBody } } : {}) }, response: { status: request.status ?? 0, statusText: request.statusText ?? request.error ?? '', httpVersion: request.protocol ?? 'HTTP/1.1', headers: request.responseHeaders, cookies: [], content, redirectURL: '', headersSize: -1, bodySize: request.encodedDataLength ?? -1 }, cache: {}, timings: { send: 0, wait: request.duration ?? 0, receive: 0 }, pageref: 'page_1', serverIPAddress: request.ip };
  }) } };
  const url = URL.createObjectURL(new Blob([JSON.stringify(har, null, 2)], { type: 'application/json' }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `network-${new Date().toISOString().replaceAll(':', '-')}.har`;
  anchor.click();
  URL.revokeObjectURL(url);
}
