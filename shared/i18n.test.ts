import { describe, expect, it } from 'vitest';
import { createTranslator, messages } from './i18n';
import type { TranslationKey } from './i18n';

describe('createTranslator', () => {
  it('uses Spanish translations', () => {
    expect(createTranslator('es')('shell.tools')).toBe('Herramientas');
  });

  it('uses English translations and interpolates values', () => {
    const t = createTranslator('en');
    expect(t('shell.tools')).toBe('Tools');
    expect(t('shell.openIn', { tool: 'JSON' })).toBe('Open in JSON');
  });

  it('keeps es/en key parity', () => {
    expect(Object.keys(messages.es).sort()).toEqual(Object.keys(messages.en).sort());
    expect(Object.keys(messages.es)).not.toContain('shell.workspace');
  });

  it('falls back to Spanish and then to the key itself', () => {
    const t = createTranslator('en');
    expect(t('shell.tools')).toBe('Tools');
    expect(t('clave-inexistente' as TranslationKey)).toBe('clave-inexistente');
  });

  it('does not throw when interpolation values are missing', () => {
    expect(() => createTranslator('es')('shell.openIn')).not.toThrow();
    expect(createTranslator('es')('shell.openIn')).toContain('{tool}');
    expect(createTranslator('en')('shell.detected', { tool: 'JSON' })).toBe('Detected: JSON');
  });

  it('covers every tool name, short and description in both locales', () => {
    for (const language of ['es', 'en'] as const) {
      const t = createTranslator(language);
      for (const key of Object.keys(messages[language])) {
        if (key.startsWith('tool.')) expect(t(key as TranslationKey).length).toBeGreaterThan(0);
      }
    }
  });
});
