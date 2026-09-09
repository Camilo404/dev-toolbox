import type { ReactNode } from 'react';
import { useLocalized } from '@/shared/i18n';

export const MAX_HIGHLIGHT_CHARS = 200_000;

export function CodeBlock({ value, minHeight = true, label }: { value: string; minHeight?: boolean; label?: string }) {
  return <pre tabIndex={0} role="region" aria-label={label ?? 'Code'} className={`${minHeight ? 'min-h-28' : ''} max-h-[55vh] overflow-auto whitespace-pre-wrap break-all rounded-xl bg-[#0b0f17] p-3.5 font-mono text-xs leading-6 text-slate-200 shadow-inner`}>{value}</pre>;
}

export function JsonCode({ value, label }: { value: string; label?: string }) {
  const l = useLocalized();
  if (value.length > MAX_HIGHLIGHT_CHARS) {
    return <div className="space-y-2">
      <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200">{l('vista sin resaltado: payload demasiado grande', 'highlighting disabled for large payload')}</p>
      <CodeBlock value={value} label={label ?? 'JSON'} />
    </div>;
  }
  let formatted: string;
  try { formatted = JSON.stringify(JSON.parse(value), null, 2); } catch { return <CodeBlock value={value} label={label ?? 'JSON'} />; }
  const tokens: ReactNode[] = [];
  const expression = /("(?:\\.|[^"\\])*")(\s*:)?|(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)|\b(true|false)\b|\bnull\b/g;
  let end = 0;
  let index = 0;
  for (const match of formatted.matchAll(expression)) {
    const start = match.index ?? 0;
    if (start > end) tokens.push(formatted.slice(end, start));
    const [token, string, colon, number, boolean] = match;
    const color = colon ? 'text-violet-300' : string ? 'text-emerald-300' : number ? 'text-sky-300' : boolean ? 'text-amber-300' : 'text-pink-300';
    tokens.push(<span className={color} key={`tok-${index}`}>{token}</span>);
    index += 1;
    end = start + token.length;
  }
  if (end < formatted.length) tokens.push(formatted.slice(end));
  return <pre tabIndex={0} role="region" aria-label={label ?? 'JSON'} className="min-h-48 max-h-[55vh] overflow-auto whitespace-pre rounded-xl bg-[#0b0f17] p-3.5 font-mono text-xs leading-6 text-slate-300 shadow-inner" style={{ overflowWrap: 'anywhere' }}>{tokens}</pre>;
}
