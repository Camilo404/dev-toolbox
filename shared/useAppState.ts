import { useCallback, useEffect, useRef, useState } from 'react';
import { DEFAULT_STATE, loadState, sanitizeAppState, saveState } from './storage';
import type { AppState } from './types';

function cloneDefaultState(): AppState {
  return {
    ...DEFAULT_STATE,
    snippets: [...DEFAULT_STATE.snippets],
    colorHistory: [...DEFAULT_STATE.colorHistory],
    colorPalette: [...DEFAULT_STATE.colorPalette],
  };
}

export function useAppState() {
  const [state, setStateValue] = useState<AppState>(cloneDefaultState);
  const [ready, setReady] = useState(false);
  const readyRef = useRef(false);
  const themeRef = useRef(state.theme);
  themeRef.current = state.theme;

  useEffect(() => {
    let cancelled = false;
    loadState().then((value) => {
      if (cancelled) return;
      setStateValue(value);
      readyRef.current = true;
      setReady(true);
    }).catch(() => {
      if (cancelled) return;
      setStateValue(cloneDefaultState());
      readyRef.current = true;
      setReady(true);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const onChanged = (changes: Record<string, Browser.storage.StorageChange>, area: string) => {
      if (area !== 'local' || !changes.devToolboxState?.newValue) return;
      setStateValue(sanitizeAppState(changes.devToolboxState.newValue));
    };
    browser.storage.onChanged.addListener(onChanged);
    return () => browser.storage.onChanged.removeListener(onChanged);
  }, []);

  useEffect(() => {
    const media = matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => {
      const theme = themeRef.current;
      document.documentElement.classList.toggle('dark', theme === 'dark' || (theme === 'system' && media.matches));
    };
    onChange();
    media.addEventListener('change', onChange);
    return () => media.removeEventListener('change', onChange);
  }, []);

  useEffect(() => {
    const media = matchMedia('(prefers-color-scheme: dark)');
    document.documentElement.classList.toggle('dark', state.theme === 'dark' || (state.theme === 'system' && media.matches));
  }, [state.theme]);

  const setState = useCallback((updater: AppState | ((current: AppState) => AppState)) => {
    setStateValue((current) => {
      const next = typeof updater === 'function' ? updater(current) : updater;
      if (readyRef.current) {
        saveState(next).catch(() => {});
      }
      return next;
    });
  }, []);

  return { state, setState, ready };
}
