import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_STATE, loadState, sanitizeAppState, saveState } from './storage';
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
});
