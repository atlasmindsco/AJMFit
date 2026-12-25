'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { motion } from 'framer-motion'
import { getCurrentUserId } from '@/lib/current-user'
import { fadeIn } from '@/lib/animations'
import {
  ALLERGENS,
  DEFAULT_PREFERENCES,
  EATING_PATTERNS,
  fetchPreferences,
  hasUncheckableNote,
  savePreferences,
  type Allergen,
  type EatingPattern,
  type FoodPreferences,
} from '@/lib/food-preferences'
import { filterMeals, swapsFor, type Meal, type MealSlot } from '@/lib/meal-library'
import { ingredientsFor } from '@/lib/meal-portions'
import { fetchMealImages } from '@/lib/meal-images'
import { OFF_PLAN_GUIDANCE, SITUATIONS, portionsFor } from '@/lib/portions'
import { fetchNutritionSetup } from '@/lib/nutrition'
import type { Sex } from '@/lib/nutrition-goals'

const SLOTS: Array<{ value: MealSlot; label: string }> = [
  { value: 'breakfast', label: 'Breakfast' },
  { value: 'lunch', label: 'Lunch' },
  { value: 'dinner', label: 'Dinner' },
  { value: 'snack', label: 'Snacks' },
]

export type FoodGuideTab = 'meals' | 'portions' | 'situations'

/**
 * The "what to eat" half of nutrition: meal ideas, portions by hand, and what
 * to do when you are out.
 *
 * It was its own route at /studio/food, reached by a nav item called "Meals"
 * while the item called "Food" went to the tracker at /studio/nutrition. Two
 * labels pointing at each other's destinations, plus a third screen for
 * setting targets. It is a tab now, and the tab lives with the tracker where
 * someone is already thinking about food.
 *
 * The parent owns which tab is showing, so the whole nutrition area has one
 * row of tabs rather than two.
 */
export default function FoodGuide({ tab, onTab }: { tab: FoodGuideTab; onTab: (t: FoodGuideTab) => void }) {
  const [userId, setUserId] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [prefs, setPrefs] = useState<FoodPreferences>(DEFAULT_PREFERENCES)
  // Meal photographs, keyed by meal id. A meal without one simply renders the
  // card it rendered before, so a half-finished set degrades into "some cards
  // have photos" rather than into broken image icons.
  const [mealImages, setMealImages] = useState<Map<string, string>>(new Map())
  const [draft, setDraft] = useState<FoodPreferences>(DEFAULT_PREFERENCES)
  const [editing, setEditing] = useState(false)
  const [saving, setSaving] = useState(false)
  // Set only when the preferences read itself failed. Everything below the
  // preferences card is filtered on an allergy answer, so a read we could not
  // complete must not render as an answer — see the branch that uses this.
  const [loadFailed, setLoadFailed] = useState(false)
  const [sex, setSex] = useState<Sex>('male')
  const [slot, setSlot] = useState<MealSlot>('breakfast')
  const [quickOnly, setQuickOnly] = useState(false)
  const [openSwaps, setOpenSwaps] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    ;(async () => {
      const id = await getCurrentUserId()
      if (!active) return
      setUserId(id)
      if (!id) {
        setLoading(false)
        return
      }
      try {
        // allSettled, not all, because the three reads are not equally
        // important. Preferences decide what is safe to show; the photographs
        // and the sex used for hand portions are decoration by comparison. One
        // Promise.all meant a failed image listing took the allergy answer down
        // with it and left prefs sitting at DEFAULT_PREFERENCES.
        const [prefsRead, setupRead, imagesRead] = await Promise.allSettled([
          fetchPreferences(id),
          fetchNutritionSetup(id),
          // One listing for all 44 rather than a probe per card.
          fetchMealImages(),
        ])
        if (!active) return

        if (prefsRead.status === 'rejected') {
          console.error('[Food] preferences load failed', prefsRead.reason)
          setLoadFailed(true)
          setLoading(false)
          return
        }
        const p = prefsRead.value
        setPrefs(p)
        setDraft(p)
        // Never asked is different from "no restrictions", so open the editor
        // rather than quietly filtering on defaults and calling it personalised.
        if (!p.setAt) setEditing(true)

        if (imagesRead.status === 'fulfilled') setMealImages(imagesRead.value)
        if (setupRead.status === 'fulfilled' && setupRead.value.sex) {
          setSex(setupRead.value.sex as Sex)
        }
      } catch (e) {
        // getCurrentUserId or an import threw. We do not know whose
        // preferences these would be, so the same rule applies.
        console.error('[Food] load failed', e)
        if (active) setLoadFailed(true)
      } finally {
        if (active) setLoading(false)
      }
    })()
    return () => {
      active = false
    }
  }, [])

  const save = useCallback(async () => {
    if (!userId) return
    setSaving(true)
    try {
      await savePreferences(userId, draft)
      setPrefs({ ...draft, setAt: new Date().toISOString() })
      setEditing(false)
    } catch (e) {
      console.error('[Food] save failed', e)
    } finally {
      setSaving(false)
    }
  }, [userId, draft])

  const meals = useMemo(
    () => filterMeals(prefs, { slot, maxPrep: quickOnly ? 10 : undefined }),
    [prefs, slot, quickOnly]
  )

  const toggleAllergen = (a: Allergen) =>
    setDraft((p) => ({
      ...p,
      allergens: p.allergens.includes(a) ? p.allergens.filter((x) => x !== a) : [...p.allergens, a],
    }))

  if (loading) {
    return (
      <div className="min-h-[50vh] flex items-center justify-center">
        <div className="w-8 h-8 border-2 border-white/[0.10] border-t-white/40 rounded-full animate-spin" />
      </div>
    )
  }

  const card = 'bg-surface-raised rounded-card border border-white/[0.06]'

  return (
    <>
      {/* A read we could not complete is not an answer.
          Everything in the meals tab hangs off the allergy answer: the library
          is filtered on it, and the editor writes over it. Rendering the tab on
          DEFAULT_PREFERENCES after a failed read would show an unfiltered
          44-meal library with no allergy note, under a first-time heading, with
          a Save button that erases the real record. So the tab says what
          happened instead. Portions and situations do not read preferences and
          still work below. */}
      {tab === 'meals' && loadFailed && (
        <div className={`${card} p-5`}>
          <p className="font-display font-bold text-ink text-body">
            We could not load your food preferences
          </p>
          <p className="text-ink-3 text-body font-body mt-1.5 leading-relaxed">
            The meal list is filtered on your allergies, so we are not showing it rather than showing
            you something we have not checked. Please reload the page. If it keeps happening, message
            Anthony.
          </p>
          <button
            onClick={() => window.location.reload()}
            className="min-h-tap inline-flex items-center justify-center mt-4 px-5 py-2.5 bg-brand-bluefill text-white font-display font-bold text-label uppercase tracking-[0.12em] rounded-control hover:bg-brand-bluefillhover transition-all"
          >
            Reload
          </button>
        </div>
      )}

      {tab === 'meals' && !loadFailed && (
        <>
          {/* Preferences */}
          <motion.div custom={0} variants={fadeIn} initial="hidden" animate="visible" className={`${card} p-5 mb-4`}>
            {editing ? (
              <>
                <p className="font-display font-bold text-ink text-label">
                  {prefs.setAt ? 'Your food preferences' : 'First, what do you eat?'}
                </p>
                <p className="text-ink-3 text-body font-body mt-0.5 mb-4 leading-relaxed">
                  This filters everything below. Nothing here is shared beyond Anthony.
                </p>

                <label className="block font-display font-semibold text-caption uppercase tracking-[0.15em] text-ink-3 mb-1.5">
                  How you eat
                </label>
                <select
                  value={draft.eatingPattern}
                  onChange={(e) => setDraft((p) => ({ ...p, eatingPattern: e.target.value as EatingPattern }))}
                  className="min-h-tap w-full px-3 py-2.5 mb-4 bg-surface-base border border-white/[0.08] rounded-control font-body text-body text-ink focus:outline-none focus:border-brand-blueink"
                >
                  {EATING_PATTERNS.map((p) => (
                    <option key={p.value} value={p.value}>
                      {p.label}
                    </option>
                  ))}
                </select>

                <label className="block font-display font-semibold text-caption uppercase tracking-[0.15em] text-ink-3 mb-1.5">
                  Allergies
                </label>
                <div className="flex flex-wrap gap-1.5 mb-4">
                  {ALLERGENS.map((a) => {
                    const on = draft.allergens.includes(a.value)
                    return (
                      <button
                        key={a.value}
                        onClick={() => toggleAllergen(a.value)}
                        className={`min-h-tap inline-flex items-center justify-center px-3 py-1.5 rounded-control text-label font-body border transition-colors ${
                          on
                            ? 'bg-brand-orange/10 border-brand-orange/40 text-brand-orange'
                            : 'bg-white/[0.04] border-white/[0.08] text-ink-3 hover:border-white/[0.20]'
                        }`}
                      >
                        {a.label}
                      </button>
                    )
                  })}
                </div>

                <label className="block font-display font-semibold text-caption uppercase tracking-[0.15em] text-ink-3 mb-1.5">
                  Anything else you cannot eat
                </label>
                <input
                  value={draft.allergenNotes}
                  onChange={(e) => setDraft((p) => ({ ...p, allergenNotes: e.target.value }))}
                  placeholder="Kiwi, sulphites"
                  className="min-h-tap w-full px-3 py-2.5 mb-4 bg-white/[0.04] border border-white/[0.08] rounded-control font-body text-body text-ink placeholder:text-ink-4 focus:outline-none focus:border-brand-blueink"
                />

                {/* Added for the meal planner. A like is a reason to choose
                    between days that already hit the numbers -- it can never
                    promote a day that misses them, which is why it sits next
                    to dislikes rather than above the allergy fields. */}
                <label className="block font-display font-semibold text-caption uppercase tracking-[0.15em] text-ink-3 mb-1.5">
                  Foods you love
                </label>
                <input
                  value={draft.likes ?? ''}
                  onChange={(e) => setDraft((p) => ({ ...p, likes: e.target.value }))}
                  placeholder="Chicken and rice, salmon, eggs"
                  className="min-h-tap w-full px-3 py-2.5 mb-4 bg-white/[0.04] border border-white/[0.08] rounded-control font-body text-body text-ink placeholder:text-ink-4 focus:outline-none focus:border-brand-blueink"
                />

                <label className="block font-display font-semibold text-caption uppercase tracking-[0.15em] text-ink-3 mb-1.5">
                  Foods you would rather not eat
                </label>
                <input
                  value={draft.dislikes}
                  onChange={(e) => setDraft((p) => ({ ...p, dislikes: e.target.value }))}
                  placeholder="Tofu, cottage cheese"
                  className="min-h-tap w-full px-3 py-2.5 mb-4 bg-white/[0.04] border border-white/[0.08] rounded-control font-body text-body text-ink placeholder:text-ink-4 focus:outline-none focus:border-brand-blueink"
                />

                <div className="flex gap-2">
                  <button
                    onClick={save}
                    disabled={saving}
                    className="min-h-tap inline-flex items-center justify-center px-5 py-2.5 bg-brand-bluefill text-white font-display font-bold text-label uppercase tracking-[0.12em] rounded-control hover:bg-brand-bluefillhover disabled:opacity-60 transition-all"
                  >
                    {saving ? 'Saving…' : 'Save'}
                  </button>
                  {prefs.setAt && (
                    <button
                      onClick={() => {
                        setDraft(prefs)
                        setEditing(false)
                      }}
                      className="min-h-tap inline-flex items-center justify-center px-5 py-2.5 bg-white/[0.06] text-ink font-display font-bold text-label uppercase tracking-[0.12em] rounded-control hover:bg-white/[0.10] transition-colors"
                    >
                      Cancel
                    </button>
                  )}
                </div>
              </>
            ) : (
              <div className="flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <p className="font-body text-body text-ink">
                    {EATING_PATTERNS.find((p) => p.value === prefs.eatingPattern)?.label}
                    {prefs.allergens.length > 0 && (
                      <>
                        {' · no '}
                        {prefs.allergens
                          .map((a) => ALLERGENS.find((x) => x.value === a)?.label.toLowerCase())
                          .join(', ')}
                      </>
                    )}
                  </p>
                  {prefs.dislikes.trim() && (
                    <p className="text-ink-3 text-label font-body mt-0.5">Avoiding: {prefs.dislikes}</p>
                  )}
                </div>
                <button
                  onClick={() => setEditing(true)}
                  className="min-h-tap inline-flex items-center justify-center shrink-0 px-3 py-1.5 text-label font-display font-semibold uppercase tracking-wide rounded bg-white/[0.08] text-ink hover:bg-white/[0.12] transition-colors"
                >
                  Change
                </button>
              </div>
            )}
          </motion.div>

          {/* A free-text allergy note cannot be matched against meal tags, so
              the list below is NOT filtered on it. Saying so is the only
              honest option: silently filtering on the structured fields and
              presenting the result as safe is how someone gets hurt. */}
          {!editing && hasUncheckableNote(prefs) && (
            <div className="mb-4 p-4 rounded-card bg-brand-orange/[0.06] border border-brand-orange/20">
              <p className="font-body text-body text-ink leading-relaxed">
                You told us about <span className="font-semibold">{prefs.allergenNotes}</span>. We cannot check
                the meals below against that automatically, so please read the ingredients yourself. Anthony
                can see this note too.
              </p>
            </div>
          )}

          {/* Meal type.
              These were 12px medium text at 60% opacity on a 5% tint — the
              unselected ones barely registered as buttons, let alone as the
              thing that switches the whole list. Reported as "really hard to
              see". Now bold, uppercase, full-strength navy, on a tint with a
              border, and bigger tap targets. */}
          <div className="flex flex-wrap items-center gap-2 mb-4">
            {SLOTS.map((s) => (
              <button
                key={s.value}
                onClick={() => setSlot(s.value)}
                aria-pressed={slot === s.value}
                className={`min-h-tap inline-flex items-center justify-center px-4 py-2.5 rounded-control text-label font-display font-bold uppercase tracking-wide border transition-colors ${
                  slot === s.value
                    ? 'bg-brand-bluefill border-brand-blue text-white shadow-sm'
                    : 'bg-surface-raised border-white/[0.14] text-ink hover:border-white/[0.22] hover:bg-white/[0.06]'
                }`}
              >
                {s.label}
              </button>
            ))}
            <button
              onClick={() => setQuickOnly((q) => !q)}
              aria-pressed={quickOnly}
              className={`min-h-tap inline-flex items-center justify-center ml-auto px-4 py-2.5 rounded-control text-label font-display font-bold uppercase tracking-wide border transition-colors ${
                quickOnly
                  ? 'bg-brand-bluefill border-brand-bluefill text-white shadow-sm'
                  : 'bg-surface-raised border-white/[0.14] text-ink hover:border-white/[0.22] hover:bg-white/[0.06]'
              }`}
            >
              10 min or less
            </button>
          </div>

          {/* Meals */}
          {meals.length === 0 ? (
            <div className={`${card} p-8 text-center`}>
              <p className="font-body text-body text-ink">
                Nothing in the library matches that combination yet.
              </p>
              <p className="text-ink-3 text-body font-body mt-1.5">
                Message Anthony and he will put some options together for you.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {meals.map((m) => (
                <MealCard
                  imageUrl={mealImages.get(m.id) ?? null}
                  key={m.id}
                  meal={m}
                  prefs={prefs}
                  open={openSwaps === m.id}
                  onToggle={() => setOpenSwaps(openSwaps === m.id ? null : m.id)}
                />
              ))}
            </div>
          )}
        </>
      )}

      {tab === 'portions' && (
        <>
          <motion.div custom={0} variants={fadeIn} initial="hidden" animate="visible" className={`${card} p-5 mb-4`}>
            <p className="font-display font-bold text-ink text-body">Your hand is the measuring cup</p>
            <p className="text-ink-3 text-body font-body mt-1 mb-4 leading-relaxed">
              Your hand scales with you, travels with you, and works in a restaurant. These are approximate on
              purpose. Getting roughly right every day beats getting exactly right for a week.
            </p>
            <div className="space-y-2.5">
              {portionsFor(sex).map((p) => (
                <div
                  key={p.component}
                  className="flex items-start gap-4 p-3.5 rounded-control bg-white/[0.04] border border-white/[0.06]"
                >
                  <div className="min-w-0 flex-1">
                    <p className="font-display font-bold text-ink text-label">{p.component}</p>
                    <p className="text-ink-3 text-label font-body mt-0.5">{p.note}</p>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="font-body font-semibold text-ink text-label">{p.perMeal}</p>
                    <p className="text-ink-3 text-caption font-body">per meal</p>
                  </div>
                </div>
              ))}
            </div>
          </motion.div>

          <motion.div custom={1} variants={fadeIn} initial="hidden" animate="visible" className={`${card} p-5`}>
            <p className="font-display font-bold text-ink text-label">Building a plate</p>
            <p className="text-ink-3 text-body font-body mt-1 mb-3 leading-relaxed">
              Protein first, then vegetables, then carbs, then fats. In that order, every time. Most people who
              struggle are not eating too much of everything, they are eating too little protein and too much of
              the last two.
            </p>
          </motion.div>
        </>
      )}

      {tab === 'situations' && (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-4">
            {SITUATIONS.map((s, i) => (
              <motion.div
                key={s.id}
                custom={i}
                variants={fadeIn}
                initial="hidden"
                animate="visible"
                className={`${card} p-5`}
              >
                <p className="font-display font-bold text-ink text-label mb-2.5">{s.title}</p>
                <ul className="space-y-1.5">
                  {s.rules.map((r) => (
                    <li key={r} className="flex gap-2 text-ink-3 text-label font-body leading-relaxed">
                      <span className="text-brand-blueink shrink-0">•</span>
                      <span>{r}</span>
                    </li>
                  ))}
                </ul>
              </motion.div>
            ))}
          </div>

          <div className="p-5 rounded-card bg-brand-blue/[0.05] border border-brand-blue/20">
            <p className="font-display font-bold text-ink text-label mb-2.5">If you went off plan</p>
            <ul className="space-y-1.5">
              {OFF_PLAN_GUIDANCE.map((g) => (
                <li key={g} className="flex gap-2 text-ink-2 text-label font-body leading-relaxed">
                  <span className="text-brand-blueink shrink-0">•</span>
                  <span>{g}</span>
                </li>
              ))}
            </ul>
          </div>
        </>
      )}
    </>
  )
}

function MealCard({
  meal,
  prefs,
  open,
  imageUrl,
  onToggle,
}: {
  meal: Meal
  prefs: FoodPreferences
  open: boolean
  /** The photograph, when one has been uploaded for this meal. */
  imageUrl: string | null
  onToggle: () => void
}) {
  const swaps = open ? swapsFor(meal, prefs) : []
  const portions = ingredientsFor(meal.id)
  return (
    <div className="bg-surface-raised rounded-card border border-white/[0.06] overflow-hidden">
      {/* The photograph, when there is one. A meal without a picture keeps the
          card it had before rather than showing a placeholder, so a
          half-finished set reads as "some have photos" instead of broken. */}
      {imageUrl && (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={imageUrl}
          alt=""
          loading="lazy"
          className="w-full h-36 object-cover bg-white/[0.04]"
        />
      )}
      <div className="p-4">
      <div className="flex items-start justify-between gap-3">
        <p className="font-body font-semibold text-ink text-label leading-snug">{meal.name}</p>
        <span className="shrink-0 text-ink-3 text-caption font-body">
          {meal.prep === 0 ? 'no prep' : `${meal.prep} min`}
        </span>
      </div>
      <div className="flex items-center gap-3 mt-2.5">
        <span className="font-display font-bold text-ink text-label">{meal.calories} cal</span>
        <span className="text-brand-blueink text-label font-body font-semibold">{meal.protein}g protein</span>
      </div>

      {/* How much of each thing. The card used to give a name and a macro line
          and leave the client to guess whether that meant a small pot of
          yoghurt or a large one — and the macros beside it only hold at one
          portion size. These are the amounts those numbers are computed FROM,
          so the two cannot disagree. */}
      {portions.length > 0 && (
        <ul className="mt-2.5 space-y-1">
          {portions.map((x, i) => (
            <li key={i} className="flex items-baseline gap-2 text-label font-body">
              <span className="font-display font-bold text-ink shrink-0 tabular-nums">{x.amount}</span>
              <span className="text-ink-2 leading-snug">{x.food}</span>
            </li>
          ))}
        </ul>
      )}
      <button
        onClick={onToggle}
        className="min-h-tap inline-flex items-center justify-center mt-2.5 text-ink-3 hover:text-ink text-label font-body underline underline-offset-2 transition-colors"
      >
        {open ? 'Hide swaps' : 'Swap this'}
      </button>
      {open && (
        <div className="mt-2.5 pt-2.5 border-t border-white/[0.06] space-y-1.5">
          {swaps.length === 0 ? (
            <p className="text-ink-3 text-body font-body">No close match in your list yet.</p>
          ) : (
            swaps.map((s) => (
              <div key={s.id} className="flex items-baseline justify-between gap-3">
                <span className="text-ink-2 text-label font-body leading-snug">{s.name}</span>
                <span className="shrink-0 text-ink-3 text-caption font-body">
                  {s.calories} cal · {s.protein}g
                </span>
              </div>
            ))
          )}
        </div>
      )}
      </div>
    </div>
  )
}
