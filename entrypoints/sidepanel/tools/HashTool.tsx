import { useEffect, useState } from 'react';
import { CopyButton, ErrorMessage, ToolHeader } from '@/shared/ui';
import { useLocalized } from '@/shared/i18n';

type Algorithm = 'SHA-256' | 'SHA-384' | 'SHA-512';

const toHex = (buffer: ArrayBuffer) => [...new Uint8Array(buffer)].map((byte) => byte.toString(16).padStart(2, '0')).join('');

export function HashTool({ initialInput = '' }: { initialInput?: string }) {
  const l = useLocalized();
  const [input, setInput] = useState(initialInput);
  const [algorithm, setAlgorithm] = useState<Algorithm>('SHA-256');
  const [output, setOutput] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    let current = true;
    if (!input) { setOutput(''); return; }
    crypto.subtle.digest(algorithm, new TextEncoder().encode(input)).then((buffer) => {
      if (current) { setOutput(toHex(buffer)); setError(''); }
    }).catch(() => { if (current) setError(l('No se pudo calcular el hash.', 'Could not calculate the hash.')); });
    return () => { current = false; };
  }, [algorithm, input]);
  return <>
    <ToolHeader title="Hash Generator" description={l('Genera hashes criptográficos localmente mediante Web Crypto.', 'Generate cryptographic hashes locally with Web Crypto.')} />
    <div className="mb-4 inline-flex rounded-md border border-slate-200 p-0.5 dark:border-slate-800">{(['SHA-256','SHA-384','SHA-512'] as Algorithm[]).map((item) => <button key={item} onClick={() => setAlgorithm(item)} className={`rounded px-3.5 py-1.5 font-mono text-sm font-medium transition-colors ${algorithm === item ? 'bg-brand-600 text-white' : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'}`}>{item}</button>)}</div>
    <div className="grid gap-4 xl:grid-cols-2"><section><label className="mb-2 block text-sm font-semibold">{l('Entrada UTF-8', 'UTF-8 input')}</label><textarea className="textarea min-h-64" value={input} onChange={(event) => setInput(event.target.value)} spellCheck={false}/></section><section><div className="mb-2 flex items-center justify-between"><label className="text-sm font-semibold">{l('Hash hexadecimal', 'Hexadecimal hash')}</label><CopyButton value={output}/></div><textarea className="textarea min-h-64" readOnly value={output}/></section></div>
    {error && <div className="mt-3"><ErrorMessage message={error}/></div>}
    <p className="mt-3 text-xs text-slate-500">{l('Un hash no se puede decodificar y no sustituye el almacenamiento seguro de contraseñas.', 'A hash cannot be decoded and is not a replacement for secure password storage.')}</p>
  </>;
}
