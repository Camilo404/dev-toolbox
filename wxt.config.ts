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
        data_collection_permissions: { required: ['none'] },
      },
    },
  }),
});
