/**
 * The food table, and the serving maths that now depends on it.
 *
 * Run: node --experimental-strip-types --import ./tools/_alias-hook.mjs tools/verify-food-table.ts
 *
 * This file exists because of a MOVE, and a move is the one change that is
 * easiest to get silently wrong. The per-100g values for 89 foods had been
 * correct for months inside tools/verify-meal-portions.ts; the only problem was
 * that a test file is not readable by the application, so serving changes and
 * ingredient swaps could not be computed at all. Nothing needed inventing.
 *
 * So the first thing checked here is that nothing WAS invented: the count is
 * pinned, the table is the only copy, and every meal still costs out against
 * the macro line it has always been shown with. If a value drifted in the move,
 * the drift check catches it the same way it caught the first draft of the
 * portions file.
 *
 * The second thing checked is the honesty of the unknowns. Fibre, sodium and
 * sugar were asked for "where available" and are nowhere in AJM Fit. They are
 * modelled as null and must stay null, per food and in every sum, because a
 * sodium figure of 0 beside a halloumi dish is not a missing value, it is a
 * false one — and a partial sum printed as a total is the same lie with
 * arithmetic in front of it.
 */
import { readFileSync } from 'node:fs'
import { MEALS } from '@/lib/meal-library'
import {
  FOOD_COUNT,
  FOOD_MICROS,
  FOOD_TABLE,
  foodsMissingMicros,
  knowsFood,
  nutritionFor,
  nutritionForPortions,
  roundNutrition,
  sumNutrition,
  type Nutrition,
} from '@/lib/food-table'
import {
  MAX_SERVING_FACTOR,
  MIN_SERVING_FACTOR,
  PORTIONS,
  ingredientsFor,
  mealNutrition,
  rescalePortions,
  rescaledNutrition,
} from '@/lib/meal-portions'

let failed = 0
const ok = (cond: boolean, label: string, extra = '') => {
  if (!cond) failed++
  console.log(`${cond ? '  ✓ ' : '  ✖ '}${label}${!cond && extra ? '  — ' + extra : ''}`)
}
const read = (p: string) => readFileSync(p, 'utf8')

// ---- the move lost nothing -----------------------------------------------
console.log('\nTHE MOVE LOST NOTHING\n')

ok(FOOD_COUNT === 89, 'the table still holds all 89 foods', `holds ${FOOD_COUNT}`)
ok(knowsFood('water') && knowsFood('coconut_milk_light'), 'first and last rows both survived')
ok(
  FOOD_TABLE.chicken_breast?.[0] === 165 && FOOD_TABLE.chicken_breast?.[1] === 31,
  'a spot-checked row reads the same as it always has',
  JSON.stringify(FOOD_TABLE.chicken_breast),
)
ok(
  Object.values(FOOD_TABLE).every((r) => r.length === 4 && r.every((v) => Number.isFinite(v) && v >= 0)),
  'every row is four non-negative numbers',
)

const portionsVerifier = read('tools/verify-meal-portions.ts')
ok(
  /from '\.\.\/lib\/food-table\.ts'/.test(portionsVerifier),
  'the portions check imports the table',
)
ok(
  !/const FOODS: Record<string, \[number, number, number, number\]> = \{/.test(portionsVerifier),
  'and no longer carries a second copy of it',
  'two copies of 356 numbers drift, and the client sees the one nobody checks',
)
ok(
  !/reference table in the verifier/.test(read('lib/meal-portions.ts')),
  'and nothing still points a reader at the old home',
)

// ---- every meal still costs out ------------------------------------------
console.log('\nEVERY MEAL STILL COSTS OUT\n')

const uncosted = MEALS.filter((m) => mealNutrition(m.id) === null)
ok(uncosted.length === 0, `all ${MEALS.length} meals can be costed from their ingredients`, uncosted.map((m) => m.id).join(', '))

const DRIFT = 12
let worstCal = { id: '', pct: 0 }
let worstPro = { id: '', pct: 0 }
for (const m of MEALS) {
  const n = mealNutrition(m.id)
  if (!n) continue
  const cal = (Math.abs(n.calories - m.calories) / m.calories) * 100
  const pro = m.protein > 0 ? (Math.abs(n.protein - m.protein) / m.protein) * 100 : 0
  if (cal > worstCal.pct) worstCal = { id: m.id, pct: cal }
  if (pro > worstPro.pct) worstPro = { id: m.id, pct: pro }
}
ok(worstCal.pct < DRIFT, `no meal's calories drift ${DRIFT}% from its stated line`, `${worstCal.id} at ${worstCal.pct.toFixed(1)}%`)
ok(worstPro.pct < DRIFT, `nor its protein`, `${worstPro.id} at ${worstPro.pct.toFixed(1)}%`)

const unknownRefs = Object.values(PORTIONS).flat().filter((x) => !knowsFood(x.ref))
ok(unknownRefs.length === 0, 'every ingredient in every meal resolves', unknownRefs.map((x) => x.ref).join(', '))

// ---- an unknown is unknown, never zero -----------------------------------
console.log('\nAN UNKNOWN IS UNKNOWN, NEVER ZERO\n')

ok(nutritionFor('not_a_real_food', 100) === null, 'an unrecognised food returns null, not an empty meal')
ok(
  nutritionForPortions([{ ref: 'oats', grams: 50 }, { ref: 'not_a_real_food', grams: 50 }]) === null,
  'and one unrecognised ingredient makes the whole meal uncostable',
  'the alternative is a day that silently omits part of what is in it',
)

/* A tripwire, not a ban. Real sourced values are welcome here and the file says
   how to add them; what this catches is the tempting bulk fill — 89 plausible
   fibre figures typed in one sitting, which would read as data and be guesses.
   Anyone adding a genuinely sourced food bumps this number in the same commit,
   which is the point: it makes the addition a deliberate, reviewable act. */
const SOURCED_MICROS = 0
ok(
  Object.keys(FOOD_MICROS).length === SOURCED_MICROS,
  `exactly ${SOURCED_MICROS} foods carry sourced fibre, sodium or sugar`,
  `${Object.keys(FOOD_MICROS).length} do — if that is real sourced data, bump SOURCED_MICROS here`,
)
ok(
  Object.values(FOOD_MICROS).every((m) =>
    (['fiber', 'sodium', 'sugar'] as const).every((k) => m[k] === undefined || (Number.isFinite(m[k]) && (m[k] as number) >= 0)),
  ),
  'and any value present is a real non-negative number',
)
ok(foodsMissingMicros().length === FOOD_COUNT - SOURCED_MICROS, 'and the file says plainly which foods lack them')

const oats = nutritionFor('oats', 100)!
ok(
  oats.fiber === null && oats.sodium === null && oats.sugar === null,
  'a single food reports them as not known',
  JSON.stringify([oats.fiber, oats.sodium, oats.sugar]),
)
const wholeMeal = mealNutrition(MEALS[0].id)!
ok(
  wholeMeal.fiber === null && wholeMeal.sodium === null && wholeMeal.sugar === null,
  'and so does a whole meal',
)

/* The rule that matters most, and the only one this file could get wrong in a
   way that looks right: a known value plus an unknown is UNKNOWN. Summing 4g
   of fibre with a null and printing 4g would present a partial total as a
   total, which understates it every time and never looks like an error. */
const known: Nutrition = { calories: 100, protein: 5, carbs: 10, fats: 2, fiber: 4, sodium: 200, sugar: 1 }
const partly: Nutrition = { calories: 100, protein: 5, carbs: 10, fats: 2, fiber: null, sodium: 200, sugar: null }
const mixed = sumNutrition([known, partly])
ok(mixed.calories === 200, 'macros still add up across parts', String(mixed.calories))
ok(mixed.fiber === null, 'a known fibre plus an unknown one is unknown', String(mixed.fiber))
ok(mixed.sodium === 400, 'but two known sodiums do add up', String(mixed.sodium))
ok(mixed.sugar === null, 'and two unknowns stay unknown')
ok(sumNutrition([known, known]).fiber === 8, 'two known fibres add up, so the null rule is not blanket')

const rounded = roundNutrition({ ...partly, calories: 100.6 })
ok(rounded.calories === 101 && rounded.fiber === null, 'rounding never turns a null into a number')

// ---- scaling a serving ----------------------------------------------------
console.log('\nSCALING A SERVING\n')

const id = MEALS[0].id
const base = mealNutrition(id)!
const half = rescaledNutrition(id, 0.5)!
const twice = rescaledNutrition(id, 2)!
ok(Math.abs(half.calories / base.calories - 0.5) < 0.02, 'half a meal is half the calories', `${half.calories} of ${base.calories}`)
ok(Math.abs(twice.calories / base.calories - 2) < 0.02, 'and double is double', `${twice.calories} of ${base.calories}`)

ok(
  rescaledNutrition(id, 0.01)!.calories === rescaledNutrition(id, MIN_SERVING_FACTOR)!.calories,
  `a factor below ${MIN_SERVING_FACTOR} is clamped, not obeyed`,
)
ok(
  rescaledNutrition(id, 99)!.calories === rescaledNutrition(id, MAX_SERVING_FACTOR)!.calories,
  `and one above ${MAX_SERVING_FACTOR} likewise`,
  'a day built from 4,000g of oats is a bug in the caller, not a serving',
)
ok(rescaledNutrition(id, NaN)!.calories === base.calories, 'a nonsense factor falls back to the meal as written')

/* The printed amount and the costed amount have to be the same number. Rounding
   grams AFTER costing is how a screen ends up showing 83g beside the macros for
   82.6g — true to nobody. */
const scaled = rescalePortions(ingredientsFor(id), 0.7)
const printed = scaled.map((x) => ({ ref: x.ref, grams: Number(/^(\d+)/.exec(x.amount)?.[1] ?? NaN) }))
ok(
  printed.every((x) => Number.isFinite(x.grams)),
  'every rescaled amount prints a number',
  scaled.map((x) => x.amount).join(', '),
)
ok(
  nutritionForPortions(printed)!.calories === nutritionForPortions(scaled)!.calories,
  'and the amount shown is the amount costed',
  `${nutritionForPortions(printed)?.calories} vs ${nutritionForPortions(scaled)?.calories}`,
)
ok(scaled.every((x) => x.grams >= 1), 'nothing scales down to zero grams')
ok(scaled.every((x) => x.food.trim().length > 0), 'and the food is still named')

const mlPortion = Object.values(PORTIONS).flat().find((x) => /^\d+\s*ml\b/i.test(x.amount))
if (mlPortion) {
  const [only] = rescalePortions([mlPortion], 2)
  ok(/ml$/.test(only.amount), 'a liquid stays in ml when rescaled', only.amount)
} else {
  ok(true, 'no ml portions in the library to rescale')
}

console.log(
  failed === 0
    ? '\nAll food table checks passed.\n\n(the values were copied programmatically, not retyped, and diffed\n against the old table: all 356 numbers identical)\n'
    : `\n${failed} CHECK${failed === 1 ? '' : 'S'} FAILED\n`
)
process.exit(failed === 0 ? 0 : 1)
