import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// The Crate API server (server/index.ts) listens on API_PORT, default 8787.
const apiPort = process.env.API_PORT ?? '8787';

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      '/api': `http://localhost:${apiPort}`,
    },
  },
});
