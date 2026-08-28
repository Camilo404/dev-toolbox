import { Activity, ArrowDownUp, Braces, CircleAlert, Clock3, Download, Eraser, Globe2, HardDriveDownload, Info, Pause, Play, Search } from 'lucide-react';
import { useMemo, useState, type ReactNode } from 'react';
import { formatBytes } from '@/shared/format';
import { captureBounds, filterRequests, NETWORK_FILTERS, sortRequests, type NetworkCategory, type NetworkSort } from '@/shared/network/filters';
import type { NetworkResponseBody } from '@/shared/types';
import { ErrorMessage, ToolHeader } from '@/shared/ui';
import { downloadHar } from './network/download';
import { NetworkRequestDetails, type DetailTab } from './network/NetworkRequestDetails';
import { NetworkRequestTable } from './network/NetworkRequestTable';
import { formatDuration, requestFailed } from './network/presentation';
import { useNetworkCapture } from './network/useNetworkCapture';

export function NetworkTool() {
  const capture = useNetworkCapture();
  const [category, setCategory] = useState<NetworkCategory>('all');
  const [sort, setSort] = useState<NetworkSort>('newest');
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string>();
  const [detailTab, setDetailTab] = useState<DetailTab>('overview');
  const visible = useMemo(() => sortRequests(filterRequests(capture.requests, category, query), sort), [capture.requests, category, query, sort]);
  const selected = capture.requests.find((request) => request.id === selectedId);
  const bounds = captureBounds(capture.requests);
  const errors = capture.requests.filter(requestFailed).length;
  const transferred = capture.requests.reduce((total, request) => total + (request.resourceSize ?? request.encodedDataLength ?? 0), 0);
  const counts = useMemo(() => Object.fromEntries(NETWORK_FILTERS.map(({ id }) => [id, id === 'all' ? capture.requests.length : filterRequests(capture.requests, id, '').length])) as Record<NetworkCategory, number>, [capture.requests]);

  const exportWithBodies = async () => {
    if (!capture.requests.length) return;
    if (!window.confirm('El HAR incluirá responses disponibles y puede contener datos sensibles. ¿Deseas continuar?')) return;
    try {
      const entries = await Promise.all(capture.requests.map(async (request) => [request.id, await capture.getBody(request.id)] as const));
      downloadHar(capture.requests, capture.tabTitle, new Map<string, NetworkResponseBody>(entries));
    } catch (reason) { capture.setError(reason instanceof Error ? reason.message : 'No fue posible exportar los cuerpos.'); }
  };
  const clearCapture = async () => {
    await capture.clear();
    setSelectedId(undefined);
  };

  return <>
    <ToolHeader title="Network Monitor" description="Inspecciona el tráfico de la pestaña activa con filtros estructurados, waterfall y generación de código local." actions={<div className="flex flex-wrap gap-2"><button className="btn-secondary" onClick={() => downloadHar(capture.requests, capture.tabTitle)} disabled={!capture.requests.length}><Download size={15}/>Exportar HAR</button>{capture.capabilities.responseBodies && <button className="btn-secondary" onClick={() => void exportWithBodies()} disabled={!capture.requests.length}><HardDriveDownload size={15}/>HAR + bodies</button>}<button className="btn-secondary" onClick={() => void clearCapture()} disabled={!capture.requests.length}><Eraser size={15}/>Limpiar</button></div>}/>
    {capture.error && <div className="mb-4"><ErrorMessage message={capture.error}/></div>}
    <section className="card overflow-hidden">
      <CaptureSummary recording={capture.recording} captureBodies={capture.captureBodies} tabTitle={capture.tabTitle} requestCount={capture.requests.length} transferred={transferred} errors={errors} duration={bounds.end - bounds.start} onToggle={() => void (capture.recording ? capture.pause() : capture.resume())}/>
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200/80 p-3 dark:border-white/8">
        <div className="relative min-w-60 flex-1"><Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={15}/><input className="field py-2 pl-10" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="URL o method:POST status:4xx domain:api…" aria-label="Filtrar solicitudes" title="Filtros: method:, status:, domain:, type:, larger:, slower:, has:body, is:error, is:cache. Usa - para excluir."/></div>
        <label className="flex items-center gap-2 text-xs font-semibold text-slate-500"><ArrowDownUp size={14}/><span className="sr-only">Ordenar</span><select className="field w-auto py-2 pr-8 text-xs" value={sort} onChange={(event) => setSort(event.target.value as NetworkSort)}><option value="newest">Más recientes</option><option value="oldest">Más antiguas</option><option value="duration">Mayor duración</option><option value="size">Mayor tamaño</option><option value="status">Estado</option></select></label>
        <p className="w-full text-[11px] text-slate-400">Filtros: <code>method:POST</code> · <code>status:4xx</code> · <code>domain:api</code> · <code>larger:100kb</code> · <code>slower:1s</code> · <code>has:body</code> · <code>is:error</code> · prefijo <code>-</code> para excluir</p>
      </div>
      <div className="flex items-center gap-1 overflow-x-auto border-b border-slate-200/80 px-3 py-2.5 dark:border-white/8">{NETWORK_FILTERS.map((item) => <button key={item.id} className={`shrink-0 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition ${category === item.id ? 'bg-brand-600 text-white' : 'text-slate-500 hover:bg-slate-100 dark:hover:bg-white/8'}`} onClick={() => setCategory(item.id)}>{item.label}<span className={`ml-1.5 text-[10px] ${category === item.id ? 'text-white/70' : 'text-slate-400'}`}>{counts[item.id]}</span></button>)}</div>
      <NetworkRequestTable requests={visible} total={capture.requests.length} selectedId={selectedId} onSelect={(id) => { setSelectedId(id); setDetailTab('overview'); }}/>
    </section>
    <div className={`mt-3 flex items-start gap-2 rounded-xl border p-3 text-xs leading-5 ${capture.captureBodies ? 'border-emerald-200 bg-emerald-50/70 text-emerald-800 dark:border-emerald-500/20 dark:bg-emerald-950/20 dark:text-emerald-200' : 'border-blue-200 bg-blue-50/70 text-blue-800 dark:border-blue-500/20 dark:bg-blue-950/20 dark:text-blue-200'}`}><Info className="mt-0.5 shrink-0" size={14}/><p>{capture.captureBodies ? 'Los bodies permanecen únicamente en memoria. Pausar conserva la captura visible y desconecta el debugger.' : capture.capabilities.reason || 'La captura base conserva URL, método, estado, headers y tiempos.'}</p></div>
    {selected && <NetworkRequestDetails request={selected} tab={detailTab} onTab={setDetailTab} onClose={() => setSelectedId(undefined)} getBody={capture.getBody}/>}
  </>;
}

function CaptureSummary({ recording, captureBodies, tabTitle, requestCount, transferred, errors, duration, onToggle }: {
  recording: boolean; captureBodies: boolean; tabTitle: string; requestCount: number; transferred: number; errors: number; duration: number; onToggle: () => void;
}) {
  return <div className="border-b border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-900/60"><div className="flex flex-wrap items-center justify-between gap-3"><div className="flex min-w-0 items-center gap-3"><span className={`grid size-10 place-items-center rounded-xl ${recording ? 'bg-red-500 text-white' : 'bg-slate-200 text-slate-500 dark:bg-white/10'}`}><Activity size={18}/></span><div className="min-w-0"><p className="text-sm font-extrabold">{recording ? 'Capturando actividad' : 'Captura en pausa'}</p><p className="mt-0.5 flex items-center gap-1.5 truncate text-xs text-slate-500"><Globe2 size={12}/><span className="truncate" title={tabTitle}>{tabTitle}</span></p></div></div><div className="flex items-center gap-2"><span className={`rounded-lg border px-2.5 py-1.5 text-xs font-semibold ${captureBodies ? 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-500/20 dark:bg-emerald-500/10 dark:text-emerald-300' : 'border-slate-200 text-slate-500 dark:border-white/10'}`}><Braces className="mr-1 inline" size={13}/>{captureBodies ? 'Bodies activos' : 'Solo metadatos'}</span><button className="btn-secondary" onClick={onToggle}>{recording ? <Pause size={15}/> : <Play size={15}/>} {recording ? 'Pausar' : 'Reanudar'}</button></div></div><div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4"><Metric label="Solicitudes" value={String(requestCount)} icon={<Activity size={14}/>}/><Metric label="Transferido" value={formatBytes(transferred)} icon={<HardDriveDownload size={14}/>}/><Metric label="Con error" value={String(errors)} icon={<CircleAlert size={14}/>} danger={errors > 0}/><Metric label="Ventana" value={formatDuration(Math.max(0, duration))} icon={<Clock3 size={14}/>}/></div></div>;
}

function Metric({ label, value, icon, danger = false }: { label: string; value: string; icon: ReactNode; danger?: boolean }) {
  return <div className={`rounded-xl border px-3 py-2 ${danger ? 'border-red-200 bg-red-50/70 dark:border-red-500/20 dark:bg-red-500/10' : 'border-white/80 bg-white/70 dark:border-white/8 dark:bg-white/[0.035]'}`}><div className={`flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wide ${danger ? 'text-red-500' : 'text-slate-400'}`}>{icon}{label}</div><p className={`mt-1 font-mono text-sm font-bold ${danger ? 'text-red-700 dark:text-red-300' : ''}`}>{value}</p></div>;
}
