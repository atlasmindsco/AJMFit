import { NextResponse } from 'next/server'
import type Stripe from 'stripe'
import { createClient } from '@/lib/supabase/server'
import { isTrainer, roleOf } from '@/lib/api-auth'
import { createAdminClient } from '@/lib/supabase/admin'
import { stripe, stripeConfigured } from '@/lib/stripe/server'
import { TIER_ORDER, type Tier } from '@/lib/stripe/catalog'
import {
  monthlyCents,
  revenueSummary,
  peopleSummary,
  funnel,
  worstLeak,
  byMonth,
  churnRate,
  tierMix,
  mirrorDrift,
  type SubFact,
  type InvoiceFact,
  type ClientFact,
  type MirrorRow,
} from '@/lib/growth'

export const runtime = 'nodejs'
/* Money, read live. A cached growth dashboard is a dashboard that tells you
   last week's problem. */
export const dynamic = 'force-dynamic'

/**
 * Everything the growth dashboard shows, gathered once.
 *
 * TWO SOURCES, AND THE MONEY ONE WINS. Behaviour — who trained, who has a
 * program — comes from Supabase, which is where it happens. Money comes from
 * Stripe, because the local `subscriptions` table is a mirror kept by the
 * webhook and it has drifted: at last count 19 local rows against Stripe's 18,
 * including one row for a plan Stripe has never heard of. `mirrorDrift` names
 * the disagreements rather than quietly picking a side.
 *
 * WHEN STRIPE CANNOT BE ASKED, IT SAYS SO. `/api/admin/stats` wraps its Stripe
 * call in a bare try/catch and leaves revenue at 0, so a missing key and a
 * month with no sales render identically — and `STRIPE_SECRET_KEY` is in fact
 * empty in local development right now. "I could not ask" and "the answer is
 * nothing" are different sentences and this route refuses to merge them.
 */
export async function GET() {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  const role = roleOf(user)
  if (!isTrainer(user, role)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  const asOf = new Date().toISOString()

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const db = createAdminClient() as any

  /* ── Behaviour, from the app's own tables ───────────────────────────── */

  const [usersRes, assignRes, subsRes, checkInsRes, messagesRes] = await Promise.all([
    db.from('users').select('id, name, email, status, created_at, stripe_customer_id'),
    db.from('program_assignments').select('user_id').is('ended_at', null),
    db.from('subscriptions').select('user_id, stripe_subscription_id, status, tier'),
    db.from('check_ins').select('id', { count: 'exact', head: true }),
    db.from('messages').select('id', { count: 'exact', head: true }),
  ])

  type UserRow = {
    id: string
    name: string | null
    email: string | null
    status: string
    created_at: string
    stripe_customer_id: string | null
  }
  const users = (usersRes.data ?? []) as UserRow[]

  const withProgram: Record<string, true> = {}
  for (const a of (assignRes.data ?? []) as Array<{ user_id: string }>) withProgram[a.user_id] = true

  /* Workouts that were actually logged against, not merely opened. An
     abandoned session is not a first workout, and counting it as one is how
     the funnel would quietly flatter itself.
     Paged, because PostgREST caps a response at 1000 rows and workout_sets is
     already past that. */
  const loggedWorkoutIds = new Set<string>()
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db
      .from('workout_sets')
      .select('workout_id')
      .range(from, from + 999)
    const rows = (data ?? []) as Array<{ workout_id: string }>
    for (const r of rows) loggedWorkoutIds.add(r.workout_id)
    if (error || rows.length < 1000) break
  }

  const lastWorkout: Record<string, string> = {}
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db
      .from('workouts')
      .select('id, user_id, date, started_at')
      .not('ended_at', 'is', null)
      .range(from, from + 999)
    const rows = (data ?? []) as Array<{
      id: string
      user_id: string
      date: string | null
      started_at: string
    }>
    for (const w of rows) {
      if (!loggedWorkoutIds.has(w.id)) continue
      const d = w.date || w.started_at.slice(0, 10)
      if (!lastWorkout[w.user_id] || d > lastWorkout[w.user_id]) lastWorkout[w.user_id] = d
    }
    if (error || rows.length < 1000) break
  }

  /**
   * A seeded or internal account.
   *
   * By email domain, not by name. `Demo` and `Test User` are the two today,
   * and both are on @ajmfit.test — a domain that cannot receive mail and so
   * cannot belong to a customer. Matching on names would break the moment
   * somebody real is called Demo, and would miss the next seeded account.
   */
  const TEST_DOMAINS = ['ajmfit.test', 'example.com']
  const isTest = (email: string | null) => {
    const domain = (email ?? '').split('@')[1]?.toLowerCase() ?? ''
    return TEST_DOMAINS.indexOf(domain) !== -1
  }

  /* One person, not one row. Ruth has two user rows and three subscriptions;
     counting rows reports her as three customers and one of the biggest
     numbers on the page would be a duplicate. */
  const personKeyOf = (u: UserRow) => (u.email ?? u.id).trim().toLowerCase()

  const clients: ClientFact[] = []
  const seenPerson: Record<string, number> = {}
  for (const u of users) {
    const key = personKeyOf(u)
    const at = seenPerson[key]
    const fact: ClientFact = {
      personKey: key,
      name: u.name,
      isTestAccount: isTest(u.email),
      hasProgram: Boolean(withProgram[u.id]),
      everLoggedSet: Boolean(lastWorkout[u.id]),
      lastWorkoutDate: lastWorkout[u.id] ?? null,
    }
    if (at === undefined) {
      seenPerson[key] = clients.length
      clients.push(fact)
    } else {
      /* Same person twice. Keep the better row: whichever account they
         actually used is the true answer to "did they ever train". */
      const prev = clients[at]
      clients[at] = {
        ...prev,
        hasProgram: prev.hasProgram || fact.hasProgram,
        everLoggedSet: prev.everLoggedSet || fact.everLoggedSet,
        lastWorkoutDate:
          !prev.lastWorkoutDate || (fact.lastWorkoutDate && fact.lastWorkoutDate > prev.lastWorkoutDate)
            ? fact.lastWorkoutDate
            : prev.lastWorkoutDate,
      }
    }
  }

  const steps = funnel(clients, asOf)

  /* ── Money, from Stripe ─────────────────────────────────────────────── */

  const userByCustomer: Record<string, UserRow> = {}
  for (const u of users) if (u.stripe_customer_id) userByCustomer[u.stripe_customer_id] = u

  const mirror: MirrorRow[] = ((subsRes.data ?? []) as Array<{
    user_id: string
    stripe_subscription_id: string | null
    status: string | null
    tier: string | null
  }>).map((r) => ({
    stripeSubscriptionId: r.stripe_subscription_id,
    status: r.status,
    tier: r.tier,
    personName: users.filter((u) => u.id === r.user_id)[0]?.name ?? null,
  }))

  let stripeOk = true
  let stripeError: string | null = null
  let subFacts: SubFact[] = []
  let invoiceFacts: InvoiceFact[] = []

  if (!stripeConfigured()) {
    stripeOk = false
    stripeError = 'STRIPE_SECRET_KEY is not set in this environment, so no money figure can be read.'
  } else {
    try {
      const subs: Stripe.Subscription[] = []
      for await (const s of stripe.subscriptions.list({
        status: 'all',
        limit: 100,
        /* Four segments deep, which is the limit: the coupon is what says
           100% off and forever, and without it a discount is just an id. */
        expand: ['data.discounts.source.coupon'],
      })) {
        subs.push(s)
      }

      const invoices: Stripe.Invoice[] = []
      for await (const inv of stripe.invoices.list({ limit: 100 })) {
        invoices.push(inv)
      }

      subFacts = subs.map((s) => {
        const item = s.items.data[0]
        const price = item?.price
        const recurring = price?.recurring
        const list = monthlyCents(
          price?.unit_amount ?? 0,
          recurring?.interval ?? 'month',
          recurring?.interval_count ?? 1,
          item?.quantity ?? 1
        )

        /* The discount is the whole story on this account, so it is read
           rather than assumed. `percent_off` of 100 with duration `forever`
           is not a promotion, it is a price of zero with a coupon's name on
           it, and `forever` is the word that makes it permanent. */
        let discount: SubFact['discount'] = null
        let effective = list
        const applied = (s.discounts ?? []) as Array<string | Stripe.Discount>
        for (const d of applied) {
          /* In SDK 22 the coupon hangs off discount.source, not discount
             itself. scripts/check-revenue-leak.mjs still reads d.coupon and
             so reports 'NONE' for every subscription on this account —
             which is the opposite of the truth. */
          const src = typeof d === 'object' && d ? d.source : null
          const coupon = src && typeof src.coupon === 'object' ? src.coupon : null
          if (!coupon) continue
          const pct = coupon.percent_off ?? null
          const off =
            pct !== null ? Math.round((effective * pct) / 100) : Math.min(effective, coupon.amount_off ?? 0)
          effective = Math.max(0, effective - off)
          discount = {
            name: coupon.name ?? coupon.id,
            percentOff: pct,
            forever: coupon.duration === 'forever',
          }
        }

        const customerId = typeof s.customer === 'string' ? s.customer : s.customer?.id ?? ''
        const u = userByCustomer[customerId]
        const lookup = price?.lookup_key ?? null
        const tier = lookup ? (lookup.split('_')[0] === 'full' ? 'full-experience' : lookup.split('_')[0]) : null

        return {
          id: s.id,
          status: s.status,
          tier,
          listMonthlyCents: list,
          effectiveMonthlyCents: effective,
          discount,
          createdAt: new Date(s.created * 1000).toISOString(),
          canceledAt: s.canceled_at ? new Date(s.canceled_at * 1000).toISOString() : null,
          personKey: u ? personKeyOf(u) : customerId,
          personName: u?.name ?? null,
          isTestAccount: u ? isTest(u.email) : false,
        }
      })

      invoiceFacts = invoices.map((i) => ({
        createdAt: new Date(i.created * 1000).toISOString(),
        subtotalCents: i.subtotal ?? 0,
        paidCents: i.amount_paid ?? 0,
      }))
    } catch (err) {
      stripeOk = false
      stripeError = err instanceof Error ? err.message : 'Stripe could not be reached.'
    }
  }

  const months = byMonth(subFacts, asOf)

  return NextResponse.json({
    asOf,
    stripe: { ok: stripeOk, error: stripeError },
    revenue: stripeOk ? revenueSummary(subFacts, invoiceFacts, asOf) : null,
    people: stripeOk ? peopleSummary(subFacts) : null,
    tiers: stripeOk ? tierMix(subFacts, TIER_ORDER as Tier[]) : null,
    months: stripeOk ? months : null,
    churn: stripeOk ? churnRate(months) : null,
    drift: stripeOk ? mirrorDrift(subFacts, mirror) : null,
    funnel: steps,
    worstLeak: worstLeak(steps),
    engagement: {
      accounts: users.length,
      people: clients.length,
      testAccounts: clients.filter((c) => c.isTestAccount).length,
      checkInsEver: checkInsRes.count ?? 0,
      messagesEver: messagesRes.count ?? 0,
    },
  })
}
