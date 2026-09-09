// Single source of truth for the Dev Toolbox version string (HAR/snapshot
// `creator`/`generator` output). `wxt.config.ts` injects the real
// `package.json` version at build time via `vite.define.__APP_VERSION__`;
// every other runtime (vitest, dev without the define) falls back to the
// literal below.
// keep in sync with package.json "version" (locked by shared/version.test.ts).
declare const __APP_VERSION__: string | undefined;

const FALLBACK_VERSION = '0.1.2';

export const APP_VERSION: string =
  typeof __APP_VERSION__ !== 'undefined' && __APP_VERSION__ ? __APP_VERSION__ : FALLBACK_VERSION;
