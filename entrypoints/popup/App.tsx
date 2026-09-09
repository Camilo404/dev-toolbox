import { ArrowUpRight, Command, PanelRightOpen } from 'lucide-react';
import { useMemo, useState } from 'react';
import { detectTool, queueToolTransfer } from '@/shared/smartInput';
import { getTool, getToolText, TOOLS } from '@/shared/tools';
import { createTranslator, resolveLanguage } from '@/shared/i18n';
import type { Translate } from '@/shared/i18n';
import type { ToolId } from '@/shared/types';
import { ErrorMessage, LanguageButton, ThemeButton } from '@/shared/ui';
import { useAppState } from '@/shared/useAppState';

function ToolSection({ title, tools, t, onOpen }: { title: string; tools: ToolId[]; t: Translate; onOpen: (id: ToolId) => void }) {
  return <section><h2 className="mb-2 px-0.5 text-[10px] font-medium uppercase tracking-wider text-slate-500">{title}</h2><div className="grid grid-cols-2 gap-2">{tools.map((id) => <ToolCard key={id} id={id} t={t} onOpen={onOpen}/>)}</div></section>;
}

function ToolCard({ id, t, onOpen }: { id: ToolId; t: Translate; onOpen: (id: ToolId) => void }) {
  const tool = getTool(id);
  if (!tool) return null;
  const Icon = tool.icon; const text = getToolText(tool, t);
  return <button onClick={() => void onOpen(id)} className="card p-3 text-left transition-colors hover:border-slate-300 hover:bg-slate-50 dark:hover:border-slate-700 dark:hover:bg-slate-800/50"><span className={`mb-2.5 grid size-8 place-items-center rounded-md ${tool.color}`}><Icon size={16}/></span><span className="block text-[13px] font-medium text-slate-900 dark:text-white">{text.shortName}</span><span className="mt-0.5 line-clamp-2 block text-[10px] leading-4 text-slate-500">{text.description}</span></button>;
}

function App() {
  const { state, setState, ready, lastError } = useAppState();
  const language = resolveLanguage(state.language);
  const t = useMemo(() => createTranslator(language), [language]);
  const [smartInput, setSmartInput] = useState('');
  const [openError, setOpenError] = useState(false);
  const detectedTool = detectTool(smartInput);
  const openTool = async (id: ToolId, value = '') => {
    try {
      setOpenError(false);
      setState((current) => ({ ...current, activeTool: id }));
      await queueToolTransfer(id, value);
      const win = await browser.windows.getLastFocused();
      if (win.id !== undefined) await browser.sidePanel.open({ windowId: win.id });
      globalThis.close();
    } catch {
      setOpenError(true);
    }
  };
  if (!ready) return <div className="app-surface grid h-72 w-[400px] place-items-center"><div className="brand-mark grid size-9 animate-pulse place-items-center rounded-md"><Command size={18}/></div></div>;

  return (
    <main className="app-surface w-[400px] p-3">
      <header className="mb-3 flex items-center justify-between border-b border-slate-200 pb-3 dark:border-slate-800">
        <div className="flex items-center gap-2.5"><div className="brand-mark grid size-7 place-items-center rounded-md"><Command size={15} strokeWidth={2.25}/></div><h1 className="font-mono text-sm font-semibold tracking-tight text-slate-900 dark:text-white">Dev Toolbox</h1></div>
        <div className="flex items-center gap-1"><LanguageButton language={state.language} onChange={(language) => setState((current) => ({ ...current, language }))}/><ThemeButton theme={state.theme} onChange={(theme) => setState((current) => ({ ...current, theme }))}/></div>
      </header>

      <button className="btn-primary mb-3 flex w-full items-center justify-start gap-2.5 px-3 py-2.5 text-left" onClick={() => void openTool(state.activeTool)}><PanelRightOpen size={16}/><span>{t('popup.openWorkspace')}</span><ArrowUpRight className="ml-auto" size={15}/></button>

      <section className="card mb-3 p-3">
        <div className="mb-2 flex items-center justify-between"><label className="text-xs font-medium text-slate-600 dark:text-slate-300">{t('shell.smartInput')}</label>{smartInput.trim() && <span className="font-mono text-[10px] text-brand-600 dark:text-brand-500">{getToolText(getTool(detectedTool), t).shortName}</span>}</div>
        <textarea className="textarea min-h-20 resize-none px-3 py-2 text-xs" value={smartInput} onChange={(event) => setSmartInput(event.target.value)} placeholder={t('popup.paste')}/>
        <button className="btn-secondary mt-2 w-full" disabled={!smartInput.trim()} onClick={() => void openTool(detectedTool, smartInput)}>{t('shell.openIn', { tool: getToolText(getTool(detectedTool), t).shortName })}</button>
      </section>

      {openError && <div className="mb-3"><ErrorMessage message={t('popup.openError')}/></div>}
      {lastError && <div className="mb-3"><ErrorMessage message={t(lastError === 'quota' ? 'common.saveErrorQuota' : 'common.saveErrorUnknown')}/></div>}

      <ToolSection title={t('popup.tools')} tools={TOOLS.map((tool) => tool.id)} t={t} onOpen={(id) => void openTool(id)}/>
    </main>
  );
}

export default App;
