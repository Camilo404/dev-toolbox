import { Braces, ChevronRight, File, FileCode2, FileJson2, FileText, Image as ImageIcon, Paintbrush, RadioTower, Type, Video, Wifi } from 'lucide-react';
import { formatBytes } from '@/shared/format';
import { captureBounds, requestCategory, waterfallPosition, type NetworkCategory } from '@/shared/network/filters';
import type { NetworkRequest } from '@/shared/types';
import { decodeName, formatDuration, safeUrl, statusStyle, typeLabel } from './presentation';

export function NetworkRequestTable({ requests, total, selectedId, onSelect }: {
  requests: NetworkRequest[];
  total: number;
  selectedId?: string;
  onSelect: (id: string) => void;
}) {
  const bounds = captureBounds(requests);
  return <>
    <div className="h-[clamp(320px,52vh,540px)] overflow-auto">
      <div className="sticky top-0 z-10 grid min-w-[1040px] grid-cols-[40px_minmax(280px,1fr)_68px_68px_80px_76px_76px_180px_22px] border-b border-slate-200/80 bg-slate-50/95 px-3 py-2.5 text-[10px] font-bold uppercase tracking-[0.12em] text-slate-400 shadow-sm backdrop-blur dark:border-white/8 dark:bg-slate-900/95"><span/><span>Recurso</span><span>Método</span><span>Estado</span><span>Tipo</span><span>Tamaño</span><span>Tiempo</span><span>Waterfall</span><span/></div>
      {requests.map((request) => <RequestRow key={request.id} request={request} bounds={bounds} selected={selectedId === request.id} onSelect={() => onSelect(request.id)}/>) }
      {!requests.length && <EmptyState filtered={Boolean(total)}/>} 
    </div>
    <div className="flex items-center gap-4 border-t border-slate-200/80 bg-slate-50/70 px-3 py-2.5 text-xs text-slate-500 dark:border-white/8 dark:bg-white/[0.025]"><span><b className="text-slate-700 dark:text-slate-200">{requests.length}</b> de {total} solicitudes</span><span className="ml-auto">Selecciona una fila para inspeccionar <ChevronRight className="inline" size={13}/></span></div>
  </>;
}

function RequestRow({ request, bounds, selected, onSelect }: {
  request: NetworkRequest;
  bounds: ReturnType<typeof captureBounds>;
  selected: boolean;
  onSelect: () => void;
}) {
  const parsed = safeUrl(request.url);
  const category = requestCategory(request.type);
  const position = waterfallPosition(request, bounds);
  const bodyAvailable = request.responseBody?.state === 'available';
  return <button className={`group grid w-full min-w-[1040px] grid-cols-[40px_minmax(280px,1fr)_68px_68px_80px_76px_76px_180px_22px] items-center border-b border-slate-100 px-3 py-2 text-left text-xs transition dark:border-white/5 ${selected ? 'bg-brand-50/90 dark:bg-brand-950/35' : 'hover:bg-slate-50 dark:hover:bg-white/[0.035]'}`} onClick={onSelect}>
    <span className="grid size-8 place-items-center rounded-lg border border-slate-200 bg-slate-50 text-slate-400 dark:border-white/10 dark:bg-white/5">{requestIcon(category)}</span>
    <span className="min-w-0"><b className="block truncate font-mono text-[11px] text-slate-800 dark:text-slate-100" title={request.url}>{decodeName(parsed.pathname)}</b><small className="mt-0.5 block truncate text-[10px] text-slate-400">{parsed.host}{parsed.search}</small></span>
    <span><span className="rounded bg-slate-100 px-1.5 py-1 font-mono text-[10px] font-bold text-slate-600 dark:bg-white/8 dark:text-slate-300">{request.method}</span></span>
    <span><span className={`rounded px-1.5 py-1 font-mono text-[10px] font-bold ${statusStyle(request)}`}>{request.state === 'error' ? 'ERR' : request.status ?? '…'}</span></span>
    <span className="truncate text-[11px] text-slate-500">{typeLabel(request.type)}</span>
    <span className="text-[11px] text-slate-500">{formatBytes(request.resourceSize ?? request.encodedDataLength)}</span>
    <span className="text-[11px] text-slate-500">{request.duration === undefined ? 'Pendiente' : formatDuration(request.duration)}</span>
    <span className="relative mr-3 h-5 overflow-hidden rounded bg-slate-100 dark:bg-white/5"><span className={`absolute top-1/2 h-1.5 -translate-y-1/2 rounded-full ${request.state === 'pending' ? 'animate-pulse bg-sky-400' : request.state === 'error' || (request.status ?? 0) >= 400 ? 'bg-red-400' : request.fromCache ? 'bg-violet-400' : 'bg-brand-500'}`} style={{ left: `${position.left}%`, width: `${position.width}%` }}/></span>
    <span className={bodyAvailable ? 'text-emerald-500' : 'text-slate-300 dark:text-slate-600'}>{bodyAvailable ? <FileJson2 size={15}/> : <ChevronRight className="transition group-hover:translate-x-0.5" size={15}/>}</span>
  </button>;
}

function requestIcon(category: NetworkCategory) {
  if (category === 'fetch') return <Braces size={15}/>;
  if (category === 'document') return <FileText size={15}/>;
  if (category === 'js') return <FileCode2 size={15}/>;
  if (category === 'css') return <Paintbrush size={15}/>;
  if (category === 'image') return <ImageIcon size={15}/>;
  if (category === 'font') return <Type size={15}/>;
  if (category === 'media') return <Video size={15}/>;
  if (category === 'websocket') return <Wifi size={15}/>;
  return <File size={15}/>;
}

function EmptyState({ filtered }: { filtered: boolean }) {
  return <div className="grid min-h-72 place-items-center p-6 text-center"><div><span className="mx-auto mb-4 grid size-14 place-items-center rounded-2xl bg-slate-100 text-slate-400 dark:bg-white/5"><RadioTower size={27}/></span><p className="font-bold">{filtered ? 'No hay coincidencias' : 'Esperando actividad de red'}</p><p className="mt-1 text-sm text-slate-500">{filtered ? 'Prueba otra consulta o filtro.' : 'Recarga la pestaña para registrar solicitudes.'}</p></div></div>;
}
