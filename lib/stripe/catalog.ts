/**
 * The four memberships.
 *
 * `momentum` is new and is NOT yet on sale: no live Stripe price, nothing on
 * the marketing site. It exists here first on purpose. Tier is a union, and
 * every map keyed by it is a `Record<Tier, …>`, so adding a member makes the
 * type checker name every place in the product that has to make a decision
 * about it — labels, scheduling, holds, the roster, the coach's client list.
 * That turns "did we remember everywhere?" from a question into a build
 * error, which is the only way a change this wide is safe.
 *
 * It sells consistency rather than coaching: a written weekly check-in and a
 * program somebody else maintains, for people who know what to do and do not
 * do it. See TIER_EXPERIENCE for what it actually promises, and
 * verify-tier-promises for the rule that it may not promise anything the
 * code does not do.
 */
export type Tier = 'blueprint' | 'momentum' | 'accelerator' | 'full-experience'
export type Cycle = 'monthly' | 'weekly'

/** Stripe price lookup_key for a tier + billing cycle (set in scripts/setup-stripe.mjs). */
export function priceLookupKey(tier: Tier, cycle: Cycle): string {
  return `${tier}_${cycle}`
}

export const TIER_LABELS: Record<Tier, string> = {
  blueprint: 'The Blueprint',
  momentum: 'The Momentum',
  accelerator: 'The Accelerator',
  'full-experience': 'The Full Experience',
}

/**
 * The order a client is shown the plans in, cheapest first.
 *
 * Declared once because "what are the plans" was previously answered by
 * whatever order someone happened to type them in, which is fine with three
 * and starts to drift with four.
 */
export const TIER_ORDER: Tier[] = ['blueprint', 'momentum', 'accelerator', 'full-experience']

/**
 * Plans a new customer can actually buy right now.
 *
 * Momentum is deliberately absent: it has no live Stripe price and nothing on
 * the marketing site, so offering it would take money for something that
 * cannot be delivered or billed. Move it here in the same change that creates
 * its price, not before.
 */
export const TIERS_ON_SALE: Tier[] = ['blueprint', 'accelerator', 'full-experience']

export const TRIAL_DAYS = 7
