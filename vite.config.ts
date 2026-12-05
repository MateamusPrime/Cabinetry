import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  // Served from the site root on Cloudflare (wrangler.jsonc). Absolute asset
  // paths keep working when the single-page fallback serves index.html for a
  // deeper path.
  base: '/',
  server: { port: 5180, open: true },
});
