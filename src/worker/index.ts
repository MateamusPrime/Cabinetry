/**
 * Cloudflare Worker entry. The app itself is still static files: Cloudflare
 * serves dist/ directly and only sends the paths in run_worker_first
 * (wrangler.jsonc) here: the Claude connector, its sign-in, and the few
 * requests behind plans and payments.
 */
import { handleMcpRequest } from '../connector/mcp';
import { BackendError, getBackend, type Account, type Backend, type Env } from '../server/backend';
import { billingPage, checkout, sitePlans, stripeEvent } from '../server/billing';
import { HttpError, json } from '../server/http';
import { answerConnect, connections, connectorAccess, oauthRoute, removeConnection } from '../server/oauth';
import { StripeError } from '../server/stripe';

/** Requests made by a signed-in person from the app. */
const ACCOUNT_ROUTES: Record<string, (r: Request, env: Env, who: Account, backend: Backend) => Promise<Response>> = {
  'POST /api/checkout': (r, env, who, b) => checkout(r, env, b, who),
  'POST /api/billing': (r, env, who, b) => billingPage(r, env, b, who),
  'POST /api/connect': (r, env, who) => answerConnect(r, env, who),
  'GET /api/connections': (r, env, who) => connections(r, env, who),
  'POST /api/connections/remove': (r, env, who) => removeConnection(r, env, who),
};

async function route(request: Request, env: Env, ctx: unknown): Promise<Response> {
  const { pathname, origin } = new URL(request.url);

  if (pathname === '/mcp' || pathname === '/mcp/') {
    return handleMcpRequest(request, async (needsAccount) =>
      connectorAccess(request, env, await getBackend(env, origin), needsAccount),
    );
  }

  const oauth = await oauthRoute(request, env, ctx);
  if (oauth) return oauth;

  if (pathname.startsWith('/api/')) {
    const backend = await getBackend(env, origin);
    const key = `${request.method} ${pathname}`;
    if (key === 'GET /api/plans') return sitePlans(env, backend);
    if (key === 'POST /api/stripe') return stripeEvent(request, env, backend);
    const run = ACCOUNT_ROUTES[key];
    if (!run) throw new HttpError(404, 'Not found.');
    if (!backend) throw new HttpError(503, 'Accounts are not set up on this site yet.');
    const token = request.headers.get('Authorization')?.match(/^Bearer\s+(\S+)$/i)?.[1];
    const who = token ? await backend.account(token) : null;
    if (!who) throw new HttpError(401, 'Sign in again to go on.');
    return run(request, env, who, backend);
  }

  // Anything else that reaches the Worker goes to the static app as before.
  return env.ASSETS.fetch(request);
}

export default {
  async fetch(request: Request, env: Env, ctx?: unknown): Promise<Response> {
    try {
      return await route(request, env, ctx);
    } catch (e) {
      if (e instanceof HttpError) return json({ error: e.message }, e.status);
      // The cause goes to the Worker's log, never to the visitor.
      console.error(new URL(request.url).pathname, (e as Error).name, (e as Error).message);
      if (e instanceof BackendError) return json({ error: 'The account server is not answering. Try again in a minute.' }, 503);
      if (e instanceof StripeError) return json({ error: 'The payment page could not be opened. Try again in a minute.' }, 502);
      return json({ error: 'Something went wrong. Try again in a minute.' }, 500);
    }
  },
};
