// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { AppState, Snippet } from '@/shared/types';
import { SnippetsTool } from './SnippetsTool';

let idCounter = 0;
const baseState: AppState = {
  version: 3,
  theme: 'light',
  language: 'es',
  activeTool: 'json',
  snippets: [],
  colorHistory: [],
  colorPalette: [],
};

beforeEach(() => {
  vi.useRealTimers();
  idCounter = 0;
  vi.stubGlobal('crypto', { randomUUID: () => `test-id-${++idCounter}` });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const setup = (state: AppState = baseState) => {
  const seen: AppState[] = [];
  const setState = (updater: (current: AppState) => AppState) => {
    seen.push(updater(seen.length ? seen[seen.length - 1]! : state));
  };
  const view = render(<SnippetsTool state={state} setState={setState} />);
  return { seen, setState, ...view };
};

const validSnippet = (id: string, title: string): Snippet => ({
  id,
  title,
  content: 'code',
  language: 'typescript',
  tags: ['a'],
  createdAt: 1,
  updatedAt: 2,
});

describe('SnippetsTool', () => {
  it('la importación parcial conserva lo válido e informa omitidos', async () => {
    const { container } = setup();
    const payload = { version: 1, snippets: [validSnippet('1', 'uno'), { bad: true }, validSnippet('2', 'dos')] };
    const fileInput = container.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(fileInput, { target: { files: [new File([JSON.stringify(payload)], 'snippets.json', { type: 'application/json' })] } });
    expect(await screen.findByText('2 importados, 1 omitidos (entradas inválidas).')).toBeTruthy();
  });

  it('distingue el error de tamaño del de forma', async () => {
    const { container } = setup();
    const fileInput = container.querySelector('input[type="file"]') as HTMLInputElement;
    const big = new File(['x'], 'big.json', { type: 'application/json' });
    Object.defineProperty(big, 'size', { value: 6 * 1024 * 1024 });
    fireEvent.change(fileInput, { target: { files: [big] } });
    expect(await screen.findByText('El archivo supera el límite de 5 MiB.')).toBeTruthy();
  });

  it('elimina etiquetas duplicadas al guardar', () => {
    const { seen } = setup();
    fireEvent.change(screen.getByLabelText('Título'), { target: { value: 't' } });
    fireEvent.change(screen.getByLabelText('Etiquetas'), { target: { value: 'a, a, b' } });
    fireEvent.change(screen.getByLabelText('Contenido'), { target: { value: 'c' } });
    fireEvent.click(screen.getByRole('button', { name: /Crear snippet/ }));
    expect(seen.length).toBe(1);
    expect(seen[0]!.snippets[0]!.tags).toEqual(['a', 'b']);
  });

  it('el borrado pide confirmación en dos pasos', () => {
    const withOne: AppState = { ...baseState, snippets: [validSnippet('9', 'demo')] };
    const { seen } = setup(withOne);
    fireEvent.click(screen.getByRole('button', { name: 'Eliminar demo' }));
    expect(screen.getByRole('button', { name: 'Confirmar borrado' }).textContent).toBe('¿Confirmar borrado?');
    expect(seen.length).toBe(0);
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar borrado' }));
    expect(seen.length).toBe(1);
    expect(seen[0]!.snippets).toEqual([]);
  });
});
