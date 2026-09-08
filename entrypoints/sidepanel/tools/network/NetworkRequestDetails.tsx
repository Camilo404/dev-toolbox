import { Activity, CircleAlert, Download, FileJson2, Info, ShieldAlert, X } from 'lucide-react';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { formatBytes } from '@/shared/format';
import { generateRequestCode, type CodeLanguage } from '@/shared/network/codegen';
import { validateSingleRequest } from '@/shared/network/export';
import type { NetworkHeader, NetworkRequest, NetworkResponseBody } from '@/shared/types';
import { CodeBlock, JsonCode } from './CodeBlock';
import { CopyTextButton } from './CopyTextButton';
import { downloadBase64Image, downloadRequestSnapshot, downloadSingleRequestHar } from './download';
import { formatDuration, isJsonMime, isRenderableImageMime, safeUrl, statusStyle, typeLabel } from './presentation';

export type DetailTab = 'overview' | 'headers' | 'payload' | 'response' | 'code' | 'export';

const TABS: { id: DetailTab; label: string }[] = [
  { id: 'overview', label: 'Resumen' }, { id: 'headers', label: 'Cabeceras' },
  { id: 'payload', label: 'Payload' }, { id: 'response', label: 'Response' },
  { id: 'code', label: 'Código' }, { id: 'export', label: 'Exportar' },
];

export function NetworkRequestDetails({ request, tab, onTab, onClose, getBody }: {
  request: NetworkRequest;
  tab: DetailTab;
  onTab: (tab: DetailTab) => void;
  onClose: () => void;
  getBody: (requestId: string) => Promise<NetworkResponseBody>;
}) {
  return <div className="fixed inset-0 z-40 flex justify-end bg-slate-950/50 lg:left-60" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <section role="dialog" aria-modal="true" aria-label="Detalle de solicitud" className="flex h-full w-full max-w-2xl flex-col border-l border-slate-200 bg-white shadow-xl dark:border-slate-800 dark:bg-slate-900">
      <header className="border-b border-slate-200 p-4 dark:border-white/10"><div className="flex items-start gap-3"><div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2"><span className="rounded bg-slate-100 px-1.5 py-1 font-mono text-[10px] font-bold text-slate-600 dark:bg-white/8 dark:text-slate-300">{request.method}</span><span className={`rounded px-1.5 py-1 font-mono text-[10px] font-bold ${statusStyle(request)}`}>{request.state === 'error' ? 'ERR' : request.status ?? request.state}</span><span className="text-xs text-slate-400">{typeLabel(request.type)}</span></div><h2 className="mt-2 break-all font-mono text-sm font-bold leading-6 text-slate-800 dark:text-slate-100">{request.url}</h2></div><CopyTextButton value={generateRequestCode(request, 'curl')} compact label="Copiar cURL"/><button className="icon-btn" onClick={onClose} aria-label="Cerrar detalle"><X size={18}/></button></div></header>
      <nav className="flex overflow-x-auto border-b border-slate-200 px-3 dark:border-white/10">{TABS.map((item) => <button key={item.id} className={`shrink-0 border-b-2 px-3 py-3 text-xs font-bold transition ${tab === item.id ? 'border-brand-600 text-brand-600' : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'}`} onClick={() => onTab(item.id)}>{item.label}</button>)}</nav>
      <div className="min-h-0 flex-1 overflow-y-auto p-4">
        {tab === 'overview' && <Overview request={request}/>} 
        {tab === 'headers' && <div className="space-y-5"><Headers title="Cabeceras de solicitud" values={request.requestHeaders}/><Headers title="Cabeceras de respuesta" values={request.responseHeaders}/></div>}
        {tab === 'payload' && <Payload request={request}/>} 
        {tab === 'response' && <ResponseViewer request={request} getBody={getBody}/>} 
        {tab === 'code' && <CodeGenerator request={request}/>} 
        {tab === 'export' && <RequestExport request={request} getBody={getBody}/>}
      </div>
    </section>
  </div>;
}

function Overview({ request }: { request: NetworkRequest }) {
  const values = [
    ['URL', request.url], ['Método', request.method], ['Estado', request.error || `${request.status ?? 'Pendiente'} ${request.statusText ?? ''}`],
    ['Tipo', typeLabel(request.type)], ['Duración', request.duration === undefined ? 'Pendiente' : formatDuration(request.duration)],
    ['Transferido', formatBytes(request.resourceSize ?? request.encodedDataLength)], ['Protocolo', request.protocol || 'No disponible'],
    ['Caché', request.fromCache ? 'Sí' : 'No'], ['IP remota', request.ip || 'No disponible'], ['Iniciador', request.initiator || 'No disponible'],
  ];
  return <dl className="grid gap-2 sm:grid-cols-2">{values.map(([name, value]) => <div className={`rounded-xl border border-slate-100 bg-slate-50/70 p-3 dark:border-white/5 dark:bg-white/[0.025] ${name === 'URL' || name === 'Iniciador' ? 'sm:col-span-2' : ''}`} key={name}><dt className="text-[10px] font-bold uppercase tracking-wide text-slate-400">{name}</dt><dd className="mt-1 break-all font-mono text-xs text-slate-700 dark:text-slate-200">{value}</dd></div>)}</dl>;
}

function Headers({ title, values }: { title: string; values: NetworkHeader[] }) {
  return <section><h3 className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-400">{title} <span className="font-mono">({values.length})</span></h3>{values.length ? <dl className="overflow-hidden rounded-xl border border-slate-200 dark:border-white/10">{values.map((header, index) => <div className="grid grid-cols-[minmax(120px,35%)_1fr] border-b border-slate-100 p-2.5 text-xs last:border-0 dark:border-white/5" key={`${header.name}-${index}`}><dt className="break-all font-mono font-bold text-slate-700 dark:text-slate-200">{header.name}</dt><dd className="break-all font-mono text-slate-500 dark:text-slate-400">{header.value}</dd></div>)}</dl> : <EmptyText>No disponibles.</EmptyText>}</section>;
}

function Payload({ request }: { request: NetworkRequest }) {
  const parsed = safeUrl(request.url);
  const query = [...parsed.searchParams].map(([name, value]) => ({ name, value }));
  return <div className="space-y-5"><section><h3 className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-400">Query string</h3>{query.length ? <Headers title="Parámetros" values={query}/> : <EmptyText>Sin parámetros.</EmptyText>}</section><section><div className="mb-2 flex items-center justify-between"><h3 className="text-xs font-bold uppercase tracking-wide text-slate-400">Cuerpo de solicitud</h3>{request.requestBody && <CopyTextButton value={request.requestBody} compact/>}</div><CodeBlock value={request.requestBody || 'No disponible o vacío.'}/></section></div>;
}

function ResponseViewer({ request, getBody }: { request: NetworkRequest; getBody: (requestId: string) => Promise<NetworkResponseBody> }) {
  const [body, setBody] = useState<NetworkResponseBody>();
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    let cancelled = false;
    setBody(undefined);
    if (request.responseBody?.state !== 'available') return;
    setLoading(true);
    void getBody(request.id).then((result) => { if (!cancelled) setBody(result); }).catch(() => {
      if (!cancelled) setBody({ state: 'unavailable', reason: 'No fue posible recuperar el cuerpo desde la memoria temporal.' });
    }).finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [getBody, request.id, request.responseBody?.state]);
  const metadata = body ?? request.responseBody;
  if (!metadata || metadata.state === 'not-requested') return <Notice icon={<Info size={16}/>} title="Body no capturado" description="Solo se pueden leer responses ocurridas mientras la captura avanzada está activa."/>;
  if (metadata.state === 'loading' || loading) return <Notice icon={<Activity className="animate-pulse" size={16}/>} title="Recuperando response" description="Leyendo el cuerpo desde la memoria temporal."/>;
  if (metadata.state !== 'available' || body?.text === undefined) return <Notice icon={<CircleAlert size={16}/>} title="Body no disponible" description={metadata.reason || 'El cuerpo de esta respuesta no está disponible.'}/>;
  const image = metadata.base64Encoded && isRenderableImageMime(metadata.mimeType);
  const json = !metadata.base64Encoded && isJsonMime(metadata.mimeType);
  return <section className="space-y-3"><div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-slate-50/70 p-2.5 text-xs text-slate-500 dark:border-white/10 dark:bg-white/[0.025]"><span className="inline-flex items-center gap-1 rounded-md bg-slate-200 px-2 py-1 font-mono font-semibold dark:bg-white/10">{json && <FileJson2 size={13}/>} {image ? 'Imagen' : metadata.base64Encoded ? 'Base64' : json ? 'JSON formateado' : metadata.mimeType || 'Texto'}</span><span>{formatBytes(metadata.originalSize)}</span><span className="ml-auto"><CopyTextButton value={body.text} compact label={metadata.base64Encoded ? 'Copiar Base64' : 'Copiar response'}/></span></div>{image ? <ImageResponse body={body.text} mimeType={metadata.mimeType} url={request.url}/> : json ? <JsonCode value={body.text}/> : <CodeBlock value={body.text}/>}</section>;
}

function CodeGenerator({ request }: { request: NetworkRequest }) {
  const [language, setLanguage] = useState<CodeLanguage>('curl');
  const [includeSensitive, setIncludeSensitive] = useState(false);
  const code = useMemo(() => generateRequestCode(request, language, includeSensitive), [includeSensitive, language, request]);
  return <div className="space-y-3"><div className="flex flex-wrap items-center gap-2"><div className="segmented">{(['curl', 'fetch', 'axios', 'python'] as CodeLanguage[]).map((item) => <button className={`segmented-btn ${language === item ? 'segmented-btn-active' : ''}`} key={item} onClick={() => setLanguage(item)}>{item === 'python' ? 'Python' : item === 'fetch' ? 'Fetch' : item === 'axios' ? 'Axios' : 'cURL'}</button>)}</div><label className="ml-auto flex items-center gap-2 text-xs text-slate-500"><input type="checkbox" checked={includeSensitive} onChange={(event) => setIncludeSensitive(event.target.checked)}/>Incluir headers sensibles</label><CopyTextButton value={code} label="Copiar código"/></div>{!includeSensitive && <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200"><ShieldAlert className="shrink-0" size={15}/>Authorization, Cookie, Proxy-Authorization y X-API-Key se omiten por defecto.</div>}<CodeBlock value={code}/></div>;
}

function RequestExport({ request, getBody }: { request: NetworkRequest; getBody: (requestId: string) => Promise<NetworkResponseBody> }) {
  const [includeSensitive, setIncludeSensitive] = useState(false);
  const [includeBody, setIncludeBody] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const validationErrors = useMemo(() => validateSingleRequest(request), [request]);
  const canIncludeBody = request.responseBody?.state === 'available';
  const exportable = validationErrors.length === 0;

  const resolveBody = async (): Promise<NetworkResponseBody | undefined> => {
    if (!includeBody || !canIncludeBody) return undefined;
    const body = await getBody(request.id);
    if (body.state !== 'available' || body.text === undefined) {
      throw new Error(body.reason || 'El cuerpo de esta respuesta no está disponible.');
    }
    return body;
  };

  const runExport = async (kind: 'snapshot' | 'har') => {
    if (!exportable || busy) return;
    if ((includeSensitive || includeBody) && !window.confirm('La exportación incluirá datos potencialmente sensibles. Es un archivo local y no se envía a ningún servidor. ¿Deseas continuar?')) return;
    setBusy(true);
    setError('');
    try {
      const responseBody = await resolveBody();
      if (kind === 'snapshot') downloadRequestSnapshot(request, { includeSensitive, responseBody, title: request.url });
      else downloadSingleRequestHar(request, { includeSensitive, responseBody, title: request.url });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'No fue posible exportar la petición.');
    } finally {
      setBusy(false);
    }
  };

  return <div className="space-y-3">
    <div className="flex items-start gap-2 rounded-xl border border-blue-200 bg-blue-50/70 p-3 text-xs leading-5 text-blue-800 dark:border-blue-500/20 dark:bg-blue-950/20 dark:text-blue-200"><Info className="mt-0.5 shrink-0" size={14}/><p>Exportación local: genera un archivo en tu equipo sin enviar datos a ningún servidor y sin permisos nuevos. Los secretos se redactan por defecto.</p></div>
    {!includeSensitive && <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200"><ShieldAlert className="shrink-0" size={15}/>Authorization, Cookie, Proxy-Authorization y X-API-Key se guardan como [redacted] salvo opt-in explícito.</div>}
    {!exportable && <div role="alert" className="rounded-xl border border-red-200 bg-red-50/70 p-3 text-xs leading-5 text-red-800 dark:border-red-500/20 dark:bg-red-500/10 dark:text-red-200"><p className="font-bold">Esta petición no se puede exportar:</p><ul className="mt-1 list-disc pl-5">{validationErrors.map((message) => <li key={message}>{message}</li>)}</ul></div>}
    <div className="flex flex-col gap-2 rounded-xl border border-slate-200 p-3 text-xs text-slate-600 dark:border-white/10 dark:text-slate-300">
      <label className="flex items-center gap-2"><input type="checkbox" checked={includeSensitive} onChange={(event) => setIncludeSensitive(event.target.checked)} disabled={!exportable}/>Incluir headers sensibles sin redactar</label>
      <label className={`flex items-center gap-2 ${canIncludeBody ? '' : 'opacity-50'}`} title={canIncludeBody ? 'Incluir el cuerpo disponible en la exportación' : 'Solo disponible cuando el body fue capturado en memoria'}><input type="checkbox" checked={includeBody} onChange={(event) => setIncludeBody(event.target.checked)} disabled={!exportable || !canIncludeBody}/>Incluir cuerpo de respuesta {canIncludeBody ? '' : '(no capturado)'}</label>
    </div>
    {error && <p role="alert" className="rounded-xl border border-red-200 bg-red-50/70 p-3 text-xs text-red-700 dark:border-red-500/20 dark:bg-red-500/10 dark:text-red-300">{error}</p>}
    <div className="flex flex-wrap gap-2">
      <button className="btn-secondary" onClick={() => void runExport('snapshot')} disabled={!exportable || busy}><FileJson2 size={15}/>{busy ? 'Exportando…' : 'Snapshot JSON'}</button>
      <button className="btn-secondary" onClick={() => void runExport('har')} disabled={!exportable || busy}><Download size={15}/>{busy ? 'Exportando…' : 'HAR individual'}</button>
    </div>
  </div>;
}

function ImageResponse({ body, mimeType = 'image/png', url }: { body: string; mimeType?: string; url: string }) {
  return <div className="overflow-hidden rounded-2xl border border-slate-200 dark:border-white/10"><div className="grid max-h-[55vh] min-h-52 place-items-center overflow-auto p-5"><img className="max-h-[50vh] max-w-full rounded-lg object-contain" src={`data:${mimeType};base64,${body}`} alt="Vista previa de la respuesta"/></div><div className="flex items-center justify-between border-t border-slate-200 p-2.5 dark:border-white/10"><span className="font-mono text-xs text-slate-500">{mimeType}</span><button className="btn-secondary py-1.5 text-xs" onClick={() => downloadBase64Image(body, mimeType, url)}><Download size={14}/>Descargar</button></div></div>;
}

function Notice({ icon, title, description }: { icon: ReactNode; title: string; description: string }) { return <div className="rounded-2xl border border-dashed border-slate-300 p-5 text-sm dark:border-slate-700"><div className="flex gap-3"><span className="mt-0.5 text-slate-400">{icon}</span><div><p className="font-bold">{title}</p><p className="mt-1 leading-6 text-slate-500">{description}</p></div></div></div>; }
function EmptyText({ children }: { children: ReactNode }) { return <p className="rounded-xl border border-dashed border-slate-200 p-4 text-sm text-slate-400 dark:border-white/10">{children}</p>; }
