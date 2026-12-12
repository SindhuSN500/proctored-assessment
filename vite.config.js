import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  root: 'client',
  plugins: [react()],
  // The face/phone detector (Human, ~1.5 MB) is lazy-loaded in its own chunk.
  build: { outDir: '../dist', emptyOutDir: true, chunkSizeWarningLimit: 1700 },
  server: {
    port: 5173,
    proxy: { '/api': `http://localhost:${process.env.API_PORT ?? 3001}` },
    fs: { allow: ['..'] }, // client imports ../shared
  },
});
