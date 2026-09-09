import { Brackets, Eraser } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useDebouncedValue } from '@/shared/hooks';
import { CopyButton, EmptyState, ErrorMessage, Stat, ToolHeader } from '@/shared/ui';
import { useLocalized } from '@/shared/i18n';
import { useFieldId } from './converterA11y';

const FLAGS = ['g', 'i', 'm', 's', 'u'] as const;
const FLAG_HELP: Record<typeof FLAGS[number], [string, string]> = {
  g: ['Global', 'Global'], i: ['Ignorar mayúsculas', 'Ignore case'], m: ['Multilínea', 'Multiline'], s: ['Punto incluye saltos', 'Dot matches newline'], u: ['Unicode', 'Unicode'],
};
const MAX_TEST_CHARS = 50_000;
const MAX_MATCHES = 500;

export function RegexTool({ initialInput = '' }: { initialInput?: string }) {
  const l = useLocalized();
  const textId = useFieldId('regex-text');
  const replacementId = useFieldId('regex-replacement');
  const resultId = useFieldId('regex-result');
  const [pattern, setPattern] = useState('');
  const [flags, setFlags] = useState('g');
  const [text, setText] = useState(initialInput);
  const [replacement, setReplacement] = useState('');
  const debouncedPattern = useDebouncedValue(pattern, 250);
  const debouncedText = useDebouncedValue(text, 250);
  const result = useMemo(() => {
    const testText = debouncedText.slice(0, MAX_TEST_CHARS);
    const truncated = debouncedText.length > MAX_TEST_CHARS;
    if (!debouncedPattern) return { matches: [] as RegExpMatchArray[], replaced: testText, error: '', limited: false, truncated };
    try {
      // Conteo y reemplazo usan las mismas banderas efectivas: con `g` se
      // prueban todas las coincidencias (tope 500) y se reemplazan todas;
      // sin `g` se cuenta y reemplaza solo la primera.
      const expression = new RegExp(debouncedPattern, flags);
      const matches: RegExpMatchArray[] = [];
      let limited = false;
      if (flags.includes('g')) {
        for (const match of testText.matchAll(expression)) {
          if (matches.length === MAX_MATCHES) { limited = true; break; }
          matches.push(match);
        }
      } else {
        const single = testText.match(expression);
        if (single) matches.push(single);
      }
      return { matches, replaced: testText.replace(expression, replacement), error: '', limited, truncated };
    } catch (error) {
      return { matches: [] as RegExpMatchArray[], replaced: '', error: error instanceof Error ? error.message : l('Expresión inválida', 'Invalid expression'), limited: false, truncated };
    }
  }, [flags, debouncedPattern, replacement, debouncedText, l]);
  const toggleFlag = (flag: string) => setFlags((current) => current.includes(flag) ? current.replace(flag, '') : `${current}${flag}`);

  return <>
    <ToolHeader title={l('Laboratorio Regex', 'Regex Playground')} description={l('Prueba patrones, grupos capturados y reemplazos en tiempo real.', 'Test patterns, captured groups, and replacements in real time.')} />
    <section className="card p-4"><div className="flex items-center gap-2"><span className="font-mono text-slate-400">/</span><input className="field flex-1 font-mono" value={pattern} onChange={(event) => setPattern(event.target.value)} placeholder="([a-z]+)@(\w+\.\w+)" aria-label={l('Patrón', 'Pattern')}/><span className="font-mono text-slate-400">/</span><span className="min-w-10 font-mono text-sm text-brand-600">{flags || '—'}</span><button className="icon-btn" disabled={!pattern && !text && !replacement} onClick={() => { setPattern(''); setText(''); setReplacement(''); }} aria-label={l('Limpiar', 'Clear')} title={l('Limpiar', 'Clear')}><Eraser size={16}/></button></div><div className="mt-3 flex flex-wrap gap-2">{FLAGS.map((flag) => <button className={`segmented-btn rounded-md border ${flags.includes(flag) ? 'border-brand-500 bg-brand-50 text-brand-700 dark:bg-brand-950 dark:text-brand-100' : 'border-slate-200 dark:border-slate-700'}`} title={l(...FLAG_HELP[flag])} aria-pressed={flags.includes(flag)} onClick={() => toggleFlag(flag)} key={flag}>{flag} · {l(...FLAG_HELP[flag])}</button>)}</div></section>
    {result.error && <div className="mt-3"><ErrorMessage message={result.error}/></div>}
    <div className="mt-4 grid gap-4 xl:grid-cols-2"><section><label htmlFor={textId} className="mb-2 block text-sm font-semibold">{l('Texto de prueba', 'Test text')}</label><textarea id={textId} className="textarea min-h-72" value={text} onChange={(event) => setText(event.target.value)} placeholder={l('Escribe o pega texto para buscar…', 'Type or paste text to search…')}/>{result.truncated && <p role="status" className="mt-2 text-xs text-amber-600">{l('Texto truncado para pruebas a los primeros 50.000 caracteres.', 'Text truncated for testing to the first 50,000 characters.')}</p>}</section><section className="space-y-4"><div><label htmlFor={replacementId} className="mb-2 block text-sm font-semibold">{l('Reemplazar por', 'Replace with')}</label><input id={replacementId} className="field font-mono" value={replacement} onChange={(event) => setReplacement(event.target.value)} placeholder="$1"/></div><div className="grid grid-cols-2 gap-2" role="status" aria-live="polite"><Stat label={l('Coincidencias', 'Matches')} value={result.matches.length}/><Stat label={l('Grupos capturados', 'Captured groups')} value={result.matches.reduce((total, match) => total + Math.max(0, match.length - 1), 0)}/></div><div className="card max-h-56 overflow-auto p-3">{result.matches.length ? result.matches.map((match, index) => <div className="mb-2 rounded-md bg-slate-50 p-2 font-mono text-xs dark:bg-slate-800/60" key={`${match.index}-${index}`}><div className="flex justify-between gap-3"><b className="break-all">{match[0] || '∅'}</b><span className="shrink-0 text-slate-400">@ {match.index}</span></div>{match.slice(1).map((group, groupIndex) => <span className="mr-2 mt-1 inline-block text-slate-500" key={groupIndex}>${groupIndex + 1}: {group ?? '—'}</span>)}</div>) : <EmptyState icon={Brackets} title={pattern ? l('Sin coincidencias', 'No matches') : l('Define un patrón', 'Enter a pattern')} description={pattern ? l('Prueba otro patrón, texto o combinación de flags.', 'Try another pattern, text, or flag combination.') : l('Las coincidencias y sus grupos aparecerán aquí.', 'Matches and their groups will appear here.')}/>} {result.limited && <p className="mt-2 text-xs text-amber-600">{l('Se muestran las primeras 500 coincidencias.', 'Showing the first 500 matches.')}</p>}</div><div><div className="mb-2 flex items-center justify-between"><label htmlFor={resultId} className="text-sm font-semibold">{l('Reemplazo (respeta flag global)', 'Replacement (honors global flag)')}</label><CopyButton value={result.replaced}/></div><textarea id={resultId} className="textarea min-h-36" readOnly value={result.replaced}/></div></section></div>
  </>;
}
