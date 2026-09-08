import { TOOLS } from './tools';
import type { AppState, Snippet, ToolId } from './types';

const STORAGE_KEY = 'devToolboxState';

export const DEFAULT_STATE: AppState = {
  version: 2,
  theme: 'system',
  language: 'system',
  activeTool: 'json',
  snippets: [],
};

function cloneDefaultState(): AppState {
  return { ...DEFAULT_STATE, snippets: [] };
}

const TOOL_IDS = new Set<string>(TOOLS.map((tool) => tool.id));

function isToolId(value: unknown): value is ToolId {
  return typeof value === 'string' && TOOL_IDS.has(value);
}

function isSnippet(value: unknown): value is Snippet {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.id === 'string' &&
    typeof candidate.title === 'string' &&
    typeof candidate.content === 'string' &&
    typeof candidate.language === 'string' &&
    Array.isArray(candidate.tags) &&
    candidate.tags.every((tag) => typeof tag === 'string') &&
    typeof candidate.createdAt === 'number' &&
    Number.isFinite(candidate.createdAt) &&
    typeof candidate.updatedAt === 'number' &&
    Number.isFinite(candidate.updatedAt)
  );
}

export async function loadState(): Promise<AppState> {
  let stored: unknown;
  try {
    const result = await browser.storage.local.get(STORAGE_KEY);
    stored = result[STORAGE_KEY];
  } catch {
    return cloneDefaultState();
  }
  if (!stored || typeof stored !== 'object' || Array.isArray(stored)) return cloneDefaultState();

  const partial = stored as Partial<AppState>;
  return {
    version: 2,
    theme: partial.theme === 'light' || partial.theme === 'dark' || partial.theme === 'system' ? partial.theme : DEFAULT_STATE.theme,
    language: partial.language === 'es' || partial.language === 'en' || partial.language === 'system' ? partial.language : DEFAULT_STATE.language,
    activeTool: isToolId(partial.activeTool) ? partial.activeTool : DEFAULT_STATE.activeTool,
    snippets: Array.isArray(partial.snippets) ? partial.snippets.filter(isSnippet) : [],
  };
}

export async function saveState(state: AppState): Promise<void> {
  await browser.storage.local.set({ [STORAGE_KEY]: state });
}
