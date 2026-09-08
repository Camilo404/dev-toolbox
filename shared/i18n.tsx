import { createContext, useContext, useMemo } from 'react';
import type { LanguagePreference } from './types';

export type Language = 'en' | 'es';

const messages = {
  es: {
    'common.copy': 'Copiar', 'common.copied': 'Copiado', 'common.copyError': 'Error al copiar', 'common.clipboardError': 'No se pudo acceder al portapapeles',
    'common.lightTheme': 'Usar tema claro', 'common.darkTheme': 'Usar tema oscuro', 'common.result': 'Resultado', 'common.input': 'Entrada', 'common.clear': 'Limpiar',
    'shell.searchPaste': 'Buscar o pegar contenido', 'shell.tools': 'Herramientas', 'shell.localOnly': 'Todo funciona localmente',
    'shell.workspace': 'Espacio de trabajo', 'shell.commands': 'Comandos', 'shell.commandPalette': 'Paleta de comandos', 'shell.close': 'Cerrar', 'shell.smartInput': 'Entrada inteligente',
    'shell.searchTool': 'Buscar herramienta…', 'shell.pasteContent': 'Pega JSON, JWT, URL, Base64, timestamp o texto…', 'shell.detected': 'Detectado: {tool}', 'shell.openIn': 'Abrir en {tool}',
    'popup.openWorkspace': 'Abrir espacio de trabajo', 'popup.tools': 'Herramientas', 'popup.paste': 'Pega JSON, JWT, URL o texto…',
    'tool.inspector.name': 'Inspector de página', 'tool.inspector.short': 'Inspector', 'tool.inspector.description': 'Rendimiento, accesibilidad, seguridad y stack de la pestaña.',
    'tool.seo.name': 'Auditoría SEO', 'tool.seo.short': 'SEO', 'tool.seo.description': 'Revisa SEO on-page, social, técnico y para IA.',
    'tool.network.name': 'Monitor de red', 'tool.network.short': 'Red', 'tool.network.description': 'Captura solicitudes de la pestaña activa.',
    'tool.json.name': 'JSON y TypeScript', 'tool.json.short': 'JSON', 'tool.json.description': 'Valida, formatea y genera tipos.',
    'tool.jwt.name': 'Inspector JWT', 'tool.jwt.short': 'JWT', 'tool.jwt.description': 'Inspecciona tokens y expiración.',
    'tool.encoders.name': 'Codificadores', 'tool.encoders.short': 'Codificadores', 'tool.encoders.description': 'Base64, URL y entidades HTML.',
    'tool.time-uuid.name': 'Tiempo y UUID', 'tool.time-uuid.short': 'Tiempo', 'tool.time-uuid.description': 'Timestamps, zonas horarias y UUID.',
    'tool.diff.name': 'Diferencias de texto y JSON', 'tool.diff.short': 'Diff', 'tool.diff.description': 'Compara texto o JSON línea por línea.',
    'tool.regex.name': 'Laboratorio Regex', 'tool.regex.short': 'Regex', 'tool.regex.description': 'Prueba patrones, grupos y reemplazos.',
    'tool.url.name': 'Herramientas URL', 'tool.url.short': 'URL', 'tool.url.description': 'Analiza y edita URLs y sus parámetros.',
    'tool.hash.name': 'Generador de hash', 'tool.hash.short': 'Hash', 'tool.hash.description': 'Genera hashes SHA con Web Crypto.',
    'tool.color.name': 'Cuentagotas web', 'tool.color.short': 'Color', 'tool.color.description': 'Cuentagotas, CSS computado y contraste WCAG.',
    'tool.design.name': 'Inspector de diseño', 'tool.design.short': 'Diseño', 'tool.design.description': 'Modelo de caja, tipografía, colores y retícula de espaciado.',
    'tool.visual-a11y.name': 'Accesibilidad visual', 'tool.visual-a11y.short': 'A11y visual', 'tool.visual-a11y.description': 'Contraste, objetivos táctiles, foco, movimiento y zoom.',
    'tool.site-storage.name': 'Almacenamiento del sitio', 'tool.site-storage.short': 'Almacén', 'tool.site-storage.description': 'Cookies, localStorage y sessionStorage de la pestaña.',
    'tool.snippets.name': 'Fragmentos', 'tool.snippets.short': 'Fragmentos', 'tool.snippets.description': 'Tu biblioteca de código local.',
  },
  en: {
    'common.copy': 'Copy', 'common.copied': 'Copied', 'common.copyError': 'Copy failed', 'common.clipboardError': 'Could not access the clipboard',
    'common.lightTheme': 'Use light theme', 'common.darkTheme': 'Use dark theme', 'common.result': 'Result', 'common.input': 'Input', 'common.clear': 'Clear',
    'shell.searchPaste': 'Search or paste content', 'shell.tools': 'Tools', 'shell.localOnly': 'Everything works locally',
    'shell.workspace': 'Workspace', 'shell.commands': 'Commands', 'shell.commandPalette': 'Command palette', 'shell.close': 'Close', 'shell.smartInput': 'Smart input',
    'shell.searchTool': 'Search tools…', 'shell.pasteContent': 'Paste JSON, JWT, URL, Base64, timestamp, or text…', 'shell.detected': 'Detected: {tool}', 'shell.openIn': 'Open in {tool}',
    'popup.openWorkspace': 'Open workspace', 'popup.tools': 'Tools', 'popup.paste': 'Paste JSON, JWT, URL, or text…',
    'tool.inspector.name': 'Page Inspector', 'tool.inspector.short': 'Inspector', 'tool.inspector.description': 'Performance, accessibility, security, and stack of the tab.',
    'tool.seo.name': 'SEO Audit', 'tool.seo.short': 'SEO', 'tool.seo.description': 'Reviews on-page, social, technical, and AI-search SEO.',
    'tool.network.name': 'Network Monitor', 'tool.network.short': 'Network', 'tool.network.description': 'Captures requests from the active tab.',
    'tool.json.name': 'JSON & TypeScript', 'tool.json.short': 'JSON', 'tool.json.description': 'Validates, formats, and generates types.',
    'tool.jwt.name': 'JWT Inspector', 'tool.jwt.short': 'JWT', 'tool.jwt.description': 'Inspects tokens and expiration.',
    'tool.encoders.name': 'Encoders', 'tool.encoders.short': 'Encoders', 'tool.encoders.description': 'Base64, URL, and HTML entities.',
    'tool.time-uuid.name': 'Time & UUID', 'tool.time-uuid.short': 'Time', 'tool.time-uuid.description': 'Timestamps, time zones, and UUIDs.',
    'tool.diff.name': 'Text & JSON Diff', 'tool.diff.short': 'Diff', 'tool.diff.description': 'Compares text or JSON line by line.',
    'tool.regex.name': 'Regex Playground', 'tool.regex.short': 'Regex', 'tool.regex.description': 'Tests patterns, captured groups, and replacements.',
    'tool.url.name': 'URL Toolbox', 'tool.url.short': 'URL', 'tool.url.description': 'Analyzes and edits URLs and their parameters.',
    'tool.hash.name': 'Hash Generator', 'tool.hash.short': 'Hash', 'tool.hash.description': 'Generates SHA hashes with Web Crypto.',
    'tool.color.name': 'Web eyedropper', 'tool.color.short': 'Color', 'tool.color.description': 'Eyedropper, computed CSS, and WCAG contrast.',
    'tool.design.name': 'Design inspector', 'tool.design.short': 'Design', 'tool.design.description': 'Box model, typography, colors, and spacing grid.',
    'tool.visual-a11y.name': 'Visual accessibility', 'tool.visual-a11y.short': 'Visual a11y', 'tool.visual-a11y.description': 'Contrast, touch targets, focus, motion, and zoom.',
    'tool.site-storage.name': 'Site storage', 'tool.site-storage.short': 'Storage', 'tool.site-storage.description': 'Cookies, localStorage, and sessionStorage of the tab.',
    'tool.snippets.name': 'Snippets', 'tool.snippets.short': 'Snippets', 'tool.snippets.description': 'Your local code library.',
  },
} as const;

export type TranslationKey = keyof typeof messages.es;
export type Translate = (key: TranslationKey, values?: Record<string, string | number>) => string;

export const detectLanguage = (): Language => {
  const browserLanguage = typeof browser !== 'undefined' && browser.i18n?.getUILanguage?.();
  const language = browserLanguage || navigator.language;
  return language.toLowerCase().startsWith('es') ? 'es' : 'en';
};

export const resolveLanguage = (preference: LanguagePreference): Language => preference === 'system' ? detectLanguage() : preference;

export const createTranslator = (language: Language): Translate => (key, values) => {
  const text = String(messages[language][key]);
  return Object.entries(values ?? {}).reduce<string>((current, [name, value]) => current.replaceAll(`{${name}}`, String(value)), text);
};

const LanguageContext = createContext<Language>('es');
export const LanguageProvider = LanguageContext.Provider;
export const useLanguage = () => useContext(LanguageContext);

export const useTranslation = (): Translate => {
  const language = useLanguage();
  return useMemo(() => createTranslator(language), [language]);
};

export const useLocalized = () => {
  const language = useLanguage();
  return useMemo(() => (spanish: string, english: string) => language === 'en' ? english : spanish, [language]);
};
