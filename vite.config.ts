/// <reference types="vitest/config" />
import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

/**
 * Hands the Worker the same server addresses and public key the app is built
 * with, as dist/server-config.json (read by src/server/backend.ts), so they
 * are set in one place. Everything in it is already in the published app.
 */
function serverConfig(): Plugin {
  let env: Record<string, string> = {};
  return {
    name: 'cabinetry-server-config',
    apply: 'build',
    configResolved(c) {
      env = loadEnv(c.mode, c.envDir || c.root, 'VITE_');
    },
    generateBundle() {
      const url = env.VITE_SUPABASE_URL?.trim().replace(/\/+$/, '');
      const anonKey = env.VITE_SUPABASE_ANON_KEY?.trim();
      if (!url || !anonKey) return;
      const auth = env.VITE_SUPABASE_AUTH_URL?.trim().replace(/\/+$/, '');
      this.emitFile({
        type: 'asset',
        fileName: 'server-config.json',
        source: JSON.stringify({ url, anonKey, authUrl: auth || `${url}/auth/v1`, separateAuth: !!auth }),
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), serverConfig()],
  // Served from the site root on Cloudflare (wrangler.jsonc). Absolute asset
  // paths keep working when the single-page fallback serves index.html for a
  // deeper path.
  base: '/',
  server: { port: 5180, open: true },
  // The Worker's sign-in library imports a module only Cloudflare has; tests
  // get a stand-in for it.
  test: {
    alias: { 'cloudflare:workers': new URL('./src/server/__tests__/cloudflareWorkers.ts', import.meta.url).pathname },
    server: { deps: { inline: ['@cloudflare/workers-oauth-provider'] } },
  },
});
