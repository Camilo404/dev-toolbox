// Re-export shim: the version constant lives in `@/shared/version.ts` (single
// source of truth, build-injected from package.json). Kept so existing
// `shared/network/*` imports keep working.
export { APP_VERSION } from '../version';
