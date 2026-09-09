import { Accessibility, Braces, ChartNoAxesCombined, Clock3, CodeXml, Database, FileKey2, Fingerprint, GitCompareArrows, Link2, PencilRuler, Pipette, RadioTower, Regex, ScanSearch, TextCursorInput } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { ToolId } from './types';
import type { Translate, TranslationKey } from './i18n';

export interface ToolDefinition {
  id: ToolId;
  icon: LucideIcon;
  color: string;
}

export type ToolI18nKey = `tool.${ToolId}.${'name' | 'short' | 'description'}`;

// Los iconos comparten un tratamiento neutro. El color sólo aparece en el
// estado activo (lo aplica cada contenedor), nunca como decoración por herramienta.
const ICON_CHIP = 'text-slate-600 bg-slate-100 dark:bg-slate-800 dark:text-slate-300';

export const TOOLS: ToolDefinition[] = [
  { id: 'inspector', icon: ScanSearch, color: ICON_CHIP },
  { id: 'seo', icon: ChartNoAxesCombined, color: ICON_CHIP },
  { id: 'network', icon: RadioTower, color: ICON_CHIP },
  { id: 'color', icon: Pipette, color: ICON_CHIP },
  { id: 'design', icon: PencilRuler, color: ICON_CHIP },
  { id: 'visual-a11y', icon: Accessibility, color: ICON_CHIP },
  { id: 'site-storage', icon: Database, color: ICON_CHIP },
  { id: 'json', icon: Braces, color: ICON_CHIP },
  { id: 'jwt', icon: FileKey2, color: ICON_CHIP },
  { id: 'encoders', icon: TextCursorInput, color: ICON_CHIP },
  { id: 'time-uuid', icon: Clock3, color: ICON_CHIP },
  { id: 'diff', icon: GitCompareArrows, color: ICON_CHIP },
  { id: 'regex', icon: Regex, color: ICON_CHIP },
  { id: 'url', icon: Link2, color: ICON_CHIP },
  { id: 'hash', icon: Fingerprint, color: ICON_CHIP },
  { id: 'snippets', icon: CodeXml, color: ICON_CHIP },
];

export const getTool = (id: ToolId): ToolDefinition | undefined => TOOLS.find((tool) => tool.id === id);

export function isToolId(value: unknown): value is ToolId {
  return typeof value === 'string' && TOOLS.some((tool) => tool.id === value);
}

const toolKey = (id: ToolId, field: 'name' | 'short' | 'description'): TranslationKey => `tool.${id}.${field}` as ToolI18nKey;

export const getToolText = (tool: ToolDefinition | undefined, t: Translate) => {
  if (!tool) {
    const fallback = t('shell.unknownTool');
    return { name: fallback, shortName: fallback, description: fallback };
  }
  return {
    name: t(toolKey(tool.id, 'name')),
    shortName: t(toolKey(tool.id, 'short')),
    description: t(toolKey(tool.id, 'description')),
  };
};
