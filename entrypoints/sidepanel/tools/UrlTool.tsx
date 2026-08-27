import { Plus, Trash2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { CopyButton, ErrorMessage, ToolHeader } from '@/shared/ui';
import { useLocalized } from '@/shared/i18n';

export function UrlTool({ initialInput = '' }: { initialInput?: string }) {
  const l = useLocalized();
  const [input, setInput] = useState(initialInput);
  const [trackingRemoved, setTrackingRemoved] = useState(false);
  const parsed = useMemo(() => {
    if (!input.trim()) return { url: null, error: '' };
    try { return { url: new URL(/^https?:\/\//i.test(input) ? input : `https://${input}`), error: '' }; }
    catch { return { url: null, error: l('La URL no tiene un formato válido.', 'The URL format is invalid.') }; }
  }, [input, l]);
  const updateParams = (mutate: (params: URLSearchParams) => void) => {
    if (!parsed.url) return;
    mutate(parsed.url.searchParams);
    setInput(parsed.url.toString());
  };
  const removeTracking = () => {
    updateParams((params) => [...params.keys()].filter((key) => /^(utm_|fbclid$|gclid$|mc_)/i.test(key)).forEach((key) => params.delete(key)));
    setTrackingRemoved(true);
  };
  return <>
    <ToolHeader title="URL Toolbox" description={l('Analiza, modifica y limpia URLs sin realizar solicitudes de red.', 'Analyze, edit, and clean URLs without making network requests.')} />
    <label className="mb-2 block text-sm font-semibold">URL</label><textarea className="textarea min-h-24" value={input} onChange={(event) => { setInput(event.target.value); setTrackingRemoved(false); }} spellCheck={false}/>
    {parsed.error && <div className="mt-3"><ErrorMessage message={parsed.error}/></div>}
    {parsed.url && <div className="mt-5 grid gap-4 xl:grid-cols-[0.8fr_1.2fr]"><section className="card space-y-3 p-4"><h2 className="font-bold">{l('Componentes', 'Components')}</h2>{[[l('Protocolo', 'Protocol'), parsed.url.protocol], ['Host', parsed.url.host], ['Path', parsed.url.pathname], ['Hash', parsed.url.hash || '—']] .map(([label,value]) => <div key={label}><span className="text-xs text-slate-500">{label}</span><p className="break-all font-mono text-sm">{value}</p></div>)}<div className="flex flex-wrap gap-2 pt-2"><CopyButton value={parsed.url.toString()} label={l('Copiar URL', 'Copy URL')}/><button className="btn-secondary" onClick={removeTracking}>{l('Quitar tracking', 'Remove tracking')}</button></div>{trackingRemoved && <p className="text-xs text-emerald-600">{l('Parámetros de tracking eliminados.', 'Tracking parameters removed.')}</p>}</section><section className="card p-4"><div className="mb-3 flex items-center justify-between"><h2 className="font-bold">Query parameters</h2><button className="btn-secondary" onClick={() => updateParams((params) => params.append('key', 'value'))}><Plus size={15}/>{l('Añadir', 'Add')}</button></div><div className="space-y-2">{[...parsed.url.searchParams.entries()].map(([key, value], index) => <div className="grid grid-cols-[1fr_1fr_auto] gap-2" key={`${key}-${index}`}><input className="field font-mono" value={key} onChange={(event) => updateParams((params) => { const entries = [...params.entries()]; entries[index] = [event.target.value, value]; parsed.url!.search = new URLSearchParams(entries).toString(); })}/><input className="field font-mono" value={value} onChange={(event) => updateParams((params) => { const entries = [...params.entries()]; entries[index] = [key, event.target.value]; parsed.url!.search = new URLSearchParams(entries).toString(); })}/><button className="icon-btn hover:text-red-600" aria-label={`${l('Eliminar', 'Delete')} ${key}`} onClick={() => updateParams(() => { const entries = [...parsed.url!.searchParams.entries()]; entries.splice(index, 1); parsed.url!.search = new URLSearchParams(entries).toString(); })}><Trash2 size={16}/></button></div>)}{!parsed.url.searchParams.size && <p className="text-sm text-slate-400">{l('La URL no contiene parámetros.', 'The URL has no parameters.')}</p>}</div></section></div>}
  </>;
}
