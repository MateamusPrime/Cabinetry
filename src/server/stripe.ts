/**
 * Taking payments through Stripe, over its REST API with plain fetch.
 *
 * Nothing is set up by hand in the Stripe dashboard except the account, its
 * keys and the webhook: products, prices and the billing page are made from
 * src/plans/plans.ts the first time they are needed. The card is only ever
 * typed on Stripe's own pages.
 *
 * The Stripe account may be shared with another site, so everything here is
 * found by Cabinetry's own product ids and everything else is ignored.
 */
import { PLANS, type Plan, type PlanId } from '../plans/plans';
import { SITE_NAME } from '../site';
import type { SubscriptionRecord } from './backend';

const API = 'https://api.stripe.com/v1';
const VERSION = '2026-12-16.endive';
const APP = 'cabinetry';
const PAID = PLANS.filter((p) => p.monthly > 0);

const productId = (plan: PlanId) => `${APP}_${plan}`;
const lookupKey = (plan: PlanId) => `${APP}_${plan}_monthly`;
const planOfProduct = (id: string): PlanId | null => PAID.find((p) => productId(p.id) === id)?.id ?? null;

export class StripeError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

type Params = { [key: string]: string | number | boolean | undefined | Params | (string | Params)[] };

/** Stripe's form encoding: nested keys in brackets. */
export function encodeForm(params: Params): string {
  const out = new URLSearchParams();
  const add = (key: string, v: Params[string]) => {
    if (v === undefined) return;
    if (Array.isArray(v)) v.forEach((x, i) => add(`${key}[${i}]`, x));
    else if (typeof v === 'object') for (const [k, x] of Object.entries(v)) add(`${key}[${k}]`, x);
    else out.append(key, String(v));
  };
  for (const [k, v] of Object.entries(params)) add(k, v);
  return out.toString();
}

interface Price {
  id: string;
  unit_amount: number | null;
  currency: string;
  recurring: { interval: string; interval_count: number } | null;
}
interface Subscription {
  id: string;
  status: string;
  customer: string | { id: string };
  cancel_at_period_end: boolean;
  cancel_at?: number | null;
  current_period_end?: number;
  metadata: Record<string, string>;
  items: { data: { id: string; current_period_end?: number; price: { product: string | { id: string } } }[] };
}

export function createStripe(secretKey: string) {
  async function call<T>(method: 'GET' | 'POST', path: string, params: Params = {}): Promise<T> {
    const form = encodeForm(params);
    const res = await fetch(`${API}${path}${method === 'GET' && form ? `?${form}` : ''}`, {
      method,
      headers: {
        Authorization: `Bearer ${secretKey}`,
        'Stripe-Version': VERSION,
        ...(method === 'POST' ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}),
      },
      ...(method === 'POST' ? { body: form } : {}),
      signal: AbortSignal.timeout(15_000),
    });
    const body = (await res.json().catch(() => null)) as (T & { error?: { message?: string } }) | null;
    if (!res.ok || !body) throw new StripeError(body?.error?.message ?? `Stripe answered ${res.status}`, res.status);
    return body;
  }

  /** The Stripe price that charges exactly what plans.ts says, made if missing. */
  async function ensurePrice(plan: Plan): Promise<string> {
    const cents = Math.round(plan.monthly * 100);
    const found = await call<{ data: Price[] }>('GET', '/prices', { lookup_keys: [lookupKey(plan.id)], active: true });
    const match = found.data.find(
      (p) => p.unit_amount === cents && p.currency === 'usd' && p.recurring?.interval === 'month' && p.recurring.interval_count === 1,
    );
    if (match) return match.id;
    try {
      await call('GET', `/products/${productId(plan.id)}`);
    } catch (e) {
      if (!(e instanceof StripeError) || e.status !== 404) throw e;
      await call('POST', '/products', { id: productId(plan.id), name: `${SITE_NAME} ${plan.name}`, metadata: { app: APP } });
    }
    // The lookup key moves to the new price; subscribers on the old one keep it.
    const made = await call<Price>('POST', '/prices', {
      product: productId(plan.id),
      unit_amount: cents,
      currency: 'usd',
      recurring: { interval: 'month' },
      lookup_key: lookupKey(plan.id),
      transfer_lookup_key: true,
    });
    return made.id;
  }

  /** Stripe's billing page set up for Cabinetry: card, invoices, cancel, and switching between the paid plans. */
  async function ensurePortal(prices: Record<string, string>): Promise<string> {
    const want = PAID.map((p) => prices[p.id]).join(',');
    const list = await call<{ data: { id: string; metadata: Record<string, string> }[] }>('GET', '/billing_portal/configurations', {
      active: true,
      limit: 100,
    });
    const ours = list.data.find((c) => c.metadata?.app === APP);
    if (ours?.metadata.prices === want) return ours.id;
    const made = await call<{ id: string }>('POST', `/billing_portal/configurations${ours ? `/${ours.id}` : ''}`, {
      metadata: { app: APP, prices: want },
      features: {
        invoice_history: { enabled: true },
        payment_method_update: { enabled: true },
        subscription_cancel: { enabled: true, mode: 'at_period_end' },
        subscription_update: {
          enabled: true,
          default_allowed_updates: ['price'],
          proration_behavior: 'always_invoice',
          products: PAID.map((p) => ({ product: productId(p.id), prices: [prices[p.id]] })),
        },
      },
    });
    return made.id;
  }

  const allPrices = async () =>
    Object.fromEntries(await Promise.all(PAID.map(async (p) => [p.id, await ensurePrice(p)] as const))) as Record<string, string>;

  const subscription = (id: string) => call<Subscription>('GET', `/subscriptions/${encodeURIComponent(id)}`);

  return {
    /** A page on Stripe where the person sees the price again and pays. */
    async checkout(o: { plan: Plan; userId: string; email: string; customerId: string | null; origin: string }): Promise<string> {
      const s = await call<{ url: string }>('POST', '/checkout/sessions', {
        mode: 'subscription',
        line_items: [{ price: await ensurePrice(o.plan), quantity: 1 }],
        client_reference_id: o.userId,
        ...(o.customerId ? { customer: o.customerId } : { customer_email: o.email || undefined }),
        allow_promotion_codes: true,
        metadata: { app: APP },
        subscription_data: { metadata: { app: APP, user_id: o.userId } },
        success_url: `${o.origin}/pricing?checkout=done`,
        cancel_url: `${o.origin}/pricing`,
      });
      return s.url;
    },

    /** A page on Stripe that shows what switching costs and asks them to confirm. */
    async switchPlan(o: { plan: Plan; subscriptionId: string; origin: string }): Promise<string> {
      const [prices, sub] = await Promise.all([allPrices(), subscription(o.subscriptionId)]);
      const s = await call<{ url: string }>('POST', '/billing_portal/sessions', {
        customer: typeof sub.customer === 'string' ? sub.customer : sub.customer.id,
        configuration: await ensurePortal(prices),
        return_url: `${o.origin}/pricing`,
        flow_data: {
          type: 'subscription_update_confirm',
          after_completion: { type: 'redirect', redirect: { return_url: `${o.origin}/pricing?checkout=done` } },
          subscription_update_confirm: {
            subscription: sub.id,
            items: [{ id: sub.items.data[0].id, quantity: 1, price: prices[o.plan.id] }],
          },
        },
      });
      return s.url;
    },

    /** Stripe's page for the card, invoices and cancelling. */
    async billing(o: { customerId: string; origin: string }): Promise<string> {
      const s = await call<{ url: string }>('POST', '/billing_portal/sessions', {
        customer: o.customerId,
        configuration: await ensurePortal(await allPrices()),
        return_url: `${o.origin}/pricing`,
      });
      return s.url;
    },

    /** A subscription as it stands now, or null when it isn't one of Cabinetry's. */
    async read(id: string): Promise<SubscriptionRecord | null> {
      const seenAt = new Date().toISOString();
      const sub = await subscription(id);
      const item = sub.items.data[0];
      const product = item && (typeof item.price.product === 'string' ? item.price.product : item.price.product.id);
      const plan = product ? planOfProduct(product) : null;
      const userId = sub.metadata.user_id;
      if (!plan || !userId) return null;
      const end = item.current_period_end ?? sub.current_period_end;
      return {
        id: sub.id,
        userId,
        customerId: typeof sub.customer === 'string' ? sub.customer : sub.customer.id,
        plan,
        status: sub.status,
        periodEnd: end ? new Date(end * 1000).toISOString() : null,
        cancelAtPeriodEnd: sub.cancel_at_period_end || !!sub.cancel_at,
        seenAt,
      };
    },
  };
}

const enc = new TextEncoder();

/** Seconds a signed event stays good, the same as Stripe's own libraries. */
export const SIGNATURE_TOLERANCE_S = 300;

/** True when the body really came from Stripe: https://docs.stripe.com/webhooks#verify-manually */
export async function verifySignature(body: string, header: string | null, secret: string, now = Date.now()): Promise<boolean> {
  const parts = (header ?? '').split(',').map((p) => p.trim().split('='));
  const t = parts.find(([k]) => k === 't')?.[1];
  if (!t || !/^\d+$/.test(t) || Math.abs(now / 1000 - Number(t)) > SIGNATURE_TOLERANCE_S) return false;
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']);
  for (const [k, v] of parts) {
    if (k !== 'v1' || !/^[0-9a-f]{64}$/.test(v ?? '')) continue;
    const sig = Uint8Array.from(v.match(/../g)!, (h) => parseInt(h, 16));
    // verify() compares in constant time.
    if (await crypto.subtle.verify('HMAC', key, sig, enc.encode(`${t}.${body}`))) return true;
  }
  return false;
}
