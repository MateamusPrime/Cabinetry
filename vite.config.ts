import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  // Relative asset paths, so the same build works at a site root (Vercel,
  // Netlify) and under a sub-path such as GitHub Pages' /Cabinetry/.
  // The app has no client-side routes, so nothing else depends on the base.
  base: './',
  server: { port: 5180, open: true },
});
