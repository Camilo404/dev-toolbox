import { Activity, ArrowDownUp, CircleAlert, Clock3, Download, Eraser, Globe2, HardDriveDownload, Info, Pause, Play, Search, Upload, X } from 'lucide-react';
import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { formatBytes } from '@/shared/format';
import { useLocalized } from '@/shared/i18n';
import { sanitizeRequestsForExport, exportHarWithBodiesGuarded, ExportBudgetError } from '@/shared/network/export';
import { captureBounds, countByCategory, countByStatusClass, filterRequests, mergeStatusToken, NETWORK_FILTERS, sortRequests, type NetworkCategory, type NetworkSort, type StatusClass } from '@/shared/network/filters';
import { parseHarFile } from '@/shared/network/harImport';
import type { NetworkRequest } from '@/shared/types';
import { ErrorMessage, ToolHeader } from '@/shared/ui';
import { downloadHar } from './network/download';
import { NetworkRequestDetails, localizeBackgroundReason, type DetailTab } from './network/NetworkRequestDetails';
import { NetworkRequestTable } from './network/NetworkRequestTable';
import { formatDuration, requestFailed } from './network/presentation';
import { useNetworkCapture } from './network/useNetworkCapture';

type ConfirmKind = 'har' | 'bodies' | null;

export function NetworkTool() {
  const l = useLocalized();
  const capture = useNetworkCapture();
  const [category, setCategory] = useState<NetworkCategory>('all');
  const [sort, setSort] = useState<NetworkSort>('newest');
  const [query, setQuery] = useState('');
  const deferredQuery = useDeferredValue(query);
  const [selectedId, setSelectedId] = useState<string>();
  const [selectedSnapshot, setSelectedSnapshot] = useState<NetworkRequest>();
  const [detailTab, setDetailTab] = useState<DetailTab>('overview');
  const [confirming, setConfirming] = useState<ConfirmKind>(null);
  const [bulkSensitive, setBulkSensitive] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [statusSel, setStatusSel] = useState<StatusClass | 'all'>('all');
  const [imported, setImported] = useState<NetworkRequest[]>([]);
  const [importWarnings, setImportWarnings] = useState<string[]>([]);
  const [importError, setImportError] = useState('');
  const [showImportedSensitive, setShowImportedSensitive] = useState(false);

  const displayImported = useMemo(
    () => showImportedSensitive ? imported : sanitizeRequestsForExport(imported, false),
    [imported, showImportedSensitive],
  );
  const allRequests = useMemo(() => [...capture.requests, ...displayImported], [capture.requests, displayImported]);

  const queryFiltered = useMemo(() => filterRequests(allRequests, 'all', deferredQuery), [allRequests, deferredQuery]);
  const visible = useMemo(() => sortRequests(filterRequests(allRequests, category, deferredQuery), sort), [allRequests, category, deferredQuery, sort]);
  const totalBounds = useMemo(() => captureBounds(allRequests), [allRequests]);
  const bounds = useMemo(() => captureBounds(allRequests), [allRequests]);
  const errors = useMemo(() => allRequests.filter(requestFailed).length, [allRequests]);
  const transferred = useMemo(() => allRequests.reduce((total, request) => total + (request.resourceSize ?? request.encodedDataLength ?? 0), 0), [allRequests]);
  const counts = useMemo(() => {
    const byCategory = countByCategory(queryFiltered);
    return { ...byCategory, all: queryFiltered.length };
  }, [queryFiltered]);
  const statusCounts = useMemo(() => countByStatusClass(queryFiltered), [queryFiltered]);

  const selected = allRequests.find((request) => request.id === selectedId) ?? selectedSnapshot;

  const onSelect = useCallback((id: string) => {
    setSelectedId(id);
    setDetailTab('overview');
  }, []);

  useEffect(() => {
    if (!selectedId) return;
    const live = allRequests.find((request) => request.id === selectedId);
    if (live) setSelectedSnapshot(live);
  }, [allRequests, selectedId]);

  const startBulk = (kind: Exclude<ConfirmKind, null>) => {
    if (!capture.requests.length && !imported.length) return;
    if (confirming !== kind) { setConfirming(kind); return; }
    if (kind === 'har') void runBulkHar();
    else void runBulkBodies();
  };

  const runBulkHar = async () => {
    setConfirming(null);
    try {
      downloadHar(allRequests, capture.tabTitle, undefined, { includeSensitive: bulkSensitive });
    } catch (reason) { capture.setError(reason instanceof Error ? reason.message : l('No fue posible exportar el HAR.', 'Could not export the HAR.')); }
  };

  const runBulkBodies = async () => {
    setConfirming(null);
    setProgress({ done: 0, total: 0 });
    try {
      const bodies = await exportHarWithBodiesGuarded(allRequests, capture.getBody, {
        onProgress: (done, total) => setProgress({ done, total }),
      });
      downloadHar(allRequests, capture.tabTitle, bodies, { includeSensitive: bulkSensitive });
    } catch (reason) {
      const message = reason instanceof ExportBudgetError
        ? reason.message
        : reason instanceof Error ? reason.message : l('No fue posible exportar los cuerpos.', 'Could not export the bodies.');
      capture.setError(message);
    } finally {
      setProgress(null);
    }
  };

  const clearCapture = async () => {
    await capture.clear();
    setSelectedId(undefined);
    setSelectedSnapshot(undefined);
  };

  const clearImported = () => {
    setImported([]);
    setImportWarnings([]);
    setImportError('');
    setShowImportedSensitive(false);
  };

  return <>
    <ToolHeader title={l('Network Monitor', 'Network Monitor')} description={l('Inspecciona el tráfico de la pestaña activa con filtros estructurados, waterfall y generación de código local.', 'Inspect the active tab traffic with structured filters, waterfall, and local code generation.')} actions={<div className="flex flex-wrap gap-2">
      <button className="btn-secondary" onClick={() => startBulk('har')} disabled={!allRequests.length}><Download size={15} />{l('Exportar HAR', 'Export HAR')}</button>
      {capture.capabilities.responseBodies && <button className="btn-secondary" onClick={() => startBulk('bodies')} disabled={!allRequests.length}><HardDriveDownload size={15} />{progress ? l(`Exportando ${progress.done}/${progress.total}…`, `Exporting ${progress.done}/${progress.total}…`) : l('HAR + bodies', 'HAR + bodies')}</button>}
      <ImportHarButton onImport={(requests, warnings) => { setImported((current) => [...current, ...requests]); setImportWarnings(warnings); setShowImportedSensitive(false); }} onError={setImportError} />
      <button className="btn-secondary" onClick={() => void clearCapture()} disabled={!allRequests.length}><Eraser size={15} />{l('Limpiar', 'Clear')}</button>
    </div>} />
    {capture.error && <div className="mb-4"><ErrorMessage message={localizeBackgroundReason(capture.error, l) || capture.error} /></div>}
    {capture.warning && <div className="mb-4"><ErrorMessage message={localizeBackgroundReason(capture.warning, l) || capture.warning} /></div>}
    {capture.captureRestarted && <CaptureLostNotice onDismiss={capture.clearRestartNotice} />}
    {importError && <div className="mb-4"><ErrorMessage message={importError} /></div>}
    {importWarnings.length > 0 && <div className="mb-4 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200"><ul className="list-disc pl-5">{importWarnings.map((warning) => <li key={warning}>{warning}</li>)}</ul></div>}
    {imported.length > 0 && <div className="mb-4 flex flex-wrap items-center gap-2 rounded-xl border border-violet-200 bg-violet-50/70 p-3 text-xs text-violet-800 dark:border-violet-500/20 dark:bg-violet-950/20 dark:text-violet-200"><Info size={14} /><p>{showImportedSensitive ? l(`${imported.length} filas importadas (sensibles visibles).`, `${imported.length} imported rows (sensitive visible).`) : l(`${imported.length} filas importadas: cabeceras sensibles enmascaradas.`, `${imported.length} imported rows: sensitive headers masked.`)}</p><label className="ml-auto flex items-center gap-1.5"><input type="checkbox" checked={showImportedSensitive} onChange={(event) => setShowImportedSensitive(event.target.checked)} />{l('Mostrar sensibles', 'Show sensitive')}</label><button className="btn-secondary py-1 text-xs" onClick={clearImported}><X size={13} />{l('Quitar importadas', 'Remove imported')}</button></div>}
    {confirming && <div className="mb-4 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200">
      <p className="font-bold">{confirming === 'har' ? l('Exportar HAR masivo', 'Bulk HAR export') : l('Exportar HAR + bodies', 'Export HAR + bodies')}</p>
      <p className="mt-1">{l('El HAR incluirá datos potencialmente sensibles. Es un archivo local y no se envía a ningún servidor. Los secretos se redactan salvo opt-in.', 'The HAR will include potentially sensitive data. It is a local file and is not sent anywhere. Secrets are redacted unless you opt in.')}</p>
      <label className="mt-2 flex items-center gap-2"><input type="checkbox" checked={bulkSensitive} onChange={(event) => setBulkSensitive(event.target.checked)} />{l('Incluir headers sensibles sin redactar', 'Include sensitive headers unredacted')}</label>
      <div className="mt-2 flex gap-2"><button className="btn-secondary" onClick={() => startBulk(confirming)}>{l('Continuar', 'Continue')}</button><button className="btn-secondary" onClick={() => setConfirming(null)}>{l('Cancelar', 'Cancel')}</button></div>
    </div>}
    <section className="card overflow-hidden">
      <CaptureSummary recording={capture.recording} captureBodies={capture.captureBodies} tabTitle={capture.tabTitle} requestCount={allRequests.length} transferred={transferred} errors={errors} duration={bounds.end - bounds.start} onToggle={() => void (capture.recording ? capture.pause() : capture.resume())} />
      <BodiesToggle checked={capture.bodiesOptIn} onChange={() => void capture.toggleBodies()} disabled={!capture.capabilities.responseBodies} />
      <div role="search" className="flex flex-wrap items-center gap-2 border-b border-slate-200/80 p-3 dark:border-white/8">
        <div className="relative min-w-60 flex-1"><Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={15} /><input id="network-filter-input" className="field py-2 pl-10" value={query} onChange={(event) => setQuery(event.target.value)} placeholder={l('URL o method:POST status:4xx domain:api…', 'URL or method:POST status:4xx domain:api…')} aria-label={l('Filtrar solicitudes', 'Filter requests')} aria-describedby="network-filter-help" title="Filtros: method:, status:, domain:, type:, larger:, slower:, has:body, is:error, is:cache. Usa - para excluir." /></div>
        <label htmlFor="network-sort-select" className="flex items-center gap-2 text-xs font-semibold text-slate-500"><ArrowDownUp size={14} /><span>{l('Ordenar', 'Sort')}</span><select id="network-sort-select" className="field w-auto py-2 pr-8 text-xs" value={sort} onChange={(event) => setSort(event.target.value as NetworkSort)}><option value="newest">{l('Más recientes', 'Newest')}</option><option value="oldest">{l('Más antiguas', 'Oldest')}</option><option value="duration">{l('Mayor duración', 'Longest')}</option><option value="size">{l('Mayor tamaño', 'Largest')}</option><option value="status">{l('Estado', 'Status')}</option></select></label>
        <p id="network-filter-help" className="w-full text-[11px] text-slate-400">Filtros: <code>method:POST</code> · <code>status:4xx</code> · <code>domain:api</code> · <code>larger:100kb</code> · <code>slower:1s</code> · <code>has:body</code> · <code>is:error</code> · prefijo <code>-</code> {l('para excluir', 'to exclude')}</p>
      </div>
      <div className="flex items-center gap-1 overflow-x-auto border-b border-slate-200/80 px-3 py-2.5 dark:border-white/8">{NETWORK_FILTERS.map((item) => <button key={item.id} className={`shrink-0 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition ${category === item.id ? 'bg-brand-600 text-white' : 'text-slate-500 hover:bg-slate-100 dark:hover:bg-white/8'}`} onClick={() => setCategory(item.id)}>{item.label}<span className={`ml-1.5 text-[10px] ${category === item.id ? 'text-white/70' : 'text-slate-400'}`}>{counts[item.id]}</span></button>)}</div>
      <StatusClassChips value={statusSel} counts={statusCounts} onChange={(cls) => { setStatusSel(cls); setQuery((current) => mergeStatusToken(current, cls)); }} />
      <NetworkRequestTable requests={visible} total={allRequests.length} selectedId={selectedId} onSelect={onSelect} totalBounds={totalBounds} />
    </section>
    <div className={`mt-3 flex items-start gap-2 rounded-xl border p-3 text-xs leading-5 ${capture.captureBodies ? 'border-emerald-200 bg-emerald-50/70 text-emerald-800 dark:border-emerald-500/20 dark:bg-emerald-950/20 dark:text-emerald-200' : 'border-blue-200 bg-blue-50/70 text-blue-800 dark:border-blue-500/20 dark:bg-blue-950/20 dark:text-blue-200'}`}><Info className="mt-0.5 shrink-0" size={14} /><p>{capture.captureBodies ? l('Los bodies permanecen únicamente en memoria. Pausar conserva la captura visible y desconecta el debugger.', 'Bodies stay in memory only. Pausing keeps the visible capture and disconnects the debugger.') : (localizeBackgroundReason(capture.capabilities.reason, l) || capture.capabilities.reason || l('La captura base conserva URL, método, estado, headers y tiempos.', 'Base capture keeps URL, method, status, headers, and timings.'))}</p></div>
    {selected && <NetworkRequestDetails request={selected.id === selectedSnapshot?.id && !allRequests.some((request) => request.id === selected.id) ? selectedSnapshot! : selected} tab={detailTab} onTab={setDetailTab} onClose={() => { setSelectedId(undefined); }} getBody={capture.getBody} />}
    {selectedId && selectedSnapshot && !allRequests.some((request) => request.id === selectedId) && <p className="mt-2 text-[11px] text-slate-400">{l('Esta solicitud salió de la ventana de 1000; mostrando instantánea.', 'This request left the 1000-entry window; showing a snapshot.')}</p>}
  </>;
}

function BodiesToggle({ checked, onChange, disabled }: { checked: boolean; onChange: () => void; disabled?: boolean }) {
  const l = useLocalized();
  return <div className="flex items-center gap-2 border-b border-slate-200/80 px-4 py-2.5 text-xs text-slate-600 dark:border-white/8 dark:text-slate-300">
    <label className="flex cursor-pointer items-center gap-2">
      <span role="switch" aria-checked={checked} tabIndex={disabled ? -1 : 0} onClick={disabled ? undefined : onChange} onKeyDown={disabled ? undefined : (event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); onChange(); } }} className={`relative inline-flex h-5 w-9 items-center rounded-full transition ${checked ? 'bg-emerald-500' : 'bg-slate-300 dark:bg-white/15'} ${disabled ? 'opacity-50' : ''}`}>
        <span className={`inline-block size-4 transform rounded-full bg-white transition ${checked ? 'translate-x-4' : 'translate-x-1'}`} />
      </span>
      <input type="checkbox" className="sr-only" checked={checked} disabled={disabled} onChange={onChange} />
      {l('Capturar bodies (opt-in)', 'Capture bodies (opt-in)')}
    </label>
    <span className="text-[11px] text-slate-400">{l('Solo metadatos por defecto.', 'Metadata only by default.')}</span>
  </div>;
}

function CaptureLostNotice({ onDismiss }: { onDismiss: () => void }) {
  const l = useLocalized();
  return <div role="alert" className="mb-4 flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs leading-5 text-amber-800 dark:border-amber-500/20 dark:bg-amber-950/20 dark:text-amber-200"><Info className="mt-0.5 shrink-0" size={14} /><p className="flex-1">{l('La captura se reinició (el service worker se suspendió y la memoria se perdió). Los bodies no sobreviven a la suspensión.', 'Capture restarted (the service worker was suspended and memory was lost). Bodies do not survive suspension.')}</p><button className="btn-secondary py-1 text-xs" onClick={onDismiss}><X size={13} /></button></div>;
}

export function StatusClassChips({ value, counts, onChange }: {
  value: StatusClass | 'all';
  counts: Record<StatusClass, number>;
  onChange: (cls: StatusClass | 'all') => void;
}) {
  const l = useLocalized();
  const chips: { id: StatusClass | 'all'; label: string; count?: number }[] = [
    { id: 'all', label: l('Todas', 'All') },
    { id: '2xx', label: '2xx', count: counts['2xx'] },
    { id: '3xx', label: '3xx', count: counts['3xx'] },
    { id: '4xx', label: '4xx', count: counts['4xx'] },
    { id: '5xx', label: '5xx', count: counts['5xx'] },
    { id: 'error', label: l('Error', 'Error'), count: counts.error },
    { id: 'pending', label: l('Pendiente', 'Pending'), count: counts.pending },
  ];
  return <div role="group" aria-label={l('Filtrar por clase de estado', 'Filter by status class')} className="flex flex-wrap items-center gap-1.5 border-b border-slate-200/80 px-3 py-2 dark:border-white/8">
    {chips.map((chip) => <button key={chip.id} aria-pressed={value === chip.id} onClick={() => onChange(chip.id)} className={`rounded-full border px-2.5 py-1 text-[11px] font-bold transition ${value === chip.id ? 'border-brand-600 bg-brand-600 text-white' : 'border-slate-200 text-slate-500 hover:bg-slate-100 dark:border-white/10 dark:hover:bg-white/8'}`}>{chip.label}{chip.count !== undefined && <span className="ml-1 font-mono font-normal opacity-70">{chip.count}</span>}</button>)}
  </div>;
}

export function ImportHarButton({ onImport, onError }: {
  onImport: (requests: NetworkRequest[], warnings: string[]) => void;
  onError: (message: string) => void;
}) {
  const l = useLocalized();
  const inputRef = useRef<HTMLInputElement>(null);
  const pick = () => inputRef.current?.click();
  const onFile = async (file: File | undefined) => {
    if (!file) return;
    try {
      const text = await file.text();
      let parsed: { requests: NetworkRequest[]; warnings: string[] };
      try {
        parsed = parseHarFile(text);
      } catch {
        onError(l('El archivo no es un HAR válido.', 'The file is not a valid HAR.'));
        return;
      }
      onError('');
      onImport(parsed.requests, parsed.warnings);
    } catch {
      onError(l('No fue posible leer el archivo.', 'Could not read the file.'));
    } finally {
      if (inputRef.current) inputRef.current.value = '';
    }
  };
  return <>
    <button className="btn-secondary" onClick={pick}><Upload size={15} />{l('Importar HAR', 'Import HAR')}</button>
    <input ref={inputRef} type="file" accept=".har,application/json" className="hidden" aria-label={l('Importar archivo HAR', 'Import HAR file')} onChange={(event) => void onFile(event.target.files?.[0])} />
  </>;
}

function CaptureSummary({ recording, captureBodies, tabTitle, requestCount, transferred, errors, duration, onToggle }: {
  recording: boolean; captureBodies: boolean; tabTitle: string; requestCount: number; transferred: number; errors: number; duration: number; onToggle: () => void;
}) {
  const l = useLocalized();
  return <div className="border-b border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-900/60"><div className="flex flex-wrap items-center justify-between gap-3"><div className="flex min-w-0 items-center gap-3"><span className={`grid size-10 place-items-center rounded-xl ${recording ? 'bg-red-500 text-white' : 'bg-slate-200 text-slate-500 dark:bg-white/10'}`}><Activity size={18} /></span><div className="min-w-0"><p className="text-sm font-extrabold">{recording ? l('Capturando actividad', 'Capturing activity') : l('Captura en pausa', 'Capture paused')}</p><p className="mt-0.5 flex items-center gap-1.5 truncate text-xs text-slate-500"><Globe2 size={12} /><span className="truncate" title={tabTitle}>{tabTitle}</span></p></div></div><div className="flex items-center gap-2"><span className={`rounded-lg border px-2.5 py-1.5 text-xs font-semibold ${captureBodies ? 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-500/20 dark:bg-emerald-500/10 dark:text-emerald-300' : 'border-slate-200 text-slate-500 dark:border-white/10'}`}>{captureBodies ? l('Bodies activos', 'Bodies on') : l('Solo metadatos', 'Metadata only')}</span><button className="btn-secondary" onClick={onToggle}>{recording ? <Pause size={15} /> : <Play size={15} />} {recording ? l('Pausar', 'Pause') : l('Reanudar', 'Resume')}</button></div></div><div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4"><Metric label={l('Solicitudes', 'Requests')} value={String(requestCount)} icon={<Activity size={14} />} /><Metric label={l('Transferido', 'Transferred')} value={formatBytes(transferred)} hint={l('Suma de tamaños conocidos; chunked/comprimido puede subestimar', 'Sum of known sizes; chunked/compressed may undercount')} icon={<HardDriveDownload size={14} />} /><Metric label={l('Con error', 'Errors')} value={String(errors)} icon={<CircleAlert size={14} />} danger={errors > 0} /><Metric label={l('Ventana', 'Window')} value={formatDuration(Math.max(0, duration))} icon={<Clock3 size={14} />} /></div></div>;
}

function Metric({ label, value, icon, danger = false, hint }: { label: string; value: string; icon: ReactNode; danger?: boolean; hint?: string }) {
  return <div title={hint} className={`rounded-xl border px-3 py-2 ${danger ? 'border-red-200 bg-red-50/70 dark:border-red-500/20 dark:bg-red-500/10' : 'border-white/80 bg-white/70 dark:border-white/8 dark:bg-white/[0.035]'}`}><div className={`flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wide ${danger ? 'text-red-500' : 'text-slate-400'}`}>{icon}{label}</div><p className={`mt-1 font-mono text-sm font-bold ${danger ? 'text-red-700 dark:text-red-300' : ''}`}>{value}</p></div>;
}
