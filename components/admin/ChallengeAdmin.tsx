'use client'

import { useCallback, useEffect, useState } from 'react'

/**
 * Creating a challenge, for Anthony.
 *
 * WRITTEN FOR SOMEBODY WHO IS NOT TECHNICAL. Two kinds of challenge, in
 * plain words, and the form only asks for a percentage when the kind he
 * picked needs one. The goals the brief forbids are not an option here and
 * cannot be stored even if they were: see the CHECK constraint in
 * supabase/migrations/20261228_community_challenges.sql.
 *
 * NEW CHALLENGES ARE DRAFTS. Nothing a member can see is created by this
 * form -- publishing is a separate, deliberate click, so a half-written
 * challenge is never live. The brief asks for feature flags and for
 * unfinished social functionality to stay out of production.
 *
 * It says how many people have joined before he retires one, because
 * unpublishing a challenge somebody is already in is the kind of thing you
 * want to know about beforehand.
 */

interface Row {
  id: string
  title: string
  description: string | null
  starts_on: string
  ends_on: string
  goal_type: 'plan_completion' | 'weekly_consistency'
  goal_percent: number | null
  published_at: string | null
  participants: number
}

const dayStr = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

export default function ChallengeAdmin() {
  const [rows, setRows] = useState<Row[]>([])
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [open, setOpen] = useState(false)

  const today = new Date()
  const inFour = new Date(today.getTime() + 27 * 86400000)
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [startsOn, setStartsOn] = useState(dayStr(today))
  const [endsOn, setEndsOn] = useState(dayStr(inFour))
  const [goalType, setGoalType] = useState<'plan_completion' | 'weekly_consistency'>('plan_completion')
  const [goalPercent, setGoalPercent] = useState(80)

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/admin/challenges')
      if (!res.ok) throw new Error('could not load')
      const j = (await res.json()) as { challenges?: Row[] }
      setRows(j.challenges ?? [])
      setError(null)
    } catch {
      setError('Could not load the challenges. Check your connection.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const create = useCallback(async () => {
    setBusy('new')
    setError(null)
    try {
      const res = await fetch('/api/admin/challenges', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title,
          description,
          startsOn,
          endsOn,
          goalType,
          goalPercent: goalType === 'plan_completion' ? goalPercent : null,
        }),
      })
      const j = (await res.json()) as { error?: string }
      /* The server's own wording, not a generic failure: it explains what a
         challenge is allowed to measure, which is the answer he needs. */
      if (!res.ok) throw new Error(j.error ?? 'That did not save.')
      setTitle('')
      setDescription('')
      setOpen(false)
      await load()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'That did not save.')
    } finally {
      setBusy(null)
    }
  }, [title, description, startsOn, endsOn, goalType, goalPercent, load])

  const setPublished = useCallback(
    async (id: string, publish: boolean) => {
      setBusy(id)
      setError(null)
      try {
        const res = await fetch('/api/admin/challenges', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id, publish }),
        })
        if (!res.ok) throw new Error('That did not save.')
        await load()
      } catch {
        setError('That did not save.')
      } finally {
        setBusy(null)
      }
    },
    [load],
  )

  const field =
    'w-full h-taplg px-3 rounded-control bg-surface-overlay border border-white/[0.10] text-white text-body font-body placeholder:text-ink-4 focus:outline-none focus:border-brand-blue'

  return (
    <div className="mt-10">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 className="font-display font-bold text-white text-heading">Challenges</h2>
          <p className="text-ink-3 text-body font-body mt-1">
            Measured against each member&rsquo;s own plan, so somebody training three days a week can
            finish one just as well as somebody training six.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className="shrink-0 h-tap px-4 rounded-control bg-brand-bluefill text-white text-label font-body font-semibold"
        >
          {open ? 'Cancel' : 'New'}
        </button>
      </div>

      {error && (
        <p className="text-state-dangerlight text-body font-body mt-4" role="alert">
          {error}
        </p>
      )}

      {open && (
        <div className="mt-4 bg-surface-raised rounded-card border border-white/[0.10] p-5 space-y-4">
          <div>
            <label className="block text-ink-2 text-label font-body mb-1.5" htmlFor="ch-title">
              What is it called?
            </label>
            <input
              id="ch-title"
              className={field}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="January Reset"
              maxLength={80}
            />
          </div>

          <div>
            <label className="block text-ink-2 text-label font-body mb-1.5" htmlFor="ch-desc">
              Anything to add? (optional)
            </label>
            <input
              id="ch-desc"
              className={field}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Four weeks, start the year properly."
              maxLength={500}
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-ink-2 text-label font-body mb-1.5" htmlFor="ch-from">
                Starts
              </label>
              <input id="ch-from" type="date" className={field} value={startsOn} onChange={(e) => setStartsOn(e.target.value)} />
            </div>
            <div>
              <label className="block text-ink-2 text-label font-body mb-1.5" htmlFor="ch-to">
                Ends
              </label>
              <input id="ch-to" type="date" className={field} value={endsOn} onChange={(e) => setEndsOn(e.target.value)} />
            </div>
          </div>

          <div>
            <p className="text-ink-2 text-label font-body mb-1.5">What has to happen to finish it?</p>
            <div className="space-y-2">
              <label className="flex items-start gap-3 cursor-pointer">
                <input
                  type="radio"
                  name="ch-goal"
                  className="mt-1.5 accent-brand-blue"
                  checked={goalType === 'plan_completion'}
                  onChange={() => setGoalType('plan_completion')}
                />
                <span className="text-white text-body font-body">
                  Finish most of their own plan
                  <span className="block text-ink-3 text-caption font-body">
                    However many sessions you gave them, they have to complete this share of them.
                  </span>
                </span>
              </label>
              <label className="flex items-start gap-3 cursor-pointer">
                <input
                  type="radio"
                  name="ch-goal"
                  className="mt-1.5 accent-brand-blue"
                  checked={goalType === 'weekly_consistency'}
                  onChange={() => setGoalType('weekly_consistency')}
                />
                <span className="text-white text-body font-body">
                  Train every week it runs
                  <span className="block text-ink-3 text-caption font-body">
                    At least one real session in every week. No percentage to set.
                  </span>
                </span>
              </label>
            </div>
          </div>

          {goalType === 'plan_completion' && (
            <div>
              <label className="block text-ink-2 text-label font-body mb-1.5" htmlFor="ch-pct">
                How much of their plan? {goalPercent}%
              </label>
              <input
                id="ch-pct"
                type="range"
                min={50}
                max={100}
                step={5}
                className="w-full accent-brand-blue h-tap"
                value={goalPercent}
                onChange={(e) => setGoalPercent(Number(e.target.value))}
              />
            </div>
          )}

          <p className="text-ink-3 text-caption font-body">
            This saves as a draft. Nobody sees it until you publish it.
          </p>

          <button
            type="button"
            disabled={busy === 'new' || title.trim().length < 3}
            onClick={() => void create()}
            className="w-full h-taplg rounded-control bg-brand-bluefill text-white text-body font-body font-semibold disabled:opacity-50"
          >
            {busy === 'new' ? 'Saving…' : 'Save as draft'}
          </button>
        </div>
      )}

      <div className="mt-4 space-y-3">
        {loading ? (
          <p className="text-ink-3 text-body font-body">Loading…</p>
        ) : rows.length === 0 ? (
          <p className="text-ink-3 text-body font-body">
            No challenges yet. The first one is the one that tells everybody this exists.
          </p>
        ) : (
          rows.map((r) => (
            <div key={r.id} className="bg-surface-raised rounded-card border border-white/[0.10] p-5">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-white text-body font-body font-semibold">{r.title}</p>
                  <p className="text-ink-3 text-caption font-body mt-tight">
                    {r.starts_on} to {r.ends_on} ·{' '}
                    {r.goal_type === 'plan_completion'
                      ? `finish ${r.goal_percent}% of their plan`
                      : 'train every week'}
                  </p>
                  <p className="text-ink-3 text-caption font-body mt-tight">
                    {r.published_at ? 'Published' : 'Draft, nobody can see it'} ·{' '}
                    {r.participants === 1 ? '1 person joined' : `${r.participants} people joined`}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={busy === r.id}
                  onClick={() => void setPublished(r.id, !r.published_at)}
                  className={`shrink-0 h-tap px-4 rounded-control text-label font-body font-semibold disabled:opacity-50 ${
                    r.published_at
                      ? 'bg-white/[0.06] text-ink-2 border border-white/[0.10]'
                      : 'bg-brand-bluefill text-white'
                  }`}
                >
                  {r.published_at ? 'Unpublish' : 'Publish'}
                </button>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  )
}
