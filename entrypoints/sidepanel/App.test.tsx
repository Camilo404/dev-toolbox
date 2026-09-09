// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { focusableElements } from '@/shared/hooks';
import type { ToolId } from '@/shared/types';

const mounts = vi.hoisted(() => ({ nodes: new Set<unknown>() }));

vi.mock('./tools/JsonTool', () => ({
  JsonTool: ({ initialInput = '' }: { initialInput?: string }) => (
    <input data-testid="tool-json" defaultValue={initialInput} ref={(el: HTMLInputElement | null) => { if (el) mounts.nodes.add(el); }} />
  ),
}));
vi.mock('./tools/JwtTool', () => ({ JwtTool: () => <div data-testid="tool-jwt" /> }));
vi.mock('./tools/EncodersTool', () => ({ EncodersTool: () => <div data-testid="tool-encoders" /> }));
vi.mock('./tools/TimeUuidTool', () => ({ TimeUuidTool: () => <div data-testid="tool-time-uuid" /> }));
vi.mock('./tools/DiffTool', () => ({ DiffTool: () => <div data-testid="tool-diff" /> }));
vi.mock('./tools/RegexTool', () => ({ RegexTool: () => <div data-testid="tool-regex" /> }));
vi.mock('./tools/UrlTool', () => ({ UrlTool: () => <div data-testid="tool-url" /> }));
vi.mock('./tools/HashTool', () => ({ HashTool: () => <div data-testid="tool-hash" /> }));
vi.mock('./tools/SnippetsTool', () => ({ SnippetsTool: () => <div data-testid="tool-snippets" /> }));
vi.mock('./tools/InspectorTool', () => ({ InspectorTool: () => <div data-testid="tool-inspector" /> }));
vi.mock('./tools/SeoTool', () => ({ SeoTool: () => <div data-testid="tool-seo" /> }));
vi.mock('./tools/NetworkTool', () => ({ NetworkTool: () => <div data-testid="tool-network" /> }));
vi.mock('./tools/ColorPickerTool', () => ({ ColorPickerTool: () => <div data-testid="tool-color" /> }));
vi.mock('./tools/DesignInspectorTool', () => ({ DesignInspectorTool: () => <div data-testid="tool-design" /> }));
vi.mock('./tools/VisualA11yTool', () => ({ VisualA11yTool: () => <div data-testid="tool-visual-a11y" /> }));
vi.mock('./tools/SiteStorageTool', () => ({ SiteStorageTool: () => <div data-testid="tool-site-storage" /> }));

import App from './App';

const CASES: Array<[ToolId, string]> = [
  ['inspector', 'tool-inspector'],
  ['seo', 'tool-seo'],
  ['network', 'tool-network'],
  ['color', 'tool-color'],
  ['design', 'tool-design'],
  ['visual-a11y', 'tool-visual-a11y'],
  ['site-storage', 'tool-site-storage'],
  ['json', 'tool-json'],
  ['jwt', 'tool-jwt'],
  ['encoders', 'tool-encoders'],
  ['time-uuid', 'tool-time-uuid'],
  ['diff', 'tool-diff'],
  ['regex', 'tool-regex'],
  ['url', 'tool-url'],
  ['hash', 'tool-hash'],
  ['snippets', 'tool-snippets'],
];

function mockBrowser(stored: Record<string, unknown>) {
  const get = vi.fn(async () => stored);
  const set = vi.fn(async () => undefined);
  const remove = vi.fn(async () => undefined);
  const addListener = vi.fn();
  const removeListener = vi.fn();
  vi.stubGlobal('browser', {
    storage: { local: { get, set, remove }, onChanged: { addListener, removeListener } },
  });
  return { get, set, remove };
}

beforeEach(() => {
  vi.unstubAllGlobals();
  mounts.nodes.clear();
});

afterEach(() => {
  cleanup();
});

describe('sidepanel App', () => {
  // OLA D: las herramientas son React.lazy, así que cada montaje cruza
  // fronteras async (ready + Suspense); 16 ciclos render→waitFor→unmount
  // superan el timeout de 5 s por defecto.
  it('muestra cada herramienta de la tabla de rutas', async () => {
    for (const [id, testid] of CASES) {
      mockBrowser({ devToolboxState: { language: 'es', activeTool: id } });
      const view = render(<App />);
      await waitFor(() => expect(screen.getByTestId(testid)).toBeDefined());
      view.unmount();
    }
    // 60 s de margen: en la suite completa, en paralelo con el resto de
    // archivos, estos 16 ciclos han llegado a superar los 20 s en Windows.
  }, 60000);

  it('espera a ready antes de mostrar la herramienta', async () => {
    let resolveGet!: (value: Record<string, unknown>) => void;
    const get = vi.fn(() => new Promise<Record<string, unknown>>((resolve) => {
      resolveGet = resolve;
    }));
    const set = vi.fn(async () => undefined);
    vi.stubGlobal('browser', {
      storage: { local: { get, set, remove: vi.fn(async () => undefined) }, onChanged: { addListener: vi.fn(), removeListener: vi.fn() } },
    });
    const view = render(<App />);
    expect(screen.queryByTestId('tool-json')).toBeNull();
    resolveGet({ devToolboxState: { language: 'es', activeTool: 'json' } });
    await waitFor(() => expect(screen.getByTestId('tool-json')).toBeDefined());
    view.unmount();
  });

  it('filtra la paleta por nombre corto y muestra estado vacío', async () => {
    mockBrowser({ devToolboxState: { language: 'es', activeTool: 'json' } });
    const view = render(<App />);
    await waitFor(() => expect(screen.getByTestId('tool-json')).toBeDefined());
    fireEvent.click(screen.getByRole('button', { name: /Comandos/ }));
    const dialog = screen.getByRole('dialog', { name: 'Paleta de comandos' });
    const search = within(dialog).getByPlaceholderText('Buscar herramienta…');
    fireEvent.change(search, { target: { value: 'a11y' } });
    expect(within(dialog).getByRole('button', { name: /A11y visual/ })).toBeDefined();
    fireEvent.change(search, { target: { value: 'zzz-sin-resultados' } });
    expect(within(dialog).getByText('Sin resultados para esa búsqueda.')).toBeDefined();
    view.unmount();
  });

  it('mantiene el foco dentro de la paleta y lo devuelve al cerrarla', async () => {
    mockBrowser({ devToolboxState: { language: 'es', activeTool: 'json' } });
    const view = render(<App />);
    await waitFor(() => expect(screen.getByTestId('tool-json')).toBeDefined());
    const trigger = screen.getByRole('button', { name: /Comandos/ });
    trigger.focus();
    fireEvent.click(trigger);

    const dialog = screen.getByRole('dialog', { name: 'Paleta de comandos' });
    expect(dialog.contains(document.activeElement)).toBe(true);

    const focusable = focusableElements(dialog as HTMLElement);
    const last = focusable[focusable.length - 1]!;
    last.focus();
    fireEvent.keyDown(last, { key: 'Tab' });
    expect(document.activeElement).toBe(focusable[0]);
    fireEvent.keyDown(focusable[0]!, { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(last);

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'Paleta de comandos' })).toBeNull();
    expect(document.activeElement).toBe(trigger);
    view.unmount();
  });

  it('cierra la paleta con Escape', async () => {
    mockBrowser({ devToolboxState: { language: 'es', activeTool: 'json' } });
    const view = render(<App />);
    await waitFor(() => expect(screen.getByTestId('tool-json')).toBeDefined());
    fireEvent.click(screen.getByRole('button', { name: /Comandos/ }));
    expect(screen.getByRole('dialog', { name: 'Paleta de comandos' })).toBeDefined();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'Paleta de comandos' })).toBeNull();
    view.unmount();
  });

  it('muestra el nombre corto localizado en el botón móvil', async () => {
    mockBrowser({ devToolboxState: { language: 'en', activeTool: 'time-uuid' } });
    const view = render(<App />);
    await waitFor(() => expect(screen.getByTestId('tool-time-uuid')).toBeDefined());
    const mobile = document.querySelector('button[aria-haspopup="dialog"]');
    expect(mobile?.textContent).toBe('Time');
    expect(mobile?.textContent).not.toBe('Tiempo');
    view.unmount();
  });

  it('conserva el estado de la herramienta al reseleccionar sin remontar', async () => {
    mockBrowser({ devToolboxState: { language: 'es', activeTool: 'json' } });
    const view = render(<App />);
    await waitFor(() => expect(screen.getByTestId('tool-json')).toBeDefined());
    const node = screen.getByTestId('tool-json') as HTMLInputElement;
    fireEvent.change(node, { target: { value: 'abc' } });
    const nav = screen.getByRole('navigation');
    fireEvent.click(within(nav).getByRole('button', { name: 'JSON' }));
    const same = screen.getByTestId('tool-json') as HTMLInputElement;
    expect(same).toBe(node);
    expect(same.value).toBe('abc');
    expect(mounts.nodes.size).toBe(1);
    view.unmount();
  });

  it('avisa cuando el estado no se pudo guardar por cuota', async () => {
    const get = vi.fn(async () => ({ devToolboxState: { language: 'es', activeTool: 'json' } }));
    const set = vi.fn(() => Promise.reject(new Error('QUOTA_BYTES quota exceeded')));
    vi.stubGlobal('browser', {
      storage: { local: { get, set, remove: vi.fn(async () => undefined) }, onChanged: { addListener: vi.fn(), removeListener: vi.fn() } },
    });
    const view = render(<App />);
    await waitFor(() => expect(screen.getByTestId('tool-json')).toBeDefined());
    expect(screen.queryByRole('alert')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Tema: sistema. Cambiar a claro.' }));
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('límite de almacenamiento local'));
    view.unmount();
  });
});
