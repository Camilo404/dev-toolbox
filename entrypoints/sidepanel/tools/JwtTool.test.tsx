// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { JwtTool } from './JwtTool';

afterEach(() => {
  cleanup();
});

const toB64Url = (value: unknown) => btoa(JSON.stringify(value)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
const makeToken = (payload: Record<string, unknown>) => `${toB64Url({ alg: 'HS256', typ: 'JWT' })}.${toB64Url(payload)}.firma`;

describe('JwtTool', () => {
  it('muestra "aún no válido" cuando nbf está en el futuro', () => {
    const token = makeToken({ sub: '1', nbf: Math.floor(Date.now() / 1000) + 3600 });
    render(<JwtTool initialInput={token} />);
    expect(screen.getByText(/Aún no válido hasta/)).toBeTruthy();
    expect(screen.getByText('nbf', { selector: 'b' })).toBeTruthy();
  });

  it('conserva el valor verbatim al escribir (sin trim por tecla)', () => {
    render(<JwtTool />);
    const box = screen.getByLabelText('Token JWT') as HTMLTextAreaElement;
    fireEvent.change(box, { target: { value: '  abc.def.ghi  ' } });
    expect(box.value).toBe('  abc.def.ghi  ');
  });

  it('el pegado elimina los espacios en blanco', () => {
    render(<JwtTool />);
    const box = screen.getByLabelText('Token JWT') as HTMLTextAreaElement;
    fireEvent.paste(box, { clipboardData: { getData: () => 'abc def\nghi' } });
    expect(box.value).toBe('abcdefghi');
  });
});
