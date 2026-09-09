import { sanitizeColorHistory, sanitizeColorPalette } from './color';
import { isToolId } from './tools';
import type { AppState, Snippet } from './types';

const STORAGE_KEY = 'devToolboxState';

export const CURRENT_STATE_VERSION = 3;

export const DEFAULT_STATE: AppState = {
  version: CURRENT_STATE_VERSION,
  theme: 'system',
  language: 'system',
  activeTool: 'json',
  snippets: [],
  colorHistory: [],
  colorPalette: [],
};

export function cloneDefaultState(): AppState {
  return { ...DEFAULT_STATE, snippets: [], colorHistory: [], colorPalette: [] };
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

export function sanitizeAppState(input: unknown): AppState {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return cloneDefaultState();
  const partial = input as Partial<AppState>;
  return {
    version: CURRENT_STATE_VERSION,
    theme: partial.theme === 'light' || partial.theme === 'dark' || partial.theme === 'system' ? partial.theme : DEFAULT_STATE.theme,
    language: partial.language === 'es' || partial.language === 'en' || partial.language === 'system' ? partial.language : DEFAULT_STATE.language,
    activeTool: isToolId(partial.activeTool) ? partial.activeTool : DEFAULT_STATE.activeTool,
    snippets: Array.isArray(partial.snippets) ? partial.snippets.filter(isSnippet) : [],
    colorHistory: sanitizeColorHistory(partial.colorHistory),
    colorPalette: sanitizeColorPalette(partial.colorPalette),
  };
}

type RawState = Record<string, unknown>;

function migrateV1ToV2(state: RawState): RawState {
  return { ...state, version: 2 };
}

function migrateV2ToV3(state: RawState): RawState {
  return {
    ...state,
    version: 3,
    colorHistory: Array.isArray(state.colorHistory) ? state.colorHistory : [],
    colorPalette: Array.isArray(state.colorPalette) ? state.colorPalette : [],
  };
}

export function migrateState(raw: unknown): AppState {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return cloneDefaultState();
  const working: RawState = { ...(raw as RawState) };
  const declared = working.version;
  const version = typeof declared === 'number' && Number.isInteger(declared) ? declared : 1;
  if (version >= 1 && version <= CURRENT_STATE_VERSION) {
    let state = working;
    if (version <= 1) state = migrateV1ToV2(state);
    if (version <= 2) state = migrateV2ToV3(state);
    return sanitizeAppState(state);
  }
  return sanitizeAppState(working);
}

export async function loadState(): Promise<AppState> {
  let stored: unknown;
  try {
    const result = await browser.storage.local.get(STORAGE_KEY);
    stored = result[STORAGE_KEY];
  } catch {
    return cloneDefaultState();
  }
  return migrateState(stored);
}

export type SaveFailureReason = 'quota' | 'unknown';
export type SaveResult = { ok: true } | { ok: false; reason: SaveFailureReason };

// Chromium rechaza con `QUOTA_BYTES quota exceeded` y Firefox con un
// DOMException `QuotaExceededError`. Se distingue la cuota del resto porque el
// usuario sí puede actuar sobre ella (exportar y borrar fragmentos).
const QUOTA_PATTERN = /quota|QUOTA_BYTES/i;

export function classifySaveError(error: unknown): SaveFailureReason {
  const candidate = error as { name?: unknown; message?: unknown } | null | undefined;
  const name = typeof candidate?.name === 'string' ? candidate.name : '';
  const message = typeof candidate?.message === 'string' ? candidate.message : String(error ?? '');
  return QUOTA_PATTERN.test(`${name} ${message}`) ? 'quota' : 'unknown';
}

export async function saveState(state: AppState): Promise<SaveResult> {
  try {
    await browser.storage.local.set({ [STORAGE_KEY]: sanitizeAppState(state) });
    return { ok: true };
  } catch (error) {
    return { ok: false, reason: classifySaveError(error) };
  }
}
