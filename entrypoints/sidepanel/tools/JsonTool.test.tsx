// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { JsonTool } from './JsonTool';

beforeEach(() => {
  vi.useRealTimers();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const statValue = (label: string) => {
  const labelNode = screen.getByText(label);
  const container = labelNode.closest('div');
  return container?.querySelectorAll('p')[1]?.textContent ?? '';
};

describe('JsonTool', () => {
  it('una carga de 500 niveles no lanza excepción en las estadísticas', () => {
    vi.useFakeTimers();
    let nested: unknown = 1;
    for (let index = 0; index < 500; index++) nested = { a: nested };
    render(<JsonTool initialInput={JSON.stringify(nested)} />);
    act(() => {
      vi.advanceTimersByTime(300);
    });
    expect(statValue('Estado')).toBe('JSON válido');
    expect(statValue('Valores')).not.toBe('—');
  });

  it('la descarga usa Blob con el mime JSON', () => {
    let seen: Blob | undefined;
    vi.stubGlobal('URL', {
      createObjectURL: vi.fn((blob: Blob) => {
        seen = blob;
        return 'blob:1';
      }),
      revokeObjectURL: vi.fn(),
    });
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    render(<JsonTool initialInput='{"b":1,"a":2}' />);
    fireEvent.click(screen.getByRole('button', { name: /Ordenar claves/ }));
    fireEvent.click(screen.getByRole('button', { name: /Descargar/ }));
    expect(click).toHaveBeenCalledTimes(1);
    expect(seen?.type).toBe('application/json');
    click.mockRestore();
  });

  it('un SyntaxError muestra un mensaje localizado con el detalle en un details', () => {
    render(<JsonTool initialInput="{mal" />);
    fireEvent.click(screen.getByRole('button', { name: /Formatear/ }));
    expect(screen.getByText('JSON inválido: revisa la sintaxis de la entrada.')).toBeTruthy();
    expect(screen.getByText('Detalle técnico')).toBeTruthy();
  });

  it('localiza las opciones de sangría', () => {
    render(<JsonTool initialInput="{}" />);
    expect(screen.getByText('2 espacios')).toBeTruthy();
    expect(screen.getByText('4 espacios')).toBeTruthy();
  });
});
