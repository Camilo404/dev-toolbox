import { ArrowDownUp, Eraser } from 'lucide-react';
import { useState } from 'react';
import { decodeBase64, encodeBase64 } from '@/shared/transforms';
import { CopyButton, ErrorMessage, ToolHeader } from '@/shared/ui';
import { useLocalized } from '@/shared/i18n';

type Codec = 'base64' | 'url' | 'html';
const encodeHtml = (value: string) => value.replace(/[&<>'"]/g, (char) => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', "'":'&#39;', '"':'&quot;' })[char]!);
const decodeHtml = (value: string) => { const element = document.createElement('textarea'); element.innerHTML = value; return element.value; };

export function EncodersTool({ initialInput = '' }: { initialInput?: string }) {
  const l = useLocalized();
  const [codec, setCodec] = useState<Codec>('base64'); const [input, setInput] = useState(initialInput); const [output, setOutput] = useState(''); const [error, setError] = useState('');
  const run = (direction: 'encode' | 'decode') => { try { const functions = { base64: direction === 'encode' ? encodeBase64 : decodeBase64, url: direction === 'encode' ? encodeURIComponent : decodeURIComponent, html: direction === 'encode' ? encodeHtml : decodeHtml }; setOutput(functions[codec](input)); setError(''); } catch { setOutput(''); setError(`${l('La entrada no es válida para', 'The input is not valid for')} ${codec.toUpperCase()}.`); } };
  const swap = () => { setInput(output); setOutput(input); setError(''); };
  return <>
    <ToolHeader title="Encoders" description={l('Codifica y decodifica texto UTF-8 localmente.', 'Encode and decode UTF-8 text locally.')} />
    <div className="mb-5 inline-flex rounded-md border border-slate-200 p-0.5 dark:border-slate-800">{(['base64','url','html'] as Codec[]).map((item) => <button key={item} onClick={() => { setCodec(item); setOutput(''); setError(''); }} className={`rounded px-3.5 py-1.5 font-mono text-sm font-medium uppercase transition-colors ${codec === item ? 'bg-brand-600 text-white' : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'}`}>{item}</button>)}</div>
    <div className="grid gap-4 xl:grid-cols-[1fr_auto_1fr]"><section><label className="mb-2 block text-sm font-semibold">{l('Entrada', 'Input')}</label><textarea className="textarea min-h-60" value={input} onChange={(event) => setInput(event.target.value)} /></section><button className="icon-btn self-center" onClick={swap} disabled={!output} aria-label={l('Intercambiar entrada y resultado', 'Swap input and result')}><ArrowDownUp className="xl:rotate-90" size={18}/></button><section><div className="mb-2 flex items-center justify-between"><label className="text-sm font-semibold">{l('Resultado', 'Result')}</label><CopyButton value={output}/></div><textarea className="textarea min-h-60" value={output} readOnly /></section></div>
    <div className="mt-4 flex flex-wrap gap-2"><button className="btn-primary" onClick={() => run('encode')}>{l('Codificar', 'Encode')}</button><button className="btn-secondary" onClick={() => run('decode')}>{l('Decodificar', 'Decode')}</button><button className="btn-secondary" onClick={() => { setInput(''); setOutput(''); setError(''); }}><Eraser size={16}/>{l('Limpiar', 'Clear')}</button></div>{error && <div className="mt-3"><ErrorMessage message={error}/></div>}
  </>;
}
