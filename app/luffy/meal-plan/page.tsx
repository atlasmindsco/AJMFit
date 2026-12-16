'use client'

import { useCallback, useEffect, useState } from 'react'
import { fetchClients, fetchMealPlan, type ClientRow, type MealPlanResponse } from '@/lib/admin'

/**
 * Build a client a day of food that hits their own numbers.
 *
 * WHY THIS SCREEN EXISTS. A client asked Anthony for a customised meal plan
 * and everything needed to answer already existed -- 56 meals with macros,
 * ingredients in grams, allergen and pattern tags, and per-client targets --
 * with nothing to put them together. He was doing by hand what the data could
 * do instantly.
 *
 * COACH-SIDE FIRST, deliberately. The request came to him, not to the app; he
 * should see a day before a client does, which matters a great deal while
 * nobody has recorded an allergy; and the brief asks that AI assist a coach's
 * judgement rather than stand in for it. A client-facing version belongs later
 * and on top of this, not instead of it.
 *
 * THE REFUSALS ARE THE FEATURE. Seven of sixteen clients are on the database's
 * placeholder calories and seven more have never been asked what they cannot
 * eat. This screen says so, per client, with the fix -- rather than handing
 * over a confident-looking day built on numbers nobody worked out.
 */
export default function MealPlanPage() {
  const [clients, setClients] = useState<ClientRow[]>([])
  const [userId, setUserId] = useState('')
  const [variant, setVariant] = useState(0)
  const [result, setResult] = useState<MealPlanResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [building, setBuilding] = useState(false)
  const [error, setError] = useState('')
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    void (async () => {
      try {
        const rows = await fetchClients()
        setClients(rows.filter((c) => c.status === 'active'))
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Could not load clients.')
      } finally {
        setLoading(false)
      }
    })()
  }, [])

  const build = useCallback(
    async (id: string, v: number) => {
      if (!id) return
      setBuilding(true)
      setError('')
      setCopied(false)
      try {
        setResult(await fetchMealPlan(id, v))
      } catch (e) {
        setResult(null)
        setError(e instanceof Error ? e.message : 'Could not build a day.')
      } finally {
        setBuilding(false)
      }
    },
    []
  )

  /* Plain text, because the way this reaches a client is a message or an
     email, not a link to a screen they cannot open. */
  const asText = (r: MealPlanResponse): string => {
    if (!r.plan) return ''
    const lines: string[] = [`${r.clientName} — a day at ${Math.round(r.targets.calories)} calories`, '']
    for (const pm of r.plan.meals) {
      lines.push(`${pm.meal.slot.toUpperCase()}: ${pm.meal.name}`)
      lines.push(`  ${pm.meal.calories} cal · ${pm.meal.protein}g protein · ${pm.meal.carbs}g carbs · ${pm.meal.fats}g fat`)
      if (pm.ingredients.length) lines.push(`  ${pm.ingredients.map((i) => `${i.amount} ${i.food}`).join(' · ')}`)
      if (pm.swaps.length) lines.push(`  Swap for: ${pm.swaps.map((s) => s.name).join(' / ')}`)
      lines.push('')
    }
    lines.push(
      `TOTAL: ${Math.round(r.plan.totals.calories)} cal · ${Math.round(r.plan.totals.protein)}g protein · ${Math.round(r.plan.totals.carbs)}g carbs · ${Math.round(r.plan.totals.fats)}g fat`
    )
    if (r.shopping?.length) {
      lines.push('', 'SHOPPING LIST')
      for (const item of r.shopping) lines.push(`  ${item.food} — ${item.amounts.join(' + ')}`)
    }
    return lines.join('\n')
  }

  const gapLabel = (n: number) => (n > 0 ? `+${Math.round(n)}` : `${Math.round(n)}`)

  return (
    <div className="max-w-3xl mx-auto">
      <header className="mb-5">
        <h1 className="font-display font-extrabold text-2xl text-white tracking-tight">Meal plan</h1>
        <p className="text-ink-3 text-body font-body mt-1">
          Pick a client and build them a day that hits their numbers. Every meal comes with swaps, so
          it is a starting point they can move around — not a week they have to obey.
        </p>
      </header>

      <div className="mb-5 p-4 rounded-card bg-surface-raised border border-white/[0.10]">
        <label htmlFor="client" className="block font-display font-bold text-white text-label uppercase tracking-wide mb-2">
          Client
        </label>
        <select
          id="client"
          value={userId}
          onChange={(e) => {
            setUserId(e.target.value)
            setVariant(0)
            setResult(null)
            void build(e.target.value, 0)
          }}
          disabled={loading}
          className="w-full p-2.5 rounded-control bg-white/[0.06] border border-white/[0.12] text-white text-body font-body"
        >
          <option value="">{loading ? 'Loading…' : 'Choose a client'}</option>
          {clients.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </div>

      {error && (
        <p className="mb-5 p-3 rounded-card bg-state-danger/[0.10] border border-state-danger/30 text-state-danger text-label font-body">
          {error}
        </p>
      )}

      {building && <p className="text-ink-3 text-label font-body">Building…</p>}

      {/* A refusal, which is a real answer rather than a failure. */}
      {!building && result?.refusal && (
        <div className="mb-5 p-4 rounded-card bg-state-warning/[0.08] border border-state-warning/30">
          <p className="font-display font-bold text-state-warning text-label uppercase tracking-wide mb-2">
            Not yet, for a reason
          </p>
          <p className="text-white text-body font-body leading-relaxed">{result.refusal.headline}</p>
          <p className="text-ink-2 text-label font-body leading-relaxed mt-2">{result.refusal.whatToDo}</p>
        </div>
      )}

      {!building && result?.plan && (
        <>
          <div className="mb-4 p-4 rounded-card bg-surface-raised border border-white/[0.10]">
            <p className="text-ink-2 text-label font-body leading-relaxed">{result.summary}</p>
            <div className="mt-3 grid grid-cols-4 gap-2 text-center tabular-nums">
              {(['calories', 'protein', 'carbs', 'fats'] as const).map((k) => (
                <div key={k} className="p-2 rounded-control bg-white/[0.04]">
                  <p className="text-ink-3 text-caption font-body uppercase tracking-wide">{k === 'calories' ? 'cal' : k}</p>
                  <p className="text-white text-body font-display font-bold">
                    {Math.round(result.plan!.totals[k])}
                  </p>
                  <p className="text-ink-3 text-caption font-body">
                    target {Math.round(result.targets[k])} ({gapLabel(result.plan!.gap[k])})
                  </p>
                </div>
              ))}
            </div>
          </div>

          <div className="flex gap-2 mb-5">
            <button
              type="button"
              onClick={() => {
                const next = variant + 1
                setVariant(next)
                void build(userId, next)
              }}
              className="px-3 py-2 rounded-control bg-white/[0.06] border border-white/[0.12] text-white text-label font-display font-bold"
            >
              Give me another
            </button>
            <button
              type="button"
              onClick={() => {
                void navigator.clipboard.writeText(asText(result)).then(() => setCopied(true))
              }}
              className="px-3 py-2 rounded-control bg-white/[0.06] border border-white/[0.12] text-white text-label font-display font-bold"
            >
              {copied ? 'Copied' : 'Copy as text'}
            </button>
          </div>

          {result.plan.meals.map((pm) => (
            <div key={pm.meal.id} className="mb-3 p-4 rounded-card bg-surface-raised border border-white/[0.10]">
              <p className="text-ink-3 text-caption font-body uppercase tracking-wide">{pm.meal.slot}</p>
              <p className="text-white text-body font-display font-bold mt-0.5">{pm.meal.name}</p>
              <p className="text-ink-3 text-caption font-body tabular-nums mt-1">
                {pm.meal.calories} cal · {pm.meal.protein}g protein · {pm.meal.carbs}g carbs · {pm.meal.fats}g fat ·{' '}
                {pm.meal.prep} min
              </p>
              {pm.ingredients.length > 0 && (
                <p className="text-ink-2 text-label font-body leading-relaxed mt-2">
                  {pm.ingredients.map((i) => `${i.amount} ${i.food}`).join(' · ')}
                </p>
              )}
              {pm.swaps.length > 0 && (
                <p className="text-ink-3 text-caption font-body leading-relaxed mt-2">
                  Swap for: {pm.swaps.map((s) => s.name).join(' / ')}
                </p>
              )}
            </div>
          ))}

          {result.shopping && result.shopping.length > 0 && (
            <div className="mb-5 p-4 rounded-card bg-surface-raised border border-white/[0.10]">
              <p className="font-display font-bold text-white text-label uppercase tracking-wide mb-2">
                Shopping list
              </p>
              {result.shopping.map((item) => (
                <p key={item.food} className="text-ink-2 text-label font-body">
                  {item.food} — {item.amounts.join(' + ')}
                </p>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  )
}
