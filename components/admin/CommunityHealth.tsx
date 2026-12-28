'use client'

import { useCallback, useEffect, useState } from 'react'
import type { Snapshot, Blocker } from '@/lib/community-analytics'

/**
 * How the community is doing, for Anthony.
 *
 * THE CAUSE GOES FIRST, NOT THE COUNT. On 28 December all eleven community
 * tables were empty. A panel that leads with "0 posts" invites the wrong
 * conclusion -- that members were asked and said no. They were not asked:
 * community_profiles had zero rows, so nobody had a display name, and the
 * app refuses to let anybody post without one. So the blockers come first,
 * in the order that clearing them makes the next one possible, and the raw
 * numbers sit underneath where they belong.
 *
 * 0 OF 0 IS NOT 0%. A rate with an empty denominator is printed as a dash,
 * never as a percentage, because the two mean opposite things.
 *
 * NOTHING HERE IS ABOUT TIME IN THE APP. No session length, no screen
 * time, no scroll depth, no notification open rate -- the brief rules out
 * optimising for those, and the outcome rows are training instead.
 */

interface Payload {
  snapshot: Snapshot
  headline: string
  blockers: Blocker[]
  outcomes: {
    trainedThisWeek: number
    trainedThisMonth: number
    everTrained: number
    stillGoing: number | null
    neverTrained: number
    sessionsThisWeek: number
    sessionsThisMonth: number
  }
  rates: Record<string, number | null>
  windowDays: { recent: number; month: number }
}

/** A dash, not a zero, when there was nothing to measure. */
const pct = (v: number | null | undefined) => (v == null ? '—' : `${v}%`)

export default function CommunityHealth() {
  const [data, setData] = useState<Payload | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/admin/community-analytics')
      if (!res.ok) throw new Error('could not load')
      setData((await res.json()) as Payload)
      setError(null)
    } catch {
      /* A failed read says so. It must never render as an empty community,
         which is the exact finding this panel exists to report. */
      setError('Could not read the community numbers. Check your connection.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  if (loading) return <p className="text-ink-3 text-body font-body mt-10">Loading the community numbers…</p>
  if (error)
    return (
      <p className="text-state-dangerlight text-body font-body mt-10" role="alert">
        {error}
      </p>
    )
  if (!data) return null

  const s = data.snapshot
  const o = data.outcomes

  const Row = ({ label, value, note }: { label: string; value: string; note?: string }) => (
    <div className="flex items-baseline justify-between gap-3 py-2">
      <span className="text-ink-2 text-body font-body">{label}</span>
      <span className="text-right">
        <span className="text-white text-body font-body font-semibold tabular-nums">{value}</span>
        {note && <span className="block text-ink-3 text-caption font-body">{note}</span>}
      </span>
    </div>
  )

  return (
    <div className="mt-10">
      <h2 className="font-display font-bold text-white text-heading">How the community is doing</h2>
      <p className="text-ink-2 text-body font-body mt-1">{data.headline}</p>

      {/* The blockers, most upstream first. Clearing the first is what makes
          the second one possible, so the order is the advice. */}
      {data.blockers.length > 0 && (
        <div className="mt-4 space-y-3">
          {data.blockers.map((b, i) => (
            <div
              key={b.id}
              className={`rounded-card border p-5 ${
                i === 0 ? 'bg-brand-blue/[0.08] border-brand-blue/30' : 'bg-surface-raised border-white/[0.10]'
              }`}
            >
              <div className="flex items-start gap-3">
                <span className="shrink-0 w-6 h-6 rounded-full bg-white/[0.08] text-ink-2 text-caption font-body font-semibold grid place-items-center tabular-nums">
                  {i + 1}
                </span>
                <div className="min-w-0">
                  <p className="text-white text-body font-body font-semibold">{b.title}</p>
                  <p className="text-ink-2 text-body font-body mt-1">{b.blocks}</p>
                  <p className="text-ink-3 text-body font-body mt-1">{b.fix}</p>
                </div>
              </div>
            </div>
          ))}
          {data.blockers.length > 1 && (
            <p className="text-ink-3 text-body font-body">
              Everything below the first one is downstream of it. Clear that first and the rest may clear
              themselves.
            </p>
          )}
        </div>
      )}

      <div className="mt-6 grid gap-4 sm:grid-cols-2">
        <div className="bg-surface-raised rounded-card border border-white/[0.10] p-5">
          <h3 className="font-display font-bold text-white text-body uppercase tracking-wide">Taking part</h3>
          <div className="mt-2 divide-y divide-white/[0.06]">
            <Row label="Members" value={String(s.members)} />
            <Row
              label="Have a display name"
              value={`${s.named} of ${s.members}`}
              note={pct(data.rates.withAName)}
            />
            <Row label="Visible to others" value={`${s.visible}`} note={pct(data.rates.visible)} />
            <Row label="On the leaderboard" value={`${s.leaderboardOptIn}`} note={pct(data.rates.onBoard)} />
            <Row label="Sharing milestones" value={`${s.sharingAchievements}`} />
            {s.restricted > 0 && <Row label="Restricted" value={String(s.restricted)} />}
          </div>
        </div>

        <div className="bg-surface-raised rounded-card border border-white/[0.10] p-5">
          <h3 className="font-display font-bold text-white text-body uppercase tracking-wide">
            What has been said
          </h3>
          <div className="mt-2 divide-y divide-white/[0.06]">
            <Row label="Posts" value={String(s.posts)} note={s.postsByCoach > 0 ? `${s.postsByCoach} from you` : undefined} />
            <Row label="Comments" value={String(s.comments)} note={pct(data.rates.commentsPerPost)} />
            <Row label="Reactions" value={String(s.reactions)} />
            <Row label="Milestones announced" value={String(s.achievementsAnnounced)} />
            <Row
              label="Challenges"
              value={`${s.challengesPublished} live`}
              note={s.challenges > s.challengesPublished ? `${s.challenges - s.challengesPublished} draft` : undefined}
            />
            <Row label="Challenge joins" value={String(s.challengeJoins)} note={pct(data.rates.joinedAChallenge)} />
            {s.openReports > 0 && <Row label="Reports waiting on you" value={String(s.openReports)} />}
          </div>
        </div>
      </div>

      {/* The only numbers here that were never zero. This is what the
          product is for; the community is a means to it. */}
      <div className="mt-4 bg-surface-raised rounded-card border border-white/[0.10] p-5">
        <h3 className="font-display font-bold text-white text-body uppercase tracking-wide">
          Training, which is the point
        </h3>
        <div className="mt-2 divide-y divide-white/[0.06]">
          <Row
            label={`Trained in the last ${data.windowDays.recent} days`}
            value={`${o.trainedThisWeek} of ${s.members}`}
            note={`${o.sessionsThisWeek} sessions`}
          />
          <Row
            label={`Trained in the last ${data.windowDays.month} days`}
            value={`${o.trainedThisMonth} of ${s.members}`}
            note={`${o.sessionsThisMonth} sessions`}
          />
          <Row
            label="Still going, of everybody who ever started"
            value={pct(o.stillGoing)}
            note={`${o.trainedThisWeek} of ${o.everTrained}`}
          />
          <Row label="Never trained at all" value={String(o.neverTrained)} />
        </div>
        <p className="text-ink-3 text-body font-body mt-3">
          Counted the same way everywhere: a finished session with at least one working set in it. Opening the
          app and logging nothing does not count.
        </p>
      </div>
    </div>
  )
}
