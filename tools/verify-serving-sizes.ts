/**
 * Changing how much of a meal the client has.
 *
 * Run: node --experimental-strip-types --import ./tools/_alias-hook.mjs tools/verify-serving-sizes.ts
 *
 * NEVER SHOW STALE MACRO TOTALS, in the brief's words. That is most of what
 * these checks are about: resizing one meal has to recost the whole day from
 * what the meals now provide, and the new figure has to reach the screen, the
 * saved plan and the food log without any of the three rounding it differently
 * or keeping the old one.
 *
 * Resizing is also the only change a client can make that cannot introduce an
 * allergen -- it is the same food in a different amount -- which is why it
 * shipped and ingredient swapping did not. docs/MEAL_PLANNER_AUDIT.md has the
 * measurement behind that decision.
 */
import {
  SERVING_CHOICES,
  applyServings,
  applySwaps,
  buildDay,
  isOfferedServing,
  isRefusal,
  isServingRefusal,
  servedMacros,
  servedPortions,
  type DayPlan,
} from '@/lib/meal-plan'
import { MIN_SERVING_FACTOR, MAX_SERVING_FACTOR, portionLine } from '@/lib/meal-portions'
import { snapshotOf } from '@/lib/meal-plan-store'
import type { FoodPreferences } from '@/lib/food-preferences'
import type { MacroTargets } from '@/lib/nutrition'
import { readFileSync } from 'node:fs'

let failed = 0
const ok = (cond: boolean, label: string, extra = '') => {
  if (!cond) failed++
  console.log(`${cond ? '  ✓ ' : '  ✖ '}${label}${!cond && extra ? '  — ' + extra : ''}`)
}
const codeOnly = (src: string) =>
  src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^[ \t]*\/\/.*$/gm, '').replace(/\{\/\*[\s\S]*?\*\/\}/g, '')

const route = readFileSync('app/api/meal-plan/route.ts', 'utf8')
const screen = readFileSync('components/studio/nutrition/MyPlan.tsx', 'utf8')
const table = readFileSync('lib/food-table.ts', 'utf8')

const PREFS: FoodPreferences = {
  eatingPattern: 'none', allergens: [], allergenNotes: '', dislikes: '', likes: '',
  setAt: '2026-12-01T00:00:00.000Z',
}
const T: MacroTargets = { calories: 2200, protein: 190, carbs: 220, fats: 62 }
const BIG: MacroTargets = { calories: 3200, protein: 134, carbs: 400, fats: 100 }
const day = (t: MacroTargets, o: any = {}) => {
  const d = buildDay(t, PREFS, o)
  if (isRefusal(d)) throw new Error('refused')
  return d
}
const sized = (d: DayPlan, sv: Array<{ index: number; factor: number }>) => {
  const r = applyServings(T, PREFS, d, sv)
  if (isServingRefusal(r)) throw new Error('refused: ' + r.servingRefused)
  return r
}

// ---- the sizes on offer --------------------------------------------------
console.log('\nTHE SIZES ON OFFER\n')

ok(SERVING_CHOICES.length === 6, 'six sizes', String(SERVING_CHOICES.length))
ok(SERVING_CHOICES.includes(1), 'one of which is the library’s own portion')
ok(
  SERVING_CHOICES.every((f) => f >= MIN_SERVING_FACTOR && f <= MAX_SERVING_FACTOR),
  'every size is inside the clamp lib/meal-portions.ts applies',
  'a size outside it would be silently adjusted on the way through, so the client would get a portion they did not pick',
)
ok(
  SERVING_CHOICES.every((f, i) => i === 0 || f > SERVING_CHOICES[i - 1]),
  'and they are in order',
)
ok(isOfferedServing(1.5), 'an offered size is recognised')
ok(!isOfferedServing(1.37), 'and one that is not offered is not', 'a free-form number walks past the clamp')
ok(!isOfferedServing('2'), 'nor a string')
ok(!isOfferedServing(null) && !isOfferedServing(undefined), 'nor nothing at all')

// ---- the totals are recomputed -------------------------------------------
console.log('\nTHE TOTALS ARE RECOMPUTED\n')

const base = day(T, { shape: '3+2' })
const half = sized(base, [{ index: 0, factor: 0.5 }])
const sumOf = (d: DayPlan) => d.meals.reduce((n, m) => n + servedMacros(m).calories, 0)

ok(half.totals.calories < base.totals.calories, 'halving a meal lowers the day', `${base.totals.calories} -> ${half.totals.calories}`)
ok(
  half.totals.calories === sumOf(half),
  'and the total equals the sum of what the meals now provide',
  `${half.totals.calories} vs ${sumOf(half)} — a stale total is the thing the brief names`,
)
ok(
  half.meals.slice(1).every((m) => m.servingFactor === 1),
  'the other meals keep their own size',
)
ok(
  half.meals.map((m) => m.meal.id).join() === base.meals.map((m) => m.meal.id).join(),
  'and resizing swaps nothing out',
)
ok(
  half.gap.calories === half.totals.calories - T.calories,
  'the gap is recomputed too',
  `${half.gap.calories}`,
)

const double = sized(base, [{ index: 0, factor: 2 }])
ok(double.totals.calories > base.totals.calories, 'doubling raises it', `${double.totals.calories}`)
ok(double.totals.calories === sumOf(double), 'and still adds up')

/* Several at once, which is how a client actually closes a gap. */
const allUp = sized(base, base.meals.map((_, i) => ({ index: i, factor: 1.25 })))
ok(allUp.meals.every((m) => m.servingFactor === 1.25), 'every meal can be resized at once')
ok(allUp.totals.calories === sumOf(allUp), 'and the day still adds up')

/* Setting the same meal twice keeps the LAST value rather than compounding. */
const twice = sized(base, [{ index: 0, factor: 2 }, { index: 0, factor: 0.5 }])
ok(
  twice.meals[0].servingFactor === 0.5,
  'setting one meal twice takes the last size, not both',
  `${twice.meals[0].servingFactor} — compounding would give a quarter or a quadruple`,
)

ok(
  servedMacros(base.meals[0]).calories === base.meals[0].meal.calories,
  'a meal at normal size reports the library’s own figure untouched',
)

// ---- over target is not a shortage ---------------------------------------
console.log('\nOVER TARGET IS NOT A SHORTAGE\n')

/* Found by measuring, not by reading. The 3,200-calorie client at five meals
   and half again lands on 3,993 -- 793 OVER -- and limitedBy still read
   'shape', so the screen would have told them another meal would close the
   gap. Resizing is the only change that can cross from under to over, which is
   why this could not have shown up in phases 4 or 5. */
const bigDay = day(BIG, { shape: '5' })
const overshot = applyServings(BIG, PREFS, bigDay, bigDay.meals.map((_, i) => ({ index: i, factor: 1.5 })))
ok(!isServingRefusal(overshot), 'the big client can resize everything up')
if (!isServingRefusal(overshot)) {
  ok(overshot.totals.calories > BIG.calories, 'and overshoots', `${overshot.totals.calories} against ${BIG.calories}`)
  ok(
    overshot.limitedBy === 'nothing',
    'a day OVER target blames nothing',
    `says ${overshot.limitedBy} — "shape" and "library" both mean there is not enough food, which cannot be true of too much`,
  )
}
const stillShort = applyServings(BIG, PREFS, bigDay, [{ index: 0, factor: 0.5 }])
ok(
  !isServingRefusal(stillShort) && stillShort.limitedBy === 'shape',
  'while a day still short keeps its reason',
)
ok(
  !isServingRefusal(stillShort) && !stillShort.withinTolerance,
  'and is still reported as not landing',
)

// ---- the portions follow -------------------------------------------------
console.log('\nTHE PORTIONS FOLLOW\n')

const normalLine = portionLine(servedPortions(base.meals[0]))
const doubleLine = portionLine(servedPortions(double.meals[0]))
ok(normalLine !== doubleLine, 'doubling a meal changes its portion list', normalLine)
ok(/\d/.test(doubleLine), 'to real amounts')
ok(
  !/x2|×2|double/i.test(doubleLine),
  'not a multiplier for the client to apply in their head',
  doubleLine,
)
const g = (line: string) => Number(/^(\d+)g/.exec(line)?.[1] ?? 0)
ok(
  g(doubleLine) === g(normalLine) * 2,
  'the first ingredient really is twice as much',
  `${g(normalLine)}g -> ${g(doubleLine)}g`,
)
ok(
  servedPortions(base.meals[0]) === base.meals[0].ingredients,
  'and a normal-size meal is not rescaled at all',
  'identity, so the existing path cannot be changed by rounding',
)

// ---- it reaches the saved plan and the log -------------------------------
console.log('\nIT REACHES THE SAVED PLAN AND THE LOG\n')

const snapNormal = snapshotOf(base, T, PREFS)
const snapDouble = snapshotOf(double, T, PREFS)
ok(snapNormal.meals[0].servingFactor === 1, 'a normal plan saves size 1')
ok(snapDouble.meals[0].servingFactor === 2, 'and a doubled meal saves size 2')
ok(
  snapDouble.meals[0].calories === servedMacros(double.meals[0]).calories,
  'the macros SAVED are the ones served',
  `${snapDouble.meals[0].calories} vs ${servedMacros(double.meals[0]).calories} — saving the library figure under a resized meal is a plan whose totals do not match its meals`,
)
ok(
  snapDouble.totals.calories === double.totals.calories,
  'and the saved total matches the day on screen',
  `${snapDouble.totals.calories} vs ${double.totals.calories}`,
)
ok(
  !/servingFactor: 1,/.test(readFileSync('lib/meal-plan-store.ts', 'utf8')),
  'the snapshot no longer hardcodes size 1',
  'it did from phase 2 until sizes existed',
)

/* The log is the one that would hurt. Phase 5 exists so the plan and the log
   cannot disagree; logging a meal eaten at one and a half portions at its
   single-portion figure would undo exactly that. */
const logBlock = route.slice(route.indexOf("input.action === 'log'"), route.indexOf("if (input.action !== 'build'"))
ok(/const got = servedMacros\(m\)/.test(logBlock), 'the log records the size asked for')
ok(/portionLine\(servedPortions\(m\)\)/.test(logBlock), 'and the grams to match')
ok(
  !/calories: m\.meal\.calories/.test(logBlock),
  'rather than the library’s own portion',
)

// ---- what the browser may ask for ----------------------------------------
console.log('\nWHAT THE BROWSER MAY ASK FOR\n')

for (const [what, sv] of [
  ['a size that is not offered', [{ index: 0, factor: 1.37 }]],
  ['zero', [{ index: 0, factor: 0 }]],
  ['a negative size', [{ index: 0, factor: -1 }]],
  ['a size past the clamp', [{ index: 0, factor: 100 }]],
  ['an index past the end', [{ index: 99, factor: 2 }]],
  ['a negative index', [{ index: -1, factor: 2 }]],
  ['a fractional index', [{ index: 0.5, factor: 2 }]],
] as Array<[string, Array<{ index: number; factor: number }>]>) {
  ok(isServingRefusal(applyServings(T, PREFS, base, sv)), `${what} is refused`)
}
ok(
  /isOfferedServing/.test(readFileSync('lib/meal-plan.ts', 'utf8')),
  'the check is against the offered list, not a range',
  'a range would admit 1.37, which is not a portion anybody serves',
)
ok(/\.slice\(0, 12\)/.test(route.slice(route.indexOf('const servings'))), 'the list is capped')
ok(
  /servingRefused: day\.servingRefused/.test(route),
  'and a refusal comes back with its reason',
)

// ---- swaps and sizes together --------------------------------------------
console.log('\nSWAPS AND SIZES TOGETHER\n')

const swapped = applySwaps(T, PREFS, double, [{ index: 0, mealId: double.meals[0].swaps[0].id }])
ok(!('swapRefused' in swapped), 'a resized meal can still be swapped')
if (!('swapRefused' in swapped)) {
  ok(
    swapped.meals[0].servingFactor === 1,
    'and the new meal comes at normal size',
    'a size chosen for one meal means nothing once a different meal is in that slot',
  )
  ok(swapped.totals.calories === sumOf(swapped), 'with the day recosted')
}
const swapAt = route.indexOf('const swapped = swaps.length ? applySwaps')
const servAt = route.indexOf('const day = servings.length')
ok(swapAt >= 0 && servAt >= 0, 'the route does both')
ok(
  swapAt >= 0 && servAt >= 0 && swapAt < servAt,
  'swaps first, then sizes',
  'the other order has the swap discard the sizes that were just applied',
)
const sc = codeOnly(screen)
ok(
  /\[\.\.\.swaps, \{ index: i, mealId \}\], \[\]\)/.test(sc),
  'and the screen drops its sizes when it sends a swap',
  'otherwise it sends sizes the server is about to reset',
)

// ---- the screen ----------------------------------------------------------
console.log('\nTHE SCREEN\n')

ok(/servingChoices: SERVING_CHOICES/.test(route), 'the sizes come from the server')
ok(/meal\.servingChoices\.map/.test(sc), 'and the screen offers what it was given')
ok(/SERVING_LABEL/.test(screen), 'in words rather than multipliers')
ok(
  /Half|Double|Normal/.test(screen),
  'that a client can read',
)
ok(
  /servings: nextServings/.test(sc),
  'the request carries the sizes',
)
ok(
  !/calories:/.test(sc.slice(sc.indexOf('servings: nextServings') - 400, sc.indexOf('servings: nextServings'))),
  'and no macro',
)
ok(
  /servings\.filter\(\(x\) => x\.index !== i\)/.test(sc),
  'picking a new size for a meal replaces its old one',
  'appending would leave two sizes for one meal and let the order decide',
)
ok(/disabled=\{f === meal\.servingFactor\}/.test(sc), 'the size already chosen is not offered again')
ok(
  /meal\.calories \/ meal\.servingFactor/.test(sc),
  'each size shows the real calories at that size',
  'from the served figure and the factor, so the screen does not need the unscaled one',
)

// ---- ingredient swap, deliberately absent --------------------------------
console.log('\nINGREDIENT SWAP, DELIBERATELY ABSENT\n')

/* The measurement behind not building it. If this ever stops being true --
   if the food table gains allergen data -- this check fails and the decision
   gets revisited, which is the point of pinning it. */
ok(
  !/allergen/i.test(table),
  'the food table still carries no allergen data',
  'if it does now, ingredient swap can be reconsidered — see docs/MEAL_PLANNER_AUDIT.md',
)
ok(
  !/swapIngredient|ingredientSwap|applyIngredientSwaps/.test(readFileSync('lib/meal-plan.ts', 'utf8')),
  'and nothing swaps an individual ingredient',
  'swapping yoghurt for almond milk in a dairy-flagged meal would produce a tree-nut meal with nothing recording it',
)
ok(
  /Ingredient swap: not built/.test(readFileSync('docs/MEAL_PLANNER_AUDIT.md', 'utf8')),
  'with the reason written down rather than left as a gap',
)

console.log(
  failed === 0
    ? '\nAll serving size checks passed.\n'
    : `\n${failed} CHECK${failed === 1 ? '' : 'S'} FAILED\n`
)
process.exit(failed === 0 ? 0 : 1)
