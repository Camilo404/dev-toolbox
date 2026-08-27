import { ArrowDownUp, Braces } from 'lucide-react';
import { useMemo, useState } from 'react';
import { diffLines, normalizeJsonForDiff } from '@/shared/transforms';
import { ErrorMessage, ToolHeader } from '@/shared/ui';
import { useLocalized } from '@/shared/i18n';

export function DiffTool({ initialInput = '' }: { initialInput?: string }) {
  const l = useLocalized();
  const [before, setBefore] = useState(initialInput);
  const [after, setAfter] = useState('');
  const [error, setError] = useState('');
  const lines = useMemo(() => diffLines(before, after), [before, after]);
  const changes = lines.filter((line) => line.kind !== 'same').length;
  const normalize = () => {
    try { setBefore(normalizeJsonForDiff(before)); setAfter(normalizeJsonForDiff(after)); setError(''); }
    catch { setError(l('Ambos paneles deben contener JSON válido.', 'Both panels must contain valid JSON.')); }
  };
  return <>
    <ToolHeader title="Text & JSON Diff" description={l('Compara contenido localmente y normaliza JSON antes de revisar cambios.', 'Compare content locally and normalize JSON before reviewing changes.')} />
    <div className="grid gap-4 xl:grid-cols-2"><section><label className="mb-2 block text-sm font-semibold">{l('Original', 'Original')}</label><textarea className="textarea min-h-64" value={before} onChange={(event) => setBefore(event.target.value)} spellCheck={false}/></section><section><label className="mb-2 block text-sm font-semibold">{l('Modificado', 'Modified')}</label><textarea className="textarea min-h-64" value={after} onChange={(event) => setAfter(event.target.value)} spellCheck={false}/></section></div>
    <div className="my-4 flex flex-wrap gap-2"><button className="btn-secondary" onClick={() => { setBefore(after); setAfter(before); }}><ArrowDownUp size={16}/>{l('Intercambiar', 'Swap')}</button><button className="btn-secondary" onClick={normalize}><Braces size={16}/>{l('Normalizar JSON', 'Normalize JSON')}</button><span className="self-center text-sm text-slate-500">{changes} {l('líneas modificadas', 'modified lines')}</span></div>
    {error && <div className="mb-4"><ErrorMessage message={error}/></div>}
    <section className="card max-h-[32rem] overflow-auto p-3 font-mono text-xs leading-6">{lines.map((line, index) => <div key={`${index}-${line.kind}`} className={`flex gap-3 px-2 ${line.kind === 'added' ? 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200' : line.kind === 'removed' ? 'bg-red-50 text-red-800 dark:bg-red-950/40 dark:text-red-200' : 'text-slate-500'}`}><span className="w-4 shrink-0 select-none">{line.kind === 'added' ? '+' : line.kind === 'removed' ? '−' : ' '}</span><span className="whitespace-pre-wrap break-all">{line.value || ' '}</span></div>)}</section>
  </>;
}
