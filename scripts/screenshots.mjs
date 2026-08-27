// Genera capturas 1280x800 del side panel para las fichas de las tiendas.
//
//   pnpm build            # deja el build en .output/chrome-mv3
//   node scripts/screenshots.mjs
//
// Salida: store-assets/screenshots/NN-<slug>.png
import { chromium } from 'playwright';
import { mkdirSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const extPath = join(root, '.output', 'chrome-mv3');
const outDir = join(root, 'store-assets', 'screenshots');
const userDataDir = join(root, '.wxt', 'pw-profile');

const VIEWPORT = { width: 1280, height: 800 };

// nav = etiqueta del botón en la barra lateral · fill = selector del campo principal
// value = contenido de ejemplo · action = texto del botón que calcula el resultado
const SHOTS = [
  {
    slug: 'json',
    nav: 'JSON',
    fill: 'textarea',
    action: 'Formatear',
    value: JSON.stringify(
      { service: 'checkout-api', version: 3, healthy: true, region: 'eu-west-1', replicas: 4, flags: ['retry', 'trace'] },
      null,
      2,
    ),
  },
  {
    slug: 'jwt',
    nav: 'JWT',
    fill: 'textarea',
    value:
      'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9' +
      '.eyJzdWIiOiIxMjM0NTY3ODkwIiwibmFtZSI6IkNhbWlsbyBBY2V2ZWRvIiwicm9sZSI6ImFkbWluIiwiaWF0IjoxNzE2MjM5MDIyLCJleHAiOjE3MTYyNDI2MjJ9' +
      '.hpYc5T3s5rThV0oI0m0m2p8b3o4mV3s0m8h1c2n3k4y',
  },
  { slug: 'encoders', nav: 'Codificadores', fill: 'textarea', action: 'Codificar', value: 'Herramientas locales para desarrollo web y backend' },
  { slug: 'url', nav: 'URL', fill: 'textarea', value: 'https://app.ejemplo.com/buscar?q=panel+lateral&lang=es&page=2&utm_source=news#resultados' },
  { slug: 'hash', nav: 'Hash', fill: 'textarea', value: 'Dev Toolbox — todo en local, nada sale del navegador' },
  { slug: 'time', nav: 'Tiempo', fill: 'input', value: '1716239022' },
];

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

  rmSync(outDir, { recursive: true, force: true });
  mkdirSync(outDir, { recursive: true });

  const page = await context.newPage();
  await page.setViewportSize(VIEWPORT);
  const panelUrl = `chrome-extension://${extId}/sidepanel.html`;

  // Tema oscuro e idioma español, una sola vez.
  await page.goto(panelUrl);
  await page.evaluate(() => chrome.storage.local.set({
    devToolboxState: { version: 2, theme: 'dark', language: 'es', activeTool: 'json', snippets: [] },
  }));
  await page.goto(panelUrl, { waitUntil: 'load' });
  await page.waitForTimeout(400);

  let n = 0;
  for (const { slug, nav, fill, action, value } of SHOTS) {
    n += 1;
    await page.getByRole('navigation').getByRole('button', { name: nav, exact: true }).click();
    const field = page.locator(fill).first();
    await field.waitFor({ state: 'visible' });
    await field.fill(value);
    if (action) {
      await page.getByRole('button', { name: action, exact: true }).first().click();
    } else {
      await field.blur();
    }
    await page.waitForTimeout(600);
    const file = join(outDir, `${String(n).padStart(2, '0')}-${slug}.png`);
    await page.screenshot({ path: file });
    console.log('✓', file);
  }
} finally {
  await context.close();
}
