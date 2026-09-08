import { Accessibility, Braces, ChartNoAxesCombined, Clock3, CodeXml, Database, FileKey2, Fingerprint, GitCompareArrows, Link2, PencilRuler, Pipette, RadioTower, Regex, ScanSearch, TextCursorInput } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { ToolId } from './types';
import type { Translate, TranslationKey } from './i18n';

export interface ToolDefinition {
  id: ToolId;
  name: string;
  shortName: string;
  description: string;
  category: 'Datos' | 'Seguridad' | 'Productividad' | 'Navegador';
  icon: LucideIcon;
  color: string;
}

// Los iconos comparten un tratamiento neutro. El color sólo aparece en el
// estado activo (lo aplica cada contenedor), nunca como decoración por herramienta.
const ICON_CHIP = 'text-slate-600 bg-slate-100 dark:bg-slate-800 dark:text-slate-300';

export const TOOLS: ToolDefinition[] = [
  { id: 'inspector', name: 'Page Inspector', shortName: 'Inspector', description: 'Rendimiento, accesibilidad, seguridad y stack de la pestaña.', category: 'Navegador', icon: ScanSearch, color: ICON_CHIP },
  { id: 'seo', name: 'SEO Audit', shortName: 'SEO', description: 'Revisa SEO on-page, social, técnico y para IA.', category: 'Navegador', icon: ChartNoAxesCombined, color: ICON_CHIP },
  { id: 'network', name: 'Network Monitor', shortName: 'Network', description: 'Captura solicitudes de la pestaña activa.', category: 'Navegador', icon: RadioTower, color: ICON_CHIP },
  { id: 'color', name: 'Color Picker', shortName: 'Color', description: 'Cuentagotas, CSS computado y contraste WCAG.', category: 'Navegador', icon: Pipette, color: ICON_CHIP },
  { id: 'design', name: 'Design Inspector', shortName: 'Design', description: 'Modelo de caja, tipografía, colores y retícula de espaciado.', category: 'Navegador', icon: PencilRuler, color: ICON_CHIP },
  { id: 'visual-a11y', name: 'Visual Accessibility', shortName: 'Visual a11y', description: 'Contraste, objetivos táctiles, foco, movimiento y zoom.', category: 'Navegador', icon: Accessibility, color: ICON_CHIP },
  { id: 'site-storage', name: 'Site Storage', shortName: 'Storage', description: 'Cookies, localStorage y sessionStorage de la pestaña.', category: 'Navegador', icon: Database, color: ICON_CHIP },
  { id: 'json', name: 'JSON & TypeScript', shortName: 'JSON', description: 'Valida, formatea y genera tipos.', category: 'Datos', icon: Braces, color: ICON_CHIP },
  { id: 'jwt', name: 'JWT Inspector', shortName: 'JWT', description: 'Inspecciona tokens y expiración.', category: 'Seguridad', icon: FileKey2, color: ICON_CHIP },
  { id: 'encoders', name: 'Encoders', shortName: 'Encoders', description: 'Base64, URL y entidades HTML.', category: 'Datos', icon: TextCursorInput, color: ICON_CHIP },
  { id: 'time-uuid', name: 'Tiempo & UUID', shortName: 'Tiempo', description: 'Timestamps, zonas horarias y UUID.', category: 'Datos', icon: Clock3, color: ICON_CHIP },
  { id: 'diff', name: 'Text & JSON Diff', shortName: 'Diff', description: 'Compara texto o JSON línea por línea.', category: 'Datos', icon: GitCompareArrows, color: ICON_CHIP },
  { id: 'regex', name: 'Regex Playground', shortName: 'Regex', description: 'Prueba patrones, grupos y reemplazos.', category: 'Datos', icon: Regex, color: ICON_CHIP },
  { id: 'url', name: 'URL Toolbox', shortName: 'URL', description: 'Analiza y edita URLs y sus parámetros.', category: 'Datos', icon: Link2, color: ICON_CHIP },
  { id: 'hash', name: 'Hash Generator', shortName: 'Hash', description: 'Genera hashes SHA con Web Crypto.', category: 'Seguridad', icon: Fingerprint, color: ICON_CHIP },
  { id: 'snippets', name: 'Snippets', shortName: 'Snippets', description: 'Tu biblioteca de código local.', category: 'Productividad', icon: CodeXml, color: ICON_CHIP },
];

export const getTool = (id: ToolId) => TOOLS.find((tool) => tool.id === id)!;

export function isToolId(value: unknown): value is ToolId {
  return typeof value === 'string' && TOOLS.some((tool) => tool.id === value);
}

export const getToolText = (tool: ToolDefinition, t: Translate) => ({
  name: t(`tool.${tool.id}.name` as TranslationKey),
  shortName: t(`tool.${tool.id}.short` as TranslationKey),
  description: t(`tool.${tool.id}.description` as TranslationKey),
});
