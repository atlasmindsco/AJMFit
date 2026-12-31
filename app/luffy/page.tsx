'use client'

import type { Tier } from '@/lib/stripe/catalog'
import { motion } from 'framer-motion'
import { useEffect, useState } from 'react'
import {
  blockRank,
  countBlocks,
  needsAttention,
  statusesFrom,
  whatToDo,
  type BlockStatus,
} from '@/lib/block-status'
import { fetchActiveBlocks, fetchEverAssigned, type Assignment } from '@/lib/programs'
import { fetchPainSwaps } from '@/lib/workout'
import { blockProgress } from '@/lib/blocks'
import Link from 'next/link'
import LoadFailed from '@/components/ui/LoadFailed'
import PartlyLoaded from '@/components/ui/PartlyLoaded'
import { partialLoad } from '@/lib/read-rows'
import { fadeInAdmin as fadeIn } from '@/lib/animations'
import { fetchClients, tierLabel, relativeTime, fetchStalledLifts, fetchPendingNutritionProposals, fetchRecentWins, type ClientRow, type RecentWin } from '@/lib/admin'
import type { StalledLift } from '@/lib/coach-signals'
import { TIER_EXPERIENCE, isCoached } from '@/lib/tiers'
import { fetchAllCheckIns, type CheckIn } from '@/lib/check-ins'
import { summarize, plainSentence, suspiciousPlans, type FunnelSummary } from '@/lib/checkout-funnel'
import { fetchUnansweredThreads } from '@/lib/messages'
import { cronHealth, cronWarning } from '@/lib/cron-health'
import { fetchCronRuns, fetchCheckoutAttempts } from '@/lib/admin'
import { clientStatus, STATUS_META, STATUS_ORDER } from '@/lib/client-status'
import { fetchFeedback, type Feedback } from '@/lib/feedback'

interface Stats {
  activeClients: number
  totalClients: number
  pendingApplications: number
  revenueMtdCents: number
}

function getTierColor(tier: string) {
  if (tier.includes('Full')) return 'text-brand-orange'
  if (tier.includes('Accelerator')) return 'text-brand-blueink'
  return 'text-ink-2'
}

export default function AdminDashboard() {
  const [stats, setStats] = useState<Stats | null>(null)
  const [clients, setClients] = useState<ClientRow[]>([])
  const [feedback, setFeedback] = useState<Feedback[]>([])
  const [checkIns, setCheckIns] = useState<CheckIn[]>([])
  const [blocks, setBlocks] = useState<Map<string, Assignment>>(new Map())
  // Who has EVER had a program, so a client between blocks is not accused of
  // having been given nothing.
  const [everAssigned, setEverAssigned] = useState<Set<string>>(new Set())
  // Exercises clients swapped out because something hurt. Collected since the
  // swap feature shipped; never once shown to anyone until now.
  const [painSwaps, setPainSwaps] = useState<Array<{ user_id: string; original_exercise_name: string; created_at: string }>>([])
  const [stalls, setStalls] = useState<Map<string, StalledLift[]>>(new Map())
  /* Derived on the screen from the blocks and clients already loaded, so this
     adds no database read -- see lib/block-status.ts for why that mattered. */
  const [blockStatus, setBlockStatus] = useState<Map<string, BlockStatus>>(new Map())

  /* Worst first -- silence outranks paperwork -- and only the ones that want
     doing. A list that opens with five healthy blocks is a list he scrolls
     past. */
  const blockAttention = Array.from(blockStatus.entries())
    .filter(([, st]) => needsAttention(st))
    .sort((x, y) => blockRank(x[1].verdict) - blockRank(y[1].verdict))
  const blockCounts = countBlocks(Array.from(blockStatus.values()))
  const [proposals, setProposals] = useState<Map<string, { created_at: string }>>(new Map())
  const [wins, setWins] = useState<RecentWin[]>([])
  /** Whether the daily jobs are still running. See lib/cron-health.ts. */
  /**
   * Clients whose last message has no reply, oldest wait first.
   *
   * The ranking read training signals and never this, so Shane's message sat
   * 154 days and Marcus's 105 without surfacing anywhere. Somebody waiting on
   * an answer outranks every training signal there is.
   */
  const [waiting, setWaiting] = useState<Map<string, number>>(new Map())
  const [cronWarn, setCronWarn] = useState<string | null>(null)
  /** Buy-button clicks and what became of them. See lib/checkout-funnel.ts. */
  const [funnel, setFunnel] = useState<FunnelSummary | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadFailed, setLoadFailed] = useState(false)
  /** Parts that did not arrive, named on screen. An empty list is not an all-clear. */
  const [missing, setMissing] = useState<string[]>([])

  useEffect(() => {
    let active = true
    ;(async () => {
      const load = partialLoad()
      const missed = (label: string) => () => {
        if (active) setMissing((m) => [...m, label])
      }
      try {
        const [s, c, f, ci, bl, st, pr, rw, ea, ps] = await Promise.all([
          fetch('/api/admin/stats').then((r) => (r.ok ? r.json() : null)),
          fetchClients(),
          load.part('feedback', fetchFeedback(), []),
          load.part('check-ins', fetchAllCheckIns(), []),
          load.part('training blocks', fetchActiveBlocks(), new Map()),
          load.part('stalled lifts', fetchStalledLifts(), new Map()),
          load.part('nutrition changes', fetchPendingNutritionProposals(), new Map()),
          load.part('recent wins', fetchRecentWins(), []),
          load.part('who has a program', fetchEverAssigned(), new Set<string>()),
          load.part('swaps because of pain', fetchPainSwaps(), []),
        ])
        if (!active) return
        setMissing([...load.missing, ...(s ? [] : ['the totals'])])
        setStats(s)
        /* Both inputs come from the Promise.all above: bl is the open blocks
           the dashboard already reads, and last_workout_at is already on the
           client row. Nothing new is fetched. */
        setBlockStatus(
          statusesFrom(bl as Map<string, { assigned_at: string; block_weeks?: number | null }>, (id) => {
            const row = (c as ClientRow[]).find((x) => x.id === id)
            return row?.last_workout_at ?? null
          }),
        )
        // Second line of defence. The GitHub Action emails on failure; this
        // makes a silent stop visible on the screen the coach already opens,
        // because an email that stops arriving is what nobody notices.
        void fetchUnansweredThreads()
          .then((rows) => {
            if (active) setWaiting(new Map(rows.map((r) => [r.userId, r.waitingDays])))
          })
          .catch(missed('who is waiting on a reply'))
        /* Alongside the cron check rather than in the blocking Promise.all
           above: the dashboard must still render its clients if this one
           read fails, and a funnel card is not worth a blank screen. */
        void fetchCheckoutAttempts(30)
          .then((rows) => {
            if (active) setFunnel(summarize(rows))
          })
          .catch(missed('buy button results'))
        void fetchCronRuns()
          .then((runs) => {
            if (active) setCronWarn(cronWarning(cronHealth(runs, ['digest', 'reminders'])))
          })
          .catch(missed('whether the daily jobs ran'))
        setClients(c)
        setFeedback(f)
        setCheckIns(ci)
        setBlocks(bl)
        setStalls(st)
        setProposals(pr)
        setWins(rw)
        setEverAssigned(ea)
        setPainSwaps(ps)
      } catch (err) {
        console.error('[Admin dashboard] load failed', err)
        if (active) setLoadFailed(true)
      } finally {
        if (active) setLoading(false)
      }
    })()
    return () => {
      active = false
    }
  }, [])

  const dash = (v: number | string | undefined) => (loading || v === undefined ? '—' : v)
  const pending = clients.filter((c) => c.application?.status === 'pending')

  const cards = [
    { label: 'Active Clients', value: dash(stats?.activeClients) },
    { label: 'Pending Applications', value: dash(stats?.pendingApplications) },
    { label: 'Total Clients', value: dash(stats?.totalClients) },
    {
      label: 'Revenue (MTD)',
      value: loading || !stats ? '—' : `$${(stats.revenueMtdCents / 100).toLocaleString()}`,
    },
  ]

  const today = new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })

  if (loadFailed) return <LoadFailed title="Could not load your dashboard" />

  return (
    <div className="p-6 lg:p-10 max-w-[1400px] mx-auto">
      <div className="mb-10">
        <motion.h1 initial={{ opacity: 0, y: -10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.4 }} className="font-display font-extrabold text-3xl md:text-4xl uppercase tracking-tight text-white">
          Dashboard
        </motion.h1>
        <p className="text-ink-3 font-body text-body mt-2">{today}</p>
      </div>

      <PartlyLoaded missing={missing} />

      {cronWarn && (
        <div className="mb-8 rounded-card bg-state-danger/[0.10] border border-state-danger/30 px-5 py-4">
          <p className="font-display font-bold text-label text-white">The daily jobs are not running</p>
          <p className="text-ink-2 text-label font-body mt-1 leading-relaxed">
            {cronWarn}. Nobody is being reminded and you are not getting the digest. Check the Daily
            jobs workflow in GitHub Actions.
          </p>
        </div>
      )}

      {/* Stats */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4 mb-10">
        {cards.map((stat, i) => (
          <motion.div key={stat.label} custom={i} variants={fadeIn} initial="hidden" animate="visible" className="bg-white/[0.03] border border-white/[0.06] rounded-card p-6">
            <p className="text-ink-3 text-caption font-display uppercase tracking-[0.15em]">{stat.label}</p>
            <p className="font-display font-extrabold text-3xl text-white tracking-tight mt-1">{stat.value}</p>
          </motion.div>
        ))}
      </div>

      {/* What happened after somebody clicked Buy.
          Nothing in this product has ever answered that. The clicks have been
          logged since 15 Nov 2026 with the Stripe session id kept so outcomes
          "could be joined later", and the only thing that ever joined them is
          an ops script needing a live secret key -- so in practice nobody
          could look. On 13 Dec 2026 that meant 53 real clicks in 30 days
          against one new subscription, and 17 clicks on The Momentum which
          has never been bought, with no explanation attached to any of it.
          It sits directly under the four headline numbers because it belongs
          beside them: it is the only one that is about money arriving rather
          than money already here. */}
      {funnel && funnel.people > 0 && (
        <motion.div custom={4} variants={fadeIn} initial="hidden" animate="visible" className="mb-10 bg-white/[0.03] border border-white/[0.06] rounded-card p-6">
          <p className="text-ink-3 text-caption font-display uppercase tracking-[0.15em]">Buy Button &middot; last 30 days</p>
          <p className="font-display font-bold text-white text-heading mt-2 leading-snug">
            {plainSentence(funnel, 30)}
          </p>

          {/* Per plan, because the total hides the thing worth seeing. */}
          <div className="mt-5 space-y-2">
            {funnel.byPlan.map((p) => (
              <div key={p.label} className="flex items-baseline justify-between gap-4">
                <span className="text-ink-2 font-body text-label">{p.label}</span>
                <span className="text-ink-3 font-body text-label tabular-nums">
                  {/* A plan whose every click predates the recording gets no
                      score at all. "17 tried · 0 bought" would be a sentence
                      about The Momentum; the truth is a sentence about us. */}
                  {p.paid + p.gone + p.inFlight === 0
                    ? `${p.people} tried \u00b7 not recorded`
                    : `${p.people} tried \u00b7 ${p.paid} bought${p.inFlight > 0 ? ` \u00b7 ${p.inFlight} still deciding` : ''}`}
                </span>
              </div>
            ))}
          </div>

          {/* The shape of a checkout that does not work. Worded as a
              measurement and a suggestion, never as a diagnosis: a plan can be
              unpopular as easily as it can be broken, and telling him it is
              broken when it is merely unwanted would spend his trust on a
              guess. */}
          {suspiciousPlans(funnel).map((p) => (
            <div key={p.label} className="mt-5 rounded-control bg-state-danger/[0.10] border border-state-danger/30 px-4 py-3">
              <p className="font-display font-bold text-label text-white">
                {p.label}: {p.gone} people got as far as the card screen and none of them bought it.
              </p>
              <p className="text-ink-2 text-label font-body mt-1 leading-relaxed">
                That might just mean nobody wants it. It is also what a broken checkout looks like,
                and the only way to tell is to try buying it yourself.
              </p>
            </div>
          ))}

          {/* The back catalogue, named rather than buried. These are the clicks
              from before the webhook recorded anything, and the single most
              useful thing on this card is that he can see how many there are
              and that they are not zeros. */}
          {funnel.unknown > 0 && (
            <p className="text-ink-3 text-caption font-body mt-4 leading-relaxed">
              {funnel.unknown} earlier {funnel.unknown === 1 ? 'click has' : 'clicks have'} no
              result saved, because nothing was writing it down until now. They are counted
              above but not scored, and they are not abandonments &mdash; a sale from back
              then would be just as invisible.
            </p>
          )}

          {/* Said once, plainly, so a number that is still settling is never
              mistaken for a number that is final. */}
          {funnel.bots > 0 && (
            <p className="text-ink-3 text-caption font-body mt-4 leading-relaxed">
              {funnel.bots} more {funnel.bots === 1 ? 'click was' : 'clicks were'} robots
              reading the link, not people. They are left out of the counts above.
            </p>
          )}
        </motion.div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        {/* Clients */}
        {/* WHERE THE TRAINING BLOCKS STAND. Eleven were open and only three
            were running healthily; the other eight had either run past their
            end or gone quiet, and nothing on any screen said so. The two kinds
            of trouble are kept apart on purpose: a client who is training and
            out of programme needs the next block written, and a client who has
            logged nothing needs asking first. One list of "8 overrun" would
            have produced the wrong action for most of them. */}
        {!loading && blockAttention.length > 0 && (
          <motion.div custom={3} variants={fadeIn} initial="hidden" animate="visible" className="xl:col-span-2 p-5 rounded-card bg-state-warning/[0.08] border border-state-warning/30">
            <p className="font-display font-bold text-state-warning text-label uppercase tracking-[0.15em] mb-1">
              Training blocks
            </p>
            <p className="text-ink-2 text-label font-body leading-relaxed mb-3">
              {blockCounts.running} of {blockCounts.total} running to plan.
              {blockCounts.overrunTraining > 0 && (
                <>
                  {' '}
                  <span className="text-white font-semibold">
                    {blockCounts.overrunTraining} need the next block written
                  </span>
                  .
                </>
              )}
              {blockCounts.overrunQuiet + blockCounts.quiet + blockCounts.neverLogged > 0 && (
                <>
                  {' '}
                  <span className="text-white font-semibold">
                    {blockCounts.overrunQuiet + blockCounts.quiet + blockCounts.neverLogged} have
                    logged nothing recently
                  </span>
                  .
                </>
              )}
            </p>

            <ul className="space-y-2">
              {blockAttention.map(([id, st]) => {
                const client = clients.find((x) => x.id === id)
                if (!client) return null
                return (
                  <li key={id} className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <Link
                        href={`/luffy/clients?id=${id}`}
                        className="text-white text-body font-body font-semibold underline underline-offset-2 hover:text-brand-blueink"
                      >
                        {client.name}
                      </Link>
                      <p className="text-ink-3 text-caption font-body leading-relaxed">
                        {st.weeksIn}  {st.weeksIn === 1 ? 'week' : 'weeks'} into a {st.weeks}-week block
                        {st.weeksOver > 0 ? ` — ${st.weeksOver} over` : ''} · {whatToDo(st)}
                      </p>
                    </div>
                    {st.verdict === 'overrun_training' && (
                      <span className="shrink-0 px-2 py-0.5 rounded-control bg-brand-blue/15 text-brand-blueink text-caption font-body">
                        write next
                      </span>
                    )}
                  </li>
                )
              })}
            </ul>

            <p className="text-ink-3 text-caption font-body leading-relaxed mt-3">
              &ldquo;Logged nothing&rdquo; means exactly that — the records are empty, which is not
              the same as not training. Worth asking rather than assuming.
            </p>
          </motion.div>
        )}

        <motion.div custom={4} variants={fadeIn} initial="hidden" animate="visible" className="xl:col-span-2 bg-white/[0.03] border border-white/[0.06] rounded-card overflow-hidden">
          <div className="px-6 py-5 border-b border-white/[0.06] flex items-center justify-between">
            <h2 className="font-display font-bold text-heading uppercase tracking-[0.15em] text-white">Clients</h2>
            <Link href="/luffy/clients" className="text-label text-brand-orange font-body hover:underline">View all →</Link>
          </div>
          <div className="overflow-x-auto">
            {loading ? (
              <div className="p-8 flex justify-center"><div className="w-5 h-5 border-2 border-white/10 border-t-white/40 rounded-full animate-spin" /></div>
            ) : clients.length === 0 ? (
              <p className="p-8 text-ink-4 text-body font-body text-center">No clients yet.</p>
            ) : (
              <table className="w-full">
                <thead>
                  <tr className="text-left text-caption font-display uppercase tracking-[0.2em] text-ink-4 border-b border-white/[0.04]">
                    <th className="px-6 py-3 font-semibold">Name</th>
                    <th className="px-6 py-3 font-semibold">Tier</th>
                    <th className="px-6 py-3 font-semibold">Last Active</th>
                    <th className="px-6 py-3 font-semibold">Needs</th>
                  </tr>
                </thead>
                <tbody>
                  {/* Ranked by what needs the coach first, rather than by
                      signup date. Finding out who was struggling used to mean
                      opening every client in turn. */}
                  {clients
                    .filter((c) => c.status === 'active')
                    .map((client) => {
                      const tier = client.application?.tier
                      const { status, reason } = clientStatus({
                        /* isCoached, not a typed-out list. The list omitted momentum, which
                           sells a weekly written check-in answered within 72 hours -- so a
                           paying Momentum client counted as self-guided here and was skipped
                           wherever coaching is handled. isCoached's own comment predicted
                           exactly this and named this file; the function was written and the
                           typed list was left behind. */
                        coached: isCoached(tier as Tier),
                        lastWorkoutAt: client.last_workout_at,
                        checkIns: checkIns.filter((ci) => ci.user_id === client.id),
                        signedUpAt: client.created_at,
                        stalledLifts: stalls.get(client.id) ?? [],
                        // Hold the coach to what the tier actually sold.
                        responseHours: tier ? TIER_EXPERIENCE[tier].responseHours : null,
                        // Explicit boolean: undefined would mean "do not judge".
                        hasProgram: everAssigned.has(client.id),
                        painSwaps: painSwaps
                          .filter((p) => p.user_id === client.id)
                          .map((p) => ({ exerciseName: p.original_exercise_name, at: p.created_at })),
                        blockEndsInDays: (() => {
                          const b = blocks.get(client.id)
                          return b ? blockProgress(b.assigned_at, b.block_weeks).daysLeft : null
                        })(),
                      })
                      return { client, status, reason }
                    })
                    /* Somebody waiting on a reply goes above everything.
                       A missed workout is a pattern; an unanswered question
                       is a broken promise, and the ranking could not see it
                       at all until now. */
                    .map((r) => ({ ...r, waitingDays: waiting.get(r.client.id) ?? null }))
                    .sort((a, b) => {
                      if ((a.waitingDays ?? -1) !== (b.waitingDays ?? -1)) {
                        return (b.waitingDays ?? -1) - (a.waitingDays ?? -1)
                      }
                      return STATUS_ORDER.indexOf(a.status) - STATUS_ORDER.indexOf(b.status)
                    })
                    /* Three, not ten. The engine finds eleven flaggable
                       clients out of fifteen, and a list of eleven is the
                       client list again rather than a priority list. If a
                       fourth genuinely matters it is here tomorrow. */
                    .slice(0, 3)
                    .map(({ client, status, reason, waitingDays }) => {
                      const tier = tierLabel(client.application?.tier)
                      const meta = STATUS_META[status]
                      return (
                        <tr key={client.id} className="border-b border-white/[0.03] hover:bg-white/[0.02] transition-colors duration-150">
                          <td className="px-6 py-4">
                            <span className="text-white text-body font-body font-medium">{client.name}</span>
                            <span className="block text-ink-4 text-caption font-body">{client.email}</span>
                          </td>
                          <td className="px-6 py-4"><span className={`text-label font-body ${getTierColor(tier)}`}>{tier}</span></td>
                          <td className="px-6 py-4"><span className="text-ink-3 text-label font-body">{relativeTime(client.last_workout_at)}</span></td>
                          <td className="px-6 py-4">
                            <span className="flex items-center gap-2">
                              <span className={`w-2 h-2 rounded-full shrink-0 ${meta.dot}`} />
                              <span>
                                <span className={`block text-label font-display font-bold ${meta.tone}`}>{meta.label}</span>
                                <span className="block text-ink-4 text-caption font-body">
                                  {waitingDays != null
                                    ? `Message waiting ${waitingDays} day${waitingDays === 1 ? '' : 's'}`
                                    : reason}
                                </span>
                                {/* A queued nutrition change rides alongside
                                    rather than competing for the status, which
                                    stays one-per-client. The cron files these
                                    weekly and the only place they showed was a
                                    separate tab. */}
                                {proposals.has(client.id) && (
                                  <span className="inline-block mt-1 px-1.5 py-0.5 rounded bg-brand-orange/15 text-brand-orange text-badge font-display font-bold uppercase tracking-wide">
                                    Nutrition change waiting
                                  </span>
                                )}
                              </span>
                            </span>
                          </td>
                        </tr>
                      )
                    })}
                </tbody>
              </table>
            )}
          </div>
        </motion.div>

        {/* Pending applications */}
        <motion.div custom={5} variants={fadeIn} initial="hidden" animate="visible" className="bg-white/[0.03] border border-white/[0.06] rounded-card">
          <div className="px-6 py-5 border-b border-white/[0.06] flex items-center justify-between">
            <h2 className="font-display font-bold text-heading uppercase tracking-[0.15em] text-white">Pending Applications</h2>
            {pending.length > 0 && (
              <span className="w-5 h-5 rounded-full bg-brand-orangefill flex items-center justify-center text-white text-caption font-display font-bold">{pending.length}</span>
            )}
          </div>
          <div className="p-4 space-y-2">
            {loading ? (
              <p className="px-2 py-3 text-ink-4 text-body font-body">Loading…</p>
            ) : pending.length === 0 ? (
              <p className="px-2 py-3 text-ink-3 text-body font-body">No applications waiting. You&rsquo;re all caught up.</p>
            ) : (
              pending.map((c) => (
                <Link key={c.id} href="/luffy/clients" className="flex items-start gap-3 p-3 rounded-control hover:bg-white/[0.02] transition-colors duration-150">
                  <div className="w-1.5 h-1.5 rounded-full mt-1.5 shrink-0 bg-brand-orange" />
                  <div className="flex-1 min-w-0">
                    <p className="text-ink text-body font-body leading-snug">{c.name}</p>
                    <span className="text-caption font-display uppercase tracking-[0.15em] text-ink-4 mt-1 inline-block">
                      {tierLabel(c.application?.tier)} · review →
                    </span>
                  </div>
                </Link>
              ))
            )}
          </div>
        </motion.div>
      </div>

      {/* Recent wins.
          Replaces the per-PR email, which fired on every record across every
          client and told the coach something good that needed no action. A
          dashboard showing only problems is one you avoid opening. */}
      {wins.length > 0 && (
        <motion.div custom={6} variants={fadeIn} initial="hidden" animate="visible" className="mt-6 bg-white/[0.03] border border-white/[0.06] rounded-card">
          <div className="px-6 py-5 border-b border-white/[0.06]">
            <h2 className="font-display font-bold text-heading uppercase tracking-[0.15em] text-white">Recent Wins</h2>
          </div>
          <div className="px-6 py-2">
            {wins.map((w) => (
              <div key={`${w.userId}-${w.exerciseName}-${w.at}`} className="py-3 border-b border-white/[0.04] last:border-0 flex items-baseline gap-3">
                <span className="text-white text-body font-body font-medium shrink-0">{w.name}</span>
                <span className="text-ink-2 text-body font-body min-w-0 truncate">
                  {w.exerciseName} &mdash; {w.weight} lb &times; {w.reps}
                </span>
                <span className="text-ink-4 text-caption font-body ml-auto shrink-0">{relativeTime(w.at)}</span>
              </div>
            ))}
          </div>
        </motion.div>
      )}

      {/* Beta feedback */}
      <motion.div custom={6} variants={fadeIn} initial="hidden" animate="visible" className="mt-6 bg-white/[0.03] border border-white/[0.06] rounded-card">
        <div className="px-6 py-5 border-b border-white/[0.06] flex items-center justify-between">
          <h2 className="font-display font-bold text-heading uppercase tracking-[0.15em] text-white">Beta Feedback</h2>
          {feedback.length > 0 && <span className="text-label text-ink-4 font-body">{feedback.length}</span>}
        </div>
        <div className="p-4 space-y-2">
          {feedback.length === 0 ? (
            <p className="px-2 py-3 text-ink-3 text-body font-body">No feedback yet.</p>
          ) : (
            feedback.slice(0, 12).map((f) => (
              <div key={f.id} className="p-3 rounded-control bg-white/[0.02]">
                <p className="text-ink text-body font-body">{f.message}</p>
                <p className="text-ink-4 text-caption font-body mt-1">
                  {f.name || 'Member'}{f.page ? ` · ${f.page}` : ''} · {new Date(f.created_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}
                </p>
              </div>
            ))
          )}
        </div>
      </motion.div>
    </div>
  )
}
