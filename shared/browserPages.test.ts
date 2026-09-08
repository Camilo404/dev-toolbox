import { describe, expect, it } from 'vitest';
import { isProtectedPageUrl } from './browserPages';

describe('isProtectedPageUrl', () => {
  it('bloquea esquemas internos del navegador', () => {
    for (const url of [
      'chrome://newtab/',
      'chrome-extension://abcdef/popup.html',
      'edge://settings/',
      'brave://settings/',
      'opera://about/',
      'about:blank',
      'moz-extension://uuid/panel.html',
      'devtools://devtools/bundled/inspector.html',
    ]) {
      expect(isProtectedPageUrl(url)).toBe(true);
    }
  });

  it('bloquea pseudo-URLs no inyectables (view-source/data/otros)', () => {
    for (const url of [
      'view-source:https://example.com/',
      'data:text/html,<h1>hola</h1>',
      'blob:https://example.com/uuid',
      'filesystem:https://example.com/temporal/f',
      'javascript:void(0)',
      'file:///C:/docs/pagina.html',
    ]) {
      expect(isProtectedPageUrl(url)).toBe(true);
    }
  });

  it('es insensible a mayúsculas y espacios', () => {
    expect(isProtectedPageUrl('  CHROME://settings/  ')).toBe(true);
    expect(isProtectedPageUrl('View-Source:https://example.com/')).toBe(true);
    expect(isProtectedPageUrl('DATA:text/plain,hola')).toBe(true);
    expect(isProtectedPageUrl('  RESOURCE://gre/x  ')).toBe(true);
  });

  it('bloquea esquemas internos de Firefox/Edge no inyectables', () => {
    for (const url of [
      'resource://gre/modules/AppConstants.sys.mjs',
      'jar:file:///C:/x.jar!/content.js',
      'edge-search://local-ntp/',
      'moz-safe-about:home',
    ]) {
      expect(isProtectedPageUrl(url)).toBe(true);
    }
  });

  it('trata entradas no-string y vacias como protegidas (fail-closed)', () => {
    expect(isProtectedPageUrl(undefined)).toBe(true);
    expect(isProtectedPageUrl(null)).toBe(true);
    expect(isProtectedPageUrl(42)).toBe(true);
    expect(isProtectedPageUrl('')).toBe(true);
    expect(isProtectedPageUrl('   ')).toBe(true);
  });

  it('no bloquea URLs web válidas aunque mencionen esos nombres', () => {
    for (const url of [
      'https://example.com/',
      'http://localhost:3000/pagina',
      'https://chrome.example.com/',
      'https://example.com/view-source',
      'https://example.com/?next=data%3Aalgo',
      'https://example.com/blob-export',
    ]) {
      expect(isProtectedPageUrl(url)).toBe(false);
    }
  });
});
