import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import worker from '../../worker/index';
import { resetBackendForTests, type Env } from '../backend';
import { encodeForm, SIGNATURE_TOLERANCE_S, verifySignature } from '../stripe';
import { fakeWorld, SITE } from './fakes';

/** Paying for a plan, against a stand-in for Stripe. No real charge is possible here. */

beforeEach(() => resetBackendForTests());
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const post = (env: Env, path: string, body: unknown, user: string | null = 'ed') =>
  worker.fetch(
    new Request(`${SITE}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(user ? { Authorization: `Bearer token-${user}` } : {}) },
      body: JSON.stringify(body),
    }),
    env,
  );
const said = async (r: Response) => ({ status: r.status, ...((await r.json()) as { url?: string; error?: string }) });

const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
async function sign(body: string, secret = 'whsec_x', t = Math.floor(Date.now() / 1000)) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return `t=${t},v1=${hex(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${t}.${body}`)))},v0=ignored`;
}
async function event(env: Env, type: string, object: unknown, signature?: string) {
  const body = JSON.stringify({ type, data: { object } });
  return worker.fetch(
    new Request(`${SITE}/api/stripe`, { method: 'POST', headers: { 'Stripe-Signature': signature ?? (await sign(body)) }, body }),
    env,
  );
}
const sub = (over: Record<string, unknown> = {}) => ({
  id: 'sub_1',
  status: 'active',
  customer: 'cus_1',
  cancel_at_period_end: false,
  metadata: { app: 'cabinetry', user_id: 'ed' },
  items: { data: [{ id: 'si_1', current_period_end: 1800000000, price: { product: 'cabinetry_estimator' } }] },
  ...over,
});

describe('checkout', () => {
  it('is closed until Stripe is connected, and says so', async () => {
    const { env } = fakeWorld();
    expect(await said(await post(env, '/api/checkout', { plan: 'shop' }))).toEqual({ status: 503, error: 'Checkout is not open yet.' });
    const site = await (await worker.fetch(new Request(`${SITE}/api/plans`), env)).json();
    expect(site).toEqual({ starts_at: null, checkout: false });
  });

  it('makes the product and price from the plan, once, and ties the payment to the account', async () => {
    const { env, w } = fakeWorld({ stripe: true });
    expect(await said(await post(env, '/api/checkout', { plan: 'estimator' }))).toEqual({ status: 200, url: 'https://checkout.stripe.example/pay' });
    expect(w.prices).toMatchObject([{ product: 'cabinetry_estimator', unit_amount: 2900, lookup_key: 'cabinetry_estimator_monthly' }]);
    const s = w.stripeCalls.at(-1)!.form;
    expect(s).toMatchObject({
      mode: 'subscription',
      'line_items[0][price]': 'price_1',
      'line_items[0][quantity]': '1',
      'subscription_data[metadata][user_id]': 'ed',
      customer_email: 'ed@example.com',
      success_url: `${SITE}/pricing?checkout=done`,
    });
    await post(env, '/api/checkout', { plan: 'estimator' });
    expect(w.prices).toHaveLength(1);
  });

  it('replaces a price that no longer matches the plan', async () => {
    const { env, w } = fakeWorld({ stripe: true });
    w.products.add('cabinetry_shop');
    w.prices.push({ id: 'price_old', product: 'cabinetry_shop', unit_amount: 4900, lookup_key: 'cabinetry_shop_monthly' });
    await post(env, '/api/checkout', { plan: 'shop' });
    expect(w.prices.at(-1)).toMatchObject({ unit_amount: 7900, lookup_key: 'cabinetry_shop_monthly' });
    expect(w.stripeCalls.at(-1)!.form['line_items[0][price]']).toBe('price_2');
  });

  it('turns away visitors, made-up plans, and paying twice', async () => {
    const { env, w } = fakeWorld({ stripe: true });
    expect((await post(env, '/api/checkout', { plan: 'shop' }, null)).status).toBe(401);
    expect((await post(env, '/api/checkout', { plan: 'free' })).status).toBe(400);
    expect((await post(env, '/api/checkout', { plan: 'gold' })).status).toBe(400);
    w.paid.ed = { plan: 'shop', status: 'active' };
    expect((await post(env, '/api/checkout', { plan: 'shop' })).status).toBe(409);
    expect(w.stripeCalls).toEqual([]);
  });

  it('switches the subscription someone already has instead of starting a second', async () => {
    const { env, w } = fakeWorld({ stripe: true });
    w.paid.ed = { plan: 'estimator', status: 'active' };
    w.billing.ed = { customer_id: 'cus_1', subscription_id: 'sub_1' };
    w.subscriptions.sub_1 = sub();
    expect((await said(await post(env, '/api/checkout', { plan: 'shop' }))).url).toBe('https://billing.stripe.example/p');
    expect(w.stripeCalls.some((c) => c.path === '/checkout/sessions')).toBe(false);
    const shopPrice = w.prices.find((p) => p.product === 'cabinetry_shop')!.id;
    expect(w.stripeCalls.at(-1)!.form).toMatchObject({
      customer: 'cus_1',
      'flow_data[type]': 'subscription_update_confirm',
      'flow_data[subscription_update_confirm][items][0][id]': 'si_1',
      'flow_data[subscription_update_confirm][items][0][price]': shopPrice,
    });
    // The billing page is set up once, then reused.
    await post(env, '/api/billing', {});
    expect(w.portals).toHaveLength(1);
  });

  it('has no billing page for an account that never paid', async () => {
    const { env } = fakeWorld({ stripe: true });
    expect((await post(env, '/api/billing', {})).status).toBe(404);
  });
});

describe('Stripe events', () => {
  it('records the subscription as Stripe has it now', async () => {
    const { env, w } = fakeWorld({ stripe: true });
    w.subscriptions.sub_1 = sub();
    expect((await event(env, 'checkout.session.completed', { id: 'cs_1', subscription: 'sub_1' })).status).toBe(200);
    // The event says active; Stripe says it has been cancelled since.
    w.subscriptions.sub_1 = sub({ status: 'canceled' });
    await event(env, 'customer.subscription.updated', sub());
    expect(w.recorded).toHaveLength(2);
    expect(w.recorded[0]).toMatchObject({
      p_id: 'sub_1', p_user: 'ed', p_customer: 'cus_1', p_plan: 'estimator', p_status: 'active',
      p_period_end: '2027-01-15T08:00:00.000Z', p_cancel_at_period_end: false,
    });
    expect(w.recorded[1].p_status).toBe('canceled');
  });

  it('ignores another site on the same Stripe account', async () => {
    const { env, w } = fakeWorld({ stripe: true });
    w.subscriptions.sub_9 = sub({ id: 'sub_9', items: { data: [{ id: 'si', price: { product: 'prod_cards' } }] } });
    expect((await event(env, 'customer.subscription.created', { id: 'sub_9' })).status).toBe(200);
    expect((await event(env, 'invoice.paid', { id: 'in_1' })).status).toBe(200);
    expect(w.recorded).toEqual([]);
  });

  it('refuses anything Stripe did not sign, or signed long ago', async () => {
    const { env, w } = fakeWorld({ stripe: true });
    w.subscriptions.sub_1 = sub();
    const body = JSON.stringify({ type: 'customer.subscription.created', data: { object: sub() } });
    const old = Math.floor(Date.now() / 1000) - SIGNATURE_TOLERANCE_S - 5;
    for (const s of ['', 't=1', await sign(body, 'whsec_other'), await sign(body, 'whsec_x', old), await sign(`${body} `)]) {
      expect((await event(env, 'customer.subscription.created', sub(), s || 'x')).status).toBe(400);
    }
    expect(w.recorded).toEqual([]);
    expect(await verifySignature(body, await sign(body), 'whsec_x')).toBe(true);
  });

  it('asks Stripe to try again when the database is down', async () => {
    const { env, w } = fakeWorld({ stripe: true });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    w.subscriptions.sub_1 = sub();
    w.dbDown = true;
    expect((await event(env, 'customer.subscription.created', sub())).status).toBe(503);
  });
});

it('encodes nested values the way Stripe reads them', () => {
  expect(decodeURIComponent(encodeForm({ a: 1, b: { c: true, d: undefined }, e: [{ f: 'x y' }], g: ['p'] }))).toBe('a=1&b[c]=true&e[0][f]=x+y&g[0]=p');
});
