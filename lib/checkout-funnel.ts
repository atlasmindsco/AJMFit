import { TIER_LABELS, TIER_ORDER, type Tier } from '@/lib/stripe/catalog'

/**
 * What became of the people who clicked a buy button.
 *
 * THE PROBLEM THIS SOLVES. `checkout_attempts` has logged every click since 15
 * Nov 2026 and kept the Stripe session id "so outcomes can be joined later".
 * The only thing that ever did that join is an ops script that retrieves each
 * session from Stripe one at a time, which needs a live secret key. So on 13
 * Dec 2026 the position was: 62 sessions in 30 days, 53 of them not obviously
 * a robot, one new subscription, and 17 clicks on The Momentum which nobody
 * has ever bought — and no way to say whether that was seventeen changes of
 * mind or a checkout that does not work.
 *
 * WHY A ROW CAN BE JUDGED WITHOUT ASKING STRIPE ANYTHING.
 *
 * `outcome` holds only what Stripe actually told us: 'paid' when
 * checkout.session.completed arrived, 'expired' when checkout.session.expired
 * did, 'open' when neither has. Writing anything else into it would be
 * inventing data, so it stays 'open'.
 *
 * But 'open' is not one thing. A session created ten minutes ago is somebody
 * standing at the card form. A session created in November is somebody who
 * left, whatever the column says — Stripe expires an unpaid Checkout Session
 * about 24 hours after it is created, and the row is only still 'open'
 * because nothing was listening for the event that says so.
 *
 * So the stored column stays literal and the judgement happens here, at read
 * time, from the clock. The funnel is therefore correct from the first day,
 * with no backfill, no Stripe key, and nothing for the coach to configure.
 * When the expired event does start arriving the answer does not change; it
 * just stops depending on the clock.
 */

/** Exactly what Stripe has told us about a session, and nothing more. */
export type CheckoutOutcome = 'open' | 'paid' | 'expired'

/**
 * When the webhook started writing outcomes down.
 *
 * EVERY ROW OLDER THAN THIS IS UNKNOWABLE FROM THE DATABASE ALONE, including
 * the ones that paid, because nothing was recording either answer. Those 62
 * rows are not 62 abandonments; they are 62 clicks whose outcome the product
 * failed to capture, and the difference matters more than the number does.
 *
 * tools/ops/outcome-report.mjs already says this better than this comment can:
 * "A zero is a fact about a client; an uncollected outcome is a fact about the
 * app." Counting the back catalogue as losses would turn a gap in our
 * instrumentation into a damning statistic about Anthony's checkout, which is
 * exactly the kind of invented conclusion the brief forbids.
 *
 * They can still be resolved, from Stripe, by whoever holds the secret key:
 * tools/ops/reconcile-checkout-outcomes.mjs does it. Until then they are
 * counted and labelled, never judged.
 */
export const OUTCOMES_RECORDED_FROM = '2026-12-13T00:00:00.000Z'

/**
 * How long Stripe keeps an unpaid Checkout Session alive. Their default, and
 * this code does not set `expires_at`, so it is the real one.
 *
 * A margin is deliberately NOT added. An hour either way changes nothing about
 * whether somebody who clicked yesterday is coming back, and a fudge factor
 * invites an argument about its size that the number does not deserve.
 */
export const SESSION_LIFETIME_MS = 24 * 60 * 60 * 1000

export interface CheckoutAttemptRow {
  created_at: string
  flow: string
  looks_like_bot: boolean
  outcome: CheckoutOutcome
}

/**
 * What a row means to a human reading the dashboard.
 *
 *   paid       they bought it
 *   gone       they did not, and are not coming back to this session
 *   in_flight  too early to say — the session could still be paid
 *   unknown    the click predates any outcome being recorded at all
 */
export type Verdict = 'paid' | 'gone' | 'in_flight' | 'unknown'

export function verdict(row: CheckoutAttemptRow, now: number): Verdict {
  if (row.outcome === 'paid') return 'paid'
  if (row.outcome === 'expired') return 'gone'

  const created = new Date(row.created_at).getTime()

  /* Still 'open', and from before anything wrote outcomes down. Not a loss:
     a sale from this period is equally invisible, and one of these rows
     almost certainly is one — a subscription was created in the same window.
     Saying "gone" here would be reading our own blind spot as the customer's
     decision. */
  if (created < new Date(OUTCOMES_RECORDED_FROM).getTime()) return 'unknown'

  /* Old enough that Stripe will have expired it whether or not we were told,
     so it is gone. Otherwise it is live, and counting it as a loss would
     overstate abandonment by however many people happen to be mid-purchase at
     the moment the page is loaded. */
  return now - created > SESSION_LIFETIME_MS ? 'gone' : 'in_flight'
}

/**
 * The plan somebody was trying to buy.
 *
 * `flow` is written as `${tier}_direct` by the checkout route. Parsed rather
 * than stored separately so the two can never disagree, and returns null for
 * anything unrecognised instead of guessing — a flow name this does not know
 * is a sign the checkout route changed, which is worth seeing rather than
 * quietly filing under Blueprint.
 */
export function tierFromFlow(flow: string): Tier | null {
  const name = flow.endsWith('_direct') ? flow.slice(0, -'_direct'.length) : flow
  return (TIER_ORDER as string[]).indexOf(name) !== -1 ? (name as Tier) : null
}

export interface PlanFunnel {
  tier: Tier | null
  label: string
  people: number
  paid: number
  gone: number
  inFlight: number
  unknown: number
}

export interface FunnelSummary {
  /** Every click, robots included. */
  clicks: number
  /** Clicks the bot filter flagged. Counted, never judged. */
  bots: number
  /** Clicks that looked like a real browser. The denominator that matters. */
  people: number
  paid: number
  gone: number
  inFlight: number
  /**
   * Clicks from before outcomes were recorded. Counted and named, never added
   * to `gone` — see OUTCOMES_RECORDED_FROM.
   */
  unknown: number
  /** One entry per plan anybody tried to buy, most attempts first. */
  byPlan: PlanFunnel[]
}

/**
 * Roll the rows up.
 *
 * Bots are excluded from every figure except `bots` itself. Counting a link
 * previewer as a lost customer is how "92% of checkout abandons" became a
 * number nobody could act on: it was mostly Slack unfurling a URL.
 */
export function summarize(rows: CheckoutAttemptRow[], now: number = Date.now()): FunnelSummary {
  const people = rows.filter((r) => !r.looks_like_bot)
  const plans = new Map<string, PlanFunnel>()

  let paid = 0
  let gone = 0
  let inFlight = 0
  let unknown = 0

  for (const row of people) {
    const v = verdict(row, now)
    if (v === 'paid') paid++
    else if (v === 'gone') gone++
    else if (v === 'in_flight') inFlight++
    else unknown++

    const tier = tierFromFlow(row.flow)
    const key = tier ?? row.flow
    let entry = plans.get(key)
    if (!entry) {
      entry = {
        tier,
        label: tier ? TIER_LABELS[tier] : row.flow,
        people: 0,
        paid: 0,
        gone: 0,
        inFlight: 0,
        unknown: 0,
      }
      plans.set(key, entry)
    }
    entry.people++
    if (v === 'paid') entry.paid++
    else if (v === 'gone') entry.gone++
    else if (v === 'in_flight') entry.inFlight++
    else entry.unknown++
  }

  return {
    clicks: rows.length,
    bots: rows.length - people.length,
    people: people.length,
    paid,
    gone,
    inFlight,
    unknown,
    byPlan: Array.from(plans.values()).sort((a, b) => b.people - a.people),
  }
}

/**
 * The funnel in one sentence, for somebody who will not read a table.
 *
 * Written for the one person who opens this dashboard, who is not technical
 * and has never run an ops script. "53 people clicked Buy and 1 paid" is a
 * thing he can act on; a percentage and a funnel diagram are not.
 *
 * Returns null when there is nothing to say, so the dashboard can leave the
 * card out entirely rather than print a row of zeroes — no clicks in a week is
 * a fact about the marketing, not about the checkout, and this card is not
 * where that belongs.
 */
export function plainSentence(s: FunnelSummary, days: number): string | null {
  if (s.people === 0) return null
  const when = days === 1 ? 'today' : `in the last ${days} days`
  const who = s.people === 1 ? '1 person' : `${s.people} people`

  /* Nothing in this window can be judged, so the sentence must not pretend to
     judge it. This is what the card says for the first day after shipping,
     when every row still predates the recording, and saying "nobody bought"
     there would be a lie told by a true number. */
  const known = s.paid + s.gone + s.inFlight
  if (known === 0) {
    return `${who} clicked Buy ${when}. What happened next was never recorded — from now on it is.`
  }

  /* Counts the judgeable ones, not everybody, so the sentence and the numbers
     under it cannot contradict each other. */
  const subject = known === s.people ? who : known === 1 ? '1 person' : `${known} people`
  const decided = s.paid + s.gone

  /* Everybody in this window is mid-purchase. "Nobody bought" would be true
     and would read as a verdict on people who have not finished yet. */
  if (decided === 0) {
    return `${subject} clicked Buy ${when} and ${known === 1 ? 'is' : 'are'} still deciding.`
  }

  const bought =
    s.paid === 0 ? 'Nobody bought' : s.paid === 1 ? '1 bought' : `${s.paid} bought`
  const tail = s.inFlight > 0 ? `, and ${s.inFlight} still deciding` : ''
  /* Two sentences, not one with two "and"s in it. */
  return `${subject} clicked Buy ${when}. ${bought}${tail}.`
}

/**
 * A plan that people keep trying to buy and nobody ever does.
 *
 * This is the shape of a broken checkout, and it is the one thing on this
 * screen worth interrupting somebody for. It is NOT proof of a fault — a plan
 * can simply be unattractive — so the wording this drives says what was
 * measured and stops there rather than announcing a diagnosis.
 *
 * The threshold is deliberately low. At five finished attempts and no sale,
 * "it might be broken" is already worth ten minutes of checking, and waiting
 * for a statistically comfortable sample means waiting through the exact
 * failure this is meant to catch.
 */
export const SUSPICIOUS_AFTER = 5

export function suspiciousPlans(s: FunnelSummary): PlanFunnel[] {
  return s.byPlan.filter((p) => p.paid === 0 && p.gone >= SUSPICIOUS_AFTER)
}
