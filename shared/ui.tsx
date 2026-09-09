import { Check, Clipboard, Inbox, Monitor, Moon, Sun, type LucideIcon } from 'lucide-react';
import { Component, useEffect, useState, type ReactNode } from 'react';
import type { Theme } from './types';
import type { LanguagePreference } from './types';
import { createTranslator, LanguageContext, resolveLanguage, useTranslation } from './i18n';
import type { TranslationKey } from './i18n';

export function CopyButton({ value, label }: { value: string; label?: string }) {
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

  return <button className="btn-secondary" onClick={copy} disabled={!value} title={failed ? t('common.clipboardError') : undefined}>{copied ? <Check size={16} /> : <Clipboard size={16} />}{failed ? t('common.copyError') : copied ? t('common.copied') : (label ?? t('common.copy'))}<span className="sr-only" role="status" aria-live="polite">{copied ? t('common.copied') : failed ? t('common.copyError') : ''}</span></button>;
}

// Tema e idioma ciclan por tres estados: seguir al sistema es un valor tan
// elegible como los otros dos, y un interruptor de dos posiciones lo perdía
// para siempre en el primer clic.
const THEME_ORDER: Theme[] = ['system', 'light', 'dark'];
const THEME_ICON: Record<Theme, LucideIcon> = { system: Monitor, light: Sun, dark: Moon };
const THEME_LABEL: Record<Theme, TranslationKey> = { system: 'common.themeSystem', light: 'common.themeLight', dark: 'common.themeDark' };

const LANGUAGE_ORDER: LanguagePreference[] = ['system', 'es', 'en'];
const LANGUAGE_LABEL: Record<LanguagePreference, TranslationKey> = { system: 'common.languageAuto', es: 'common.languageEs', en: 'common.languageEn' };

const nextIn = <T,>(order: T[], current: T): T => order[(order.indexOf(current) + 1) % order.length]!;

export function ThemeButton({ theme, onChange }: { theme: Theme; onChange: (theme: Theme) => void }) {
  const t = useTranslation();
  const next = nextIn(THEME_ORDER, theme);
  const Icon = THEME_ICON[theme];
  return (
    <button
      className="icon-btn"
      aria-label={t('common.themeCycle', { current: t(THEME_LABEL[theme]), next: t(THEME_LABEL[next]) })}
      onClick={() => onChange(next)}
    >
      <Icon size={18} />
    </button>
  );
}

export function LanguageButton({ language, onChange }: { language: LanguagePreference; onChange: (language: LanguagePreference) => void }) {
  const t = useTranslation();
  const current = resolveLanguage(language);
  const next = nextIn(LANGUAGE_ORDER, language);
  return <button
    className="btn-secondary px-2.5 text-xs font-bold"
    onClick={() => onChange(next)}
    aria-label={t('common.languageCycle', { current: t(LANGUAGE_LABEL[language]), next: t(LANGUAGE_LABEL[next]) })}
  >
    {current.toUpperCase()}
    {language === 'system' && <span aria-hidden="true" className="ml-1 inline-block size-1 rounded-full bg-brand-500 align-middle" />}
  </button>;
}

interface ErrorBoundaryProps {
  children: ReactNode;
  onReset?: () => void;
}

interface ErrorBoundaryState {
  hasError: boolean;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  override state: ErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  override componentDidCatch(): void {
    // El fallback localizado se renderiza en render(); aquí no se reporta nada fuera.
  }

  private retry = () => {
    this.props.onReset?.();
    this.setState({ hasError: false });
  };

  override render(): ReactNode {
    if (!this.state.hasError) return this.props.children;
    return <LanguageContext.Consumer>
      {(language) => {
        const t = createTranslator(language);
        return <div role="alert" className="card mx-auto max-w-md p-6 text-center">
          <p className="text-sm font-semibold text-slate-900 dark:text-white">{t('common.errorTitle')}</p>
          <button className="btn-secondary mt-4" onClick={this.retry}>{t('common.errorRetry')}</button>
        </div>;
      }}
    </LanguageContext.Consumer>;
  }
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

export function SectionHeader({ title, description, action }: { title: string; description?: string; action?: ReactNode }) {
  return <div className="flex flex-wrap items-start justify-between gap-3">
    <div>
      <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">{title}</h2>
      {description && <p className="mt-1 text-xs leading-5 text-slate-500 dark:text-slate-400">{description}</p>}
    </div>
    {action}
  </div>;
}

export function EmptyState({ title, description, icon: Icon = Inbox, action }: { title: string; description: string; icon?: LucideIcon; action?: ReactNode }) {
  return <div className="grid min-h-40 place-items-center rounded-lg border border-dashed border-slate-300 px-6 py-10 text-center dark:border-slate-700">
    <div className="max-w-sm">
      <span className="mx-auto grid size-9 place-items-center rounded-md bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400"><Icon size={18}/></span>
      <h3 className="mt-3 text-sm font-semibold text-slate-800 dark:text-slate-200">{title}</h3>
      <p className="mt-1 text-xs leading-5 text-slate-500 dark:text-slate-400">{description}</p>
      {action && <div className="mt-4 flex justify-center">{action}</div>}
    </div>
  </div>;
}

export function Stat({ label, value, hint }: { label: string; value: ReactNode; hint?: string }) {
  return <div className="rounded-md border border-slate-200 bg-slate-50 px-3 py-2.5 dark:border-slate-800 dark:bg-slate-950/40">
    <p className="text-[10px] font-medium uppercase tracking-wider text-slate-500">{label}</p>
    <p className="mt-1 break-all font-mono text-sm font-semibold text-slate-800 dark:text-slate-200">{value}</p>
    {hint && <p className="mt-0.5 text-[11px] text-slate-500">{hint}</p>}
  </div>;
}

export function ErrorMessage({ message }: { message: string }) {
  return <div role="alert" className="rounded-md border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-900/70 dark:bg-red-950/40 dark:text-red-300">{message}</div>;
}
