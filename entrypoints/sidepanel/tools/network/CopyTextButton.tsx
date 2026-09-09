import { Check, Copy, TriangleAlert } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useLocalized } from '@/shared/i18n';

export function fallbackCopyWithTextarea(value: string): boolean {
  try {
    const area = document.createElement('textarea');
    area.value = value;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand('copy');
    area.remove();
    return ok;
  } catch { return false; }
}

const WARN_OVER_CHARS = 500_000;

export function CopyTextButton({ value, label, compact = false, warnOverChars = WARN_OVER_CHARS }: { value: string; label?: string; compact?: boolean; warnOverChars?: number }) {
  const l = useLocalized();
  const defaultLabel = l('Copiar', 'Copy');
  const copiedLabel = l('Copiado', 'Copied');
  const resolvedLabel = label ?? defaultLabel;
  const [copied, setCopied] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 1600);
    return () => window.clearTimeout(timer);
  }, [copied]);
  const isLarge = value.length > warnOverChars;
  const displayLabel = failed
    ? l('No se pudo copiar', 'Copy failed')
    : copied ? copiedLabel : isLarge ? `${resolvedLabel} (${l('grande', 'large')})` : resolvedLabel;
  const copy = async () => {
    setFailed(false);
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(value);
        setCopied(true);
        return;
      }
      throw new Error('clipboard-unavailable');
    } catch {
      const ok = fallbackCopyWithTextarea(value);
      setCopied(ok);
      setFailed(!ok);
    }
  };
  return <button className={compact ? 'inline-flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-xs font-semibold text-slate-500 transition hover:bg-slate-100 hover:text-brand-700 dark:text-slate-400 dark:hover:bg-white/10 dark:hover:text-white' : 'btn-secondary'} onClick={() => void copy()} title={isLarge ? l('Contenido grande: puede tardar o fallar', 'Large content: may be slow or fail') : resolvedLabel}>{copied ? <Check size={14} aria-hidden /> : failed ? <TriangleAlert size={14} aria-hidden /> : <Copy size={14} aria-hidden />}<span role="status" aria-live="polite">{displayLabel}</span></button>;
}
