import { FileUp, Fingerprint, Type } from 'lucide-react';
import { useEffect, useState } from 'react';
import { CopyButton, EmptyState, ErrorMessage, Stat, ToolHeader } from '@/shared/ui';
import { useLocalized } from '@/shared/i18n';

type Algorithm = 'SHA-256' | 'SHA-384' | 'SHA-512';
type OutputFormat = 'hex' | 'base64';
type FileSource = { name: string; size: number; buffer: ArrayBuffer };
const MAX_FILE_BYTES = 100 * 1024 * 1024;

const toHex = (buffer: ArrayBuffer) => [...new Uint8Array(buffer)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
const toBase64 = (buffer: ArrayBuffer) => {
  let binary = '';
  new Uint8Array(buffer).forEach((byte) => { binary += String.fromCharCode(byte); });
  return btoa(binary);
};

export function HashTool({ initialInput = '' }: { initialInput?: string }) {
  const l = useLocalized();
  const [input, setInput] = useState(initialInput);
  const [file, setFile] = useState<FileSource | null>(null);
  const [algorithm, setAlgorithm] = useState<Algorithm>('SHA-256');
  const [format, setFormat] = useState<OutputFormat>('hex');
  const [output, setOutput] = useState('');
  const [error, setError] = useState('');
  const source = file?.buffer ?? (input ? new TextEncoder().encode(input) : null);
  useEffect(() => {
    let current = true;
    if (!source) { setOutput(''); setError(''); return; }
    crypto.subtle.digest(algorithm, source).then((buffer) => {
      if (current) { setOutput(format === 'hex' ? toHex(buffer) : toBase64(buffer)); setError(''); }
    }).catch(() => { if (current) { setOutput(''); setError(l('No se pudo calcular el hash.', 'Could not calculate the hash.')); } });
    return () => { current = false; };
  }, [algorithm, file, format, input, l]);
  const selectFile = async (selected?: File) => {
    if (!selected) return;
    if (selected.size > MAX_FILE_BYTES) { setError(l('El archivo supera el límite de 100 MiB.', 'The file exceeds the 100 MiB limit.')); return; }
    try { setFile({ name: selected.name, size: selected.size, buffer: await selected.arrayBuffer() }); setError(''); }
    catch { setError(l('No se pudo leer el archivo.', 'Could not read the file.')); }
  };

  return <>
    <ToolHeader title={l('Generador de hash', 'Hash Generator')} description={l('Genera huellas SHA de texto o archivos localmente mediante Web Crypto.', 'Generate SHA fingerprints for text or files locally with Web Crypto.')} />
    <div className="mb-5 flex flex-wrap items-center justify-between gap-3"><div className="segmented">{(['SHA-256','SHA-384','SHA-512'] as Algorithm[]).map((item) => <button key={item} onClick={() => setAlgorithm(item)} className={`segmented-btn font-mono ${algorithm === item ? 'segmented-btn-active' : ''}`}>{item}</button>)}</div><div className="segmented">{(['hex','base64'] as OutputFormat[]).map((item) => <button key={item} onClick={() => setFormat(item)} className={`segmented-btn uppercase ${format === item ? 'segmented-btn-active' : ''}`}>{item}</button>)}</div></div>
    <div className="grid gap-4 xl:grid-cols-2"><section className="space-y-3"><div className="flex items-center justify-between"><label className="text-sm font-semibold">{file ? l('Archivo', 'File') : l('Entrada UTF-8', 'UTF-8 input')}</label><label className="btn-secondary"><FileUp size={16}/>{l('Elegir archivo', 'Choose file')}<input className="hidden" type="file" onChange={(event) => void selectFile(event.target.files?.[0])}/></label></div>{file ? <div className="card p-4"><div className="flex items-start justify-between gap-4"><div className="min-w-0"><p className="truncate font-medium">{file.name}</p><p className="mt-1 text-xs text-slate-500">{file.size.toLocaleString()} bytes</p></div><button className="btn-secondary" onClick={() => setFile(null)}><Type size={16}/>{l('Usar texto', 'Use text')}</button></div></div> : <textarea className="textarea min-h-64" value={input} onChange={(event) => setInput(event.target.value)} spellCheck={false} placeholder={l('Escribe el contenido que quieres resumir…', 'Enter the content you want to hash…')}/>}</section><section><div className="mb-2 flex items-center justify-between"><label className="text-sm font-semibold">{algorithm} · {format.toUpperCase()}</label><CopyButton value={output}/></div>{output ? <textarea className="textarea min-h-64" readOnly value={output}/> : <EmptyState icon={Fingerprint} title={l('Sin hash todavía', 'No hash yet')} description={l('Escribe texto o selecciona un archivo para generar su huella.', 'Type text or choose a file to generate its fingerprint.')}/>}</section></div>
    {error && <div className="mt-3"><ErrorMessage message={error}/></div>}
    <div className="mt-4 grid grid-cols-2 gap-2"><Stat label={l('Fuente', 'Source')} value={file ? l('Archivo', 'File') : l('Texto UTF-8', 'UTF-8 text')}/><Stat label={l('Tamaño', 'Size')} value={`${file?.size ?? new TextEncoder().encode(input).length} bytes`}/></div>
    <p className="mt-3 text-xs text-slate-500">{l('Un hash no se puede decodificar y no sustituye el almacenamiento seguro de contraseñas.', 'A hash cannot be decoded and is not a replacement for secure password storage.')}</p>
  </>;
}
