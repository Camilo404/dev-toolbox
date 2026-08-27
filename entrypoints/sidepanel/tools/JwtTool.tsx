import { AlertTriangle, CircleCheck, Clock3 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { decodeJwt } from '@/shared/transforms';
import { CopyButton, ErrorMessage, ToolHeader } from '@/shared/ui';
import { useLocalized } from '@/shared/i18n';

const dateClaim = (value: unknown) => typeof value === 'number' ? new Date(value * 1000).toLocaleString() : null;

export function JwtTool({ initialInput = '' }: { initialInput?: string }) {
  const l = useLocalized();
  const [token, setToken] = useState(initialInput);
  const result = useMemo(() => {
    if (!token.trim()) return { decoded: null, error: '' };
    try { return { decoded: decodeJwt(token), error: '' }; } catch (error) { return { decoded: null, error: error instanceof Error ? error.message : l('Token inválido', 'Invalid token') }; }
  }, [token, l]);
  const expires = result.decoded ? dateClaim(result.decoded.payload.exp) : null;
  const expired = result.decoded && typeof result.decoded.payload.exp === 'number' ? result.decoded.payload.exp * 1000 < Date.now() : false;

  return <>
    <ToolHeader title="JWT Inspector" description={l('Decodifica las partes del token y revisa sus claims temporales.', 'Decode token parts and review time-based claims.')} />
    <div className="mb-4 flex gap-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200"><AlertTriangle className="mt-0.5 shrink-0" size={18}/><span>{l('Esta herramienta solo decodifica el token. No verifica la firma ni confirma su autenticidad.', 'This tool only decodes the token. It does not verify its signature or authenticity.')}</span></div>
    <label className="mb-2 block text-sm font-semibold">JWT token</label><textarea className="textarea min-h-28" value={token} spellCheck={false} onChange={(event) => setToken(event.target.value)} placeholder="eyJhbGciOi…"/>
    {result.error && <div className="mt-3"><ErrorMessage message={result.error}/></div>}
    {result.decoded && <div className="mt-5 space-y-4">
      <div className={`flex items-center gap-3 rounded-xl border p-3 ${expired ? 'border-red-200 bg-red-50 text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300' : 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300'}`}>{expired ? <Clock3 size={18}/> : <CircleCheck size={18}/>}<strong>{expires ? `${expired ? l('Expiró', 'Expired') : l('Vigente hasta', 'Valid until')}: ${expires}` : l('El token no declara expiración', 'The token does not declare an expiration')}</strong></div>
      {(['header', 'payload'] as const).map((part) => { const value = JSON.stringify(result.decoded![part], null, 2); return <section className="card p-4" key={part}><div className="mb-3 flex items-center justify-between"><h2 className="font-bold capitalize">{part}</h2><CopyButton value={value}/></div><pre className="overflow-auto whitespace-pre-wrap text-sm leading-6 text-slate-700 dark:text-slate-300">{value}</pre>{part === 'payload' && <div className="mt-3 flex flex-wrap gap-2">{(['iat','nbf','exp'] as const).map((claim) => dateClaim(result.decoded!.payload[claim]) && <span key={claim} className="rounded-lg bg-slate-100 px-2 py-1 text-xs dark:bg-slate-800"><b>{claim}</b>: {dateClaim(result.decoded!.payload[claim])}</span>)}</div>}</section>; })}
    </div>}
  </>;
}
