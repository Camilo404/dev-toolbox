// Envía los builds a Edge Add-ons y Firefox Add-ons (AMO) con `wxt submit`.
// Multiplataforma (Windows / CI).
//
// Uso:
//   node scripts/submit.mjs                 -> sube y envía a revisión (ambas tiendas)
//   node scripts/submit.mjs --dry-run       -> sólo valida credenciales
//   node scripts/submit.mjs --edge          -> sólo Edge
//   node scripts/submit.mjs --firefox       -> sólo Firefox
//
// Espera que los zips ya existan en `.output/` (corre `pnpm zip:all` antes).
// Credenciales: variables de entorno (CI) o `.env.submit` (local). Ver docs/deployment.md.
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

const outDir = '.output';
const files = readdirSync(outDir);
const find = (suffix) => {
  const f = files.find((n) => n.endsWith(suffix));
  return f ? join(outDir, f) : null;
};

const flags = process.argv.slice(2);
const dryRun = flags.includes('--dry-run');
const only = flags.filter((f) => f === '--edge' || f === '--firefox').map((f) => f.slice(2));
const wants = (store) => only.length === 0 || only.includes(store);

const args = ['wxt', 'submit'];
if (dryRun) args.push('--dry-run');

if (wants('edge')) {
  const zip = find('-edge.zip');
  if (!zip) throw new Error('No se encontró .output/*-edge.zip. Corre "pnpm zip:all".');
  args.push('--edge-zip', zip);
}

if (wants('firefox')) {
  const zip = find('-firefox.zip');
  const sources = find('-sources.zip');
  if (!zip) throw new Error('No se encontró .output/*-firefox.zip. Corre "pnpm zip:all".');
  args.push('--firefox-zip', zip);
  // AMO exige el código fuente para extensiones empaquetadas/minificadas.
  if (sources) args.push('--firefox-sources-zip', sources);
}

console.log('Ejecutando: pnpm exec', args.join(' '));
const res = spawnSync('pnpm', ['exec', ...args], {
  stdio: 'inherit',
  shell: process.platform === 'win32',
});
process.exit(res.status ?? 1);
