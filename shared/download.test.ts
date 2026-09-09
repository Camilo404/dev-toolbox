// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { downloadBlob, downloadText } from './download';

beforeEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  document.body.innerHTML = '';
});

describe('downloadBlob', () => {
  it('anexa el anchor, hace click, lo retira y programa el revoke', () => {
    vi.useFakeTimers();
    const revoke = vi.fn();
    vi.stubGlobal('URL', { createObjectURL: vi.fn(() => 'blob:fake'), revokeObjectURL: revoke });
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    const blob = new Blob(['hola'], { type: 'text/plain' });

    downloadBlob(blob, 'hola.txt');

    expect(click).toHaveBeenCalledTimes(1);
    expect(document.body.querySelector('a')).toBeNull();
    expect(revoke).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1500);
    expect(revoke).toHaveBeenCalledWith('blob:fake');
    click.mockRestore();
  });
});

describe('downloadText', () => {
  it('envuelve el texto en un Blob y usa el nombre indicado', () => {
    vi.useFakeTimers();
    const urls = new Map<string, Blob>();
    vi.stubGlobal('URL', {
      createObjectURL: vi.fn((blob: Blob) => {
        const url = `blob:${urls.size}`;
        urls.set(url, blob);
        return url;
      }),
      revokeObjectURL: vi.fn(),
    });
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      expect(this.download).toBe('notas.txt');
      expect(this.href).toBe('blob:0');
      expect(this.isConnected).toBe(true);
    });
    downloadText('contenido', 'notas.txt');
    expect(click).toHaveBeenCalledTimes(1);
    expect(document.body.querySelector('a')).toBeNull();
    click.mockRestore();
  });

  it('respeta el mime indicado', async () => {
    vi.useFakeTimers();
    let seen: Blob | undefined;
    vi.stubGlobal('URL', {
      createObjectURL: vi.fn((blob: Blob) => {
        seen = blob;
        return 'blob:1';
      }),
      revokeObjectURL: vi.fn(),
    });
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    downloadText('{}', 'datos.json', 'application/json');
    expect(seen?.type).toBe('application/json');
    click.mockRestore();
  });
});
