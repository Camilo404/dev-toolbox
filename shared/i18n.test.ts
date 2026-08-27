import { describe, expect, it } from 'vitest';
import { createTranslator } from './i18n';

describe('createTranslator', () => {
  it('uses Spanish translations', () => {
    expect(createTranslator('es')('shell.tools')).toBe('Herramientas');
  });

  it('uses English translations and interpolates values', () => {
    const t = createTranslator('en');
    expect(t('shell.tools')).toBe('Tools');
    expect(t('shell.openIn', { tool: 'JSON' })).toBe('Open in JSON');
  });
});
