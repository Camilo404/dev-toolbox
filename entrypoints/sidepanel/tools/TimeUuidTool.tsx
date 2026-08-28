import { Clock3, CopyPlus, RefreshCw, TimerReset } from 'lucide-react';
import { useMemo, useState } from 'react';
import { timestampToDate } from '@/shared/transforms';
import { CopyButton, ErrorMessage, SectionHeader, Stat, ToolHeader } from '@/shared/ui';
import { useLocalized } from '@/shared/i18n';

const unixValue = (dateInput: string) => {
  const value = new Date(dateInput).getTime();
  return Number.isFinite(value) ? { seconds: Math.floor(value / 1000), milliseconds: value } : null;
};

export function TimeUuidTool({ initialInput }: { initialInput?: string }) {
  const l = useLocalized();
  const [timestamp, setTimestamp] = useState(() => initialInput ?? String(Math.floor(Date.now() / 1000)));
  const [dateInput, setDateInput] = useState(() => new Date(Date.now() - new Date().getTimezoneOffset() * 60_000).toISOString().slice(0, 16));
  const [amount, setAmount] = useState(3);
  const [uuids, setUuids] = useState(() => Array.from({ length: 3 }, () => crypto.randomUUID()));
  const parsed = useMemo(() => {
    try { return { date: timestampToDate(timestamp), error: '' }; }
    catch (error) { return { date: null, error: error instanceof Error ? error.message : l('Fecha inválida', 'Invalid date') }; }
  }, [timestamp, l]);
  const localUnix = unixValue(dateInput);
  const generate = () => setUuids(Array.from({ length: amount }, () => crypto.randomUUID()));
  const setNow = () => {
    const now = new Date();
    setTimestamp(String(Math.floor(now.getTime() / 1000)));
    setDateInput(new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 16));
  };

  return <>
    <ToolHeader title={l('Tiempo y UUID', 'Time & UUID')} description={l('Convierte timestamps con precisión y genera identificadores UUID v4 seguros.', 'Convert timestamps precisely and generate secure UUID v4 identifiers.')} actions={<button className="btn-secondary" onClick={setNow}><TimerReset size={16}/>{l('Sincronizar ahora', 'Sync now')}</button>}/>
    <div className="grid gap-5 xl:grid-cols-2">
      <section className="card space-y-5 p-5">
        <SectionHeader title={l('Conversor Unix', 'Unix converter')} description={l('Detecta automáticamente segundos o milisegundos.', 'Automatically detects seconds or milliseconds.')} action={<Clock3 size={18} className="text-slate-400"/>}/>
        <div><label className="mb-2 block text-sm font-semibold">Unix timestamp</label><div className="flex gap-2"><input className="field font-mono" inputMode="numeric" value={timestamp} onChange={(event) => setTimestamp(event.target.value.trim())}/><button className="btn-secondary" onClick={() => setTimestamp(String(Math.floor(Date.now() / 1000)))}>{l('Ahora', 'Now')}</button></div></div>
        {parsed.error && <ErrorMessage message={parsed.error}/>}
        {parsed.date && <><div className="grid gap-2 sm:grid-cols-2"><Stat label="ISO 8601" value={parsed.date.toISOString()}/><Stat label={l('Zona local', 'Local time')} value={parsed.date.toLocaleString()}/><Stat label="UTC" value={parsed.date.toUTCString()}/><Stat label={l('Formato detectado', 'Detected format')} value={Math.abs(Number(timestamp)) < 100_000_000_000 ? l('Segundos', 'Seconds') : l('Milisegundos', 'Milliseconds')}/></div><div className="flex flex-wrap gap-2"><CopyButton value={parsed.date.toISOString()} label={l('Copiar ISO', 'Copy ISO')}/><CopyButton value={String(parsed.date.getTime())} label={l('Copiar ms', 'Copy ms')}/></div></>}
        <div className="border-t border-slate-200 pt-5 dark:border-slate-800"><label className="mb-2 block text-sm font-semibold">{l('Fecha local a Unix', 'Local date to Unix')}</label><input className="field" type="datetime-local" value={dateInput} onChange={(event) => setDateInput(event.target.value)}/>{localUnix ? <div className="mt-3 grid grid-cols-2 gap-2"><Stat label={l('Segundos', 'Seconds')} value={localUnix.seconds}/><Stat label={l('Milisegundos', 'Milliseconds')} value={localUnix.milliseconds}/></div> : <p className="mt-2 text-xs text-red-600">{l('Selecciona una fecha válida.', 'Select a valid date.')}</p>}</div>
      </section>
      <section className="card h-fit space-y-4 p-5">
        <SectionHeader title="UUID v4" description={l('Generados con crypto.randomUUID del navegador.', 'Generated with the browser crypto.randomUUID API.')} action={<CopyPlus size={18} className="text-slate-400"/>}/>
        <div className="flex flex-wrap gap-2"><label className="sr-only" htmlFor="uuid-amount">{l('Cantidad', 'Amount')}</label><input id="uuid-amount" className="field w-24" type="number" min="1" max="50" value={amount} onChange={(event) => setAmount(Math.max(1, Math.min(50, Number(event.target.value) || 1)))}/><button className="btn-primary" onClick={generate}><RefreshCw size={16}/>{l('Generar', 'Generate')}</button><CopyButton value={uuids.join('\n')} label={l('Copiar todos', 'Copy all')}/></div>
        <div className="code-output max-h-[28rem]"><ol className="space-y-1">{uuids.map((uuid, index) => <li className="flex gap-3" key={uuid}><span className="w-5 select-none text-right text-slate-400">{index + 1}</span><span className="break-all">{uuid}</span></li>)}</ol></div>
      </section>
    </div>
  </>;
}
