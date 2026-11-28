import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// base './' so the build also works as a static page (published artifact)
export default defineConfig({ base: './', plugins: [react()], server: { port: 5190 } });
