/**
 * Cloudflare Worker entry. The app itself is still static files: Cloudflare
 * serves dist/ directly and only sends /mcp here (run_worker_first in
 * wrangler.jsonc), where the Claude connector answers.
 */
import { handleMcpRequest } from '../connector/mcp';

interface Env {
  ASSETS: { fetch: (request: Request) => Promise<Response> };
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const { pathname } = new URL(request.url);
    if (pathname === '/mcp' || pathname === '/mcp/') return handleMcpRequest(request);
    // Anything else that reaches the Worker goes to the static app as before.
    return env.ASSETS.fetch(request);
  },
};
