import { Eraser, Link2, Plus, ShieldAlert, Trash2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { CopyButton, EmptyState, ErrorMessage, SectionHeader, Stat, ToolHeader } from '@/shared/ui';
import { useLocalized } from '@/shared/i18n';
import { useFieldId } from './converterA11y';

// Allowlist explícita de identificadores conocidos de tracking/publicidad en
// lugar de un regex amplio: evita falsos positivos como `mc_custom` o `ref_id`
// de la propia app. Los parámetros `utm_*` se detectan por prefijo anclado;
// el resto solo por nombre exacto (insensible a mayúsculas).
const TRACKER_KEYS = new Set([
  'gclid', 'gbraid', 'wbraid', 'dclid', 'fbclid', 'msclkid', 'twclid', 'ttclid',
  'yclid', 'li_fat_id', 'mc_eid', 'mc_cid', '_ga', '_gl', 'igshid', 'vero_id',
  'pk_campaign', 'pk_kwd', 'pk_source', 'pk_medium', 'ref_src', 'srsltid',
]);
const isTrackerKey = (key: string) => {
  const lower = key.toLowerCase();
  return lower.startsWith('utm_') || TRACKER_KEYS.has(lower);
};
const safeDecode = (value: string) => { try { return decodeURIComponent(value); } catch { return value; } };

export function UrlTool({ initialInput = '' }: { initialInput?: string }) {
  const l = useLocalized();
  const urlId = useFieldId('url-input');
  const [input, setInput] = useState(initialInput);
  const [notice, setNotice] = useState('');
  const [pendingKeys, setPendingKeys] = useState<string[] | null>(null);
  const parsed = useMemo(() => {
    if (!input.trim()) return { url: null as URL | null, error: '', paramCount: 0, trackingKeys: [] as string[] };
    try {
      const url = new URL(/^[a-z][a-z\d+.-]*:\/\//i.test(input.trim()) ? input.trim() : `https://${input.trim()}`);
      const entries = [...url.searchParams];
      return { url, error: '', paramCount: entries.length, trackingKeys: entries.map(([key]) => key).filter(isTrackerKey) };
    }
    catch { return { url: null as URL | null, error: l('La URL no tiene un formato válido.', 'The URL format is invalid.'), paramCount: 0, trackingKeys: [] as string[] }; }
  }, [input, l]);
  const resetPending = () => setPendingKeys(null);
  const commit = (url: URL, message = '') => { setInput(url.toString()); setNotice(message); resetPending(); };
  const updateParams = (mutate: (entries: [string, string][]) => [string, string][]) => {
    if (!parsed.url) return;
    const next = new URL(parsed.url);
    next.search = new URLSearchParams(mutate([...next.searchParams.entries()])).toString();
    commit(next);
  };
  // Limpieza en dos pasos: el primer clic muestra exactamente qué claves se
  // eliminarán y arma la confirmación; el segundo clic la ejecuta.
  const removeTracking = () => {
    if (!parsed.url) return;
    if (!parsed.trackingKeys.length) { setNotice(l('No se encontraron parámetros de tracking.', 'No tracking parameters were found.')); resetPending(); return; }
    if (!pendingKeys) {
      setPendingKeys(parsed.trackingKeys);
      setNotice(l(`Se eliminarán ${parsed.trackingKeys.length}: ${parsed.trackingKeys.join(', ')}. Pulsa de nuevo para confirmar.`, `Will remove ${parsed.trackingKeys.length}: ${parsed.trackingKeys.join(', ')}. Click again to confirm.`));
      return;
    }
    const next = new URL(parsed.url);
    pendingKeys.forEach((key) => next.searchParams.delete(key));
    commit(next, l(`${pendingKeys.length} parámetros de tracking eliminados.`, `${pendingKeys.length} tracking parameters removed.`));
  };

  return <>
    <ToolHeader title={l('Herramientas URL', 'URL Toolbox')} description={l('Analiza, modifica y limpia URLs sin realizar solicitudes de red.', 'Analyze, edit, and clean URLs without making network requests.')} />
    <div className="mb-2 flex items-center justify-between"><label htmlFor={urlId} className="text-sm font-semibold">{l('URL', 'URL')}</label><button className="icon-btn" disabled={!input} onClick={() => { setInput(''); setNotice(''); resetPending(); }} aria-label={l('Limpiar URL', 'Clear URL')} title={l('Limpiar URL', 'Clear URL')}><Eraser size={16}/></button></div><textarea id={urlId} className="textarea min-h-24" value={input} onChange={(event) => { setInput(event.target.value); setNotice(''); resetPending(); }} spellCheck={false} placeholder="https://example.com/path?utm_source=…"/>
    {parsed.error && <div className="mt-3"><ErrorMessage message={parsed.error}/></div>}
    {parsed.url ? <div className="mt-5 space-y-4">
      {(parsed.url.username || parsed.url.password) && <div className="flex gap-2 rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200"><ShieldAlert className="shrink-0" size={17}/>{l('La URL contiene credenciales. Evita compartirla o guardarla sin limpiarlas.', 'The URL contains credentials. Avoid sharing or saving it before removing them.')}</div>}
      <div className="grid grid-cols-2 gap-2 lg:grid-cols-4"><Stat label={l('Protocolo', 'Protocol')} value={parsed.url.protocol}/><Stat label={l('Host', 'Host')} value={parsed.url.host}/><Stat label={l('Parámetros', 'Parameters')} value={parsed.paramCount}/><Stat label={l('Tracking', 'Tracking')} value={parsed.trackingKeys.length}/></div>
      <div className="grid gap-4 xl:grid-cols-[0.8fr_1.2fr]"><section className="card space-y-4 p-4"><SectionHeader title={l('Componentes', 'Components')} description={l('Partes normalizadas por el parser del navegador.', 'Parts normalized by the browser parser.')}/>{[[l('Origen', 'Origin'), parsed.url.origin], [l('Ruta', 'Path'), safeDecode(parsed.url.pathname)], [l('Fragmento', 'Fragment'), parsed.url.hash ? safeDecode(parsed.url.hash.slice(1)) : '—']] .map(([label, value]) => <div key={label}><span className="text-xs text-slate-500">{label}</span><p className="break-all font-mono text-sm">{value}</p></div>)}<div className="flex flex-wrap gap-2 pt-1"><CopyButton value={parsed.url.toString()} label={l('Copiar URL', 'Copy URL')}/><button className="btn-secondary" disabled={!parsed.url} onClick={removeTracking}>{pendingKeys ? l('Confirmar limpieza', 'Confirm removal') : l('Quitar tracking', 'Remove tracking')}</button></div>{notice && <p role="status" className="text-xs text-emerald-600 dark:text-emerald-400">{notice}</p>}</section>
        <section className="card p-4"><SectionHeader title={l('Parámetros de consulta', 'Query parameters')} description={l('Conserva claves repetidas y actualiza la URL al instante.', 'Preserves repeated keys and updates the URL instantly.')} action={<button className="btn-secondary" onClick={() => updateParams((entries) => [...entries, ['key', 'value']])}><Plus size={15}/>{l('Añadir', 'Add')}</button>}/><div className="mt-4 space-y-2">{[...parsed.url.searchParams.entries()].map(([key, value], index) => <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] gap-2" key={`${key}-${index}`}><input className="field min-w-0 font-mono" aria-label={`${l('Clave', 'Key')} ${index + 1}`} value={key} onChange={(event) => updateParams((entries) => entries.map((entry, entryIndex) => entryIndex === index ? [event.target.value, value] : entry))}/><input className="field min-w-0 font-mono" aria-label={`${l('Valor', 'Value')} ${index + 1}`} value={value} onChange={(event) => updateParams((entries) => entries.map((entry, entryIndex) => entryIndex === index ? [key, event.target.value] : entry))}/><button className="icon-btn hover:text-red-600" aria-label={`${l('Eliminar', 'Delete')} ${key}`} title={`${l('Eliminar', 'Delete')} ${key}`} onClick={() => updateParams((entries) => entries.filter((_, entryIndex) => entryIndex !== index))}><Trash2 size={16}/></button></div>)}{!parsed.paramCount && <EmptyState icon={Link2} title={l('Sin parámetros', 'No parameters')} description={l('Añade el primero para construir la cadena de consulta.', 'Add the first one to build the query string.')}/>}</div></section></div>
    </div> : !parsed.error && <div className="mt-5"><EmptyState icon={Link2} title={l('Pega una URL', 'Paste a URL')} description={l('Verás su estructura, parámetros y señales de tracking.', 'You will see its structure, parameters, and tracking signals.')}/></div>}
  </>;
}
