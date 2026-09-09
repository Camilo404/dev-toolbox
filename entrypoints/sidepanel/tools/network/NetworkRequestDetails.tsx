import { Activity, CircleAlert, Download, FileJson2, Info, ShieldAlert, X } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { formatBytes } from '@/shared/format';
import { useDialogFocus } from '@/shared/hooks';
import { useLocalized } from '@/shared/i18n';
import { generateRequestCode, type CodeLanguage } from '@/shared/network/codegen';
import { REDACTED_VALUE, isSensitiveHeader, validateSingleRequest } from '@/shared/network/export';
import { isPlaceholderBody, parsePlaceholderBytes } from '@/shared/network/requestBody';
import type { NetworkHeader, NetworkRequest, NetworkResponseBody } from '@/shared/types';
import { CodeBlock, JsonCode } from './CodeBlock';
import { CopyTextButton } from './CopyTextButton';
import { DownloadImageError, downloadBase64Image, downloadRequestSnapshot, downloadSingleRequestHar } from './download';
import { formatDuration, isJsonMime, isRenderableImageMime, isSvgMime, safeUrl, statusStyle, typeLabel } from './presentation';

export type DetailTab = 'overview' | 'headers' | 'payload' | 'response' | 'code' | 'export';

const TABS: { id: DetailTab; labelEs: string; labelEn: string }[] = [
  { id: 'overview', labelEs: 'Resumen', labelEn: 'Overview' },
  { id: 'headers', labelEs: 'Cabeceras', labelEn: 'Headers' },
  { id: 'payload', labelEs: 'Payload', labelEn: 'Payload' },
  { id: 'response', labelEs: 'Response', labelEn: 'Response' },
  { id: 'code', labelEs: 'Código', labelEn: 'Code' },
  { id: 'export', labelEs: 'Exportar', labelEn: 'Export' },
];

export function useEscapeToClose(onClose: () => void) {
  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent) => { if (event.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);
}

export function localizeBackgroundReason(reason: string | undefined, l: (es: string, en: string) => string): string {
  if (!reason) return '';
  const map: Record<string, [string, string]> = {
    'background-unavailable': ['El proceso de fondo no está conectado.', 'The background process is not connected.'],
    'network-timeout': ['La operación agotó el tiempo de espera.', 'The operation timed out.'],
    'debugger-busy': ['El depurador está ocupado en otra pestaña.', 'The debugger is busy in another tab.'],
    'cdp-attach-failed': ['No se pudo adjuntar la captura avanzada.', 'Could not attach advanced capture.'],
    'cdp-detached': ['La captura avanzada se desconectó.', 'Advanced capture was detached.'],
    'cdp-unavailable': ['La captura avanzada no está disponible.', 'Advanced capture is unavailable.'],
    'protected-page': ['Esta página está protegida y no se puede capturar.', 'This page is protected and cannot be captured.'],
    'unsupported-url': ['URL no soportada para captura.', 'Unsupported URL for capture.'],
    'body-unavailable': ['El cuerpo no está disponible.', 'The body is unavailable.'],
    'body-too-large': ['El cuerpo supera el límite.', 'The body exceeds the limit.'],
  };
  const found = map[reason];
  if (found) return l(found[0], found[1]);
  return reason;
}

export function BinaryBodyNotice({ request }: { request: NetworkRequest }) {
  const l = useLocalized();
  const bytes = request.requestBodyPlaceholderBytes ?? (request.requestBody ? parsePlaceholderBytes(request.requestBody) : undefined);
  return <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs leading-5 text-amber-800 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200">
    <p className="font-bold">{l('Cuerpo binario omitido', 'Binary body omitted')}</p>
    <p className="mt-1">{bytes !== undefined ? l(`Tamaño aproximado: ${bytes} bytes. No se incluye en cURL/HAR.`, `Estimated size: ${bytes} bytes. Not included in cURL/HAR.`) : l('No se incluye en cURL/HAR.', 'Not included in cURL/HAR.')}</p>
  </div>;
}

export function NetworkRequestDetails({ request, tab, onTab, onClose, getBody }: {
  request: NetworkRequest;
  tab: DetailTab;
  onTab: (tab: DetailTab) => void;
  onClose: () => void;
  getBody: (requestId: string) => Promise<NetworkResponseBody>;
}) {
  const l = useLocalized();
  const dialogRef = useRef<HTMLElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  useEscapeToClose(onClose);
  // El foco entra en el botón de cerrar (y vuelve a él al cambiar de solicitud)
  // y regresa a la fila de la tabla al cerrar el panel.
  useDialogFocus(dialogRef, {
    initialFocus: closeRef,
    refocusKey: request.id,
    restore: useCallback(() => {
      document.getElementById(`network-row-${request.id}`)?.focus();
    }, [request.id]),
  });

  const onTabsKeyDown = useCallback((event: KeyboardEvent) => {
    if (!['ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const ids = TABS.map((item) => item.id);
    let index = ids.indexOf(tab);
    if (event.key === 'ArrowRight') index = (index + 1) % ids.length;
    if (event.key === 'ArrowLeft') index = (index - 1 + ids.length) % ids.length;
    if (event.key === 'Home') index = 0;
    if (event.key === 'End') index = ids.length - 1;
    onTab(ids[index]!);
  }, [onTab, tab]);

  const curlWasRedacted = request.requestHeaders.some((header) => isSensitiveHeader(header.name));

  return <div className="fixed inset-0 z-40 flex justify-end bg-slate-950/50" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <section ref={dialogRef} role="dialog" aria-modal="true" aria-label={l('Detalle de solicitud', 'Request details')} className="flex h-full w-full max-w-2xl flex-col border-l border-slate-200 bg-white shadow-xl dark:border-slate-800 dark:bg-slate-900">
      <header className="border-b border-slate-200 p-4 dark:border-white/10"><div className="flex items-start gap-3"><div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2"><span className="rounded bg-slate-100 px-1.5 py-1 font-mono text-[10px] font-bold text-slate-600 dark:bg-white/8 dark:text-slate-300">{request.method}</span><span className={`rounded px-1.5 py-1 font-mono text-[10px] font-bold ${statusStyle(request)}`}>{request.state === 'error' ? 'ERR' : request.status ?? request.state}</span><span className="text-xs text-slate-400">{typeLabel(request.type)}</span>{curlWasRedacted && <span className="rounded bg-amber-100 px-1.5 py-1 text-[10px] font-bold text-amber-800 dark:bg-amber-500/15 dark:text-amber-300">{l('sin auth', 'no auth')}</span>}</div><h2 className="mt-2 break-all font-mono text-sm font-bold leading-6 text-slate-800 dark:text-slate-100">{request.url}</h2></div><CopyTextButton value={generateRequestCode(request, 'curl')} compact label="cURL" /><button ref={closeRef} className="icon-btn" onClick={onClose} aria-label={l('Cerrar detalle', 'Close details')}><X size={18} /></button></div>
        {curlWasRedacted && <p className="mt-2 text-[11px] text-amber-700 dark:text-amber-300" title={l('Copia cURL sin headers sensibles (Authorization, Cookie… omitidos)', 'Copies cURL without sensitive headers (Authorization, Cookie… omitted)')}>{l('El cURL copiado omite headers sensibles.', 'The copied cURL omits sensitive headers.')}</p>}
      </header>
      <nav role="tablist" aria-label={l('Secciones del detalle', 'Detail sections')} onKeyDown={onTabsKeyDown} className="flex overflow-x-auto border-b border-slate-200 px-3 dark:border-white/10">{TABS.map((item) => <button key={item.id} role="tab" aria-selected={tab === item.id} tabIndex={tab === item.id ? 0 : -1} className={`shrink-0 border-b-2 px-3 py-3 text-xs font-bold transition ${tab === item.id ? 'border-brand-600 text-brand-600' : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'}`} onClick={() => onTab(item.id)}>{l(item.labelEs, item.labelEn)}</button>)}</nav>
      <div className="min-h-0 flex-1 overflow-y-auto p-4" role="tabpanel">
        {tab === 'overview' && <Overview request={request} />}
        {tab === 'headers' && <div className="space-y-5"><Headers title={l('Cabeceras de solicitud', 'Request headers')} values={request.requestHeaders} /><Headers title={l('Cabeceras de respuesta', 'Response headers')} values={request.responseHeaders} /></div>}
        {tab === 'payload' && <Payload request={request} />}
        {tab === 'response' && <ResponseViewer request={request} getBody={getBody} />}
        {tab === 'code' && <CodeGenerator request={request} />}
        {tab === 'export' && <RequestExport request={request} getBody={getBody} />}
      </div>
    </section>
  </div>;
}

function Overview({ request }: { request: NetworkRequest }) {
  const l = useLocalized();
  const values: [string, string][] = [
    ['URL', request.url],
    [l('Método', 'Method'), request.method],
    [l('Estado', 'Status'), request.error || `${request.status ?? l('Pendiente', 'Pending')} ${request.statusText ?? ''}`],
    [l('Tipo', 'Type'), typeLabel(request.type)],
    [l('Duración', 'Duration'), request.duration === undefined ? l('Pendiente', 'Pending') : formatDuration(request.duration)],
    [l('Transferido', 'Transferred'), formatBytes(request.resourceSize ?? request.encodedDataLength)],
    [l('Protocolo', 'Protocol'), request.protocol || l('No disponible', 'Unavailable')],
    [l('Caché', 'Cache'), request.fromCache ? l('Sí', 'Yes') : 'No'],
    [l('IP remota', 'Remote IP'), request.ip || l('No disponible', 'Unavailable')],
    [l('Iniciador', 'Initiator'), request.initiator || l('No disponible', 'Unavailable')],
  ];
  const timings = request.timings;
  const segmentTitle = timings ? Object.entries(timings).filter(([, value]) => typeof value === 'number' && (value as number) > 0).map(([key, value]) => `${key} ${value}ms`).join(', ') : '';
  return <div className="space-y-3">
    <dl className="grid gap-2 sm:grid-cols-2">{values.map(([name, value]) => <div className={`rounded-xl border border-slate-100 bg-slate-50/70 p-3 dark:border-white/5 dark:bg-white/[0.025] ${name === 'URL' || name === l('Iniciador', 'Initiator') ? 'sm:col-span-2' : ''}`} key={name}><dt className="text-[10px] font-bold uppercase tracking-wide text-slate-400">{name}</dt><dd className="mt-1 break-all font-mono text-xs text-slate-700 dark:text-slate-200">{value}</dd></div>)}</dl>
    {timings && <section aria-label={l('Desglose de tiempos', 'Timing breakdown')}><h3 className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-400">{l('Tiempos', 'Timings')}</h3><div className="flex h-4 overflow-hidden rounded bg-slate-100 dark:bg-white/5" title={segmentTitle}>{(['blocked', 'dns', 'connect', 'ssl', 'send', 'wait', 'receive'] as const).map((key) => {
      const duration = timings[key] ?? 0;
      if (!duration || duration <= 0) return null;
      const total = (['blocked', 'dns', 'connect', 'ssl', 'send', 'wait', 'receive'] as const).reduce((sum, item) => sum + (timings[item] ?? 0), 0) || 1;
      return <span key={key} title={`${key} ${duration}ms`} className={key === 'wait' ? 'bg-brand-500' : key === 'receive' ? 'bg-emerald-400' : key === 'send' ? 'bg-sky-400' : 'bg-slate-300'} style={{ width: `${(duration / total) * 100}%` }} />;
    })}</div><p className="mt-1 text-[11px] text-slate-500">{segmentTitle}</p></section>}
  </div>;
}

function Headers({ title, values }: { title: string; values: NetworkHeader[] }) {
  const l = useLocalized();
  const [mask, setMask] = useState(true);
  const [revealed, setRevealed] = useState<Set<number>>(new Set());
  const toggleReveal = (index: number) => {
    setRevealed((current) => {
      const next = new Set(current);
      if (next.has(index)) next.delete(index);
      else next.add(index);
      return next;
    });
  };
  return <section><div className="mb-2 flex items-center justify-between gap-2"><h3 className="text-xs font-bold uppercase tracking-wide text-slate-400">{title} <span className="font-mono">({values.length})</span></h3><label className="flex items-center gap-1.5 text-[11px] text-slate-500"><input type="checkbox" checked={mask} onChange={(event) => setMask(event.target.checked)} />{l('Ocultar sensibles', 'Mask sensitive')}</label></div>{values.length ? <dl className="overflow-hidden rounded-xl border border-slate-200 dark:border-white/10">{values.map((header, index) => {
    const sensitive = isSensitiveHeader(header.name);
    const masked = mask && sensitive && !revealed.has(index);
    return <div className="grid grid-cols-[minmax(120px,35%)_1fr_auto] items-center gap-2 border-b border-slate-100 p-2.5 text-xs last:border-0 dark:border-white/5" key={`${header.name}-${index}`}><dt className="break-all font-mono font-bold text-slate-700 dark:text-slate-200">{header.name}</dt><dd className="break-all font-mono text-slate-500 dark:text-slate-400">{masked ? '••••' : header.value}</dd>{sensitive ? <button className="shrink-0 rounded px-1.5 py-1 text-[10px] font-bold text-slate-400 hover:bg-slate-100 dark:hover:bg-white/10" onClick={() => toggleReveal(index)} aria-label={revealed.has(index) ? l('Ocultar valor', 'Hide value') : l('Mostrar valor', 'Show value')}>{revealed.has(index) ? l('Ocultar', 'Hide') : l('Ver', 'Show')}</button> : <span />}</div>;
  })}</dl> : <EmptyText>{l('No disponibles.', 'Unavailable.')}</EmptyText>}</section>;
}

function Payload({ request }: { request: NetworkRequest }) {
  const l = useLocalized();
  const parsed = safeUrl(request.url);
  const query = [...parsed.searchParams].map(([name, value]) => ({ name, value }));
  const isBinary = Boolean(request.hasBinaryRequestBody) || (request.requestBody ? isPlaceholderBody(request.requestBody) : false);
  return <div className="space-y-5"><section><h3 className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-400">Query string</h3>{query.length ? <Headers title={l('Parámetros', 'Parameters')} values={query} /> : <EmptyText>{l('Sin parámetros.', 'No parameters.')}</EmptyText>}</section><section><div className="mb-2 flex items-center justify-between"><h3 className="text-xs font-bold uppercase tracking-wide text-slate-400">{l('Cuerpo de solicitud', 'Request body')}</h3>{request.requestBody && !isBinary && <CopyTextButton value={request.requestBody} compact />}</div>{isBinary ? <BinaryBodyNotice request={request} /> : <CodeBlock value={request.requestBody || l('No disponible o vacío.', 'Unavailable or empty.')} />}</section></div>;
}

function ResponseViewer({ request, getBody }: { request: NetworkRequest; getBody: (requestId: string) => Promise<NetworkResponseBody> }) {
  const l = useLocalized();
  const [body, setBody] = useState<NetworkResponseBody>();
  const [loading, setLoading] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [imageError, setImageError] = useState('');
  useEffect(() => {
    let cancelled = false;
    setBody(undefined);
    setImageError('');
    if (request.responseBody?.state !== 'available') return;
    setLoading(true);
    const timer = window.setTimeout(() => { if (!cancelled) setLoading(false); }, 10_000);
    void getBody(request.id).then((result) => { if (!cancelled) setBody(result); }).catch(() => {
      if (!cancelled) setBody({ state: 'unavailable', reason: l('No fue posible recuperar el cuerpo desde la memoria temporal.', 'Could not retrieve the body from temporary memory.') });
    }).finally(() => { if (!cancelled) { setLoading(false); window.clearTimeout(timer); } });
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [getBody, request.id, request.responseBody?.state, attempt, l]);
  const metadata = body ?? request.responseBody;
  if (!metadata || metadata.state === 'not-requested') return <Notice icon={<Info size={16} />} title={l('Body no capturado', 'Body not captured')} description={l('Solo se pueden leer responses ocurridas mientras la captura avanzada está activa.', 'Only responses that occurred while advanced capture is active can be read.')} />;
  if (metadata.state === 'loading' || loading) return <Notice icon={<Activity className="animate-pulse motion-reduce:animate-none" size={16} />} title={l('Recuperando response', 'Loading response')} description={l('Leyendo el cuerpo desde la memoria temporal.', 'Reading the body from temporary memory.')} />;
  if (metadata.state !== 'available' || body?.text === undefined) return <div className="space-y-3"><Notice icon={<CircleAlert size={16} />} title={l('Body no disponible', 'Body unavailable')} description={localizeBackgroundReason(metadata.reason, l) || metadata.reason || l('El cuerpo de esta respuesta no está disponible.', 'This response body is unavailable.')} /><button className="btn-secondary" onClick={() => setAttempt((value) => value + 1)}>{l('Reintentar', 'Retry')}</button></div>;
  const image = metadata.base64Encoded && isRenderableImageMime(metadata.mimeType);
  const svgText = !metadata.base64Encoded && isSvgMime(metadata.mimeType);
  const json = !metadata.base64Encoded && isJsonMime(metadata.mimeType);
  return <section className="space-y-3"><div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-slate-50/70 p-2.5 text-xs text-slate-500 dark:border-white/10 dark:bg-white/[0.025]"><span className="inline-flex items-center gap-1 rounded-md bg-slate-200 px-2 py-1 font-mono font-semibold dark:bg-white/10">{json && <FileJson2 size={13} />} {image ? 'Imagen' : metadata.base64Encoded ? 'Base64' : json ? 'JSON' : metadata.mimeType || l('Texto', 'Text')}</span><span>{formatBytes(metadata.originalSize)}</span><span className="ml-auto"><CopyTextButton value={body.text} compact label={metadata.base64Encoded ? 'Base64' : undefined} /></span></div>{imageError && <p role="alert" className="rounded-xl border border-red-200 bg-red-50/70 p-3 text-xs text-red-700">{imageError}</p>}{image ? <ImageResponse body={body.text} mimeType={metadata.mimeType} url={request.url} onError={(message) => setImageError(message)} /> : svgText ? <SvgResponse body={body.text} mimeType={metadata.mimeType} url={request.url} /> : json ? <JsonCode value={body.text} /> : <CodeBlock value={body.text} />}</section>;
}

function CodeGenerator({ request }: { request: NetworkRequest }) {
  const l = useLocalized();
  const [language, setLanguage] = useState<CodeLanguage>('curl');
  const [includeSensitive, setIncludeSensitive] = useState(false);
  const code = useMemo(() => generateRequestCode(request, language, includeSensitive), [includeSensitive, language, request]);
  const languages: { id: CodeLanguage; label: string }[] = [
    { id: 'curl', label: 'cURL' }, { id: 'powershell', label: 'PowerShell' }, { id: 'fetch', label: 'Fetch' }, { id: 'axios', label: 'Axios' }, { id: 'python', label: 'Python' },
  ];
  return <div className="space-y-3"><div className="flex flex-wrap items-center gap-2"><div className="segmented" role="group" aria-label={l('Lenguaje de código', 'Code language')}>{languages.map((item) => <button className={`segmented-btn ${language === item.id ? 'segmented-btn-active' : ''}`} key={item.id} aria-pressed={language === item.id} onClick={() => setLanguage(item.id)}>{item.label}</button>)}</div><label className="ml-auto flex items-center gap-2 text-xs text-slate-500"><input type="checkbox" checked={includeSensitive} onChange={(event) => setIncludeSensitive(event.target.checked)} />{l('Incluir headers sensibles', 'Include sensitive headers')}</label><CopyTextButton value={code} label={l('Copiar código', 'Copy code')} /></div>{!includeSensitive && <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200"><ShieldAlert className="shrink-0" size={15} />{l(`Authorization, Cookie, Proxy-Authorization y X-API-Key se omiten por defecto (${REDACTED_VALUE}).`, `Authorization, Cookie, Proxy-Authorization and X-API-Key are omitted by default (${REDACTED_VALUE}).`)}</div>}<CodeBlock value={code} label={l('Código generado', 'Generated code')} /></div>;
}

function RequestExport({ request, getBody }: { request: NetworkRequest; getBody: (requestId: string) => Promise<NetworkResponseBody> }) {
  const l = useLocalized();
  const [includeSensitive, setIncludeSensitive] = useState(false);
  const [includeBody, setIncludeBody] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [confirming, setConfirming] = useState<'snapshot' | 'har' | null>(null);
  const validationErrors = useMemo(() => validateSingleRequest(request), [request]);
  const canIncludeBody = request.responseBody?.state === 'available';
  const exportable = validationErrors.length === 0;

  const resolveBody = async (): Promise<NetworkResponseBody | undefined> => {
    if (!includeBody || !canIncludeBody) return undefined;
    const body = await getBody(request.id);
    if (body.state !== 'available' || body.text === undefined) {
      throw new Error(localizeBackgroundReason(body.reason, l) || body.reason || l('El cuerpo de esta respuesta no está disponible.', 'This response body is unavailable.'));
    }
    return body;
  };

  const runExport = async (kind: 'snapshot' | 'har') => {
    if (!exportable || busy) return;
    if ((includeSensitive || includeBody) && confirming !== kind) { setConfirming(kind); return; }
    setConfirming(null);
    setBusy(true);
    setError('');
    try {
      const responseBody = await resolveBody();
      if (kind === 'snapshot') downloadRequestSnapshot(request, { includeSensitive, responseBody, title: request.url });
      else downloadSingleRequestHar(request, { includeSensitive, responseBody, title: request.url });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : l('No fue posible exportar la petición.', 'Could not export the request.'));
    } finally {
      setBusy(false);
    }
  };

  return <div className="space-y-3">
    <div className="flex items-start gap-2 rounded-xl border border-blue-200 bg-blue-50/70 p-3 text-xs leading-5 text-blue-800 dark:border-blue-500/20 dark:bg-blue-950/20 dark:text-blue-200"><Info className="mt-0.5 shrink-0" size={14} /><p>{l('Exportación local: genera un archivo en tu equipo sin enviar datos a ningún servidor y sin permisos nuevos. Los secretos se redactan por defecto.', 'Local export: creates a file on your device without sending data anywhere and without new permissions. Secrets are redacted by default.')}</p></div>
    {!includeSensitive && <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200"><ShieldAlert className="shrink-0" size={15} />{l(`Authorization, Cookie, Proxy-Authorization y X-API-Key se guardan como ${REDACTED_VALUE} salvo opt-in explícito.`, `Authorization, Cookie, Proxy-Authorization and X-API-Key are saved as ${REDACTED_VALUE} unless you opt in.`)}</div>}
    {!exportable && <div role="alert" className="rounded-xl border border-red-200 bg-red-50/70 p-3 text-xs leading-5 text-red-800 dark:border-red-500/20 dark:bg-red-500/10 dark:text-red-200"><p className="font-bold">{l('Esta petición no se puede exportar:', 'This request cannot be exported:')}</p><ul className="mt-1 list-disc pl-5">{validationErrors.map((message) => <li key={message}>{message}</li>)}</ul></div>}
    <div className="flex flex-col gap-2 rounded-xl border border-slate-200 p-3 text-xs text-slate-600 dark:border-white/10 dark:text-slate-300">
      <label className="flex items-center gap-2"><input type="checkbox" checked={includeSensitive} onChange={(event) => setIncludeSensitive(event.target.checked)} disabled={!exportable} />{l('Incluir headers sensibles sin redactar', 'Include sensitive headers unredacted')}</label>
      <label className={`flex items-center gap-2 ${canIncludeBody ? '' : 'opacity-50'}`} title={canIncludeBody ? l('Incluir el cuerpo disponible en la exportación', 'Include the available body in the export') : l('Solo disponible cuando el body fue capturado en memoria', 'Only available when the body was captured in memory')}><input type="checkbox" checked={includeBody} onChange={(event) => setIncludeBody(event.target.checked)} disabled={!exportable || !canIncludeBody} />{l('Incluir cuerpo de respuesta', 'Include response body')} {canIncludeBody && request.responseBody?.capturedSize !== undefined ? `(${formatBytes(request.responseBody.capturedSize)})` : canIncludeBody ? '' : l('(no capturado)', '(not captured)')}</label>
    </div>
    {confirming && <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200"><p>{l('La exportación incluirá datos potencialmente sensibles. Es un archivo local y no se envía a ningún servidor. ¿Deseas continuar?', 'The export will include potentially sensitive data. It is a local file and is not sent anywhere. Continue?')}</p><div className="mt-2 flex gap-2"><button className="btn-secondary" onClick={() => void runExport(confirming)}>{l('Continuar', 'Continue')}</button><button className="btn-secondary" onClick={() => setConfirming(null)}>{l('Cancelar', 'Cancel')}</button></div></div>}
    {error && <p role="alert" className="rounded-xl border border-red-200 bg-red-50/70 p-3 text-xs text-red-700 dark:border-red-500/20 dark:bg-red-500/10 dark:text-red-300">{error}</p>}
    <div className="flex flex-wrap gap-2">
      <button className="btn-secondary" onClick={() => void runExport('snapshot')} disabled={!exportable || busy}><FileJson2 size={15} />{busy ? l('Exportando…', 'Exporting…') : 'Snapshot JSON'}</button>
      <button className="btn-secondary" onClick={() => void runExport('har')} disabled={!exportable || busy}><Download size={15} />{busy ? l('Exportando…', 'Exporting…') : l('HAR individual', 'Single HAR')}</button>
    </div>
  </div>;
}

function SvgResponse({ body, mimeType = 'image/svg+xml', url }: { body: string; mimeType?: string; url: string }) {
  const l = useLocalized();
  const dataUrl = useMemo(() => {
    try { return `data:${mimeType};utf8,${encodeURIComponent(body)}`; }
    catch { return ''; }
  }, [body, mimeType]);
  return <div className="overflow-hidden rounded-2xl border border-slate-200 dark:border-white/10"><div className="grid max-h-[55vh] min-h-52 place-items-center overflow-auto p-5">{dataUrl ? <img className="max-h-[50vh] max-w-full rounded-lg object-contain" src={dataUrl} alt={l('Vista previa de la respuesta', 'Response preview')} /> : <EmptyText>{l('No se pudo previsualizar el SVG.', 'Could not preview the SVG.')}</EmptyText>}</div><div className="flex items-center justify-between border-t border-slate-200 p-2.5 dark:border-white/10"><span className="font-mono text-xs text-slate-500">{mimeType}</span><span className="max-w-[50%] truncate font-mono text-xs text-slate-400" title={url}>{url}</span></div></div>;
}

function ImageResponse({ body, mimeType = 'image/png', url, onError }: { body: string; mimeType?: string; url: string; onError?: (message: string) => void }) {
  const l = useLocalized();
  const download = () => {
    try { downloadBase64Image(body, mimeType, url); }
    catch (reason) {
      const message = reason instanceof DownloadImageError
        ? l('La imagen no es base64 válida.', 'The image is not valid base64.')
        : l('No fue posible descargar la imagen.', 'Could not download the image.');
      onError?.(message);
    }
  };
  return <div className="overflow-hidden rounded-2xl border border-slate-200 dark:border-white/10"><div className="grid max-h-[55vh] min-h-52 place-items-center overflow-auto p-5"><img className="max-h-[50vh] max-w-full rounded-lg object-contain" src={`data:${mimeType};base64,${body}`} alt={l('Vista previa de la respuesta', 'Response preview')} /></div><div className="flex items-center justify-between border-t border-slate-200 p-2.5 dark:border-white/10"><span className="font-mono text-xs text-slate-500">{mimeType}</span><button className="btn-secondary py-1.5 text-xs" onClick={download}><Download size={14} />{l('Descargar', 'Download')}</button></div></div>;
}

function Notice({ icon, title, description }: { icon: ReactNode; title: string; description: string }) { return <div className="rounded-2xl border border-dashed border-slate-300 p-5 text-sm dark:border-slate-700"><div className="flex gap-3"><span className="mt-0.5 text-slate-400">{icon}</span><div><p className="font-bold">{title}</p><p className="mt-1 leading-6 text-slate-500">{description}</p></div></div></div>; }
function EmptyText({ children }: { children: ReactNode }) { return <p className="rounded-xl border border-dashed border-slate-200 p-4 text-sm text-slate-400 dark:border-white/10">{children}</p>; }
