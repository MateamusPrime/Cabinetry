import { useSync } from '../sync/useSync';
import { usePlan } from './usePlan';
import type { PlanId } from './plans';

/** Calls to this site's own Worker (src/worker), signed with the account's sign-in. */

export interface Connection {
  id: string;
  /** Who runs the connected app, for example claude.ai. */
  app: string;
  since: string;
}

async function call<T>(path: string, body?: unknown): Promise<T> {
  const token = await useSync.getState().accessToken();
  if (!token) throw new Error('Sign in first.');
  let res: Response;
  try {
    res = await fetch(path, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  } catch {
    throw new Error('Could not reach the site. Check the connection and try again.');
  }
  const out = (await res.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!res.ok || !out) throw new Error(out?.error ?? 'Something went wrong. Try again in a minute.');
  return out;
}

/** When plans start and whether checkout is open, for signed-out visitors too. */
export async function loadSitePlans(): Promise<void> {
  try {
    const res = await fetch('/api/plans');
    const s = (await res.json()) as { starts_at?: unknown; checkout?: unknown };
    if (!res.ok || (s.starts_at !== null && typeof s.starts_at !== 'string')) return;
    usePlan.getState().setSite({ startsAt: s.starts_at, checkout: s.checkout === true });
  } catch {
    /* what this browser last knew stands */
  }
}

/** Where to send the browser to pay for a plan, or to confirm a switch. */
export const startCheckout = (plan: PlanId) => call<{ url: string }>('/api/checkout', { plan }).then((r) => r.url);
/** Where to change the card, see invoices or cancel. */
export const billingPage = () => call<{ url: string }>('/api/billing', {}).then((r) => r.url);

export const listConnections = () => call<{ connections: Connection[] }>('/api/connections').then((r) => r.connections);
export const disconnect = (id: string) => call<{ ok: true }>('/api/connections/remove', { id });

/** Finish a connector sign-in. Resolves with the address to send the browser to. */
export const answerConnect = (handle: string, allow: boolean) =>
  call<{ redirectTo: string }>('/api/connect', { handle, allow }).then((r) => r.redirectTo);
