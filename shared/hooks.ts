import { useEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';

export function useDebouncedValue<T>(value: T, ms: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return debounced;
}

export function usePrefersDark(): boolean {
  const [prefersDark, setPrefersDark] = useState(
    () => globalThis.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false,
  );
  useEffect(() => {
    const media = globalThis.matchMedia?.('(prefers-color-scheme: dark)');
    if (!media) return;
    const onChange = (event: MediaQueryListEvent) => setPrefersDark(event.matches);
    media.addEventListener('change', onChange);
    setPrefersDark(media.matches);
    return () => media.removeEventListener('change', onChange);
  }, []);
  return prefersDark;
}

// Selector de elementos tabulables dentro de un diálogo. No se filtra por
// `offsetParent` (nulo en jsdom y en contenedores `position: fixed`): basta con
// descartar lo deshabilitado y lo oculto, que es lo que un diálogo modal puede
// contener en la práctica.
const FOCUSABLE_SELECTOR = 'a[href], button, input, select, textarea, [tabindex]:not([tabindex="-1"])';

export function focusableElements(root: HTMLElement): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)].filter((element) => {
    if (element.hasAttribute('disabled') || element.getAttribute('aria-hidden') === 'true') return false;
    if (element.closest('[hidden]')) return false;
    const style = globalThis.getComputedStyle?.(element);
    return !style || (style.display !== 'none' && style.visibility !== 'hidden');
  });
}

interface DialogFocusOptions {
  /** Elemento que recibe el foco al abrir. Por defecto, el primero tabulable. */
  initialFocus?: RefObject<HTMLElement | null>;
  /** Devolución del foco al cerrar. Por defecto, al elemento activo previo. */
  restore?: () => void;
  /** Cambiarlo reinicia el foco inicial (p. ej. al mostrar otro registro). */
  refocusKey?: string | number;
}

/**
 * Foco de diálogo modal: lo lleva dentro al abrir, lo mantiene en un ciclo con
 * Tab / Shift+Tab y lo devuelve al cerrar. El cierre con Escape queda fuera:
 * cada diálogo ya decide si lo maneja la vista o un handler global.
 */
export function useDialogFocus(ref: RefObject<HTMLElement | null>, options: DialogFocusOptions = {}) {
  const { initialFocus, restore, refocusKey } = options;
  const restoreRef = useRef(restore);
  restoreRef.current = restore;
  // El elemento que abrió el diálogo se captura en el render, no en el efecto:
  // para entonces un `autoFocus` del propio diálogo ya se lo habría llevado.
  const openerRef = useRef<HTMLElement | null>(null);
  if (openerRef.current === null && typeof document !== 'undefined' && document.activeElement instanceof HTMLElement) {
    openerRef.current = document.activeElement;
  }

  useEffect(() => {
    const root = ref.current;
    if (!root) return;
    if (!root.contains(document.activeElement)) {
      (initialFocus?.current ?? focusableElements(root)[0] ?? root).focus();
    }

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Tab') return;
      const items = focusableElements(root);
      if (!items.length) return;
      const first = items[0]!;
      const last = items[items.length - 1]!;
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    };
    root.addEventListener('keydown', onKeyDown);

    return () => {
      root.removeEventListener('keydown', onKeyDown);
      if (restoreRef.current) restoreRef.current();
      else if (openerRef.current?.isConnected) openerRef.current.focus();
    };
  }, [ref, initialFocus, refocusKey]);
}
