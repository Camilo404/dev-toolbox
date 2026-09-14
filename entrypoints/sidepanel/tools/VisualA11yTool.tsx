import { Accessibility, AlertTriangle, CheckCircle2, Contrast, Download, ExternalLink, Eye, EyeOff, Info, MousePointerClick, RefreshCw, ScanSearch, XCircle } from 'lucide-react';
import { useMemo, useState } from 'react';
import { explainInjectionError, isProtectedPageUrl, isStoreListingUrl } from '@/shared/browserPages';
import { downloadText } from '@/shared/download';
import { useLocalized } from '@/shared/i18n';
import { CopyButton, EmptyState, ErrorMessage, ToolHeader } from '@/shared/ui';
import {
  analyzeTextSamples,
  auditVisualSnapshot,
  buildHighlightPlan,
  buildVisualMarkdown,
  calculateVisualScore,
  sanitizeSnapshot,
  sortVisualFindings,
  suggestContrastFix,
} from '@/shared/visualA11y';
import type { VisualCategory, VisualFinding, VisualHighlight, VisualSnapshot } from '@/shared/visualA11y';
import { buildAuditFilename } from '@/shared/socialMeta';

type VisualView = 'summary' | VisualCategory;
const VIEWS: VisualView[] = ['summary', 'contrast', 'touch', 'focus', 'motion', 'viewport'];

type LocalizeFn = (es: string, en: string) => string;

const VISUAL_CATEGORY_LABEL: Record<VisualCategory, readonly [string, string]> = {
  contrast: ['Contraste', 'Contrast'],
  touch: ['Táctil', 'Touch'],
  focus: ['Foco', 'Focus'],
  motion: ['Movimiento', 'Motion'],
  viewport: ['Viewport', 'Viewport'],
};

function visualViewLabel(view: VisualView, l: LocalizeFn): string {
  return view === 'summary' ? l('Resumen', 'Summary') : l(...VISUAL_CATEGORY_LABEL[view]);
}

// Se ejecuta en la página inspeccionada (mundo aislado). Debe ser
// autocontenida: sin imports ni referencias externas para que
// `browser.scripting.executeScript` pueda serializarla.
async function collectVisualSnapshotData(): Promise<unknown> {
  const ATTR = 'data-dev-toolbox-visual-a11y';
  const escapeCss = (value: string): string => {
    try {
      const css = (window as unknown as { CSS?: { escape?: (v: string) => string } }).CSS;
      if (css && typeof css.escape === 'function') return css.escape(value);
    } catch { /* sin CSS.escape */ }
    return value.replace(/[^a-zA-Z0-9_-]/g, (ch) => `\\${ch}`);
  };
  const buildSelector = (element: Element): string => {
    const parts: string[] = [];
    let node: Element | null = element;
    for (let depth = 0; node && depth < 4; depth += 1) {
      let part = node.tagName.toLowerCase();
      const id = node.getAttribute('id');
      if (id) {
        part += `#${escapeCss(id)}`;
        parts.unshift(part);
        break;
      }
      const classes = (node.getAttribute('class') ?? '').trim().split(/\s+/).filter(Boolean).slice(0, 2).map(escapeCss);
      if (classes.length) part += `.${classes.join('.')}`;
      parts.unshift(part);
      node = node.parentElement;
    }
    return parts.join(' > ');
  };
  const parseChannelToken = (token: string): number | null => {
    const trimmed = token.trim();
    if (!trimmed) return null;
    if (trimmed.endsWith('%')) {
      const amount = Number(trimmed.slice(0, -1).trim());
      if (!Number.isFinite(amount)) return null;
      return Math.max(0, Math.min(255, Math.round((amount / 100) * 255)));
    }
    const amount = Number(trimmed);
    if (!Number.isFinite(amount)) return null;
    return Math.max(0, Math.min(255, Math.round(amount)));
  };
  const parseAlphaToken = (token: string): number | null => {
    const trimmed = token.trim();
    if (!trimmed) return null;
    if (trimmed.endsWith('%')) {
      const amount = Number(trimmed.slice(0, -1).trim());
      if (!Number.isFinite(amount)) return null;
      return Math.max(0, Math.min(1, amount / 100));
    }
    const amount = Number(trimmed);
    if (!Number.isFinite(amount)) return null;
    return Math.max(0, Math.min(1, amount));
  };
  const parseRgb = (value: string): { r: number; g: number; b: number; a: number } | null => {
    const match = /rgba?\(\s*(.+)\s*\)/i.exec(value);
    if (!match) return null;
    const inner = match[1] ?? '';
    const slashIndex = inner.indexOf('/');
    let main = inner;
    let alphaToken: string | null = null;
    if (slashIndex >= 0) {
      main = inner.slice(0, slashIndex);
      alphaToken = inner.slice(slashIndex + 1);
      if (!alphaToken.trim()) return null;
    }
    let tokens: string[];
    if (main.includes(',')) {
      if (alphaToken !== null) return null;
      tokens = main.split(',').map((part) => part.trim());
      if (tokens.length !== 3 && tokens.length !== 4) return null;
    } else {
      tokens = main.trim().split(/\s+/).filter(Boolean);
      if (tokens.length !== 3) return null;
      if (alphaToken !== null) tokens.push(alphaToken.trim());
    }
    if (tokens.length !== 3 && tokens.length !== 4) return null;
    const r = parseChannelToken(tokens[0] ?? '');
    const g = parseChannelToken(tokens[1] ?? '');
    const b = parseChannelToken(tokens[2] ?? '');
    if (r === null || g === null || b === null) return null;
    if (tokens.length === 3) return { r, g, b, a: 1 };
    const a = parseAlphaToken(tokens[3] ?? '');
    if (a === null) return null;
    return { r, g, b, a };
  };
  const isUnmeasurableBg = (value: string): boolean => {
    const lowered = value.toLowerCase();
    return lowered.includes('gradient') || lowered.includes('url(') || lowered.includes('color-mix') || lowered.includes('oklch') || lowered.includes('oklab') || lowered.includes('color(');
  };
  const compositeOver = (fg: { r: number; g: number; b: number; a: number }, bg: { r: number; g: number; b: number; a: number }): { r: number; g: number; b: number; a: number } => {
    const alpha = fg.a + bg.a * (1 - fg.a);
    if (alpha <= 0) return { r: 0, g: 0, b: 0, a: 0 };
    const r = (fg.r * fg.a + bg.r * bg.a * (1 - fg.a)) / alpha;
    const g = (fg.g * fg.a + bg.g * bg.a * (1 - fg.a)) / alpha;
    const b = (fg.b * fg.a + bg.b * bg.a * (1 - fg.a)) / alpha;
    return { r: Math.round(r), g: Math.round(g), b: Math.round(b), a: Math.round(alpha * 1000) / 1000 };
  };
  const resolveBgChain = (element: Element): { bg: { r: number; g: number; b: number }; unmeasurable: boolean; source: string } => {
    const chain: { r: number; g: number; b: number; a: number }[] = [];
    let node: Element | null = element;
    for (let depth = 0; node && depth < 6; depth += 1) {
      try {
        const style = getComputedStyle(node);
        const image = style.backgroundImage;
        if (image && image !== 'none') return { bg: { r: 255, g: 255, b: 255 }, unmeasurable: true, source: 'image' };
        const color = style.backgroundColor;
        if (isUnmeasurableBg(color)) return { bg: { r: 255, g: 255, b: 255 }, unmeasurable: true, source: 'gradient/color-mix' };
        const rgb = parseRgb(color);
        if (rgb) chain.push(rgb);
      } catch { /* sigue subiendo */ }
      node = node.parentElement;
    }
    let bg = { r: 255, g: 255, b: 255, a: 1 };
    for (let index = chain.length - 1; index >= 0; index -= 1) {
      bg = compositeOver(chain[index]!, bg);
    }
    return { bg: { r: bg.r, g: bg.g, b: bg.b }, unmeasurable: false, source: 'solid' };
  };
  const isVisible = (element: Element): boolean => {
    try {
      const rect = element.getBoundingClientRect();
      if (rect.width < 2 || rect.height < 2) return false;
      const style = getComputedStyle(element);
      if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') return false;
      return true;
    } catch {
      return false;
    }
  };
  const sectionOf = (element: Element): string => {
    const ancestor = element.closest('main, article, section, nav, header, footer, aside');
    if (!ancestor) return 'other';
    return ancestor.tagName.toLowerCase();
  };

  const allTextCandidates = [...document.querySelectorAll('h1, h2, h3, h4, p, li, a, button, span, td, th, label, small')];
  const totalTexts = allTextCandidates.length;
  const bySection = new Map<string, Element[]>();
  for (const element of allTextCandidates) {
    const key = sectionOf(element);
    const list = bySection.get(key) ?? [];
    list.push(element);
    bySection.set(key, list);
  }
  const sectionOrder = ['main', 'article', 'section', 'other', 'header', 'nav', 'aside', 'footer'];
  const orderedCandidates: Element[] = [];
  for (const section of sectionOrder) {
    const list = bySection.get(section) ?? [];
    for (const element of list.slice(0, 40)) orderedCandidates.push(element);
  }
  for (const [section, list] of bySection) {
    if (!sectionOrder.includes(section)) {
      for (const element of list.slice(0, 20)) orderedCandidates.push(element);
    }
  }

  const texts: unknown[] = [];
  let stableId = 0;
  for (let index = 0; index < orderedCandidates.length && texts.length < 120; index += 1) {
    const element = orderedCandidates[index]!;
    if (!isVisible(element)) continue;
    const text = (element.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 160);
    if (!text) continue;
    try {
      const style = getComputedStyle(element);
      const fgRaw = parseRgb(style.color);
      if (!fgRaw) continue;
      const resolved = resolveBgChain(element);
      const id = `visual-${stableId += 1}`;
      try { element.setAttribute(ATTR, id); } catch { /* sin permiso */ }
      const size = Number.parseFloat(style.fontSize);
      const weightRaw = style.fontWeight.trim().toLowerCase();
      const weight = weightRaw === 'bold' ? 700 : weightRaw === 'normal' ? 400 : Number(weightRaw) || 400;
      if (resolved.unmeasurable) {
        texts.push({
          id,
          selector: buildSelector(element),
          tag: element.tagName.toLowerCase(),
          text,
          fontSizePx: Number.isFinite(size) ? size : 16,
          fontWeight: weight,
          fg: { r: fgRaw.r, g: fgRaw.g, b: fgRaw.b, a: fgRaw.a },
          bg: { r: 255, g: 255, b: 255 },
          unmeasurable: true,
          bgSource: resolved.source,
        });
        continue;
      }
      const effectiveFg = fgRaw.a < 1 ? compositeOver(fgRaw, { r: resolved.bg.r, g: resolved.bg.g, b: resolved.bg.b, a: 1 }) : fgRaw;
      texts.push({
        id,
        selector: buildSelector(element),
        tag: element.tagName.toLowerCase(),
        text,
        fontSizePx: Number.isFinite(size) ? size : 16,
        fontWeight: weight,
        fg: { r: effectiveFg.r, g: effectiveFg.g, b: effectiveFg.b },
        bg: resolved.bg,
      });
    } catch { /* muestra ilegible: se omite */ }
  }

  const allInteractive = [...document.querySelectorAll('a[href], button, input, select, textarea, [role="button"], [tabindex]:not([tabindex="-1"])')];
  const totalTargets = allInteractive.length;
  const mainInteractive = allInteractive.filter((element) => !!element.closest('main'));
  const restInteractive = allInteractive.filter((element) => !element.closest('main'));
  const orderedInteractive = [...mainInteractive.slice(0, 80), ...restInteractive.slice(0, 70)];
  const targets: unknown[] = [];
  const focus: unknown[] = [];
  for (let index = 0; index < orderedInteractive.length; index += 1) {
    const element = orderedInteractive[index]!;
    if (!isVisible(element)) continue;
    try {
      const rect = element.getBoundingClientRect();
      const style = getComputedStyle(element);
      const id = `visual-${stableId += 1}`;
      try { element.setAttribute(ATTR, id); } catch { /* sin permiso */ }
      targets.push({
        id,
        selector: buildSelector(element),
        tag: element.tagName.toLowerCase(),
        width: rect.width,
        height: rect.height,
      });
      if (focus.length < 120) {
        const outlineStyleNone = style.outlineStyle === 'none';
        const outlineWidthZero = style.outlineWidth === '0px' || style.outlineWidth === '0';
        const outlineTransparent = style.outlineColor === 'transparent' || /rgba\(\s*0\s*,\s*0\s*,\s*0\s*,\s*0\s*\)/i.test(style.outlineColor);
        focus.push({
          id,
          selector: buildSelector(element),
          tag: element.tagName.toLowerCase(),
          outlineNone: outlineStyleNone || outlineWidthZero || outlineTransparent,
        });
      }
    } catch { /* se omite */ }
    if (targets.length >= 120) break;
  }

  let focusRuleCount = 0;
  let hasReducedMotionRule = false;
  let skippedSheets = 0;
  try {
    for (const sheet of [...document.styleSheets].slice(0, 30)) {
      let rules: CSSRuleList | null = null;
      try {
        rules = sheet.cssRules;
      } catch { skippedSheets += 1; continue; }
      if (!rules) continue;
      for (let index = 0; index < Math.min(rules.length, 400); index += 1) {
        const rule = rules[index];
        if (!rule) continue;
        try {
          const selectorText = (rule as CSSStyleRule).selectorText ?? '';
          const text = selectorText || rule.cssText || '';
          if (/:focus-visible/i.test(selectorText) || /:focus/i.test(text)) focusRuleCount += 1;
          if (/prefers-reduced-motion/i.test(text)) hasReducedMotionRule = true;
        } catch { /* regla ilegible */ }
      }
      if (focusRuleCount > 999) break;
    }
  } catch { /* hojas inaccesibles */ }
  if (!hasReducedMotionRule) {
    try {
      hasReducedMotionRule = [...document.querySelectorAll('style')].slice(0, 20).some((tag) => /prefers-reduced-motion/i.test(tag.textContent ?? ''));
    } catch { /* sin acceso */ }
  }

  let animatedCount = 0;
  let transitionCount = 0;
  for (const element of [...orderedCandidates.slice(0, 60), ...orderedInteractive.slice(0, 60)]) {
    try {
      const style = getComputedStyle(element);
      if (style.animationName !== 'none' && style.animationName !== '') animatedCount += 1;
      if (style.transitionDuration !== '0s' && style.transitionDuration !== '0s, 0s' && style.transitionDuration !== '') transitionCount += 1;
    } catch { /* se omite */ }
  }

  const viewport = document.querySelector<HTMLMetaElement>('meta[name="viewport"]')?.content ?? '';
  return {
    url: location.href,
    viewportBlocksZoom: /user-scalable\s*=\s*(no|0)/i.test(viewport) || /maximum-scale\s*=\s*1(\.0)?\b/i.test(viewport),
    texts,
    targets,
    focus,
    focusRuleCount,
    motion: { animatedCount, transitionCount, hasReducedMotionRule },
    sampleCoverage: {
      texts: texts.length,
      totalTexts,
      targets: targets.length,
      totalTargets,
      focus: focus.length,
      totalFocus: totalTargets,
      skippedSheets,
    },
  };
}

// Marca los elementos problemáticos con un outline de alto contraste.
// Reencuentra por el id estable marcado en la recolección
// (`data-dev-toolbox-visual-a11y="visual-N"`); solo como fallback usa el
// selector regenerado. El resaltado vive en `-hl` para no borrar el id.
function applyVisualHighlightsInPage(plan: { id?: string; selector: string; kind: string }[], options?: { scroll?: boolean }): number {
  const attr = 'data-dev-toolbox-visual-a11y';
  const hl = `${attr}-hl`;
  const styleId = 'dev-toolbox-visual-a11y-style';
  let style = document.getElementById(styleId);
  if (!style) {
    style = document.createElement('style');
    style.id = styleId;
    style.textContent = `[${hl}="contrast"]{outline:3px solid #dc2626 !important;outline-offset:2px !important;}` +
      `[${hl}="target"]{outline:3px dashed #d97706 !important;outline-offset:2px !important;}` +
      `[${hl}="focus"]{outline:3px solid #2563eb !important;outline-offset:2px !important;}`;
    document.documentElement.appendChild(style);
  }
  const shouldScroll = !options || options.scroll !== false;
  const escapeId = (value: string): string => {
    try {
      const css = (window as unknown as { CSS?: { escape?: (v: string) => string } }).CSS;
      if (css && typeof css.escape === 'function') return css.escape(value);
    } catch { /* sin CSS.escape */ }
    return value.replace(/[^a-zA-Z0-9_-]/g, (ch) => `\\${ch}`);
  };
  let applied = 0;
  let first: HTMLElement | null = null;
  for (const item of plan.slice(0, 100)) {
    if (!item) continue;
    const kind = item.kind === 'target' || item.kind === 'focus' ? item.kind : 'contrast';
    try {
      let target: Element | null = null;
      if (item.id) {
        try {
          target = document.querySelector(`[${attr}="${escapeId(item.id)}"]`);
        } catch {
          target = null;
        }
        if (target instanceof HTMLElement) {
          target.setAttribute(hl, kind);
          if (!first) first = target;
          applied += 1;
          continue;
        }
      }
      if (typeof item.selector === 'string' && item.selector) {
        target = document.querySelector(item.selector);
        if (target instanceof HTMLElement) {
          target.setAttribute(hl, kind);
          if (!first) first = target;
          applied += 1;
        }
      }
    } catch { /* selector inválido en la página */ }
  }
  if (shouldScroll && first) {
    try { first.scrollIntoView({ block: 'center' }); } catch { /* scroll opcional */ }
  }
  return applied;
}

function clearVisualHighlightsInPage(): number {
  const hl = 'data-dev-toolbox-visual-a11y-hl';
  const marked = document.querySelectorAll(`[${hl}]`);
  const count = marked.length;
  marked.forEach((element) => element.removeAttribute(hl));
  document.getElementById('dev-toolbox-visual-a11y-style')?.remove();
  return count;
}

export function VisualA11yTool() {
  const l = useLocalized();
  const [data, setData] = useState<VisualSnapshot | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [highlighting, setHighlighting] = useState(false);
  const [highlighted, setHighlighted] = useState(0);
  const [scrollOnHighlight, setScrollOnHighlight] = useState(true);
  const [view, setView] = useState<VisualView>('summary');
  const [onlyIssues, setOnlyIssues] = useState(false);

  const findings = useMemo(() => (data ? sortVisualFindings(auditVisualSnapshot(data)) : []), [data]);
  const score = findings.length ? calculateVisualScore(findings) : 0;
  const plan = useMemo<VisualHighlight[]>(() => (data ? buildHighlightPlan(data) : []), [data]);
  const markdown = useMemo(() => (data ? buildVisualMarkdown(data, findings, score) : ''), [data, findings, score]);
  const jsonExport = useMemo(() => (data ? JSON.stringify(data, null, 2) : ''), [data]);
  const textResults = useMemo(() => (data ? analyzeTextSamples(data.texts) : []), [data]);
  const sampleById = useMemo(() => new Map((data?.texts ?? []).map((sample) => [sample.id, sample])), [data]);
  const worstTexts = useMemo(() => [...textResults].sort((a, b) => a.ratio - b.ratio).slice(0, 5), [textResults]);
  const smallestTargets = useMemo(
    () => (data ? [...data.targets].sort((a, b) => Math.min(a.width, a.height) - Math.min(b.width, b.height)).slice(0, 5) : []),
    [data],
  );
  const visibleFindings = findings
    .filter((item) => view === 'summary' || item.category === view)
    .filter((item) => !onlyIssues || item.severity === 'error' || item.severity === 'warning');

  const inspect = async () => {
    setLoading(true);
    setError('');
    setHighlighted(0);
    try {
      const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
      if (!tab?.id || !tab.url || isProtectedPageUrl(tab.url)) {
        if (tab?.url && isStoreListingUrl(tab.url)) throw new Error(explainInjectionError({ message: 'chromewebstore' }).es);
        throw new Error(l('Esta página está protegida por el navegador y no puede auditarse.', 'This page is protected by the browser and cannot be audited.'));
      }
      const results = await browser.scripting.executeScript({ target: { tabId: tab.id }, func: collectVisualSnapshotData });
      const raw = results[0]?.result;
      if (!raw) throw new Error(l('La página no devolvió datos visuales.', 'The page did not return visual data.'));
      const snapshot = sanitizeSnapshot(raw);
      if (!snapshot.texts.length && !snapshot.targets.length && !snapshot.focus.length) {
        throw new Error(l('La página no expuso contenido visible para auditar.', 'The page exposed no visible content to audit.'));
      }
      setData(snapshot);
      setView('summary');
      setOnlyIssues(false);
    } catch (reason) {
      setData(null);
      setError(explainInjectionError(reason).es);
    } finally {
      setLoading(false);
    }
  };

  const highlight = async () => {
    if (!data || !plan.length) return;
    setHighlighting(true);
    setError('');
    try {
      const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
      if (!tab?.id || !tab.url || isProtectedPageUrl(tab.url)) {
        throw new Error(l('Esta página está protegida y no admite resaltado.', 'This page is protected and cannot be highlighted.'));
      }
      const results = await browser.scripting.executeScript({
        target: { tabId: tab.id },
        func: applyVisualHighlightsInPage,
        args: [plan.map((item) => ({ id: item.id, selector: item.selector, kind: item.kind })), { scroll: scrollOnHighlight }],
      });
      setHighlighted(typeof results[0]?.result === 'number' ? results[0].result : plan.length);
    } catch (reason) {
      setError(explainInjectionError(reason).es);
    } finally {
      setHighlighting(false);
    }
  };

  const clearHighlights = async () => {
    setHighlighting(true);
    try {
      const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
      if (tab?.id && tab.url && !isProtectedPageUrl(tab.url)) {
        await browser.scripting.executeScript({ target: { tabId: tab.id }, func: clearVisualHighlightsInPage });
      }
    } catch { /* limpiar es best-effort */ }
    setHighlighted(0);
    setHighlighting(false);
  };

  return <>
    <ToolHeader
      title={l('Accesibilidad visual', 'Visual accessibility')}
      description={l(
        'Contraste, tamaño táctil, foco visible, movimiento y zoom de la pestaña activa, con resaltado local sobre la página.',
        'Contrast, touch size, visible focus, motion, and zoom of the active tab, with local on-page highlighting.',
      )}
      actions={<div className="flex flex-wrap gap-2">
        <button className="btn-primary" onClick={() => void inspect()} disabled={loading}>
          {loading ? <RefreshCw className="animate-spin" size={16}/> : <ScanSearch size={16}/>}
          {loading ? l('Auditando…', 'Auditing…') : l('Auditar pestaña', 'Audit tab')}
        </button>
        {data && plan.length > 0 && <button className="btn-secondary" onClick={() => void highlight()} disabled={highlighting}>
          <Eye size={16}/>{highlighting ? l('Resaltando…', 'Highlighting…') : highlighted ? l(`Resaltar (${plan.length})`, `Highlight (${plan.length})`) : l(`Resaltar problemas (${plan.length})`, `Highlight issues (${plan.length})`)}
        </button>}
        {highlighted > 0 && <button className="btn-secondary" onClick={() => void clearHighlights()} disabled={highlighting}>
          <EyeOff size={16}/>{l('Limpiar', 'Clear')}
        </button>}
      </div>}
    />
    {error && <div className="mb-4"><ErrorMessage message={error}/></div>}
    {!data && !error && <EmptyState
      icon={Accessibility}
      title={l('Listo para auditar', 'Ready to audit')}
      description={l('No se accede a la página hasta que lo solicites. El resaltado es temporal y local.', 'The page is not touched until you ask. Highlighting is temporary and local.')}
      action={<button className="btn-primary" onClick={() => void inspect()} disabled={loading}><ScanSearch size={16}/>{l('Auditar pestaña', 'Audit tab')}</button>}
    />}
    {data && <div className="space-y-4">
      <section className="card grid gap-5 p-5 sm:grid-cols-[auto_1fr_auto] sm:items-center">
        <Score value={score}/>
        <div className="min-w-0">
          <p className="text-xs font-bold uppercase tracking-wide text-slate-400">{l('Resultado para', 'Result for')}</p>
          <h2 className="mt-1 truncate text-lg font-extrabold">{data.url || l('Página activa', 'Active page')}</h2>
          <p className="mt-2 text-xs text-slate-500">
            {data.sampleCoverage
              ? l(
                `Mostrando ${data.texts.length} de ${data.sampleCoverage.totalTexts} textos · ${data.targets.length} de ${data.sampleCoverage.totalTargets} objetivos · ${data.focus.length} de ${data.sampleCoverage.totalFocus} focos${data.sampleCoverage.skippedSheets ? ` · ${data.sampleCoverage.skippedSheets} hojas omitidas (cross-origin)` : ''}. Muestreo estratificado con main priorizado.`,
                `Showing ${data.texts.length} of ${data.sampleCoverage.totalTexts} texts · ${data.targets.length} of ${data.sampleCoverage.totalTargets} targets · ${data.focus.length} of ${data.sampleCoverage.totalFocus} focus samples${data.sampleCoverage.skippedSheets ? ` · ${data.sampleCoverage.skippedSheets} sheets skipped (cross-origin)` : ''}. Stratified sampling with main prioritized.`,
              )
              : l(
                `${data.texts.length} textos · ${data.targets.length} objetivos táctiles · ${data.focus.length} focos. Crédito completo a aprobados, medio a advertencias, cero a errores.`,
                `${data.texts.length} texts · ${data.targets.length} touch targets · ${data.focus.length} focus samples. Full credit for passes, half for warnings, zero for errors.`,
              )}
          </p>
          {highlighted > 0 && <p className="mt-1 text-xs text-brand-600">{l(`${highlighted} elementos resaltados en la página.`, `${highlighted} elements highlighted on the page.`)}</p>}
          <label className="mt-2 flex items-center gap-2 text-xs text-slate-500">
            <input type="checkbox" className="accent-brand-600" checked={scrollOnHighlight} onChange={(event) => setScrollOnHighlight(event.target.checked)}/>
            {l('Resaltar y desplazar', 'Highlight and scroll')}
          </label>
        </div>
        <div className="flex flex-col gap-2">
          <CopyButton value={markdown} label={l('Copiar informe', 'Copy report')}/>
          <button className="btn-secondary" onClick={() => downloadText(markdown, buildAuditFilename('visual-a11y', data.url, 'md'), 'text/markdown')}><Download size={16}/>{l('Descargar MD', 'Download MD')}</button>
          <button className="btn-secondary" onClick={() => downloadText(jsonExport, buildAuditFilename('visual-a11y', data.url, 'json'), 'application/json')}><Download size={16}/>{l('Descargar JSON', 'Download JSON')}</button>
        </div>
      </section>

      <div className="grid grid-cols-3 gap-3">
        {statusCount(l('Errores', 'Errors'), findings, 'error')}
        {statusCount(l('Advertencias', 'Warnings'), findings, 'warning')}
        {statusCount(l('Aprobados', 'Passed'), findings, 'passed')}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <nav aria-label={l('Secciones', 'Sections')} className="flex gap-1.5 overflow-x-auto pb-1">
          {VIEWS.map((item) => <button
            key={item}
            onClick={() => setView(item)}
            className={`shrink-0 rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${view === item ? 'bg-brand-600 text-white' : 'border border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-slate-800 dark:text-slate-300 dark:hover:bg-slate-800'}`}
          >{visualViewLabel(item, l)}</button>)}
        </nav>
        <label className="flex shrink-0 items-center gap-2 text-sm text-slate-600 dark:text-slate-300">
          <input type="checkbox" className="accent-brand-600" checked={onlyIssues} onChange={(event) => setOnlyIssues(event.target.checked)}/>
          {l('Solo problemas', 'Issues only')}
        </label>
      </div>

      <section className="space-y-3" aria-label={l('Hallazgos visuales', 'Visual findings')}>
        {visibleFindings.length
          ? visibleFindings.map((item) => <FindingCard key={item.id} finding={item} l={l}/>)
          : <p className="card p-4 text-sm text-slate-400">{l('Sin hallazgos para este filtro.', 'No findings for this filter.')}</p>}
      </section>

      {view === 'summary' && <>
        <section className="card p-4">
          <h2 className="mb-3 flex items-center gap-2 font-bold"><Contrast size={16} className="text-slate-400"/>{l('Peor contraste', 'Worst contrast')}</h2>
          {worstTexts.length
            ? <ul className="space-y-1.5">{worstTexts.map((result) => {
              const sample = sampleById.get(result.id);
              const suggestion = sample && !result.passesAA ? suggestContrastFix(sample.fg, sample.bg, result.required) : null;
              const toHex = (color: { r: number; g: number; b: number }): string => `#${[color.r, color.g, color.b].map((channel) => Math.round(channel).toString(16).padStart(2, '0')).join('')}`;
              return <li key={result.id} className="rounded-lg bg-slate-50 px-3 py-2 font-mono text-xs dark:bg-slate-800/60">
                <div className="flex items-center justify-between gap-3">
                  <span className="truncate">{result.selector || result.id}</span>
                  <span className={`shrink-0 font-bold ${result.passesAA ? 'text-emerald-600' : 'text-red-600'}`}>{result.ratio}:1 / {result.required}:1</span>
                </div>
                {suggestion && <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[11px]">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="inline-block size-4 rounded border border-slate-300" style={{ backgroundColor: toHex(suggestion.fg) }} aria-hidden="true"/>
                    <span className="inline-block size-4 rounded border border-slate-300" style={{ backgroundColor: toHex(suggestion.bg) }} aria-hidden="true"/>
                    {l(`Sugerencia ${toHex(suggestion.fg)} / ${toHex(suggestion.bg)} → ${suggestion.ratio}:1`, `Suggestion ${toHex(suggestion.fg)} / ${toHex(suggestion.bg)} → ${suggestion.ratio}:1`)}
                  </span>
                  <CopyButton value={`${toHex(suggestion.fg)} / ${toHex(suggestion.bg)}`} label={l('Copiar', 'Copy')}/>
                </div>}
              </li>;
            })}</ul>
            : <p className="text-sm text-slate-400">{l('Sin muestras de texto.', 'No text samples.')}</p>}
        </section>
        <section className="card p-4">
          <h2 className="mb-3 flex items-center gap-2 font-bold"><MousePointerClick size={16} className="text-slate-400"/>{l('Objetivos más pequeños', 'Smallest targets')}</h2>
          {smallestTargets.length
            ? <ul className="space-y-1.5">{smallestTargets.map((target) => <li key={target.id} className="flex items-center justify-between gap-3 rounded-lg bg-slate-50 px-3 py-2 font-mono text-xs dark:bg-slate-800/60">
              <span className="truncate">{target.selector || target.id}</span>
              <span className={`shrink-0 font-bold ${Math.min(target.width, target.height) < 24 ? 'text-red-600' : 'text-slate-500'}`}>{Math.round(target.width)}×{Math.round(target.height)}px</span>
            </li>)}</ul>
            : <p className="text-sm text-slate-400">{l('Sin objetivos táctiles.', 'No touch targets.')}</p>}
        </section>
        <p className="text-xs text-slate-500">
          {l(
            'Resaltado: rojo = contraste insuficiente, ámbar = objetivo pequeño, azul = foco sin anillo. Se eliminan al limpiar o reauditar.',
            'Highlight: red = low contrast, amber = small target, blue = focus without ring. Removed when clearing or re-auditing.',
          )}
        </p>
      </>}
    </div>}
  </>;
}

function Score({ value }: { value: number }) {
  const tone = value >= 85
    ? 'text-emerald-600 border-emerald-200 bg-emerald-50 dark:border-emerald-500/30 dark:bg-emerald-500/10'
    : value >= 60
      ? 'text-amber-600 border-amber-200 bg-amber-50 dark:border-amber-500/30 dark:bg-amber-500/10'
      : 'text-red-600 border-red-200 bg-red-50 dark:border-red-500/30 dark:bg-red-500/10';
  return <div className={`grid size-20 shrink-0 place-items-center rounded-full border-4 ${tone}`}>
    <div className="text-center">
      <strong className="block font-mono text-2xl leading-none">{value}</strong>
      <span className="text-[10px] font-medium uppercase tracking-wide">/ 100</span>
    </div>
  </div>;
}

function statusCount(label: string, findings: VisualFinding[], severity: VisualFinding['severity']) {
  const value = findings.filter((item) => item.severity === severity).length;
  const tone = severity === 'error' ? 'text-red-600' : severity === 'warning' ? 'text-amber-600' : 'text-emerald-600';
  return <div className="card p-3 text-center"><strong className={`text-2xl ${tone}`}>{value}</strong><p className="text-xs text-slate-500">{label}</p></div>;
}

function FindingCard({ finding, l }: { finding: VisualFinding; l: LocalizeFn }) {
  const Icon = finding.severity === 'passed' ? CheckCircle2 : finding.severity === 'warning' ? AlertTriangle : finding.severity === 'info' ? Info : XCircle;
  const tone = finding.severity === 'passed'
    ? 'border-emerald-200/80 text-emerald-600 dark:border-emerald-500/20'
    : finding.severity === 'warning'
      ? 'border-amber-200/80 text-amber-600 dark:border-amber-500/20'
      : finding.severity === 'info'
        ? 'border-slate-200 text-slate-500 dark:border-slate-700'
        : 'border-red-200/80 text-red-600 dark:border-red-500/20';
  return <article className={`card border p-4 ${tone}`}>
    <div className="flex items-start gap-3">
      <Icon className="mt-0.5 shrink-0" size={19}/>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-bold text-slate-900 dark:text-white">{finding.title}</h3>
          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold uppercase text-slate-500 dark:bg-white/10">
            {l(...VISUAL_CATEGORY_LABEL[finding.category])}{finding.weight > 0 ? ` · ${l('peso', 'weight')} ${finding.weight}` : ''}
          </span>
        </div>
        <p className="mt-1 break-words text-sm text-slate-600 dark:text-slate-300">{finding.detail}</p>
        {finding.severity !== 'passed' && finding.weight > 0 && <p className="mt-2 text-xs text-slate-500"><b>{l('Cómo mejorarlo:', 'How to fix:')}</b> {finding.recommendation}</p>}
        {finding.docsUrl && <a className="mt-2 inline-flex items-center gap-1 text-xs text-brand-600 hover:underline" href={finding.docsUrl} target="_blank" rel="noreferrer">{l('Documentación', 'Documentation')}<ExternalLink size={11}/></a>}
      </div>
    </div>
  </article>;
}
