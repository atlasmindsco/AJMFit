/**
 * Whether a vegan client can actually be fed, and whether the food is honest.
 *
 * Run: node --experimental-strip-types --import ./tools/_alias-hook.mjs tools/verify-vegan-coverage.ts
 *
 * WHAT WAS WRONG. Picking the best meal in every slot, the most protein a vegan
 * day could contain was 158g, and the builder reached 135g because the calorie
 * band stopped it taking all five bests at once. A vegan client on 190g could
 * not be fed at any serving size by any combination of the library. That is an
 * arithmetic ceiling, not a ranking problem, and no amount of swapping or
 * resizing could have got past it.
 *
 * The ceiling was never the ingredients: the food table already held seitan at
 * 25g of protein per 141 calories and firm tofu at 17g per 144. Almost no vegan
 * MEAL used them in quantity.
 *
 * THE TWO THINGS THAT MUST STAY TRUE. A vegan meal must be genuinely vegan --
 * the brief forbids serving de-meated normal meals -- and its allergens must be
 * right, because seitan is wheat protein and a vegan avoiding gluten who is
 * served seitan has been failed in the worst way this file can fail anybody.
 */
import { MEALS, filterMeals, type Meal } from '@/lib/meal-library'
import { PORTIONS } from '@/lib/meal-portions'
import { FOOD_TABLE } from '@/lib/food-table'
import { buildDay, isRefusal } from '@/lib/meal-plan'
import type { FoodPreferences } from '@/lib/food-preferences'
import type { MacroTargets } from '@/lib/nutrition'

let failed = 0
const ok = (cond: boolean, label: string, extra = '') => {
  if (!cond) failed++
  console.log(`${cond ? '  ✓ ' : '  ✖ '}${label}${!cond && extra ? '  — ' + extra : ''}`)
}

const BASE = { allergens: [], allergenNotes: '', dislikes: '', likes: '', setAt: '2026-12-01T00:00:00.000Z' }
const vegan: FoodPreferences = { ...BASE, eatingPattern: 'vegan' } as FoodPreferences
const SLOTS = ['breakfast', 'lunch', 'dinner', 'snack'] as const
const NEW = ['v13', 'v14', 'v15', 'v16', 'v17', 'v18', 'v19', 'v20', 'v21', 'v22']

const ceilingFor = (prefs: FoodPreferences): number => {
  const main = (['breakfast', 'lunch', 'dinner'] as const).map((s) => {
    const pool = filterMeals(prefs, { slot: s })
    return pool.length ? Math.max(...pool.map((m) => m.protein)) : 0
  })
  const snacks = filterMeals(prefs, { slot: 'snack' }).map((m) => m.protein).sort((a, b) => b - a).slice(0, 2)
  return main.reduce((a, c) => a + c, 0) + snacks.reduce((a, c) => a + c, 0)
}

// ---- a vegan client can be fed -------------------------------------------
console.log('\nA VEGAN CLIENT CAN BE FED\n')

const ceiling = ceilingFor(vegan)
ok(ceiling >= 200, 'the most protein a vegan day can hold clears 200g', `${ceiling}g — it was 158g, which capped a 190g client below their target forever`)

const midTarget: MacroTargets = { calories: 2200, protein: 190, carbs: 220, fats: 62 }
const day = buildDay(midTarget, vegan, { shape: '3+2' })
ok(!isRefusal(day), 'a 2,200 calorie 190g day is produced rather than refused')
ok(!isRefusal(day) && day.withinTolerance, 'and lands inside the band', isRefusal(day) ? 'refused' : `${day.totals.calories}cal ${day.totals.protein}p`)
ok(
  !isRefusal(day) && day.totals.protein >= 170,
  'with protein near the target rather than 55g short',
  isRefusal(day) ? 'refused' : `${day.totals.protein}p`,
)

/* The honest limit, pinned so it stays visible: a very large day still needs
   five meals, and that is true for everybody, not just vegans. */
const bigTarget: MacroTargets = { calories: 3200, protein: 220, carbs: 350, fats: 90 }
const big5 = buildDay(bigTarget, vegan, { shape: '5' })
ok(!isRefusal(big5) && big5.withinTolerance, 'a 3,200 calorie day works at five meals', isRefusal(big5) ? 'refused' : `${big5.totals.calories}cal`)
const big32 = buildDay(bigTarget, vegan, { shape: '3+2' })
ok(
  !isRefusal(big32) && !big32.withinTolerance && big32.limitedBy === 'shape',
  'and at three-plus-two it says the shape is the limit rather than pretending',
  isRefusal(big32) ? 'refused' : String(big32.limitedBy),
)
const big32Omni = buildDay(bigTarget, { ...BASE, eatingPattern: 'none' } as FoodPreferences, { shape: '3+2' })
ok(
  !isRefusal(big32Omni) && !big32Omni.withinTolerance,
  'which is not a vegan problem — the same target misses on a normal diet too',
)

// ---- every slot has a real choice ----------------------------------------
console.log('\nEVERY SLOT HAS A REAL CHOICE\n')

for (const slot of SLOTS) {
  const n = filterMeals(vegan, { slot }).length
  ok(n >= 6, `vegan ${slot}: ${n} meals`, 'fewer than six in a slot is a rut')
}

/* The thinnest case in the whole library, and the one most likely to be
   forgotten: high-protein plant cooking drifts towards soy. */
const soyFree: FoodPreferences = { ...vegan, allergens: ['soy'] }
for (const slot of SLOTS) {
  const n = filterMeals(soyFree, { slot }).length
  ok(n >= 3, `vegan and soy-free ${slot}: ${n} meals`, 'two is the same meal twice')
}
ok(
  ceilingFor(soyFree) >= 150,
  'and a vegan avoiding soy can still reach 150g of protein',
  `${ceilingFor(soyFree)}g`,
)
const soyFreeNew = NEW.filter((id) => !MEALS.find((m) => m.id === id)!.allergens.includes('soy'))
ok(soyFreeNew.length >= 3, 'at least three of the new meals carry no soy', soyFreeNew.join(', '))

// ---- the new meals are genuinely vegan -----------------------------------
console.log('\nTHE NEW MEALS ARE GENUINELY VEGAN\n')

const veganIds = new Set(filterMeals(vegan, {}).map((m) => m.id))
const notVegan = NEW.filter((id) => !veganIds.has(id))
ok(notVegan.length === 0, 'every new meal survives the vegan filter', notVegan.join(', '))

const ANIMAL_FOODS = /chicken|turkey|beef|pork|salmon|tuna|cod|prawn|jerky|egg|whey|honey|yoghurt|skyr|cheese|cheddar|parmesan|halloumi|cottage|cream|milk_semi|milk_skimmed/
const withAnimalFood: string[] = []
for (const id of NEW) {
  for (const part of PORTIONS[id] ?? []) {
    const key = part.ref
    if (ANIMAL_FOODS.test(key)) withAnimalFood.push(`${id}:${key}`)
  }
}
ok(withAnimalFood.length === 0, 'and none contains an animal food in its portions', withAnimalFood.join(', '))

/* Designed vegan rather than de-meated: each one is built AROUND a plant
   protein, not padded with vegetables where the meat used to be. */
const PLANT_PROTEIN = ['seitan', 'tofu_firm', 'tempeh', 'pea_protein', 'edamame', 'lentils_dry', 'chickpeas', 'black_beans', 'white_beans', 'kidney_beans']
const unanchored: string[] = []
for (const id of NEW) {
  const keys = (PORTIONS[id] ?? []).map((part) => part.ref)
  if (!keys.some((k) => PLANT_PROTEIN.includes(k))) unanchored.push(id)
}
ok(unanchored.length === 0, 'each is built around a plant protein source', unanchored.join(', '))

// ---- the allergens are right ---------------------------------------------
console.log('\nTHE ALLERGENS ARE RIGHT\n')

/* Derived from the portions rather than trusted. This is the check worth having
   in this file: a meal's allergen list is the only thing standing between a
   client and the one ingredient that hurts them, and it is typed by hand.
   Applied to the WHOLE library, not just the new rows -- a rule that only
   watches today's additions stops working tomorrow. */
const FOOD_ALLERGEN: Record<string, string> = {
  seitan: 'wheat_gluten', bread_wholemeal: 'wheat_gluten', bread_rye: 'wheat_gluten',
  pasta_cooked: 'wheat_gluten', couscous_cooked: 'wheat_gluten', pitta: 'wheat_gluten',
  tortilla: 'wheat_gluten', crackers: 'wheat_gluten', falafel: 'wheat_gluten',
  tofu_firm: 'soy', tempeh: 'soy', edamame: 'soy', soy_sauce: 'soy', soy_milk: 'soy',
  peanut_butter: 'peanuts', almonds: 'tree_nuts', tahini: 'sesame', hummus: 'sesame',
  egg: 'eggs', egg_white: 'eggs', whey: 'dairy', greek_yoghurt_0: 'dairy',
  cottage_cheese: 'dairy', cream_cheese: 'dairy', cheddar: 'dairy', parmesan: 'dairy',
  halloumi: 'dairy', skyr: 'dairy', milk_semi: 'dairy', milk_skimmed: 'dairy', soured_cream: 'dairy',
  salmon: 'fish', smoked_salmon: 'fish', salmon_tinned: 'fish', tuna_water: 'fish', cod: 'fish',
  prawns: 'shellfish',
}
const missingAllergen: string[] = []
for (const meal of MEALS) {
  const parts = PORTIONS[meal.id]
  if (!parts) continue
  for (const part of parts) {
    const key = part.ref
    const needs = FOOD_ALLERGEN[key]
    if (needs && !meal.allergens.includes(needs as Meal['allergens'][number])) {
      missingAllergen.push(`${meal.id} has ${key} but not ${needs}`)
    }
  }
}
ok(
  missingAllergen.length === 0,
  'every meal declares the allergen of every food it contains',
  missingAllergen.slice(0, 6).join(' | '),
)

const seitanMeals = MEALS.filter((m) => (PORTIONS[m.id] ?? []).some((part) => (part.ref) === 'seitan'))
ok(seitanMeals.length > 0, 'the library uses seitan', 'if this is 0 the next check is vacuous')
ok(
  seitanMeals.every((m) => m.allergens.includes('wheat_gluten')),
  'AND EVERY SEITAN MEAL IS FLAGGED WHEAT GLUTEN',
  'seitan is wheat protein; serving it to a vegan avoiding gluten is the worst mistake available here',
)

const glutenFree: FoodPreferences = { ...vegan, allergens: ['wheat_gluten'] }
const glutenFreeIds = new Set(filterMeals(glutenFree, {}).map((m) => m.id))
ok(
  !glutenFreeIds.has('v18') && !glutenFreeIds.has('v16') && !glutenFreeIds.has('v14'),
  'so a vegan avoiding gluten is never offered one',
)
ok(
  filterMeals(glutenFree, { slot: 'dinner' }).length >= 4,
  'and still has dinners',
  String(filterMeals(glutenFree, { slot: 'dinner' }).length),
)

// ---- the macros come from the portions -----------------------------------
console.log('\nTHE MACROS COME FROM THE PORTIONS\n')

/* verify-meal-portions.ts already fails a meal that drifts more than 12% from
   its portion list. These are tighter, because these eight were COMPUTED from
   the table rather than estimated and should sit within rounding. */
const drifted: string[] = []
for (const id of NEW) {
  const meal = MEALS.find((m) => m.id === id)!
  let cal = 0, pro = 0
  for (const part of PORTIONS[id] ?? []) {
    const { ref: key, grams } = part
    const row = FOOD_TABLE[key as keyof typeof FOOD_TABLE] as unknown as number[]
    cal += (row[0] * grams) / 100
    pro += (row[1] * grams) / 100
  }
  if (Math.abs(Math.round(cal) - meal.calories) > 1 || Math.abs(Math.round(pro) - meal.protein) > 1) {
    drifted.push(`${id} says ${meal.calories}/${meal.protein} but costs ${Math.round(cal)}/${Math.round(pro)}`)
  }
}
ok(drifted.length === 0, 'each new meal matches its portions to within rounding', drifted.join(' | '))
ok(
  NEW.every((id) => (PORTIONS[id] ?? []).length >= 3),
  'and every one has a real portion list',
)

console.log(
  failed === 0
    ? '\nAll vegan coverage checks passed.\n'
    : `\n${failed} CHECK${failed === 1 ? '' : 'S'} FAILED\n`
)
process.exit(failed === 0 ? 0 : 1)
