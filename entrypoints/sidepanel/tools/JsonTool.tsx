import { AlignLeft, ArrowDownAZ, Braces, Download, Eraser } from 'lucide-react';
import { useMemo, useState } from 'react';
import { downloadBlob } from '@/shared/download';
import { useDebouncedValue } from '@/shared/hooks';
import { formatJson, jsonToTypescript, minifyJson, sortJson } from '@/shared/transforms';
import { CopyButton, ErrorMessage, Stat, ToolHeader } from '@/shared/ui';
import { useLocalized } from '@/shared/i18n';
import { useFieldId } from './converterA11y';

const MAX_COUNT_DEPTH = 100;

export function JsonTool({ initialInput }: { initialInput?: string }) {
  const l = useLocalized();
  const inputId = useFieldId('json-input');
  const outputId = useFieldId('json-output');
  const rootNameId = useFieldId('json-root');
  const [input, setInput] = useState(initialInput ?? `{
  "name": "Dev Toolbox",
  "version": 1,
  "features": ["json", "jwt", "snippets"]
}`);
  const [output, setOutput] = useState('');
  const [error, setError] = useState('');
  const [errorDetail, setErrorDetail] = useState('');
  const [mode, setMode] = useState<'json' | 'typescript'>('json');
  const [spaces, setSpaces] = useState(2);
  const [rootName, setRootName] = useState('Root');
  const statsInput = useDebouncedValue(input, 250);
  const stats = useMemo(() => {
    try {
      const value = JSON.parse(statsInput) as unknown;
      const count = (item: unknown, depth: number): number => {
        if (depth > MAX_COUNT_DEPTH) return 1;
        return item && typeof item === 'object'
          ? 1 + Object.values(item).reduce((total: number, entry) => total + count(entry, depth + 1), 0)
          : 1;
      };
      return { valid: true, root: Array.isArray(value) ? l('Array', 'Array') : value === null ? 'null' : typeof value, nodes: count(value, 0) };
    } catch { return { valid: false, root: '—', nodes: 0 }; }
  }, [statsInput, l]);

  const run = (action: 'format' | 'minify' | 'sort' | 'typescript') => {
    try {
      const result = action === 'format' ? formatJson(input, spaces) : action === 'minify' ? minifyJson(input) : action === 'sort' ? sortJson(input, spaces) : jsonToTypescript(input, rootName);
      setOutput(result); setMode(action === 'typescript' ? 'typescript' : 'json'); setError(''); setErrorDetail('');
    } catch (reason) {
      setOutput('');
      if (reason instanceof SyntaxError) {
        setError(l('JSON inválido: revisa la sintaxis de la entrada.', 'Invalid JSON: check the input syntax.'));
        setErrorDetail(reason.message);
      } else {
        const message = reason instanceof Error ? reason.message : l('JSON inválido', 'Invalid JSON');
        setError(`${l('No se pudo procesar el JSON', 'Could not process JSON')}: ${message}`); setErrorDetail('');
      }
    }
  };

  const download = () => {
    downloadBlob(new Blob([output], { type: mode === 'json' ? 'application/json' : 'text/typescript' }), mode === 'json' ? 'data.json' : 'types.ts');
  };

  return <>
    <ToolHeader title={l('JSON y TypeScript', 'JSON & TypeScript')} description={l('Valida, transforma y genera tipos sin enviar datos fuera del navegador.', 'Validate, transform, and generate types without sending data outside the browser.')} />
    <div className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-3"><Stat label={l('Estado', 'Status')} value={input.trim() ? stats.valid ? l('JSON válido', 'Valid JSON') : l('JSON inválido', 'Invalid JSON') : l('Sin entrada', 'No input')}/><Stat label={l('Raíz', 'Root')} value={stats.root}/><div className="hidden sm:block"><Stat label={l('Valores', 'Values')} value={stats.nodes || '—'}/></div></div>
    <div className="grid gap-4 xl:grid-cols-2">
      <section className="space-y-3"><div className="flex items-center justify-between"><label htmlFor={inputId} className="text-sm font-semibold">{l('Entrada JSON', 'JSON input')}</label><button className="icon-btn" aria-label={l('Limpiar entrada', 'Clear input')} title={l('Limpiar entrada', 'Clear input')} onClick={() => { setInput(''); setOutput(''); setError(''); setErrorDetail(''); }}><Eraser size={17}/></button></div><textarea id={inputId} className="textarea min-h-80" spellCheck={false} value={input} onChange={(event) => setInput(event.target.value)} />
        <div className="flex flex-wrap items-center gap-2"><button className="btn-primary" disabled={!input.trim()} onClick={() => run('format')}><AlignLeft size={16}/>{l('Formatear', 'Format')}</button><button className="btn-secondary" disabled={!input.trim()} onClick={() => run('minify')}><Braces size={16}/>{l('Minificar', 'Minify')}</button><button className="btn-secondary" disabled={!input.trim()} onClick={() => run('sort')}><ArrowDownAZ size={16}/>{l('Ordenar claves', 'Sort keys')}</button><select className="field w-auto py-2" aria-label={l('Sangría', 'Indentation')} value={spaces} onChange={(event) => setSpaces(Number(event.target.value))}><option value={2}>{l('2 espacios', '2 spaces')}</option><option value={4}>{l('4 espacios', '4 spaces')}</option></select></div>
        <div className="flex gap-2"><label htmlFor={rootNameId} className="sr-only">{l('Nombre del tipo raíz', 'Root type name')}</label><input id={rootNameId} className="field max-w-40 font-mono" aria-label={l('Nombre del tipo raíz', 'Root type name')} value={rootName} onChange={(event) => setRootName(event.target.value)}/><button className="btn-secondary" disabled={!input.trim() || !rootName.trim()} onClick={() => run('typescript')}>{l('Generar TypeScript', 'Generate TypeScript')}</button></div>{error && <ErrorMessage message={error}/>}{errorDetail && <details className="rounded-md border border-slate-200 px-3 py-2 text-xs dark:border-slate-800"><summary className="cursor-pointer font-semibold">{l('Detalle técnico', 'Technical detail')}</summary><pre className="mt-2 overflow-auto whitespace-pre-wrap break-all font-mono text-slate-500">{errorDetail}</pre></details>}</section>
      <section className="space-y-3"><div className="flex items-center justify-between"><label htmlFor={outputId} className="text-sm font-semibold">{l('Resultado', 'Result')} {output && <span className="ml-2 rounded-md bg-slate-100 px-2 py-1 text-[10px] uppercase text-slate-500 dark:bg-slate-800">{mode}</span>}</label><div className="flex gap-2"><CopyButton value={output}/><button className="btn-secondary" disabled={!output} onClick={download}><Download size={16}/>{l('Descargar', 'Download')}</button></div></div><textarea id={outputId} className="textarea min-h-80" readOnly value={output} placeholder={l('El resultado aparecerá aquí…', 'The result will appear here…')} /></section>
    </div>
  </>;
}
