import { Clock3, CopyPlus, RefreshCw, TimerReset } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { classifyTimestamp, timestampToDate } from '@/shared/transforms';
import { CopyButton, ErrorMessage, SectionHeader, Stat, ToolHeader } from '@/shared/ui';
import { useLocalized } from '@/shared/i18n';
import { segmentedButtonProps, segmentedGroupProps, useFieldId } from './converterA11y';

const toLocalInputValue = (date: Date) => new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);

const unixValue = (dateInput: string) => {
  const value = new Date(dateInput).getTime();
  return Number.isFinite(value) ? { seconds: Math.floor(value / 1000), milliseconds: value } : null;
};

const bytesToUuid = (bytes: Uint8Array) => {
  const hex = [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
};

const randomUuidV7 = () => {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  const now = BigInt(Date.now());
  bytes[0] = Number((now >> 40n) & 255n);
  bytes[1] = Number((now >> 32n) & 255n);
  bytes[2] = Number((now >> 24n) & 255n);
  bytes[3] = Number((now >> 16n) & 255n);
  bytes[4] = Number((now >> 8n) & 255n);
  bytes[5] = Number(now & 255n);
  bytes[6] = (bytes[6]! & 0x0f) | 0x70;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  return bytesToUuid(bytes);
};

type UuidVersion = 'v4' | 'v7';

const decodeUuid = (value: string, l: (es: string, en: string) => string) => {
  if (!value.trim()) return { info: null, error: '' };
  const clean = value.trim().replaceAll('-', '');
  if (!/^[0-9a-fA-F]{32}$/.test(clean)) return { info: null, error: l('No es un UUID válido (32 dígitos hexadecimales).', 'Not a valid UUID (32 hexadecimal digits).') };
  const version = parseInt(clean[12]!, 16);
  const variantBits = parseInt(clean[16]!, 16);
  const variant = variantBits < 8 ? l('NCS (reservado)', 'NCS (reserved)') : variantBits < 12 ? 'RFC 4122' : variantBits < 14 ? 'Microsoft (reservado)' : l('Reservado (futuro)', 'Reserved (future)');
  let timestamp: string | null = null;
  if (version === 7) {
    timestamp = new Date(Number(BigInt(`0x${clean.slice(0, 12)}`))).toLocaleString();
  } else if (version === 1) {
    const intervals = BigInt(`0x${clean.slice(12, 16)}`) & 0x0fffn;
    const full = (intervals << 48n) | (BigInt(`0x${clean.slice(8, 12)}`) << 32n) | BigInt(`0x${clean.slice(0, 8)}`);
    timestamp = new Date(Number(full / 10000n) - 12219292800000).toLocaleString();
  }
  return { info: { version: String(version), variant, timestamp: timestamp ?? '—' }, error: '' };
};

export function TimeUuidTool({ initialInput }: { initialInput?: string }) {
  const l = useLocalized();
  const timestampId = useFieldId('time-timestamp');
  const dateInputId = useFieldId('time-date');
  const amountId = useFieldId('uuid-amount');
  const amountHintId = useFieldId('uuid-amount-hint');
  const decodeId = useFieldId('uuid-decode');
  const copyAllRef = useRef<HTMLDivElement>(null);
  const [timestamp, setTimestamp] = useState(() => initialInput ?? String(Math.floor(Date.now() / 1000)));
  const [dateInput, setDateInput] = useState(() => toLocalInputValue(new Date()));
  const [amount, setAmount] = useState(3);
  const [uuidVersion, setUuidVersion] = useState<UuidVersion>('v4');
  const [uuids, setUuids] = useState<string[]>(() => Array.from({ length: 3 }, () => crypto.randomUUID()));
  const [uuidToDecode, setUuidToDecode] = useState('');
  const parsed = useMemo(() => {
    try { return { date: timestampToDate(timestamp), error: '' }; }
    catch (error) { return { date: null, error: error instanceof Error ? error.message : l('Fecha inválida', 'Invalid date') }; }
  }, [timestamp, l]);
  const decodedUuid = useMemo(() => decodeUuid(uuidToDecode, l), [uuidToDecode, l]);
  const localUnix = unixValue(dateInput);
  const generate = () => {
    setUuids(Array.from({ length: amount }, () => uuidVersion === 'v7' ? randomUuidV7() : crypto.randomUUID()));
    copyAllRef.current?.querySelector('button')?.focus();
  };
  const setNow = () => {
    const now = new Date();
    setTimestamp(String(Math.floor(now.getTime() / 1000)));
    setDateInput(toLocalInputValue(now));
  };

  return <>
    <ToolHeader title={l('Tiempo y UUID', 'Time & UUID')} description={l('Convierte timestamps con precisión y genera identificadores UUID v4 seguros.', 'Convert timestamps precisely and generate secure UUID v4 identifiers.')} actions={<button className="btn-secondary" onClick={setNow}><TimerReset size={16}/>{l('Sincronizar ahora', 'Sync now')}</button>}/>
    <div className="grid gap-5 xl:grid-cols-2">
      <section className="card space-y-5 p-5">
        <SectionHeader title={l('Conversor Unix', 'Unix converter')} description={l('Detecta automáticamente segundos o milisegundos.', 'Automatically detects seconds or milliseconds.')} action={<Clock3 size={18} className="text-slate-400"/>}/>
        <div><label htmlFor={timestampId} className="mb-2 block text-sm font-semibold">Unix timestamp</label><div className="flex gap-2"><input id={timestampId} className="field font-mono" inputMode="numeric" value={timestamp} onChange={(event) => setTimestamp(event.target.value.trim())}/><button className="btn-secondary" onClick={() => setTimestamp(String(Math.floor(Date.now() / 1000)))}>{l('Ahora', 'Now')}</button></div></div>
        {parsed.error && <ErrorMessage message={parsed.error}/>}
        {parsed.date && <><div className="grid gap-2 sm:grid-cols-2"><Stat label="ISO 8601" value={parsed.date.toISOString()}/><Stat label={l('Zona local', 'Local time')} value={parsed.date.toLocaleString()}/><Stat label="UTC" value={parsed.date.toUTCString()}/><Stat label={l('Formato detectado', 'Detected format')} value={classifyTimestamp(timestamp) === 'milliseconds' ? l('Milisegundos', 'Milliseconds') : l('Segundos', 'Seconds')}/></div><div className="flex flex-wrap gap-2"><CopyButton value={parsed.date.toISOString()} label={l('Copiar ISO', 'Copy ISO')}/><CopyButton value={String(parsed.date.getTime())} label={l('Copiar ms', 'Copy ms')}/></div></>}
        <div className="border-t border-slate-200 pt-5 dark:border-slate-800"><label htmlFor={dateInputId} className="mb-2 block text-sm font-semibold">{l('Fecha local a Unix', 'Local date to Unix')}</label><input id={dateInputId} className="field" type="datetime-local" value={dateInput} onChange={(event) => setDateInput(event.target.value)}/>{localUnix ? <div className="mt-3 grid grid-cols-2 gap-2"><Stat label={l('Segundos', 'Seconds')} value={localUnix.seconds}/><Stat label={l('Milisegundos', 'Milliseconds')} value={localUnix.milliseconds}/></div> : <p className="mt-2 text-xs text-red-600">{l('Selecciona una fecha válida.', 'Select a valid date.')}</p>}</div>
      </section>
      <section className="card h-fit space-y-4 p-5">
        <SectionHeader title={uuidVersion === 'v7' ? 'UUID v7' : 'UUID v4'} description={l('Generados con crypto del navegador (v4 aleatorio o v7 con timestamp).', 'Generated with browser crypto (random v4 or timestamped v7).')} action={<CopyPlus size={18} className="text-slate-400"/>}/>
        <div className="segmented w-fit" {...segmentedGroupProps(l('Versión UUID', 'UUID version'))}>{(['v4', 'v7'] as UuidVersion[]).map((item) => <button key={item} onClick={() => setUuidVersion(item)} className={`segmented-btn font-mono uppercase ${uuidVersion === item ? 'segmented-btn-active' : ''}`} {...segmentedButtonProps(uuidVersion === item)}>{item}</button>)}</div>
        <div className="flex flex-wrap gap-2"><div><label className="sr-only" htmlFor={amountId}>{l('Cantidad', 'Amount')}</label><input id={amountId} aria-describedby={amountHintId} className="field w-24" type="number" min="1" max="50" value={amount} onChange={(event) => setAmount(Math.max(1, Math.min(50, Number(event.target.value) || 1)))}/></div><button className="btn-primary" onClick={generate}><RefreshCw size={16}/>{l('Generar', 'Generate')}</button><div ref={copyAllRef}><CopyButton value={uuids.join('\n')} label={l('Copiar todos', 'Copy all')}/></div></div>
        <p id={amountHintId} className="text-xs text-slate-500">{l('Entre 1 y 50 UUID por tanda.', 'Between 1 and 50 UUIDs per batch.')}</p>
        <div className="code-output max-h-[28rem]"><ol className="space-y-1">{uuids.map((uuid, index) => <li className="flex gap-3" key={uuid}><span className="w-5 select-none text-right text-slate-400">{index + 1}</span><span className="break-all">{uuid}</span></li>)}</ol></div>
        <div className="border-t border-slate-200 pt-4 dark:border-slate-800"><label htmlFor={decodeId} className="mb-2 block text-sm font-semibold">{l('Decodificar UUID', 'Decode UUID')}</label><input id={decodeId} className="field font-mono" spellCheck={false} value={uuidToDecode} onChange={(event) => setUuidToDecode(event.target.value)} placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"/>{decodedUuid.error && <div className="mt-2"><ErrorMessage message={decodedUuid.error}/></div>}{decodedUuid.info && <div className="mt-3 grid grid-cols-3 gap-2"><Stat label={l('Versión', 'Version')} value={decodedUuid.info.version}/><Stat label={l('Variante', 'Variant')} value={decodedUuid.info.variant}/><Stat label={l('Timestamp', 'Timestamp')} value={decodedUuid.info.timestamp}/></div>}</div>
      </section>
    </div>
  </>;
}
