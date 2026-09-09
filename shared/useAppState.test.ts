// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { useAppState } from './useAppState';
import { DEFAULT_STATE } from './storage';

interface MediaMock {
  matches: boolean;
  handlers: Array<() => void>;
  target: { addEventListener: ReturnType<typeof vi.fn>; removeEventListener: ReturnType<typeof vi.fn>; matches: boolean };
}

function setupBrowser(opts: { getImpl: () => Promise<Record<string, unknown>>; setImpl?: () => Promise<void> }) {
  const set = vi.fn(opts.setImpl ?? (() => Promise.resolve()));
  const get = vi.fn(opts.getImpl);
  const addListener = vi.fn();
  const removeListener = vi.fn();
  vi.stubGlobal('browser', {
    storage: { local: { get, set }, onChanged: { addListener, removeListener } },
  });
  return { get, set, addListener, removeListener };
}

function setupMatchMedia(): MediaMock {
  const handlers: Array<() => void> = [];
  const addEventListener = vi.fn((_type: string, fn: () => void) => {
    handlers.push(fn);
  });
  const removeEventListener = vi.fn(( _type: string, fn: () => void) => {
    const i = handlers.indexOf(fn);
    if (i >= 0) handlers.splice(i, 1);
  });
  const target = { addEventListener, removeEventListener, matches: false };
  vi.stubGlobal('matchMedia', vi.fn(() => target));
  return { matches: false, handlers, target };
}

beforeEach(() => {
  vi.unstubAllGlobals();
});

describe('useAppState', () => {
  it('pone ready=true con el estado por defecto aunque loadState rechace', async () => {
    setupBrowser({ getImpl: () => Promise.reject(new Error('denied')) });
    setupMatchMedia();
    const { result } = renderHook(() => useAppState());
    await waitFor(() => expect(result.current.ready).toBe(true));
    expect(result.current.state).toEqual(DEFAULT_STATE);
  });

  it('aplica tras la carga las actualizaciones previas a ready y persiste una sola vez', async () => {
    let resolveGet!: (v: Record<string, unknown>) => void;
    const { set } = setupBrowser({ getImpl: () => new Promise((r) => {
      resolveGet = r;
    }) });
    setupMatchMedia();
    const { result } = renderHook(() => useAppState());
    act(() => {
      result.current.setState({ ...DEFAULT_STATE, theme: 'dark' });
    });
    expect(set).not.toHaveBeenCalled();
    act(() => {
      resolveGet({});
    });
    await waitFor(() => expect(result.current.ready).toBe(true));
    expect(result.current.state.theme).toBe('dark');
    await waitFor(() => expect(set).toHaveBeenCalledTimes(1));
  });

  it('aplica en orden las actualizaciones previas a ready', async () => {
    let resolveGet!: (v: Record<string, unknown>) => void;
    setupBrowser({ getImpl: () => new Promise((r) => {
      resolveGet = r;
    }) });
    setupMatchMedia();
    const { result } = renderHook(() => useAppState());
    act(() => {
      result.current.setState((current) => ({ ...current, theme: 'dark' }));
      result.current.setState((current) => ({ ...current, language: 'en' }));
    });
    act(() => {
      resolveGet({});
    });
    await waitFor(() => expect(result.current.ready).toBe(true));
    expect(result.current.state.theme).toBe('dark');
    expect(result.current.state.language).toBe('en');
  });

  it('captura fallos de save sin unhandled rejection y expone lastError', async () => {
    const { set } = setupBrowser({
      getImpl: () => Promise.resolve({}),
      setImpl: () => Promise.reject(new Error('cuota')),
    });
    setupMatchMedia();
    const { result } = renderHook(() => useAppState());
    await waitFor(() => expect(result.current.ready).toBe(true));
    expect(result.current.lastError).toBeNull();
    act(() => {
      result.current.setState({ ...DEFAULT_STATE, theme: 'dark' });
    });
    expect(result.current.state.theme).toBe('dark');
    await Promise.resolve();
    expect(set).toHaveBeenCalled();
    await waitFor(() => expect(result.current.lastError).toBe('unknown'));
    set.mockImplementation(() => Promise.resolve());
    act(() => {
      result.current.setState((current) => ({ ...current, theme: 'light' }));
    });
    await waitFor(() => expect(result.current.lastError).toBeNull());
  });

  it('distingue el fallo por cuota del resto', async () => {
    setupBrowser({
      getImpl: () => Promise.resolve({}),
      setImpl: () => Promise.reject(new Error('QUOTA_BYTES quota exceeded')),
    });
    setupMatchMedia();
    const { result } = renderHook(() => useAppState());
    await waitFor(() => expect(result.current.ready).toBe(true));
    act(() => {
      result.current.setState({ ...DEFAULT_STATE, theme: 'dark' });
    });
    await waitFor(() => expect(result.current.lastError).toBe('quota'));
  });

  it('sincroniza document.documentElement.lang con el idioma resuelto', async () => {
    setupBrowser({ getImpl: () => Promise.resolve({}) });
    setupMatchMedia();
    const { result } = renderHook(() => useAppState());
    await waitFor(() => expect(result.current.ready).toBe(true));
    expect(document.documentElement.lang).toBe('en');
    act(() => {
      result.current.setState((current) => ({ ...current, language: 'es' }));
    });
    expect(document.documentElement.lang).toBe('es');
  });

  it('suscribe matchMedia una sola vez al ciclar temas y retira el handler exacto', async () => {
    setupBrowser({ getImpl: () => Promise.resolve({}) });
    const media = setupMatchMedia();
    const { result, unmount } = renderHook(() => useAppState());
    await waitFor(() => expect(result.current.ready).toBe(true));
    for (const theme of ['dark', 'system', 'light', 'system'] as const) {
      act(() => {
        result.current.setState((current) => ({ ...current, theme }));
      });
    }
    expect(media.target.addEventListener).toHaveBeenCalledTimes(1);
    const handler = media.target.addEventListener.mock.calls[0]![1] as () => void;
    unmount();
    expect(media.target.removeEventListener).toHaveBeenCalledTimes(1);
    expect(media.target.removeEventListener.mock.calls[0]![1]).toBe(handler);
    expect(media.handlers).toHaveLength(0);
  });

  it('sanea eventos de storage sync con valores corruptos', async () => {
    const { addListener } = setupBrowser({ getImpl: () => Promise.resolve({}) });
    setupMatchMedia();
    const { result } = renderHook(() => useAppState());
    await waitFor(() => expect(result.current.ready).toBe(true));
    const onChanged = addListener.mock.calls[0]![0] as (changes: Record<string, { newValue?: unknown }>, area: string) => void;
    act(() => {
      onChanged({ devToolboxState: { newValue: { theme: 'rosa', activeTool: 'inexistente', colorHistory: ['#FF0000', 'nope'] } } }, 'local');
    });
    expect(result.current.state.theme).toBe('system');
    expect(result.current.state.activeTool).toBe('json');
    expect(result.current.state.colorHistory).toEqual(['#ff0000']);
  });
});
