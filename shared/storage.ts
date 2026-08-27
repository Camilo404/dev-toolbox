import type { AppState } from './types';

const STORAGE_KEY = 'devToolboxState';

export const DEFAULT_STATE: AppState = {
  version: 2,
  theme: 'system',
  language: 'system',
  activeTool: 'json',
  snippets: [],
};

export async function loadState(): Promise<AppState> {
  const result = await browser.storage.local.get(STORAGE_KEY);
  const stored = result[STORAGE_KEY] as Partial<AppState> | undefined;
  if (!stored) return DEFAULT_STATE;

  const validTools = ['json', 'jwt', 'encoders', 'time-uuid', 'diff', 'regex', 'url', 'hash', 'snippets', 'inspector', 'seo', 'network'];
  return {
    version: 2,
    theme: stored.theme === 'light' || stored.theme === 'dark' || stored.theme === 'system' ? stored.theme : DEFAULT_STATE.theme,
    language: stored.language === 'es' || stored.language === 'en' || stored.language === 'system' ? stored.language : DEFAULT_STATE.language,
    activeTool: validTools.includes(stored.activeTool ?? '') ? stored.activeTool! : DEFAULT_STATE.activeTool,
    snippets: Array.isArray(stored.snippets) ? stored.snippets : [],
  };
}

export async function saveState(state: AppState): Promise<void> {
  await browser.storage.local.set({ [STORAGE_KEY]: state });
}
