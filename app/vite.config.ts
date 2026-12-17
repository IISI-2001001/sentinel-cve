import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import {defineConfig} from 'vite';
import pkg from './package.json';

export default defineConfig(() => {
  return {
    plugins: [react(), tailwindcss()],
    // System version shown in the navbar; single source of truth is "version" in package.json.
    define: {
      __APP_VERSION__: JSON.stringify(pkg.version),
    },
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      // Local dev frontend port (backend runs on 5173; see application.yml).
      port: 8080,
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modifyâfile watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      // VITE_USE_POLLING=true is needed inside the Vagrant VM, where shared-folder (vboxsf)
      // changes made on the Windows host do not emit inotify events.
      watch: process.env.DISABLE_HMR === 'true'
        ? null
        : process.env.VITE_USE_POLLING === 'true'
          ? {usePolling: true, interval: 1000}
          : {},
      // Proxy API calls to the local backend during `npm run dev` (mirrors nginx's /api routing in production).
      proxy: {
        '/api': {
          target: process.env.VITE_API_PROXY_TARGET || 'http://localhost:5173',
          changeOrigin: true,
        },
      },
    },
  };
});
