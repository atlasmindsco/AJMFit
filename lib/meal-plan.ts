/**
 * Assemble one day of meals that hits a client's own numbers.
 *
 * WHY THIS EXISTS. A client asked Anthony for a customised meal plan. Every
 * part needed to answer that already existed -- 56 meals with macros,
 * ingredients in grams, allergen tags and pattern tags, plus per-client macro
 * targets -- and nothing put them together. The coach was left doing by hand
 * what the data could do in a second.
 *
 * AND WHY IT IS A DAY, NOT A SEVEN-DAY PRESCRIPTION. lib/meal-library.ts opens
 * by saying it is "deliberately not a meal plan", and the reasoning is good:
 * "Fixed seven-day plans assume a client will eat what they are told, for
 * weeks, including the parts they dislike and the meals they cannot make on a
 * Tuesday; adherence collapses and the client concludes they failed." That
 * argument is not overturned here, it is honoured:
 *
 *   - one day, regenerable, not a locked month
 *   - every meal ships WITH its swaps attached, so choice survives contact
 *     with the page rather than requiring the client to ask for an alternative
 *   - the summary calls it a starting point, because that is what it is
 *
 * WHAT IT REFUSES TO DO. Two of the sixteen active clients' situations make an
 * auto-generated plan a lie rather than a service, and this module returns a
 * refusal instead of a plan in both:
 *
 *   - Seven of sixteen clients sit on 2000/150/250/70, the exact column
 *     defaults from 0000_base_tables.sql. Nobody worked those out for them. A
 *     plan built on a placeholder looks personal and is not, which is the
 *     thing the brief means by never reporting what was not collected.
 *   - Nought of sixteen have recorded an allergen and only two have ever
 *     opened the form. Generating somebody's food without having asked what
 *     they cannot eat is the one version of this feature that can hurt them.
 *
 * Both refusals name the fix. Neither is a dead end.
 */

import { hasUncheckableNote, type FoodPreferences } from '@/lib/food-preferences'
import { filterMeals, swapsFor, type Meal, type MealSlot } from '@/lib/meal-library'
import { ingredientsFor, type Portion } from '@/lib/meal-portions'
import type { MacroTargets } from '@/lib/nutrition'

/**
 * The column defaults in 0000_base_tables.sql, which is what a client who has
 * never been through nutrition setup is sitting on. Kept here as data rather
 * than inline numbers so the check and the explanation cannot drift apart.
 */
export const FACTORY_TARGETS: MacroTargets = {
  calories: 2000,
  protein: 150,
  carbs: 250,
  fats: 70,
}

export type BlockerKind = 'placeholder_targets' | 'allergies_never_asked'

export interface Refusal {
  blocked: BlockerKind
  /** One sentence, for a coach, in plain words. */
  headline: string
  /** The specific next action that clears it. */
  whatToDo: string
}

export function isRefusal(x: DayPlan | Refusal): x is Refusal {
  return 'blocked' in x
}

/**
 * Sitting on every single factory default at once.
 *
 * All four, not any one. A real calculation landing on 2000 calories is
 * plausible; landing on 2000 AND 150 AND 250 AND 70 is the database speaking,
 * not a dietitian.
 */
export function onPlaceholderTargets(t: MacroTargets): boolean {
  return (
    Math.round(t.calories) === FACTORY_TARGETS.calories &&
    Math.round(t.protein) === FACTORY_TARGETS.protein &&
    Math.round(t.carbs) === FACTORY_TARGETS.carbs &&
    Math.round(t.fats) === FACTORY_TARGETS.fats
  )
}

/**
 * Never been asked about allergies.
 *
 * An empty allergen list means one of two very different things -- "I have no
 * allergies" or "nobody ever asked me" -- and only setAt tells them apart. A
 * client who answered the form and ticked nothing is safe to cook for. A
 * client who never opened it is not, and the difference is the whole reason
 * food_prefs_set_at exists.
 */
export function allergiesNeverAsked(prefs: FoodPreferences): boolean {
  return prefs.setAt === null
}

export function blockersFor(targets: MacroTargets, prefs: FoodPreferences): Refusal | null {
  if (onPlaceholderTargets(targets)) {
    return {
      blocked: 'placeholder_targets',
      headline:
        'These are the app’s placeholder numbers, not this client’s — 2,000 calories with 150/250/70 is what every account starts on.',
      whatToDo:
        'Work out their actual targets first (nutrition setup, or set them yourself on their page). A plan built on these would have their name on somebody else’s numbers.',
    }
  }
  if (allergiesNeverAsked(prefs)) {
    return {
      blocked: 'allergies_never_asked',
      headline: 'This client has never been asked what they cannot eat.',
      whatToDo:
        'Get the food preferences form answered first — it takes under a minute. An empty allergy list here means nobody asked, not that there is nothing to avoid.',
    }
  }
  return null
}

/**
 * Something true about this day that the day itself cannot show.
 *
 * Not warnings in the "are you sure?" sense -- these are facts about how much
 * the safety of the plan can be trusted, and both of them exist because the
 * filtering underneath is only as good as what it was given.
 */
export interface Caveat {
  kind: 'coach_recorded_allergies' | 'unmatched_allergy_note'
  text: string
}

export interface PlannedMeal {
  meal: Meal
  ingredients: Portion[]
  /** Alternatives at a similar calorie and protein cost, attached up front. */
  swaps: Meal[]
}

export interface DayPlan {
  meals: PlannedMeal[]
  totals: MacroTargets
  /** Signed difference from target: positive means the day is over. */
  gap: MacroTargets
  /** Calories and protein both inside TOLERANCE. */
  withinTolerance: boolean
  /** How many meals the library could offer for this client at all. */
  choicesConsidered: number
  /**
   * Why the day stopped short, when it did.
   *
   * 'nothing' — it landed, or it is close enough to fix with a portion.
   * 'library' — every remaining meal would make the day WORSE, so no amount
   * of picking fixes it. This happens for real: a client on 3,200 calories and
   * 134g protein cannot be fed from a library of protein-dense meals without
   * blowing past the protein, and the answer is bigger meals or hand-raised
   * portions, not another shuffle. Saying "adjust a portion" there would send
   * a coach looking for a fix that does not exist.
   */
  limitedBy: 'nothing' | 'library'
  /** What the coach has to know before this goes to the client. */
  caveats: Caveat[]
}

/** A day is close enough when calories and protein are both inside a tenth. */
export const TOLERANCE = 0.1

/** Up to three main meals plus this many snacks. */
export const MAX_SNACKS = 3

const SLOTS: MealSlot[] = ['breakfast', 'lunch', 'dinner']

const totalsOf = (meals: Meal[]): MacroTargets => ({
  calories: meals.reduce((n, m) => n + m.calories, 0),
  protein: meals.reduce((n, m) => n + m.protein, 0),
  carbs: meals.reduce((n, m) => n + m.carbs, 0),
  fats: meals.reduce((n, m) => n + m.fats, 0),
})

/**
 * Distance from target, with protein weighted heaviest.
 *
 * Protein first because it is the macro a plan is actually judged on and the
 * one a client cannot easily fix by eating a bit more of something. Calories
 * next. Carbs and fats follow the other two closely enough that chasing them
 * directly mostly produces worse food.
 */
const WEIGHTS = { calories: 1, protein: 1.5, carbs: 0.4, fats: 0.4 } as const

/**
 * Being outside the tenth that matters is a different kind of wrong.
 *
 * Without this, the weighted sum happily trades protein out of band to pull
 * calories closer: the first draft produced 2,169 calories against 2,200 --
 * excellent -- with 179g of protein against 160g, which is a day the coach
 * would have had to fix by hand. The penalty is large enough that any day
 * holding both inside the band beats any day that does not, and small enough
 * that when nothing fits the band the ranking still orders sensibly.
 */
const OUT_OF_BAND = 1

export function distance(totals: MacroTargets, target: MacroTargets): number {
  let d = 0
  for (const k of ['calories', 'protein', 'carbs', 'fats'] as const) {
    const denom = Math.max(1, target[k])
    const off = Math.abs(totals[k] - target[k]) / denom
    d += off * WEIGHTS[k]
    if ((k === 'calories' || k === 'protein') && off > TOLERANCE) d += OUT_OF_BAND
  }
  return d
}

/**
 * Build one day for this client.
 *
 * Exhaustive over the main meals -- at a dozen or two per slot that is a few
 * thousand combinations, which is nothing -- with snacks filled in for each
 * candidate before anything is ranked. Ranking complete days rather than main
 * meals matters: the second-best breakfast-lunch-dinner can finish closer once
 * snacks land, and an earlier draft that ranked the mains alone could hand
 * back a worse day than the one behind it in the list.
 *
 * Deterministic. The same client gets the same day until somebody asks for
 * another, which is what `variant` is for, and "another" means next best
 * rather than a reshuffle.
 */
export function buildDay(
  targets: MacroTargets,
  prefs: FoodPreferences,
  opts: { variant?: number; maxPrep?: number; recordedBy?: 'coach' | null } = {}
): DayPlan | Refusal {
  const refusal = blockersFor(targets, prefs)
  if (refusal) return refusal

  /* Two things the meal filtering cannot know about itself.
     
     The first: a coach ticking "no allergies" on a client's behalf is weaker
     evidence than the client ticking it, and once food_prefs_set_at is written
     the two are indistinguishable without this. A day built on a secondhand
     answer should look different to the person about to send it.
     
     The second: lib/food-preferences.ts has hasUncheckableNote precisely
     because a free-text note cannot be matched against meal tags. isSafe
     filters the nine structured allergens and nothing else, so "allergic to
     kiwi" in the notes field filters nothing at all. Quoting it back is the
     only honest thing this module can do with it. */
  const caveats: Caveat[] = []
  if (opts.recordedBy === 'coach') {
    caveats.push({
      kind: 'coach_recorded_allergies',
      text: 'You recorded these allergies on their behalf, not them. Worth a second check before this becomes their food.',
    })
  }
  if (hasUncheckableNote(prefs)) {
    caveats.push({
      kind: 'unmatched_allergy_note',
      text: `They wrote a note the meal tags cannot check: "${prefs.allergenNotes.trim()}". Nothing below was filtered on it -- read the meals against it yourself.`,
    })
  }

  const pool: Record<MealSlot, Meal[]> = {
    breakfast: filterMeals(prefs, { slot: 'breakfast', maxPrep: opts.maxPrep }),
    lunch: filterMeals(prefs, { slot: 'lunch', maxPrep: opts.maxPrep }),
    dinner: filterMeals(prefs, { slot: 'dinner', maxPrep: opts.maxPrep }),
    snack: filterMeals(prefs, { slot: 'snack', maxPrep: opts.maxPrep }),
  }
  const choicesConsidered = SLOTS.reduce((n, s) => n + pool[s].length, 0) + pool.snack.length

  /* Snacks close the gap, and only while they close it. A snack that takes
     the day further from target is not added just to fill a slot. */
  const fillSnacks = (mains: Meal[]): Meal[] => {
    const chosen = [...mains]
    const used = new Set(chosen.map((m) => m.id))
    for (let i = 0; i < MAX_SNACKS; i++) {
      let best: { meal: Meal; d: number } | null = null
      const current = distance(totalsOf(chosen), targets)
      for (const s of pool.snack) {
        if (used.has(s.id)) continue
        const d = distance(totalsOf([...chosen, s]), targets)
        if (d < current && (best === null || d < best.d)) best = { meal: s, d }
      }
      if (!best) break
      chosen.push(best.meal)
      used.add(best.meal.id)
    }
    return chosen
  }

  const ranked: Array<{ meals: Meal[]; d: number }> = []
  for (const b of pool.breakfast) {
    for (const l of pool.lunch) {
      for (const dn of pool.dinner) {
        const meals = fillSnacks([b, l, dn])
        ranked.push({ meals, d: distance(totalsOf(meals), targets) })
      }
    }
  }

  if (ranked.length === 0) {
    return {
      meals: [],
      totals: { calories: 0, protein: 0, carbs: 0, fats: 0 },
      gap: {
        calories: -targets.calories,
        protein: -targets.protein,
        carbs: -targets.carbs,
        fats: -targets.fats,
      },
      withinTolerance: false,
      choicesConsidered,
      limitedBy: 'library',
      caveats,
    }
  }

  /* Tie-break on meal ids so the order is total and the same every run, not
     whatever the sort happened to do with equal scores. */
  ranked.sort(
    (x, y) =>
      x.d - y.d ||
      x.meals
        .map((m) => m.id)
        .join()
        .localeCompare(y.meals.map((m) => m.id).join())
  )
  const chosen = ranked[Math.min(Math.max(0, opts.variant ?? 0), ranked.length - 1)].meals

  const totals = totalsOf(chosen)
  const gap: MacroTargets = {
    calories: totals.calories - targets.calories,
    protein: totals.protein - targets.protein,
    carbs: totals.carbs - targets.carbs,
    fats: totals.fats - targets.fats,
  }
  const within = (k: keyof MacroTargets) =>
    Math.abs(gap[k]) <= Math.max(1, targets[k]) * TOLERANCE

  /* Did it stop because nothing left helps, or because it ran out of slots?
     Only the first is the library's fault, and only the first is worth
     telling a coach about. */
  const used = new Set(chosen.map((m) => m.id))
  const atTheWall = (() => {
    if (within('calories')) return false
    const current = distance(totals, targets)
    for (const s of pool.snack) {
      if (used.has(s.id)) continue
      if (distance(totalsOf([...chosen, s]), targets) < current) return false
    }
    return true
  })()

  return {
    meals: chosen.map((meal) => ({
      meal,
      ingredients: ingredientsFor(meal.id),
      swaps: swapsFor(meal, prefs),
    })),
    totals,
    gap,
    withinTolerance: within('calories') && within('protein'),
    choicesConsidered,
    limitedBy: atTheWall ? 'library' : 'nothing',
    caveats,
  }
}

export interface ShoppingItem {
  food: string
  amounts: string[]
}

/**
 * Everything the day needs, grouped by food.
 *
 * Amounts are listed rather than summed. "200g chicken breast · 150g chicken
 * breast" is true and checkable; "350g" silently assumes the two meals use the
 * same cut the same way, and a wrong total on a shopping list is worse than a
 * longer one.
 */
export function shoppingList(plan: DayPlan): ShoppingItem[] {
  const byFood = new Map<string, string[]>()
  for (const pm of plan.meals) {
    for (const ing of pm.ingredients) {
      const list = byFood.get(ing.food) ?? []
      list.push(ing.amount)
      byFood.set(ing.food, list)
    }
  }
  return Array.from(byFood.entries())
    .map(([food, amounts]) => ({ food, amounts }))
    .sort((a, b) => a.food.localeCompare(b.food))
}

/** One sentence a coach can read without decoding anything. */
export function plainSummary(plan: DayPlan, targets: MacroTargets): string {
  if (plan.meals.length === 0) {
    return 'Nothing in the library fits this client’s allergies and diet together. That is a gap in the meal list, not in the client.'
  }
  const meals = `${plan.meals.length} meal${plan.meals.length === 1 ? '' : 's'}`
  const cal = `${Math.round(plan.totals.calories)} cal against a target of ${Math.round(targets.calories)}`
  const pro = `${Math.round(plan.totals.protein)}g protein against ${Math.round(targets.protein)}g`
  const verdict = plan.withinTolerance
    ? 'Both inside a tenth of target.'
    : plan.limitedBy === 'library'
      ? `${Math.round(-plan.gap.calories)} calories short, and no other meal in the library gets closer without overshooting the protein — this target needs bigger meals or portions raised by hand, not another shuffle.`
      : 'Outside a tenth of target — worth adjusting a portion or swapping a meal before sending it.'
  return `${meals}: ${cal}, ${pro}. ${verdict} Every meal has swaps attached, so this is a starting point rather than a prescription.`
}
