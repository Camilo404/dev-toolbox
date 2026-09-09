import { useCallback, useEffect, useRef, useState } from 'react';
import { usePrefersDark } from './hooks';
import { resolveLanguage } from './i18n';
import { cloneDefaultState, loadState, sanitizeAppState, saveState } from './storage';
import type { SaveFailureReason } from './storage';
import type { AppState } from './types';

export function useAppState() {
  const [state, setStateValue] = useState<AppState>(cloneDefaultState);
  const [ready, setReady] = useState(false);
  const [lastError, setLastError] = useState<SaveFailureReason | null>(null);
  const readyRef = useRef(false);
  const pendingRef = useRef<Array<AppState | ((current: AppState) => AppState)>>([]);
  const prefersDark = usePrefersDark();

  useEffect(() => {
    let cancelled = false;
    const finish = (base: AppState) => {
      if (cancelled) return;
      const queued = pendingRef.current;
      pendingRef.current = [];
      let next = base;
      for (const updater of queued) {
        next = typeof updater === 'function' ? updater(next) : updater;
      }
      setStateValue(next);
      readyRef.current = true;
      setReady(true);
      if (queued.length > 0) {
        void saveState(next).then((result) => {
          if (!result.ok && !cancelled) setLastError(result.reason);
        });
      }
    };
    loadState().then(finish, () => finish(cloneDefaultState()));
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
    if (typeof document === 'undefined') return;
    document.documentElement.classList.toggle('dark', state.theme === 'dark' || (state.theme === 'system' && prefersDark));
  }, [state.theme, prefersDark]);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    document.documentElement.lang = resolveLanguage(state.language);
  }, [state.language]);

  const setState = useCallback((updater: AppState | ((current: AppState) => AppState)) => {
    if (!readyRef.current) {
      pendingRef.current.push(updater);
      return;
    }
    setStateValue((current) => {
      const next = typeof updater === 'function' ? updater(current) : updater;
      void saveState(next).then((result) => {
        setLastError(result.ok ? null : result.reason);
      });
      return next;
    });
  }, []);

  return { state, setState, ready, lastError };
}
