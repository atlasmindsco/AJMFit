'use client'

import { useCallback, useEffect, useState } from 'react'

import type { QueueMeaning } from '@/lib/coach-nutrition-readiness'
import CoachNutritionOverride from '@/components/studio/CoachNutritionOverride'

/** A client whose targets Anthony can set by hand. Served by the admin route. */
interface OverrideClient {
  id: string
  name: string
  current: { calories: number; protein: number; carbs: number; fats: number }
  custom: {
    calories: number | null
    protein: number | null
    carbs: number | null
    fats: number | null
  }
}

/**
 * Coach review queue for proposed nutrition adjustments.
 *
 * The engine runs weekly and decides; this is where Anthony confirms. One tap
 * to approve, one to reject, and an editable calorie box for the cases where
 * he wants a different number than the maths suggested.
 *
 * Every row shows the evidence the decision rested on, not just the verdict.
 * A proposal a coach cannot interrogate is one he will either rubber-stamp or
 * ignore, and both are worse than no proposal.
 */

interface Row {
  id: string
  user_id: string
  verdict: string
  escalation: string | null
  prev_cal: number | null
  new_cal: number | null
  new_protein: number | null
  reason: string
  coach_note: string | null
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  evidence: any
  created_at: string
  status: string
  client_name?: string
}

const VERDICT_LABEL: Record<string, string> = {
  decrease: 'Lower calories',
  increase: 'Raise calories',
  diet_break: 'Diet break',
  escalate: 'Needs you',
  hold: 'Hold',
  adherence_first: 'Adherence first',
}

export default function LuffyNutritionPage() {
  const [rows, setRows] = useState<Row[]>([])
  const [readiness, setReadiness] = useState<QueueMeaning | null>(null)
  const [clients, setClients] = useState<OverrideClient[]>([])
  const [picked, setPicked] = useState<string>('')
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState<string | null>(null)
  const [edits, setEdits] = useState<Record<string, string>>({})
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    try {
      // Goes through the API, not the client Supabase: the table has no RLS
      // policies and no grants for authenticated users on purpose.
      const res = await fetch('/api/admin/nutrition-adjustment')
      if (!res.ok) throw new Error('Failed to load')
      const data = await res.json()
      setRows((data.rows ?? []) as Row[])
      setReadiness((data.readiness ?? null) as QueueMeaning | null)
      setClients((data.clients ?? []) as OverrideClient[])
    } catch (e) {
      console.error('[luffy/nutrition] load failed', e)
      setError('Could not load the queue.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const decide = async (row: Row, action: 'approve' | 'reject') => {
    setBusy(row.id)
    setError('')
    try {
      const typed = edits[row.id]
      const res = await fetch('/api/admin/nutrition-adjustment', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: row.id,
          action,
          ...(action === 'approve' && typed ? { calories: Number(typed) } : {}),
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || 'Failed')
      if (data.floored) {
        setError(`Raised to ${data.calories} — the number you entered was below that client's floor.`)
      }
      setRows((prev) => prev.filter((r) => r.id !== row.id))
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed')
    } finally {
      setBusy(null)
    }
  }

  if (loading) {
    return (
      <div className="min-h-[50vh] flex items-center justify-center">
        <div className="w-8 h-8 border-2 border-white/10 border-t-white/40 rounded-full animate-spin" />
      </div>
    )
  }

  return (
    <div className="max-w-4xl">
      <header className="mb-6">
        <h1 className="font-display font-extrabold text-2xl text-white tracking-tight">Nutrition review</h1>
        <p className="text-ink-3 text-body font-body mt-1">
          Proposals from the weekly review. Nothing here has changed a client&rsquo;s targets yet.
        </p>
      </header>

      {error && (
        <div className="mb-4 p-3.5 rounded-card bg-state-warning/10 border border-state-warning/30">
          <p className="text-ink text-body font-body">{error}</p>
        </div>
      )}

      {/* THIS USED TO SAY "Clients on track never appear here", which read an
          empty queue as everybody doing well. Measured 29 Dec 2026: the queue
          has never held a single proposal, because the engine needs four
          weigh-ins per client and the database holds seven in total. An empty
          queue that looks calm is indistinguishable from a healthy one, so it
          now says which of the two it is. lib/coach-nutrition-readiness.ts
          decides; the server counts, because these tables are service-role. */}
      {rows.length === 0 ? (
        <div className="bg-surface-raised rounded-card border border-white/[0.10] p-10 text-center">
          <p className="font-body text-body text-ink-2">
            {readiness ? readiness.headline : 'Nothing waiting'}
          </p>
          <p className="text-ink-3 text-body font-body mt-1.5 max-w-xl mx-auto leading-relaxed">
            {readiness
              ? readiness.detail
              : 'The review runs weekly.'}
          </p>
          {readiness && !readiness.silenceIsMeaningful && readiness.total > 0 && (
            <p className="text-ink-3 text-body font-body mt-3 max-w-xl mx-auto leading-relaxed">
              Getting clients weighing in is what unblocks this.
            </p>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          {rows.map((r) => {
            const e = r.evidence ?? {}
            return (
              <div
                key={r.id}
                className={`bg-surface-raised rounded-card border p-5 ${
                  r.escalation ? 'border-state-warning/40' : 'border-white/[0.10]'
                }`}
              >
                <div className="flex items-start justify-between gap-4 mb-3">
                  <div className="min-w-0">
                    <p className="font-display font-bold text-white text-label">{r.client_name}</p>
                    <p className="text-ink-3 text-label font-body mt-0.5">
                      {VERDICT_LABEL[r.verdict] ?? r.verdict}
                      {r.escalation && ` · ${r.escalation.replace(/_/g, ' ')}`}
                    </p>
                  </div>
                  {r.new_cal !== null && (
                    <p className="shrink-0 font-display font-bold text-white text-label">
                      {Math.round(Number(r.prev_cal))} → {Math.round(Number(r.new_cal))}
                      <span className="text-ink-3 font-body font-normal text-label"> cal</span>
                    </p>
                  )}
                </div>

                {/* The evidence, so this can be argued with rather than trusted. */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mb-3">
                  {[
                    ['Actual', e.actualRatePct != null ? `${e.actualRatePct}%/wk` : '—'],
                    ['Target', e.targetRatePct != null ? `${e.targetRatePct}%/wk` : '—'],
                    ['Adherence', e.adherence != null ? `${e.adherence}/5` : '—'],
                    ['Hunger', e.hunger != null ? `${e.hunger}/5` : '—'],
                  ].map(([label, value]) => (
                    <div key={label} className="rounded-control bg-white/[0.03] px-3 py-2">
                      <p className="text-ink-3 text-caption font-display uppercase tracking-wide">{label}</p>
                      <p className="text-ink text-body font-body font-medium">{value}</p>
                    </div>
                  ))}
                </div>

                {r.coach_note && (
                  <p className="text-ink-2 text-label font-body leading-relaxed mb-3">{r.coach_note}</p>
                )}

                <details className="mb-3">
                  <summary className="text-ink-3 text-label font-body cursor-pointer hover:text-ink-2">
                    What the client will read
                  </summary>
                  <p className="text-ink-2 text-label font-body leading-relaxed mt-2 pl-3 border-l border-white/10">
                    {r.reason}
                  </p>
                </details>

                <div className="flex flex-wrap items-center gap-2">
                  {r.new_cal !== null && (
                    <input
                      type="number"
                      value={edits[r.id] ?? String(Math.round(Number(r.new_cal)))}
                      onChange={(ev) => setEdits((p) => ({ ...p, [r.id]: ev.target.value }))}
                      className="w-24 px-3 py-2 rounded-control bg-white/[0.04] border border-white/[0.08] text-white text-base font-body focus:outline-none focus:border-brand-blueink"
                    />
                  )}
                  <button
                    onClick={() => decide(r, 'approve')}
                    disabled={busy === r.id}
                    className="px-4 py-2 rounded-control bg-brand-bluefill text-white font-display font-bold text-label uppercase tracking-wide hover:bg-brand-bluefillhover disabled:opacity-50 transition-colors"
                  >
                    {busy === r.id ? '…' : r.new_cal !== null ? 'Approve' : 'Acknowledge'}
                  </button>
                  <button
                    onClick={() => decide(r, 'reject')}
                    disabled={busy === r.id}
                    className="px-4 py-2 rounded-control bg-white/[0.06] text-ink-2 font-display font-bold text-label uppercase tracking-wide hover:bg-white/[0.12] disabled:opacity-50 transition-colors"
                  >
                    Dismiss
                  </button>
                </div>
              </div>
            )
          })}
        </div>
      )}

      {/*
        SET A CLIENT'S TARGETS BY HAND.

        CoachNutritionOverride, its /api/nutrition/override route and its eight
        database columns were all built with the nutrition goals system and
        then rendered nowhere -- checked 25 December, nothing in the app
        imported the component. Three months of a finished coach feature that
        no coach could reach.

        It sits here, under the queue, because the two belong together: the
        queue is the engine proposing a change and Anthony approving it, and
        this is Anthony making one without the engine. While the review cannot
        run for anybody -- which is the case today, for all 18 clients -- this
        panel is the ONLY way a target actually moves.

        It is below the queue rather than above it on purpose. The engine's
        proposal carries evidence; a hand-set number carries none, so it should
        not be the first thing on the screen.
      */}
      {clients.length > 0 && (
        <div className="mt-6 bg-surface-raised rounded-card border border-white/[0.10] p-5">
          <h2 className="font-display font-bold text-heading text-ink">Set targets by hand</h2>
          <p className="text-ink-3 text-body font-body mt-1.5 leading-relaxed">
            Changes a client&rsquo;s numbers straight away, without going
            through the weekly review. The client sees the change in their
            history.
          </p>

          <label
            htmlFor="override-client"
            className="block font-display font-semibold text-label uppercase tracking-[0.1em] text-ink-2 mt-5 mb-1.5"
          >
            Client
          </label>
          <select
            id="override-client"
            value={picked}
            onChange={(e) => setPicked(e.target.value)}
            className="min-h-tap w-full px-3 py-2 bg-surface-overlay border border-white/[0.10] rounded-control font-body text-body text-ink focus:outline-none focus:border-brand-blueink"
          >
            <option value="">Pick a client…</option>
            {clients.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
                {c.custom.calories !== null ? ' — already overridden' : ''}
              </option>
            ))}
          </select>

          {picked &&
            (() => {
              const c = clients.find((x) => x.id === picked)
              if (!c) return null
              return (
                <div className="mt-4">
                  <CoachNutritionOverride
                    userId={c.id}
                    currentTargets={c.current}
                    customTargets={c.custom}
                    onSaved={() => {
                      void load()
                    }}
                  />
                </div>
              )
            })()}
        </div>
      )}
    </div>
  )
}
