// Genera el logo y los tiles promocionales (es + en) para las fichas de tienda.
//
//   node scripts/promo-tiles.mjs
//
// Salida:
//   store-assets/logo-300.png                     (compartido, sin texto)
//   store-assets/<locale>/promo-small-440x280.png
//   store-assets/<locale>/promo-large-1400x560.png
import { chromium } from 'playwright';
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outRoot = join(root, 'store-assets');

const PUZZLE =
  '<path fill="#63D353" d="M19.439 7.85c-.049.322.059.648.289.878l1.568 1.568c.47.47.706 1.087.706 1.704s-.235 1.233-.706 1.704l-1.611 1.611a.98.98 0 0 1-.837.276c-.47-.07-.802-.48-.968-.925a2.501 2.501 0 1 0-3.214 3.214c.446.166.855.497.925.968a.979.979 0 0 1-.276.837l-1.61 1.61a2.404 2.404 0 0 1-1.705.707 2.402 2.402 0 0 1-1.704-.706l-1.568-1.568a1.026 1.026 0 0 0-.877-.29c-.493.074-.84.504-1.02.968a2.5 2.5 0 1 1-3.237-3.237c.464-.18.894-.527.967-1.02a1.026 1.026 0 0 0-.289-.877l-1.568-1.568A2.402 2.402 0 0 1 1.998 12c0-.617.236-1.234.706-1.704L4.23 8.77c.24-.24.581-.353.917-.303.515.077.877.528 1.073 1.01a2.5 2.5 0 1 0 3.259-3.259c-.482-.196-.933-.558-1.01-1.073-.05-.336.062-.676.303-.917l1.525-1.525A2.402 2.402 0 0 1 12 1.998c.617 0 1.234.236 1.704.706l1.568 1.568c.23.23.556.338.877.29.493-.074.84-.504 1.02-.968a2.5 2.5 0 1 1 3.237 3.237c-.464.18-.894.527-.967 1.02Z"/>';
const FONT = 'ui-monospace,SF Mono,JetBrains Mono,Menlo,Consolas,monospace';

const COPY = {
  es: {
    smallLines: ['Panel lateral de', 'herramientas de dev'],
    largeTagline: 'Herramientas de desarrollo web en un panel lateral',
  },
  en: {
    smallLines: ['A side panel of', 'developer tools'],
    largeTagline: 'Web development tools in a side panel',
  },
};
const TOOL_STRIP = 'json · jwt · regex · diff · seo · network · hash';

const logoSvg = () => `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="300" viewBox="0 0 300 300">
  <rect width="300" height="300" rx="60" fill="#0D1117"/>
  <rect x="4" y="4" width="292" height="292" rx="56" fill="none" stroke="#1F6FEB" stroke-width="3" opacity="0.55"/>
  <g transform="translate(66 66) scale(7)">${PUZZLE}</g>
</svg>`;

const smallSvg = (t) => `<svg xmlns="http://www.w3.org/2000/svg" width="440" height="280" viewBox="0 0 440 280">
  <rect width="440" height="280" fill="#0D1117"/><rect x="0" y="276" width="440" height="4" fill="#1F6FEB"/>
  <g transform="translate(36 92) scale(4.2)">${PUZZLE}</g>
  <text x="168" y="132" font-family="${FONT}" font-size="34" font-weight="700" fill="#E6EDF3">Dev Toolbox</text>
  <text x="168" y="162" font-family="${FONT}" font-size="14" fill="#8B949E">${t.smallLines[0]}</text>
  <text x="168" y="182" font-family="${FONT}" font-size="14" fill="#8B949E">${t.smallLines[1]}</text>
</svg>`;

const largeSvg = (t) => `<svg xmlns="http://www.w3.org/2000/svg" width="1400" height="560" viewBox="0 0 1400 560">
  <rect width="1400" height="560" fill="#0D1117"/><rect x="0" y="552" width="1400" height="8" fill="#1F6FEB"/>
  <g transform="translate(120 175) scale(9)">${PUZZLE}</g>
  <text x="470" y="265" font-family="${FONT}" font-size="86" font-weight="700" fill="#E6EDF3">Dev Toolbox</text>
  <text x="474" y="315" font-family="${FONT}" font-size="26" fill="#8B949E">${t.largeTagline}</text>
  <text x="474" y="388" font-family="${FONT}" font-size="22" fill="#63D353" letter-spacing="1">${TOOL_STRIP}</text>
</svg>`;

const browser = await chromium.launch();

async function render(svg, w, h, outPath) {
  const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
  await page.setContent(`<!doctype html><meta charset=utf-8><style>html,body{margin:0;padding:0}</style>${svg}`, {
    waitUntil: 'networkidle',
  });
  await page.screenshot({ path: outPath });
  await page.close();
  console.log('✓', outPath);
}

try {
  await render(logoSvg(), 300, 300, join(outRoot, 'logo-300.png'));
  writeFileSync(join(outRoot, 'logo-300.svg'), logoSvg() + '\n');

  for (const locale of ['es', 'en']) {
    const t = COPY[locale];
    mkdirSync(join(outRoot, locale), { recursive: true });
    await render(smallSvg(t), 440, 280, join(outRoot, locale, 'promo-small-440x280.png'));
    await render(largeSvg(t), 1400, 560, join(outRoot, locale, 'promo-large-1400x560.png'));
  }
} finally {
  await browser.close();
}
