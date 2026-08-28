import { Eraser, Link2, Plus, ShieldAlert, Trash2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { CopyButton, EmptyState, ErrorMessage, SectionHeader, Stat, ToolHeader } from '@/shared/ui';
import { useLocalized } from '@/shared/i18n';

const TRACKING_PARAM = /^(utm_|fbclid$|gclid$|dclid$|msclkid$|mc_|ref$)/i;
const safeDecode = (value: string) => { try { return decodeURIComponent(value); } catch { return value; } };

export function UrlTool({ initialInput = '' }: { initialInput?: string }) {
  const l = useLocalized();
  const [input, setInput] = useState(initialInput);
  const [notice, setNotice] = useState('');
  const parsed = useMemo(() => {
    if (!input.trim()) return { url: null, error: '' };
    try { return { url: new URL(/^[a-z][a-z\d+.-]*:\/\//i.test(input.trim()) ? input.trim() : `https://${input.trim()}`), error: '' }; }
    catch { return { url: null, error: l('La URL no tiene un formato válido.', 'The URL format is invalid.') }; }
  }, [input, l]);
  const commit = (url: URL, message = '') => { setInput(url.toString()); setNotice(message); };
  const updateParams = (mutate: (entries: [string, string][]) => [string, string][]) => {
    if (!parsed.url) return;
    const next = new URL(parsed.url);
    next.search = new URLSearchParams(mutate([...next.searchParams.entries()])).toString();
    commit(next);
  };
  const trackingCount = parsed.url ? [...parsed.url.searchParams.keys()].filter((key) => TRACKING_PARAM.test(key)).length : 0;
  const removeTracking = () => {
    if (!parsed.url) return;
    const next = new URL(parsed.url);
    [...next.searchParams.keys()].filter((key) => TRACKING_PARAM.test(key)).forEach((key) => next.searchParams.delete(key));
    commit(next, trackingCount ? l(`${trackingCount} parámetros de tracking eliminados.`, `${trackingCount} tracking parameters removed.`) : l('No se encontraron parámetros de tracking.', 'No tracking parameters were found.'));
  };

  return <>
    <ToolHeader title={l('Herramientas URL', 'URL Toolbox')} description={l('Analiza, modifica y limpia URLs sin realizar solicitudes de red.', 'Analyze, edit, and clean URLs without making network requests.')} />
    <div className="mb-2 flex items-center justify-between"><label className="text-sm font-semibold">URL</label><button className="icon-btn" disabled={!input} onClick={() => { setInput(''); setNotice(''); }} aria-label={l('Limpiar URL', 'Clear URL')}><Eraser size={16}/></button></div><textarea className="textarea min-h-24" value={input} onChange={(event) => { setInput(event.target.value); setNotice(''); }} spellCheck={false} placeholder="https://example.com/path?utm_source=…"/>
    {parsed.error && <div className="mt-3"><ErrorMessage message={parsed.error}/></div>}
    {parsed.url ? <div className="mt-5 space-y-4">
      {(parsed.url.username || parsed.url.password) && <div className="flex gap-2 rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200"><ShieldAlert className="shrink-0" size={17}/>{l('La URL contiene credenciales. Evita compartirla o guardarla sin limpiarlas.', 'The URL contains credentials. Avoid sharing or saving it before removing them.')}</div>}
      <div className="grid grid-cols-2 gap-2 lg:grid-cols-4"><Stat label={l('Protocolo', 'Protocol')} value={parsed.url.protocol}/><Stat label="Host" value={parsed.url.host}/><Stat label={l('Parámetros', 'Parameters')} value={parsed.url.searchParams.size}/><Stat label={l('Tracking', 'Tracking')} value={trackingCount}/></div>
      <div className="grid gap-4 xl:grid-cols-[0.8fr_1.2fr]"><section className="card space-y-4 p-4"><SectionHeader title={l('Componentes', 'Components')} description={l('Partes normalizadas por el parser del navegador.', 'Parts normalized by the browser parser.')}/>{[[l('Origen', 'Origin'), parsed.url.origin], [l('Ruta', 'Path'), safeDecode(parsed.url.pathname)], [l('Fragmento', 'Fragment'), parsed.url.hash ? safeDecode(parsed.url.hash.slice(1)) : '—']] .map(([label, value]) => <div key={label}><span className="text-xs text-slate-500">{label}</span><p className="break-all font-mono text-sm">{value}</p></div>)}<div className="flex flex-wrap gap-2 pt-1"><CopyButton value={parsed.url.toString()} label={l('Copiar URL', 'Copy URL')}/><button className="btn-secondary" disabled={!trackingCount} onClick={removeTracking}>{l('Quitar tracking', 'Remove tracking')}</button></div>{notice && <p role="status" className="text-xs text-emerald-600 dark:text-emerald-400">{notice}</p>}</section>
        <section className="card p-4"><SectionHeader title={l('Parámetros de consulta', 'Query parameters')} description={l('Conserva claves repetidas y actualiza la URL al instante.', 'Preserves repeated keys and updates the URL instantly.')} action={<button className="btn-secondary" onClick={() => updateParams((entries) => [...entries, ['key', 'value']])}><Plus size={15}/>{l('Añadir', 'Add')}</button>}/><div className="mt-4 space-y-2">{[...parsed.url.searchParams.entries()].map(([key, value], index) => <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] gap-2" key={`${key}-${index}`}><input className="field min-w-0 font-mono" aria-label={`${l('Clave', 'Key')} ${index + 1}`} value={key} onChange={(event) => updateParams((entries) => entries.map((entry, entryIndex) => entryIndex === index ? [event.target.value, value] : entry))}/><input className="field min-w-0 font-mono" aria-label={`${l('Valor', 'Value')} ${index + 1}`} value={value} onChange={(event) => updateParams((entries) => entries.map((entry, entryIndex) => entryIndex === index ? [key, event.target.value] : entry))}/><button className="icon-btn hover:text-red-600" aria-label={`${l('Eliminar', 'Delete')} ${key}`} onClick={() => updateParams((entries) => entries.filter((_, entryIndex) => entryIndex !== index))}><Trash2 size={16}/></button></div>)}{!parsed.url.searchParams.size && <EmptyState icon={Link2} title={l('Sin parámetros', 'No parameters')} description={l('Añade el primero para construir la cadena de consulta.', 'Add the first one to build the query string.')}/>}</div></section></div>
    </div> : !parsed.error && <div className="mt-5"><EmptyState icon={Link2} title={l('Pega una URL', 'Paste a URL')} description={l('Verás su estructura, parámetros y señales de tracking.', 'You will see its structure, parameters, and tracking signals.')}/></div>}
  </>;
}
