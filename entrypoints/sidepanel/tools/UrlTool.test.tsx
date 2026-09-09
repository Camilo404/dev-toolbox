// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { UrlTool } from './UrlTool';

afterEach(() => {
  cleanup();
});

const inputBox = () => screen.getByLabelText('URL') as HTMLTextAreaElement;

describe('UrlTool', () => {
  it('la allowlist conserva mc_custom y solo marca trackers conocidos', () => {
    render(<UrlTool initialInput="https://example.com/?utm_source=x&mc_custom=keep&gclid=1&ref_src=y" />);
    fireEvent.click(screen.getByRole('button', { name: 'Quitar tracking' }));
    const notice = screen.getByText(/Se eliminarán/);
    expect(notice.textContent).toContain('utm_source');
    expect(notice.textContent).toContain('gclid');
    expect(notice.textContent).toContain('ref_src');
    expect(notice.textContent).not.toContain('mc_custom');
    expect(inputBox().value).toContain('utm_source');
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar limpieza' }));
    const value = inputBox().value;
    expect(value).not.toContain('utm_source');
    expect(value).not.toContain('gclid');
    expect(value).not.toContain('ref_src');
    expect(value).toContain('mc_custom=keep');
  });

  it('el primer clic sin trackers informa y no arma confirmación', () => {
    render(<UrlTool initialInput="https://example.com/?a=1" />);
    fireEvent.click(screen.getByRole('button', { name: 'Quitar tracking' }));
    expect(screen.getByText('No se encontraron parámetros de tracking.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Confirmar limpieza' })).toBeNull();
  });

  it('editar la URL desarma la confirmación pendiente', () => {
    render(<UrlTool initialInput="https://example.com/?utm_source=x&a=1" />);
    fireEvent.click(screen.getByRole('button', { name: 'Quitar tracking' }));
    expect(screen.getByRole('button', { name: 'Confirmar limpieza' })).toBeTruthy();
    fireEvent.change(inputBox(), { target: { value: 'https://example.com/?utm_source=x&a=1&b=2' } });
    expect(screen.queryByRole('button', { name: 'Confirmar limpieza' })).toBeNull();
  });
});
