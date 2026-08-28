import { Check, Copy } from 'lucide-react';
import { useEffect, useState } from 'react';

export function CopyTextButton({ value, label = 'Copiar', compact = false }: { value: string; label?: string; compact?: boolean }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 1600);
    return () => window.clearTimeout(timer);
  }, [copied]);
  const copy = async () => {
    try { await navigator.clipboard.writeText(value); setCopied(true); } catch { setCopied(false); }
  };
  return <button className={compact ? 'inline-flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-xs font-semibold text-slate-500 transition hover:bg-slate-100 hover:text-brand-700 dark:text-slate-400 dark:hover:bg-white/10 dark:hover:text-white' : 'btn-secondary'} onClick={() => void copy()} title={label}>{copied ? <Check size={14}/> : <Copy size={14}/>}<span>{copied ? 'Copiado' : label}</span></button>;
}
