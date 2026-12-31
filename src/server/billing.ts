/** The /api routes for plans and payments. */
import { PLANS, planById } from '../plans/plans';
import { siteStartsAt, type Account, type Backend, type Env } from './backend';
import { HttpError, json, readJson } from './http';
import { createStripe, verifySignature } from './stripe';

const canTakePayments = (env: Env) => !!env.STRIPE_SECRET_KEY && !!env.STRIPE_WEBHOOK_SECRET;

/** GET /api/plans: when plans start and whether checkout is open. For everyone. */
export async function sitePlans(env: Env, backend: Backend | null): Promise<Response> {
  return json({ starts_at: await siteStartsAt(backend), checkout: !!backend && canTakePayments(env) });
}

function stripeFor(env: Env) {
  if (!canTakePayments(env)) throw new HttpError(503, 'Checkout is not open yet.');
  return createStripe(env.STRIPE_SECRET_KEY!);
}

/** POST /api/checkout {plan}: where to pay, or where to confirm a switch. */
export async function checkout(request: Request, env: Env, backend: Backend, who: Account): Promise<Response> {
  const stripe = stripeFor(env);
  const { plan: id } = await readJson(request);
  const plan = PLANS.find((p) => p.id === id);
  if (!plan || plan.monthly === 0) throw new HttpError(400, 'Pick one of the paid plans.');
  const origin = new URL(request.url).origin;
  const [status, billing] = await Promise.all([backend.planStatus(who.id), backend.billingAccount(who.id)]);
  if (status.paid?.plan === plan.id) throw new HttpError(409, `You are already on the ${plan.name} plan.`);
  // Someone already paying switches that subscription; a second one would
  // charge them twice.
  if (status.paid && billing.subscription_id) {
    return json({ url: await stripe.switchPlan({ plan, subscriptionId: billing.subscription_id, origin }) });
  }
  return json({
    url: await stripe.checkout({ plan, userId: who.id, email: who.email, customerId: billing.customer_id, origin }),
  });
}

/** POST /api/billing: the page for the card, invoices and cancelling. */
export async function billingPage(request: Request, env: Env, backend: Backend, who: Account): Promise<Response> {
  const stripe = stripeFor(env);
  const { customer_id: customerId } = await backend.billingAccount(who.id);
  if (!customerId) throw new HttpError(404, 'There is no payment on this account yet.');
  return json({ url: await stripe.billing({ customerId, origin: new URL(request.url).origin }) });
}

const SUBSCRIPTION_EVENTS = new Set([
  'customer.subscription.created',
  'customer.subscription.updated',
  'customer.subscription.deleted',
  'customer.subscription.paused',
  'customer.subscription.resumed',
]);

/**
 * POST /api/stripe: Stripe saying a subscription changed. The event is only a
 * nudge; what gets recorded is the subscription read back from Stripe, so
 * events arriving twice or out of order do no harm. Any failure answers 500,
 * and Stripe tries again later.
 */
export async function stripeEvent(request: Request, env: Env, backend: Backend | null): Promise<Response> {
  if (!backend || !canTakePayments(env)) throw new HttpError(503, 'Checkout is not set up.');
  const body = await request.text();
  if (!(await verifySignature(body, request.headers.get('Stripe-Signature'), env.STRIPE_WEBHOOK_SECRET!))) {
    throw new HttpError(400, 'Bad signature.');
  }
  const event = JSON.parse(body) as { type: string; data: { object: { id: string; subscription?: string | null } } };
  const object = event.data.object;
  const id = SUBSCRIPTION_EVENTS.has(event.type)
    ? object.id
    : event.type === 'checkout.session.completed' && typeof object.subscription === 'string'
      ? object.subscription
      : null;
  if (!id) return json({ received: true });
  const record = await createStripe(env.STRIPE_SECRET_KEY!).read(id);
  // Another site's subscription on the same Stripe account, or an account
  // that has since been deleted: nothing to record, nothing to retry.
  const recorded = record ? await backend.recordSubscription(record) : false;
  return json({ received: true, recorded, ...(record ? { plan: planById(record.plan).id } : {}) });
}
