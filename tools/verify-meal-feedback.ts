/**
 * Learning from what a client presses -- and the lines it may not cross.
 *
 * Run: node --experimental-strip-types --import ./tools/_alias-hook.mjs tools/verify-meal-feedback.ts
 *
 * This is the phase with the most ways to do harm, so most of these checks are
 * about what the feature is NOT allowed to do:
 *
 *   IT NEVER FILTERS. A verdict of 'less' moves a meal down the order. It
 *   cannot hide a meal and it cannot empty a pool. There are four vegan
 *   breakfasts; a client who presses "not for me" on all four still gets one,
 *   ranked worst, rather than a refusal. The route to "never show me this" is
 *   the dislikes field, which the client can read and undo.
 *
 *   IT IS NEVER AN ALLERGY. The brief says do not infer allergies or medical
 *   restrictions from behaviour. The way to honour that is for the two to share
 *   no code path, and there are checks here that fail if they ever do.
 *
 *   IT NEVER MISFEEDS. The largest shift any amount of pressing can produce is
 *   0.3, against the whole point a day carries for missing calories or protein.
 *   That is arithmetic, not intent.
 *
 *   IT IS NEVER SILENT. Everything it has picked up is on the screen with a way
 *   to undo each line, because a preference the app acts on and does not
 *   disclose is one the client cannot correct.
 */
import {
  MAX_FEEDBACK_SHIFT,
  MORE_WEIGHT,
  LESS_WEIGHT,
  SWAP_WEIGHT_FRACTION,
  feedbackByMeal,
  feedbackShift,
  isVerdict,
  summarise,
  weightOf,
  type MealFeedback,
} from '@/lib/meal-feedback'
import { OUT_OF_BAND, buildDay, isRefusal } from '@/lib/meal-plan'
import { MEALS, filterMeals } from '@/lib/meal-library'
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

const lib = readFileSync('lib/meal-feedback.ts', 'utf8')
const plan = readFileSync('lib/meal-plan.ts', 'utf8')
const route = readFileSync('app/api/meal-plan/route.ts', 'utf8')
const screen = readFileSync('components/studio/nutrition/MyPlan.tsx', 'utf8')
const sql = readFileSync('supabase/migrations/20261217_meal_feedback.sql', 'utf8')
/* Comments stripped. The migration's header explains at length what this table
   may never do -- including the words "allergen" and "five-point rating" -- so
   a check reading the raw file matches the explanation rather than the schema.
   Third time this pattern has bitten in this project; it is the single most
   common way one of these checks passes for the wrong reason. */
const sqlCode = sql.replace(/^\s*--.*$/gm, '')

const PREFS: FoodPreferences = {
  eatingPattern: 'none', allergens: [], allergenNotes: '', dislikes: '', likes: '',
  setAt: '2026-12-01T00:00:00.000Z',
}
const VEGAN: FoodPreferences = { ...PREFS, eatingPattern: 'vegan' }
const T: MacroTargets = { calories: 2200, protein: 190, carbs: 220, fats: 62 }
const fb = (rows: MealFeedback[]) => feedbackByMeal(rows)
const day = (p: FoodPreferences, o: any = {}) => {
  const d = buildDay(T, p, o)
  return isRefusal(d) ? null : d
}

// ---- it never filters ----------------------------------------------------
console.log('\nIT NEVER FILTERS\n')

const veganBreakfasts = filterMeals(VEGAN, { slot: 'breakfast' })
/* A floor, not a pin. This only has to be non-empty for the rejection test
   below to mean anything -- it is the size of the fixture, not a fact about the
   library. It was === 4 and broke the day vegan breakfasts went to 9, which is
   the library improving and should never fail a check about feedback. */
ok(veganBreakfasts.length >= 4, 'there are vegan breakfasts to reject', String(veganBreakfasts.length))

const rejectedAll = fb(
  veganBreakfasts.map((m) => ({ mealId: m.id, verdict: 'less' as const, source: 'button' as const })),
)
const stillFed = day(VEGAN, { feedback: rejectedAll })
ok(stillFed !== null, 'rejecting every one of them still produces a day', 'a press must never become a refusal')
ok(
  stillFed !== null && stillFed.meals.some((m) => m.meal.slot === 'breakfast'),
  'and that day still has a breakfast in it',
)
ok(
  stillFed !== null &&
    veganBreakfasts.some((v) => v.id === stillFed.meals.find((m) => m.meal.slot === 'breakfast')?.meal.id),
  'drawn from the same four',
)

/* The pool itself is the proof. filterMeals is what decides eligibility, and it
   takes no feedback argument at all -- so there is no version of this feature
   that can shrink what a client is allowed to be offered. */
ok(
  !/feedback/i.test(
    readFileSync('lib/meal-library.ts', 'utf8').slice(
      readFileSync('lib/meal-library.ts', 'utf8').indexOf('export function filterMeals'),
      readFileSync('lib/meal-library.ts', 'utf8').indexOf('export function filterMeals') + 1200,
    ),
  ),
  'the filter that decides eligibility knows nothing about feedback',
  'if it ever does, a button press can empty a pool',
)
/* THE WHOLE MODULE, not the part after one function.
   Written as a slice from feedbackShift onwards, this passed when a
   rejectedBy() that filtered out every 'less' meal was added ABOVE it. Dead
   code at the time -- nothing called it -- but the rule is not "no filtering
   happens", it is "the capability does not exist", because the next person to
   open this file will call what they find in it.

   summarise() filters legitimately, over feedback ROWS rather than meals, so
   the check is scoped to that distinction rather than banning the word. */
const libCode = codeOnly(lib)
const filterCalls = libCode.match(/\w+\.filter\(/g) ?? []
ok(
  filterCalls.every((c) => c === 'rows.filter('),
  'nothing in the feedback module filters a list of meals',
  `found ${filterCalls.join(', ')} — a verdict of 'less' may move a meal down the order and nothing else`,
)
ok(
  !/readonly Meal\[\]\): Meal\[\]|: Meal\[\] \{[\s\S]{0,200}\.filter/.test(libCode),
  'and it exports no function that hands back a reduced list of meals',
)

// ---- it is never an allergy ---------------------------------------------
console.log('\nIT IS NEVER AN ALLERGY\n')

ok(
  !/allergen|allergy/i.test(codeOnly(lib)),
  'the feedback module never mentions allergens',
  'the brief: do not infer allergies or medical restrictions from behaviour',
)
ok(
  !/isSafe|allergens/.test(codeOnly(lib)),
  'and shares no code with the allergy filter',
)
ok(
  !/allergen/i.test(sqlCode),
  'nor does its table',
  'the schema, not the comment explaining the schema',
)
ok(
  /not an allergy/i.test(screen),
  'and the screen says so to the client in words',
)
ok(
  /allergy question/i.test(screen),
  'naming where allergies actually come from',
)

// ---- it can never misfeed ------------------------------------------------
console.log('\nIT CAN NEVER MISFEED\n')

ok(
  MAX_FEEDBACK_SHIFT < OUT_OF_BAND,
  'the largest possible shift is smaller than the penalty for missing the targets',
  `${MAX_FEEDBACK_SHIFT} vs ${OUT_OF_BAND} — above this, a preference could outrank being fed correctly`,
)
ok(
  feedbackShift(MEALS, fb(MEALS.map((m) => ({ mealId: m.id, verdict: 'less', source: 'button' })))) ===
    -MAX_FEEDBACK_SHIFT,
  'rejecting all 56 meals clamps at the floor',
)
ok(
  feedbackShift(MEALS, fb(MEALS.map((m) => ({ mealId: m.id, verdict: 'more', source: 'button' })))) ===
    MAX_FEEDBACK_SHIFT,
  'and liking all 56 clamps at the ceiling',
)
ok(feedbackShift(MEALS, {}) === 0, 'no feedback is no shift')
ok(feedbackShift([], fb([{ mealId: 'x', verdict: 'more', source: 'button' }])) === 0, 'and feedback about nothing in the day is no shift')

/* Band-gated, the same way the likes bonus is. A day that misses calories or
   protein gets no shift at all, so the ordering among acceptable days is the
   only thing preferences can touch. */
ok(
  /acceptable && opts\.feedback \? feedbackShift/.test(plan),
  'the shift applies only to a day that already hits calories and protein',
)
let fellOut = 0
const plain = day(PREFS, { shape: '3+2' })
for (const n of [1, 3, 6, 12, 24]) {
  const d = day(PREFS, {
    shape: '3+2',
    feedback: fb(MEALS.slice(0, n).map((m) => ({ mealId: m.id, verdict: 'more', source: 'button' }))),
  })
  if (plain?.withinTolerance && d && !d.withinTolerance) fellOut++
}
ok(fellOut === 0, 'and across five amounts of feedback, no day fell out of band', `${fellOut} did`)

// ---- a swap counts for less ---------------------------------------------
console.log('\nA SWAP COUNTS FOR LESS\n')

ok(weightOf({ mealId: 'x', verdict: 'more', source: 'button' }) === MORE_WEIGHT, 'a press for more is worth MORE_WEIGHT')
ok(weightOf({ mealId: 'x', verdict: 'less', source: 'button' }) === -LESS_WEIGHT, 'a press for less is worth LESS_WEIGHT, negative')
ok(
  Math.abs(weightOf({ mealId: 'x', verdict: 'less', source: 'swap' })) <
    Math.abs(weightOf({ mealId: 'x', verdict: 'less', source: 'button' })),
  'and a swap is worth less than a press',
  '"not today" and "never again" look identical from here, and the weaker reading is the safer one',
)
ok(SWAP_WEIGHT_FRACTION < 1, 'the fraction is less than one', String(SWAP_WEIGHT_FRACTION))
ok(
  LESS_WEIGHT > MORE_WEIGHT,
  'rejecting weighs more than liking',
  'respecting a no matters more than acting on a yes',
)

/* A swap must never overwrite a deliberate press. Written as read-then-write
   rather than a blind upsert for exactly this reason. */
ok(
  /if \(existing && source === 'swap' && existing\.source === 'button'\) return null/.test(lib),
  'a swap never overwrites a button press',
  'a client who pressed "more of this" and later swapped past it once has not changed their mind',
)
ok(
  !/upsert\(/.test(lib),
  'which is why there is no blind upsert',
)
ok(
  /meal_feedback_one_per_meal unique \(user_id, meal_id\)/.test(sql),
  'and one verdict per meal per client, so votes cannot accumulate',
)

// ---- what is not recorded ------------------------------------------------
console.log('\nWHAT IS NOT RECORDED\n')

const sc = codeOnly(screen)
ok(
  !/food_logs|logged|adherence/.test(codeOnly(lib)),
  'not logging a meal is never read as a preference',
  'the brief: do not treat missing data as evidence',
)
ok(
  !/recordFeedback/.test(
    route.slice(route.indexOf("input.action === 'log'"), route.indexOf("if (input.action === 'feedback'")),
  ),
  'and logging a meal records no verdict either',
)
const buildBlock = route.slice(route.indexOf("if (input.action === 'build')") - 2000, route.indexOf("if (input.action === 'build')"))
ok(
  /for \(const sw of swaps\)/.test(buildBlock),
  'a swap does record one',
)
ok(
  /left\.meal\.id !== sw\.mealId/.test(route),
  'for the meal swapped AWAY from, not the one chosen',
)
ok(
  !/variant \+ 1[\s\S]{0,200}recordFeedback/.test(route),
  '"show me another" records nothing',
  'it rejects a day, not a meal, and spreading it over five meals would be guessing which',
)

// ---- the client can see it and undo it -----------------------------------
console.log('\nTHE CLIENT CAN SEE IT AND UNDO IT\n')

ok(/learned: summarise\(await feedbackFor/.test(route), 'the screen is told what has been picked up')
ok(/What you&rsquo;ve told us/.test(screen), 'and shows it under a heading')
ok(/Forget this/.test(screen), 'with an undo on every line')
ok(/action: 'clear-feedback'/.test(sc), 'which really clears it')
ok(
  /\.delete\(\)[\s\S]{0,120}\.eq\('user_id', userId\)/.test(lib),
  'scoped to the client, so an id from another account removes nothing',
)
ok(
  /It never hides food/.test(screen),
  'the panel says what it does and does not do',
)
ok(
  /counts for less/.test(screen),
  'and marks the ones picked up from a swap as weaker',
)

const summary = summarise(
  [
    { mealId: MEALS[0].id, verdict: 'more', source: 'button' },
    { mealId: MEALS[1].id, verdict: 'less', source: 'swap' },
    { mealId: 'retired_meal', verdict: 'less', source: 'button' },
  ],
  MEALS,
)
ok(summary.more.length === 1 && summary.less.length === 1, 'the summary splits the two verdicts', JSON.stringify([summary.more.length, summary.less.length]))
ok(summary.less[0].fromSwap === true, 'and marks a swap-derived one')
ok(
  summary.more.length + summary.less.length === 2,
  'a verdict about a retired meal is left out rather than shown blank',
)
ok(
  !/\.delete\(\)/.test(codeOnly(lib).slice(codeOnly(lib).indexOf('export function summarise'), codeOnly(lib).indexOf('export function isVerdict'))),
  'and is not deleted, so it comes back if the meal does',
)

// ---- what the browser may say --------------------------------------------
console.log('\nWHAT THE BROWSER MAY SAY\n')

ok(isVerdict('more') && isVerdict('less'), 'more and less are verdicts')
ok(!isVerdict('maybe') && !isVerdict('') && !isVerdict(3) && !isVerdict(null), 'and nothing else is')
ok(
  /verdict in \('more', 'less'\)/.test(sql),
  'the database agrees',
)
ok(
  !/stars|rating|score_1|out of 5/i.test(sqlCode + codeOnly(lib)),
  'there is no five-point scale',
  'it invites a confidence nobody has about a meal they ate once',
)
ok(
  /!MEALS\.some\(\(m\) => m\.id === input\.mealId\)/.test(route),
  'a meal id is checked against the library',
)
ok(
  /input\.verdict, 'button'\)/.test(route),
  'and the source is fixed server-side, not read from the body',
  'a client could otherwise label a press as a swap, or a swap as a press',
)
ok(
  !/source: input\./.test(route),
  'nowhere does the body choose a source',
)
ok(
  route.indexOf("input.action === 'feedback'") < route.indexOf('if (!who.canBuild)'),
  'recording a preference is not behind the membership gate',
  'it costs nothing, and gating it would make a lapsed client’s plan quietly worse',
)

// ---- the table -----------------------------------------------------------
console.log('\nTHE TABLE\n')

ok(/enable row level security/.test(sql), 'row security is on')
ok(/meal_feedback_owner_all/.test(sql), 'with a policy naming the owner')
ok(/current_user_id\(\) = user_id or public\.is_trainer\(\)/.test(sql), 'the client or a trainer acting for them')
ok(/on delete cascade/.test(sql), 'and it follows a deleted client')
ok(/meal_feedback_verdict_known/.test(sql) && /meal_feedback_source_known/.test(sql), 'both vocabularies are constrained in the database')
ok(/length\(trim\(meal_id\)\) > 0/.test(sql), 'and a blank meal id is refused')

console.log(
  failed === 0
    ? '\nAll meal feedback checks passed.\n'
    : `\n${failed} CHECK${failed === 1 ? '' : 'S'} FAILED\n`
)
process.exit(failed === 0 ? 0 : 1)
