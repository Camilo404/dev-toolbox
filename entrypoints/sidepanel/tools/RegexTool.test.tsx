// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { RegexTool } from './RegexTool';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const advanceDebounce = () => {
  act(() => {
    vi.advanceTimersByTime(300);
  });
};

const statValue = (label: string) => {
  const labelNode = screen.getByText(label);
  const container = labelNode.closest('div');
  return container?.querySelectorAll('p')[1]?.textContent ?? '';
};

describe('RegexTool', () => {
  it('aplica debounce antes de calcular coincidencias', () => {
    vi.useFakeTimers();
    render(<RegexTool initialInput="hola mundo" />);
    fireEvent.change(screen.getByLabelText('Patrón'), { target: { value: '([a-z]+)' } });
    expect(statValue('Coincidencias')).toBe('0');
    advanceDebounce();
    expect(screen.getByText('hola')).toBeTruthy();
    expect(statValue('Coincidencias')).toBe('2');
  });

  it('muestra el aviso de truncado con textos de más de 50k', () => {
    vi.useFakeTimers();
    render(<RegexTool initialInput={'x'.repeat(50_001)} />);
    fireEvent.change(screen.getByLabelText('Patrón'), { target: { value: 'x' } });
    advanceDebounce();
    expect(screen.getByText('Texto truncado para pruebas a los primeros 50.000 caracteres.')).toBeTruthy();
    expect(statValue('Coincidencias')).toBe('500');
  });

  it('el conteo y el reemplazo respetan el flag global', () => {
    vi.useFakeTimers();
    render(<RegexTool initialInput="aaa" />);
    fireEvent.change(screen.getByLabelText('Patrón'), { target: { value: 'a' } });
    fireEvent.change(screen.getByLabelText('Reemplazar por'), { target: { value: 'X' } });
    advanceDebounce();
    expect(statValue('Coincidencias')).toBe('3');
    expect((screen.getByLabelText('Reemplazo (respeta flag global)') as HTMLTextAreaElement).value).toBe('XXX');
    fireEvent.click(screen.getByRole('button', { name: /g · Global/ }));
    expect(statValue('Coincidencias')).toBe('1');
    expect((screen.getByLabelText('Reemplazo (respeta flag global)') as HTMLTextAreaElement).value).toBe('Xaa');
  });

  it('un patrón costoso no bloquea: calcula tras el debounce', () => {
    vi.useFakeTimers();
    render(<RegexTool initialInput={'ab'.repeat(100)} />);
    fireEvent.change(screen.getByLabelText('Patrón'), { target: { value: '(a|ab)+$' } });
    expect(statValue('Coincidencias')).toBe('0');
    advanceDebounce();
    expect(statValue('Coincidencias')).toBe('1');
  });
});
