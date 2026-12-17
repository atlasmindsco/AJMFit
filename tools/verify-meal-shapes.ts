/**
 * How many meals a day, foods they like, and swapping one out.
 *
 * Run: node --experimental-strip-types --import ./tools/_alias-hook.mjs tools/verify-meal-shapes.ts
 *
 * Three features, one rule holding them together: NONE OF THEM MAY MAKE THE
 * NUMBERS WORSE WITHOUT SAYING SO.
 *
 *   A shape is obeyed exactly. A client who asks for three meals gets three
 *   meals, even when three meals cannot hold their calories -- and the day
 *   then says that is why it is short, rather than blaming the library or
 *   saying nothing. Quietly giving them five would be answering a different
 *   question.
 *
 *   A like can only reorder days that ALREADY hit calories and protein. It is
 *   a reason to choose between acceptable days, never a reason to feed
 *   somebody the wrong amount of food. The arithmetic makes that impossible
 *   and there is a check below that fails if it stops being impossible.
 *
 *   A swap is checked twice -- against the alternatives the day offered, and
 *   again directly against the client's allergies and diet -- and the whole
 *   day is recosted afterwards from the library. A stale total is not
 *   reachable.
 */
import {
  LIKE_BONUS_PER_MEAL,
  MAX_LIKE_BONUS,
  OUT_OF_BAND,
  MEAL_SHAPES,
  applySwaps,
  buildDay,
  isRefusal,
  isSwapRefusal,
  likedCount,
  shapeOf,
  withinBand,
  type DayPlan,
} from '@/lib/meal-plan'
import { readFileSync } from 'node:fs'
import { MEALS, isSafe, fitsPattern } from '@/lib/meal-library'
import type { FoodPreferences } from '@/lib/food-preferences'
import type { MacroTargets } from '@/lib/nutrition'

let failed = 0
const ok = (cond: boolean, label: string, extra = '') => {
  if (!cond) failed++
  console.log(`${cond ? '  ✓ ' : '  ✖ '}${label}${!cond && extra ? '  — ' + extra : ''}`)
}

const PREFS: FoodPreferences = {
  eatingPattern: 'none', allergens: [], allergenNotes: '', dislikes: '', likes: '',
  setAt: '2026-12-01T00:00:00.000Z',
}
const T: MacroTargets = { calories: 2200, protein: 190, carbs: 220, fats: 62 }
const BIG: MacroTargets = { calories: 3200, protein: 134, carbs: 400, fats: 100 }
const day = (t: MacroTargets, p: FoodPreferences, o: any = {}) => {
  const d = buildDay(t, p, o)
  if (isRefusal(d)) throw new Error('refused')
  return d
}

// ---- how many meals a day ------------------------------------------------
console.log('\nHOW MANY MEALS A DAY\n')

for (const s of MEAL_SHAPES) {
  const d = day(T, PREFS, { shape: s.value })
  ok(d.meals.length === s.mains + s.snacks, `"${s.label}" gives exactly ${s.mains + s.snacks} meals`, `${d.meals.length}`)
}
ok(
  day(T, PREFS, { shape: '3' }).meals.every((m) => m.meal.slot !== 'snack'),
  'three meals means no snacks',
)
ok(
  day(T, PREFS, { shape: '3+1' }).meals.filter((m) => m.meal.slot === 'snack').length === 1,
  'and one snack means one snack',
)
ok(
  new Set(day(T, PREFS, { shape: '5' }).meals.map((m) => m.meal.id)).size === 5,
  'five meals are five different meals',
)

/* The whole point of the option. The unshaped default has always been three
   mains plus opportunistic snacks, and every caller that predates this gets
   exactly that -- a silent change here would alter every day the coach screen
   has ever produced. */
const unshaped = day(T, PREFS, {})
const oldShape = day(T, PREFS, { shape: null })
ok(
  unshaped.totals.calories === oldShape.totals.calories &&
    unshaped.meals.map((m) => m.meal.id).join() === oldShape.meals.map((m) => m.meal.id).join(),
  'no shape and a null shape are the same day',
)
ok(unshaped.meals.length >= 4, 'and that day still fills snacks opportunistically', `${unshaped.meals.length} meals`)
/* Pins the DEFAULT day's composition, not just its size. Adding an extra main
   to the unshaped path would change every day the coach screen has ever
   produced, and a check on meal COUNT alone does not notice: the count goes up
   either way. This counts the slots. */
for (const slot of ['breakfast', 'lunch', 'dinner'] as const) {
  ok(
    unshaped.meals.filter((m) => m.meal.slot === slot).length === 1,
    `the default day still has exactly one ${slot}`,
    `${unshaped.meals.filter((m) => m.meal.slot === slot).length}`,
  )
}
ok(
  unshaped.meals.filter((m) => m.meal.slot === 'snack').length === unshaped.meals.length - 3,
  'and everything beyond the three mains is a snack',
)

const three = day(T, PREFS, { shape: '3' })
ok(!three.withinTolerance, 'three meals cannot hold 2,200 calories from this library', `${three.totals.calories}`)
ok(
  three.limitedBy === 'shape',
  'and the day says the SHAPE is why, not the library',
  `says ${three.limitedBy} — blaming the library sends somebody looking for a fix that is not the fix`,
)
ok(
  day(T, PREFS, { shape: '3+2' }).limitedBy === 'nothing',
  'a day that lands blames nothing',
)
ok(
  (buildDay(BIG, PREFS, {}) as DayPlan).limitedBy === 'library',
  'and the 3,200-calorie client the library cannot feed still says library',
)

/* Measured, not asserted: more meals really does reach further up. */
const reach = MEAL_SHAPES.map((s) => day(BIG, PREFS, { shape: s.value }).totals.calories)
ok(
  reach[4] > reach[0],
  'five meals reaches further than three for a big target',
  `${reach[0]} -> ${reach[4]} against 3,200`,
)
ok(
  reach[4] < BIG.calories * 0.95,
  'but five meals STILL does not feed a 3,200-calorie client',
  `best is ${reach[4]} — the library needs bigger meals, which no shape fixes`,
)

// ---- foods they like -----------------------------------------------------
console.log('\nFOODS THEY LIKE\n')

ok(likedCount(MEALS, '') === 0, 'no likes, no matches')
ok(likedCount(MEALS, 'zz') === 0, 'and a term under three characters is ignored')
const chickenMeals = likedCount(MEALS, 'chicken')
ok(chickenMeals > 0, 'a term matches meals', `${chickenMeals} meals mention chicken`)
ok(
  likedCount(MEALS, 'chicken') >= MEALS.filter((m) => m.name.toLowerCase().includes('chicken')).length,
  'matching the ingredients as well as the name finds at least as many',
  'a meal with chicken in it that is not named for it should still count',
)

const plain = day(T, PREFS, { shape: '3+2' })
const liked = day(T, { ...PREFS, likes: 'chicken, rice' }, { shape: '3+2' })
ok(
  likedCount(liked.meals.map((m) => m.meal), 'chicken, rice') >=
    likedCount(plain.meals.map((m) => m.meal), 'chicken, rice'),
  'saying what you like gets you at least as much of it',
)
ok(liked.withinTolerance, 'and the day still hits the numbers', `${liked.totals.calories} cal`)

/* The rule that matters. A bonus is capped below the penalty an out-of-band
   day carries, so no amount of liking can promote a day that misfeeds. */
/* THE guarantee, and it is arithmetic rather than a branch: a day that misses
   calories or protein carries OUT_OF_BAND, and the most liking can earn is
   MAX_LIKE_BONUS. While the second is smaller than the first, a liked day that
   misfeeds can never outrank one that does not. Raising the cap breaks this. */
ok(
  MAX_LIKE_BONUS < OUT_OF_BAND,
  'the largest like bonus is smaller than the penalty for missing the targets',
  `${MAX_LIKE_BONUS} vs ${OUT_OF_BAND} — above this, liking the food could outrank being fed correctly`,
)
/* Rounded: 0.15 / 0.05 is 3.0000000000000004 in binary floating point, and a
   check that fails on that is testing IEEE 754 rather than the cap. */
ok(
  Math.round(MAX_LIKE_BONUS / LIKE_BONUS_PER_MEAL) === 3,
  'which is three liked meals before it stops counting',
  String(MAX_LIKE_BONUS / LIKE_BONUS_PER_MEAL),
)
let everOutOfBand = 0
for (const likes of ['chicken', 'chicken, rice, oats', 'oats, eggs, salmon, rice, chicken, yoghurt']) {
  for (const t of [T, { ...T, calories: 1600, protein: 120 }, { ...T, calories: 2600, protein: 200 }]) {
    const d = day(t, { ...PREFS, likes }, { shape: '3+2' })
    const plainD = day(t, PREFS, { shape: '3+2' })
    if (plainD.withinTolerance && !d.withinTolerance) everOutOfBand++
  }
}
ok(
  everOutOfBand === 0,
  'and across nine target-and-likes combinations, a like never pushed a day out of band',
  `${everOutOfBand} did`,
)

// ---- swapping a meal -----------------------------------------------------
console.log('\nSWAPPING A MEAL\n')

const base = day(T, PREFS, { shape: '3+2' })
const first = base.meals[0]
ok(first.swaps.length > 0, 'a meal comes with alternatives attached')

const swapped = applySwaps(T, PREFS, base, [{ index: 0, mealId: first.swaps[0].id }])
ok(!isSwapRefusal(swapped), 'an offered alternative is accepted')
if (!isSwapRefusal(swapped)) {
  ok(swapped.meals[0].meal.id === first.swaps[0].id, 'and takes its place')
  ok(
    swapped.meals.slice(1).map((m) => m.meal.id).join() === base.meals.slice(1).map((m) => m.meal.id).join(),
    'leaving every other meal alone',
    'disliking one dinner should not cost somebody the breakfast they were happy with',
  )
  const resum = swapped.meals.reduce((n, m) => n + m.meal.calories, 0)
  ok(swapped.totals.calories === resum, 'the day is recosted from what is now in it', `${swapped.totals.calories} vs ${resum}`)
  ok(
    swapped.totals.calories !== base.totals.calories || first.swaps[0].calories === first.meal.calories,
    'so the total is never the one from before the swap',
  )
}

ok(isSwapRefusal(applySwaps(T, PREFS, base, [{ index: 99, mealId: first.swaps[0].id }])), 'an index that is not in the day is refused')
ok(isSwapRefusal(applySwaps(T, PREFS, base, [{ index: -1, mealId: first.swaps[0].id }])), 'and a negative one')
ok(isSwapRefusal(applySwaps(T, PREFS, base, [{ index: 0.5, mealId: first.swaps[0].id }])), 'and one that is not whole')
ok(isSwapRefusal(applySwaps(T, PREFS, base, [{ index: 0, mealId: 'does_not_exist' }])), 'a meal that does not exist is refused')

/* The one that protects somebody. A meal the day did not offer for that slot
   is refused even when it is a real meal -- the offered list is filtered on
   allergies and diet, so accepting anything outside it is accepting food that
   was never checked. */
const notOffered = MEALS.find((m) => m.slot === first.meal.slot && !first.swaps.some((s) => s.id === m.id) && m.id !== first.meal.id)
ok(notOffered !== undefined, 'there is a real meal the day did not offer')
ok(
  isSwapRefusal(applySwaps(T, PREFS, base, [{ index: 0, mealId: notOffered!.id }])),
  'and it is refused anyway',
  'the offered list is the allergy-filtered one; anything outside it was never checked',
)

const dairyFree: FoodPreferences = { ...PREFS, allergens: ['dairy'] }
const dairyDay = day(T, dairyFree, { shape: '3+2' })
const dairyMeal = MEALS.find((m) => m.allergens.includes('dairy') && m.slot === dairyDay.meals[0].meal.slot)
ok(dairyMeal !== undefined, 'the library has a dairy meal to try to sneak in')
ok(
  isSwapRefusal(applySwaps(T, dairyFree, dairyDay, [{ index: 0, mealId: dairyMeal!.id }])),
  'a meal carrying a declared allergen can never be swapped in',
)
/* Defence in depth, and honestly labelled: swapsFor already filters on
   allergies and diet, so this second test changes no outcome today and
   removing it fails nothing. It is here for the day swapsFor stops filtering,
   and the check below pins its PRESENCE rather than pretending to exercise it. */
ok(
  /isSafe\(replacement, prefs\.allergens\) \|\| !fitsPattern\(replacement/.test(
    readFileSync('lib/meal-plan.ts', 'utf8'),
  ),
  'and the swap path checks allergies itself rather than only trusting the offered list',
  'redundant today; the offered list is the only thing standing between a swap and an allergen',
)
ok(
  dairyDay.meals.every((m) => isSafe(m.meal, dairyFree.allergens) && fitsPattern(m.meal, dairyFree.eatingPattern)),
  'and everything the day offered was safe to begin with',
)

const twice = applySwaps(T, PREFS, base, [
  { index: 0, mealId: first.swaps[0].id },
  { index: 1, mealId: base.meals[1].swaps[0].id },
])
ok(!isSwapRefusal(twice), 'two swaps in one go are allowed')
if (!isSwapRefusal(twice)) {
  ok(twice.meals[0].meal.id === first.swaps[0].id && twice.meals[1].meal.id === base.meals[1].swaps[0].id, 'and both land')
  ok(twice.meals.length === base.meals.length, 'a swap never changes how many meals there are')
}

ok(
  withinBand({ calories: 2200, protein: 190, carbs: 0, fats: 0 }, T),
  'withinBand agrees a day on target is on target',
)
ok(!withinBand({ calories: 1500, protein: 190, carbs: 0, fats: 0 }, T), 'and that one 32% under is not')

ok(shapeOf('3+2')?.snacks === 2, 'shapeOf reads a shape')
ok(shapeOf('nonsense' as any) === null, 'and returns null for one that does not exist')

console.log(
  failed === 0
    ? '\nAll meal shape checks passed.\n'
    : `\n${failed} CHECK${failed === 1 ? '' : 'S'} FAILED\n`
)
process.exit(failed === 0 ? 0 : 1)
