import { ArrowDownUp, Braces, FileDiff, RotateCcw } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useDebouncedValue } from '@/shared/hooks';
import { diffLines, normalizeJsonForDiff, splitLines } from '@/shared/transforms';
import { CopyButton, EmptyState, ErrorMessage, Stat, ToolHeader } from '@/shared/ui';
import { useLocalized } from '@/shared/i18n';
import { useFieldId } from './converterA11y';

const MAX_LINES = 2_000;

export function DiffTool({ initialInput = '' }: { initialInput?: string }) {
  const l = useLocalized();
  const beforeId = useFieldId('diff-before');
  const afterId = useFieldId('diff-after');
  const [before, setBefore] = useState(initialInput);
  const [after, setAfter] = useState('');
  const [ignoreWhitespace, setIgnoreWhitespace] = useState(false);
  const [error, setError] = useState('');
  const debouncedBefore = useDebouncedValue(before, 250);
  const debouncedAfter = useDebouncedValue(after, 250);
  const comparison = useMemo(() => {
    const leftLines = splitLines(debouncedBefore);
    const rightLines = splitLines(debouncedAfter);
    if (leftLines.length > MAX_LINES || rightLines.length > MAX_LINES) return { lines: [], tooLarge: true };
    // Normaliza con el mismo splitLines del guard para que entradas con solo
    // `\r` no burlen el límite ni comparen distinto; al recortar, una línea
    // solo con espacios y una vacía quedan iguales (sin cambios).
    const normalize = (value: string) => ignoreWhitespace ? splitLines(value).map((line) => line.trim()).join('\n') : value;
    return { lines: diffLines(normalize(debouncedBefore), normalize(debouncedAfter)), tooLarge: false };
  }, [debouncedAfter, debouncedBefore, ignoreWhitespace]);
  const summary = useMemo(() => {
    const totals = { same: 0, added: 0, removed: 0 };
    for (const line of comparison.lines) totals[line.kind] += 1;
    return totals;
  }, [comparison.lines]);
  const unified = comparison.lines.map((line) => `${line.kind === 'added' ? '+' : line.kind === 'removed' ? '-' : ' '}${line.value}`).join('\n');
  const normalize = () => {
    try { setBefore(normalizeJsonForDiff(before)); setAfter(normalizeJsonForDiff(after)); setError(''); }
    catch { setError(l('Ambos paneles deben contener JSON válido.', 'Both panels must contain valid JSON.')); }
  };
  const clear = () => { setBefore(''); setAfter(''); setError(''); };

  return <>
    <ToolHeader title={l('Diferencias de texto y JSON', 'Text & JSON Diff')} description={l('Compara contenido línea por línea y normaliza JSON antes de revisar cambios.', 'Compare content line by line and normalize JSON before reviewing changes.')} />
    <div className="grid gap-4 xl:grid-cols-2"><section><label htmlFor={beforeId} className="mb-2 block text-sm font-semibold">{l('Original', 'Original')}</label><textarea id={beforeId} className="textarea min-h-64" value={before} onChange={(event) => setBefore(event.target.value)} spellCheck={false} placeholder={l('Pega la versión original…', 'Paste the original version…')}/></section><section><label htmlFor={afterId} className="mb-2 block text-sm font-semibold">{l('Modificado', 'Modified')}</label><textarea id={afterId} className="textarea min-h-64" value={after} onChange={(event) => setAfter(event.target.value)} spellCheck={false} placeholder={l('Pega la versión modificada…', 'Paste the modified version…')}/></section></div>
    <div className="my-4 flex flex-wrap items-center gap-2"><button className="btn-secondary" disabled={!before && !after} onClick={() => { setBefore(after); setAfter(before); }}><ArrowDownUp size={16}/>{l('Intercambiar', 'Swap')}</button><button className="btn-secondary" disabled={!before || !after} onClick={normalize}><Braces size={16}/>{l('Normalizar JSON', 'Normalize JSON')}</button><button className="btn-secondary" disabled={!before && !after} onClick={clear}><RotateCcw size={16}/>{l('Limpiar', 'Clear')}</button><label className="ml-auto flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400"><input type="checkbox" checked={ignoreWhitespace} onChange={(event) => setIgnoreWhitespace(event.target.checked)}/>{l('Ignorar espacios exteriores', 'Ignore surrounding whitespace')}</label></div>
    {error && <div className="mb-4"><ErrorMessage message={error}/></div>}
    {comparison.tooLarge ? <ErrorMessage message={l(`La comparación admite hasta ${MAX_LINES.toLocaleString()} líneas por panel para evitar bloquear el navegador.`, `Comparison supports up to ${MAX_LINES.toLocaleString()} lines per panel to keep the browser responsive.`)}/> : before || after ? <>
      <div className="mb-3 grid grid-cols-3 gap-2" role="status" aria-live="polite"><Stat label={l('Añadidas', 'Added')} value={summary.added}/><Stat label={l('Eliminadas', 'Removed')} value={summary.removed}/><Stat label={l('Sin cambios', 'Unchanged')} value={summary.same}/></div>
      <section className="card overflow-hidden"><div className="flex items-center justify-between border-b border-slate-200 px-3 py-2 dark:border-slate-800"><p className="text-xs font-semibold">{l('Resultado unificado', 'Unified result')}</p><CopyButton value={unified}/></div><div className="max-h-[32rem] overflow-auto p-2 font-mono text-xs leading-6">{comparison.lines.map((line, index) => <div key={`${index}-${line.kind}`} className={`flex gap-3 px-2 ${line.kind === 'added' ? 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200' : line.kind === 'removed' ? 'bg-red-50 text-red-800 dark:bg-red-950/40 dark:text-red-200' : 'text-slate-500'}`}><span className="w-4 shrink-0 select-none">{line.kind === 'added' ? '+' : line.kind === 'removed' ? '−' : ' '}</span><span className="whitespace-pre-wrap break-all">{line.value || ' '}</span></div>)}</div></section>
    </> : <EmptyState icon={FileDiff} title={l('Añade dos versiones para comparar', 'Add two versions to compare')} description={l('El resultado mostrará líneas añadidas, eliminadas y sin cambios.', 'The result will show added, removed, and unchanged lines.')}/>}
  </>;
}
