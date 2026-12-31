/**
 * The plans: names, prices and what each one includes. This is the one place
 * to change them. The app, the Claude connector, the pricing page and the
 * checkout all read it.
 *
 * Changing a price here changes what new subscribers pay (the checkout makes
 * a matching price at the payment provider); people already subscribed keep
 * their old price. Changing `savedJobs` also needs the same number in
 * supabase/migrations/20261231000000_plans.sql, which is where the limit is
 * kept; a test compares the two.
 */

export type PlanId = 'free' | 'estimator' | 'shop';

/** The parts of Cabinetry a plan can include. Design and 3D are always there. */
export type Feature =
  /** Prices anywhere: the Estimate page, the client quote, totals. */
  | 'prices'
  /** The Claude connector. */
  | 'connector'
  /** Cut list, on screen, as CSV and in the connector. */
  | 'cutList'
  /** Sheet layouts and DXF files. */
  | 'sheetLayouts'
  /** The itemised material and hardware list to buy from. */
  | 'materials';

export interface Plan {
  id: PlanId;
  name: string;
  /** US dollars a month. */
  monthly: number;
  who: string;
  features: Feature[];
  /** Jobs that can be saved. Null means no limit. */
  savedJobs: number | null;
  /** What the pricing page lists. */
  includes: string[];
}

/** Cheapest first. */
export const PLANS: Plan[] = [
  {
    id: 'free',
    name: 'Free',
    monthly: 0,
    who: 'For trying out a layout.',
    features: [],
    savedJobs: 1,
    includes: ['Design in 3D and plan view', 'Build your own cabinets in the designer', 'One saved job'],
  },
  {
    id: 'estimator',
    name: 'Estimator',
    monthly: 29,
    who: 'For builders and remodelers who need a price before the cabinet maker quotes.',
    features: ['prices', 'connector'],
    savedJobs: null,
    includes: ['Everything in Free', 'Estimates and client quotes', 'Unlimited saved jobs', 'Lay out and price a run from Claude'],
  },
  {
    id: 'shop',
    name: 'Shop',
    monthly: 79,
    who: 'For cabinet shops that build what they draw.',
    features: ['prices', 'connector', 'cutList', 'sheetLayouts', 'materials'],
    savedJobs: null,
    includes: [
      'Everything in Estimator',
      'Cut lists, on screen and as CSV',
      'Sheet layouts and DXF files for a CNC',
      'Itemised material and hardware list',
    ],
  },
];

export const planById = (id: unknown): Plan => PLANS.find((p) => p.id === id) ?? PLANS[0];
export const planRank = (id: PlanId): number => PLANS.findIndex((p) => p.id === id);
export const planHas = (id: PlanId, f: Feature): boolean => planById(id).features.includes(f);

/** The cheapest plan that includes a feature. */
export const planFor = (f: Feature): Plan => PLANS.find((p) => p.features.includes(f)) ?? PLANS[PLANS.length - 1];

/** Plans count from `startsAt`. Null means they are not switched on. */
export const plansStarted = (startsAt: string | null, now = Date.now()): boolean =>
  startsAt !== null && Date.parse(startsAt) <= now;

/** What the database answers for one account (cabinetry.plan_status). */
export interface PlanStatus {
  plan: PlanId;
  starts_at: string | null;
  given_until: string | null;
  paid: { plan: PlanId; status: string; current_period_end: string | null; cancel_at_period_end: boolean } | null;
}
