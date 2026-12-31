import { vi } from 'vitest';
import type { Env, SubscriptionRecord } from '../backend';
import type { PlanId } from '../../plans/plans';

/** Workers KV, as far as the sign-in library uses it. */
export function fakeKv() {
  const m = new Map<string, { value: string; metadata?: unknown; expiration?: number }>();
  return {
    size: () => m.size,
    get: async (k: string, opts?: { type?: string } | string) => {
      const e = m.get(k);
      if (!e) return null;
      const type = typeof opts === 'string' ? opts : opts?.type;
      return type === 'json' ? JSON.parse(e.value) : e.value;
    },
    getWithMetadata: async (k: string, opts?: { type?: string } | string) => {
      const e = m.get(k);
      const type = typeof opts === 'string' ? opts : opts?.type;
      return { value: e ? (type === 'json' ? JSON.parse(e.value) : e.value) : null, metadata: e?.metadata ?? null };
    },
    put: async (k: string, value: string, o: { metadata?: unknown; expiration?: number } = {}) => {
      m.set(k, { value: String(value), metadata: o.metadata, expiration: o.expiration });
    },
    delete: async (k: string) => {
      m.delete(k);
    },
    list: async ({ prefix = '' }: { prefix?: string } = {}) => ({
      keys: [...m.entries()]
        .filter(([k]) => k.startsWith(prefix))
        .map(([name, e]) => ({ name, metadata: e.metadata, expiration: e.expiration })),
      list_complete: true,
    }),
  };
}

export const SITE = 'https://cabinetry.example';
export const CLAUDE = 'https://claude.example/oauth/client-metadata';
export const CLAUDE_CALLBACK = 'https://claude.example/api/mcp/auth_callback';

const answer = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

/** Everything the Worker talks to: the database, sign-in, Claude's own document, and Stripe. */
export function fakeWorld(o: { startsAt?: string | null; plans?: Record<string, PlanId>; stripe?: boolean } = {}) {
  const w = {
    startsAt: o.startsAt ?? null,
    plans: { ...o.plans } as Record<string, PlanId>,
    dbDown: false,
    recorded: [] as Record<string, unknown>[],
    billing: {} as Record<string, { customer_id: string | null; subscription_id: string | null }>,
    paid: {} as Record<string, { plan: PlanId; status: string }>,
    rpcAuth: [] as string[],
    stripeCalls: [] as { method: string; path: string; form: Record<string, string> }[],
    prices: [] as { id: string; product: string; unit_amount: number; lookup_key: string | null }[],
    products: new Set<string>(),
    portals: [] as { id: string; metadata: Record<string, string> }[],
    subscriptions: {} as Record<string, unknown>,
  };
  const kv = fakeKv();
  const env: Env = {
    ASSETS: {
      fetch: async (r: Request) =>
        new URL(r.url).pathname === '/server-config.json'
          ? answer({ url: 'https://db.example', anonKey: 'anon', authUrl: 'https://db.example/cabinetry-auth/v1', separateAuth: true })
          : new Response('<html><head><title>x</title></head><body></body></html>', { headers: { 'Content-Type': 'text/html' } }),
    },
    OAUTH_KV: kv,
    CABINETRY_SERVER_KEY: 'server-key',
    ...(o.stripe ? { STRIPE_SECRET_KEY: 'sk_test_x', STRIPE_WEBHOOK_SECRET: 'whsec_x' } : {}),
  };

  const stripe = (method: string, url: URL, body: string) => {
    const form = Object.fromEntries(new URLSearchParams(method === 'GET' ? url.search : body));
    const path = url.pathname.replace('/v1', '');
    w.stripeCalls.push({ method, path, form });
    if (method === 'GET' && path === '/prices') {
      const data = w.prices
        .filter((p) => p.lookup_key === form['lookup_keys[0]'])
        .map((p) => ({ ...p, currency: 'usd', recurring: { interval: 'month', interval_count: 1 } }));
      return answer({ data });
    }
    if (method === 'POST' && path === '/prices') {
      for (const p of w.prices) if (p.lookup_key === form.lookup_key) p.lookup_key = null;
      const p = { id: `price_${w.prices.length + 1}`, product: form.product, unit_amount: Number(form.unit_amount), lookup_key: form.lookup_key };
      w.prices.push(p);
      return answer(p);
    }
    if (method === 'GET' && path.startsWith('/products/')) {
      return w.products.has(path.slice(10)) ? answer({ id: path.slice(10) }) : answer({ error: { message: 'No such product' } }, 404);
    }
    if (method === 'POST' && path === '/products') {
      w.products.add(form.id);
      return answer({ id: form.id });
    }
    if (method === 'GET' && path === '/billing_portal/configurations') return answer({ data: w.portals });
    if (method === 'POST' && path.startsWith('/billing_portal/configurations')) {
      const id = path.split('/')[3] ?? `bpc_${w.portals.length + 1}`;
      const metadata = { app: form['metadata[app]'], prices: form['metadata[prices]'] };
      w.portals = [...w.portals.filter((p) => p.id !== id), { id, metadata }];
      return answer({ id });
    }
    if (method === 'POST' && path === '/checkout/sessions') return answer({ url: 'https://checkout.stripe.example/pay' });
    if (method === 'POST' && path === '/billing_portal/sessions') return answer({ url: 'https://billing.stripe.example/p' });
    if (method === 'GET' && path.startsWith('/subscriptions/')) {
      const s = w.subscriptions[path.slice(15)];
      return s ? answer(s) : answer({ error: { message: 'No such subscription' } }, 404);
    }
    return answer({ error: { message: `unexpected ${method} ${path}` } }, 400);
  };

  vi.stubGlobal('fetch', async (input: string | Request | URL, init: RequestInit = {}) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    const headers = new Headers(init.headers);
    if (url.href === CLAUDE) {
      return answer({
        client_id: CLAUDE,
        client_name: 'Claude </script><script>alert(1)</script>',
        redirect_uris: [CLAUDE_CALLBACK],
        token_endpoint_auth_method: 'none',
      });
    }
    if (url.hostname === 'api.stripe.com') return stripe(init.method ?? 'GET', url, String(init.body ?? ''));
    if (url.hostname !== 'db.example') throw new TypeError(`unexpected fetch ${url.href}`);
    if (w.dbDown) throw new TypeError('connection refused');
    if (url.pathname === '/cabinetry-auth/v1/user') {
      const id = headers.get('Authorization')?.match(/^Bearer token-(.+)$/)?.[1];
      return id ? answer({ id, email: `${id}@example.com` }) : answer({ msg: 'invalid JWT' }, 403);
    }
    w.rpcAuth.push(headers.get('Authorization') ?? '');
    const args = JSON.parse(String(init.body)) as Record<string, unknown>;
    const user = args.p_user as string;
    switch (url.pathname) {
      case '/rest/v1/rpc/plan_rollout':
        return answer({ starts_at: w.startsAt });
      case '/rest/v1/rpc/plan_status':
        return answer({ plan: w.plans[user] ?? 'free', starts_at: w.startsAt, given_until: null, paid: w.paid[user] ?? null });
      case '/rest/v1/rpc/billing_account':
        return answer(w.billing[user] ?? { customer_id: null, subscription_id: null });
      case '/rest/v1/rpc/record_subscription':
        w.recorded.push(args);
        return answer(true);
      default:
        return answer({ message: 'no such function' }, 404);
    }
  });
  return { w, env, kv };
}

export type { SubscriptionRecord };
