'use client'

import { useEffect, useState } from 'react'
import { motion } from 'framer-motion'
import { fadeInAdmin as fadeIn } from '@/lib/animations'
import { TIER_LABELS, type Tier } from '@/lib/stripe/catalog'
import {
  money,
  moneyRound,
  percent,
  RECENTLY_TRAINED_DAYS,
  type RevenueSummary,
  type PeopleSummary,
  type FunnelStep,
  type MonthRow,
  type TierRow,
  type Drift,
} from '@/lib/growth'

/**
 * Growth.
 *
 * WHAT THIS PAGE IS FOR. The dashboard has carried a "Revenue (MTD)" tile
 * since launch. It reads `amount_paid` off paid Stripe invoices — the correct
 * field — and it has shown $0 every month. A zero with nothing next to it
 * reads as a broken tile, so for five months nobody asked why, and the answer
 * was not "a slow month". Every figure here exists to stop a number being
 * unexplainable: nothing is shown without the sentence that says what it
 * means, and three different kinds of "revenue" are kept apart on purpose.
 *
 * None of the numbers are computed here. The rules are in lib/growth.ts and
 * checked in tools/verify-growth.ts; this file renders and nothing else.
 */

interface Payload {
  asOf: string
  stripe: { ok: boolean; error: string | null }
  revenue: RevenueSummary | null
  people: PeopleSummary | null
  tiers: TierRow[] | null
  months: MonthRow[] | null
  churn: Array<{ month: string; rate: number | null }> | null
  drift: Drift[] | null
  funnel: FunnelStep[]
  worstLeak: FunnelStep | null
  engagement: {
    accounts: number
    people: number
    testAccounts: number
    checkInsEver: number
    messagesEver: number
  }
}

const monthName = (ym: string) => {
  const [y, m] = ym.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString('en-US', {
    month: 'short',
    year: '2-digit',
    timeZone: 'UTC',
  })
}

export default function Growth() {
  const [data, setData] = useState<Payload | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    fetch('/api/admin/growth')
      .then(async (r) => {
        if (!r.ok) throw new Error(r.status === 403 ? 'Trainer sign-in required.' : `Request failed (${r.status})`)
        return (await r.json()) as Payload
      })
      .then((d) => {
        if (active) setData(d)
      })
      .catch((e: Error) => {
        if (active) setError(e.message)
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [])

  return (
    <div className="p-6 lg:p-10 max-w-[1100px] mx-auto">
      <div className="mb-10">
        <motion.h1
          initial={{ opacity: 0, y: -10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4 }}
          className="font-display font-extrabold text-3xl md:text-4xl uppercase tracking-tight text-white"
        >
          Growth
        </motion.h1>
        <p className="text-ink-3 font-body text-body mt-2">
          What the business is actually doing, and what each number means.
        </p>
      </div>

      {loading && <p className="text-ink-3 font-body text-body">Reading Stripe and the app&rsquo;s own tables&hellip;</p>}
      {error && (
        <div className="rounded-card bg-state-danger/[0.10] border border-state-danger/30 px-5 py-4">
          <p className="font-display font-bold text-label text-white">Could not load</p>
          <p className="text-ink-2 text-label font-body mt-1">{error}</p>
        </div>
      )}

      {data && (
        <div className="space-y-10">
          <Money data={data} />
          <Funnel data={data} />
          <Tiers data={data} />
          <Movement data={data} />
          <DriftBlock drift={data.drift} />
        </div>
      )}
    </div>
  )
}

/* ── Money ─────────────────────────────────────────────────────────────── */

function Money({ data }: { data: Payload }) {
  /* Stripe unreachable is its own answer and must not read as $0. A missing
     key and a month with no sales are different sentences. */
  if (!data.stripe.ok || !data.revenue || !data.people) {
    return (
      <Section title="Money">
        <div className="rounded-card bg-state-warning/[0.10] border border-state-warning/30 px-5 py-4">
          <p className="font-display font-bold text-label text-white">No money figure, because Stripe could not be asked</p>
          <p className="text-ink-2 text-label font-body mt-1 leading-relaxed">
            {data.stripe.error ?? 'Stripe did not answer.'} This is not the same as earning nothing — the
            page is refusing to print a zero it cannot stand behind.
          </p>
        </div>
      </Section>
    )
  }

  const r = data.revenue
  const p = data.people
  const everything = r.collectedAllTimeCents === 0 && r.invoicesIssued > 0

  return (
    <Section title="Money">
      {/* The headline is what arrived, not what was billed. */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <Tile
          label="Collected, all time"
          value={money(r.collectedAllTimeCents)}
          tone={r.collectedAllTimeCents === 0 ? 'danger' : 'plain'}
          note={`across ${r.invoicesIssued} invoice${r.invoicesIssued === 1 ? '' : 's'}`}
        />
        <Tile label="Collected, last 30 days" value={money(r.collectedLast30Cents)} tone={r.collectedLast30Cents === 0 ? 'danger' : 'plain'} />
        <Tile
          label="Billed per month, on paper"
          value={moneyRound(r.billedMonthlyCents)}
          note={`${p.liveSubscriptions} live subscription${p.liveSubscriptions === 1 ? '' : 's'} at list price`}
        />
      </div>

      {everything && (
        <div className="mt-4 rounded-card bg-state-danger/[0.10] border border-state-danger/30 px-5 py-4">
          <p className="font-display font-bold text-label text-white">
            Every invoice ever issued has collected nothing
          </p>
          <p className="text-ink-2 text-label font-body mt-1 leading-relaxed">
            {r.invoicesIssued} invoices, {r.invoicesWorthNothing} of them for an amount that then came to
            zero. The dashboard&rsquo;s &ldquo;Revenue (MTD)&rdquo; tile has been right all along.
          </p>
        </div>
      )}

      {/* Why the two numbers differ. This is the explanation the old tile
          never had, and it is the whole reason for this page. */}
      {r.forgoneMonthlyCents > 0 && (
        <div className="mt-4 rounded-card bg-white/[0.03] border border-white/[0.06] px-5 py-4">
          <p className="font-display font-bold text-label text-white">
            {moneyRound(r.forgoneMonthlyCents)} a month is discounted away
          </p>
          <p className="text-ink-2 text-label font-body mt-1 leading-relaxed">
            {r.freeSubscriptions} of {p.liveSubscriptions} live subscriptions bill nothing at all.{' '}
            {r.payingSubscriptions === 0
              ? 'Not one of them bills anything.'
              : `${r.payingSubscriptions} bill something.`}
          </p>
          <ul className="mt-3 space-y-2">
            {r.discounts.map((d) => (
              <li key={d.name} className="flex items-baseline justify-between gap-4">
                <span className="text-ink text-label font-body">
                  {d.name}
                  {d.forever && (
                    <span className="ml-2 text-state-danger font-display font-bold text-caption uppercase tracking-[0.15em]">
                      forever
                    </span>
                  )}
                </span>
                <span className="text-ink-3 text-label font-body shrink-0">
                  {d.count} subscription{d.count === 1 ? '' : 's'} &middot; {moneyRound(d.monthlyCostCents)}/mo
                </span>
              </li>
            ))}
          </ul>
          {r.discounts.some((d) => d.forever) && (
            <p className="text-ink-3 text-caption font-body mt-3 leading-relaxed">
              A coupon with no end date is not a promotion, it is the price. Ending it is a decision about
              real customers&rsquo; bills and belongs in Stripe, not here.
            </p>
          )}
        </div>
      )}

      {/* Somebody's actual money, kept out of the totals on purpose. */}
      {p.doubleBilled.length > 0 && (
        <div className="mt-4 rounded-card bg-state-warning/[0.10] border border-state-warning/30 px-5 py-4">
          <p className="font-display font-bold text-label text-white">
            {p.doubleBilled.length} {p.doubleBilled.length === 1 ? 'person has' : 'people have'} more than one
            live subscription
          </p>
          <ul className="mt-3 space-y-2">
            {p.doubleBilled.map((d) => (
              <li key={d.personKey} className="flex items-baseline justify-between gap-4">
                <span className="text-ink text-label font-body">{d.name ?? d.personKey}</span>
                <span className="text-ink-3 text-label font-body shrink-0">
                  {d.subscriptions}&times; &middot; extra {money(d.extraMonthlyCents)}/mo
                  {d.extraMonthlyCents === 0 && d.extraListMonthlyCents > 0 && (
                    <span className="text-ink-4"> ({moneyRound(d.extraListMonthlyCents)} once discounts end)</span>
                  )}
                </span>
              </li>
            ))}
          </ul>
          <p className="text-ink-3 text-caption font-body mt-3 leading-relaxed">
            Cancelling or refunding a subscription is money, and stays with you in Stripe.
          </p>
        </div>
      )}

      <p className="text-ink-4 text-caption font-body mt-4">
        {p.realPeople} real {p.realPeople === 1 ? 'person' : 'people'} behind {p.liveSubscriptions}{' '}
        subscription{p.liveSubscriptions === 1 ? '' : 's'}
        {p.testAccounts > 0 && `, plus ${p.testAccounts} test account${p.testAccounts === 1 ? '' : 's'} excluded`}.
      </p>
    </Section>
  )
}

/* ── Funnel ────────────────────────────────────────────────────────────── */

function Funnel({ data }: { data: Payload }) {
  const steps = data.funnel
  const top = steps[0]?.count ?? 0
  const e = data.engagement

  return (
    <Section title="From signing up to training">
      <div className="space-y-3">
        {steps.map((s) => {
          const width = top === 0 ? 0 : Math.max(2, (s.count / top) * 100)
          const worst = data.worstLeak?.label === s.label
          return (
            <div key={s.label}>
              <div className="flex items-baseline justify-between gap-4">
                <span className="text-ink text-label font-body">{s.label}</span>
                <span className="text-ink-3 text-label font-body shrink-0">
                  {s.count} &middot; {percent(s.share)}
                  {s.lost > 0 && (
                    <span className={worst ? 'text-state-danger' : 'text-ink-4'}> &minus;{s.lost}</span>
                  )}
                </span>
              </div>
              <div className="mt-1.5 h-2 rounded-full bg-white/[0.06] overflow-hidden">
                <div
                  className={`h-full rounded-full ${worst ? 'bg-state-danger' : 'bg-brand-blueink'}`}
                  style={{ width: `${width}%` }}
                />
              </div>
            </div>
          )
        })}
      </div>

      {data.worstLeak && (
        <p className="text-ink-2 text-label font-body mt-4 leading-relaxed">
          The biggest single drop is at <strong className="text-white">{data.worstLeak.label}</strong> —{' '}
          {data.worstLeak.lost} {data.worstLeak.lost === 1 ? 'person' : 'people'} lost there. Everything
          downstream of it is capped by that number, so it is the only step worth working on first.
        </p>
      )}

      {/* Two counts that say whether coaching is happening at all. Nothing
          else on this page would reveal a zero here. */}
      <div className="grid grid-cols-2 gap-4 mt-5">
        <Tile label="Check-ins ever submitted" value={String(e.checkInsEver)} tone={e.checkInsEver === 0 ? 'danger' : 'plain'} />
        <Tile label="Messages ever sent, both ways" value={String(e.messagesEver)} tone={e.messagesEver < e.people ? 'warning' : 'plain'} />
      </div>
      <p className="text-ink-4 text-caption font-body mt-3">
        &ldquo;Trained in {RECENTLY_TRAINED_DAYS} days&rdquo; counts sessions with a logged set, not sessions
        opened. {e.accounts} accounts, {e.people} distinct people.
      </p>
    </Section>
  )
}

/* ── Tier mix ──────────────────────────────────────────────────────────── */

function Tiers({ data }: { data: Payload }) {
  if (!data.tiers) return null
  const never = data.tiers.filter((t) => t.everSold === 0)

  return (
    <Section title="What people buy">
      <div className="space-y-2">
        {data.tiers.map((t) => (
          <div
            key={t.tier}
            className="flex items-baseline justify-between gap-4 rounded-card bg-white/[0.03] border border-white/[0.06] px-5 py-3"
          >
            <span className="text-ink text-label font-body">
              {TIER_LABELS[t.tier as Tier] ?? t.tier}
            </span>
            <span className="text-ink-3 text-label font-body shrink-0">
              {t.everSold === 0 ? (
                <span className="text-state-warning">never sold</span>
              ) : (
                <>
                  {t.live} live &middot; {t.everSold} ever &middot; {moneyRound(t.monthlyCents)}/mo
                </>
              )}
            </span>
          </div>
        ))}
      </div>
      {never.length > 0 && (
        <p className="text-ink-2 text-label font-body mt-4 leading-relaxed">
          {never.length} of {data.tiers.length} memberships have never been bought once. The rows are listed
          from the catalogue rather than from what sold, so a plan nobody wants still has to show its zero.
        </p>
      )}
    </Section>
  )
}

/* ── Movement ──────────────────────────────────────────────────────────── */

function Movement({ data }: { data: Payload }) {
  if (!data.months || data.months.length === 0) return null
  const rateOf: Record<string, number | null> = {}
  for (const c of data.churn ?? []) rateOf[c.month] = c.rate
  const peak = Math.max(1, ...data.months.map((m) => Math.max(m.started, m.cancelled)))

  return (
    <Section title="Month by month">
      <div className="space-y-2">
        {data.months.map((m) => (
          <div key={m.month} className="flex items-center gap-4">
            <span className="text-ink-3 text-label font-body w-16 shrink-0">{monthName(m.month)}</span>
            <div className="flex-1 flex items-center gap-1">
              <div
                className="h-4 rounded-sm bg-brand-blueink"
                style={{ width: `${(m.started / peak) * 70}%` }}
                title={`${m.started} started`}
              />
              {m.cancelled > 0 && (
                <div
                  className="h-4 rounded-sm bg-state-danger"
                  style={{ width: `${(m.cancelled / peak) * 70}%` }}
                  title={`${m.cancelled} cancelled`}
                />
              )}
            </div>
            <span className="text-ink-4 text-caption font-body w-40 shrink-0 text-right">
              {m.started > 0 && `+${m.started}`}
              {m.cancelled > 0 && ` −${m.cancelled}`}
              {m.started === 0 && m.cancelled === 0 && 'nothing moved'}
              {rateOf[m.month] !== null && rateOf[m.month] !== undefined && m.cancelled > 0 && (
                <span className="text-state-danger"> &middot; {percent(rateOf[m.month]!)} churn</span>
              )}
            </span>
          </div>
        ))}
      </div>
      <p className="text-ink-4 text-caption font-body mt-3">
        Blue is subscriptions started, red cancelled. Quiet months are listed rather than skipped — a gap in
        a list of months reads as missing data.
      </p>
    </Section>
  )
}

/* ── Drift ─────────────────────────────────────────────────────────────── */

function DriftBlock({ drift }: { drift: Drift[] | null }) {
  if (!drift || drift.length === 0) return null
  return (
    <Section title="The app and Stripe disagree">
      <ul className="space-y-2">
        {drift.map((d, i) => (
          <li key={`${d.subscriptionId ?? 'none'}-${i}`} className="rounded-card bg-white/[0.03] border border-white/[0.06] px-5 py-3">
            <p className="text-ink text-label font-body">{d.personName ?? d.subscriptionId ?? 'Unknown'}</p>
            <p className="text-ink-3 text-caption font-body mt-0.5">{d.detail}</p>
          </li>
        ))}
      </ul>
      <p className="text-ink-2 text-label font-body mt-4 leading-relaxed">
        The money on this page comes from Stripe, not from the app&rsquo;s own <code>subscriptions</code>{' '}
        table, because that table is a mirror kept by the webhook and these rows show it has drifted.
      </p>
    </Section>
  )
}

/* ── Small pieces ──────────────────────────────────────────────────────── */

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <motion.section variants={fadeIn} initial="hidden" animate="visible">
      <h2 className="font-display font-bold text-heading uppercase tracking-[0.15em] text-white mb-4">
        {title}
      </h2>
      {children}
    </motion.section>
  )
}

function Tile({
  label,
  value,
  note,
  tone = 'plain',
}: {
  label: string
  value: string
  note?: string
  tone?: 'plain' | 'warning' | 'danger'
}) {
  const ring =
    tone === 'danger'
      ? 'bg-state-danger/[0.08] border-state-danger/30'
      : tone === 'warning'
        ? 'bg-state-warning/[0.08] border-state-warning/30'
        : 'bg-white/[0.03] border-white/[0.06]'
  return (
    <div className={`rounded-card border px-5 py-4 ${ring}`}>
      <p className="text-ink-3 text-caption font-display uppercase tracking-[0.15em]">{label}</p>
      <p className="font-display font-extrabold text-3xl text-white tracking-tight mt-1">{value}</p>
      {note && <p className="text-ink-4 text-caption font-body mt-1">{note}</p>}
    </div>
  )
}
