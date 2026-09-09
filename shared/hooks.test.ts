// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { focusableElements, useDebouncedValue, useDialogFocus, usePrefersDark } from './hooks';

beforeEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('useDebouncedValue', () => {
  it('devuelve el valor inicial de inmediato', () => {
    vi.useFakeTimers();
    const { result } = renderHook(() => useDebouncedValue('hola', 250));
    expect(result.current).toBe('hola');
  });

  it('retrasa la propagación hasta que pasan los ms', () => {
    vi.useFakeTimers();
    const { result, rerender } = renderHook(({ value }: { value: string }) => useDebouncedValue(value, 250), {
      initialProps: { value: 'a' },
    });
    rerender({ value: 'b' });
    expect(result.current).toBe('a');
    act(() => {
      vi.advanceTimersByTime(249);
    });
    expect(result.current).toBe('a');
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(result.current).toBe('b');
  });

  it('reinicia el temporizador con cada cambio (trailing)', () => {
    vi.useFakeTimers();
    const { result, rerender } = renderHook(({ value }: { value: string }) => useDebouncedValue(value, 250), {
      initialProps: { value: 'a' },
    });
    rerender({ value: 'b' });
    act(() => {
      vi.advanceTimersByTime(200);
    });
    rerender({ value: 'c' });
    act(() => {
      vi.advanceTimersByTime(200);
    });
    expect(result.current).toBe('a');
    act(() => {
      vi.advanceTimersByTime(50);
    });
    expect(result.current).toBe('c');
  });
});

describe('usePrefersDark', () => {
  it('devuelve false cuando matchMedia no existe', () => {
    vi.stubGlobal('matchMedia', undefined);
    const { result } = renderHook(() => usePrefersDark());
    expect(result.current).toBe(false);
  });

  it('refleja el estado inicial y los cambios del medio', () => {
    const handlers = new Map<string, (event: { matches: boolean }) => void>();
    const target = {
      matches: true,
      addEventListener: vi.fn((type: string, handler: (event: { matches: boolean }) => void) => {
        handlers.set(type, handler);
      }),
      removeEventListener: vi.fn((type: string) => {
        handlers.delete(type);
      }),
    };
    vi.stubGlobal('matchMedia', vi.fn(() => target));
    const { result, unmount } = renderHook(() => usePrefersDark());
    expect(result.current).toBe(true);
    act(() => {
      handlers.get('change')?.({ matches: false });
    });
    expect(result.current).toBe(false);
    unmount();
    expect(target.removeEventListener).toHaveBeenCalledWith('change', expect.any(Function));
  });
});

describe('focusableElements', () => {
  it('descarta lo deshabilitado, lo oculto y los tabindex negativos', () => {
    const root = document.createElement('div');
    root.innerHTML = `
      <button id="ok">ok</button>
      <button id="off" disabled>off</button>
      <input id="input" />
      <span id="span">no tabulable</span>
      <div id="skip" tabindex="-1">no tabulable</div>
      <div hidden><button id="hidden">oculto</button></div>
      <button id="aria" aria-hidden="true">oculto</button>
    `;
    document.body.append(root);
    expect(focusableElements(root).map((element) => element.id)).toEqual(['ok', 'input']);
    root.remove();
  });
});

describe('useDialogFocus', () => {
  function setupDialog() {
    const opener = document.createElement('button');
    const dialog = document.createElement('div');
    const first = document.createElement('button');
    const last = document.createElement('button');
    dialog.append(first, last);
    document.body.append(opener, dialog);
    opener.focus();
    return { opener, dialog, first, last };
  }

  function pressTab(target: HTMLElement, shiftKey = false) {
    target.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', shiftKey, bubbles: true, cancelable: true }));
  }

  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('lleva el foco al primer elemento y lo devuelve al desmontar', () => {
    const { opener, dialog, first } = setupDialog();
    const { unmount } = renderHook(() => useDialogFocus({ current: dialog }));
    expect(document.activeElement).toBe(first);
    unmount();
    expect(document.activeElement).toBe(opener);
  });

  it('cicla el foco con Tab y Shift+Tab dentro del diálogo', () => {
    const { dialog, first, last } = setupDialog();
    renderHook(() => useDialogFocus({ current: dialog }));
    last.focus();
    pressTab(last);
    expect(document.activeElement).toBe(first);
    pressTab(first, true);
    expect(document.activeElement).toBe(last);
  });

  it('respeta initialFocus y la devolución de foco personalizada', () => {
    const { dialog, last } = setupDialog();
    const restored = document.createElement('button');
    document.body.append(restored);
    const restore = vi.fn(() => restored.focus());
    const { unmount } = renderHook(() => useDialogFocus({ current: dialog }, { initialFocus: { current: last }, restore }));
    expect(document.activeElement).toBe(last);
    unmount();
    expect(restore).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(restored);
  });
});
