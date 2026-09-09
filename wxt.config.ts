import { readFileSync } from 'node:fs';
import { defineConfig } from 'wxt';
import tailwindcss from '@tailwindcss/vite';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as {
  version: string;
};

export default defineConfig({
  modules: ['@wxt-dev/module-react'],
  vite: () => ({
    plugins: [tailwindcss()],
    // Single version source: injects package.json "version" as the
    // `__APP_VERSION__` global consumed by `shared/version.ts` (HAR/snapshot
    // creator + generator strings). Test/dev runtimes without the define fall
    // back to the literal there, locked by `shared/version.test.ts`.
    define: {
      __APP_VERSION__: JSON.stringify(pkg.version),
    },
    // Chrome no reutiliza modulepreloads entre los distintos mundos de una
    // extensión. Evitarlos elimina avisos espurios al recargar el side panel.
    build: {
      modulePreload: false,
    },
  }),
  manifest: (env) => ({
    name: '__MSG_extensionName__',
    description: '__MSG_extensionDescription__',
    default_locale: 'es',
    // Side panel + debugger/CDP capture require a modern Chromium; 116 is the
    // first version with a stable sidePanel API surface used here.
    minimum_chrome_version: '116',
    // Permission accounting (R4 §2.11 — every entry has an in-repo consumer):
    // - `storage` — persisted app state + cross-context tool transfers
    //   (`shared/storage.ts`, `shared/smartInput.ts`).
    // - `sidePanel` — sidepanel hosting/opening (`entrypoints/popup/App.tsx`,
    //   `entrypoints/background.ts` context-menu handoff).
    // - `activeTab` + `scripting` — tool DOM inspection content-script
    //   injection (Seo/Inspector/Design/VisualA11y/SiteStorage tools).
    // - `contextMenus` — selection → toolbox handoff
    //   (`entrypoints/background.ts` `open-selection` item).
    // - `webRequest` + `<all_urls>` — passive network metadata capture
    //   (`entrypoints/background.ts` webRequest listeners; code narrows to
    //   user-captured tabs, but the declared host set is still global).
    // - `cookies` — inspector cookie read (`probeInspect` in
    //   `shared/background/helpers.ts`).
    // - `debugger` (Chrome/Edge only, omitted for Firefox below) — CDP
    //   response bodies (`entrypoints/background.ts` startCdp). Triggers the
    //   Chrome "is debugging this browser" infobar; documented for the store
    //   listing.
    // TODO(optional-perms): evaluate moving <all_urls>/cookies/debugger to
    // optional_permissions (granted on first capture/audit) to reduce the
    // Chrome Web Store review surface.
    permissions: ['storage', 'sidePanel', 'activeTab', 'scripting', 'contextMenus', 'webRequest', 'cookies', ...(env.browser === 'firefox' ? [] : ['debugger'])],
    host_permissions: ['<all_urls>'],
    browser_specific_settings: {
      gecko: {
        // ID estable de la extensión en Firefox / AMO. Debe fijarse ANTES del
        // primer envío y no cambiar nunca después.
        id: '{c109fb1f-502d-42cc-af3e-e6f5ae902df6}',
        strict_min_version: '109.0',
        data_collection_permissions: { required: ['none'] },
      },
    },
  }),
});
