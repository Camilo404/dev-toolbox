// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import App from './App';

function mockBrowser(openImpl: () => Promise<unknown>, stored: Record<string, unknown> = {}) {
  const get = vi.fn(async () => stored);
  const set = vi.fn(async () => undefined);
  const open = vi.fn(openImpl);
  vi.stubGlobal('browser', {
    storage: { local: { get, set, remove: vi.fn(async () => undefined) }, onChanged: { addListener: vi.fn(), removeListener: vi.fn() } },
    windows: { getLastFocused: vi.fn(async () => ({ id: 7 })) },
    sidePanel: { open },
  });
  const close = vi.fn();
  Object.defineProperty(window, 'close', { value: close, configurable: true, writable: true });
  return { get, set, open, close };
}

function storedState() {
  return { devToolboxState: { language: 'en', activeTool: 'json' } };
}

beforeEach(() => {
  vi.unstubAllGlobals();
});

afterEach(() => {
  cleanup();
});

describe('popup App', () => {
  it('muestra las 16 herramientas localizadas', async () => {
    mockBrowser(async () => undefined, storedState());
    const view = render(<App />);
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Dev Toolbox' })).toBeDefined());
    const section = screen.getByRole('heading', { name: 'Tools' }).closest('section');
    expect(section).not.toBeNull();
    expect(within(section as HTMLElement).getAllByRole('button')).toHaveLength(16);
    view.unmount();
  });

  it('detecta la herramienta del smart input y habilita la apertura', async () => {
    const { open } = mockBrowser(async () => undefined);
    void open;
    const view = render(<App />);
    await waitFor(() => expect(screen.getByPlaceholderText('Paste JSON, JWT, URL, or text…')).toBeDefined());
    const openButton = screen.getByRole('button', { name: /Open in/ });
    expect((openButton as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByPlaceholderText('Paste JSON, JWT, URL, or text…'), { target: { value: '{"a":1}' } });
    expect(screen.getByRole('button', { name: 'Open in JSON' })).toBeDefined();
    expect((screen.getByRole('button', { name: 'Open in JSON' }) as HTMLButtonElement).disabled).toBe(false);
    view.unmount();
  });

  it('abre la herramienta con la ventana enfocada y cierra el popup', async () => {
    const { set, open, close } = mockBrowser(async () => undefined);
    const view = render(<App />);
    await waitFor(() => expect(screen.getByPlaceholderText('Paste JSON, JWT, URL, or text…')).toBeDefined());
    fireEvent.change(screen.getByPlaceholderText('Paste JSON, JWT, URL, or text…'), { target: { value: '{"a":1}' } });
    fireEvent.click(screen.getByRole('button', { name: 'Open in JSON' }));
    await waitFor(() => expect(open).toHaveBeenCalledWith({ windowId: 7 }));
    expect(set).toHaveBeenCalled();
    expect(close).toHaveBeenCalledTimes(1);
    view.unmount();
  });

  it('muestra un error localizado y no cierra si falla la apertura', async () => {
    const { close } = mockBrowser(async () => {
      throw new Error('denied');
    });
    const view = render(<App />);
    await waitFor(() => expect(screen.getByPlaceholderText('Paste JSON, JWT, URL, or text…')).toBeDefined());
    fireEvent.change(screen.getByPlaceholderText('Paste JSON, JWT, URL, or text…'), { target: { value: '{"a":1}' } });
    fireEvent.click(screen.getByRole('button', { name: 'Open in JSON' }));
    await waitFor(() => expect(screen.getByText('Could not open the tool.')).toBeDefined());
    expect(close).not.toHaveBeenCalled();
    view.unmount();
  });

  it('conserva las tarjetas al escribir en el smart input', async () => {
    mockBrowser(async () => undefined);
    const view = render(<App />);
    await waitFor(() => expect(screen.getByPlaceholderText('Paste JSON, JWT, URL, or text…')).toBeDefined());
    const section = screen.getByRole('heading', { name: 'Tools' }).closest('section') as HTMLElement;
    const before = within(section).getAllByRole('button');
    fireEvent.change(screen.getByPlaceholderText('Paste JSON, JWT, URL, or text…'), { target: { value: '{"a":1}' } });
    const after = within(section).getAllByRole('button');
    expect(after).toHaveLength(before.length);
    for (const [index, node] of after.entries()) {
      expect(node).toBe(before[index]);
    }
    view.unmount();
  });
});
