import { useMemo, useState } from 'react';
import { ErrorMessage, ToolHeader } from '@/shared/ui';
import { useLocalized } from '@/shared/i18n';

export function RegexTool({ initialInput = '' }: { initialInput?: string }) {
  const l = useLocalized();
  const [pattern, setPattern] = useState('');
  const [flags, setFlags] = useState('g');
  const [text, setText] = useState(initialInput);
  const [replacement, setReplacement] = useState('');
  const result = useMemo(() => {
    if (!pattern) return { matches: [] as RegExpMatchArray[], replaced: text, error: '' };
    try {
      const expression = new RegExp(pattern, flags.includes('g') ? flags : `${flags}g`);
      const matches = [...text.matchAll(expression)].slice(0, 500);
      return { matches, replaced: text.replace(new RegExp(pattern, flags), replacement), error: '' };
    } catch (error) {
      return { matches: [] as RegExpMatchArray[], replaced: '', error: error instanceof Error ? error.message : l('Expresión inválida', 'Invalid expression') };
    }
  }, [flags, pattern, replacement, text]);
  return <>
    <ToolHeader title="Regex Playground" description={l('Prueba expresiones regulares, grupos capturados y reemplazos en tiempo real.', 'Test regular expressions, captured groups, and replacements in real time.')} />
    <div className="grid gap-3 sm:grid-cols-[1fr_8rem]"><input className="field font-mono" value={pattern} onChange={(event) => setPattern(event.target.value)} placeholder="([a-z]+)@(\w+\.\w+)"/><input className="field font-mono" value={flags} onChange={(event) => setFlags(event.target.value.replace(/[^dgimsuvy]/g, ''))} placeholder="gim"/></div>
    {result.error && <div className="mt-3"><ErrorMessage message={result.error}/></div>}
    <div className="mt-4 grid gap-4 xl:grid-cols-2"><section><label className="mb-2 block text-sm font-semibold">{l('Texto de prueba', 'Test text')}</label><textarea className="textarea min-h-72" value={text} onChange={(event) => setText(event.target.value)}/></section><section className="space-y-4"><div><label className="mb-2 block text-sm font-semibold">{l('Reemplazar por', 'Replace with')}</label><input className="field font-mono" value={replacement} onChange={(event) => setReplacement(event.target.value)} placeholder="$1"/></div><div className="card max-h-52 overflow-auto p-4"><h2 className="mb-2 font-bold">{l('Coincidencias', 'Matches')} ({result.matches.length})</h2>{result.matches.map((match, index) => <div className="mb-2 rounded-lg bg-slate-50 p-2 font-mono text-xs dark:bg-slate-800/60" key={`${match.index}-${index}`}><b>{match[0]}</b>{match.slice(1).map((group, groupIndex) => <span className="ml-2 text-slate-500" key={groupIndex}>${groupIndex + 1}: {group ?? '—'}</span>)}</div>)}</div><div><label className="mb-2 block text-sm font-semibold">{l('Resultado', 'Result')}</label><textarea className="textarea min-h-36" readOnly value={result.replaced}/></div></section></div>
  </>;
}
