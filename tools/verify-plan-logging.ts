/**
 * Logging a meal the app planned.
 *
 * Run: node --experimental-strip-types --import ./tools/_alias-hook.mjs tools/verify-plan-logging.ts
 *
 * THE ONE THING THIS FEATURE MUST NOT DO is produce a second set of numbers
 * for food AJM Fit itself specified. The ordinary logging path resolves a
 * photo or a phrase into components and looks each one up; a planned meal
 * needs none of that, because the app chose the ingredients and the grams.
 * Re-estimating would give the client a logged day that disagrees with the
 * plan they followed, and the worse number would be the one in the log.
 *
 * So the checks below are mostly about SAMENESS -- that what lands in the log
 * is the meal's own macros and the meal's own portion list, not a recomputation
 * of either -- and about the two ways this can go quietly wrong: the date and
 * the double press.
 */
import {
  DATE_SLACK_DAYS,
  SLOT_MEAL_NAME,
  STANDARD_MEAL_SLOTS,
  alreadyLogged,
  isPlausibleLogDate,
  rowsForMeals,
} from '@/lib/plan-logging'
import { FOOD_LOG_SOURCES, sourceLabel, trustOf, needsEstimateMark } from '@/lib/food-log-quality'
import { MEALS, type MealSlot } from '@/lib/meal-library'
import { ingredientsFor, portionLine, mealNutrition } from '@/lib/meal-portions'
import { readFileSync } from 'node:fs'

let failed = 0
const ok = (cond: boolean, label: string, extra = '') => {
  if (!cond) failed++
  console.log(`${cond ? '  ✓ ' : '  ✖ '}${label}${!cond && extra ? '  — ' + extra : ''}`)
}

/* Every read strips CR. Several checks below match on a newline -- e.g.
   NextResponse.json(...)\n to find the end of a payload -- and git is set to
   core.autocrlf=true here, so a Windows checkout hands back \r\n and those
   patterns silently match NOTHING. That failed open: "found 0 payloads" is a
   pass for any check phrased as "none of the payloads contains X". CI runs on
   Linux and never saw it. */
const read = (p: string) => readFileSync(p, 'utf8').replace(/\r\n/g, '\n')

const lib = read('lib/plan-logging.ts')
const route = read('app/api/meal-plan/route.ts')
const screen = read('components/studio/nutrition/MyPlan.tsx')

const asLoggable = (id: string) => {
  const m = MEALS.find((x) => x.id === id)!
  return {
    slot: m.slot,
    name: m.name,
    calories: m.calories,
    protein: m.protein,
    carbs: m.carbs,
    fats: m.fats,
    ingredientLine: portionLine(ingredientsFor(m.id)),
  }
}

// ---- one source of truth -------------------------------------------------
console.log('\nONE SOURCE OF TRUTH\n')

const sample = MEALS.slice(0, 12).map((m) => m.id)
let macroMismatch = 0
let servingMismatch = 0
for (const id of sample) {
  const m = MEALS.find((x) => x.id === id)!
  const [row] = rowsForMeals([asLoggable(id)])
  if (
    row.calories !== Math.round(m.calories) ||
    row.protein !== Math.round(m.protein) ||
    row.carbs !== Math.round(m.carbs) ||
    row.fats !== Math.round(m.fats)
  ) {
    macroMismatch++
  }
  if (row.servingSize !== portionLine(ingredientsFor(id))) servingMismatch++
}
ok(macroMismatch === 0, `${sample.length} meals log the macros the library already holds`, `${macroMismatch} differ`)
ok(
  servingMismatch === 0,
  'and the portion list the plan gave, as the serving',
  'the grams the client was told to eat are the grams recorded, not a guess at them',
)

/* The thing a future change is most likely to do: recompute the macros from
   the portions on the way into the log.

   MEASURED, because the first version of this comment guessed and guessed too
   high: across all 56 meals, recomputing changes the calories of exactly ONE,
   by ONE calorie. So the argument against it is not the size of today's drift.
   It is that a second calculation is a second answer -- the brief's words are
   'do not duplicate nutritional data between systems' -- and two answers that
   agree today are still two answers to maintain, diverging the first time
   either side is touched. The plan and the log read from one place. */
let driftFromRecompute = 0
let worstDrift = 0
for (const m of MEALS) {
  const n = mealNutrition(m.id)
  if (!n) continue
  const d = Math.abs(n.calories - m.calories)
  if (d > 0) driftFromRecompute++
  if (d > worstDrift) worstDrift = d
}
ok(
  driftFromRecompute <= 1 && worstDrift <= 1,
  `recomputing would move ${driftFromRecompute} of ${MEALS.length} meals, by at most ${worstDrift} cal`,
  'if this grows, the two paths have started to disagree and one of them is wrong',
)
ok(
  !/nutritionForPortions|sumNutrition|caloriesFromMacros/.test(lib),
  'so the logging module does not recompute anything',
  'the meal library is the source of truth; a second calculation is a second answer',
)
/* Comments stripped first. The last two phases each had a check that passed
   by matching prose in the file it was checking, this file's own doc comment
   mentions USDA by name, and a check that reads its own explanation is not a
   check. */
const codeOnly = (src: string) =>
  src
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^[ \t]*\/\/.*$/gm, '')
ok(
  !/usda|openai|gpt|fetch\(/i.test(codeOnly(lib)),
  'and looks nothing up',
  'the whole point is that a planned meal needs no lookup',
)

// ---- provenance ----------------------------------------------------------
console.log('\nPROVENANCE\n')

ok(FOOD_LOG_SOURCES.includes('plan' as never), "'plan' is a source the app knows")
ok(trustOf('plan') === 'database', "and is classed as database, not estimated", trustOf('plan'))
ok(sourceLabel('plan') === 'From your meal plan', 'with a label a client can read', sourceLabel('plan'))
ok(!needsEstimateMark('plan'), 'and no estimate mark, because the app is not guessing here')
ok(
  /source: 'plan'/.test(route),
  'the route stamps it',
)
ok(
  !/source: 'gpt'|source: 'mixed'|source: 'manual'/.test(route),
  'and does not borrow a provenance value that means something else',
)
ok(
  /confidence: null/.test(route),
  'with no confidence score, because there is no estimate to be confident about',
)

// ---- the date ------------------------------------------------------------
console.log('\nTHE DATE\n')

const now = new Date('2026-12-16T03:00:00Z')
ok(isPlausibleLogDate('2026-12-16', now), "the server's own date is accepted")
ok(isPlausibleLogDate('2026-12-15', now), 'and the day before, for a client behind UTC')
ok(isPlausibleLogDate('2026-12-17', now), 'and the day after, for one ahead of it')
ok(!isPlausibleLogDate('2026-12-13', now), 'three days out is refused')
ok(!isPlausibleLogDate('2026-11-16', now), 'and a month out')
ok(!isPlausibleLogDate('', now), 'an empty string is refused')
ok(!isPlausibleLogDate(undefined, now), 'and a missing date')
ok(!isPlausibleLogDate('16/12/2026', now), 'and one in the wrong format')
ok(!isPlausibleLogDate('2026-13-45', now), 'and one that is not a real day')
ok(!isPlausibleLogDate(20261216, now), 'and a number')
ok(DATE_SLACK_DAYS === 1, 'the window is one day either side', String(DATE_SLACK_DAYS))

/* THE BUG THIS AVOIDS, written down because it has already happened once in
   this codebase. food_logs.date defaults to current_date, which is UTC on
   Supabase, and an evening entry was filed under tomorrow and vanished from
   today. lib/nutrition.ts fixed it by stamping localDate() -- correct there,
   because that code runs in the client's browser. This path runs on a server,
   where localDate() is UTC, so calling it here would put the bug straight
   back for every client west of Greenwich, which is all of them. */
ok(
  !/localDate\(\)/.test(route.slice(route.indexOf("input.action === 'log'"), route.indexOf("if (input.action !== 'build'"))),
  "the log path does not stamp the SERVER's date",
  'that is UTC on Vercel and would file an evening meal under tomorrow',
)
ok(
  /date: forDate/.test(route) && /const forDate = input\.date as string/.test(route),
  "it stamps the date the client's own browser sent",
)
ok(
  /isPlausibleLogDate\(input\.date\)/.test(route),
  'after checking it is close to today',
)
ok(
  /const localDate = \(\) => \{/.test(screen) && /d\.getFullYear\(\)/.test(screen),
  "and the browser builds that date from ITS clock",
)

// ---- pressing it twice ---------------------------------------------------
console.log('\nPRESSING IT TWICE\n')

const rows = rowsForMeals([asLoggable(MEALS[0].id), asLoggable(MEALS[1].id)])
ok(alreadyLogged(rows, []).length === 0, 'an empty log clashes with nothing')
ok(alreadyLogged(rows, [rows[0].foodName]).length === 1, 'one already there is one clash')
ok(alreadyLogged(rows, rows.map((r) => r.foodName)).length === 2, 'both already there is two')
ok(
  alreadyLogged(rows, [rows[0].foodName.toUpperCase()]).length === 1,
  'and the match ignores case and spacing',
)
ok(
  alreadyLogged(rows, ['  ' + rows[0].foodName + ' ']).length === 1,
  'including padding',
)
ok(
  /\.eq\('source', 'plan'\)/.test(route),
  'the clash check looks only at rows logged from a plan',
  'food they logged by hand is their business and is not matched against',
)
ok(
  /status: 409/.test(route) && /alreadyLogged: clash\.map/.test(route),
  'and a second press is refused, naming what is already there',
)
/* Both positions are checked for EXISTENCE first. Written as a bare indexOf
   comparison this passed when the clash check was deleted outright: a missing
   string gives -1, and -1 is less than everything, so the check reported the
   right order for code that no longer had one. */
const clashAt = route.indexOf('const clash = alreadyLogged(rows')
const insertAt = route.indexOf(".from('food_logs')\n      .insert(")
ok(clashAt >= 0, 'the clash check is still in the route')
ok(insertAt >= 0, 'and so is the write')
ok(
  clashAt >= 0 && insertAt >= 0 && clashAt < insertAt,
  'with the check BEFORE the write',
  'otherwise the refusal arrives after the day has already doubled',
)
ok(/if \(clash\.length\) \{/.test(route), 'and a clash actually stops it')

// ---- the meal it lands under ---------------------------------------------
console.log('\nTHE MEAL IT LANDS UNDER\n')

for (const slot of ['breakfast', 'lunch', 'dinner', 'snack'] as MealSlot[]) {
  ok(
    typeof SLOT_MEAL_NAME[slot] === 'string' && SLOT_MEAL_NAME[slot].length > 0,
    `${slot} maps to a meal heading`,
    SLOT_MEAL_NAME[slot],
  )
}
ok(STANDARD_MEAL_SLOTS.length === 4, 'four standard headings are created when a client has none')
ok(
  STANDARD_MEAL_SLOTS.map((s) => s.name).join() === 'Breakfast,Lunch,Dinner,Snack',
  'named exactly as the eleven clients who already have them',
  STANDARD_MEAL_SLOTS.map((s) => s.name).join(),
)
ok(
  STANDARD_MEAL_SLOTS.map((s) => s.order).join() === '0,1,2,3',
  'and ordered the same way',
)
ok(
  new Set(Object.values(SLOT_MEAL_NAME)).size === 4,
  'every slot has its own heading',
)
/* All 251 food logs written so far carry a meal. A row without one is counted
   in the day's total and shown under no heading, which is a client reading
   2,200 logged calories and seeing no food. */
ok(
  /meal_id: slotId\(r\.slot\)/.test(route),
  'every logged row is given a heading',
)
ok(
  /if \(missing\.length\) \{/.test(route) && /\.from\('meals'\)\s*\n\s*\.insert\(/.test(route),
  'and the headings are created first for the six clients who have none',
)

// ---- what is NOT gated ---------------------------------------------------
console.log('\nWHAT IS NOT GATED\n')

/* Every food log written so far goes through the browser under row level
   security with no status check. Gating this path would quietly take away
   something every client has today, which is the thing the brief is most
   explicit about. */
ok(
  route.indexOf("input.action === 'log'") < route.indexOf('if (!who.canBuild)'),
  'logging is reached before the membership gate',
  'logging food is not a paid feature today and must not become one by accident',
)
ok(
  /A new plan needs an active membership/.test(route),
  'and the gate still guards BUILDING',
)

const logBlock = route.slice(route.indexOf("input.action === 'log'"), route.indexOf("if (input.action !== 'build'"))
/* The INSERT block is checked for any mention of the request body at all,
   rather than for particular field names. Spelled as a list of names, this
   passed against a cast -- writing the value as (input as {calories?: number})
   is enough to walk around a regex looking for input.calories. The only things
   the browser may contribute to a logged row are the date and which meal, and
   both are read and validated well above this point. */
const insertBlock = logBlock.slice(
  logBlock.indexOf(".from('food_logs')\n      .insert("),
  logBlock.indexOf(".select('id, food_name, calories')")
)
ok(insertBlock.length > 100, 'the insert block was found to check', String(insertBlock.length))
ok(
  !/\binput\b/.test(insertBlock),
  'the row that is written mentions the request body nowhere',
  'not a calorie, not a macro, not an id — every number comes from the library',
)
ok(
  !/user_id: input\.|input\.userId/.test(logBlock),
  'and no client id either',
)
ok(
  /mealIndex/.test(logBlock) && /No such meal in this plan/.test(logBlock),
  'an index outside the plan is refused rather than logging the whole day',
  '"log this meal" turning into "log all five" is found a day later',
)

console.log(
  failed === 0
    ? '\nAll plan logging checks passed.\n'
    : `\n${failed} CHECK${failed === 1 ? '' : 'S'} FAILED\n`
)
process.exit(failed === 0 ? 0 : 1)
