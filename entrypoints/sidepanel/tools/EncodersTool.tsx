import { ArrowDownUp, Eraser } from 'lucide-react';
import { useState } from 'react';
import { decodeBase64, decodeBase64Url, encodeBase64, encodeBase64Url } from '@/shared/transforms';
import { CopyButton, ErrorMessage, Stat, ToolHeader } from '@/shared/ui';
import { useLocalized } from '@/shared/i18n';
import { segmentedButtonProps, segmentedGroupProps, useFieldId } from './converterA11y';

type Codec = 'base64' | 'base64url' | 'url' | 'html' | 'hex';
const CODECS: Codec[] = ['base64', 'base64url', 'url', 'html', 'hex'];
const MAX_HTML_DECODE = 1_000_000;
const encodeHtml = (value: string) => value.replace(/[&<>'"]/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' })[char]!);
const decodeHtml = (value: string) => { const element = document.createElement('textarea'); element.innerHTML = value; return element.value; };
const encodeHex = (value: string) => [...new TextEncoder().encode(value)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
const decodeHex = (value: string) => {
  const clean = value.trim().replace(/^0x/i, '').replace(/\s+/g, '');
  if (!clean || !/^[0-9a-fA-F]*$/.test(clean) || clean.length % 2 !== 0) throw new Error('hex');
  const bytes = new Uint8Array(clean.length / 2);
  for (let index = 0; index < bytes.length; index++) bytes[index] = parseInt(clean.slice(index * 2, index * 2 + 2), 16);
  return new TextDecoder().decode(bytes);
};
// Convierte el alfabeto Base64 <-> Base64URL sin tocar los datos: si el texto
// usa el alfabeto URL (-, _) vuelve al estándar (+, / con relleno) y viceversa.
const swapB64Alphabet = (value: string) => {
  const clean = value.trim();
  if (clean.includes('-') || clean.includes('_')) {
    const standard = clean.replaceAll('-', '+').replaceAll('_', '/');
    return standard.padEnd(Math.ceil(standard.length / 4) * 4, '=');
  }
  return clean.replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
};

export function EncodersTool({ initialInput = '' }: { initialInput?: string }) {
  const l = useLocalized();
  const inputId = useFieldId('encoders-input');
  const outputId = useFieldId('encoders-output');
  const [codec, setCodec] = useState<Codec>('base64'); const [input, setInput] = useState(initialInput); const [output, setOutput] = useState(''); const [error, setError] = useState('');
  const run = (direction: 'encode' | 'decode') => {
    if (!input.trim()) { setOutput(''); setError(l('Introduce texto para codificar o decodificar.', 'Enter text to encode or decode.')); return; }
    try {
      const functions: Record<Codec, (value: string) => string> = {
        base64: direction === 'encode' ? encodeBase64 : decodeBase64,
        base64url: direction === 'encode' ? encodeBase64Url : decodeBase64Url,
        url: direction === 'encode' ? encodeURIComponent : decodeURIComponent,
        html: direction === 'encode' ? encodeHtml : (value) => {
          if (value.length > MAX_HTML_DECODE) throw new Error('too large');
          return decodeHtml(value);
        },
        hex: direction === 'encode' ? encodeHex : decodeHex,
      };
      setOutput(functions[codec](input)); setError('');
    } catch { setOutput(''); setError(`${l('La entrada no es válida para', 'The input is not valid for')} ${codec.toUpperCase()}.`); }
  };
  const swap = () => { setInput(output); setOutput(input); setError(''); };
  const convertAlphabet = () => { setInput(swapB64Alphabet(input)); setOutput(''); setError(''); };
  return <>
    <ToolHeader title={l('Codificadores', 'Encoders')} description={l('Codifica y decodifica texto UTF-8 localmente.', 'Encode and decode UTF-8 text locally.')} />
    <div className="segmented mb-5" {...segmentedGroupProps(l('Códec', 'Codec'))}>{CODECS.map((item) => <button key={item} onClick={() => { setCodec(item); setOutput(''); setError(''); }} className={`segmented-btn font-mono uppercase ${codec === item ? 'segmented-btn-active' : ''}`} {...segmentedButtonProps(codec === item)}>{item}</button>)}</div>
    <div className="grid gap-4 xl:grid-cols-[1fr_auto_1fr]"><section><label htmlFor={inputId} className="mb-2 block text-sm font-semibold">{l('Entrada', 'Input')}</label><textarea id={inputId} className="textarea min-h-60" value={input} onChange={(event) => setInput(event.target.value)} /></section><button className="icon-btn self-center" onClick={swap} disabled={!output} aria-label={l('Intercambiar entrada y resultado', 'Swap input and result')} title={l('Intercambiar entrada y resultado', 'Swap input and result')}><ArrowDownUp className="xl:rotate-90" size={18}/></button><section><div className="mb-2 flex items-center justify-between"><label htmlFor={outputId} className="text-sm font-semibold">{l('Resultado', 'Result')}</label><CopyButton value={output}/></div><textarea id={outputId} className="textarea min-h-60" value={output} readOnly /></section></div>
    <div className="mt-4 flex flex-wrap gap-2"><button className="btn-primary" disabled={!input.trim()} onClick={() => run('encode')}>{l('Codificar', 'Encode')}</button><button className="btn-secondary" disabled={!input.trim()} onClick={() => run('decode')}>{l('Decodificar', 'Decode')}</button><button className="btn-secondary" disabled={!input.trim()} onClick={convertAlphabet} aria-label={l('Convertir entre Base64 y Base64URL', 'Convert between Base64 and Base64URL')} title={l('Convertir entre Base64 y Base64URL', 'Convert between Base64 and Base64URL')}>Base64 ↔ Base64URL</button><button className="btn-secondary" disabled={!input && !output} onClick={() => { setInput(''); setOutput(''); setError(''); }}><Eraser size={16}/>{l('Limpiar', 'Clear')}</button></div>{error && <div className="mt-3"><ErrorMessage message={error}/></div>}
    <div className="mt-4 grid grid-cols-2 gap-2"><Stat label={l('Entrada UTF-8', 'UTF-8 input')} value={`${input.length} ${l('caracteres', 'characters')}`} hint={`${new TextEncoder().encode(input).length} bytes`}/><Stat label={l('Resultado', 'Result')} value={`${output.length} ${l('caracteres', 'characters')}`} hint={`${new TextEncoder().encode(output).length} bytes`}/></div>
  </>;
}
