import { Camera, Contrast, Crosshair, Download, Eraser, MousePointerClick, Pipette, Plus, Trash2 } from 'lucide-react';
import { useRef, useState } from 'react';
import { explainInjectionError, isProtectedPageUrl, isStoreListingUrl } from '@/shared/browserPages';
import {
  addColorToHistory,
  addColorToPalette,
  formatColor,
  getBestTextColor,
  getContrastRatio,
  getWcagResults,
  normalizeColorHex,
  parseColor,
  removeColorFromPalette,
  rgbaToHex,
  rgbaToHslString,
  rgbaToRgbString,
} from '@/shared/color';
import { LOUPE_CELLS, LOUPE_SCALE, buildPaletteCss, buildPaletteJson, getEyeDropperConstructor, getLoupeSourceRect, isEyeDropperCancel, isEyeDropperSupported, mapContainPointToImage, normalizeEyeDropperResult, sanitizeElementPick } from '@/shared/colorPicker';
import type { ElementPickResult } from '@/shared/colorPicker';
import { useLocalized } from '@/shared/i18n';
import type { AppState } from '@/shared/types';
import { CopyButton, EmptyState, ErrorMessage, SectionHeader, Stat, ToolHeader } from '@/shared/ui';

interface Props {
  state: AppState;
  setState: (updater: (current: AppState) => AppState) => void;
  initialInput?: string;
}

interface Shot {
  dataUrl: string;
  naturalWidth: number;
  naturalHeight: number;
}

interface Hover {
  x: number;
  y: number;
  hex: string;
}

async function pickElementInPage(): Promise<{ cancelled: boolean; selector: string; tag: string; colors: { label: string; value: string }[] }> {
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
    const highlightId = 'dev-toolbox-color-highlight';
    const bannerId = 'dev-toolbox-color-banner';
    document.getElementById(highlightId)?.remove();
    document.getElementById(bannerId)?.remove();
    const highlight = document.createElement('div');
    highlight.id = highlightId;
    highlight.setAttribute('style', 'position:fixed;z-index:2147483646;pointer-events:none;border:2px solid #2563eb;background:rgba(37,99,235,0.14);border-radius:4px;display:none;box-sizing:border-box;');
    document.documentElement.appendChild(highlight);
    const banner = document.createElement('div');
    banner.id = bannerId;
    banner.setAttribute('style', 'position:fixed;top:12px;left:50%;transform:translateX(-50%);z-index:2147483647;pointer-events:none;background:#0f172a;color:#fff;font:12px/1.5 system-ui,sans-serif;padding:8px 14px;border-radius:8px;box-shadow:0 4px 16px rgba(0,0,0,0.35);white-space:nowrap;');
    banner.textContent = 'Clic para capturar colores · Click to pick · Esc para cancelar';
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
    const onScroll = () => {
      placeHighlight(current);
    };
    const onClick = (event: MouseEvent) => {
      event.preventDefault();
      event.stopPropagation();
      const target = current ?? (document.elementFromPoint(event.clientX, event.clientY) as Element | null);
      if (!target || isOwn(target) || !(target instanceof Element)) {
        cleanup();
        resolve({ cancelled: true, selector: '', tag: '', colors: [] });
        return;
      }
      try {
        const computed = getComputedStyle(target);
        const colors = [
          { label: 'color', value: computed.color },
          { label: 'background-color', value: computed.backgroundColor },
          { label: 'border-color', value: computed.borderTopColor },
          { label: 'outline-color', value: computed.outlineColor },
          { label: 'text-decoration-color', value: computed.textDecorationColor },
          { label: 'fill', value: computed.fill },
          { label: 'stroke', value: computed.stroke },
        ].filter((entry) => typeof entry.value === 'string' && entry.value.trim() !== '');
        cleanup();
        resolve({ cancelled: false, selector: buildSelector(target), tag: target.tagName, colors });
      } catch {
        cleanup();
        resolve({ cancelled: true, selector: '', tag: '', colors: [] });
      }
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      cleanup();
      resolve({ cancelled: true, selector: '', tag: '', colors: [] });
    };
    document.addEventListener('mousemove', onMove, true);
    document.addEventListener('click', onClick, true);
    document.addEventListener('keydown', onKey, true);
    document.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', onScroll);
  });
}

function drawLoupe(loupe: HTMLCanvasElement, source: HTMLCanvasElement, centerX: number, centerY: number) {
  const context = loupe.getContext('2d');
  if (!context) return;
  const cells = LOUPE_CELLS;
  const scale = LOUPE_SCALE;
  loupe.width = cells * scale;
  loupe.height = cells * scale;
  context.imageSmoothingEnabled = false;
  context.fillStyle = '#808080';
  context.fillRect(0, 0, loupe.width, loupe.height);
  const { startX, startY } = getLoupeSourceRect(centerX, centerY, cells);
  const visibleX = Math.max(0, startX);
  const visibleY = Math.max(0, startY);
  const visibleW = Math.min(source.width, startX + cells) - visibleX;
  const visibleH = Math.min(source.height, startY + cells) - visibleY;
  if (visibleW > 0 && visibleH > 0) {
    context.drawImage(source, visibleX, visibleY, visibleW, visibleH, (visibleX - startX) * scale, (visibleY - startY) * scale, visibleW * scale, visibleH * scale);
  }
  context.strokeStyle = 'rgba(15,23,42,0.35)';
  context.lineWidth = 1;
  for (let index = 1; index < cells; index += 1) {
    context.beginPath();
    context.moveTo(index * scale + 0.5, 0);
    context.lineTo(index * scale + 0.5, loupe.height);
    context.stroke();
    context.beginPath();
    context.moveTo(0, index * scale + 0.5);
    context.lineTo(loupe.width, index * scale + 0.5);
    context.stroke();
  }
  const half = Math.floor(cells / 2) * scale;
  context.lineWidth = 2;
  context.strokeStyle = '#ffffff';
  context.strokeRect(half, half, scale, scale);
  context.lineWidth = 1;
  context.strokeStyle = '#0f172a';
  context.strokeRect(half - 1, half - 1, scale + 2, scale + 2);
}

export function ColorPickerTool({ state, setState, initialInput = '' }: Props) {
  const l = useLocalized();
  const [currentHex, setCurrentHex] = useState(() => normalizeColorHex(initialInput) ?? state.colorHistory[0] ?? '#2563eb');
  const [manual, setManual] = useState(() => normalizeColorHex(initialInput) ?? state.colorHistory[0] ?? '#2563eb');
  const [manualError, setManualError] = useState('');
  const [shot, setShot] = useState<Shot | null>(null);
  const [hover, setHover] = useState<Hover | null>(null);
  const [capturing, setCapturing] = useState(false);
  const [picking, setPicking] = useState(false);
  const [eyeDropping, setEyeDropping] = useState(false);
  const [eyeDropperSupported] = useState(() => isEyeDropperSupported(typeof window !== 'undefined' ? window : undefined));
  const [elementPick, setElementPick] = useState<ElementPickResult | null>(null);
  const [compareHex, setCompareHex] = useState('#ffffff');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [swapHint, setSwapHint] = useState('');
  const offscreenRef = useRef<{ canvas: HTMLCanvasElement; context: CanvasRenderingContext2D } | null>(null);
  const previewRef = useRef<HTMLImageElement | null>(null);
  const loupeRef = useRef<HTMLCanvasElement | null>(null);

  const parsed = parseColor(currentHex);
  const compareParsed = parseColor(compareHex);
  const hexValue = parsed ? rgbaToHex(parsed) : currentHex;
  const rgbValue = parsed ? rgbaToRgbString(parsed) : '';
  const hslValue = parsed ? rgbaToHslString(parsed) : '';
  const bestText = parsed ? getBestTextColor(parsed) : null;
  const wcag = parsed && compareParsed ? getWcagResults(parsed, compareParsed) : null;
  const directRatio = parsed && compareParsed ? Math.round(getContrastRatio(parsed, compareParsed) * 100) / 100 : null;

  const commitColor = (raw: unknown): boolean => {
    const hex = normalizeColorHex(raw);
    if (!hex) return false;
    setCurrentHex(hex);
    setManual(hex);
    setManualError('');
    setState((current) => ({ ...current, colorHistory: addColorToHistory(current.colorHistory, hex) }));
    return true;
  };

  const applyManual = () => {
    const parsedManual = parseColor(manual);
    if (!parsedManual) {
      setManualError(l('Ese valor no es un color CSS válido.', 'That value is not a valid CSS color.'));
      return;
    }
    setManualError('');
    commitColor(manual);
    setNotice(l('Color aplicado desde el campo manual.', 'Color applied from the manual field.'));
  };

  const pickFromScreen = async () => {
    // Debe llamarse por gesto de usuario: EyeDropper.open() lo exige.
    setEyeDropping(true);
    setError('');
    setNotice('');
    try {
      const Ctor = getEyeDropperConstructor(typeof window !== 'undefined' ? window : undefined);
      if (!Ctor) {
        setNotice(l('Este navegador no ofrece cuentagotas nativo. Usa la captura o la inspección como alternativa.', 'This browser has no native eyedropper. Use capture or inspect as fallback.'));
        return;
      }
      const result = await new Ctor().open();
      const hex = normalizeEyeDropperResult(result);
      if (!hex) throw new Error(l('El cuentagotas devolvió un color no válido.', 'The eyedropper returned an invalid color.'));
      if (commitColor(hex)) setNotice(l(`Color muestreado ${hex} con el cuentagotas nativo.`, `Sampled color ${hex} with the native eyedropper.`));
    } catch (reason) {
      if (isEyeDropperCancel(reason)) {
        setNotice(l('Cuentagotas cancelado. Puedes usar la captura o la inspección.', 'Eyedropper cancelled. You can use capture or inspect.'));
        return;
      }
      setError(reason instanceof Error ? reason.message : l('No fue posible usar el cuentagotas nativo. Prueba con la captura.', 'Could not use the native eyedropper. Try capture instead.'));
    } finally {
      setEyeDropping(false);
    }
  };

  const captureScreenshot = async () => {
    setCapturing(true);
    setError('');
    setNotice('');
    try {
      const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
      if (tab?.id == null || !tab.url || isProtectedPageUrl(tab.url)) {
        if (tab?.url && isStoreListingUrl(tab.url)) throw new Error(explainInjectionError({ message: 'chromewebstore' }).es);
        throw new Error(l('Esta página está protegida por el navegador y no se puede capturar.', 'This page is protected by the browser and cannot be captured.'));
      }
      const tabsApi = browser.tabs as unknown as { captureVisibleTab?: (windowId: number, options?: { format?: string }) => Promise<string> };
      if (typeof tabsApi.captureVisibleTab !== 'function') {
        throw new Error(l('Este navegador no expone la captura de pestaña visible.', 'This browser does not expose visible-tab capture.'));
      }
      const dataUrl = await tabsApi.captureVisibleTab(tab.windowId ?? browser.windows.WINDOW_ID_CURRENT, { format: 'png' });
      if (!dataUrl) throw new Error(l('La captura devolvió una imagen vacía.', 'The capture returned an empty image.'));
      const image = new Image();
      await new Promise<void>((resolve, reject) => {
        image.onload = () => resolve();
        image.onerror = () => reject(new Error('image'));
        image.src = dataUrl;
      });
      if (!image.naturalWidth || !image.naturalHeight) throw new Error(l('La captura devolvió una imagen vacía.', 'The capture returned an empty image.'));
      const canvas = document.createElement('canvas');
      canvas.width = image.naturalWidth;
      canvas.height = image.naturalHeight;
      const context = canvas.getContext('2d', { willReadFrequently: true });
      if (!context) throw new Error(l('No se pudo leer la captura en este navegador.', 'Could not read the capture in this browser.'));
      context.drawImage(image, 0, 0);
      offscreenRef.current = { canvas, context };
      setShot({ dataUrl, naturalWidth: image.naturalWidth, naturalHeight: image.naturalHeight });
      setHover(null);
      setNotice(l('Captura lista. Mueve el puntero para ampliar y haz clic para muestrear el píxel exacto.', 'Capture ready. Move the pointer to magnify and click to sample the exact pixel.'));
    } catch (reason) {
      offscreenRef.current = null;
      setShot(null);
      setHover(null);
      if (reason instanceof Error && reason.message !== 'image' && reason.message) {
        setError(explainInjectionError(reason).es);
      } else {
        setError(l('No fue posible capturar la pestaña visible.', 'Could not capture the visible tab.'));
      }
    } finally {
      setCapturing(false);
    }
  };

  const readPixelHex = (x: number, y: number): string | null => {
    const offscreen = offscreenRef.current;
    if (!offscreen) return null;
    try {
      const pixel = offscreen.context.getImageData(x, y, 1, 1).data;
      return rgbaToHex({ r: pixel[0] ?? 0, g: pixel[1] ?? 0, b: pixel[2] ?? 0, a: (pixel[3] ?? 255) / 255 });
    } catch {
      return null;
    }
  };

  const updateHoverFromImagePoint = (x: number, y: number) => {
    const offscreen = offscreenRef.current;
    const loupe = loupeRef.current;
    if (!offscreen || !loupe) return;
    const hex = readPixelHex(x, y);
    if (!hex) return;
    setHover({ x, y, hex });
    drawLoupe(loupe, offscreen.canvas, x, y);
  };

  const handlePreviewMove = (event: React.MouseEvent<HTMLImageElement> | React.PointerEvent<HTMLImageElement>) => {
    const image = previewRef.current;
    const offscreen = offscreenRef.current;
    if (!image || !offscreen || !shot) return;
    const rect = image.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const mapped = mapContainPointToImage(event.clientX - rect.left, event.clientY - rect.top, rect.width, rect.height, shot.naturalWidth, shot.naturalHeight);
    if (!mapped) {
      setHover(null);
      return;
    }
    updateHoverFromImagePoint(mapped.x, mapped.y);
  };

  const handlePreviewClick = () => {
    const offscreen = offscreenRef.current;
    if (!offscreen || !shot) return;
    const target = hover ?? (() => {
      const cx = Math.floor(shot.naturalWidth / 2);
      const cy = Math.floor(shot.naturalHeight / 2);
      const hex = readPixelHex(cx, cy);
      return hex ? { x: cx, y: cy, hex } : null;
    })();
    if (!target) return;
    try {
      const pixel = offscreen.context.getImageData(target.x, target.y, 1, 1).data;
      const hex = rgbaToHex({ r: pixel[0] ?? 0, g: pixel[1] ?? 0, b: pixel[2] ?? 0, a: (pixel[3] ?? 255) / 255 });
      if (commitColor(hex)) setNotice(l(`Color muestreado ${hex} en (${target.x}, ${target.y}).`, `Sampled color ${hex} at (${target.x}, ${target.y}).`));
    } catch {
      setError(l('No se pudo leer ese píxel de la captura.', 'Could not read that pixel from the capture.'));
    }
  };

  const handlePreviewKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>) => {
    if (!shot || !offscreenRef.current) return;
    const step = event.shiftKey ? 10 : 1;
    const base = hover ?? {
      x: Math.floor(shot.naturalWidth / 2),
      y: Math.floor(shot.naturalHeight / 2),
      hex: '',
    };
    let next: { x: number; y: number } | null = null;
    if (event.key === 'ArrowLeft') next = { x: base.x - step, y: base.y };
    else if (event.key === 'ArrowRight') next = { x: base.x + step, y: base.y };
    else if (event.key === 'ArrowUp') next = { x: base.x, y: base.y - step };
    else if (event.key === 'ArrowDown') next = { x: base.x, y: base.y + step };
    else return;
    event.preventDefault();
    const clamped = {
      x: Math.min(Math.max(0, next.x), Math.max(0, shot.naturalWidth - 1)),
      y: Math.min(Math.max(0, next.y), Math.max(0, shot.naturalHeight - 1)),
    };
    updateHoverFromImagePoint(clamped.x, clamped.y);
  };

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
      const results = await browser.scripting.executeScript({ target: { tabId: tab.id }, func: pickElementInPage });
      const pick = sanitizeElementPick(results?.[0]?.result);
      if (!pick) throw new Error(l('La página no devolvió datos del elemento.', 'The page did not return element data.'));
      if (pick.cancelled) {
        setNotice(l('Selección de elemento cancelada con Escape.', 'Element selection cancelled with Escape.'));
        return;
      }
      setElementPick(pick);
      const firstUsable = pick.colors.map((entry) => ({ entry, parsed: parseColor(entry.value) })).find((item) => item.parsed && item.parsed.a > 0)
        ?? pick.colors.map((entry) => ({ entry, parsed: parseColor(entry.value) })).find((item) => item.parsed);
      if (firstUsable?.parsed) commitColor(firstUsable.parsed);
      setNotice(l(`Elemento ${pick.tag.toLowerCase()} capturado con ${pick.colors.length} colores computados.`, `Captured ${pick.tag.toLowerCase()} element with ${pick.colors.length} computed colors.`));
    } catch (reason) {
      setElementPick(null);
      setError(explainInjectionError(reason instanceof Error && reason.message ? reason : l('No fue posible inspeccionar el elemento.', 'Could not inspect the element.')).es);
    } finally {
      setPicking(false);
    }
  };

  const downloadText = (filename: string, content: string, mime: string) => {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const paletteCss = buildPaletteCss(state.colorPalette);
  const paletteJson = buildPaletteJson(state.colorPalette);

  return <>
    <ToolHeader
      title={l('Cuentagotas web', 'Web eyedropper')}
      description={l('Muestrea cualquier píxel de la pantalla con el cuentagotas nativo; si no está disponible, captura la pestaña visible o inspecciona el CSS computado. Todo queda en este navegador.', 'Sample any pixel on screen with the native eyedropper; otherwise capture the visible tab or inspect computed CSS. Everything stays in this browser.')}
      actions={<div className="flex flex-wrap gap-2">
        <button className="btn-primary" onClick={() => void pickFromScreen()} disabled={eyeDropping} title={eyeDropperSupported ? undefined : l('Sin EyeDropper nativo: al pulsar se ofrece la alternativa', 'No native EyeDropper: pressing it offers the fallback')}><Pipette size={16}/>{eyeDropping ? l('Elige un color… (Esc cancela)', 'Pick a color… (Esc cancels)') : l('Muestrear pantalla', 'Pick from screen')}</button>
        <button className="btn-secondary" onClick={() => void captureScreenshot()} disabled={capturing}><Camera size={16}/>{capturing ? l('Capturando…', 'Capturing…') : l('Capturar pestaña', 'Capture tab')}</button>
        <button className="btn-secondary" onClick={() => void inspectElement()} disabled={picking}><MousePointerClick size={16}/>{picking ? l('Elige en la página… (Esc cancela)', 'Pick on the page… (Esc cancels)') : l('Inspeccionar elemento', 'Inspect element')}</button>
      </div>}
    />
    {error && <div className="mb-4"><ErrorMessage message={error}/></div>}
    {notice && <p role="status" className="mb-4 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300">{notice}</p>}

    <div className="grid gap-4 xl:grid-cols-2">
      <section className="card space-y-4 p-4">
        <SectionHeader title={l('Color actual', 'Current color')} description={l('Edición manual, selector nativo y conversiones exactas.', 'Manual editing, native picker, and exact conversions.')} action={<Pipette size={18} className="text-slate-400"/>}/>
        <div className="flex items-center gap-3">
          <span className="grid size-14 shrink-0 place-items-center rounded-lg border border-slate-200 font-mono text-xs font-bold dark:border-slate-700" style={{ backgroundColor: hexValue, color: bestText?.color ?? '#000000' }} aria-hidden="true">Aa</span>
          <div className="min-w-0 flex-1">
            <p className="truncate font-mono text-lg font-bold">{hexValue}</p>
            <p className="truncate font-mono text-xs text-slate-500">{rgbValue} · {hslValue}</p>
          </div>
          <div className="flex shrink-0 flex-col items-center gap-1">
            <input type="color" className="h-10 w-12 cursor-pointer rounded border border-slate-300 bg-white dark:border-slate-700 dark:bg-slate-900" value={parsed ? hexValue.slice(0, 7) : '#2563eb'} onChange={(event) => commitColor(event.target.value)} aria-label={l('Selector nativo de color', 'Native color picker')} title={l('El selector nativo ignora el alfa: el alfa se conserva en el campo manual.', 'The native picker ignores alpha: alpha is preserved in the manual field.')}/>
            <span className="max-w-24 text-center text-[10px] leading-tight text-slate-400">{l('Nativo ignora alfa', 'Native ignores alpha')}</span>
          </div>
        </div>
        <div>
          <label className="mb-2 block text-sm font-semibold" htmlFor="color-manual">{l('Valor CSS (hex, rgb, hsl o nombre)', 'CSS value (hex, rgb, hsl, or name)')}</label>
          <div className="flex gap-2">
            <input id="color-manual" className="field flex-1 font-mono" value={manual} onChange={(event) => { setManual(event.target.value); setManualError(''); }} onKeyDown={(event) => { if (event.key === 'Enter') applyManual(); }} spellCheck={false} placeholder="#2563eb · rgb(37, 99, 235) · blue"/>
            <button className="btn-secondary" onClick={applyManual}>{l('Aplicar', 'Apply')}</button>
          </div>
          {manualError && <p role="alert" className="mt-2 text-xs text-red-600 dark:text-red-400">{manualError}</p>}
        </div>
        <div className="space-y-2">
          {([['HEX', hexValue], ['RGB', rgbValue], ['HSL', hslValue]] as [string, string][]).map(([format, value]) => <div className="flex items-center gap-2" key={format}>
            <span className="w-11 shrink-0 font-mono text-[11px] font-bold text-slate-500">{format}</span>
            <code className="code-output min-w-0 flex-1 truncate">{value}</code>
            <CopyButton value={value}/>
          </div>)}
        </div>
        <div className="grid grid-cols-2 gap-2">
          <Stat label={l('Texto legible', 'Readable text')} value={bestText ? `${bestText.color} · ${bestText.ratio}:1` : '—'} hint={l('Mejor contraste sobre este fondo', 'Best contrast on this background')}/>
          <Stat label={l('Formato', 'Format')} value={parsed ? formatColor(parsed, 'hex') : '—'} hint={l('Hex canónico normalizado', 'Normalized canonical hex')}/>
        </div>
      </section>

      <section className="card space-y-4 p-4">
        <SectionHeader title={l('Muestreo de pantalla', 'Screen sampling')} description={eyeDropperSupported ? l('Cuentagotas nativo (Chromium): muestrea cualquier píxel de la pantalla. La captura queda como alternativa local.', 'Native eyedropper (Chromium): sample any pixel on screen. Capture remains as a local fallback.') : l('Sin cuentagotas nativo en este navegador: captura la pestaña visible como alternativa local.', 'No native eyedropper in this browser: capture the visible tab as a local fallback.')} action={<Crosshair size={18} className="text-slate-400"/>}/>
        <div className="flex flex-wrap gap-2">
          <button className="btn-primary" onClick={() => void pickFromScreen()} disabled={eyeDropping}><Pipette size={15}/>{eyeDropping ? l('Elige un color… (Esc cancela)', 'Pick a color… (Esc cancels)') : l('Muestrear pantalla', 'Pick from screen')}</button>
          {!eyeDropperSupported && <span className="text-xs text-slate-500 dark:text-slate-400">{l('EyeDropper no disponible: se ofrece la captura.', 'EyeDropper unavailable: capture is offered.')}</span>}
        </div>
        {!shot && <EmptyState icon={Camera} title={l('Sin captura todavía', 'No capture yet')} description={l('La captura es local y temporal: solo se usa para leer el píxel elegido.', 'Capture is local and temporary: it is only used to read the chosen pixel.')} action={<button className="btn-secondary" onClick={() => void captureScreenshot()} disabled={capturing}><Camera size={16}/>{l('Capturar ahora', 'Capture now')}</button>}/>}
        {shot && <>
          <div className="flex flex-wrap items-center gap-3">
            <canvas ref={loupeRef} width={LOUPE_CELLS * LOUPE_SCALE} height={LOUPE_CELLS * LOUPE_SCALE} className="rounded-md border border-slate-200 dark:border-slate-700" role="img" aria-label={l('Lupa de 11 por 11 píxeles', '11 by 11 pixel magnifier')}/>
            <div className="min-w-0 flex-1 font-mono text-xs" aria-live="polite">
              <p className="text-sm font-bold">{hover ? hover.hex : l('Mueve el puntero sobre la imagen', 'Move the pointer over the image')}</p>
              <p className="text-slate-500">{hover ? `x ${hover.x} · y ${hover.y} · ${shot.naturalWidth}×${shot.naturalHeight}` : `${shot.naturalWidth}×${shot.naturalHeight} px · ${l('clic para muestrear', 'click to sample')}`}</p>
            </div>
            <button className="btn-secondary" onClick={handlePreviewClick}>{hover ? l('Muestrear', 'Sample') : l('Muestrear centro', 'Sample center')}</button>
          </div>
          <button className="block w-full overflow-hidden rounded-md border border-slate-200 p-0 dark:border-slate-700" style={{ touchAction: 'pan-y' }} onClick={handlePreviewClick} onKeyDown={handlePreviewKeyDown} aria-label={l('Imagen capturada: activa para muestrear el píxel. Con teclado, usa flechas para mover el punto y Enter para muestrear.', 'Captured image: activate to sample the pixel. With keyboard, use arrows to move the point and Enter to sample.')}>
            <img ref={previewRef} src={shot.dataUrl} alt={l('Captura de la pestaña visible', 'Visible tab capture')} className="block max-h-[420px] w-full cursor-crosshair object-contain bg-slate-100 dark:bg-slate-800" style={{ touchAction: 'pan-y' }} onPointerMove={handlePreviewMove} onPointerDown={handlePreviewMove} onMouseMove={handlePreviewMove} onMouseLeave={() => setHover(null)} onPointerLeave={() => setHover(null)} draggable={false}/>
          </button>
          <p className="text-xs text-slate-500 dark:text-slate-400">{l('Teclado: enfoca la imagen y usa ← → ↑ ↓ (Mayús = 10 px) para mover el punto; Enter muestrea.', 'Keyboard: focus the image and use ← → ↑ ↓ (Shift = 10 px) to move the point; Enter samples.')}</p>
          <div className="flex flex-wrap gap-2">
            <button className="btn-secondary" onClick={() => void captureScreenshot()} disabled={capturing}><Camera size={15}/>{l('Recapturar', 'Recapture')}</button>
            <button className="btn-secondary" onClick={() => { setShot(null); setHover(null); offscreenRef.current = null; }}><Eraser size={15}/>{l('Descartar', 'Discard')}</button>
          </div>
        </>}
      </section>
    </div>

    <section className="card mt-4 space-y-3 p-4">
      <SectionHeader title={l('Elemento inspeccionado', 'Inspected element')} description={l('Resaltado temporal en la página: clic captura, Escape cancela. Se leen los colores CSS computados.', 'Temporary highlight on the page: click captures, Escape cancels. Computed CSS colors are read.')} action={<MousePointerClick size={18} className="text-slate-400"/>}/>
      {!elementPick && <p className="text-sm text-slate-500 dark:text-slate-400">{l('Sin elemento todavía. El overlay y el resaltado se eliminan al elegir o cancelar.', 'No element yet. The overlay and highlight are removed after picking or cancelling.')}</p>}
      {elementPick && <>
        <p className="break-all font-mono text-xs text-slate-500">&lt;{elementPick.tag.toLowerCase()}&gt; {elementPick.selector}</p>
        <ul className="grid gap-2 sm:grid-cols-2">
          {elementPick.colors.map((entry) => {
            const normalized = normalizeColorHex(entry.value);
            return <li key={`${entry.label}-${entry.value}`} className="flex items-center gap-2 rounded-md border border-slate-200 px-2 py-1.5 dark:border-slate-800">
              <button className="size-8 shrink-0 rounded border border-slate-300 dark:border-slate-700" style={{ backgroundColor: entry.value }} onClick={() => { if (normalized) { commitColor(normalized); setNotice(l(`Color ${normalized} tomado de ${entry.label}.`, `Color ${normalized} taken from ${entry.label}.`)); } }} aria-label={`${l('Usar', 'Use')} ${entry.label} ${entry.value}`}/>
              <span className="min-w-0 flex-1"><b className="block truncate text-xs">{entry.label}</b><small className="block truncate font-mono text-[11px] text-slate-500">{entry.value}{normalized && normalized !== entry.value.toLowerCase() ? ` → ${normalized}` : ''}</small></span>
              <CopyButton value={entry.value}/>
            </li>;
          })}
        </ul>
        {!elementPick.colors.length && <p className="text-sm text-slate-500">{l('El elemento no expuso colores computados.', 'The element exposed no computed colors.')}</p>}
      </>}
    </section>

    <div className="mt-4 grid gap-4 xl:grid-cols-2">
      <section className="card space-y-3 p-4">
        <SectionHeader title={l('Historial', 'History')} description={l('Últimos 50 colores muestreados en este navegador.', 'Last 50 sampled colors in this browser.')} action={state.colorHistory.length ? <button className="btn-secondary" onClick={() => setState((current) => ({ ...current, colorHistory: [] }))}><Eraser size={15}/>{l('Limpiar', 'Clear')}</button> : undefined}/>
        {state.colorHistory.length ? <div className="flex flex-wrap gap-1.5" role="group" aria-label={l('Historial de colores', 'Color history')}>
          {state.colorHistory.map((color) => <button key={color} className={`size-9 rounded-md border ${color === currentHex ? 'border-brand-600 ring-2 ring-brand-600/30' : 'border-slate-300 dark:border-slate-700'}`} style={{ backgroundColor: color }} title={color} aria-label={`${l('Usar', 'Use')} ${color}`} onClick={() => { setCurrentHex(color); setManual(color); }}/>)}
        </div> : <EmptyState icon={Pipette} title={l('Historial vacío', 'Empty history')} description={l('Muestrea un píxel o aplica un color manual para empezar.', 'Sample a pixel or apply a manual color to begin.')}/>}
      </section>

      <section className="card space-y-3 p-4">
        <SectionHeader title={l('Paleta (12 máx.)', 'Palette (12 max)')} description={l('Fija favoritos y expórtalos como CSS o JSON.', 'Pin favorites and export them as CSS or JSON.')} action={<button className="btn-secondary" onClick={() => setState((current) => ({ ...current, colorPalette: addColorToPalette(current.colorPalette, currentHex) }))} disabled={state.colorPalette.includes(hexValue)}><Plus size={15}/>{l('Añadir actual', 'Add current')}</button>}/>
        {state.colorPalette.length ? <div className="flex flex-wrap gap-1.5">
          {state.colorPalette.map((color) => <span key={color} className="group relative inline-flex">
            <button className="size-9 rounded-md border border-slate-300 dark:border-slate-700" style={{ backgroundColor: color }} title={color} aria-label={`${l('Usar', 'Use')} ${color}`} onClick={() => { setCurrentHex(color); setManual(color); }}/>
            <button className="absolute -right-1.5 -top-1.5 size-5 place-items-center rounded-full border border-slate-300 bg-white text-slate-600 opacity-0 transition-opacity group-hover:grid group-hover:opacity-100 group-focus-within:grid group-focus-within:opacity-100 focus-visible:grid focus-visible:opacity-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300" aria-label={`${l('Quitar', 'Remove')} ${color}`} onClick={() => setState((current) => ({ ...current, colorPalette: removeColorFromPalette(current.colorPalette, color) }))}><Trash2 size={11}/></button>
          </span>)}
        </div> : <EmptyState title={l('Paleta vacía', 'Empty palette')} description={l('Añade el color actual para reutilizarlo y exportarlo.', 'Add the current color to reuse and export it.')}/>}
        <div className="grid gap-2 sm:grid-cols-2">
          <div><p className="eyebrow mb-1">CSS</p><pre className="code-output max-h-32 whitespace-pre-wrap">{paletteCss}</pre><div className="mt-2 flex flex-wrap gap-2"><CopyButton value={paletteCss}/><button className="btn-secondary" disabled={!state.colorPalette.length} onClick={() => downloadText('dev-toolbox-palette.css', paletteCss, 'text/css')}><Download size={15}/>CSS</button></div></div>
          <div><p className="eyebrow mb-1">JSON</p><pre className="code-output max-h-32 whitespace-pre-wrap">{paletteJson}</pre><div className="mt-2 flex flex-wrap gap-2"><CopyButton value={paletteJson}/><button className="btn-secondary" disabled={!state.colorPalette.length} onClick={() => downloadText('dev-toolbox-palette.json', paletteJson, 'application/json')}><Download size={15}/>JSON</button></div></div>
        </div>
      </section>
    </div>

    <section className="card mt-4 space-y-3 p-4">
      <SectionHeader title={l('Contraste WCAG', 'WCAG contrast')} description={l('Compara el color actual con un fondo o texto y verifica AA/AAA.', 'Compare the current color against a background or text and check AA/AAA.')} action={<Contrast size={18} className="text-slate-400"/>}/>
      <div className="flex flex-wrap items-center gap-2">
        <span className="grid size-10 place-items-center rounded-md border border-slate-200 font-mono text-xs font-bold dark:border-slate-700" style={{ backgroundColor: hexValue, color: bestText?.color ?? '#000' }}>Aa</span>
        <span className="text-slate-400" aria-hidden="true">×</span>
        <input className="field w-36 font-mono" value={compareHex} onChange={(event) => setCompareHex(event.target.value)} spellCheck={false} aria-label={l('Color de comparación', 'Comparison color')}/>
        <button className="btn-secondary" onClick={() => setCompareHex('#ffffff')}>#fff</button>
        <button className="btn-secondary" onClick={() => setCompareHex('#000000')}>#000</button>
        <button className="btn-secondary" onClick={() => {
          const parsedNext = parseColor(compareHex);
          if (!parsedNext) {
            setSwapHint(l('No se intercambió: el color de comparación no es válido.', 'Not swapped: the comparison color is invalid.'));
            return;
          }
          setSwapHint('');
          const next = compareHex;
          setCompareHex(currentHex);
          setCurrentHex(normalizeColorHex(next) ?? currentHex);
          setManual(normalizeColorHex(next) ?? currentHex);
        }}>{l('Intercambiar', 'Swap')}</button>
      </div>
      {swapHint && <p role="status" className="text-xs text-amber-600 dark:text-amber-400">{swapHint}</p>}
      {!compareParsed && <ErrorMessage message={l('El color de comparación no es válido.', 'The comparison color is invalid.')}/>}
      {wcag && directRatio !== null && <>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
          <Stat label={l('Ratio', 'Ratio')} value={`${wcag.ratio}:1`}/>
          <Stat label="AA normal" value={wcag.aaNormal ? '✓' : '✕'} hint="≥ 4.5"/>
          <Stat label="AA large" value={wcag.aaLarge ? '✓' : '✕'} hint="≥ 3"/>
          <Stat label="AAA normal" value={wcag.aaaNormal ? '✓' : '✕'} hint="≥ 7"/>
          <Stat label="AAA large" value={wcag.aaaLarge ? '✓' : '✕'} hint="≥ 4.5"/>
        </div>
        <div className="flex items-center gap-3 rounded-md border border-slate-200 p-3 dark:border-slate-800">
          <span className="grid h-10 flex-1 place-items-center rounded text-sm font-semibold" style={{ backgroundColor: compareHex, color: hexValue }}>{l('Vista previa del texto', 'Text preview')}</span>
          <CopyButton value={`${hexValue} / ${normalizeColorHex(compareHex) ?? compareHex} · ${wcag.ratio}:1`}/>
        </div>
      </>}
    </section>
  </>;
}
