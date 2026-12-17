/**
 * Saving a day of food, and knowing when a saved one has gone out of date.
 *
 * The generator in lib/meal-plan.ts assembles a day that lands on a client's
 * own numbers. Until this file, that day lived only as long as the screen was
 * open. This is the layer that makes "save it", "show me my plan" and "use
 * last week's again" possible -- and, more importantly, the layer that answers
 * the three ways a saved plan can quietly stop being true.
 *
 * A saved plan is a snapshot, not a pointer. Each meal is stored with its id
 * AND with its name and macros as they were at save time, because a meal that
 * is renamed, re-costed or retired from the library must not silently change a
 * day a client already decided to eat. The ids are what keep it actionable --
 * swap, log, regenerate.
 *
 * THE THREE WAYS A SAVED PLAN GOES STALE, each with a function here, because
 * none of them should be discovered by a client reading an old screen:
 *
 *   1. THEIR TARGETS MOVED. planStillFits asks whether the plan's own totals
 *      are still inside tolerance of the NEW numbers. This is deliberately not
 *      "did the targets change at all" -- a recalculation that moves a target
 *      by 20 calories does not make a plan wrong, and nagging about it trains
 *      people to dismiss the notice that matters. The threshold is TOLERANCE,
 *      the same one the plan was built to, so the question is exactly: would
 *      this plan still have been accepted today?
 *
 *   2. THE LIBRARY MOVED. storedTotalsDrift compares the totals written at
 *      save time against what those same meals produce now. The stored numbers
 *      win on screen -- they are what the client agreed to -- but a drift is
 *      reported rather than hidden, because a meal re-costed by 200 calories
 *      is something a coach needs to know about an active plan.
 *
 *   3. A NEW ALLERGY WAS DECLARED. This is the dangerous one. A plan filtered
 *      last week against an empty allergen list looks exactly as safe as one
 *      filtered today, and nothing on the screen distinguishes them.
 *      allergensNotFilteredOn names the ones the plan was never checked
 *      against. A caller that ignores it is showing food chosen without
 *      knowledge of an allergy the client has since declared.
 */
import { TOLERANCE, servedMacros, type DayPlan } from '@/lib/meal-plan'
import type { FoodPreferences } from '@/lib/food-preferences'
import type { MacroTargets } from '@/lib/nutrition'
import { MEALS, type MealSlot } from '@/lib/meal-library'

/**
 * The database client is passed in, never reached for.
 *
 * This file is imported by a route that runs with the SERVICE ROLE and could
 * equally be imported by a browser component running as the signed-in client,
 * and those two have completely different authority. A module-level client
 * would make which one is in play invisible at the call site -- for a layer
 * that stores what somebody is allergic to, that is the wrong default. Passing
 * it means every caller states, in the call itself, whose authority it is
 * acting with.
 *
 * It also keeps this module importable without any Supabase environment at
 * all, so the arithmetic above can be verified on its own.
 */
export interface Db {
  from: (table: string) => any
}

/** A meal as it was when the plan was saved. Id to act on, the rest to read. */
export interface SavedMeal {
  mealId: string
  slot: MealSlot
  /** 1 unless the serving was adjusted. lib/meal-portions.ts clamps the range. */
  servingFactor: number
  name: string
  calories: number
  protein: number
  carbs: number
  fats: number
}

export interface SavedPlan {
  id: string
  userId: string
  targets: MacroTargets
  meals: SavedMeal[]
  /** As computed at save time. The number the client agreed to eat. */
  totals: MacroTargets
  builtForPattern: string | null
  builtForAllergens: string[]
  builtBy: 'coach' | null
  createdAt: string
}

/** What a day of food looks like before it has an id. */
export interface PlanToSave {
  targets: MacroTargets
  meals: SavedMeal[]
  totals: MacroTargets
  builtForPattern: string | null
  builtForAllergens: string[]
  builtBy: 'coach' | null
}

/**
 * Turn a generated day into the thing that gets stored.
 *
 * The totals are summed from the SNAPSHOT, not copied from the plan, so the
 * stored day total and the stored meals can never disagree on the day they are
 * written. They can drift later, when the library moves, and that is what
 * storedTotalsDrift is for -- but a disagreement at birth would be this
 * function's own bug, and summing here makes it impossible.
 */
export function snapshotOf(
  plan: DayPlan,
  targets: MacroTargets,
  prefs: FoodPreferences,
  builtBy: 'coach' | null = null,
): PlanToSave {
  /* The macros STORED are what the meal provides at the size the client asked
     for, not the library's own figure. servingFactor was hardcoded to 1 here
     from phase 2 until serving sizes existed; left that way it would have
     saved a resized day at its unresized numbers, and the client would reopen
     a plan whose totals did not match the meals in it. */
  const meals: SavedMeal[] = plan.meals.map((m) => {
    const got = servedMacros(m)
    return {
      mealId: m.meal.id,
      slot: m.meal.slot,
      servingFactor: m.servingFactor,
      name: m.meal.name,
      calories: got.calories,
      protein: got.protein,
      carbs: got.carbs,
      fats: got.fats,
    }
  })
  return {
    targets,
    meals,
    totals: sumMeals(meals),
    builtForPattern: prefs.eatingPattern === 'none' ? null : prefs.eatingPattern,
    builtForAllergens: [...prefs.allergens].sort(),
    builtBy,
  }
}

/**
 * The day's totals from the meals as stored, added up and nothing else.
 *
 * THE CONTRACT, stated because getting it wrong cost a real bug: a SavedMeal's
 * macros are AS SERVED. The row says what the client ate, so anything reading
 * it -- this function, a coach screen, an export -- gets the true figure
 * without having to know to multiply.
 *
 * This used to multiply by servingFactor. That was invisible for as long as
 * snapshotOf hardcoded the factor to 1, because multiplying by one is nothing.
 * The day phase 7 made factors real and stored the served macros, every
 * resized meal was counted twice: a doubled 372-calorie breakfast stored 744
 * and summed as 1,488, and a 2,579-calorie day reported 3,323.
 *
 * Found by a check comparing the saved total against the day on screen, which
 * is the only reason it is not in production.
 */
export function sumMeals(meals: readonly SavedMeal[]): MacroTargets {
  return meals.reduce<MacroTargets>(
    (t, m) => ({
      calories: t.calories + m.calories,
      protein: t.protein + m.protein,
      carbs: t.carbs + m.carbs,
      fats: t.fats + m.fats,
    }),
    { calories: 0, protein: 0, carbs: 0, fats: 0 },
  )
}

/**
 * Would this plan still have been accepted against these targets?
 *
 * Calories and protein only, inside TOLERANCE -- the same test buildDay applies
 * when it decides whether a day landed. Carbs and fats are not tested here for
 * the same reason they are weighted lower in the generator: they follow from
 * the other two, and failing a plan on a fat target it was never going to hit
 * exactly would mean every plan is always out of date.
 */
export function planStillFits(plan: SavedPlan, targets: MacroTargets): boolean {
  if (targets.calories <= 0 || targets.protein <= 0) return false
  const off = (actual: number, want: number) => Math.abs(actual - want) / want
  return (
    off(plan.totals.calories, targets.calories) <= TOLERANCE &&
    off(plan.totals.protein, targets.protein) <= TOLERANCE
  )
}

/** Signed difference between the plan's targets and the ones in force now. */
export function targetDelta(plan: SavedPlan, targets: MacroTargets): MacroTargets {
  return {
    calories: targets.calories - plan.targets.calories,
    protein: targets.protein - plan.targets.protein,
    carbs: targets.carbs - plan.targets.carbs,
    fats: targets.fats - plan.targets.fats,
  }
}

/**
 * Has the library moved under a saved plan?
 *
 * `current` is what those meal ids produce today, which the caller looks up --
 * this file does not reach into the library so that a plan whose meals are all
 * gone can still be reported on rather than throwing. Null means at least one
 * meal no longer exists, which is itself a drift worth naming.
 */
export function storedTotalsDrift(
  plan: SavedPlan,
  current: MacroTargets | null,
): { calories: number; protein: number; missingMeals: boolean } {
  if (!current) return { calories: 0, protein: 0, missingMeals: true }
  return {
    calories: current.calories - plan.totals.calories,
    protein: current.protein - plan.totals.protein,
    missingMeals: false,
  }
}

/**
 * Allergens the client declares now that this plan was never filtered against.
 *
 * The most important function in this file. A plan saved before an allergy was
 * declared is indistinguishable on screen from one saved after, and the food in
 * it was chosen without any knowledge of that allergy.
 */
export function allergensNotFilteredOn(plan: SavedPlan, prefs: FoodPreferences): string[] {
  const filtered = new Set(plan.builtForAllergens)
  return prefs.allergens.filter((a) => !filtered.has(a))
}

/** Does the diet the plan was built under still match the one on record? */
export function patternChanged(plan: SavedPlan, prefs: FoodPreferences): boolean {
  const now = prefs.eatingPattern === 'none' ? null : prefs.eatingPattern
  return plan.builtForPattern !== now
}

/**
 * What those same meal ids produce in TODAY's library.
 *
 * Null when a meal has been retired, which is itself a drift worth naming: a
 * day missing one of its meals still sums to a confident-looking number.
 */
export function liveTotalsFor(plan: SavedPlan): MacroTargets | null {
  /* The factor is applied HERE, because these are the library's own figures
     being substituted in and the library knows nothing about how much of the
     meal this client asked for. sumMeals adds its input up untouched -- see
     the contract on it -- so a caller swapping in unserved macros has to serve
     them itself. */
  const now = plan.meals.map((m) => {
    const meal = MEALS.find((x) => x.id === m.mealId)
    return meal
      ? {
          ...m,
          calories: Math.round(meal.calories * m.servingFactor),
          protein: Math.round(meal.protein * m.servingFactor),
          carbs: Math.round(meal.carbs * m.servingFactor),
          fats: Math.round(meal.fats * m.servingFactor),
        }
      : null
  })
  return now.some((m) => m === null) ? null : sumMeals(now as SavedMeal[])
}

export interface Staleness {
  targetsMoved: boolean
  drift: { calories: number; protein: number; missingMeals: boolean }
  allergensNotFilteredOn: string[]
  dietChanged: boolean
}

/**
 * Everything worth saying about a plan saved a while ago, in one call.
 *
 * It lives here rather than in the route so it can be tested. An earlier draft
 * of it, in the route, mapped the stored meals onto themselves -- so the drift
 * comparison was the stored totals against the stored totals, structurally
 * always zero. It rendered as "no problems found" and would have shipped that
 * way, which is the argument for this function being reachable by a verifier.
 */
export function stalenessOf(
  plan: SavedPlan,
  targets: MacroTargets,
  prefs: FoodPreferences,
): Staleness {
  return {
    targetsMoved: !planStillFits(plan, targets),
    drift: storedTotalsDrift(plan, liveTotalsFor(plan)),
    /* The important one. An allergy declared after this plan was filtered means
       the food in it was chosen with no knowledge of that allergy at all. */
    allergensNotFilteredOn: allergensNotFilteredOn(plan, prefs),
    dietChanged: patternChanged(plan, prefs),
  }
}

/** One macro that moved between the plan's targets and today's. */
export interface TargetMove {
  macro: 'calories' | 'protein' | 'carbs' | 'fats'
  /** What the plan was built for. */
  was: number
  /** What the client is on now. */
  now: number
  /** Positive is up. */
  by: number
  unit: 'cal' | 'g'
}

/**
 * Which targets moved since the plan was built, largest change first.
 *
 * The arithmetic lives here rather than in the screen so a verifier can reach
 * it, and so the screen cannot quietly start rounding differently from the
 * generator. A macro that did not move is left out entirely -- listing
 * "carbs: no change" is noise in a message whose whole job is to say what is
 * different.
 */
export function whatMoved(plan: SavedPlan, targets: MacroTargets): TargetMove[] {
  const macros: Array<TargetMove['macro']> = ['calories', 'protein', 'carbs', 'fats']
  return macros
    .map((macro) => ({
      macro,
      was: plan.targets[macro],
      now: targets[macro],
      by: targets[macro] - plan.targets[macro],
      unit: (macro === 'calories' ? 'cal' : 'g') as TargetMove['unit'],
    }))
    .filter((m) => m.by !== 0)
    .sort((a, b) => Math.abs(b.by) - Math.abs(a.by) || a.macro.localeCompare(b.macro))
}

/**
 * Whole days since the plan was saved.
 *
 * Floor, not round, and never negative: a plan saved four hours ago is "today"
 * rather than "yesterday", and a clock skew that puts a saved plan slightly in
 * the future reads as today rather than as minus one day.
 */
export function planAgeDays(plan: SavedPlan, now: Date = new Date()): number {
  const then = Date.parse(plan.createdAt)
  if (Number.isNaN(then)) return 0
  return Math.max(0, Math.floor((now.getTime() - then) / 86_400_000))
}

// ---- the database -------------------------------------------------------

const rowToPlan = (r: any): SavedPlan => ({
  id: r.id,
  userId: r.user_id,
  targets: {
    calories: r.target_calories,
    protein: r.target_protein,
    carbs: r.target_carbs,
    fats: r.target_fats,
  },
  meals: Array.isArray(r.meals) ? (r.meals as SavedMeal[]) : [],
  totals: {
    calories: r.total_calories,
    protein: r.total_protein,
    carbs: r.total_carbs,
    fats: r.total_fats,
  },
  builtForPattern: r.built_for_pattern ?? null,
  builtForAllergens: r.built_for_allergens ?? [],
  builtBy: r.built_by === 'coach' ? 'coach' : null,
  createdAt: r.created_at,
})

const COLUMNS =
  'id, user_id, target_calories, target_protein, target_carbs, target_fats, meals, total_calories, total_protein, total_carbs, total_fats, built_for_pattern, built_for_allergens, built_by, created_at'

/** Write a plan. The newest row is the client's current plan, so this replaces nothing. */
export async function savePlan(db: Db, userId: string, plan: PlanToSave): Promise<SavedPlan> {
  const { data, error } = await db
    .from('meal_plans')
    .insert({
      user_id: userId,
      target_calories: plan.targets.calories,
      target_protein: plan.targets.protein,
      target_carbs: plan.targets.carbs,
      target_fats: plan.targets.fats,
      meals: plan.meals,
      total_calories: plan.totals.calories,
      total_protein: plan.totals.protein,
      total_carbs: plan.totals.carbs,
      total_fats: plan.totals.fats,
      built_for_pattern: plan.builtForPattern,
      built_for_allergens: plan.builtForAllergens,
      built_by: plan.builtBy,
    })
    .select(COLUMNS)
    .single()
  if (error) throw new Error(error.message)
  return rowToPlan(data)
}

/** Their current plan, or null if they have never saved one. */
export async function currentPlan(db: Db, userId: string): Promise<SavedPlan | null> {
  const { data, error } = await db
    .from('meal_plans')
    .select(COLUMNS)
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
    .limit(1)
  if (error) throw new Error(error.message)
  return data?.length ? rowToPlan(data[0]) : null
}

/**
 * Recent plans, newest first.
 *
 * Capped for DISPLAY only. Nothing is deleted anywhere in this file: a meal
 * plan is a nutrition record, and members keep their nutrition records.
 */
export async function planHistory(db: Db, userId: string, limit = 10): Promise<SavedPlan[]> {
  const { data, error } = await db
    .from('meal_plans')
    .select(COLUMNS)
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
    .limit(Math.min(50, Math.max(1, limit)))
  if (error) throw new Error(error.message)
  return (data ?? []).map(rowToPlan)
}

/**
 * Use an older plan again.
 *
 * A copy, not a move: the original row stays where it is in the history. The
 * targets are the ones the plan was BUILT for, not today's -- re-saving it
 * under today's numbers would claim it was built to hit them, and
 * planStillFits would then always say yes about a plan nobody re-checked.
 */
export async function reusePlan(db: Db, userId: string, planId: string): Promise<SavedPlan | null> {
  const { data, error } = await db
    .from('meal_plans')
    .select(COLUMNS)
    .eq('id', planId)
    .eq('user_id', userId)
    .single()
  if (error || !data) return null
  const old = rowToPlan(data)
  return savePlan(db, userId, {
    targets: old.targets,
    meals: old.meals,
    totals: old.totals,
    builtForPattern: old.builtForPattern,
    builtForAllergens: old.builtForAllergens,
    builtBy: old.builtBy,
  })
}
