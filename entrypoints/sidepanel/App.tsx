import { Command, LockKeyhole, Menu, Search, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { consumeToolTransfer, detectTool, TOOL_TRANSFER_KEY } from '@/shared/smartInput';
import { getTool, getToolText, TOOLS } from '@/shared/tools';
import { createTranslator, LanguageProvider, resolveLanguage, useTranslation } from '@/shared/i18n';
import type { ToolId } from '@/shared/types';
import { LanguageButton, ThemeButton } from '@/shared/ui';
import { useAppState } from '@/shared/useAppState';
import { ColorPickerTool } from './tools/ColorPickerTool';
import { DesignInspectorTool } from './tools/DesignInspectorTool';
import { DiffTool } from './tools/DiffTool';
import { EncodersTool } from './tools/EncodersTool';
import { HashTool } from './tools/HashTool';
import { InspectorTool } from './tools/InspectorTool';
import { JsonTool } from './tools/JsonTool';
import { JwtTool } from './tools/JwtTool';
import { NetworkTool } from './tools/NetworkTool';
import { RegexTool } from './tools/RegexTool';
import { SeoTool } from './tools/SeoTool';
import { SiteStorageTool } from './tools/SiteStorageTool';
import { SnippetsTool } from './tools/SnippetsTool';
import { TimeUuidTool } from './tools/TimeUuidTool';
import { UrlTool } from './tools/UrlTool';
import { VisualA11yTool } from './tools/VisualA11yTool';

interface Seed { value: string; nonce: number; }

export default function App() {
  const { state, setState, ready } = useAppState();
  const language = resolveLanguage(state.language);
  const t = useMemo(() => createTranslator(language), [language]);
  const [active, setActive] = useState<ToolId>('json');
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [seed, setSeed] = useState<Seed>({ value: '', nonce: 0 });

  useEffect(() => { if (ready) setActive(state.activeTool); }, [ready, state.activeTool]);
  useEffect(() => {
    if (!ready) return;
    const applyPendingTransfer = () => void consumeToolTransfer().then((transfer) => {
      if (!transfer) return;
      setActive(transfer.toolId);
      setState((current) => ({ ...current, activeTool: transfer.toolId }));
      setSeed({ value: transfer.value, nonce: transfer.createdAt });
    });
    applyPendingTransfer();
    const onChanged = (changes: Record<string, Browser.storage.StorageChange>, area: string) => {
      if (area === 'local' && changes[TOOL_TRANSFER_KEY]?.newValue) applyPendingTransfer();
    };
    browser.storage.onChanged.addListener(onChanged);
    return () => browser.storage.onChanged.removeListener(onChanged);
  }, [ready, setState]);
  useEffect(() => {
    const handleKey = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') { event.preventDefault(); setPaletteOpen(true); }
      if (event.key === 'Escape') { setPaletteOpen(false); setMobileMenuOpen(false); }
    };
    addEventListener('keydown', handleKey);
    return () => removeEventListener('keydown', handleKey);
  }, []);

  const select = (id: ToolId, value = '') => {
    setActive(id);
    setState((current) => ({ ...current, activeTool: id }));
    setSeed({ value, nonce: Date.now() });
    setPaletteOpen(false);
    setMobileMenuOpen(false);
  };

  if (!ready) return <LoadingScreen />;

  return <LanguageProvider value={language}>
    <div className="app-surface min-h-screen">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-60 flex-col border-r border-slate-800 bg-[#0c1018] px-2.5 py-3 text-slate-300 lg:flex">
        <div className="mb-4 flex h-10 items-center gap-2.5 px-1.5"><div className="brand-mark grid size-7 place-items-center rounded-md"><Command size={16} strokeWidth={2.25}/></div><p className="font-mono text-sm font-semibold tracking-tight text-white">Dev Toolbox</p></div>
        <button className="mb-4 flex items-center gap-2 rounded-md border border-slate-700 bg-slate-800/40 px-2.5 py-2 text-left text-xs text-slate-400 transition-colors hover:bg-slate-800 hover:text-slate-200" onClick={() => setPaletteOpen(true)}><Search size={14}/><span className="flex-1">{t('shell.searchPaste')}</span><kbd className="rounded border border-slate-700 px-1 py-0.5 text-[10px]">Ctrl K</kbd></button>
        <div className="mb-1.5 px-2.5"><span className="text-[10px] font-medium uppercase tracking-wider text-slate-600">{t('shell.tools')}</span></div>
        <nav aria-label={t('shell.tools')} className="min-h-0 flex-1 space-y-0.5 overflow-y-auto">{TOOLS.map((tool) => { const Icon = tool.icon; const selected = active === tool.id; return <button key={tool.id} onClick={() => select(tool.id)} className={`flex w-full items-center gap-2.5 rounded-md border-l-2 py-1.5 pl-2.5 pr-2 text-left text-[13px] transition-colors ${selected ? 'border-brand-500 bg-slate-800/70 font-medium text-white' : 'border-transparent text-slate-400 hover:bg-slate-800/40 hover:text-slate-200'}`}><Icon size={15} className={selected ? 'text-brand-500' : 'text-slate-500'}/><span className="truncate">{getToolText(tool, t).shortName}</span></button>; })}</nav>
        <div className="mt-2 flex items-center gap-2 rounded-md border border-slate-800 px-2.5 py-2 text-xs text-emerald-400"><LockKeyhole size={13}/>{t('shell.localOnly')}</div>
      </aside>

      <header className="sticky top-0 z-20 flex h-12 items-center justify-between border-b border-slate-200 bg-white px-4 dark:border-slate-800 dark:bg-[#0b0f17] lg:pl-[264px] lg:pr-6"><div className="min-w-0"><p className="truncate font-mono text-[13px] font-medium text-slate-700 dark:text-slate-200">{getToolText(getTool(active), t).name}</p></div><div className="flex items-center gap-2"><button className="btn-secondary hidden h-8 py-0 sm:inline-flex" onClick={() => setPaletteOpen(true)}><Search size={14}/>{t('shell.commands')} <kbd className="text-[10px] text-slate-400">Ctrl K</kbd></button><LanguageButton language={state.language} onChange={(language) => setState((current) => ({ ...current, language }))}/><ThemeButton theme={state.theme} onChange={(theme) => setState((current) => ({ ...current, theme }))}/></div></header>

      <main className="view-enter mx-auto max-w-[1500px] px-4 py-6 pb-24 lg:ml-60 lg:px-7 lg:py-8 lg:pb-10" key={`${active}-${seed.nonce}`}>{renderTool(active, seed.value)}</main>

      <button className="fixed bottom-4 left-1/2 z-30 flex -translate-x-1/2 items-center gap-2 rounded-md border border-slate-700 bg-slate-900 px-4 py-2.5 text-sm font-medium text-white shadow-lg lg:hidden" onClick={() => setMobileMenuOpen(true)} aria-haspopup="dialog"><Menu size={16}/><span>{getTool(active).shortName}</span></button>
      {mobileMenuOpen && <MobileToolMenu active={active} onClose={() => setMobileMenuOpen(false)} onSelect={select}/>}
      {paletteOpen && <CommandPalette onClose={() => setPaletteOpen(false)} onSelect={select}/>}
    </div>
  </LanguageProvider>;

  function renderTool(id: ToolId, initialInput: string) {
    if (id === 'snippets') return <SnippetsTool state={state} setState={setState}/>;
    if (id === 'json') return <JsonTool initialInput={initialInput || undefined}/>;
    if (id === 'jwt') return <JwtTool initialInput={initialInput}/>;
    if (id === 'encoders') return <EncodersTool initialInput={initialInput}/>;
    if (id === 'time-uuid') return <TimeUuidTool initialInput={initialInput || undefined}/>;
    if (id === 'diff') return <DiffTool initialInput={initialInput}/>;
    if (id === 'regex') return <RegexTool initialInput={initialInput}/>;
    if (id === 'url') return <UrlTool initialInput={initialInput}/>;
    if (id === 'hash') return <HashTool initialInput={initialInput}/>;
    if (id === 'seo') return <SeoTool/>;
    if (id === 'network') return <NetworkTool/>;
    if (id === 'color') return <ColorPickerTool state={state} setState={setState} initialInput={initialInput}/>;
    if (id === 'design') return <DesignInspectorTool initialInput={initialInput || undefined}/>;
    if (id === 'visual-a11y') return <VisualA11yTool/>;
    if (id === 'site-storage') return <SiteStorageTool/>;
    return <InspectorTool/>;
  }
}

function MobileToolMenu({ active, onClose, onSelect }: { active: ToolId; onClose: () => void; onSelect: (id: ToolId) => void }) {
  const t = useTranslation();
  return <div className="fixed inset-0 z-40 flex items-end bg-slate-950/50 lg:hidden" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}><section role="dialog" aria-modal="true" aria-label={t('shell.tools')} className="w-full rounded-t-xl border-t border-slate-200 bg-white p-4 pb-7 shadow-xl dark:border-slate-800 dark:bg-slate-900"><div className="mb-4 flex items-center justify-between"><h2 className="font-mono text-sm font-semibold text-slate-900 dark:text-white">{t('shell.tools')}</h2><button className="icon-btn" onClick={onClose} aria-label={t('shell.close')}><X size={18}/></button></div><div className="grid max-h-[65vh] grid-cols-2 gap-2 overflow-y-auto sm:grid-cols-3">{TOOLS.map((tool) => { const Icon = tool.icon; const selected = tool.id === active; const text = getToolText(tool, t); return <button key={tool.id} onClick={() => onSelect(tool.id)} className={`flex items-center gap-2.5 rounded-md border p-2.5 text-left transition-colors ${selected ? 'border-brand-500 bg-brand-50 dark:border-brand-500/60 dark:bg-brand-950/40' : 'border-slate-200 hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800/50'}`}><span className={`grid size-8 shrink-0 place-items-center rounded-md ${selected ? 'bg-brand-600 text-white' : tool.color}`}><Icon size={16}/></span><span className="min-w-0"><b className="block truncate text-[13px] font-medium">{text.shortName}</b><small className="line-clamp-2 text-[10px] leading-4 text-slate-500">{text.description}</small></span></button>; })}</div></section></div>;
}

function CommandPalette({ onClose, onSelect }: { onClose: () => void; onSelect: (id: ToolId, value?: string) => void }) {
  const t = useTranslation();
  const [query, setQuery] = useState('');
  const [content, setContent] = useState('');
  const filtered = useMemo(() => TOOLS.filter((tool) => { const text = getToolText(tool, t); return `${text.name} ${text.description}`.toLowerCase().includes(query.toLowerCase()); }), [query, t]);
  const detected = detectTool(content);
  return <div className="fixed inset-0 z-50 flex items-start justify-center bg-slate-950/50 p-4 pt-[10vh]" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}><section role="dialog" aria-modal="true" aria-label={t('shell.commandPalette')} className="w-full max-w-2xl overflow-hidden rounded-lg border border-slate-200 bg-white shadow-xl dark:border-slate-800 dark:bg-slate-900"><div className="flex items-center border-b border-slate-200 px-4 dark:border-slate-800"><Search size={16} className="text-slate-400"/><input autoFocus className="w-full bg-transparent px-3 py-3.5 text-sm outline-none" value={query} onChange={(event) => setQuery(event.target.value)} placeholder={t('shell.searchTool')}/><button className="icon-btn" onClick={onClose} aria-label={t('shell.close')}><X size={17}/></button></div><div className="grid max-h-56 grid-cols-2 gap-1 overflow-auto p-2">{filtered.map((tool) => { const Icon = tool.icon; const text = getToolText(tool, t); return <button className="flex items-center gap-2.5 rounded-md p-2.5 text-left transition-colors hover:bg-slate-100 dark:hover:bg-slate-800" key={tool.id} onClick={() => onSelect(tool.id)}><span className={`grid size-8 place-items-center rounded-md ${tool.color}`}><Icon size={16}/></span><span className="min-w-0"><b className="block text-[13px] font-medium">{text.shortName}</b><small className="line-clamp-1 text-slate-500">{text.description}</small></span></button>; })}</div><div className="border-t border-slate-200 p-4 dark:border-slate-800"><div className="mb-2 flex items-center justify-between"><label className="text-sm font-medium">{t('shell.smartInput')}</label>{content.trim() && <span className="text-xs text-brand-600 dark:text-brand-500">{t('shell.detected', { tool: getToolText(getTool(detected), t).shortName })}</span>}</div><textarea className="textarea min-h-24" value={content} onChange={(event) => setContent(event.target.value)} placeholder={t('shell.pasteContent')}/><button className="btn-primary mt-3 w-full" disabled={!content.trim()} onClick={() => onSelect(detected, content)}>{t('shell.openIn', { tool: getToolText(getTool(detected), t).shortName })}</button></div></section></div>;
}

function LoadingScreen() {
  return <div className="app-surface grid min-h-screen place-items-center"><div className="brand-mark grid size-10 animate-pulse place-items-center rounded-md"><Command size={18}/></div></div>;
}
