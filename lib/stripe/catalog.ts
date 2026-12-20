/**
 * The four memberships.
 *
 * `momentum` was added here before it was sold anywhere, on purpose. That is
 * no longer its state: it is in TIERS_ON_SALE and TIERS_SELF_SERVE below, and
 * the homepage links straight to Stripe for it. Whether a LIVE Stripe price
 * exists for it is not knowable from this file; if it does not, the checkout
 * route redirects to `?checkout=unavailable`, which is now shown to the
 * visitor rather than swallowed. Tier is a union, and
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
 * Momentum joined this list on 30 Nov 2026, in the same change that created
 * its Stripe price and put it on the marketing site — in that order, because
 * this repo deploys on push and a plan advertised before its price exists is
 * a checkout that fails in front of a customer.
 *
 * It is still the list to remove a plan from first if one is ever withdrawn.
 * A tier can exist in the product without being for sale; it must never be
 * for sale without existing in Stripe, and verify-memberships enforces that
 * in both directions.
 */
export const TIERS_ON_SALE: Tier[] = ['blueprint', 'momentum', 'accelerator', 'full-experience']

export const TRIAL_DAYS = 7

/**
 * What each membership costs, in dollars, in one place.
 *
 * WHY THIS EXISTS. The Accelerator price was typed out by hand in five files
 * — the public pricing page, the application form, the sales page, the
 * coach's client list and his settings — plus a sixth time, in cents, in
 * scripts/setup-stripe.mjs, which is the one that actually tells Stripe what
 * to charge. Six copies of a number that decides what a customer pays.
 *
 * Changing it meant finding all six, and nothing would have said a word if
 * one had been missed: the site would have advertised a price Stripe did not
 * charge. That is the same shape as the four copies of the plan names and the
 * three separate Tier unions this codebase has already been through, and both
 * of those were found by a bug rather than by reading.
 *
 * The script stays the source of truth for STRIPE, because it is what runs
 * against the live account. verify-memberships asserts that these two agree,
 * so the display and the charge cannot drift apart.
 *
 * `weekly` is null where the plan is monthly-only. Where it is a number it is
 * monthly / 4 ROUNDED UP to whole dollars -- 249/4 is 62.25 and the price is
 * 63, 697/4 is 174.25 and the price is 175 -- and it is the figure Stripe
 * actually charges, which is what makes it the one to state.
 *
 * This comment used to say the weekly price "must equal monthly / 4, because
 * the pricing page derives the weekly figure that way rather than reading one".
 * Both halves were wrong by 19 December 2026. It is not exactly monthly / 4,
 * and components/sections/Pricing.tsx had already been changed to READ this
 * value precisely so it could not quote a weekly figure Stripe does not charge
 * -- that file's own comment says so. A stale comment about money is worth
 * correcting: the next person to trust it would have "fixed" 63 to 62.25 and
 * put the site out of step with the live account.
 */
export const TIER_PRICES: Record<Tier, { monthly: number; weekly: number | null }> = {
  blueprint: { monthly: 19.97, weekly: null },
  // Not on sale, so not in Stripe. The price the economics chose — see
  // lib/coaching-economics.ts for why it is this and not $99.
  momentum: { monthly: 154, weekly: null },
  accelerator: { monthly: 249, weekly: 63 },
  'full-experience': { monthly: 697, weekly: 175 },
}

/**
 * Plans somebody can buy on the spot, without applying first.
 *
 * THE APPLICATION GATE IS THE BIGGEST THING BETWEEN THIS BUSINESS AND A SALE.
 * Blueprint has always been self-serve — click, pay, done — and it has
 * seventeen customers. Accelerator and Full Experience route through /apply,
 * which creates a pending user and waits for the coach to approve them, and
 * between them they have taken nineteen applications and made zero sales. The
 * plan you can buy sold; the plans you have to ask for did not.
 *
 * Momentum joins Blueprint here because the gate has nothing to do for it: it
 * books no calls and commits none of the coach's calendar, so there is
 * nothing to vet and nobody to turn away. Making somebody apply and wait for
 * a $154 plan that needs no scheduling is friction with no purpose behind it.
 *
 * Accelerator and Full Experience stay gated deliberately. They commit real
 * hours — 4.4 and 11.1 a month — and the coach can carry 19 and 7 of them
 * respectively. That is a genuine reason to vet somebody before taking their
 * money; "we have not got round to it" is not.
 */
export const TIERS_SELF_SERVE: Tier[] = ['blueprint', 'momentum']

/**
 * What weekly billing really costs over a year.
 *
 * 52 weekly payments, not 48. The pricing page used to tell a weekly buyer
 * it was "easier on the wallet", which is true of one payment and false of
 * the year: weekly is the DEARER way to pay, by $288 on The Accelerator and
 * $736 on The Full Experience. A smaller number more often is not a
 * discount, and implying it is one is the sort of claim a customer only
 * discovers twelve months later.
 *
 * Returned as exact numbers so the page can state them rather than imply
 * them, and so verify-billing-honesty can do the sum itself.
 */
export function weeklyCostOverAYear(tier: Tier): {
  perWeek: number
  perMonthAverage: number
  yearlyExtraVsMonthly: number
} | null {
  const weekly = TIER_PRICES[tier].weekly
  if (weekly === null) return null
  const yearlyWeekly = weekly * 52
  const yearlyMonthly = TIER_PRICES[tier].monthly * 12
  return {
    perWeek: weekly,
    perMonthAverage: yearlyWeekly / 12,
    yearlyExtraVsMonthly: yearlyWeekly - yearlyMonthly,
  }
}

/** "$249", for anywhere a price is shown as text. */
export function priceLabel(tier: Tier): string {
  const p = TIER_PRICES[tier].monthly
  return `$${Number.isInteger(p) ? p : p.toFixed(2)}`
}
