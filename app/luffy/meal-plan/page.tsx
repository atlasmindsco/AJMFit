'use client'

import { useCallback, useEffect, useState } from 'react'
import {
  fetchClients,
  fetchMealPlan,
  fetchMealPlanReadiness,
  saveClientFoodPreferences,
  type ClientRow,
  type MealPlanReadinessResponse,
  type MealPlanResponse,
} from '@/lib/admin'
import { whatToAsk } from '@/lib/meal-plan-readiness'
import { ALLERGENS, EATING_PATTERNS, type Allergen, type EatingPattern } from '@/lib/food-preferences'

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

  /* Who is blocked, across everybody, loaded once. Without this the only way
     to find the fourteen is to pick fourteen clients one at a time. */
  const [readiness, setReadiness] = useState<MealPlanReadinessResponse | null>(null)

  /* The answer he takes down on a call. Starts empty rather than pre-ticked:
     a form that opens with "no allergies" already selected is a form that
     records "no allergies" for a client nobody asked properly. */
  const [pattern, setPattern] = useState<EatingPattern>('none')
  const [allergens, setAllergens] = useState<Allergen[]>([])
  const [notes, setNotes] = useState('')
  const [dislikes, setDislikes] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    void (async () => {
      try {
        const rows = await fetchClients()
        setClients(rows.filter((c) => c.status === 'active'))
        /* Separately, because a failure here must not cost him the screen.
           The worklist is the new thing; building one client's day is the
           thing that already worked, and it keeps working without this. */
        try {
          setReadiness(await fetchMealPlanReadiness())
        } catch {
          setReadiness(null)
        }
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

  /* Names live here, ids come from the server. Joined on the page so the
     endpoint never carries a name or an email address. A row whose client is
     not in the active list is dropped rather than shown as a blank. */
  const nameOf = (id: string) => clients.find((c) => c.id === id)?.name ?? ''
  const blockedRows = (readiness?.rows ?? [])
    .filter((r) => !r.ready && nameOf(r.id) !== '')
    .sort((a, b) => {
      /* The ones a single conversation fixes, first. Sorting these by name
         would bury the only group he can clear today. */
      const rank = (x: typeof a) => (x.needsAllergies && !x.needsTargets ? 0 : x.needsAllergies ? 1 : 2)
      return rank(a) - rank(b) || nameOf(a.id).localeCompare(nameOf(b.id))
    })

  const pickClient = (id: string) => {
    setUserId(id)
    setVariant(0)
    setResult(null)
    void build(id, 0)
  }

  return (
    <div className="max-w-3xl mx-auto">
      <header className="mb-5">
        <h1 className="font-display font-extrabold text-2xl text-white tracking-tight">Meal plan</h1>
        <p className="text-ink-3 text-body font-body mt-1">
          Pick a client and build them a day that hits their numbers. Every meal comes with swaps, so
          it is a starting point they can move around — not a week they have to obey.
        </p>
      </header>

      {/* WHO IS BLOCKED, all at once. The per-client refusal was right and
          unusable as a worklist: finding everybody who needs asking meant
          picking each client in turn and remembering. Shown above the picker
          because it is what he should read first. */}
      {readiness && blockedRows.length > 0 && (
        <div className="mb-5 p-4 rounded-card bg-state-warning/[0.08] border border-state-warning/30">
          <p className="font-display font-bold text-state-warning text-label uppercase tracking-wide mb-1">
            Waiting on an answer
          </p>
          <p className="text-ink-2 text-label font-body leading-relaxed mb-3">
            {readiness.counts.ready} of {readiness.counts.total} can have a plan built right now.
            {readiness.counts.onlyAllergies > 0 && (
              <>
                {' '}
                <span className="text-white font-semibold">
                  {readiness.counts.onlyAllergies}
                  {readiness.counts.onlyAllergies === 1 ? ' is' : ' are'} one question away
                </span>
                .
              </>
            )}
          </p>

          <ul className="space-y-2">
            {blockedRows.map((r) => (
              <li key={r.id} className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <button
                    type="button"
                    onClick={() => pickClient(r.id)}
                    className="text-white text-body font-body font-semibold underline underline-offset-2 hover:text-brand-blueink text-left"
                  >
                    {nameOf(r.id)}
                  </button>
                  <p className="text-ink-3 text-caption font-body leading-relaxed">
                    {whatToAsk(r).join(' · ')}
                  </p>
                </div>
                {r.needsAllergies && !r.needsTargets && (
                  <span className="shrink-0 px-2 py-0.5 rounded-control bg-brand-blue/15 text-brand-blueink text-caption font-body">
                    one question
                  </span>
                )}
              </li>
            ))}
          </ul>

          <p className="text-ink-3 text-caption font-body leading-relaxed mt-3">
            Pick a name to open them. Nothing here is a guess: an empty allergy list means
            nobody asked, not that there is nothing to avoid.
          </p>
        </div>
      )}

      {readiness && blockedRows.length === 0 && (
        <div className="mb-5 p-4 rounded-card bg-state-success/[0.08] border border-state-success/30">
          <p className="text-white text-body font-body">
            All {readiness.counts.total} active clients have their numbers and have been asked
            what they cannot eat.
          </p>
        </div>
      )}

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
          {clients.map((c) => {
            /* Marked from the same source as the list above, so the two can
               never disagree about who is blocked. */
            const r = readiness?.rows.find((x) => x.id === c.id)
            return (
              <option key={c.id} value={c.id}>
                {c.name}
                {r && !r.ready ? ' — needs asking' : ''}
              </option>
            )
          })}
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

      {/* Seven clients are blocked on this one question, and the way a coach
          answers it is by asking on a call. Here, rather than on a separate
          screen, because this is where he finds out it is missing. */}
      {!building && result?.refusal?.blocked === 'allergies_never_asked' && (
        <div className="mb-5 p-4 rounded-card bg-surface-raised border border-white/[0.10]">
          <p className="font-display font-bold text-white text-label uppercase tracking-wide mb-1">
            Record what they told you
          </p>
          <p className="text-ink-3 text-caption font-body leading-relaxed mb-3">
            Ask them, then put the answer here. It is saved as your record rather than
            theirs, and every plan built from it says so.
          </p>

          <label htmlFor="pattern" className="block text-ink-2 text-caption font-body mb-1">
            How they eat
          </label>
          <select
            id="pattern"
            value={pattern}
            onChange={(e) => setPattern(e.target.value as EatingPattern)}
            className="w-full mb-3 p-2.5 rounded-control bg-white/[0.06] border border-white/[0.12] text-white text-body font-body"
          >
            {EATING_PATTERNS.map((p) => (
              <option key={p.value} value={p.value}>
                {p.label}
              </option>
            ))}
          </select>

          <p className="text-ink-2 text-caption font-body mb-1">Allergies — tick every one they named</p>
          <div className="flex flex-wrap gap-2 mb-3">
            {ALLERGENS.map((a) => {
              const on = allergens.includes(a.value)
              return (
                <button
                  key={a.value}
                  type="button"
                  aria-pressed={on}
                  onClick={() =>
                    setAllergens((prev) =>
                      prev.includes(a.value) ? prev.filter((x) => x !== a.value) : prev.concat(a.value)
                    )
                  }
                  className={`px-2.5 py-1.5 rounded-control text-label font-body border ${
                    on
                      ? 'bg-state-danger/[0.16] border-state-danger/40 text-state-danger'
                      : 'bg-white/[0.04] border-white/[0.12] text-ink-2'
                  }`}
                >
                  {a.label}
                </button>
              )
            })}
          </div>

          <label htmlFor="notes" className="block text-ink-2 text-caption font-body mb-1">
            Anything else they cannot eat, in their words
          </label>
          <input
            id="notes"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="e.g. kiwi brings him out in hives"
            className="w-full mb-1 p-2.5 rounded-control bg-white/[0.06] border border-white/[0.12] text-white text-body font-body"
          />
          <p className="text-ink-3 text-caption font-body leading-relaxed mb-3">
            Anything typed here cannot be matched against the meals automatically. It is
            shown on every plan so you can check it yourself.
          </p>

          <label htmlFor="dislikes" className="block text-ink-2 text-caption font-body mb-1">
            Foods they just do not like
          </label>
          <input
            id="dislikes"
            value={dislikes}
            onChange={(e) => setDislikes(e.target.value)}
            placeholder="e.g. salmon, mushrooms"
            className="w-full mb-3 p-2.5 rounded-control bg-white/[0.06] border border-white/[0.12] text-white text-body font-body"
          />

          <button
            type="button"
            disabled={saving}
            onClick={() => {
              void (async () => {
                setSaving(true)
                setError('')
                try {
                  await saveClientFoodPreferences({
                    userId,
                    eatingPattern: pattern,
                    allergens,
                    allergenNotes: notes,
                    dislikes,
                  })
                  setAllergens([])
                  setNotes('')
                  setDislikes('')
                  setPattern('none')
                  await build(userId, 0)
                } catch (e) {
                  setError(e instanceof Error ? e.message : 'Could not save.')
                } finally {
                  setSaving(false)
                }
              })()
            }}
            className="px-3 py-2 rounded-control bg-white/[0.06] border border-white/[0.12] text-white text-label font-display font-bold disabled:opacity-50"
          >
            {saving ? 'Saving…' : 'I asked them — save it'}
          </button>
        </div>
      )}

      {!building && result?.plan && (
        <>
          {result.plan.caveats.map((c) => (
            <div
              key={c.kind}
              className="mb-3 p-3 rounded-card bg-state-warning/[0.08] border border-state-warning/30"
            >
              <p className="text-state-warning text-label font-body leading-relaxed">{c.text}</p>
            </div>
          ))}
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

          {result.plan.meals.map((pm, mealIndex) => (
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
              {/*
                WHAT EACH INGREDIENT COULD BE INSTEAD.

                Until the 89 foods were tagged with their allergens there was no
                safe way to answer this: the only available filter was
                arithmetic, which would happily offer peanut butter to somebody
                with a peanut allergy because the calories matched.

                The alternatives arrive already filtered on this client's
                allergies and diet -- the portal is never sent either, so it
                cannot filter them here and should not be able to. An empty
                list is a real answer and renders as nothing: a vegan's tofu
                may have no safe substitute in the table.

                The weight does not change, so the figures are what swapping
                costs at the SAME grams. A '+' is written explicitly, because
                "6g protein" beside a swap reads like the amount rather than
                the change.
              */}
              {result.ingredientOptions?.[mealIndex] &&
                pm.ingredients.some(
                  (i) => (result.ingredientOptions?.[mealIndex]?.[i.ref]?.length ?? 0) > 0
                ) && (
                  <div className="mt-2.5 pt-2.5 border-t border-white/[0.06]">
                    <p className="text-ink-3 text-caption font-body uppercase tracking-wide mb-1.5">
                      Swap an ingredient
                    </p>
                    {pm.ingredients.map((i) => {
                      const options = result.ingredientOptions?.[mealIndex]?.[i.ref] ?? []
                      if (!options.length) return null
                      return (
                        <p
                          key={i.ref}
                          className="text-ink-2 text-label font-body leading-relaxed"
                        >
                          <span className="text-ink-3">{i.food}:</span>{' '}
                          {options
                            .map(
                              (o) =>
                                `${o.label} (${o.caloriesDelta >= 0 ? '+' : ''}${o.caloriesDelta} cal, ${
                                  o.proteinDelta >= 0 ? '+' : ''
                                }${o.proteinDelta}g protein)`
                            )
                            .join(' · ')}
                        </p>
                      )
                    })}
                  </div>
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
