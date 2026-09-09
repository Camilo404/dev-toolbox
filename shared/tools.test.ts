import { describe, expect, it } from 'vitest';
import { createTranslator, messages } from './i18n';
import type { ToolId } from './types';
import { getTool, getToolText, isToolId, TOOLS } from './tools';

const TOOL_IDS: ToolId[] = ['inspector', 'seo', 'network', 'color', 'design', 'visual-a11y', 'site-storage', 'json', 'jwt', 'encoders', 'time-uuid', 'diff', 'regex', 'url', 'hash', 'snippets'];

describe('tool registry', () => {
  it('registers sixteen tools with unique ids', () => {
    expect(TOOLS).toHaveLength(16);
    expect(new Set(TOOLS.map((tool) => tool.id)).size).toBe(TOOLS.length);
  });

  it('resolves every ToolId through getTool', () => {
    for (const id of TOOL_IDS) {
      expect(getTool(id)?.id).toBe(id);
    }
  });

  it('returns undefined for unknown ids instead of throwing', () => {
    expect(getTool('inexistente' as ToolId)).toBeUndefined();
  });

  it('exposes a localized name, short and description for every id in both locales', () => {
    for (const language of ['es', 'en'] as const) {
      const t = createTranslator(language);
      for (const id of TOOL_IDS) {
        for (const field of ['name', 'short', 'description'] as const) {
          const key = `tool.${id}.${field}`;
          expect(Object.keys(messages[language])).toContain(key);
          const text = getToolText(getTool(id), t)[field === 'short' ? 'shortName' : field];
          expect(text.length).toBeGreaterThan(0);
        }
      }
    }
  });

  it('rejects junk in isToolId', () => {
    expect(isToolId('json')).toBe(true);
    expect(isToolId('inexistente')).toBe(false);
    expect(isToolId(null)).toBe(false);
    expect(isToolId(42)).toBe(false);
    expect(isToolId(undefined)).toBe(false);
  });

  it('returns localized text per language', () => {
    expect(getToolText(getTool('json'), createTranslator('es')).shortName).toBe(messages.es['tool.json.short']);
    expect(getToolText(getTool('json'), createTranslator('en')).shortName).toBe(messages.en['tool.json.short']);
  });

  it('falls back to a localized unknown-tool message', () => {
    expect(getToolText(undefined, createTranslator('es')).shortName).toBe('Herramienta desconocida');
    expect(getToolText(undefined, createTranslator('en')).shortName).toBe('Unknown tool');
  });
});
