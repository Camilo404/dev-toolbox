import { FileUp, Fingerprint, Type } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { formatBytes } from '@/shared/format';
import { CopyButton, EmptyState, ErrorMessage, Stat, ToolHeader } from '@/shared/ui';
import { useLanguage, useLocalized } from '@/shared/i18n';
import { segmentedButtonProps, segmentedGroupProps, useFieldId } from './converterA11y';

type Algorithm = 'SHA-256' | 'SHA-384' | 'SHA-512';
type OutputFormat = 'hex' | 'base64';
type FileSource = { name: string; size: number; buffer: ArrayBuffer };
const MAX_FILE_BYTES = 100 * 1024 * 1024;
const CHUNK = 0x8000;

const toHex = (buffer: ArrayBuffer) => [...new Uint8Array(buffer)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
const toBase64 = (buffer: ArrayBuffer) => {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let index = 0; index < bytes.length; index += CHUNK) binary += String.fromCharCode(...bytes.subarray(index, index + CHUNK));
  return btoa(binary);
};

export function HashTool({ initialInput = '' }: { initialInput?: string }) {
  const l = useLocalized();
  const language = useLanguage();
  const inputId = useFieldId('hash-input');
  const outputId = useFieldId('hash-output');
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [input, setInput] = useState(initialInput);
  const [file, setFile] = useState<FileSource | null>(null);
  const [algorithm, setAlgorithm] = useState<Algorithm>('SHA-256');
  const [format, setFormat] = useState<OutputFormat>('hex');
  const [output, setOutput] = useState('');
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const source = useMemo(() => file?.buffer ?? (input ? new TextEncoder().encode(input) : null), [file, input]);
  useEffect(() => {
    let current = true;
    if (!source) { setOutput(''); setError(''); setPending(false); return; }
    setPending(true);
    crypto.subtle.digest(algorithm, source).then((buffer) => {
      if (current) { setOutput(format === 'hex' ? toHex(buffer) : toBase64(buffer)); setError(''); setPending(false); }
    }).catch(() => { if (current) { setOutput(''); setError(l('No se pudo calcular el hash.', 'Could not calculate the hash.')); setPending(false); } });
    return () => { current = false; };
  }, [algorithm, format, source, l]);
  const selectFile = async (selected?: File) => {
    if (!selected) return;
    if (selected.size > MAX_FILE_BYTES) { setError(l('El archivo supera el límite de 100 MiB.', 'The file exceeds the 100 MiB limit.')); return; }
    try { setFile({ name: selected.name, size: selected.size, buffer: await selected.arrayBuffer() }); setError(''); }
    catch { setError(l('No se pudo leer el archivo.', 'Could not read the file.')); }
  };

  return <>
    <ToolHeader title={l('Generador de hash', 'Hash Generator')} description={l('Genera huellas SHA de texto o archivos localmente mediante Web Crypto.', 'Generate SHA fingerprints for text or files locally with Web Crypto.')} />
    <div className="mb-5 flex flex-wrap items-center justify-between gap-3"><div className="segmented" {...segmentedGroupProps(l('Algoritmo', 'Algorithm'))}>{(['SHA-256', 'SHA-384', 'SHA-512'] as Algorithm[]).map((item) => <button key={item} onClick={() => setAlgorithm(item)} className={`segmented-btn font-mono ${algorithm === item ? 'segmented-btn-active' : ''}`} {...segmentedButtonProps(algorithm === item)}>{item}</button>)}</div><div className="segmented" {...segmentedGroupProps(l('Formato', 'Format'))}>{(['hex', 'base64'] as OutputFormat[]).map((item) => <button key={item} onClick={() => setFormat(item)} className={`segmented-btn uppercase ${format === item ? 'segmented-btn-active' : ''}`} {...segmentedButtonProps(format === item)}>{item}</button>)}</div></div>
    <div className="grid gap-4 xl:grid-cols-2"><section className="space-y-3"><div className="flex items-center justify-between"><label htmlFor={inputId} className="text-sm font-semibold">{file ? l('Archivo', 'File') : l('Entrada UTF-8', 'UTF-8 input')}</label><div><input ref={fileInputRef} className="hidden" type="file" onChange={(event) => void selectFile(event.target.files?.[0])}/><button className="btn-secondary" onClick={() => fileInputRef.current?.click()}><FileUp size={16}/>{l('Elegir archivo', 'Choose file')}</button></div></div>{file && <div className="card p-4"><div className="flex items-start justify-between gap-4"><div className="min-w-0"><p className="truncate font-medium">{file.name}</p><p className="mt-1 text-xs text-slate-500">{file.size.toLocaleString(language)} bytes</p></div><button className="btn-secondary" onClick={() => setFile(null)}><Type size={16}/>{l('Usar texto', 'Use text')}</button></div></div>}<textarea id={inputId} className="textarea min-h-64" value={input} disabled={!!file} onChange={(event) => setInput(event.target.value)} spellCheck={false} placeholder={l('Escribe el contenido que quieres resumir…', 'Enter the content you want to hash…')}/>{file && <p role="status" className="text-xs text-slate-500">{l('La entrada de texto está en pausa mientras hay un archivo adjunto. Tu texto se conserva.', 'Text input is paused while a file is attached. Your text is preserved.')}</p>}</section><section><div className="mb-2 flex items-center justify-between"><label htmlFor={outputId} className="text-sm font-semibold">{algorithm} · {format.toUpperCase()}</label><CopyButton value={output}/></div>{pending ? <div role="status" aria-busy="true" className="grid min-h-64 place-items-center rounded-lg border border-slate-200 dark:border-slate-800"><p className="flex items-center gap-2 text-sm text-slate-500"><span aria-hidden="true" className="inline-block size-4 animate-spin rounded-full border-2 border-slate-300 border-t-brand-600"/>{l('Calculando hash…', 'Calculating hash…')}</p></div> : output ? <textarea id={outputId} className="textarea min-h-64" readOnly value={output}/> : <EmptyState icon={Fingerprint} title={l('Sin hash todavía', 'No hash yet')} description={l('Escribe texto o selecciona un archivo para generar su huella.', 'Type text or choose a file to generate its fingerprint.')}/>}</section></div>
    {error && <div className="mt-3"><ErrorMessage message={error}/></div>}
    <div className="mt-4 grid grid-cols-2 gap-2"><Stat label={l('Fuente', 'Source')} value={file ? l('Archivo', 'File') : l('Texto UTF-8', 'UTF-8 text')}/><Stat label={l('Tamaño', 'Size')} value={formatBytes(file?.size ?? new TextEncoder().encode(input).length)}/></div>
    <p className="mt-3 text-xs text-slate-500">{l('Un hash no se puede decodificar y no sustituye el almacenamiento seguro de contraseñas.', 'A hash cannot be decoded and is not a replacement for secure password storage.')}</p>
  </>;
}
