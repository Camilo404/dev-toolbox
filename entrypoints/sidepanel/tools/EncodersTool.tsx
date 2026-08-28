import { ArrowDownUp, Eraser } from 'lucide-react';
import { useState } from 'react';
import { decodeBase64, encodeBase64 } from '@/shared/transforms';
import { CopyButton, ErrorMessage, Stat, ToolHeader } from '@/shared/ui';
import { useLocalized } from '@/shared/i18n';

type Codec = 'base64' | 'base64url' | 'url' | 'html';
const encodeHtml = (value: string) => value.replace(/[&<>'"]/g, (char) => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', "'":'&#39;', '"':'&quot;' })[char]!);
const decodeHtml = (value: string) => { const element = document.createElement('textarea'); element.innerHTML = value; return element.value; };
const encodeBase64Url = (value: string) => encodeBase64(value).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
const decodeBase64Url = (value: string) => decodeBase64(value.replaceAll('-', '+').replaceAll('_', '/').padEnd(Math.ceil(value.length / 4) * 4, '='));

export function EncodersTool({ initialInput = '' }: { initialInput?: string }) {
  const l = useLocalized();
  const [codec, setCodec] = useState<Codec>('base64'); const [input, setInput] = useState(initialInput); const [output, setOutput] = useState(''); const [error, setError] = useState('');
  const run = (direction: 'encode' | 'decode') => { try { const functions = { base64: direction === 'encode' ? encodeBase64 : decodeBase64, base64url: direction === 'encode' ? encodeBase64Url : decodeBase64Url, url: direction === 'encode' ? encodeURIComponent : decodeURIComponent, html: direction === 'encode' ? encodeHtml : decodeHtml }; setOutput(functions[codec](input)); setError(''); } catch { setOutput(''); setError(`${l('La entrada no es válida para', 'The input is not valid for')} ${codec.toUpperCase()}.`); } };
  const swap = () => { setInput(output); setOutput(input); setError(''); };
  return <>
    <ToolHeader title={l('Codificadores', 'Encoders')} description={l('Codifica y decodifica texto UTF-8 localmente.', 'Encode and decode UTF-8 text locally.')} />
    <div className="segmented mb-5">{(['base64','base64url','url','html'] as Codec[]).map((item) => <button key={item} onClick={() => { setCodec(item); setOutput(''); setError(''); }} className={`segmented-btn font-mono uppercase ${codec === item ? 'segmented-btn-active' : ''}`}>{item}</button>)}</div>
    <div className="grid gap-4 xl:grid-cols-[1fr_auto_1fr]"><section><label className="mb-2 block text-sm font-semibold">{l('Entrada', 'Input')}</label><textarea className="textarea min-h-60" value={input} onChange={(event) => setInput(event.target.value)} /></section><button className="icon-btn self-center" onClick={swap} disabled={!output} aria-label={l('Intercambiar entrada y resultado', 'Swap input and result')}><ArrowDownUp className="xl:rotate-90" size={18}/></button><section><div className="mb-2 flex items-center justify-between"><label className="text-sm font-semibold">{l('Resultado', 'Result')}</label><CopyButton value={output}/></div><textarea className="textarea min-h-60" value={output} readOnly /></section></div>
    <div className="mt-4 flex flex-wrap gap-2"><button className="btn-primary" disabled={!input} onClick={() => run('encode')}>{l('Codificar', 'Encode')}</button><button className="btn-secondary" disabled={!input} onClick={() => run('decode')}>{l('Decodificar', 'Decode')}</button><button className="btn-secondary" disabled={!input && !output} onClick={() => { setInput(''); setOutput(''); setError(''); }}><Eraser size={16}/>{l('Limpiar', 'Clear')}</button></div>{error && <div className="mt-3"><ErrorMessage message={error}/></div>}
    <div className="mt-4 grid grid-cols-2 gap-2"><Stat label={l('Entrada UTF-8', 'UTF-8 input')} value={`${input.length} ${l('caracteres', 'characters')}`} hint={`${new TextEncoder().encode(input).length} bytes`}/><Stat label={l('Resultado', 'Result')} value={`${output.length} ${l('caracteres', 'characters')}`} hint={`${new TextEncoder().encode(output).length} bytes`}/></div>
  </>;
}
