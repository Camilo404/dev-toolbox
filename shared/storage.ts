import { sanitizeColorHistory, sanitizeColorPalette } from './color';
import { isToolId } from './tools';
import type { AppState, Snippet } from './types';

const STORAGE_KEY = 'devToolboxState';

export const DEFAULT_STATE: AppState = {
  version: 3,
  theme: 'system',
  language: 'system',
  activeTool: 'json',
  snippets: [],
  colorHistory: [],
  colorPalette: [],
};

function cloneDefaultState(): AppState {
  return { ...DEFAULT_STATE, snippets: [], colorHistory: [], colorPalette: [] };
}

export { isToolId };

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

export function sanitizeAppState(input: unknown): AppState {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return cloneDefaultState();
  const partial = input as Partial<AppState>;
  return {
    version: 3,
    theme: partial.theme === 'light' || partial.theme === 'dark' || partial.theme === 'system' ? partial.theme : DEFAULT_STATE.theme,
    language: partial.language === 'es' || partial.language === 'en' || partial.language === 'system' ? partial.language : DEFAULT_STATE.language,
    activeTool: isToolId(partial.activeTool) ? partial.activeTool : DEFAULT_STATE.activeTool,
    snippets: Array.isArray(partial.snippets) ? partial.snippets.filter(isSnippet) : [],
    colorHistory: sanitizeColorHistory(partial.colorHistory),
    colorPalette: sanitizeColorPalette(partial.colorPalette),
  };
}

export async function loadState(): Promise<AppState> {
  let stored: unknown;
  try {
    const result = await browser.storage.local.get(STORAGE_KEY);
    stored = result[STORAGE_KEY];
  } catch {
    return cloneDefaultState();
  }
  return sanitizeAppState(stored);
}

export async function saveState(state: AppState): Promise<void> {
  await browser.storage.local.set({ [STORAGE_KEY]: sanitizeAppState(state) });
}
