import { Braces, ChevronRight, File, FileCode2, FileText, Image as ImageIcon, Paintbrush, RadioTower, Type, Video, Wifi, FileJson2 } from 'lucide-react';
import { memo, useRef, type CSSProperties, type KeyboardEvent } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { formatBytes } from '@/shared/format';
import { useLocalized } from '@/shared/i18n';
import { captureBounds, requestCategory, waterfallPosition, waterfallSegments, type NetworkCategory } from '@/shared/network/filters';
import type { NetworkRequest } from '@/shared/types';
import { decodeName, formatDuration, safeUrl, statusStyle, truncateMiddle, typeLabel } from './presentation';

const ROW_HEIGHT = 52;

export function NetworkRequestTable({ requests, total, selectedId, onSelect, totalBounds }: {
  requests: NetworkRequest[];
  total: number;
  selectedId?: string;
  onSelect: (id: string) => void;
  totalBounds?: ReturnType<typeof captureBounds>;
}) {
  const l = useLocalized();
  const parentRef = useRef<HTMLDivElement>(null);
  const bounds = totalBounds ?? captureBounds(requests);
  const virtualizer = useVirtualizer({
    count: requests.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: 10,
  });
  const selectedIndex = selectedId ? requests.findIndex((request) => request.id === selectedId) : 0;

  const onGridKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp' && event.key !== 'Home' && event.key !== 'End') return;
    event.preventDefault();
    const active = document.activeElement?.getAttribute('data-row-index');
    let index = active !== null && active !== undefined ? Number(active) : selectedIndex < 0 ? 0 : selectedIndex;
    if (Number.isNaN(index)) index = 0;
    if (event.key === 'ArrowDown') index = Math.min(requests.length - 1, index + 1);
    if (event.key === 'ArrowUp') index = Math.max(0, index - 1);
    if (event.key === 'Home') index = 0;
    if (event.key === 'End') index = requests.length - 1;
    const next = requests[index];
    if (next) {
      onSelect(next.id);
      virtualizer.scrollToIndex(index, { align: 'auto' });
      requestAnimationFrame(() => document.getElementById(`network-row-${next.id}`)?.focus());
    }
  };

  return <>
    <div ref={parentRef} role="grid" aria-label={l('Solicitudes de red', 'Network requests')} aria-rowcount={requests.length} onKeyDown={onGridKeyDown} className="h-[clamp(320px,52vh,540px)] overflow-auto">
      <div role="row" className="sticky top-0 z-10 grid min-w-[1040px] grid-cols-[40px_minmax(280px,1fr)_68px_68px_80px_76px_76px_180px_22px] border-b border-slate-200/80 bg-slate-50/95 px-3 py-2.5 text-[10px] font-bold uppercase tracking-[0.12em] text-slate-400 shadow-sm backdrop-blur dark:border-white/8 dark:bg-slate-900/95"><span/><span>{l('Recurso', 'Resource')}</span><span>{l('Método', 'Method')}</span><span>{l('Estado', 'Status')}</span><span>{l('Tipo', 'Type')}</span><span>{l('Tamaño', 'Size')}</span><span>{l('Tiempo', 'Time')}</span><span>Waterfall</span><span/></div>
      {requests.length ? <div className="relative min-w-[1040px]" style={{ height: virtualizer.getTotalSize() }}>
        {virtualizer.getVirtualItems().map((virtualRow) => {
          const request = requests[virtualRow.index];
          if (!request) return null;
          const selected = selectedId === request.id;
          const tabIndex = (selected || (selectedId === undefined && virtualRow.index === 0)) ? 0 : -1;
          return <RequestRow key={request.id} request={request} index={virtualRow.index} bounds={bounds} selected={selected} tabIndex={tabIndex} onSelect={() => onSelect(request.id)} style={{ position: 'absolute', top: 0, left: 0, width: '100%', height: `${virtualRow.size}px`, transform: `translateY(${virtualRow.start}px)` }} />;
        })}
      </div> : <EmptyState filtered={Boolean(total)} />}
    </div>
    <div className="flex items-center gap-4 border-t border-slate-200/80 bg-slate-50/70 px-3 py-2.5 text-xs text-slate-500 dark:border-white/8 dark:bg-white/[0.025]"><span><b className="text-slate-700 dark:text-slate-200">{requests.length}</b> {l(`de ${total} solicitudes`, `of ${total} requests`)}</span><span className="ml-auto">{l('Selecciona una fila para inspeccionar', 'Select a row to inspect')} <ChevronRight className="inline" size={13} /></span></div>
  </>;
}

const RequestRow = memo(function RequestRow({ request, index, bounds, selected, tabIndex, onSelect, style }: {
  request: NetworkRequest;
  index: number;
  bounds: ReturnType<typeof captureBounds>;
  selected: boolean;
  tabIndex: number;
  onSelect: () => void;
  style?: CSSProperties;
}) {
  const parsed = safeUrl(request.url);
  const category = requestCategory(request.type);
  const position = waterfallPosition(request, bounds);
  const segments = waterfallSegments(request, bounds);
  const bodyAvailable = request.responseBody?.state === 'available';
  const displayUrl = truncateMiddle(request.url, 200);
  const segmentTitle = segments?.map((segment) => `${segment.key} ${Math.round(segment.duration)}ms`).join(', ');
  return <div id={`network-row-${request.id}`} data-row-index={index} role="row" aria-selected={selected} aria-rowindex={index + 1} tabIndex={tabIndex} onClick={onSelect} onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); onSelect(); } }} style={style} className={`group grid w-full cursor-pointer grid-cols-[40px_minmax(280px,1fr)_68px_68px_80px_76px_76px_180px_22px] items-center border-b border-slate-100 px-3 text-left text-xs transition outline-none focus-visible:ring-2 focus-visible:ring-brand-500 dark:border-white/5 ${selected ? 'bg-brand-50/90 dark:bg-brand-950/35' : 'hover:bg-slate-50 dark:hover:bg-white/[0.035]'}`}>
    <span className="grid size-8 place-items-center rounded-lg border border-slate-200 bg-slate-50 text-slate-400 dark:border-white/10 dark:bg-white/5">{requestIcon(category)}</span>
    <span className="min-w-0"><b className="block truncate font-mono text-[11px] text-slate-800 dark:text-slate-100" title={request.url}>{decodeName(parsed.pathname)}</b><small className="mt-0.5 block truncate text-[10px] text-slate-400" title={displayUrl}>{parsed.host}{parsed.search}</small><span className="sr-only">{displayUrl}{bodyAvailable ? ' (response disponible)' : ''}</span></span>
    <span><span className="rounded bg-slate-100 px-1.5 py-1 font-mono text-[10px] font-bold text-slate-600 dark:bg-white/8 dark:text-slate-300">{request.method}</span></span>
    <span><span className={`rounded px-1.5 py-1 font-mono text-[10px] font-bold ${statusStyle(request)}`}>{request.state === 'error' ? 'ERR' : request.status ?? '…'}</span></span>
    <span className="truncate text-[11px] text-slate-500">{typeLabel(request.type)}</span>
    <span className="text-[11px] text-slate-500">{formatBytes(request.resourceSize ?? request.encodedDataLength)}</span>
    <span className="text-[11px] text-slate-500">{request.duration === undefined ? '…' : formatDuration(request.duration)}</span>
    <span className="relative mr-3 h-5 overflow-hidden rounded bg-slate-100 dark:bg-white/5" title={segmentTitle ?? undefined}>
      {segments ? segments.map((segment) => <span key={segment.key} className={`absolute top-1/2 h-1.5 -translate-y-1/2 ${segmentColor(segment.key, request)}}`} style={{ left: `${segment.left}%`, width: `${segment.width}%` }} />)
        : <span className={`absolute top-1/2 h-1.5 -translate-y-1/2 rounded-full ${request.state === 'pending' ? 'animate-pulse motion-reduce:animate-none bg-sky-400' : request.state === 'error' || (request.status ?? 0) >= 400 ? 'bg-red-400' : request.fromCache ? 'bg-violet-400' : 'bg-brand-500'}`} style={{ left: `${position.left}%`, width: `${position.width}%` }} />}
    </span>
    <span className={bodyAvailable ? 'text-emerald-500' : 'text-slate-300 dark:text-slate-600'}>{bodyAvailable ? <FileJson2 size={15} /> : <ChevronRight className="transition group-hover:translate-x-0.5" size={15} />}</span>
  </div>;
});

function segmentColor(key: string, request: NetworkRequest): string {
  if (request.state === 'error' || (request.status ?? 0) >= 400) return 'bg-red-400/80';
  switch (key) {
    case 'blocked': return 'bg-slate-300';
    case 'dns': return 'bg-teal-400';
    case 'connect': return 'bg-amber-400';
    case 'ssl': return 'bg-violet-400';
    case 'send': return 'bg-sky-400';
    case 'wait': return 'bg-brand-500 rounded-full';
    case 'receive': return 'bg-emerald-400';
    default: return 'bg-brand-500';
  }
}

function requestIcon(category: NetworkCategory) {
  if (category === 'fetch') return <Braces size={15} />;
  if (category === 'document') return <FileText size={15} />;
  if (category === 'js') return <FileCode2 size={15} />;
  if (category === 'css') return <Paintbrush size={15} />;
  if (category === 'image') return <ImageIcon size={15} />;
  if (category === 'font') return <Type size={15} />;
  if (category === 'media') return <Video size={15} />;
  if (category === 'websocket') return <Wifi size={15} />;
  return <File size={15} />;
}

function EmptyState({ filtered }: { filtered: boolean }) {
  const l = useLocalized();
  return <div className="grid min-h-72 place-items-center p-6 text-center"><div><span className="mx-auto mb-4 grid size-14 place-items-center rounded-2xl bg-slate-100 text-slate-400 dark:bg-white/5"><RadioTower size={27} /></span><p className="font-bold">{filtered ? l('No hay coincidencias', 'No matches') : l('Esperando actividad de red', 'Waiting for network activity')}</p><p className="mt-1 text-sm text-slate-500">{filtered ? l('Prueba otra consulta o filtro.', 'Try another query or filter.') : l('Recarga la pestaña para registrar solicitudes.', 'Reload the tab to record requests.')}</p></div></div>;
}
