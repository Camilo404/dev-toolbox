import { AlignLeft, Braces, Download, Eraser } from 'lucide-react';
import { useState } from 'react';
import { formatJson, jsonToTypescript, minifyJson } from '@/shared/transforms';
import { CopyButton, ErrorMessage, ToolHeader } from '@/shared/ui';
import { useLocalized } from '@/shared/i18n';

export function JsonTool({ initialInput }: { initialInput?: string }) {
  const l = useLocalized();
  const [input, setInput] = useState(initialInput ?? `{
  "name": "Dev Toolbox",
  "version": 1,
  "features": ["json", "jwt", "snippets"]
}`);
  const [output, setOutput] = useState('');
  const [error, setError] = useState('');
  const [mode, setMode] = useState<'json' | 'typescript'>('json');

  const run = (action: 'format' | 'minify' | 'typescript') => {
    try {
      const result = action === 'format' ? formatJson(input) : action === 'minify' ? minifyJson(input) : jsonToTypescript(input);
      setOutput(result); setMode(action === 'typescript' ? 'typescript' : 'json'); setError('');
    } catch (reason) {
      const message = reason instanceof Error ? reason.message : l('JSON inválido', 'Invalid JSON');
      setError(`${l('No se pudo procesar el JSON', 'Could not process JSON')}: ${message}`); setOutput('');
    }
  };

  const download = () => {
    const blob = new Blob([output], { type: mode === 'json' ? 'application/json' : 'text/typescript' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a'); link.href = url; link.download = mode === 'json' ? 'data.json' : 'types.ts'; link.click();
    URL.revokeObjectURL(url);
  };

  return <>
    <ToolHeader title="JSON & TypeScript" description={l('Valida, transforma y genera tipos sin enviar datos fuera del navegador.', 'Validate, transform, and generate types without sending data outside the browser.')} />
    <div className="grid gap-4 xl:grid-cols-2">
      <section className="space-y-3"><div className="flex items-center justify-between"><label className="text-sm font-semibold">{l('Entrada JSON', 'JSON input')}</label><button className="icon-btn" aria-label={l('Limpiar entrada', 'Clear input')} onClick={() => { setInput(''); setOutput(''); setError(''); }}><Eraser size={17}/></button></div><textarea className="textarea min-h-80" spellCheck={false} value={input} onChange={(event) => setInput(event.target.value)} />
        <div className="flex flex-wrap gap-2"><button className="btn-primary" onClick={() => run('format')}><AlignLeft size={16}/>{l('Formatear', 'Format')}</button><button className="btn-secondary" onClick={() => run('minify')}><Braces size={16}/>{l('Minificar', 'Minify')}</button><button className="btn-secondary" onClick={() => run('typescript')}>{l('Generar TypeScript', 'Generate TypeScript')}</button></div>{error && <ErrorMessage message={error}/>}</section>
      <section className="space-y-3"><div className="flex items-center justify-between"><label className="text-sm font-semibold">{l('Resultado', 'Result')} {output && <span className="ml-2 rounded-md bg-slate-100 px-2 py-1 text-[10px] uppercase text-slate-500 dark:bg-slate-800">{mode}</span>}</label><div className="flex gap-2"><CopyButton value={output}/><button className="btn-secondary" disabled={!output} onClick={download}><Download size={16}/>{l('Descargar', 'Download')}</button></div></div><textarea className="textarea min-h-80" readOnly value={output} placeholder={l('El resultado aparecerá aquí…', 'The result will appear here…')} /></section>
    </div>
  </>;
}
