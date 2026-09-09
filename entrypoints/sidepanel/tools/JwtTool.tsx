import { AlertTriangle, CircleCheck, Clock3, Eraser, KeyRound } from 'lucide-react';
import { useMemo, useState, type ClipboardEvent } from 'react';
import { decodeJwt } from '@/shared/transforms';
import { CopyButton, EmptyState, ErrorMessage, Stat, ToolHeader } from '@/shared/ui';
import { useLocalized } from '@/shared/i18n';
import { useFieldId } from './converterA11y';

const dateClaim = (value: unknown) => typeof value === 'number' ? new Date(value * 1000).toLocaleString() : null;

export function JwtTool({ initialInput = '' }: { initialInput?: string }) {
  const l = useLocalized();
  const tokenId = useFieldId('jwt-token');
  const [token, setToken] = useState(initialInput);
  const result = useMemo(() => {
    if (!token.trim()) return { decoded: null, error: '' };
    try { return { decoded: decodeJwt(token), error: '' }; } catch (error) { return { decoded: null, error: error instanceof Error ? error.message : l('Token inválido', 'Invalid token') }; }
  }, [token, l]);
  const payload = result.decoded?.payload;
  const exp = typeof payload?.exp === 'number' ? payload.exp * 1000 : null;
  const nbf = typeof payload?.nbf === 'number' ? payload.nbf * 1000 : null;
  const iat = typeof payload?.iat === 'number' ? payload.iat * 1000 : null;
  const now = Date.now();
  const expired = exp !== null && exp < now;
  const notYetAt = Math.max(nbf ?? 0, iat !== null && iat > now ? iat : 0);
  const notYet = !expired && notYetAt > now;
  const expires = exp !== null ? new Date(exp).toLocaleString() : null;
  const insertPasted = (event: ClipboardEvent<HTMLTextAreaElement>) => {
    event.preventDefault();
    const cleaned = event.clipboardData.getData('text').replace(/\s+/g, '');
    const target = event.currentTarget;
    const start = target.selectionStart ?? token.length;
    const end = target.selectionEnd ?? token.length;
    setToken(token.slice(0, start) + cleaned + token.slice(end));
  };

  return <>
    <ToolHeader title={l('Inspector JWT', 'JWT Inspector')} description={l('Decodifica las partes del token y revisa sus claims temporales.', 'Decode token parts and review time-based claims.')} />
    <div className="mb-4 flex gap-3 rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200"><AlertTriangle className="mt-0.5 shrink-0" size={18}/><span>{l('Esta herramienta solo decodifica el token. No verifica la firma ni confirma su autenticidad.', 'This tool only decodes the token. It does not verify its signature or authenticity.')}</span></div>
    <div className="mb-2 flex items-center justify-between"><label htmlFor={tokenId} className="text-sm font-semibold">{l('Token JWT', 'JWT token')}</label><button className="icon-btn" disabled={!token} onClick={() => setToken('')} aria-label={l('Limpiar token', 'Clear token')} title={l('Limpiar token', 'Clear token')}><Eraser size={16}/></button></div><textarea id={tokenId} className="textarea min-h-28" value={token} spellCheck={false} onChange={(event) => setToken(event.target.value)} onPaste={insertPasted} placeholder="eyJhbGciOi…"/>
    {result.error && <div className="mt-3"><ErrorMessage message={result.error}/></div>}
    {result.decoded && <div className="mt-5 space-y-4">
      <div role="status" className={`flex items-center gap-3 rounded-md border p-3 ${expired ? 'border-red-200 bg-red-50 text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300' : notYet ? 'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200' : 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300'}`}>{expired ? <Clock3 size={18}/> : notYet ? <Clock3 size={18}/> : <CircleCheck size={18}/>}<strong>{expired ? `${l('Expiró', 'Expired')}: ${expires}` : notYet ? `${l('Aún no válido hasta', 'Not yet valid until')}: ${new Date(notYetAt).toLocaleString()}` : expires ? `${l('Vigente hasta', 'Valid until')}: ${expires}` : l('El token no declara expiración', 'The token does not declare an expiration')}</strong></div>
      <div className="grid grid-cols-2 gap-2 lg:grid-cols-4"><Stat label={l('Algoritmo', 'Algorithm')} value={String(result.decoded.header.alg ?? '—')}/><Stat label={l('Tipo', 'Type')} value={String(result.decoded.header.typ ?? '—')}/><Stat label={l('Emisor', 'Issuer')} value={String(result.decoded.payload.iss ?? '—')}/><Stat label={l('Audiencia', 'Audience')} value={Array.isArray(result.decoded.payload.aud) ? result.decoded.payload.aud.join(', ') : String(result.decoded.payload.aud ?? '—')}/></div>
      {(['header', 'payload'] as const).map((part) => { const value = JSON.stringify(result.decoded![part], null, 2); return <section className="card p-4" key={part}><div className="mb-3 flex items-center justify-between"><h2 className="font-bold capitalize">{part}</h2><CopyButton value={value}/></div><pre tabIndex={0} aria-label={part === 'header' ? l('Cabecera decodificada', 'Decoded header') : l('Payload decodificado', 'Decoded payload')} className="overflow-auto whitespace-pre-wrap text-sm leading-6 text-slate-700 dark:text-slate-300">{value}</pre>{part === 'payload' && <div className="mt-3 flex flex-wrap gap-2">{(['iat', 'nbf', 'exp'] as const).map((claim) => dateClaim(result.decoded!.payload[claim]) && <span key={claim} className="rounded-lg bg-slate-100 px-2 py-1 text-xs dark:bg-slate-800"><b>{claim}</b>: {dateClaim(result.decoded!.payload[claim])}</span>)}</div>}</section>; })}
      <section className="card p-4"><div className="flex items-center justify-between gap-3"><div className="min-w-0"><h2 className="font-bold">{l('Firma', 'Signature')}</h2><p className="mt-1 truncate font-mono text-xs text-slate-500">{result.decoded.signature}</p></div><CopyButton value={result.decoded.signature}/></div></section>
    </div>}
    {!token && <div className="mt-5"><EmptyState icon={KeyRound} title={l('Pega un token JWT', 'Paste a JWT token')} description={l('Verás su cabecera, payload, firma y estado temporal sin realizar conexiones de red.', 'You will see its header, payload, signature, and time status without any network requests.')}/></div>}
  </>;
}
