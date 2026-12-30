import { FOOD_TABLE, nutritionForPortions } from '@/lib/food-table'
import { isSafeFor, refusalFor, type AllergenVerdict } from '@/lib/food-allergens'
import { FOOD_ROLES, foodFitsPattern, roleOf, type FoodRole } from '@/lib/food-roles'
import type { FoodPreferences, Allergen } from '@/lib/food-preferences'
import type { Portion } from '@/lib/meal-portions'

/**
 * Swapping one ingredient inside a meal.
 *
 * WHY THIS WAS BLOCKED. The meal-level swap has existed for weeks: a client
 * can trade a whole breakfast for a different breakfast, checked against their
 * allergies twice. Swapping ONE FOOD inside a meal needed something that did
 * not exist -- a record of what each of the 89 foods in FOOD_TABLE contains.
 * Without it the only available filter was arithmetic, and arithmetic will
 * happily hand a peanut allergy sufferer a spoon of peanut butter because the
 * calories matched. The tagging landed on 29 December; this is the feature it
 * was blocking.
 *
 * THE GRAMS ARE KEPT, AND THE MACROS ARE ALLOWED TO MOVE. 150g of chicken
 * becomes 150g of turkey, not "however much turkey makes the same calories".
 * Two reasons. A client stands at a hob with a packet, and "150g" is a thing
 * they can do; "163g, to keep the protein level" is not. And holding the macros
 * fixed would hide the consequence of the swap -- swap chicken for tofu and the
 * protein really does fall, and the honest thing is to recost the day and SAY
 * so, which is what plainSummary already does. A swap that silently rescaled
 * itself would make every swap look free.
 *
 * FOUR THINGS ARE CHECKED, and a caller names the food, so none is skipped:
 *
 *   1. The food exists in the table. A ref from a request is a string.
 *   2. It plays the same role. Chicken for turkey, never chicken for rice.
 *   3. It clears the client's allergens -- and `may_contain` and `unknown`
 *      both refuse, not just `contains`.
 *   4. It suits their eating pattern, with brand-dependent facts counting
 *      against it.
 *
 * As with applySwaps, the replacement is checked against the offered list AND
 * checked again directly. The offered list is the thing most likely to change
 * later, and this is the one place a caller names the food.
 */

export type IngredientSwapError =
  | 'unknown_food'
  | 'not_in_meal'
  | 'different_role'
  | 'unsafe_allergen'
  | 'unsafe_pattern'
  | 'not_offered'

export interface IngredientSwapRefusal {
  ingredientSwapRefused: IngredientSwapError
  message: string
}

export function isIngredientSwapRefusal(x: unknown): x is IngredientSwapRefusal {
  return typeof x === 'object' && x !== null && 'ingredientSwapRefused' in x
}

/**
 * Labels awkward enough that turning the ref into words gets them wrong.
 *
 * Everything else is derived, because 89 hand-written labels is 89 chances for
 * one to drift out of step with its ref. A verifier checks that no label
 * carries a digit or an underscore, which is what a missed derivation looks
 * like.
 */
const LABEL_OVERRIDES: Record<string, string> = {
  greek_yoghurt_0: 'Greek yoghurt, 0% fat',
  turkey_mince_5: 'Turkey mince, 5% fat',
  beef_mince_5: 'Beef mince, 5% fat',
  tuna_water: 'Tuna in water',
  milk_semi: 'Semi-skimmed milk',
  milk_skimmed: 'Skimmed milk',
  rice_cooked: 'White rice, cooked',
  rice_brown_cooked: 'Brown rice, cooked',
  pasta_cooked: 'Pasta, cooked',
  noodles_cooked: 'Noodles, cooked',
  quinoa_cooked: 'Quinoa, cooked',
  couscous_cooked: 'Couscous, cooked',
  lentils_dry: 'Lentils, dry',
  mayo_light: 'Light mayonnaise',
  coconut_milk_light: 'Light coconut milk',
  mixed_veg: 'Mixed vegetables',
  tomatoes_tinned: 'Tinned tomatoes',
  salmon_tinned: 'Tinned salmon',
  tofu_firm: 'Firm tofu',
  bread_wholemeal: 'Wholemeal bread',
  bread_rye: 'Rye bread',
  chickpeas_roasted: 'Roasted chickpeas',
  egg_white: 'Egg white',
  pea_protein: 'Pea protein',
  whey: 'Whey protein',
}

/** A food's name, for a shopping list or a swap button. */
export function labelFor(foodRef: string): string {
  const override = LABEL_OVERRIDES[foodRef]
  if (override) return override
  const words = foodRef.replace(/_/g, ' ')
  return words.charAt(0).toUpperCase() + words.slice(1)
}

/** One alternative a client may choose, with what choosing it costs. */
export interface IngredientOption {
  ref: string
  label: string
  role: FoodRole
  /** Macros for the SAME WEIGHT as the ingredient being replaced. */
  calories: number
  protein: number
  /** Signed change against the current ingredient, at that weight. */
  caloriesDelta: number
  proteinDelta: number
}

/** Per-100g distance, used only to order the options sensibly. */
function closeness(a: string, b: string): number {
  const x = FOOD_TABLE[a]
  const y = FOOD_TABLE[b]
  if (!x || !y) return Number.POSITIVE_INFINITY
  return (
    Math.abs(x[0] - y[0]) / Math.max(1, x[0]) +
    Math.abs(x[1] - y[1]) / Math.max(1, x[1])
  )
}

/**
 * What a given ingredient could become.
 *
 * Returns nothing for an unknown food rather than throwing: a screen asking
 * "what else could this be" should get an empty list, not an exception.
 */
export function swapsForIngredient(
  portion: Portion,
  prefs: FoodPreferences,
  limit = 4
): IngredientOption[] {
  const role = roleOf(portion.ref)
  if (!role) return []
  const current = FOOD_TABLE[portion.ref]
  if (!current) return []

  const scale = portion.grams / 100

  return Object.keys(FOOD_ROLES)
    .filter((ref) => ref !== portion.ref)
    .filter((ref) => FOOD_ROLES[ref].role === role)
    .filter((ref) => FOOD_TABLE[ref] !== undefined)
    .filter((ref) => isSafeFor(ref, prefs.allergens))
    .filter((ref) => foodFitsPattern(ref, prefs.eatingPattern))
    .sort((a, b) => closeness(portion.ref, a) - closeness(portion.ref, b))
    .slice(0, limit)
    .map((ref) => {
      const m = FOOD_TABLE[ref]
      const calories = Math.round(m[0] * scale)
      const protein = Math.round(m[1] * scale * 10) / 10
      return {
        ref,
        label: labelFor(ref),
        role,
        calories,
        protein,
        caloriesDelta: calories - Math.round(current[0] * scale),
        proteinDelta:
          Math.round((protein - Math.round(current[1] * scale * 10) / 10) * 10) / 10,
      }
    })
}

/** Why one food cannot replace another, for a message a person reads. */
export function refuseReason(
  from: Portion,
  toRef: string,
  prefs: SwapPrefs
): IngredientSwapRefusal | null {
  if (!FOOD_ROLES[toRef] || !FOOD_TABLE[toRef]) {
    return {
      ingredientSwapRefused: 'unknown_food',
      message: 'That is not a food this plan knows about.',
    }
  }
  const fromRole = roleOf(from.ref)
  if (fromRole === null || FOOD_ROLES[toRef].role !== fromRole) {
    return {
      ingredientSwapRefused: 'different_role',
      message: `${labelFor(toRef)} does not do the same job in a meal as ${labelFor(from.ref)}.`,
    }
  }
  const allergenHit = refusalFor(toRef, prefs.allergens)
  if (allergenHit) {
    return {
      ingredientSwapRefused: 'unsafe_allergen',
      message: allergenMessage(toRef, allergenHit.allergen, allergenHit.verdict),
    }
  }
  if (!foodFitsPattern(toRef, prefs.eatingPattern)) {
    return {
      ingredientSwapRefused: 'unsafe_pattern',
      message: `${labelFor(toRef)} does not match a ${prefs.eatingPattern} diet.`,
    }
  }
  return null
}

/** Only the two fields a refusal needs, so tests need not build a whole prefs. */
interface SwapPrefs {
  allergens: Allergen[]
  eatingPattern: FoodPreferences['eatingPattern']
}

/**
 * The wording for an allergen refusal.
 *
 * `may_contain` gets its own sentence. Telling a client a food "contains" an
 * allergen when the honest answer is that it might is a different claim, and
 * the one place they are most likely to go and check the packet themselves.
 */
function allergenMessage(
  ref: string,
  allergen: Allergen,
  verdict: AllergenVerdict
): string {
  const name = labelFor(ref)
  const a = allergen.replace(/_/g, ' or ')
  if (verdict === 'contains') return `${name} contains ${a}.`
  if (verdict === 'may_contain') {
    return `${name} often contains ${a}, and we cannot tell from the brand alone.`
  }
  return `We have not checked ${name} for ${a}.`
}

export interface SwappedMeal {
  ingredients: Portion[]
  calories: number
  protein: number
  carbs: number
  fats: number
  /** Signed change against the meal as written. */
  caloriesDelta: number
  proteinDelta: number
}

/**
 * Apply ingredient swaps to one meal's portions and recost it.
 *
 * Swaps apply in order, each judged against the ingredient list AS IT STANDS,
 * so swapping the same slot twice is offered the alternatives for whatever the
 * first swap put there.
 */
export function applyIngredientSwaps(
  portions: readonly Portion[],
  prefs: FoodPreferences,
  swaps: ReadonlyArray<{ ref: string; toRef: string }>
): SwappedMeal | IngredientSwapRefusal {
  const before = nutritionForPortions(portions)
  if (before === null) {
    return {
      ingredientSwapRefused: 'unknown_food',
      message: 'This meal has an ingredient we cannot cost.',
    }
  }

  const next: Portion[] = portions.map((p) => ({ ...p }))

  for (const swap of swaps) {
    const at = next.findIndex((p) => p.ref === swap.ref)
    if (at === -1) {
      return {
        ingredientSwapRefused: 'not_in_meal',
        message: 'That ingredient is not in this meal.',
      }
    }
    const current = next[at]

    const refusal = refuseReason(current, swap.toRef, prefs)
    if (refusal) return refusal

    /* Belt and braces, as applySwaps does for meals: the replacement must also
       be one of the alternatives this ingredient actually offered. If the
       offered list ever stops filtering on safety, the checks above still
       refuse; if the checks above ever widen, this still refuses. */
    const offered = swapsForIngredient(current, prefs)
    if (!offered.some((o) => o.ref === swap.toRef)) {
      return {
        ingredientSwapRefused: 'not_offered',
        message: 'That is not one of the alternatives for this ingredient.',
      }
    }

    next[at] = {
      ...current,
      ref: swap.toRef,
      food: labelFor(swap.toRef),
      /* The weight does not change. See the note at the top. */
      amount: `${current.grams}g`,
    }
  }

  const after = nutritionForPortions(next)
  if (after === null) {
    return {
      ingredientSwapRefused: 'unknown_food',
      message: 'That swap produced a meal we cannot cost.',
    }
  }

  return {
    ingredients: next,
    calories: Math.round(after.calories),
    protein: Math.round(after.protein * 10) / 10,
    carbs: Math.round(after.carbs * 10) / 10,
    fats: Math.round(after.fats * 10) / 10,
    caloriesDelta: Math.round(after.calories - before.calories),
    proteinDelta: Math.round((after.protein - before.protein) * 10) / 10,
  }
}

/* ------------------------------------------------------------------ */

/**
 * Apply ingredient swaps to a finalised day and recost it HONESTLY.
 *
 * WHY THIS IS SEPARATE FROM applySwaps. The meal-level swap works by choosing
 * different meals and handing them back to finaliseDay, which recosts the day
 * from the library. That cannot carry an ingredient swap, for two reasons
 * found by reading it:
 *
 *   finaliseDay sets `ingredients: ingredientsFor(meal.id)` -- it rebuilds the
 *   portion list from the library every time, so a swapped ingredient is wiped
 *   by the next recost.
 *
 *   servedMacros reads `pm.meal.calories` -- the macro line STORED on the meal,
 *   not the sum of its portions. The two agree to within 12% by a verifier, but
 *   they agree because they are checked against each other. Swap beef for
 *   chicken and the stored line is simply no longer about this meal.
 *
 * So an ingredient swap runs last, on the finished day, and the meals it
 * touches are recosted from their own ingredients. A meal nobody swapped keeps
 * the library's line exactly as before, so no existing plan moves by a calorie.
 *
 * The day's totals, gap and verdict are then recomputed, because a plan that
 * claimed to meet a target it no longer meets is the one failure this whole
 * feature could introduce.
 */
export interface DayIngredientSwap {
  /** Which meal in the day, by position. */
  index: number
  ref: string
  toRef: string
}

export interface SwappedDay {
  meals: Array<{
    ingredients: Portion[]
    costedFromIngredients: boolean
    calories: number
    protein: number
    carbs: number
    fats: number
  }>
  totals: { calories: number; protein: number; carbs: number; fats: number }
  gap: { calories: number; protein: number; carbs: number; fats: number }
  withinTolerance: boolean
  /** Positions whose macros now come from their ingredients, not the library. */
  recostedIndexes: number[]
}

export function applyIngredientSwapsToDay(
  day: {
    meals: ReadonlyArray<{
      meal: { calories: number; protein: number; carbs: number; fats: number }
      ingredients: Portion[]
      servingFactor: number
    }>
  },
  targets: { calories: number; protein: number; carbs: number; fats: number },
  prefs: FoodPreferences,
  swaps: ReadonlyArray<DayIngredientSwap>,
  tolerance: number
): SwappedDay | IngredientSwapRefusal {
  const working = day.meals.map((m) => ({
    ingredients: m.ingredients.map((p) => ({ ...p })),
    servingFactor: m.servingFactor,
    stored: { ...m.meal },
    swapped: false,
  }))

  for (const swap of swaps) {
    if (
      !Number.isInteger(swap.index) ||
      swap.index < 0 ||
      swap.index >= working.length
    ) {
      return {
        ingredientSwapRefused: 'not_in_meal',
        message: 'That meal is not in this plan.',
      }
    }
    const target = working[swap.index]
    const result = applyIngredientSwaps(target.ingredients, prefs, [
      { ref: swap.ref, toRef: swap.toRef },
    ])
    if (isIngredientSwapRefusal(result)) return result
    target.ingredients = result.ingredients
    target.swapped = true
  }

  const meals = working.map((m) => {
    if (!m.swapped) {
      /* Untouched: the library's own line, scaled exactly as servedMacros does,
         so a plan with no ingredient swaps is byte-for-byte what it was. */
      const f = m.servingFactor
      return {
        ingredients: m.ingredients,
        costedFromIngredients: false,
        calories: f === 1 ? m.stored.calories : Math.round(m.stored.calories * f),
        protein: f === 1 ? m.stored.protein : Math.round(m.stored.protein * f),
        carbs: f === 1 ? m.stored.carbs : Math.round(m.stored.carbs * f),
        fats: f === 1 ? m.stored.fats : Math.round(m.stored.fats * f),
      }
    }
    /* Swapped: the stored line is no longer about this meal, so it is costed
       from what is actually in it. The serving factor scales the portions. */
    const scaled = m.ingredients.map((p) => ({
      ...p,
      grams: Math.round(p.grams * m.servingFactor),
    }))
    const n = nutritionForPortions(scaled)
    return {
      ingredients: scaled,
      costedFromIngredients: true,
      calories: n === null ? 0 : Math.round(n.calories),
      protein: n === null ? 0 : Math.round(n.protein),
      carbs: n === null ? 0 : Math.round(n.carbs),
      fats: n === null ? 0 : Math.round(n.fats),
    }
  })

  const totals = meals.reduce(
    (acc, m) => ({
      calories: acc.calories + m.calories,
      protein: acc.protein + m.protein,
      carbs: acc.carbs + m.carbs,
      fats: acc.fats + m.fats,
    }),
    { calories: 0, protein: 0, carbs: 0, fats: 0 }
  )

  const gap = {
    calories: totals.calories - targets.calories,
    protein: totals.protein - targets.protein,
    carbs: totals.carbs - targets.carbs,
    fats: totals.fats - targets.fats,
  }

  /* The same band the rest of the feature uses: calories and protein only.
     Carbs and fats are reported as drift, not as a pass or a fail. */
  const withinTolerance =
    Math.abs(gap.calories) / Math.max(1, targets.calories) <= tolerance &&
    Math.abs(gap.protein) / Math.max(1, targets.protein) <= tolerance

  return {
    meals,
    totals,
    gap,
    withinTolerance,
    recostedIndexes: meals
      .map((m, i) => (m.costedFromIngredients ? i : -1))
      .filter((i) => i >= 0),
  }
}
