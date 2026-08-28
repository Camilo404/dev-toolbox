import type { ReactNode } from 'react';

export function CodeBlock({ value, minHeight = true }: { value: string; minHeight?: boolean }) {
  return <pre className={`${minHeight ? 'min-h-28' : ''} max-h-[55vh] overflow-auto whitespace-pre-wrap break-all rounded-xl bg-[#0b0f17] p-3.5 font-mono text-xs leading-6 text-slate-200 shadow-inner`}>{value}</pre>;
}

export function JsonCode({ value }: { value: string }) {
  let formatted: string;
  try { formatted = JSON.stringify(JSON.parse(value), null, 2); } catch { return <CodeBlock value={value}/>; }
  const tokens: ReactNode[] = [];
  const expression = /("(?:\\.|[^"\\])*")(\s*:)?|(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)|\b(true|false)\b|\bnull\b/g;
  let end = 0;
  for (const match of formatted.matchAll(expression)) {
    const index = match.index ?? 0;
    if (index > end) tokens.push(formatted.slice(end, index));
    const [token, string, colon, number, boolean] = match;
    const color = colon ? 'text-violet-300' : string ? 'text-emerald-300' : number ? 'text-sky-300' : boolean ? 'text-amber-300' : 'text-pink-300';
    tokens.push(<span className={color} key={`${index}-${token}`}>{token}</span>);
    end = index + token.length;
  }
  if (end < formatted.length) tokens.push(formatted.slice(end));
  return <pre className="min-h-48 max-h-[55vh] overflow-auto whitespace-pre rounded-xl bg-[#0b0f17] p-3.5 font-mono text-xs leading-6 text-slate-300 shadow-inner">{tokens}</pre>;
}
