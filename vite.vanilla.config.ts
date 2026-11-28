// Serves the vanilla prototype (../prototype, read only) for side-by-side comparison. Cache stays in this project.
import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';
export default defineConfig({
  root: fileURLToPath(new URL('../prototype', import.meta.url)),
  cacheDir: fileURLToPath(new URL('./node_modules/.vite-vanilla', import.meta.url)),
  server: { port: 5181, strictPort: true, watch: null },
  optimizeDeps: { noDiscovery: true, include: [] },
});
