import { useCallback, useEffect, useState } from 'react';
import { DEFAULT_STATE, loadState, saveState } from './storage';
import type { AppState } from './types';

export function useAppState() {
  const [state, setStateValue] = useState<AppState>(DEFAULT_STATE);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    loadState().then((value) => {
      setStateValue(value);
      setReady(true);
    });
  }, []);

  useEffect(() => {
    const onChanged = (changes: Record<string, Browser.storage.StorageChange>, area: string) => {
      if (area !== 'local' || !changes.devToolboxState?.newValue) return;
      setStateValue(changes.devToolboxState.newValue as AppState);
    };
    browser.storage.onChanged.addListener(onChanged);
    return () => browser.storage.onChanged.removeListener(onChanged);
  }, []);

  useEffect(() => {
    const media = matchMedia('(prefers-color-scheme: dark)');
    const apply = () => document.documentElement.classList.toggle('dark', state.theme === 'dark' || (state.theme === 'system' && media.matches));
    apply();
    if (state.theme === 'system') media.addEventListener('change', apply);
    return () => media.removeEventListener('change', apply);
  }, [state.theme]);

  const setState = useCallback((updater: AppState | ((current: AppState) => AppState)) => {
    setStateValue((current) => {
      const next = typeof updater === 'function' ? updater(current) : updater;
      void saveState(next);
      return next;
    });
  }, []);

  return { state, setState, ready };
}
