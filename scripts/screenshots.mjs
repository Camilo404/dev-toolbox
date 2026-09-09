// Genera capturas 1280x800 del side panel para las fichas de tienda (es + en).
//
//   pnpm build            # deja el build en .output/chrome-mv3
//   node scripts/screenshots.mjs
//
// Salida: store-assets/<locale>/screenshots/NN-<slug>.png
import { chromium } from 'playwright';
import { mkdirSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const extPath = join(root, '.output', 'chrome-mv3');
const userDataDir = join(root, '.wxt', 'pw-profile');

const VIEWPORT = { width: 1280, height: 800 };
const LOCALES = ['es', 'en'];

// nav/action llevan la etiqueta por idioma (tal cual aparece en la UI).
// value: contenido de ejemplo (opcionalmente por idioma).
const SHOTS = [
  {
    slug: 'json',
    nav: { es: 'JSON', en: 'JSON' },
    action: { es: 'Formatear', en: 'Format' },
    fill: 'textarea',
    value: JSON.stringify(
      { service: 'checkout-api', version: 3, healthy: true, region: 'eu-west-1', replicas: 4, flags: ['retry', 'trace'] },
      null,
      2,
    ),
  },
  {
    slug: 'jwt',
    nav: { es: 'JWT', en: 'JWT' },
    fill: 'textarea',
    value:
      'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9' +
      '.eyJzdWIiOiIxMjM0NTY3ODkwIiwibmFtZSI6IkNhbWlsbyBBY2V2ZWRvIiwicm9sZSI6ImFkbWluIiwiaWF0IjoxNzE2MjM5MDIyLCJleHAiOjE3MTYyNDI2MjJ9' +
      '.hpYc5T3s5rThV0oI0m0m2p8b3o4mV3s0m8h1c2n3k4y',
  },
  {
    slug: 'encoders',
    nav: { es: 'Codificadores', en: 'Encoders' },
    action: { es: 'Codificar', en: 'Encode' },
    fill: 'textarea',
    value: { es: 'Herramientas locales para desarrollo web y backend', en: 'Local tools for web and backend development' },
  },
  {
    slug: 'url',
    nav: { es: 'URL', en: 'URL' },
    fill: 'textarea',
    value: 'https://app.example.com/search?q=side+panel&lang=en&page=2&utm_source=news#results',
  },
  {
    slug: 'hash',
    nav: { es: 'Hash', en: 'Hash' },
    fill: 'textarea',
    value: { es: 'Dev Toolbox — todo en local, nada sale del navegador', en: 'Dev Toolbox — all local, nothing leaves the browser' },
  },
  {
    slug: 'time',
    nav: { es: 'Tiempo', en: 'Time' },
    fill: 'input',
    value: '1716239022',
  },
];

const pick = (v, locale) => (v && typeof v === 'object' ? v[locale] : v);

const context = await chromium.launchPersistentContext(userDataDir, {
  headless: false, // las extensiones MV3 no arrancan de forma fiable en headless
  viewport: VIEWPORT,
  args: ['--no-first-run', `--disable-extensions-except=${extPath}`, `--load-extension=${extPath}`],
});

try {
  const warmup = await context.newPage();
  await warmup.goto('about:blank');
  let [sw] = context.serviceWorkers();
  if (!sw) sw = await context.waitForEvent('serviceworker', { timeout: 30_000 });
  const extId = new URL(sw.url()).host;
  console.log('extension id:', extId);
  await warmup.close();

  const page = await context.newPage();
  await page.setViewportSize(VIEWPORT);
  const panelUrl = `chrome-extension://${extId}/sidepanel.html`;

  for (const locale of LOCALES) {
    const outDir = join(root, 'store-assets', locale, 'screenshots');
    rmSync(outDir, { recursive: true, force: true });
    mkdirSync(outDir, { recursive: true });

    await page.goto(panelUrl);
    await page.evaluate((lang) => chrome.storage.local.set({
      // keep in sync with shared/storage.ts CURRENT_STATE_VERSION (= 3).
      devToolboxState: { version: 3, theme: 'dark', language: lang, activeTool: 'json', snippets: [], colorHistory: [], colorPalette: [] },
    }), locale);
    await page.goto(panelUrl, { waitUntil: 'load' });
    await page.waitForTimeout(400);

    let n = 0;
    for (const shot of SHOTS) {
      n += 1;
      await page.getByRole('navigation').getByRole('button', { name: shot.nav[locale], exact: true }).click();
      const field = page.locator(shot.fill).first();
      await field.waitFor({ state: 'visible' });
      await field.fill(pick(shot.value, locale));
      if (shot.action) {
        await page.getByRole('button', { name: shot.action[locale], exact: true }).first().click();
      } else {
        await field.blur();
      }
      await page.waitForTimeout(600);
      const file = join(outDir, `${String(n).padStart(2, '0')}-${shot.slug}.png`);
      await page.screenshot({ path: file });
      console.log('✓', `${locale}/${shot.slug}`);
    }
  }
} finally {
  await context.close();
}
