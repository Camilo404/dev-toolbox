import { beforeEach, describe, expect, it, vi } from 'vitest';
import { classifySaveError, CURRENT_STATE_VERSION, DEFAULT_STATE, loadState, migrateState, sanitizeAppState, saveState } from './storage';
import { TOOLS } from './tools';

function mockGet(impl: () => Promise<Record<string, unknown>>) {
  const get = vi.fn(impl);
  vi.stubGlobal('browser', { storage: { local: { get, set: vi.fn() } } });
  return get;
}

beforeEach(() => {
  vi.unstubAllGlobals();
});

describe('loadState', () => {
  it('devuelve un clon del estado por defecto si el storage rechaza, sin compartir referencia', async () => {
    mockGet(() => Promise.reject(new Error('denied')));
    const state = await loadState();
    expect(state).toEqual(DEFAULT_STATE);
    expect(state).not.toBe(DEFAULT_STATE);
    expect(state.snippets).not.toBe(DEFAULT_STATE.snippets);
    state.snippets.push({ id: 'x', title: 't', content: 'c', language: 'js', tags: [], createdAt: 1, updatedAt: 1 });
    expect(DEFAULT_STATE.snippets).toEqual([]);
  });

  it('devuelve un clon si no hay nada guardado', async () => {
    mockGet(() => Promise.resolve({}));
    const state = await loadState();
    expect(state).toEqual(DEFAULT_STATE);
    expect(state).not.toBe(DEFAULT_STATE);
  });

  it('devuelve un clon si el valor guardado no es un objeto', async () => {
    for (const bad of ['x', 42, ['json'], null]) {
      mockGet(() => Promise.resolve({ devToolboxState: bad }));
      const state = await loadState();
      expect(state).toEqual(DEFAULT_STATE);
      expect(state).not.toBe(DEFAULT_STATE);
    }
  });

  it('valida activeTool contra el catalogo TOOLS sin non-null assertion', async () => {
    const valid = TOOLS[0]!.id;
    mockGet(() => Promise.resolve({ devToolboxState: { activeTool: valid } }));
    expect((await loadState()).activeTool).toBe(valid);

    mockGet(() => Promise.resolve({ devToolboxState: { activeTool: 'inexistente' } }));
    expect((await loadState()).activeTool).toBe(DEFAULT_STATE.activeTool);
  });

  it('filtra snippets corruptos y conserva los validos', async () => {
    const good = { id: 'a', title: 't', content: 'c', language: 'js', tags: ['x'], createdAt: 1, updatedAt: 2 };
    mockGet(() => Promise.resolve({
      devToolboxState: { snippets: [good, { id: 1 }, null, { ...good, tags: [1] }, 'x'] },
    }));
    const state = await loadState();
    expect(state.snippets).toEqual([good]);
  });

  it('aplica fallback de theme e idioma invalidos', async () => {
    mockGet(() => Promise.resolve({ devToolboxState: { theme: 'rosa', language: 'fr' } }));
    const state = await loadState();
    expect(state.theme).toBe(DEFAULT_STATE.theme);
    expect(state.language).toBe(DEFAULT_STATE.language);
  });

  it('sanitizeAppState sanea eventos de sync sin lanzar', () => {
    expect(sanitizeAppState(null)).toEqual(DEFAULT_STATE);
    expect(sanitizeAppState([])).toEqual(DEFAULT_STATE);
    const sanitized = sanitizeAppState({
      theme: 'rosa',
      language: 'fr',
      activeTool: 'inexistente',
      snippets: 'no-array',
      colorHistory: ['#FF0000', 'nope'],
      colorPalette: [42],
    });
    expect(sanitized.theme).toBe('system');
    expect(sanitized.language).toBe('system');
    expect(sanitized.activeTool).toBe('json');
    expect(sanitized.snippets).toEqual([]);
    expect(sanitized.colorHistory).toEqual(['#ff0000']);
    expect(sanitized.colorPalette).toEqual([]);
    expect(sanitized.version).toBe(3);
  });

  it('saveState sanea theme/activeTool invalidos antes de persistir', async () => {
    const get = vi.fn(() => Promise.resolve({}));
    const set = vi.fn(() => Promise.resolve());
    vi.stubGlobal('browser', { storage: { local: { get, set } } });
    await saveState({
      ...DEFAULT_STATE,
      theme: 'rosa' as unknown as typeof DEFAULT_STATE.theme,
      activeTool: 'inexistente' as unknown as typeof DEFAULT_STATE.activeTool,
    });
    const firstCall = set.mock.calls[0] as unknown[] | undefined;
    const arg = ((firstCall?.[0] ?? {}) as Record<string, { theme: string; activeTool: string } | undefined>);
    expect(arg.devToolboxState?.theme).toBe('system');
    expect(arg.devToolboxState?.activeTool).toBe('json');
  });

  it('saveState informa el resultado y clasifica el fallo del storage', async () => {
    const get = vi.fn(() => Promise.resolve({}));
    const setOk = vi.fn(() => Promise.resolve());
    vi.stubGlobal('browser', { storage: { local: { get, set: setOk } } });
    await expect(saveState(DEFAULT_STATE)).resolves.toEqual({ ok: true });
    const setQuota = vi.fn(() => Promise.reject(new Error('QUOTA_BYTES quota exceeded')));
    vi.stubGlobal('browser', { storage: { local: { get, set: setQuota } } });
    await expect(saveState(DEFAULT_STATE)).resolves.toEqual({ ok: false, reason: 'quota' });
    const setFail = vi.fn(() => Promise.reject(new Error('no se pudo escribir')));
    vi.stubGlobal('browser', { storage: { local: { get, set: setFail } } });
    await expect(saveState(DEFAULT_STATE)).resolves.toEqual({ ok: false, reason: 'unknown' });
  });

  it('classifySaveError reconoce las cuotas de Chromium y Firefox', () => {
    expect(classifySaveError(new Error('QUOTA_BYTES quota exceeded'))).toBe('quota');
    const domLike = { name: 'QuotaExceededError', message: 'persistent storage' };
    expect(classifySaveError(domLike)).toBe('quota');
    expect(classifySaveError(new Error('storage unavailable'))).toBe('unknown');
    expect(classifySaveError(undefined)).toBe('unknown');
    expect(classifySaveError('quota exceeded')).toBe('quota');
  });
});

describe('migrateState', () => {
  it('estampa la versión actual en el estado por defecto', () => {
    expect(CURRENT_STATE_VERSION).toBe(3);
    expect(DEFAULT_STATE.version).toBe(CURRENT_STATE_VERSION);
  });

  it('devuelve defaults ante valores no objeto', () => {
    for (const bad of ['x', 42, ['json'], null, undefined]) {
      expect(migrateState(bad)).toEqual(DEFAULT_STATE);
    }
  });

  it('migra un payload v1 sin pérdida y con arrays de color', () => {
    const good = { id: 'a', title: 't', content: 'c', language: 'js', tags: ['x'], createdAt: 1, updatedAt: 2 };
    const state = migrateState({ version: 1, theme: 'dark', language: 'es', activeTool: 'regex', snippets: [good] });
    expect(state.version).toBe(CURRENT_STATE_VERSION);
    expect(state.theme).toBe('dark');
    expect(state.language).toBe('es');
    expect(state.activeTool).toBe('regex');
    expect(state.snippets).toEqual([good]);
    expect(state.colorHistory).toEqual([]);
    expect(state.colorPalette).toEqual([]);
  });

  it('migra un payload v2 conservando el historial de color', () => {
    const state = migrateState({ version: 2, theme: 'light', colorHistory: ['#FF0000'], colorPalette: ['red', 'nope'] });
    expect(state.version).toBe(CURRENT_STATE_VERSION);
    expect(state.theme).toBe('light');
    expect(state.colorHistory).toEqual(['#ff0000']);
    expect(state.colorPalette).toEqual(['#ff0000']);
  });

  it('acepta un payload v3 sin cambios de datos', () => {
    const good = { id: 'a', title: 't', content: 'c', language: 'js', tags: [], createdAt: 1, updatedAt: 2 };
    const state = migrateState({ version: 3, theme: 'dark', language: 'en', activeTool: 'json', snippets: [good], colorHistory: [], colorPalette: [] });
    expect(state).toEqual({ version: 3, theme: 'dark', language: 'en', activeTool: 'json', snippets: [good], colorHistory: [], colorPalette: [] });
  });

  it('tolera versiones desconocidas sin lanzar ni perder campos válidos', () => {
    const future = migrateState({ version: 99, theme: 'dark', activeTool: 'json' });
    expect(future.version).toBe(CURRENT_STATE_VERSION);
    expect(future.theme).toBe('dark');
    const unversioned = migrateState({ theme: 'light' });
    expect(unversioned.version).toBe(CURRENT_STATE_VERSION);
    expect(unversioned.theme).toBe('light');
  });

  it('loadState migra payloads antiguos guardados', async () => {
    mockGet(() => Promise.resolve({ devToolboxState: { version: 1, theme: 'dark', snippets: [] } }));
    const state = await loadState();
    expect(state.version).toBe(CURRENT_STATE_VERSION);
    expect(state.theme).toBe('dark');
    expect(state.colorHistory).toEqual([]);
  });
});
