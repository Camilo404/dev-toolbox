// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { HashTool } from './HashTool';

const digestMock = vi.fn(async () => new Uint8Array([0, 1, 2, 255]).buffer as ArrayBuffer);

beforeEach(() => {
  vi.useRealTimers();
  vi.stubGlobal('crypto', {
    randomUUID: () => 'test-uuid',
    getRandomValues: (array: Uint8Array) => array,
    subtle: { digest: digestMock },
  });
  digestMock.mockClear();
  digestMock.mockImplementation(async () => new Uint8Array([0, 1, 2, 255]).buffer as ArrayBuffer);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('HashTool', () => {
  it('muestra el estado pendiente y luego el hash', async () => {
    let resolveDigest!: (buffer: ArrayBuffer) => void;
    digestMock.mockImplementationOnce(() => new Promise<ArrayBuffer>((resolve) => { resolveDigest = resolve; }));
    render(<HashTool />);
    fireEvent.change(screen.getByLabelText('Entrada UTF-8'), { target: { value: 'hola' } });
    expect(await screen.findByText('Calculando hash…')).toBeTruthy();
    await act(async () => {
      resolveDigest(new Uint8Array([1, 2, 3]).buffer as ArrayBuffer);
    });
    expect(await screen.findByDisplayValue('010203')).toBeTruthy();
    expect(screen.queryByText('Calculando hash…')).toBeNull();
  });

  it('codifica entradas grandes sin error con el formato base64', async () => {
    render(<HashTool />);
    fireEvent.change(screen.getByLabelText('Entrada UTF-8'), { target: { value: 'ñ'.repeat(200_000) } });
    fireEvent.click(screen.getByRole('button', { name: 'base64' }));
    const expected = btoa(String.fromCharCode(0, 1, 2, 255));
    expect(await screen.findByDisplayValue(expected)).toBeTruthy();
  });

  it('con archivo adjunto deshabilita el textarea sin perder su contenido', async () => {
    render(<HashTool />);
    fireEvent.change(screen.getByLabelText('Entrada UTF-8'), { target: { value: 'mi texto' } });
    const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(fileInput, { target: { files: [new File(['contenido'], 'nota.txt', { type: 'text/plain' })] } });
    expect(await screen.findByText('nota.txt')).toBeTruthy();
    const textarea = screen.getByLabelText('Archivo') as HTMLTextAreaElement;
    expect(textarea.disabled).toBe(true);
    expect(textarea.value).toBe('mi texto');
    expect(screen.getByText('La entrada de texto está en pausa mientras hay un archivo adjunto. Tu texto se conserva.')).toBeTruthy();
  });
});
