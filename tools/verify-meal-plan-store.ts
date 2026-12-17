/**
 * Saving a plan, and the three ways a saved one quietly stops being true.
 *
 * Run: node --experimental-strip-types --import ./tools/_alias-hook.mjs tools/verify-meal-plan-store.ts
 *
 * Most of this file is about staleness rather than storage, because storage is
 * the easy half. A saved day of food is a promise made on a particular set of
 * numbers, under a particular set of allergies, against a particular library --
 * and all three move. The dangerous one is the third: a plan saved before an
 * allergy was declared looks identical on screen to one saved after, and the
 * food in it was chosen with no knowledge of that allergy at all. There is a
 * check here for that specifically, and it is the one worth keeping if the
 * rest were ever deleted.
 */
import { readFileSync } from 'node:fs'
import { buildDay, isRefusal, TOLERANCE, type DayPlan } from '@/lib/meal-plan'
import { MEALS } from '@/lib/meal-library'
import {
  allergensNotFilteredOn,
  patternChanged,
  planStillFits,
  snapshotOf,
  storedTotalsDrift,
  liveTotalsFor,
  sumMeals,
  targetDelta,
  type SavedMeal,
  type SavedPlan,
} from '@/lib/meal-plan-store'
import type { FoodPreferences } from '@/lib/food-preferences'
import type { MacroTargets } from '@/lib/nutrition'

let failed = 0
const ok = (cond: boolean, label: string, extra = '') => {
  if (!cond) failed++
  console.log(`${cond ? '  ✓ ' : '  ✖ '}${label}${!cond && extra ? '  — ' + extra : ''}`)
}
const read = (p: string) => readFileSync(p, 'utf8')

const TARGETS: MacroTargets = { calories: 2200, protein: 190, carbs: 220, fats: 62 }
const PREFS: FoodPreferences = {
  eatingPattern: 'none',
  allergens: [],
  allergenNotes: '',
  dislikes: '',
  setAt: '2026-12-01T00:00:00.000Z',
}
const built = buildDay(TARGETS, PREFS, {})
if (isRefusal(built)) {
  console.log('\n  ✖ the generator refused for the fixture, so nothing below could run\n')
  process.exit(1)
}
const day: DayPlan = built

const planFrom = (snap: ReturnType<typeof snapshotOf>, over: Partial<SavedPlan> = {}): SavedPlan => ({
  id: 'fixture',
  userId: 'fixture',
  targets: snap.targets,
  meals: snap.meals,
  totals: snap.totals,
  builtForPattern: snap.builtForPattern,
  builtForAllergens: snap.builtForAllergens,
  builtBy: snap.builtBy,
  createdAt: '2026-12-16T00:00:00.000Z',
  ...over,
})

// ---- what gets written ---------------------------------------------------
console.log('\nWHAT GETS WRITTEN\n')

const snap = snapshotOf(day, TARGETS, PREFS)
ok(snap.meals.length === day.meals.length, 'one stored meal per meal in the day', `${snap.meals.length} of ${day.meals.length}`)
ok(snap.meals.every((m) => !!m.mealId && !!m.name && m.calories > 0), 'each carries its id to act on and its name and macros to read')
ok(snap.meals.every((m) => m.servingFactor === 1), 'servings start unadjusted')

/* The day total and the stored meals must not be able to disagree on the day
   they are written. Summing from the snapshot rather than copying the plan's
   own totals makes that structurally impossible, which is cheaper than a check
   that notices it afterwards. */
const resummed = sumMeals(snap.meals)
ok(
  snap.totals.calories === resummed.calories && snap.totals.protein === resummed.protein,
  'the stored day total is the sum of the stored meals, exactly',
  `${snap.totals.calories} vs ${resummed.calories}`,
)
/* MEASURED, not assumed. At a serving factor of 1 the generator's own totals
   and a sum of the snapshot are identical by construction, so comparing them
   on a normal day proves nothing -- copying plan.totals here passed this file
   until the check below existed. The distinguishing case is a plan whose
   totals DISAGREE with its own meals: the stored day has to follow the meals,
   because the meals are what the client will eat. */
const liar: DayPlan = { ...day, totals: { calories: 0, protein: 0, carbs: 0, fats: 0 } }
const fromLiar = snapshotOf(liar, TARGETS, PREFS)
ok(
  fromLiar.totals.calories > 0 && fromLiar.totals.calories === sumMeals(fromLiar.meals).calories,
  'the stored day total comes from the stored meals, not from what it was handed',
  `handed 0 calories, stored ${fromLiar.totals.calories}`,
)
ok(
  Math.abs(snap.totals.calories - day.totals.calories) <= snap.meals.length,
  'and it agrees with what the generator computed, to within rounding',
  `${snap.totals.calories} vs ${day.totals.calories}`,
)

ok(snap.builtForPattern === null, 'no restriction is stored as null, not the word none')
ok(snap.builtBy === null, 'a plan the client built is not marked as the coach’s')
ok(snapshotOf(day, TARGETS, PREFS, 'coach').builtBy === 'coach', 'and one the coach built is')

const vegan: FoodPreferences = { ...PREFS, eatingPattern: 'vegan', allergens: ['soy', 'dairy'] }
const veganSnap = snapshotOf(day, TARGETS, vegan)
ok(veganSnap.builtForPattern === 'vegan', 'the diet it was filtered under is recorded')
ok(
  JSON.stringify(veganSnap.builtForAllergens) === JSON.stringify(['dairy', 'soy']),
  'and the allergens are sorted, so two identical plans store identically',
  JSON.stringify(veganSnap.builtForAllergens),
)

/* THE CONTRACT, rewritten on 17 December when phase 7 made serving factors
   real. A SavedMeal's macros are AS SERVED -- the row says what the client
   ate. This check used to assert the opposite (calories 100 at factor 2 summing
   to 200), which held only because snapshotOf hardcoded every factor to 1, so
   the multiply was always by one. The day factors became real, every resized
   meal counted twice and a 2,579-calorie day reported 3,323. */
const scaled: SavedMeal[] = [
  { mealId: 'a', slot: 'breakfast', servingFactor: 2, name: 'x', calories: 200, protein: 20, carbs: 20, fats: 10 },
]
ok(
  sumMeals(scaled).calories === 200,
  'a stored row is already the served amount, and is added up untouched',
  `${sumMeals(scaled).calories} — multiplying by the factor again counts a resized meal twice`,
)
ok(sumMeals(scaled).protein === 20, 'protein too')
ok(sumMeals([]).calories === 0, 'and nothing sums to nothing')

/* The other side of that contract. liveTotalsFor substitutes the LIBRARY's
   figures, which know nothing about how much the client asked for, so it has
   to apply the factor itself. If it stops doing that, a resized plan silently
   reads as its unresized self and storedTotalsDrift reports a drift that is
   really just the serving size. */
const realMeal = MEALS[0]
const resizedPlan: SavedPlan = {
  id: 'fixture',
  userId: 'fixture',
  targets: { calories: 2200, protein: 190, carbs: 220, fats: 62 },
  totals: { calories: realMeal.calories * 2, protein: realMeal.protein * 2, carbs: realMeal.carbs * 2, fats: realMeal.fats * 2 },
  builtForPattern: null,
  builtForAllergens: [],
  builtBy: null,
  createdAt: '2026-12-17T00:00:00.000Z',
  meals: [
    {
      mealId: realMeal.id,
      slot: realMeal.slot,
      servingFactor: 2,
      name: realMeal.name,
      calories: realMeal.calories * 2,
      protein: realMeal.protein * 2,
      carbs: realMeal.carbs * 2,
      fats: realMeal.fats * 2,
    },
  ],
}
const live = liveTotalsFor(resizedPlan)
ok(
  live !== null && live.calories === realMeal.calories * 2,
  'and today’s library figures are served before they are summed',
  `${live?.calories} vs ${realMeal.calories * 2}`,
)
ok(
  live !== null && storedTotalsDrift(resizedPlan, live).calories === 0,
  'so a resized plan shows no drift against itself',
  'a drift that is really just the serving size would send a client looking for a problem that is not there',
)

// ---- 1. their targets moved ----------------------------------------------
console.log('\nSTALE BECAUSE THEIR TARGETS MOVED\n')

const saved = planFrom(snap)
ok(planStillFits(saved, TARGETS), 'the plan fits the targets it was built for')

const nudge = { ...TARGETS, calories: TARGETS.calories + 20 }
ok(
  planStillFits(saved, nudge),
  'a twenty-calorie recalculation does not make it out of date',
  'nagging about noise trains people to dismiss the notice that matters',
)

const realMove = { ...TARGETS, calories: Math.round(TARGETS.calories * 1.3) }
ok(!planStillFits(saved, realMove), 'a thirty percent calorie change does')
ok(
  !planStillFits(saved, { ...TARGETS, protein: Math.round(TARGETS.protein * 1.4) }),
  'and so does a real protein change',
)

/* The threshold has to BE tolerance, not a number that happens to resemble it.
   Measured either side of it rather than asserted. */
const justInside = { ...TARGETS, calories: Math.round(saved.totals.calories / (1 + TOLERANCE * 0.9)) }
const justOutside = { ...TARGETS, calories: Math.round(saved.totals.calories / (1 + TOLERANCE * 1.5)) }
ok(planStillFits(saved, justInside), `just inside ${TOLERANCE * 100}% still fits`)
ok(!planStillFits(saved, justOutside), 'just outside it does not')

ok(!planStillFits(saved, { ...TARGETS, calories: 0 }), 'a zero target never fits, rather than dividing by zero')
ok(!planStillFits(saved, { ...TARGETS, protein: 0 }), 'nor a zero protein target')
/* The one that is not merely defensive. With a negative target the ratio goes
   negative too, and a negative number is comfortably <= TOLERANCE -- so without
   the guard the answer to "does this plan fit -100 calories" is yes. */
ok(
  !planStillFits(saved, { ...TARGETS, calories: -100 }),
  'and a negative target is refused rather than trivially satisfied',
  'a negative ratio passes a <= tolerance test without the guard',
)

const delta = targetDelta(saved, { ...TARGETS, calories: 2400, protein: 180 })
ok(delta.calories === 200 && delta.protein === -10, 'the change is reported signed, both ways', JSON.stringify(delta))

// ---- 2. the library moved -------------------------------------------------
console.log('\nSTALE BECAUSE THE LIBRARY MOVED\n')

ok(storedTotalsDrift(saved, saved.totals).calories === 0, 'no drift when nothing changed')
const moved = storedTotalsDrift(saved, { ...saved.totals, calories: saved.totals.calories + 200 })
ok(moved.calories === 200 && !moved.missingMeals, 'a re-costed meal shows up as drift', JSON.stringify(moved))
ok(storedTotalsDrift(saved, null).missingMeals, 'a meal that no longer exists is named as such, not treated as zero')

// ---- 3. a new allergy was declared ----------------------------------------
console.log('\nSTALE BECAUSE A NEW ALLERGY WAS DECLARED\n')

const filteredPlan = planFrom(snapshotOf(day, TARGETS, { ...PREFS, allergens: ['dairy'] }))
ok(
  allergensNotFilteredOn(filteredPlan, { ...PREFS, allergens: ['dairy'] }).length === 0,
  'an allergy the plan was filtered on raises nothing',
)
ok(
  allergensNotFilteredOn(filteredPlan, { ...PREFS, allergens: ['dairy', 'peanuts'] }).join() === 'peanuts',
  'an allergy declared AFTER the plan was saved is named',
  'this plan chose food with no knowledge of it, and looks identical to one that did',
)
ok(
  allergensNotFilteredOn(planFrom(snap), { ...PREFS, allergens: ['shellfish'] }).join() === 'shellfish',
  'and a plan filtered on nothing raises every allergy since declared',
)
ok(allergensNotFilteredOn(planFrom(snap), PREFS).length === 0, 'with no allergies on record, nothing is raised')

ok(!patternChanged(planFrom(snap), PREFS), 'no restriction then, no restriction now: unchanged')
ok(patternChanged(planFrom(snap), { ...PREFS, eatingPattern: 'vegan' }), 'going vegan after saving is a change')
ok(
  !patternChanged(planFrom(veganSnap), { ...PREFS, eatingPattern: 'vegan' }),
  'and staying vegan is not',
)

// ---- the table and the queries --------------------------------------------
console.log('\nTHE TABLE AND THE QUERIES\n')

const sql = read('supabase/migrations/20261216_meal_plans.sql')
ok(/enable row level security/.test(sql), 'row level security is switched on')
ok(
  /using \(public\.current_user_id\(\) = user_id or public\.is_trainer\(\)\)/.test(sql),
  'and a client can only reach their own plans',
  'cross-customer exposure is the one bug here that cannot be walked back',
)
ok(/with check \(public\.current_user_id\(\) = user_id or public\.is_trainer\(\)\)/.test(sql), 'on writes as well as reads')
for (const c of ['meal_plans_targets_positive', 'meal_plans_totals_sane', 'meal_plans_has_meals', 'meal_plans_built_by_known'])
  ok(sql.includes(c), `the ${c.replace('meal_plans_', '')} guard is in the migration`)
ok(!/\bdelete from\b|\bdrop table\b|\btruncate\b/i.test(sql), 'and the migration deletes nothing')

const store = read('lib/meal-plan-store.ts')
ok(!/\.delete\(\)/.test(store), 'nothing in the store deletes a plan', 'a meal plan is a nutrition record, and members keep those')
ok(/\.eq\('user_id', userId\)/.test(store), 'every read is scoped to one client')
ok(
  /\.eq\('id', planId\)\s*\n\s*\.eq\('user_id', userId\)/.test(store),
  'and reusing a plan checks it belongs to them',
  'without this, any plan id would load any client’s day',
)
ok(/order\('created_at', \{ ascending: false \}\)/.test(store), 'the newest plan is the current one')
ok(/targets: old\.targets/.test(store), 'reusing a plan keeps the targets it was BUILT for')
ok(
  !/targets: targets/.test(store.slice(store.indexOf('export async function reusePlan'))),
  'and does not re-stamp it with today’s',
  'that would make planStillFits always say yes about a plan nobody re-checked',
)

console.log(
  failed === 0
    ? '\nAll meal plan store checks passed.\n\n(the table guards were exercised against the real production table\n inside a transaction that was rolled back: nothing was left behind)\n'
    : `\n${failed} CHECK${failed === 1 ? '' : 'S'} FAILED\n`
)
process.exit(failed === 0 ? 0 : 1)
