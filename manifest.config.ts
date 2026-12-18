import { defineManifest } from '@crxjs/vite-plugin';

export default defineManifest({
  manifest_version: 3,
  name: '__MSG_extName__',
  version: '0.1.0',
  default_locale: 'en',
  description: '__MSG_extDescription__',
  icons: {
    16: 'icons/icon16.png',
    32: 'icons/icon32.png',
    48: 'icons/icon48.png',
    128: 'icons/icon128.png',
  },
  permissions: ['storage'],
  host_permissions: ['*://*.instagram.com/*'],
  content_scripts: [
    {
      matches: ['*://*.instagram.com/*'],
      js: ['src/pageBridge.ts'],
      run_at: 'document_start',
      world: 'MAIN',
    },
    {
      matches: ['*://*.instagram.com/*'],
      js: ['src/content.ts'],
      run_at: 'document_start',
    },
  ],
  action: {
    default_title: '__MSG_actionTitle__',
    default_popup: 'src/popup.html',
    default_icon: {
      16: 'icons/icon16.png',
      32: 'icons/icon32.png',
      48: 'icons/icon48.png',
      128: 'icons/icon128.png',
    },
  },
});
