import { Check, Clipboard, Moon, Sun } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import type { Theme } from './types';
import type { LanguagePreference } from './types';
import { resolveLanguage, useTranslation } from './i18n';

export function CopyButton({ value, label = 'Copiar' }: { value: string; label?: string }) {
  const t = useTranslation();
  const [copied, setCopied] = useState(false);
  const [failed, setFailed] = useState(false);
  const copy = async () => {
    try { await navigator.clipboard.writeText(value); setCopied(true); setFailed(false); }
    catch { setFailed(true); setCopied(false); }
  };
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1600);
    return () => clearTimeout(timer);
  }, [copied]);

  return <button className="btn-secondary" onClick={copy} disabled={!value} title={failed ? t('common.clipboardError') : undefined}>{copied ? <Check size={16} /> : <Clipboard size={16} />}{failed ? t('common.copyError') : copied ? t('common.copied') : label === 'Copiar' ? t('common.copy') : label}</button>;
}

export function ThemeButton({ theme, onChange }: { theme: Theme; onChange: (theme: Theme) => void }) {
  const t = useTranslation();
  const isDark = theme === 'dark' || (theme === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  return (
    <button className="icon-btn" aria-label={isDark ? t('common.lightTheme') : t('common.darkTheme')} onClick={() => onChange(isDark ? 'light' : 'dark')}>
      {isDark ? <Sun size={18} /> : <Moon size={18} />}
    </button>
  );
}

export function LanguageButton({ language, onChange }: { language: LanguagePreference; onChange: (language: LanguagePreference) => void }) {
  const current = resolveLanguage(language);
  return <button className="btn-secondary px-2.5 text-xs font-bold" onClick={() => onChange(current === 'es' ? 'en' : 'es')} aria-label="Switch between Spanish and English">{current.toUpperCase()}</button>;
}

export function ToolHeader({ title, description, actions }: { title: string; description: string; actions?: ReactNode }) {
  return (
    <header className="mb-6 flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-5 dark:border-slate-800">
      <div className="max-w-2xl">
        <h1 className="font-mono text-lg font-semibold tracking-tight text-slate-900 dark:text-white">{title}</h1>
        <p className="mt-1.5 text-sm leading-6 text-slate-500 dark:text-slate-400">{description}</p>
      </div>
      {actions}
    </header>
  );
}

export function ErrorMessage({ message }: { message: string }) {
  return <div role="alert" className="rounded-md border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-900/70 dark:bg-red-950/40 dark:text-red-300">{message}</div>;
}
