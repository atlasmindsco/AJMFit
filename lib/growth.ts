/**
 * What the business is actually doing.
 *
 * WHY THIS EXISTS, AND WHAT IT FOUND
 *
 * The coach's dashboard has shown a "Revenue this month" tile since launch.
 * It reads `amount_paid` off paid Stripe invoices, which is the right field,
 * and it has been showing $0 for five months. Correct, and useless: a zero
 * with no explanation reads as a broken tile, so nobody chased it.
 *
 * Measured against the live Stripe account the day this was written:
 *
 *   17 active subscriptions          $339.49 a month on paper
 *   72 invoices issued, all "paid"   every one of them for $0.00
 *   charges, ever                    none
 *   payment intents, ever            none
 *   balance transactions, ever       none
 *
 * Every subscription carries the promotion code ZEROOUT — coupon "Blueprint
 * Free (zeroout)", 100% off, duration FOREVER, no expiry, no redemption
 * limit, no restrictions, still active. 19 redemptions. It was created on
 * 12 July 2026, the same day as the first subscription, and every signup
 * since has had it, including one five days ago.
 *
 * So the number was never wrong. The thing it was measuring was.
 *
 * THE RULE THIS FILE FOLLOWS
 *
 * A figure is either what arrived in the bank or it is labelled as not that.
 * `billedMonthlyCents` is what the price list says; `realisedMonthlyCents` is
 * what survives the discounts; `collectedAllTimeCents` is what Stripe
 * actually moved. They are three different numbers and this file refuses to
 * average them into one reassuring one.
 *
 * Pure: plain facts in, plain numbers out. No Stripe client, no Supabase, no
 * clock except the `asOf` passed in — so tools/verify-growth.ts can state
 * what these numbers mean for inputs nobody has yet produced.
 */

/* ── Facts, as the API layer can actually produce them ─────────────────── */

/** Statuses Stripe treats as a subscription that is currently supposed to bill. */
export const LIVE_STATUSES = ['active', 'trialing', 'past_due'] as const

export interface SubFact {
  id: string
  /** Stripe's own status string, passed through unchanged. */
  status: string
  /** From the price's lookup_key, so it survives a price being replaced. */
  tier: string | null
  /** List price normalised to one month, before any discount. */
  listMonthlyCents: number
  /** What it bills after discounts. Equal to list when there are none. */
  effectiveMonthlyCents: number
  discount: { name: string; percentOff: number | null; forever: boolean } | null
  /** ISO timestamp. */
  createdAt: string
  canceledAt: string | null
  /**
   * The identity that matters for counting customers: lowercased email.
   *
   * Not the user row id, because one person here has two user rows and three
   * subscriptions, and counting rows would report her as three customers.
   */
  personKey: string
  personName: string | null
  /** A seeded or internal account, not somebody who found the product. */
  isTestAccount: boolean
}

export interface InvoiceFact {
  createdAt: string
  /** Before discounts — what the plan says it costs. */
  subtotalCents: number
  /** What Stripe actually collected. The only number that is money. */
  paidCents: number
}

export interface ClientFact {
  personKey: string
  name: string | null
  isTestAccount: boolean
  hasProgram: boolean
  everLoggedSet: boolean
  /** YYYY-MM-DD, or null if they never trained. */
  lastWorkoutDate: string | null
}

/** One row of the local `subscriptions` table, for the drift check. */
export interface MirrorRow {
  stripeSubscriptionId: string | null
  status: string | null
  tier: string | null
  personName: string | null
}

/* ── Money ─────────────────────────────────────────────────────────────── */

const WEEKS_PER_MONTH = 4.345

/**
 * A recurring price as a monthly figure.
 *
 * Everything here is monthly today, so this is almost dead code — and it is
 * here because the catalogue sells weekly Accelerator and Full Experience
 * plans. The first one of those to sell would otherwise be counted as if it
 * cost its weekly price per month, understating it by more than four times.
 */
export function monthlyCents(
  unitAmountCents: number,
  interval: 'day' | 'week' | 'month' | 'year' | string,
  intervalCount = 1,
  quantity = 1
): number {
  const each = unitAmountCents * quantity
  const per = intervalCount > 0 ? intervalCount : 1
  switch (interval) {
    case 'month':
      return Math.round(each / per)
    case 'year':
      return Math.round(each / (12 * per))
    case 'week':
      return Math.round((each * WEEKS_PER_MONTH) / per)
    case 'day':
      return Math.round((each * 30.44) / per)
    default:
      return Math.round(each / per)
  }
}

export function isLive(sub: SubFact): boolean {
  return (LIVE_STATUSES as readonly string[]).indexOf(sub.status) !== -1
}

export interface RevenueSummary {
  /** What the live subscriptions would bill at list price, per month. */
  billedMonthlyCents: number
  /** What they actually bill after discounts, per month. */
  realisedMonthlyCents: number
  /** The difference. Named "forgone" rather than "lost" — some of it is a choice. */
  forgoneMonthlyCents: number
  collectedAllTimeCents: number
  collectedLast30Cents: number
  invoicesIssued: number
  /** Invoices that charged for something and collected nothing. */
  invoicesWorthNothing: number
  /** Live subscriptions discounted to exactly zero. */
  freeSubscriptions: number
  /** Live subscriptions billing something. */
  payingSubscriptions: number
  /**
   * Every discount in play, loudest first. `forever` is the part that matters:
   * a 100%-off coupon for three months is a launch offer, and the same coupon
   * with duration=forever is a price change nobody wrote down.
   */
  discounts: Array<{ name: string; count: number; forever: boolean; monthlyCostCents: number }>
}

export function revenueSummary(
  subs: SubFact[],
  invoices: InvoiceFact[],
  asOf: string
): RevenueSummary {
  const live = subs.filter(isLive)

  let billed = 0
  let realised = 0
  let free = 0
  const byDiscount: Record<string, { name: string; count: number; forever: boolean; monthlyCostCents: number }> = {}

  for (const s of live) {
    billed += s.listMonthlyCents
    realised += s.effectiveMonthlyCents
    if (s.effectiveMonthlyCents === 0) free++
    if (s.discount) {
      const key = s.discount.name
      const row = (byDiscount[key] ??= {
        name: key,
        count: 0,
        forever: s.discount.forever,
        monthlyCostCents: 0,
      })
      row.count++
      row.monthlyCostCents += s.listMonthlyCents - s.effectiveMonthlyCents
      // One subscription on a forever discount makes the whole group forever:
      // the open-ended one is the fact worth surfacing.
      if (s.discount.forever) row.forever = true
    }
  }

  const cutoff = new Date(new Date(asOf).getTime() - 30 * 86400000).toISOString()
  let allTime = 0
  let last30 = 0
  let worthless = 0
  for (const i of invoices) {
    allTime += i.paidCents
    if (i.createdAt >= cutoff) last30 += i.paidCents
    if (i.subtotalCents > 0 && i.paidCents === 0) worthless++
  }

  const discounts = Object.keys(byDiscount)
    .map((k) => byDiscount[k])
    .sort((a, b) => b.monthlyCostCents - a.monthlyCostCents)

  return {
    billedMonthlyCents: billed,
    realisedMonthlyCents: realised,
    forgoneMonthlyCents: billed - realised,
    collectedAllTimeCents: allTime,
    collectedLast30Cents: last30,
    invoicesIssued: invoices.length,
    invoicesWorthNothing: worthless,
    freeSubscriptions: free,
    payingSubscriptions: live.length - free,
    discounts,
  }
}

/* ── Who is actually a customer ────────────────────────────────────────── */

export interface PeopleSummary {
  liveSubscriptions: number
  /** Distinct people behind those subscriptions. */
  distinctPeople: number
  /** Of those, the ones that are seeded or internal. */
  testAccounts: number
  /** Distinct real people with a live subscription. */
  realPeople: number
  /**
   * People billed more than once.
   *
   * Three people are in this state, one of them three times over since July.
   * It is the first thing on this dashboard that is somebody's actual money,
   * so it is counted separately rather than folded into a total — a sum is
   * exactly how it stayed invisible for five months.
   */
  doubleBilled: Array<{
    personKey: string
    name: string | null
    subscriptions: number
    /** What the extra copies bill per month. Zero while ZEROOUT is on them. */
    extraMonthlyCents: number
    /** What the extra copies WOULD bill at list price. */
    extraListMonthlyCents: number
  }>
}

export function peopleSummary(subs: SubFact[]): PeopleSummary {
  const live = subs.filter(isLive)
  const byPerson: Record<string, SubFact[]> = {}
  for (const s of live) (byPerson[s.personKey] ??= []).push(s)

  const keys = Object.keys(byPerson)
  const testKeys = keys.filter((k) => byPerson[k].every((s) => s.isTestAccount))

  const doubleBilled = keys
    .filter((k) => byPerson[k].length > 1 && testKeys.indexOf(k) === -1)
    .map((k) => {
      const group = byPerson[k]
      // Cheapest copy is the one they meant to buy; the rest are extra.
      const sorted = group.slice().sort((a, b) => a.effectiveMonthlyCents - b.effectiveMonthlyCents)
      const extra = sorted.slice(1)
      return {
        personKey: k,
        name: group[0].personName,
        subscriptions: group.length,
        extraMonthlyCents: extra.reduce((n, s) => n + s.effectiveMonthlyCents, 0),
        extraListMonthlyCents: extra.reduce((n, s) => n + s.listMonthlyCents, 0),
      }
    })
    .sort((a, b) => b.subscriptions - a.subscriptions)

  return {
    liveSubscriptions: live.length,
    distinctPeople: keys.length,
    testAccounts: testKeys.length,
    realPeople: keys.length - testKeys.length,
    doubleBilled,
  }
}

/* ── The funnel ────────────────────────────────────────────────────────── */

export const RECENTLY_TRAINED_DAYS = 14

export interface FunnelStep {
  label: string
  count: number
  /** How many were lost between the previous step and this one. */
  lost: number
  /** Share of the people who started the funnel, 0..1. */
  share: number
}

/**
 * Signed up → given something to do → did it once → still doing it.
 *
 * Deliberately four steps and no more. A funnel with nine stages lets every
 * stage look nearly fine while the whole thing leaks, and the interesting
 * number here is not a conversion rate, it is which single step loses the most
 * people.
 *
 * Test accounts are excluded. A seeded account that trains every day makes
 * the last step look better and is not a customer.
 */
export function funnel(clients: ClientFact[], asOf: string): FunnelStep[] {
  const real = clients.filter((c) => !c.isTestAccount)
  const cutoff = new Date(new Date(asOf).getTime() - RECENTLY_TRAINED_DAYS * 86400000)
    .toISOString()
    .slice(0, 10)

  const joined = real.length
  const withProgram = real.filter((c) => c.hasProgram).length
  const started = real.filter((c) => c.everLoggedSet).length
  const current = real.filter((c) => c.lastWorkoutDate !== null && c.lastWorkoutDate >= cutoff).length

  const raw: Array<[string, number]> = [
    ['Signed up', joined],
    ['Has a program', withProgram],
    ['Logged a first set', started],
    [`Trained in ${RECENTLY_TRAINED_DAYS} days`, current],
  ]

  return raw.map(([label, count], i) => ({
    label,
    count,
    lost: i === 0 ? 0 : raw[i - 1][1] - count,
    share: joined === 0 ? 0 : count / joined,
  }))
}

/** The step that loses the most people, or null when nothing is lost. */
export function worstLeak(steps: FunnelStep[]): FunnelStep | null {
  let worst: FunnelStep | null = null
  for (const s of steps) {
    if (s.lost > 0 && (!worst || s.lost > worst.lost)) worst = s
  }
  return worst
}

/* ── Movement over time ────────────────────────────────────────────────── */

export interface MonthRow {
  /** YYYY-MM. */
  month: string
  started: number
  cancelled: number
  net: number
}

/**
 * Subscriptions started and cancelled per calendar month, oldest first.
 *
 * Months with no movement are still listed. A gap in a list of months reads as
 * missing data, and in a business this size a quiet month is a finding.
 */
export function byMonth(subs: SubFact[], asOf: string): MonthRow[] {
  const rows: Record<string, MonthRow> = {}
  const touch = (m: string) => (rows[m] ??= { month: m, started: 0, cancelled: 0, net: 0 })

  for (const s of subs) {
    touch(s.createdAt.slice(0, 7)).started++
    if (s.canceledAt) touch(s.canceledAt.slice(0, 7)).cancelled++
  }
  if (Object.keys(rows).length === 0) return []

  const months = Object.keys(rows).sort()
  const first = months[0]
  const last = asOf.slice(0, 7) > months[months.length - 1] ? asOf.slice(0, 7) : months[months.length - 1]

  // Fill the gaps.
  const out: MonthRow[] = []
  let [y, m] = first.split('-').map(Number)
  for (let guard = 0; guard < 600; guard++) {
    const key = `${y}-${String(m).padStart(2, '0')}`
    const row = rows[key] ?? { month: key, started: 0, cancelled: 0, net: 0 }
    out.push({ ...row, net: row.started - row.cancelled })
    if (key === last) break
    m++
    if (m > 12) {
      m = 1
      y++
    }
  }
  return out
}

/** Monthly churn as a share of the subscriptions live at the month's start. */
export function churnRate(rows: MonthRow[]): Array<{ month: string; rate: number | null }> {
  let live = 0
  return rows.map((r) => {
    const opening = live
    live += r.started - r.cancelled
    return { month: r.month, rate: opening === 0 ? null : r.cancelled / opening }
  })
}

/* ── Tier mix ──────────────────────────────────────────────────────────── */

export interface TierRow {
  tier: string
  live: number
  everSold: number
  monthlyCents: number
}

/**
 * What people are actually buying, including the plans nobody has.
 *
 * `tiers` is passed in rather than derived from the subscriptions, because the
 * whole point is to show the rows with a zero in them. Deriving the list from
 * what sold would hide the fact that three of the four memberships have never
 * been bought once.
 */
export function tierMix(subs: SubFact[], tiers: string[]): TierRow[] {
  return tiers.map((tier) => {
    const all = subs.filter((s) => s.tier === tier)
    const live = all.filter(isLive)
    return {
      tier,
      live: live.length,
      everSold: all.length,
      monthlyCents: live.reduce((n, s) => n + s.effectiveMonthlyCents, 0),
    }
  })
}

/* ── Is the local mirror telling the truth? ────────────────────────────── */

export type DriftKind = 'missing_in_stripe' | 'missing_locally' | 'status' | 'tier'

export interface Drift {
  kind: DriftKind
  subscriptionId: string | null
  personName: string | null
  detail: string
}

/**
 * Where the local `subscriptions` table disagrees with Stripe.
 *
 * It matters because the table looks authoritative and is not. It is a mirror
 * kept by the webhook, and on the day this was written it had 19 rows against
 * Stripe's 18: one row for an Accelerator trial that Stripe has no record of
 * at all, and one marked active for a subscription Stripe says is cancelled.
 *
 * Two wrong rows out of nineteen is enough to make every figure built on it
 * wrong, which is why the money on this dashboard comes from Stripe and this
 * function exists to say so out loud rather than quietly picking a side.
 */
export function mirrorDrift(stripeSubs: SubFact[], mirror: MirrorRow[]): Drift[] {
  const out: Drift[] = []
  const byId: Record<string, SubFact> = {}
  for (const s of stripeSubs) byId[s.id] = s

  const seen: Record<string, true> = {}
  for (const row of mirror) {
    const id = row.stripeSubscriptionId
    if (!id) {
      out.push({
        kind: 'missing_in_stripe',
        subscriptionId: null,
        personName: row.personName,
        detail: `local row has no Stripe subscription id (${row.tier ?? 'no tier'}, ${row.status ?? 'no status'})`,
      })
      continue
    }
    seen[id] = true
    const s = byId[id]
    if (!s) {
      out.push({
        kind: 'missing_in_stripe',
        subscriptionId: id,
        personName: row.personName,
        detail: `local says ${row.status ?? '?'} ${row.tier ?? ''}`.trim() + ', Stripe has no such subscription',
      })
      continue
    }
    if (row.status && row.status !== s.status) {
      out.push({
        kind: 'status',
        subscriptionId: id,
        personName: row.personName ?? s.personName,
        detail: `local says ${row.status}, Stripe says ${s.status}`,
      })
    }
    if (row.tier && s.tier && row.tier !== s.tier) {
      out.push({
        kind: 'tier',
        subscriptionId: id,
        personName: row.personName ?? s.personName,
        detail: `local says ${row.tier}, Stripe says ${s.tier}`,
      })
    }
  }

  for (const s of stripeSubs) {
    if (!seen[s.id]) {
      out.push({
        kind: 'missing_locally',
        subscriptionId: s.id,
        personName: s.personName,
        detail: `Stripe has a ${s.status} ${s.tier ?? 'subscription'} the app does not know about`,
      })
    }
  }
  return out
}

/* ── Formatting, so every screen says it the same way ──────────────────── */

export function money(cents: number): string {
  const n = cents / 100
  return `$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

/** Whole dollars, for figures where the cents are noise. */
export function moneyRound(cents: number): string {
  return `$${Math.round(cents / 100).toLocaleString('en-US')}`
}

export function percent(share: number): string {
  return `${Math.round(share * 100)}%`
}
