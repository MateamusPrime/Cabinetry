/**
 * What the Worker needs from Cabinetry's database and sign-in service, over
 * plain fetch.
 *
 * The addresses and the public key come from dist/server-config.json, which
 * the build writes from the same VITE_ settings the app is built with, so
 * there is nothing to set twice. The one secret is CABINETRY_SERVER_KEY, a key
 * for the database role cabinetry_server: it can read an account's plan and
 * record a payment, and nothing else (supabase/migrations, plans).
 */
import { plansStarted, planById, type PlanId, type PlanStatus } from '../plans/plans';

export interface Env {
  ASSETS: { fetch: (request: Request) => Promise<Response> };
  /** Where connector sign-ins are kept. */
  OAUTH_KV?: unknown;
  CABINETRY_SERVER_KEY?: string;
  STRIPE_SECRET_KEY?: string;
  STRIPE_WEBHOOK_SECRET?: string;
}

export interface ServerConfig {
  url: string;
  anonKey: string;
  authUrl: string;
  separateAuth: boolean;
}

export const SERVER_CONFIG_FILE = 'server-config.json';

export interface Account {
  id: string;
  email: string;
}

export interface Backend {
  /** The account behind a sign-in token, or null when it isn't good. */
  account(token: string): Promise<Account | null>;
  planStatus(userId: string): Promise<PlanStatus>;
  startsAt(): Promise<string | null>;
  billingAccount(userId: string): Promise<{ customer_id: string | null; subscription_id: string | null }>;
  recordSubscription(s: SubscriptionRecord): Promise<boolean>;
}

export interface SubscriptionRecord {
  id: string;
  userId: string;
  customerId: string;
  plan: PlanId;
  status: string;
  periodEnd: string | null;
  cancelAtPeriodEnd: boolean;
  seenAt: string;
}

/** The server couldn't be asked, as opposed to it saying no. */
export class BackendError extends Error {}

const TIMEOUT_MS = 8000;

async function readConfig(env: Env, origin: string): Promise<ServerConfig | null> {
  try {
    const res = await env.ASSETS.fetch(new Request(`${origin}/${SERVER_CONFIG_FILE}`));
    // A build with no sync server has no such file, and the site answers
    // index.html for it, which is not JSON.
    const c = (await res.json()) as Partial<ServerConfig>;
    return c.url && c.anonKey && c.authUrl ? (c as ServerConfig) : null;
  } catch {
    return null;
  }
}

let cachedConfig: Promise<ServerConfig | null> | null = null;

/** Null when this site has no sync server, or its Worker has no key for it. */
export async function getBackend(env: Env, origin: string): Promise<Backend | null> {
  cachedConfig ??= readConfig(env, origin);
  const cfg = await cachedConfig;
  if (!cfg) cachedConfig = null;
  return cfg && env.CABINETRY_SERVER_KEY ? createBackend(cfg, env.CABINETRY_SERVER_KEY) : null;
}

export function createBackend(cfg: ServerConfig, serverKey: string): Backend {
  const ask = async (url: string, init: RequestInit): Promise<Response> => {
    try {
      return await fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
    } catch (e) {
      throw new BackendError(`no answer: ${(e as Error).message}`);
    }
  };

  const rpc = async <T>(name: string, args: Record<string, unknown> = {}): Promise<T> => {
    const res = await ask(`${cfg.url}/rest/v1/rpc/${name}`, {
      method: 'POST',
      headers: {
        apikey: cfg.anonKey,
        Authorization: `Bearer ${serverKey}`,
        'Content-Type': 'application/json',
        'Content-Profile': 'cabinetry',
      },
      body: JSON.stringify(args),
    });
    if (!res.ok) throw new BackendError(`${name} answered ${res.status}`);
    return (await res.json()) as T;
  };

  return {
    account: async (token) => {
      const res = await ask(`${cfg.authUrl}/user`, {
        headers: { Authorization: `Bearer ${token}`, ...(cfg.separateAuth ? {} : { apikey: cfg.anonKey }) },
      });
      if (res.status === 401 || res.status === 403) return null;
      if (!res.ok) throw new BackendError(`sign-in service answered ${res.status}`);
      const u = (await res.json()) as { id?: unknown; email?: unknown };
      return typeof u.id === 'string' ? { id: u.id, email: typeof u.email === 'string' ? u.email : '' } : null;
    },
    planStatus: async (userId) => {
      const s = await rpc<PlanStatus>('plan_status', { p_user: userId });
      return { ...s, plan: planById(s.plan).id };
    },
    startsAt: async () => (await rpc<{ starts_at: string | null }>('plan_rollout')).starts_at,
    billingAccount: (userId) => rpc('billing_account', { p_user: userId }),
    recordSubscription: (s) =>
      rpc<boolean>('record_subscription', {
        p_id: s.id,
        p_user: s.userId,
        p_customer: s.customerId,
        p_plan: s.plan,
        p_status: s.status,
        p_period_end: s.periodEnd,
        p_cancel_at_period_end: s.cancelAtPeriodEnd,
        p_seen_at: s.seenAt,
      }),
  };
}

/** How long the Worker trusts an answer before asking again. */
const KEEP_MS = 60_000;

let rollout: { startsAt: string | null; at: number } | null = null;
const plans = new Map<string, { plan: PlanId; at: number }>();

/**
 * When plans start, asked for at most once a minute. If the database can't be
 * reached the last answer stands, and with no answer at all plans count as
 * off, so an outage never locks a working site.
 */
export async function siteStartsAt(backend: Backend | null, now = Date.now()): Promise<string | null> {
  if (!backend) return null;
  if (rollout && now - rollout.at < KEEP_MS) return rollout.startsAt;
  try {
    rollout = { startsAt: await backend.startsAt(), at: now };
  } catch {
    // Wait a minute before trying again, so an outage doesn't slow every request.
    rollout = { startsAt: rollout?.startsAt ?? null, at: now };
  }
  return rollout.startsAt;
}

export const sitePlansOn = async (backend: Backend | null) => plansStarted(await siteStartsAt(backend));

/** An account's plan for the connector, kept for a minute. */
export async function connectorPlan(backend: Backend, userId: string, now = Date.now()): Promise<PlanId> {
  const kept = plans.get(userId);
  if (kept && now - kept.at < KEEP_MS) return kept.plan;
  const { plan } = await backend.planStatus(userId);
  if (plans.size > 1000) plans.clear();
  plans.set(userId, { plan, at: now });
  return plan;
}

export function resetBackendForTests() {
  cachedConfig = null;
  rollout = null;
  plans.clear();
}
