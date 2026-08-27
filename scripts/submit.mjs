// Envía el build de Chrome a la tienda con `wxt submit`.
// Multiplataforma (Windows / CI). Uso:
//   node scripts/submit.mjs           -> sube y envía a revisión
//   node scripts/submit.mjs --dry-run -> sólo valida credenciales
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

const outDir = '.output';
const zip = readdirSync(outDir).find((f) => f.endsWith('-chrome.zip'));
if (!zip) {
  console.error(`No se encontró ningún *-chrome.zip en ${outDir}/. Corre "pnpm zip" primero.`);
  process.exit(1);
}

const args = ['wxt', 'submit', '--chrome-zip', join(outDir, zip)];
if (process.argv.includes('--dry-run')) args.push('--dry-run');

console.log('Ejecutando: pnpm exec', args.join(' '));
const res = spawnSync('pnpm', ['exec', ...args], { stdio: 'inherit', shell: process.platform === 'win32' });
process.exit(res.status ?? 1);
