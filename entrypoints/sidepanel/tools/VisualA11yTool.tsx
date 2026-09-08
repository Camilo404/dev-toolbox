import { Accessibility, AlertTriangle, CheckCircle2, Contrast, ExternalLink, Eye, EyeOff, Info, MousePointerClick, RefreshCw, ScanSearch, XCircle } from 'lucide-react';
import { useMemo, useState } from 'react';
import { isProtectedPageUrl } from '@/shared/browserPages';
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
} from '@/shared/visualA11y';
import type { VisualCategory, VisualFinding, VisualHighlight, VisualSnapshot } from '@/shared/visualA11y';

type VisualView = 'Resumen' | VisualCategory;
const VIEWS: VisualView[] = ['Resumen', 'Contraste', 'Táctil', 'Foco', 'Movimiento', 'Viewport'];

// Se ejecuta en la página inspeccionada (mundo aislado). Debe ser
// autocontenida: sin imports ni referencias externas para que
// `browser.scripting.executeScript` pueda serializarla.
async function collectVisualSnapshotData(): Promise<unknown> {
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
  const parseRgb = (value: string): { r: number; g: number; b: number } | null => {
    const match = /rgba?\(\s*([0-9.]+)\s*,\s*([0-9.]+)\s*,\s*([0-9.]+)(?:\s*,\s*([0-9.]+))?\s*\)/i.exec(value);
    if (!match) return null;
    const r = Number(match[1]);
    const g = Number(match[2]);
    const b = Number(match[3]);
    if (!Number.isFinite(r) || !Number.isFinite(g) || !Number.isFinite(b)) return null;
    return { r: Math.max(0, Math.min(255, Math.round(r))), g: Math.max(0, Math.min(255, Math.round(g))), b: Math.max(0, Math.min(255, Math.round(b))) };
  };
  const alphaOf = (value: string): number => {
    const match = /rgba?\(\s*[0-9.]+\s*,\s*[0-9.]+\s*,\s*[0-9.]+\s*,\s*([0-9.]+)\s*\)/i.exec(value);
    if (!match) return 1;
    const alpha = Number(match[1]);
    return Number.isFinite(alpha) ? Math.max(0, Math.min(1, alpha)) : 1;
  };
  const effectiveBackground = (element: Element): { r: number; g: number; b: number } => {
    let node: Element | null = element;
    for (let depth = 0; node && depth < 6; depth += 1) {
      try {
        const bg = getComputedStyle(node).backgroundColor;
        const rgb = parseRgb(bg);
        if (rgb && alphaOf(bg) >= 1) return rgb;
      } catch { /* sigue subiendo */ }
      node = node.parentElement;
    }
    return { r: 255, g: 255, b: 255 };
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

  const texts: unknown[] = [];
  const textCandidates = [...document.querySelectorAll('h1, h2, h3, h4, p, li, a, button, span, td, th, label, small')].slice(0, 160);
  for (let index = 0; index < textCandidates.length && texts.length < 120; index += 1) {
    const element = textCandidates[index]!;
    if (!isVisible(element)) continue;
    const text = (element.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 160);
    if (!text) continue;
    try {
      const style = getComputedStyle(element);
      const fg = parseRgb(style.color);
      if (!fg) continue;
      const size = Number.parseFloat(style.fontSize);
      const weightRaw = style.fontWeight.trim().toLowerCase();
      const weight = weightRaw === 'bold' ? 700 : weightRaw === 'normal' ? 400 : Number(weightRaw) || 400;
      texts.push({
        id: `text-${texts.length}`,
        selector: buildSelector(element),
        tag: element.tagName.toLowerCase(),
        text,
        fontSizePx: Number.isFinite(size) ? size : 16,
        fontWeight: weight,
        fg,
        bg: effectiveBackground(element),
      });
    } catch { /* muestra ilegible: se omite */ }
  }

  const interactive = [...document.querySelectorAll('a[href], button, input, select, textarea, [role="button"], [tabindex]:not([tabindex="-1"])')].slice(0, 150);
  const targets: unknown[] = [];
  const focus: unknown[] = [];
  for (let index = 0; index < interactive.length; index += 1) {
    const element = interactive[index]!;
    if (!isVisible(element)) continue;
    try {
      const rect = element.getBoundingClientRect();
      const style = getComputedStyle(element);
      targets.push({
        id: `target-${targets.length}`,
        selector: buildSelector(element),
        tag: element.tagName.toLowerCase(),
        width: rect.width,
        height: rect.height,
      });
      if (focus.length < 120) {
        focus.push({
          id: `focus-${focus.length}`,
          selector: buildSelector(element),
          tag: element.tagName.toLowerCase(),
          outlineNone: style.outlineStyle === 'none',
        });
      }
    } catch { /* se omite */ }
    if (targets.length >= 120) break;
  }

  let focusRuleCount = 0;
  let hasReducedMotionRule = false;
  try {
    for (const sheet of [...document.styleSheets].slice(0, 30)) {
      let rules: CSSRuleList | null = null;
      try {
        rules = sheet.cssRules;
      } catch { continue; }
      if (!rules) continue;
      for (let index = 0; index < Math.min(rules.length, 400); index += 1) {
        const rule = rules[index];
        if (!rule) continue;
        try {
          const text = rule.cssText ?? '';
          if (/:focus/i.test(text)) focusRuleCount += 1;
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
  for (const element of [...textCandidates.slice(0, 60), ...interactive.slice(0, 60)]) {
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
  };
}

// Marca los selectores problemáticos con un outline de alto contraste.
// Devuelve cuántos elementos quedaron marcados.
function applyVisualHighlightsInPage(plan: { selector: string; kind: string }[]): number {
  const attr = 'data-dev-toolbox-visual-a11y';
  const styleId = 'dev-toolbox-visual-a11y-style';
  let style = document.getElementById(styleId);
  if (!style) {
    style = document.createElement('style');
    style.id = styleId;
    style.textContent = `[${attr}="contrast"]{outline:3px solid #dc2626 !important;outline-offset:2px !important;}` +
      `[${attr}="target"]{outline:3px dashed #d97706 !important;outline-offset:2px !important;}` +
      `[${attr}="focus"]{outline:3px solid #2563eb !important;outline-offset:2px !important;}`;
    document.documentElement.appendChild(style);
  }
  document.querySelectorAll(`[${attr}]`).forEach((element) => element.removeAttribute(attr));
  let applied = 0;
  for (const item of plan.slice(0, 100)) {
    if (!item || typeof item.selector !== 'string' || !item.selector) continue;
    try {
      const target = document.querySelector(item.selector);
      if (target instanceof HTMLElement) {
        target.setAttribute(attr, item.kind === 'target' || item.kind === 'focus' ? item.kind : 'contrast');
        applied += 1;
      }
    } catch { /* selector inválido en la página */ }
  }
  const first = document.querySelector(`[${attr}]`);
  if (first instanceof HTMLElement) {
    try { first.scrollIntoView({ block: 'center' }); } catch { /* scroll opcional */ }
  }
  return applied;
}

function clearVisualHighlightsInPage(): number {
  const attr = 'data-dev-toolbox-visual-a11y';
  const marked = document.querySelectorAll(`[${attr}]`);
  const count = marked.length;
  marked.forEach((element) => element.removeAttribute(attr));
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
  const [view, setView] = useState<VisualView>('Resumen');
  const [onlyIssues, setOnlyIssues] = useState(false);

  const findings = useMemo(() => (data ? sortVisualFindings(auditVisualSnapshot(data)) : []), [data]);
  const score = findings.length ? calculateVisualScore(findings) : 0;
  const plan = useMemo<VisualHighlight[]>(() => (data ? buildHighlightPlan(data) : []), [data]);
  const textResults = useMemo(() => (data ? analyzeTextSamples(data.texts) : []), [data]);
  const worstTexts = useMemo(() => [...textResults].sort((a, b) => a.ratio - b.ratio).slice(0, 5), [textResults]);
  const smallestTargets = useMemo(
    () => (data ? [...data.targets].sort((a, b) => Math.min(a.width, a.height) - Math.min(b.width, b.height)).slice(0, 5) : []),
    [data],
  );
  const visibleFindings = findings
    .filter((item) => view === 'Resumen' || item.category === view)
    .filter((item) => !onlyIssues || item.severity === 'error' || item.severity === 'warning');

  const inspect = async () => {
    setLoading(true);
    setError('');
    setHighlighted(0);
    try {
      const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
      if (!tab?.id || !tab.url || isProtectedPageUrl(tab.url)) {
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
      setView('Resumen');
      setOnlyIssues(false);
    } catch (reason) {
      setData(null);
      setError(reason instanceof Error ? reason.message : l('No fue posible acceder a la pestaña activa.', 'Could not access the active tab.'));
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
        args: [plan.map((item) => ({ selector: item.selector, kind: item.kind }))],
      });
      setHighlighted(typeof results[0]?.result === 'number' ? results[0].result : plan.length);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : l('No fue posible resaltar la página.', 'Could not highlight the page.'));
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
            {l(
              `${data.texts.length} textos · ${data.targets.length} objetivos táctiles · ${data.focus.length} focos. Crédito completo a aprobados, medio a advertencias, cero a errores.`,
              `${data.texts.length} texts · ${data.targets.length} touch targets · ${data.focus.length} focus samples. Full credit for passes, half for warnings, zero for errors.`,
            )}
          </p>
          {highlighted > 0 && <p className="mt-1 text-xs text-brand-600">{l(`${highlighted} elementos resaltados en la página.`, `${highlighted} elements highlighted on the page.`)}</p>}
        </div>
        <div className="flex flex-col gap-2">
          <CopyButton value={buildVisualMarkdown(data, findings, score)} label={l('Copiar informe', 'Copy report')}/>
          <CopyButton value={JSON.stringify(data, null, 2)} label={l('Exportar JSON', 'Export JSON')}/>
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
          >{item}</button>)}
        </nav>
        <label className="flex shrink-0 items-center gap-2 text-sm text-slate-600 dark:text-slate-300">
          <input type="checkbox" className="accent-brand-600" checked={onlyIssues} onChange={(event) => setOnlyIssues(event.target.checked)}/>
          {l('Solo problemas', 'Issues only')}
        </label>
      </div>

      <section className="space-y-3" aria-label={l('Hallazgos visuales', 'Visual findings')}>
        {visibleFindings.length
          ? visibleFindings.map((item) => <FindingCard key={item.id} finding={item}/>)
          : <p className="card p-4 text-sm text-slate-400">{l('Sin hallazgos para este filtro.', 'No findings for this filter.')}</p>}
      </section>

      {view === 'Resumen' && <>
        <section className="card p-4">
          <h2 className="mb-3 flex items-center gap-2 font-bold"><Contrast size={16} className="text-slate-400"/>{l('Peor contraste', 'Worst contrast')}</h2>
          {worstTexts.length
            ? <ul className="space-y-1.5">{worstTexts.map((result) => <li key={result.id} className="flex items-center justify-between gap-3 rounded-lg bg-slate-50 px-3 py-2 font-mono text-xs dark:bg-slate-800/60">
              <span className="truncate">{result.selector || result.id}</span>
              <span className={`shrink-0 font-bold ${result.passesAA ? 'text-emerald-600' : 'text-red-600'}`}>{result.ratio}:1 / {result.required}:1</span>
            </li>)}</ul>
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

function FindingCard({ finding }: { finding: VisualFinding }) {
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
            {finding.category}{finding.weight > 0 ? ` · peso ${finding.weight}` : ''}
          </span>
        </div>
        <p className="mt-1 break-words text-sm text-slate-600 dark:text-slate-300">{finding.detail}</p>
        {finding.severity !== 'passed' && finding.weight > 0 && <p className="mt-2 text-xs text-slate-500"><b>Cómo mejorarlo:</b> {finding.recommendation}</p>}
        {finding.docsUrl && <a className="mt-2 inline-flex items-center gap-1 text-xs text-brand-600 hover:underline" href={finding.docsUrl} target="_blank" rel="noreferrer">Documentación<ExternalLink size={11}/></a>}
      </div>
    </div>
  </article>;
}
