// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { DiffTool } from './DiffTool';

beforeEach(() => {
  vi.useRealTimers();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const statValue = (label: string) => {
  const labelNode = screen.getByText(label);
  const container = labelNode.closest('div');
  return container?.querySelectorAll('p')[1]?.textContent ?? '';
};

describe('DiffTool', () => {
  it('una entrada solo con \\r respeta el límite de 2000 líneas', () => {
    render(<DiffTool initialInput={`${'x\r'.repeat(2001)}`} />);
    expect(screen.getByText(/admite hasta/)).toBeTruthy();
  });

  it('con ignoreWhitespace una línea en blanco equivale a una de espacios', () => {
    vi.useFakeTimers();
    render(<DiffTool initialInput={'a\n   \nb'} />);
    fireEvent.change(screen.getByLabelText('Modificado'), { target: { value: 'a\n\nb' } });
    fireEvent.click(screen.getByLabelText(/Ignorar espacios exteriores/));
    act(() => {
      vi.advanceTimersByTime(300);
    });
    expect(statValue('Sin cambios')).toBe('3');
  });
});
