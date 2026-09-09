import { Box, Contrast, Download, MousePointerClick, Palette, Ruler, Type } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { explainInjectionError, isProtectedPageUrl, isStoreListingUrl } from '@/shared/browserPages';
import { getContrastRatio, parseColor } from '@/shared/color';
import { downloadText } from '@/shared/download';
import {
  analyzeSpacingScale,
  buildDesignCss,
  buildDesignMarkdown,
  buildDesignTokensJson,
  collectSpacingValues,
  formatPx,
  isCancelledDesignPick,
  parseSpacingList,
  sanitizeDesignSnapshot,
} from '@/shared/designInspector';
import type { DesignElementSnapshot } from '@/shared/designInspector';
import { useLocalized } from '@/shared/i18n';
import { buildAuditFilename } from '@/shared/socialMeta';
import { CopyButton, EmptyState, ErrorMessage, SectionHeader, Stat, ToolHeader } from '@/shared/ui';

/**
 * Se serializa con `browser.scripting.executeScript`: no debe importar nada
 * ni referenciar símbolos externos. Devuelve la carga cruda que luego valida
 * `sanitizeDesignSnapshot`.
 */
async function pickDesignElementInPage(): Promise<Record<string, unknown>> {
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
  return new Promise((resolve) => {
    const highlightId = 'dev-toolbox-design-highlight';
    const bannerId = 'dev-toolbox-design-banner';
    document.getElementById(highlightId)?.remove();
    document.getElementById(bannerId)?.remove();
    const highlight = document.createElement('div');
    highlight.id = highlightId;
    highlight.setAttribute('style', 'position:fixed;z-index:2147483646;pointer-events:none;border:2px solid #7c3aed;background:rgba(124,58,237,0.12);border-radius:4px;display:none;box-sizing:border-box;');
    document.documentElement.appendChild(highlight);
    const banner = document.createElement('div');
    banner.id = bannerId;
    banner.setAttribute('style', 'position:fixed;top:12px;left:50%;transform:translateX(-50%);z-index:2147483647;pointer-events:none;background:#0f172a;color:#fff;font:12px/1.5 system-ui,sans-serif;padding:8px 14px;border-radius:8px;box-shadow:0 4px 16px rgba(0,0,0,0.35);white-space:nowrap;');
    banner.textContent = 'Clic para inspeccionar diseño · Click to inspect · Esc para cancelar';
    document.documentElement.appendChild(banner);
    let current: Element | null = null;
    const isOwn = (node: Element | null): boolean => !!node && (node.id === highlightId || node.id === bannerId);
    const placeHighlight = (target: Element | null) => {
      if (!target) {
        highlight.style.display = 'none';
        return;
      }
      const rect = target.getBoundingClientRect();
      highlight.style.display = 'block';
      highlight.style.left = `${rect.left - 2}px`;
      highlight.style.top = `${rect.top - 2}px`;
      highlight.style.width = `${rect.width + 4}px`;
      highlight.style.height = `${rect.height + 4}px`;
    };
    const cleanup = () => {
      document.removeEventListener('mousemove', onMove, true);
      document.removeEventListener('click', onClick, true);
      document.removeEventListener('keydown', onKey, true);
      document.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', onScroll);
      highlight.remove();
      banner.remove();
    };
    const onMove = (event: MouseEvent) => {
      const target = document.elementFromPoint(event.clientX, event.clientY) as Element | null;
      if (!target || isOwn(target)) return;
      current = target;
      placeHighlight(target);
    };
    const onScroll = () => placeHighlight(current);
    const onClick = (event: MouseEvent) => {
      event.preventDefault();
      event.stopPropagation();
      const target = current ?? (document.elementFromPoint(event.clientX, event.clientY) as Element | null);
      if (!target || isOwn(target) || !(target instanceof Element)) {
        cleanup();
        resolve({ cancelled: true });
        return;
      }
      try {
        const computed = getComputedStyle(target);
        const rect = target.getBoundingClientRect();
        cleanup();
        resolve({
          cancelled: false,
          selector: buildSelector(target),
          tag: target.tagName,
          rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
          margin: { top: computed.marginTop, right: computed.marginRight, bottom: computed.marginBottom, left: computed.marginLeft },
          border: { top: computed.borderTopWidth, right: computed.borderRightWidth, bottom: computed.borderBottomWidth, left: computed.borderLeftWidth },
          padding: { top: computed.paddingTop, right: computed.paddingRight, bottom: computed.paddingBottom, left: computed.paddingLeft },
          typography: {
            fontFamily: computed.fontFamily,
            fontSize: computed.fontSize,
            fontWeight: computed.fontWeight,
            lineHeight: computed.lineHeight,
            letterSpacing: computed.letterSpacing,
            textTransform: computed.textTransform,
          },
          colors: [
            { label: 'color', value: computed.color },
            { label: 'background-color', value: computed.backgroundColor },
            { label: 'border-color', value: computed.borderTopColor },
          ],
          borderRadius: computed.borderRadius,
          boxShadow: computed.boxShadow,
          display: computed.display,
          position: computed.position,
        });
      } catch {
        cleanup();
        resolve({ cancelled: true });
      }
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      cleanup();
      resolve({ cancelled: true });
    };
    document.addEventListener('mousemove', onMove, true);
    document.addEventListener('click', onClick, true);
    document.addEventListener('keydown', onKey, true);
    document.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', onScroll);
  });
}

export function DesignInspectorTool({ initialInput = '' }: { initialInput?: string }) {
  const l = useLocalized();
  const [snapshot, setSnapshot] = useState<DesignElementSnapshot | null>(null);
  const [picking, setPicking] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [spacingText, setSpacingText] = useState(initialInput);
  const [spacingBase, setSpacingBase] = useState<'auto' | '4' | '8'>('auto');

  useEffect(() => {
    setSpacingText(initialInput);
  }, [initialInput]);

  const manualValues = useMemo(() => parseSpacingList(spacingText), [spacingText]);
  const autoValues = useMemo(() => (snapshot ? collectSpacingValues(snapshot) : []), [snapshot]);
  const effectiveValues = manualValues.length ? manualValues : autoValues;
  const analysis = useMemo(
    () => analyzeSpacingScale(effectiveValues, spacingBase === 'auto' ? 'auto' : Number(spacingBase)),
    [effectiveValues, spacingBase],
  );

  const css = snapshot ? buildDesignCss(snapshot) : '';
  const tokensJson = snapshot ? buildDesignTokensJson(snapshot) : '';
  const markdown = snapshot ? buildDesignMarkdown(snapshot, analysis) : '';
  const contrast = useMemo(() => {
    if (!snapshot) return null;
    const fgRaw = snapshot.colors.find((entry) => entry.label.toLowerCase() === 'color')?.value;
    const bgRaw = snapshot.colors.find((entry) => entry.label.toLowerCase() === 'background-color')?.value;
    if (!fgRaw || !bgRaw) return null;
    const fg = parseColor(fgRaw);
    const bg = parseColor(bgRaw);
    if (!fg || !bg) return null;
    if (fg.a < 1) return null;
    const ratio = Math.round(getContrastRatio(fg, bg) * 100) / 100;
    return { ratio, aa: ratio >= 4.5, aaLarge: ratio >= 3 };
  }, [snapshot]);

  const inspectElement = async () => {
    setPicking(true);
    setError('');
    setNotice('');
    try {
      const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
      if (tab?.id == null || !tab.url || isProtectedPageUrl(tab.url)) {
        if (tab?.url && isStoreListingUrl(tab.url)) throw new Error(explainInjectionError({ message: 'chromewebstore' }).es);
        throw new Error(l('Esta página está protegida por el navegador y no admite inspección.', 'This page is protected by the browser and cannot be inspected.'));
      }
      const results = await browser.scripting.executeScript({ target: { tabId: tab.id }, func: pickDesignElementInPage });
      const raw = results?.[0]?.result;
      if (isCancelledDesignPick(raw)) {
        setNotice(l('Selección cancelada con Escape.', 'Selection cancelled with Escape.'));
        return;
      }
      const parsed = sanitizeDesignSnapshot(raw);
      if (!parsed) throw new Error(l('La página no devolvió datos del elemento.', 'The page did not return element data.'));
      setSnapshot(parsed);
      setNotice(l(`Elemento <${parsed.tag.toLowerCase()}> capturado. El resaltado ya se retiró.`, `Captured <${parsed.tag.toLowerCase()}> element. The highlight was removed.`));
    } catch (reason) {
      setSnapshot(null);
      setError(explainInjectionError(reason).es);
    } finally {
      setPicking(false);
    }
  };

  return <>
    <ToolHeader
      title={l('Inspector de diseño', 'Design inspector')}
      description={l('Inspecciona un elemento de la pestaña activa: modelo de caja, tipografía, colores y retícula de espaciado. Todo queda en este navegador.', 'Inspect an element in the active tab: box model, typography, colors, and spacing grid. Everything stays in this browser.')}
      actions={<button className="btn-primary" onClick={() => void inspectElement()} disabled={picking}><MousePointerClick size={16}/>{picking ? l('Elige en la página… (Esc cancela)', 'Pick on the page… (Esc cancels)') : l('Inspeccionar elemento', 'Inspect element')}</button>}
    />
    {error && <div className="mb-4"><ErrorMessage message={error}/></div>}
    {notice && <p role="status" className="mb-4 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300">{notice}</p>}

    {!snapshot && <div className="mb-4"><EmptyState icon={Box} title={l('Sin elemento todavía', 'No element yet')} description={l('El resaltado es temporal: clic captura y Escape cancela. También puedes pegar medidas abajo para analizar la retícula.', 'The highlight is temporary: click captures and Escape cancels. You can also paste measurements below to analyze the grid.')} action={<button className="btn-secondary" onClick={() => void inspectElement()} disabled={picking}><MousePointerClick size={16}/>{l('Elegir elemento', 'Pick element')}</button>}/></div>}

    {snapshot && <>
      <p className="mb-4 break-all font-mono text-xs text-slate-500">&lt;{snapshot.tag.toLowerCase()}&gt; {snapshot.selector}</p>
      <div className="grid gap-4 xl:grid-cols-2">
        <section className="card space-y-3 p-4">
          <SectionHeader title={l('Modelo de caja', 'Box model')} description={l('Margin, borde, padding y contenido en px.', 'Margin, border, padding, and content in px.')} action={<Box size={18} className="text-slate-400"/>}/>
          <div className="rounded-md bg-amber-100/60 p-2.5 text-center dark:bg-amber-500/10">
            <p className="font-mono text-[11px] text-slate-500">margin · {formatPx(snapshot.margin.top)} {formatPx(snapshot.margin.right)} {formatPx(snapshot.margin.bottom)} {formatPx(snapshot.margin.left)}</p>
            <div className="mt-1.5 rounded bg-orange-200/70 p-2.5 dark:bg-orange-500/15">
              <p className="font-mono text-[11px] text-slate-500">border · {formatPx(snapshot.border.top)} {formatPx(snapshot.border.right)} {formatPx(snapshot.border.bottom)} {formatPx(snapshot.border.left)}</p>
              <div className="mt-1.5 rounded bg-emerald-200/70 p-2.5 dark:bg-emerald-500/15">
                <p className="font-mono text-[11px] text-slate-500">padding · {formatPx(snapshot.padding.top)} {formatPx(snapshot.padding.right)} {formatPx(snapshot.padding.bottom)} {formatPx(snapshot.padding.left)}</p>
                <div className="mt-1.5 rounded bg-sky-200/80 px-3 py-4 dark:bg-sky-500/20">
                  <p className="font-mono text-sm font-bold">{formatPx(snapshot.rect.width)} × {formatPx(snapshot.rect.height)}</p>
                  <p className="font-mono text-[11px] text-slate-500">x {formatPx(snapshot.rect.x)} · y {formatPx(snapshot.rect.y)}</p>
                </div>
              </div>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <Stat label="display" value={snapshot.display || '—'}/>
            <Stat label="position" value={snapshot.position || '—'}/>
            <Stat label="border-radius" value={snapshot.borderRadius || '—'}/>
            <Stat label="box-shadow" value={snapshot.boxShadow ? snapshot.boxShadow.slice(0, 48) : '—'} hint={snapshot.boxShadow && snapshot.boxShadow.length > 48 ? snapshot.boxShadow : undefined}/>
          </div>
        </section>

        <section className="card space-y-3 p-4">
          <SectionHeader title={l('Tipografía', 'Typography')} description={l('Familias y métricas computadas.', 'Computed families and metrics.')} action={<Type size={18} className="text-slate-400"/>}/>
          <div className="grid grid-cols-2 gap-2">
            <Stat label={l('Tamaño', 'Size')} value={snapshot.typography.fontSizePx !== null ? formatPx(snapshot.typography.fontSizePx) : '—'}/>
            <Stat label={l('Peso', 'Weight')} value={snapshot.typography.fontWeight || '—'}/>
            <Stat label="line-height" value={snapshot.typography.lineHeight || '—'}/>
            <Stat label="letter-spacing" value={snapshot.typography.letterSpacing || '—'}/>
          </div>
          <div>
            <p className="eyebrow mb-1">{l('Familias', 'Families')}</p>
            {snapshot.typography.families.length
              ? <ul className="space-y-1">{snapshot.typography.families.map((family) => <li key={family} className="rounded-md bg-slate-50 px-2.5 py-1.5 text-sm dark:bg-slate-800/60" style={{ fontFamily: `'${family}', sans-serif` }}>{family}</li>)}</ul>
              : <p className="text-sm text-slate-500">{l('Sin familias detectadas.', 'No families detected.')}</p>}
          </div>
          <p className="rounded-md border border-slate-200 p-3 text-lg dark:border-slate-800" style={{ fontFamily: snapshot.typography.families.length ? snapshot.typography.families.map((family) => `'${family}'`).join(', ') : undefined }}>Aa — {l('Vista previa con la fuente del elemento', 'Preview with the element font')}</p>
        </section>
      </div>

      <section className="card mt-4 space-y-3 p-4">
        <SectionHeader title={l('Colores computados', 'Computed colors')} description={l('Pulsa una muestra para copiar su valor.', 'Press a swatch to copy its value.')} action={<Palette size={18} className="text-slate-400"/>}/>
        {snapshot.colors.length
          ? <ul className="grid gap-2 sm:grid-cols-2">{snapshot.colors.map((entry) => <li key={`${entry.label}-${entry.value}`} className="flex items-center gap-2 rounded-md border border-slate-200 px-2 py-1.5 dark:border-slate-800">
              <span className="size-8 shrink-0 rounded border border-slate-300 dark:border-slate-700" style={{ backgroundColor: entry.value }} aria-hidden="true"/>
              <span className="min-w-0 flex-1"><b className="block truncate text-xs">{entry.label}</b><small className="block truncate font-mono text-[11px] text-slate-500">{entry.value}</small></span>
              <CopyButton value={entry.value}/>
            </li>)}</ul>
          : <p className="text-sm text-slate-500">{l('El elemento no expuso colores.', 'The element exposed no colors.')}</p>}
        {contrast && <p className={`flex items-center gap-2 rounded-md border px-3 py-2 text-xs ${contrast.aa ? 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300' : contrast.aaLarge ? 'border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-300' : 'border-red-200 bg-red-50 text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300'}`}>
          <Contrast size={14} className="shrink-0" aria-hidden="true"/>
          {l(`Contraste propio del elemento: ${contrast.ratio}:1 ${contrast.aa ? '(AA)' : contrast.aaLarge ? '(solo AA grande)' : '(no pasa AA)'}`, `Element self contrast: ${contrast.ratio}:1 ${contrast.aa ? '(AA)' : contrast.aaLarge ? '(large AA only)' : '(fails AA)'}`)}
        </p>}
      </section>
    </>}

    <section className="card mt-4 space-y-3 p-4">
      <SectionHeader title={l('Retícula de espaciado', 'Spacing grid')} description={l('Comprueba si las medidas encajan en 4 u 8 pt. Por defecto usa el elemento; pega medidas para analizar otro caso.', 'Check whether measurements fit a 4 or 8 pt grid. Uses the element by default; paste measurements to analyze another case.')} action={<Ruler size={18} className="text-slate-400"/>}/>
      <div className="flex flex-wrap items-center gap-2">
        {(['auto', '4', '8'] as const).map((base) => <button key={base} onClick={() => setSpacingBase(base)} className={`rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${spacingBase === base ? 'bg-brand-600 text-white' : 'border border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-slate-800 dark:text-slate-300 dark:hover:bg-slate-800'}`}>{base === 'auto' ? l('Auto', 'Auto') : `${base}pt`}</button>)}
        <span className="text-xs text-slate-500" aria-live="polite">{analysis.base ? l(`Base ${analysis.base}pt · ${analysis.total - analysis.offGridCount}/${analysis.total} en retícula`, `Base ${analysis.base}pt · ${analysis.total - analysis.offGridCount}/${analysis.total} on grid`) : l(`Sin retícula 4/8pt · ${analysis.offGridCount}/${analysis.total} fuera`, `No 4/8pt grid · ${analysis.offGridCount}/${analysis.total} off grid`)}</span>
      </div>
      <div>
        <label className="mb-2 block text-sm font-semibold" htmlFor="design-spacing">{l('Medidas en px (separadas por comas o espacios). Vacío = usar el elemento.', 'Measurements in px (comma or space separated). Empty = use the element.')}</label>
        <textarea id="design-spacing" className="textarea font-mono" value={spacingText} onChange={(event) => setSpacingText(event.target.value)} placeholder="8, 12, 16, 24" spellCheck={false}/>
        {!!manualValues.length && <p className="mt-1 font-mono text-xs text-slate-500">{manualValues.join(' · ')}px</p>}
      </div>
      {!!analysis.offGrid.length && <p className="text-sm text-amber-600 dark:text-amber-400">{l('Fuera de retícula:', 'Off grid:')} <span className="font-mono">{analysis.offGrid.join('px, ')}px</span></p>}
    </section>

    {snapshot && <section className="card mt-4 space-y-3 p-4">
      <SectionHeader title={l('Exportar', 'Export')} description={l('CSS, tokens JSON y resumen Markdown del elemento.', 'CSS, JSON tokens, and Markdown summary of the element.')} action={<div className="flex flex-wrap gap-2"><CopyButton value={markdown} label={l('Copiar informe', 'Copy report')}/><button className="btn-secondary" onClick={() => downloadText(markdown, buildAuditFilename('design', snapshot.selector || snapshot.tag, 'md'), 'text/markdown')}><Download size={15}/>MD</button><button className="btn-secondary" onClick={() => downloadText(tokensJson, buildAuditFilename('design', snapshot.selector || snapshot.tag, 'json'), 'application/json')}><Download size={15}/>JSON</button></div>}/>
      <div className="grid gap-3 lg:grid-cols-2">
        <div><p className="eyebrow mb-1">CSS</p><pre className="code-output max-h-48 whitespace-pre-wrap">{css}</pre><div className="mt-2"><CopyButton value={css}/></div></div>
        <div><p className="eyebrow mb-1">JSON</p><pre className="code-output max-h-48 whitespace-pre-wrap">{tokensJson}</pre><div className="mt-2"><CopyButton value={tokensJson}/></div></div>
      </div>
    </section>}
  </>;
}
