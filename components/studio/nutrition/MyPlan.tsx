'use client'

/**
 * "What should I eat today?" — the client's own answer to it.
 *
 * ONE SCREEN, NOT A WIZARD. Targets at the top, one button, then the day. The
 * preferences that shape a plan (diet, allergies) are already on the client's
 * record and are not asked again here; a planner that opens with a
 * questionnaire gets closed.
 *
 * WHAT THE BROWSER IS AND IS NOT TRUSTED WITH. It renders. It does not compute
 * a calorie. Saving posts a variant number, not a day of food, and the server
 * rebuilds that exact day and stores what IT computed -- see the note at the
 * top of app/api/meal-plan/route.ts. So nothing on this screen can put a
 * number into a client's record.
 *
 * THE BANNERS ARE NOT DECORATION. A saved plan can go stale three ways and all
 * three are shown before the food is: the targets moved past tolerance, the
 * library drifted underneath it, or -- the one that matters -- an allergy was
 * declared after the plan was filtered, which means the food below was chosen
 * with no knowledge of it. That last one is a warning a client acts on, so it
 * is loud, it is first, and it is not dismissible.
 */

import { useCallback, useEffect, useState } from 'react'
import type { Caveat } from '@/lib/meal-plan'
import type { SavedPlan } from '@/lib/meal-plan-store'
import type { MacroTargets } from '@/lib/nutrition'

type ScreenMeal = {
  mealId: string
  slot: string
  name: string
  calories: number
  protein: number
  carbs: number
  fats: number
  prepMinutes: number
  photo: string
  ingredients: Array<{ amount: string; food: string }>
  ingredientLine: string
}

type Day = {
  meals: ScreenMeal[]
  totals: MacroTargets
  targets: MacroTargets
  gap: MacroTargets
  withinTolerance: boolean
  limitedBy: 'nothing' | 'library'
  caveats: Caveat[]
}

type Blocked = { blocked: string; headline: string; whatToDo: string }

type Staleness = {
  targetsMoved: boolean
  drift: { calories: number; protein: number; missingMeals: boolean }
  allergensNotFilteredOn: string[]
  dietChanged: boolean
}

const SLOT_LABEL: Record<string, string> = {
  breakfast: 'Breakfast',
  lunch: 'Lunch',
  dinner: 'Dinner',
  snack: 'Snack',
}

/** One macro, as a bar. Over target turns orange rather than clipping silently. */
function MacroBar({ label, actual, target }: { label: string; actual: number; target: number }) {
  const pct = target > 0 ? (actual / target) * 100 : 0
  const over = pct > 100
  return (
    <div className="mb-3 last:mb-0">
      <div className="flex items-baseline justify-between mb-1.5">
        <span className="text-ink-3 text-label font-body">{label}</span>
        <span className="text-ink text-label font-body tabular-nums">
          <span className="font-semibold">{actual.toLocaleString()}</span>
          <span className="text-ink-3"> / {target.toLocaleString()}</span>
        </span>
      </div>
      <div className="h-2 bg-white/[0.06] rounded-full overflow-hidden">
        <div
          className={`h-full rounded-full transition-all duration-500 ${over ? 'bg-brand-orange' : 'bg-brand-blue'}`}
          style={{ width: `${Math.min(pct, 100)}%` }}
        />
      </div>
    </div>
  )
}

export default function MyPlan({ targets: fallbackTargets }: { targets: MacroTargets }) {
  const [loading, setLoading] = useState(true)
  const [working, setWorking] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [targets, setTargets] = useState<MacroTargets>(fallbackTargets)
  const [canBuild, setCanBuild] = useState(true)
  const [blocked, setBlocked] = useState<Blocked | null>(null)
  const [day, setDay] = useState<Day | null>(null)
  const [variant, setVariant] = useState(0)
  const [saved, setSaved] = useState<SavedPlan | null>(null)
  const [staleness, setStaleness] = useState<Staleness | null>(null)
  const [justSaved, setJustSaved] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const res = await fetch('/api/meal-plan')
      if (!res.ok) throw new Error('Could not load your plan')
      const data = await res.json()
      setTargets(data.targets ?? fallbackTargets)
      setCanBuild(data.canBuild !== false)
      setBlocked(data.blocked ?? null)
      setSaved(data.plan ?? null)
      setStaleness(data.staleness ?? null)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load your plan')
    } finally {
      setLoading(false)
    }
  }, [fallbackTargets])

  useEffect(() => {
    void load()
  }, [load])

  const run = async (action: 'build' | 'save', v: number) => {
    setWorking(true)
    setError(null)
    setJustSaved(false)
    try {
      const res = await fetch('/api/meal-plan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, variant: v }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data?.error ?? 'That did not work')
      if (data.blocked) {
        setBlocked(data.blocked)
        setDay(null)
        return
      }
      setBlocked(null)
      if (data.day) setDay(data.day)
      if (data.plan) {
        setSaved(data.plan)
        setStaleness(null)
        setJustSaved(true)
      }
      setVariant(v)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'That did not work')
    } finally {
      setWorking(false)
    }
  }

  if (loading) {
    return <p className="text-ink-3 text-body font-body py-8">Getting your numbers…</p>
  }

  return (
    <div className="pb-8">
      {/* The allergy warning comes before anything else on the screen, including
          the targets. A client scrolling to their food should not reach it
          after the food. */}
      {staleness && staleness.allergensNotFilteredOn.length > 0 && (
        <div className="bg-state-danger/10 border border-state-danger/40 rounded-card p-4 mb-4">
          <p className="text-ink text-body font-body font-semibold mb-1">
            This plan was made before you told us about{' '}
            {staleness.allergensNotFilteredOn.join(' and ')}.
          </p>
          <p className="text-ink-2 text-label font-body leading-relaxed">
            Nothing in it was chosen with that in mind. Build a new one before you follow this.
          </p>
        </div>
      )}

      {staleness?.dietChanged && (
        <div className="bg-state-warning/10 border border-state-warning/40 rounded-card p-4 mb-4">
          <p className="text-ink-2 text-label font-body leading-relaxed">
            You have changed how you eat since this plan was made. A new one will match.
          </p>
        </div>
      )}

      {staleness?.targetsMoved && (
        <div className="bg-state-warning/10 border border-state-warning/40 rounded-card p-4 mb-4">
          <p className="text-ink text-body font-body font-semibold mb-1">Your numbers changed.</p>
          <p className="text-ink-2 text-label font-body leading-relaxed">
            This plan was built for {saved?.targets.calories.toLocaleString()} calories and{' '}
            {saved?.targets.protein}g protein. You are now on{' '}
            {targets.calories.toLocaleString()} and {targets.protein}g.
          </p>
        </div>
      )}

      {staleness?.drift.missingMeals && (
        <div className="bg-state-warning/10 border border-state-warning/40 rounded-card p-4 mb-4">
          <p className="text-ink-2 text-label font-body leading-relaxed">
            One of the meals in this plan is no longer in the library. The numbers shown are the
            ones it was saved with.
          </p>
        </div>
      )}

      {/* Their targets, which they do not have to type in anywhere. */}
      <div className="bg-surface-raised rounded-card border border-white/[0.06] p-6 mb-4">
        <h2 className="text-ink font-display font-bold uppercase tracking-wide text-label mb-4">
          Your daily target
        </h2>
        <div className="flex flex-wrap gap-x-8 gap-y-2">
          {[
            ['calories', targets.calories.toLocaleString(), ''],
            ['protein', String(targets.protein), 'g'],
            ['carbs', String(targets.carbs), 'g'],
            ['fat', String(targets.fats), 'g'],
          ].map(([label, value, unit]) => (
            <div key={label}>
              <p className="text-ink text-h3 font-display font-bold tabular-nums">
                {value}
                {unit}
              </p>
              <p className="text-ink-3 text-caption font-body">{label}</p>
            </div>
          ))}
        </div>
      </div>

      {blocked && (
        <div className="bg-state-warning/10 border border-state-warning/40 rounded-card p-5 mb-4">
          <p className="text-ink text-body font-body font-semibold mb-1">{blocked.headline}</p>
          <p className="text-ink-2 text-label font-body leading-relaxed">{blocked.whatToDo}</p>
        </div>
      )}

      {!canBuild && (
        <div className="bg-surface-raised border border-white/[0.06] rounded-card p-5 mb-4">
          <p className="text-ink-2 text-label font-body leading-relaxed">
            Building a new plan needs an active membership. Anything you already saved stays
            exactly where it is.
          </p>
        </div>
      )}

      {error && (
        <div className="bg-state-danger/10 border border-state-danger/40 rounded-card p-4 mb-4">
          <p className="text-ink-2 text-label font-body">{error}</p>
        </div>
      )}

      {!blocked && canBuild && (
        <div className="flex flex-wrap gap-2 mb-6">
          <button
            onClick={() => void run('build', 0)}
            disabled={working}
            className="px-4 py-2 bg-brand-bluefill text-white text-label font-display font-bold uppercase tracking-wide rounded-control hover:bg-brand-bluefillhover disabled:opacity-50 transition-colors duration-200"
          >
            {working ? 'Working…' : day ? 'Start again' : 'Build my meal plan'}
          </button>
          {day && (
            <>
              <button
                onClick={() => void run('build', variant + 1)}
                disabled={working}
                className="px-4 py-2 bg-surface-raised border border-white/[0.10] text-ink text-label font-body rounded-control hover:border-white/[0.22] disabled:opacity-50 transition-colors duration-200"
              >
                Show me another
              </button>
              <button
                onClick={() => void run('save', variant)}
                disabled={working}
                className="px-4 py-2 bg-surface-raised border border-white/[0.10] text-ink text-label font-body rounded-control hover:border-white/[0.22] disabled:opacity-50 transition-colors duration-200"
              >
                Save this one
              </button>
            </>
          )}
        </div>
      )}

      {justSaved && (
        <p className="text-ink-3 text-label font-body mb-4">Saved. This is your plan now.</p>
      )}

      {/* What the generator could not do, said plainly rather than hidden
          behind a number that looks fine. */}
      {day?.limitedBy === 'library' && (
        <div className="bg-state-warning/10 border border-state-warning/40 rounded-card p-4 mb-4">
          <p className="text-ink-2 text-label font-body leading-relaxed">
            This is as close as the meal library gets to your numbers. Bigger portions or a word
            with Anthony will close the gap — another shuffle will not.
          </p>
        </div>
      )}

      {day?.caveats.map((c) => (
        <div
          key={c.kind}
          className="bg-state-warning/10 border border-state-warning/40 rounded-card p-4 mb-4"
        >
          <p className="text-ink-2 text-label font-body leading-relaxed">{c.text}</p>
        </div>
      ))}

      {day && (
        <>
          <div className="space-y-3 mb-6">
            {day.meals.map((m, i) => (
              <MealCard key={`${m.mealId}-${i}`} meal={m} />
            ))}
          </div>

          <div className="bg-surface-raised rounded-card border border-white/[0.06] p-6">
            <h2 className="text-ink font-display font-bold uppercase tracking-wide text-label mb-4">
              Day total
            </h2>
            <MacroBar label="calories" actual={day.totals.calories} target={day.targets.calories} />
            <MacroBar label="protein" actual={day.totals.protein} target={day.targets.protein} />
            <MacroBar label="carbs" actual={day.totals.carbs} target={day.targets.carbs} />
            <MacroBar label="fat" actual={day.totals.fats} target={day.targets.fats} />
          </div>
        </>
      )}

      {!day && saved && (
        <div className="bg-surface-raised rounded-card border border-white/[0.06] p-6">
          <h2 className="text-ink font-display font-bold uppercase tracking-wide text-label mb-1">
            Your saved plan
          </h2>
          <p className="text-ink-3 text-caption font-body mb-4">
            {saved.meals.length} meals · {saved.totals.calories.toLocaleString()} calories ·{' '}
            {saved.totals.protein}g protein
          </p>
          <ul className="space-y-2">
            {saved.meals.map((m, i) => (
              <li key={`${m.mealId}-${i}`} className="flex items-baseline justify-between gap-4">
                <span className="text-ink text-body font-body">
                  <span className="text-ink-3 text-caption uppercase tracking-wide mr-2">
                    {SLOT_LABEL[m.slot] ?? m.slot}
                  </span>
                  {m.name}
                </span>
                <span className="text-ink-3 text-label font-body tabular-nums whitespace-nowrap">
                  {Math.round(m.calories * m.servingFactor)} cal · {Math.round(m.protein * m.servingFactor)}g
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {!day && !saved && !blocked && (
        <p className="text-ink-3 text-body font-body">
          No plan yet. Press the button and AJM Fit will put a day together that adds up to your
          numbers.
        </p>
      )}
    </div>
  )
}

/** One meal, with its picture, its numbers and what is actually in it. */
function MealCard({ meal }: { meal: ScreenMeal }) {
  const [open, setOpen] = useState(false)
  const [photoFailed, setPhotoFailed] = useState(false)

  return (
    <div className="bg-surface-raised rounded-card border border-white/[0.06] overflow-hidden">
      <button
        onClick={() => setOpen((o) => !o)}
        className="w-full flex items-stretch gap-4 text-left hover:bg-white/[0.02] transition-colors duration-150"
      >
        {/* No placeholder graphic pretending to be food. Twelve of the
            fifty-six meals have no photo yet, and an empty frame is honest
            where a stock picture of someone else's dinner is not. */}
        {!photoFailed && (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={meal.photo}
            alt=""
            className="w-24 h-24 object-cover flex-shrink-0"
            onError={() => setPhotoFailed(true)}
          />
        )}
        <div className="py-3 pr-4 min-w-0 flex-1">
          <p className="text-ink-3 text-caption font-body uppercase tracking-wide">
            {SLOT_LABEL[meal.slot] ?? meal.slot}
          </p>
          <p className="text-ink text-body font-body font-semibold truncate">{meal.name}</p>
          <p className="text-ink-3 text-label font-body tabular-nums mt-0.5">
            {meal.calories} cal · {meal.protein}g protein · {meal.carbs}g carbs · {meal.fats}g fat
          </p>
        </div>
      </button>

      {open && (
        <div className="px-4 pb-4 pt-1 border-t border-white/[0.06]">
          <p className="text-ink-3 text-caption font-body uppercase tracking-wide mb-2">
            What is in it
          </p>
          <ul className="space-y-1 mb-3">
            {meal.ingredients.map((x, i) => (
              <li key={i} className="text-ink-2 text-label font-body">
                <span className="text-ink tabular-nums font-semibold">{x.amount}</span> {x.food}
              </li>
            ))}
          </ul>
          <p className="text-ink-3 text-caption font-body">
            About {meal.prepMinutes} minutes to make.
          </p>
        </div>
      )}
    </div>
  )
}
