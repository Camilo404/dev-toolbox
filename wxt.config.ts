import { defineConfig } from 'wxt';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  modules: ['@wxt-dev/module-react'],
  vite: () => ({
    plugins: [tailwindcss()],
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
