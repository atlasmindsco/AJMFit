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
import { MEAL_SHAPES, type Caveat } from '@/lib/meal-plan'
import type { SavedPlan } from '@/lib/meal-plan-store'
import type { MacroTargets } from '@/lib/nutrition'

type Learned = {
  more: Array<{ mealId: string; name: string; fromSwap: boolean }>
  less: Array<{ mealId: string; name: string; fromSwap: boolean }>
}

type PlanSummary = {
  id: string
  createdAt: string
  ageDays: number
  targets: MacroTargets
  totals: MacroTargets
  mealCount: number
  names: string[]
  isCurrent: boolean
}

type TargetMove = {
  macro: 'calories' | 'protein' | 'carbs' | 'fats'
  was: number
  now: number
  by: number
  unit: 'cal' | 'g'
}

/* Words, not multipliers. "Half" reads; "0.5x" is a sum the client has to do. */
const SERVING_LABEL: Record<number, string> = {
  0.5: 'Half',
  0.75: 'Three quarters',
  1: 'Normal',
  1.25: 'A bit more',
  1.5: 'Half again',
  2: 'Double',
}

const MACRO_WORD: Record<TargetMove['macro'], string> = {
  calories: 'Calories',
  protein: 'Protein',
  carbs: 'Carbs',
  fats: 'Fat',
}

/* Plain words. A date is harder to read than "3 days ago" for something this
   recent, and by construction these are all recent. */
const whenWas = (ageDays: number) =>
  ageDays === 0
    ? 'Saved today'
    : ageDays === 1
      ? 'Saved yesterday'
      : 'Saved ' + ageDays + ' days ago'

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
  swaps: Array<{ mealId: string; name: string; calories: number; protein: number }>
  servingFactor: number
  servingChoices: number[]
}

type Day = {
  meals: ScreenMeal[]
  totals: MacroTargets
  targets: MacroTargets
  gap: MacroTargets
  withinTolerance: boolean
  limitedBy: 'nothing' | 'shape' | 'library'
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
  const [shape, setShape] = useState<string>('3+2')
  /* Swaps are held here and REPLAYED to the server on every call, because the
     server holds no session for a half-edited day. It rebuilds the variant and
     re-applies them, checking each one again. Keeping them client-side is what
     lets the browser never be trusted with a number. */
  const [swaps, setSwaps] = useState<Array<{ index: number; mealId: string }>>([])
  /* Replayed with the swaps on every call, for the same reason: the server
     holds no session for a half-edited day, so it rebuilds and reapplies. */
  const [servings, setServings] = useState<Array<{ index: number; factor: number }>>([])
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
      setMoved(data.moved ?? [])
      setHistory(data.history ?? [])
      setLearned(data.learned ?? { more: [], less: [] })
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load your plan')
    } finally {
      setLoading(false)
    }
  }, [fallbackTargets])

  useEffect(() => {
    void load()
  }, [load])

  /* The browser sends ITS OWN date, because this request is handled on a
     server whose clock is UTC. lib/plan-logging.ts checks it is within a day
     of the server's own, which is as much as a forged value could ever move
     a meal. */
  const [logged, setLogged] = useState<string[]>([])
  const [logNote, setLogNote] = useState<string | null>(null)

  const localDate = () => {
    const d = new Date()
    const p = (n: number) => String(n).padStart(2, '0')
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
  }

  const log = async (mealIndex?: number) => {
    setWorking(true)
    setLogNote(null)
    try {
      const res = await fetch('/api/meal-plan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        /* The SIZES go with it, and leaving them out was a real bug for as long
           as this line existed: the server rebuilds the day from the variant,
           the shape, the swaps and the sizes, so a request without the sizes
           rebuilds every meal at the library's own portion. A client who set a
           meal to Double and pressed Log this meal would have had the single
           portion written to their log -- the plan and the log disagreeing,
           which is the one thing phase 5 was built to prevent. */
        body: JSON.stringify({
          action: 'log',
          variant,
          shape,
          swaps,
          servings,
          date: localDate(),
          ...(mealIndex === undefined ? {} : { mealIndex }),
        }),
      })
      const data = await res.json()
      if (!res.ok) {
        setLogNote(data.error ?? 'Could not add this to your log.')
        return
      }
      setLogged((prev) => prev.concat((data.logged ?? []).map((l: { foodName: string }) => l.foodName)))
      setLogNote(
        data.logged?.length === 1
          ? `Added ${data.logged[0].foodName} to today's log.`
          : `Added ${data.logged?.length ?? 0} meals to today's log.`
      )
    } catch {
      setLogNote('Could not reach the server.')
    } finally {
      setWorking(false)
    }
  }

  const [history, setHistory] = useState<PlanSummary[]>([])
  const [replaced, setReplaced] = useState<{ id: string; createdAt: string } | null>(null)
  const [moved, setMoved] = useState<TargetMove[]>([])
  const [showHistory, setShowHistory] = useState(false)

  /* Going back saves a COPY of the old plan rather than moving a pointer, so
     the plan being replaced survives too and going back is itself undoable.
     reusePlan keeps the targets the plan was BUILT for, which is why the
     "your numbers changed" message reappears afterwards -- that is accurate,
     not a bug: an older plan really was built for older numbers. */
  const goBackTo = async (planId: string) => {
    setWorking(true)
    try {
      const res = await fetch('/api/meal-plan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'reuse', planId }),
      })
      const data = await res.json()
      if (!res.ok) {
        setError(data.error ?? 'Could not switch to that plan.')
        return
      }
      await load()
      setShowHistory(false)
    } catch {
      setError('Could not reach the server.')
    } finally {
      setWorking(false)
    }
  }

  const [learned, setLearned] = useState<Learned>({ more: [], less: [] })

  const tellUs = async (mealId: string, verdict: 'more' | 'less') => {
    setWorking(true)
    try {
      const res = await fetch('/api/meal-plan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'feedback', mealId, verdict }),
      })
      if (!res.ok) {
        const data = await res.json()
        setError(data.error ?? 'Could not save that.')
        return
      }
      await load()
    } catch {
      setError('Could not reach the server.')
    } finally {
      setWorking(false)
    }
  }

  /* The undo. A preference a client cannot take back is a trap, which is why
     this exists before the buttons that create one. */
  const clearVerdict = async (mealId: string) => {
    setWorking(true)
    try {
      const res = await fetch('/api/meal-plan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'clear-feedback', mealId }),
      })
      if (!res.ok) {
        const data = await res.json()
        setError(data.error ?? 'Could not undo that.')
        return
      }
      await load()
    } catch {
      setError('Could not reach the server.')
    } finally {
      setWorking(false)
    }
  }

  const run = async (
    action: 'build' | 'save',
    v: number,
    nextShape = shape,
    nextSwaps = swaps,
    nextServings = servings
  ) => {
    setWorking(true)
    setError(null)
    setJustSaved(false)
    try {
      const res = await fetch('/api/meal-plan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action,
          variant: v,
          shape: nextShape,
          swaps: nextSwaps,
          servings: nextServings,
        }),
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
        /* The banner's arithmetic is cleared with it. Leaving moved populated
           left the list of changed numbers on screen underneath a plan that
           had just been built FOR those numbers. */
        setMoved([])
        setJustSaved(true)
        setReplaced(data.replaced ?? null)
        /* The list the client can go back to has just gained an entry, and
           the cheapest correct way to know its shape is to ask. */
        void load()
      }
      setVariant(v)
      setShape(nextShape)
      setLogNote(null)
      setLogged([])
      setSwaps(nextSwaps)
      setServings(nextServings)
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
          {/* Spelled out macro by macro, from the server's arithmetic. The old
              version named only calories and protein, which meant a client
              whose carbs or fat target moved read a message that did not
              mention the thing that moved. */}
          <ul className="mb-3">
            {moved.map((m) => (
              <li key={m.macro} className="text-ink-2 text-label font-body leading-relaxed">
                {MACRO_WORD[m.macro]} went {m.by > 0 ? 'up' : 'down'} by{' '}
                <span className="tabular-nums">
                  {Math.abs(m.by).toLocaleString()}
                  {m.unit === 'g' ? 'g' : ' cal'}
                </span>{' '}
                <span className="text-ink-3 tabular-nums">
                  ({m.was.toLocaleString()} → {m.now.toLocaleString()})
                </span>
              </li>
            ))}
          </ul>
          <p className="text-ink-3 text-caption font-body mb-3">
            Your current plan stays saved either way. Nothing here deletes it.
          </p>
          <button
            onClick={() => void run('save', 0, shape, [], [])}
            disabled={working || !canBuild}
            className="min-h-tap inline-flex items-center justify-center px-4 py-2 bg-brand-bluefill hover:bg-brand-bluefillhover text-white text-label font-body rounded-control disabled:opacity-50 transition-colors duration-200"
          >
            Build me a plan for the new numbers
          </button>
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

      {/* How many times a day they eat. Asked here rather than in a
          questionnaire, because it is the one preference that changes the
          shape of the answer and the client can see the answer change. */}
      {!blocked && canBuild && (
        <div className="bg-surface-raised rounded-card border border-white/[0.06] p-5 mb-4">
          <p className="text-ink-3 text-caption font-body uppercase tracking-wide mb-3">
            How many times a day do you eat?
          </p>
          <div className="flex flex-wrap gap-2">
            {MEAL_SHAPES.map((s) => (
              <button
                key={s.value}
                onClick={() => void run('build', 0, s.value, [], [])}
                disabled={working}
                className={`min-h-tap inline-flex items-center justify-center px-3 py-2 text-label font-body rounded-control border transition-colors duration-150 disabled:opacity-50 ${
                  shape === s.value
                    ? 'bg-brand-blue/15 border-brand-blue/50 text-ink'
                    : 'bg-surface-raised border-white/[0.10] text-ink-2 hover:border-white/[0.22]'
                }`}
              >
                {s.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {!blocked && canBuild && (
        <div className="flex flex-wrap gap-2 mb-6">
          <button
            onClick={() => void run('build', 0, shape, [], [])}
            disabled={working}
            className="min-h-tap inline-flex items-center justify-center px-4 py-2 bg-brand-bluefill text-white text-label font-display font-bold uppercase tracking-wide rounded-control hover:bg-brand-bluefillhover disabled:opacity-50 transition-colors duration-200"
          >
            {working ? 'Working…' : day ? 'Start again' : 'Build my meal plan'}
          </button>
          {day && (
            <>
              <button
                onClick={() => void run('build', variant + 1, shape, [], [])}
                disabled={working}
                className="min-h-tap inline-flex items-center justify-center px-4 py-2 bg-surface-raised border border-white/[0.10] text-ink text-label font-body rounded-control hover:border-white/[0.22] disabled:opacity-50 transition-colors duration-200"
              >
                Show me another
              </button>
              <button
                onClick={() => void run('save', variant)}
                disabled={working}
                className="min-h-tap inline-flex items-center justify-center px-4 py-2 bg-surface-raised border border-white/[0.10] text-ink text-label font-body rounded-control hover:border-white/[0.22] disabled:opacity-50 transition-colors duration-200"
              >
                Save this one
              </button>
              <button
                onClick={() => void log()}
                disabled={working}
                className="min-h-tap inline-flex items-center justify-center px-4 py-2 bg-surface-raised border border-white/[0.10] text-ink text-label font-body rounded-control hover:border-white/[0.22] disabled:opacity-50 transition-colors duration-200"
              >
                Log today&rsquo;s plan
              </button>
            </>
          )}
        </div>
      )}

      {/* What actually landed in the log, in the app's own words. A refusal
          names the meals that were already there rather than saying no. */}
      {logNote && (
        <p className="text-ink-2 text-label font-body mb-4">{logNote}</p>
      )}

      {/* Every plan ever saved is still there -- a save inserts, nothing is
          deleted and there is no pruning job. This is the way back to one the
          client liked, which is the other half of "we did not destroy it".
          Going back saves a COPY, so going back is itself undoable. */}
      {history.length > 1 && (
        <div className="bg-surface-raised rounded-card border border-white/[0.06] p-5 mb-4">
          <button
            onClick={() => setShowHistory((v) => !v)}
            className="min-h-tap inline-flex items-center justify-center text-ink-2 text-label font-body hover:text-ink transition-colors duration-150"
          >
            {showHistory ? 'Hide' : 'Show'} your earlier plans ({history.length - 1})
          </button>
          {showHistory && (
            <div className="mt-4 space-y-3">
              {history
                .filter((h) => !h.isCurrent)
                .map((h) => (
                  <div
                    key={h.id}
                    className="border border-white/[0.06] rounded-control p-3 flex items-start justify-between gap-3"
                  >
                    <div>
                      <p className="text-ink text-label font-body">{whenWas(h.ageDays)}</p>
                      <p className="text-ink-3 text-caption font-body tabular-nums">
                        {h.totals.calories.toLocaleString()} cal · {h.totals.protein}g protein ·{' '}
                        {h.mealCount} meals
                      </p>
                      <p className="text-ink-4 text-caption font-body mt-1">
                        {h.names.join(' · ')}
                      </p>
                    </div>
                    <button
                      onClick={() => void goBackTo(h.id)}
                      disabled={working}
                      className="min-h-tap inline-flex items-center justify-center shrink-0 px-3 py-2 text-label font-body bg-surface-raised border border-white/[0.10] text-ink rounded-control hover:border-white/[0.22] disabled:opacity-50 transition-colors duration-150"
                    >
                      Use this one
                    </button>
                  </div>
                ))}
            </div>
          )}
        </div>
      )}

      {/* Everything the app has picked up, in one place, with a way to undo
          each line. Shown rather than applied quietly: this is the only part of
          the planner that changes what a client is offered based on what they
          did before, and they should be able to read it and disagree.

          Said plainly on the panel: it nudges the order, it does not hide food,
          and it is not an allergy. Allergies come from the allergy question and
          from nowhere else. */}
      {(learned.more.length > 0 || learned.less.length > 0) && (
        <div className="bg-surface-raised rounded-card border border-white/[0.06] p-5 mb-4">
          <p className="text-ink-3 text-caption font-body uppercase tracking-wide mb-3">
            What you&rsquo;ve told us
          </p>
          <p className="text-ink-3 text-caption font-body mb-4 leading-relaxed">
            This moves meals up and down the list. It never hides food, and it is not
            an allergy — those come from the allergy question only.
          </p>
          {(['more', 'less'] as const).map((k) =>
            learned[k].length === 0 ? null : (
              <div key={k} className="mb-3">
                <p className="text-ink-2 text-label font-body mb-2">
                  {k === 'more' ? 'More of these' : 'Less of these'}
                </p>
                <div className="space-y-2">
                  {learned[k].map((item) => (
                    <div
                      key={item.mealId}
                      className="flex items-start justify-between gap-3 border border-white/[0.06] rounded-control p-3"
                    >
                      <div>
                        <p className="text-ink text-label font-body">{item.name}</p>
                        {item.fromSwap && (
                          <p className="text-ink-4 text-caption font-body mt-1">
                            Picked up because you swapped it out, so it counts for less.
                          </p>
                        )}
                      </div>
                      <button
                        onClick={() => void clearVerdict(item.mealId)}
                        disabled={working}
                        className="min-h-tap inline-flex items-center justify-center shrink-0 px-3 py-2 text-label font-body bg-surface-raised border border-white/[0.10] text-ink-2 rounded-control hover:border-white/[0.22] disabled:opacity-50 transition-colors duration-150"
                      >
                        Forget this
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )
          )}
        </div>
      )}

      {justSaved && (
        <p className="text-ink-3 text-label font-body mb-4">
          Saved. This is your plan now.
          {replaced ? ' Your previous plan is still in your earlier plans below.' : ''}
        </p>
      )}

      {/* What the generator could not do, said plainly rather than hidden
          behind a number that looks fine. */}
      {/* Short because of how they chose to eat, not because the library ran
          out. Those call for different things and saying the wrong one sends
          somebody looking for a fix in the wrong place. */}
      {day?.limitedBy === 'shape' && (
        <div className="bg-state-warning/10 border border-state-warning/40 rounded-card p-4 mb-4">
          <p className="text-ink-2 text-label font-body leading-relaxed">
            This is as much food as {MEAL_SHAPES.find((s) => s.value === shape)?.label.toLowerCase() ?? 'this many meals'} can
            hold for your numbers. Adding a meal or a snack would close the gap.
          </p>
        </div>
      )}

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
              <MealCard
                key={`${m.mealId}-${i}`}
                meal={m}
                onSwap={(mealId) =>
                  /* The sizes go with it. applySwaps rebuilds the day and
                     resets every meal to the library's portion, so keeping
                     them here would send sizes the server is about to drop. */
                  void run('build', variant, shape, [...swaps, { index: i, mealId }], [])
                }
                onResize={(factor) =>
                  void run('build', variant, shape, swaps, [
                    ...servings.filter((x) => x.index !== i),
                    { index: i, factor },
                  ])
                }
                onLog={() => void log(i)}
                alreadyInLog={logged.includes(m.name)}
                onVerdict={(v) => void tellUs(m.mealId, v)}
                verdict={
                  learned.more.some((x) => x.mealId === m.mealId)
                    ? 'more'
                    : learned.less.some((x) => x.mealId === m.mealId)
                      ? 'less'
                      : null
                }
              />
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
function MealCard({
  meal,
  onSwap,
  onLog,
  onResize,
  onVerdict,
  verdict,
  alreadyInLog = false,
}: {
  meal: ScreenMeal
  onSwap?: (mealId: string) => void
  onLog?: () => void
  onResize?: (factor: number) => void
  onVerdict?: (v: 'more' | 'less') => void
  verdict?: 'more' | 'less' | null
  alreadyInLog?: boolean
}) {
  const [open, setOpen] = useState(false)
  const [photoFailed, setPhotoFailed] = useState(false)

  return (
    <div className="bg-surface-raised rounded-card border border-white/[0.06] overflow-hidden">
      <button
        onClick={() => setOpen((o) => !o)}
        className="min-h-tap w-full flex items-stretch gap-4 text-left hover:bg-white/[0.02] transition-colors duration-150"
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

          {/* Swapping one meal does not rebuild the day. The rest stays as it
              was and the totals above recompute, which is the whole point:
              disliking one dinner should not cost somebody the breakfast they
              were happy with. */}
          {/* Two buttons, no stars. A five-point scale invites a client to
              express a confidence they do not have about a meal they ate once.
              What this does is written on the panel further down, because a
              preference the app acts on and does not disclose is one the client
              cannot correct. */}
          {onVerdict && (
            <div className="flex flex-wrap gap-2 mt-4">
              <button
                onClick={() => onVerdict('more')}
                className={`min-h-tap inline-flex items-center justify-center px-3 py-2 text-label font-body rounded-control border transition-colors duration-150 ${
                  verdict === 'more'
                    ? 'bg-brand-blue/15 border-brand-blue/50 text-ink'
                    : 'bg-surface-raised border-white/[0.10] text-ink-2 hover:border-white/[0.22]'
                }`}
              >
                More of this
              </button>
              <button
                onClick={() => onVerdict('less')}
                className={`min-h-tap inline-flex items-center justify-center px-3 py-2 text-label font-body rounded-control border transition-colors duration-150 ${
                  verdict === 'less'
                    ? 'bg-state-warning/15 border-state-warning/50 text-ink'
                    : 'bg-surface-raised border-white/[0.10] text-ink-2 hover:border-white/[0.22]'
                }`}
              >
                Not for me
              </button>
            </div>
          )}

          {onLog && (
            <button
              onClick={() => onLog()}
              disabled={alreadyInLog}
              className="min-h-tap inline-flex items-center justify-center mt-4 px-3 py-2 text-label font-body bg-surface-raised border border-white/[0.10] text-ink rounded-control hover:border-white/[0.22] disabled:opacity-40 transition-colors duration-150"
            >
              {alreadyInLog ? 'In your log' : 'Log this meal'}
            </button>
          )}
          {/* How much of it they are having. The calorie figure under each
              size is the real one for that size, so the choice is made on the
              number rather than on a multiplier the client has to apply in
              their head. */}
          {onResize && meal.servingChoices.length > 0 && (
            <>
              <p className="text-ink-3 text-caption font-body uppercase tracking-wide mt-4 mb-2">
                How much
              </p>
              <div className="flex flex-wrap gap-2">
                {meal.servingChoices.map((f) => {
                  const atThisSize = Math.round((meal.calories / meal.servingFactor) * f)
                  return (
                    <button
                      key={f}
                      onClick={() => onResize(f)}
                      disabled={f === meal.servingFactor}
                      className={`min-h-tap inline-flex items-center justify-center px-3 py-2 text-label font-body rounded-control border transition-colors duration-150 ${
                        f === meal.servingFactor
                          ? 'bg-brand-blue/15 border-brand-blue/50 text-ink'
                          : 'bg-surface-raised border-white/[0.10] text-ink-2 hover:border-white/[0.22]'
                      }`}
                    >
                      {SERVING_LABEL[f] ?? `${f}x`}
                      <span className="text-ink-3 tabular-nums"> · {atThisSize} cal</span>
                    </button>
                  )
                })}
              </div>
            </>
          )}

          {meal.swaps.length > 0 && onSwap && (
            <>
              <p className="text-ink-3 text-caption font-body uppercase tracking-wide mt-4 mb-2">
                Swap it for
              </p>
              <div className="flex flex-wrap gap-2">
                {meal.swaps.map((sw) => (
                  <button
                    key={sw.mealId}
                    onClick={() => onSwap(sw.mealId)}
                    className="min-h-tap inline-flex items-center justify-start px-3 py-2 text-label font-body text-left bg-surface-raised border border-white/[0.10] rounded-control hover:border-white/[0.22] transition-colors duration-150"
                  >
                    <span className="text-ink">{sw.name}</span>
                    <span className="text-ink-3 tabular-nums">
                      {' '}
                      · {sw.calories} cal · {sw.protein}g
                    </span>
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
      )}
    </div>
  )
}
