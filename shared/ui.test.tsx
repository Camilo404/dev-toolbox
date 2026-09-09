// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { LanguageProvider, resolveLanguage } from './i18n';
import { CopyButton, ErrorBoundary, LanguageButton, ThemeButton } from './ui';

beforeEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  vi.stubGlobal('matchMedia', undefined);
  Object.defineProperty(navigator, 'clipboard', {
    value: { writeText: vi.fn(() => Promise.resolve()) },
    configurable: true,
  });
});

afterEach(() => {
  cleanup();
});

afterEach(() => {
  vi.useRealTimers();
});

const clipboard = () => navigator.clipboard as unknown as { writeText: ReturnType<typeof vi.fn> };

describe('CopyButton', () => {
  it('muestra el estado copiado y luego revierte a la etiqueta', async () => {
    vi.useFakeTimers();
    render(<CopyButton value="hola" />);
    fireEvent.click(screen.getByRole('button'));
    await act(async () => {});
    expect(screen.getByRole('status').textContent).toBe('Copiado');
    act(() => {
      vi.advanceTimersByTime(1600);
    });
    expect(screen.getByRole('button').textContent).toContain('Copiar');
  });

  it('muestra el error cuando el portapapeles falla', async () => {
    clipboard().writeText.mockRejectedValueOnce(new Error('denegado'));
    render(<CopyButton value="hola" />);
    fireEvent.click(screen.getByRole('button'));
    await act(async () => {});
    expect(screen.getByRole('status').textContent).toBe('Error al copiar');
    expect(screen.getByRole('button').getAttribute('title')).toBe('No se pudo acceder al portapapeles');
  });

  it('se deshabilita sin valor', () => {
    render(<CopyButton value="" />);
    expect((screen.getByRole('button') as HTMLButtonElement).disabled).toBe(true);
  });

  it('localiza la etiqueta por defecto y respeta la personalizada', () => {
    render(<LanguageProvider value="en"><CopyButton value="x" /></LanguageProvider>);
    expect(screen.getByRole('button').textContent).toContain('Copy');
    render(<CopyButton value="x" label="Copiar JSON" />);
    expect(screen.getByRole('button', { name: /Copiar JSON/ }).textContent).toContain('Copiar JSON');
  });
});

describe('ThemeButton', () => {
  it('cicla sistema → claro → oscuro → sistema sin perder el modo automático', () => {
    const onChange = vi.fn();
    const { rerender } = render(<ThemeButton theme="system" onChange={onChange} />);
    expect(screen.getByRole('button').getAttribute('aria-label')).toBe('Tema: sistema. Cambiar a claro.');
    fireEvent.click(screen.getByRole('button'));
    expect(onChange).toHaveBeenLastCalledWith('light');

    rerender(<ThemeButton theme="light" onChange={onChange} />);
    expect(screen.getByRole('button').getAttribute('aria-label')).toBe('Tema: claro. Cambiar a oscuro.');
    fireEvent.click(screen.getByRole('button'));
    expect(onChange).toHaveBeenLastCalledWith('dark');

    rerender(<ThemeButton theme="dark" onChange={onChange} />);
    expect(screen.getByRole('button').getAttribute('aria-label')).toBe('Tema: oscuro. Cambiar a sistema.');
    fireEvent.click(screen.getByRole('button'));
    expect(onChange).toHaveBeenLastCalledWith('system');
  });

  it('localiza el ciclo en inglés', () => {
    render(<LanguageProvider value="en"><ThemeButton theme="dark" onChange={() => {}} /></LanguageProvider>);
    expect(screen.getByRole('button').getAttribute('aria-label')).toBe('Theme: dark. Switch to system.');
  });
});

describe('LanguageButton', () => {
  it('cicla automático → español → inglés → automático', () => {
    const onChange = vi.fn();
    const { rerender } = render(<LanguageButton language="system" onChange={onChange} />);
    expect(screen.getByRole('button').getAttribute('aria-label')).toBe('Idioma: automático. Cambiar a español.');
    fireEvent.click(screen.getByRole('button'));
    expect(onChange).toHaveBeenLastCalledWith('es');

    rerender(<LanguageButton language="es" onChange={onChange} />);
    const button = screen.getByRole('button');
    expect(button.getAttribute('aria-label')).toBe('Idioma: español. Cambiar a inglés.');
    expect(button.textContent).toBe('ES');
    fireEvent.click(button);
    expect(onChange).toHaveBeenLastCalledWith('en');

    rerender(<LanguageButton language="en" onChange={onChange} />);
    fireEvent.click(screen.getByRole('button'));
    expect(onChange).toHaveBeenLastCalledWith('system');
  });

  it('marca visualmente el modo automático y muestra el idioma resuelto', () => {
    const { rerender } = render(<LanguageButton language="system" onChange={() => {}} />);
    const button = screen.getByRole('button');
    expect(button.textContent).toBe(resolveLanguage('system').toUpperCase());
    expect(button.querySelector('[aria-hidden="true"]')).not.toBeNull();
    rerender(<LanguageButton language="es" onChange={() => {}} />);
    expect(screen.getByRole('button').querySelector('[aria-hidden="true"]')).toBeNull();
  });

  it('localiza el aria-label en inglés', () => {
    render(<LanguageProvider value="en"><LanguageButton language="en" onChange={() => {}} /></LanguageProvider>);
    expect(screen.getByRole('button').getAttribute('aria-label')).toBe('Language: English. Switch to automatic.');
  });
});

describe('ErrorBoundary', () => {
  it('muestra un fallback localizado y se recupera al reintentar', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    let shouldThrow = true;
    const Bomb = () => {
      if (shouldThrow) throw new Error('boom');
      return <p>recuperado</p>;
    };
    render(<LanguageProvider value="es"><ErrorBoundary><Bomb /></ErrorBoundary></LanguageProvider>);
    expect(screen.getByRole('alert').textContent).toContain('Algo salió mal');
    shouldThrow = false;
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
    expect(screen.getByText('recuperado').textContent).toBe('recuperado');
    error.mockRestore();
  });
});
