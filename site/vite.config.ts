import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

// The landing builds to dist/, served by nginx at spacea.dev (tools/deploy-site.sh, phase 3).
export default defineConfig({
  server: { port: 4320, host: true },
  preview: { port: 4321, host: true },
  build: {
    target: 'es2022',
    cssCodeSplit: false,
    assetsInlineLimit: 0,
    rollupOptions: {
      // Two pages: the landing, and the privacy policy (a file, /privacy.html: nginx on spacea.dev
      // serves files as they are and sends anything else to the factory's old address).
      input: {
        main: fileURLToPath(new URL('./index.html', import.meta.url)),
        privacy: fileURLToPath(new URL('./privacy.html', import.meta.url)),
      },
      output: {
        // three.js in its own chunk: the page renders before it arrives.
        manualChunks: (id) => (id.includes('node_modules/three') ? 'three' : undefined),
      },
    },
  },
});
