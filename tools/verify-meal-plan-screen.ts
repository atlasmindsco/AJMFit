/**
 * The client's own meal plan screen, and the route behind it.
 *
 * Run: node --experimental-strip-types --import ./tools/_alias-hook.mjs tools/verify-meal-plan-screen.ts
 *
 * The screen is the part I cannot see -- it needs a client login -- so the
 * checks here are about the things that would be wrong whether or not it looks
 * right. Two of them matter more than the rest:
 *
 *   THE BROWSER MUST NOT BE ABLE TO STATE A CALORIE. Saving posts a variant
 *   number, and the server rebuilds that exact day and stores what IT computed.
 *   A route that accepted `{ meals, totals }` would let anything POST a day of
 *   food with any numbers on it, and the client would read those numbers back
 *   as fact for as long as the plan existed.
 *
 *   THE ALLERGY WARNING MUST COME BEFORE THE FOOD. A plan saved before an
 *   allergy was declared chose its food with no knowledge of that allergy. A
 *   client scrolling to their meals should not meet the warning after them.
 */
import { readFileSync } from 'node:fs'
import { buildDay, isRefusal } from '@/lib/meal-plan'
import {
  liveTotalsFor,
  snapshotOf,
  stalenessOf,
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
const route = read('app/api/meal-plan/route.ts')
const screen = read('components/studio/nutrition/MyPlan.tsx')
const page = read('app/studio/nutrition/page.tsx')

/* Comments stripped, because two checks below ask whether the CODE does
   something and the prose explaining why it does not was matching them. A
   check that a file contains no placeholder image passed against a file whose
   comment said "no placeholder graphic pretending to be food" -- the comment
   is the explanation, not the thing. */
const codeOnly = (src: string) =>
  src
    .replace(/\{\s*\/\*[\s\S]*?\*\/\s*\}/g, ' ')
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/^\s*\/\/.*$/gm, ' ')
const screenCode = codeOnly(screen)

const TARGETS: MacroTargets = { calories: 2200, protein: 190, carbs: 220, fats: 62 }
const PREFS: FoodPreferences = {
  eatingPattern: 'none', allergens: [], allergenNotes: '', dislikes: '',
  setAt: '2026-12-01T00:00:00.000Z',
}
const day = buildDay(TARGETS, PREFS, {})
if (isRefusal(day)) { console.log('\n  ✖ the generator refused for the fixture\n'); process.exit(1) }
const snap = snapshotOf(day, TARGETS, PREFS)
const plan: SavedPlan = {
  id: 'fixture', userId: 'fixture', targets: snap.targets, meals: snap.meals,
  totals: snap.totals, builtForPattern: snap.builtForPattern,
  builtForAllergens: snap.builtForAllergens, builtBy: snap.builtBy,
  createdAt: '2026-12-16T00:00:00.000Z',
}

// ---- the browser cannot state a calorie ----------------------------------
console.log('\nTHE BROWSER CANNOT STATE A CALORIE\n')

ok(
  /savePlan\(\s*\n?\s*who\.db,\s*\n?\s*who\.userId,\s*\n?\s*snapshotOf\(day,/.test(route),
  'a save stores the day the SERVER just built and swapped',
  'not one the browser described',
)
ok(
  !/input\.meals|input\.totals|body\.meals|body\.totals/.test(route),
  'the route reads no meals or totals from the body at all',
)
ok(
  !/JSON\.stringify\(\{[^}]*totals/.test(screen) && !/JSON\.stringify\(\{[^}]*meals/.test(screen),
  'and the screen never posts any',
  'the only thing it sends is which variant it is looking at',
)
/* An action, a number, a shape, a list of MEAL IDS and a list of SIZES --
   and nothing else. Naming a meal is allowed because applySwaps checks it
   against the alternatives this day offered and against the client's own
   allergies; naming a size is allowed because applyServings checks it against
   the six the plan offers. Naming a calorie is not, and is not possible from
   here.

   Written as field assertions rather than one exact body string, which is how
   this check broke when phase 7 added a fifth field: pinning the literal made
   it a test of formatting rather than of what is sent. */
/* EVERY request body this screen sends, not the first one found.
   indexOf picked the log() body, where 'action' matched and nothing else did,
   and the version before that sliced from the top of the file and checked an
   empty string. Both are the same mistake: checking one body and believing it
   covered them all.

   Checking all three is also what found a real bug -- the log body carried the
   swaps but not the serving sizes, so a meal set to Double was logged at its
   single portion. */
const bodies: string[] = []
for (let i = screen.indexOf('body: JSON.stringify('); i >= 0; i = screen.indexOf('body: JSON.stringify(', i + 1)) {
  const close = screen.indexOf('}),', i)
  bodies.push(screen.slice(i, close + 3))
}
/* Named, not counted. This read "=== 3" and tripped the day phase 8 added the
   two feedback requests -- which is a tripwire working, but a count tells you
   only that something changed, while a list tells you what. Every request the
   screen can send is now named here, so a new one has to be added on purpose
   and an old one going missing is caught too. */
const actionsSent = bodies
  .map((b) => /action: '([a-z-]+)'/.exec(b)?.[1] ?? (b.includes('action,') ? 'build-or-save' : '?'))
  .sort()
ok(
  actionsSent.join() === 'build-or-save,clear-feedback,feedback,log,reuse',
  'the screen sends exactly the requests it is supposed to',
  actionsSent.join(', '),
)
ok(bodies.length === 5, 'five of them', String(bodies.length))

const buildBody = bodies.find((b) => b.includes('variant: v')) ?? ''
ok(buildBody.length > 40, 'the build-and-save request was found')
for (const field of ['action', 'variant: v', 'shape: nextShape', 'swaps: nextSwaps', 'servings: nextServings']) {
  ok(buildBody.includes(field), `building posts ${field}`)
}

/* The log request rebuilds the same day server-side, so it has to describe it
   the same way -- every field that shapes the day, or the day it logs is not
   the day on screen. */
const logBody = bodies.find((b) => b.includes("action: 'log'")) ?? ''
ok(logBody.length > 40, 'the log request was found')
for (const field of ['variant', 'shape', 'swaps', 'servings', 'date: localDate()']) {
  ok(logBody.includes(field), `logging posts ${field}`)
}

ok(
  bodies.every((b) => !/calories|protein|carbs|fats|userId|user_id/.test(b)),
  'and not one of them names a macro or a client id',
  bodies.find((b) => /calories|protein/.test(b))?.slice(0, 80) ?? '',
)

// ---- it is always the session's own row ----------------------------------
console.log('\nIT IS ALWAYS THE SESSION’S OWN ROW\n')

ok(!/input\.userId|body\.userId/.test(route), 'no user id is ever taken from the body', 'that is a cross-customer path waiting to be found')
ok(/\.eq\('auth_id', user\.id\)/.test(route), 'the row is resolved from the verified session')
ok(!/\.eq\('id', user\.id\)/.test(route), 'and not by matching the auth id against the row id', 'that finds nobody, silently')
ok(/status: 401/.test(route), 'no session, no answer')

// ---- what is gated and what is not ---------------------------------------
console.log('\nWHAT IS GATED AND WHAT IS NOT\n')

ok(/canBuild: data\.status === 'active'/.test(route), 'building needs an active membership')
ok(/status: 403/.test(route) && /saved plans stay where they are/i.test(route), 'and says so rather than failing silently')

const getBody = route.slice(route.indexOf('export async function GET'), route.indexOf('export async function POST'))
ok(!/canBuild\)/.test(getBody) && !/403/.test(getBody), 'reading a saved plan is NEVER gated', 'a plan saved while paying is their nutrition record, and members keep those')

const reuseIdx = route.indexOf("input.action === 'reuse'")
const gateIdx = route.indexOf('if (!who.canBuild)')
ok(reuseIdx > 0 && gateIdx > reuseIdx, 'and reusing one of their own plans is not gated either', 'it promotes a plan they already own; it creates nothing new')

ok(
  !/TIER_EXPERIENCE|tier ===|=== 'blueprint'/.test(route),
  'the gate is not a typed-out tier list',
  'lib/tiers.ts already carries the scar from a list that omitted momentum',
)

ok(/Math\.min\(MAX_VARIANT, Math\.max\(0, Math\.floor/.test(route), 'the variant is clamped')
ok(
  /return NextResponse\.json\(\{ blocked: refusal \}\)/.test(route),
  'a refusal comes back as a reason, not an error status',
  'a 4xx would have the screen render the feature working as a fault',
)

// ---- staleness is computed, not assumed ----------------------------------
console.log('\nSTALENESS IS COMPUTED, NOT ASSUMED\n')

const live = liveTotalsFor(plan)
ok(live !== null, 'a plan whose meals all still exist costs out against the live library')
ok(
  live!.calories === plan.totals.calories,
  'and matches the stored total while nothing has changed',
  `${live?.calories} vs ${plan.totals.calories}`,
)
ok(
  liveTotalsFor({ ...plan, meals: [{ ...plan.meals[0], mealId: 'gone_forever' }] }) === null,
  'a retired meal makes the day uncostable rather than summing short',
)

const fresh = stalenessOf(plan, TARGETS, PREFS)
ok(!fresh.targetsMoved && !fresh.dietChanged, 'a plan built today is not stale')
ok(fresh.drift.calories === 0 && !fresh.drift.missingMeals, 'and shows no drift')
ok(
  stalenessOf(plan, { ...TARGETS, calories: 3000 }, PREFS).targetsMoved,
  'a real target change is reported',
)
ok(
  stalenessOf(plan, TARGETS, { ...PREFS, allergens: ['peanuts'] }).allergensNotFilteredOn.join() === 'peanuts',
  'an allergy declared after the plan was saved is reported',
)
ok(
  /MEALS\.find/.test(read('lib/meal-plan-store.ts')),
  'drift is measured against the real library',
  'mapping the stored meals onto themselves makes drift structurally zero, which reads as "no problems"',
)

// ---- the screen ----------------------------------------------------------
console.log('\nTHE SCREEN\n')

const allergyIdx = screen.indexOf('This plan was made before you told us about')
const targetsIdx = screen.indexOf('Your daily target')
const mealsIdx = screen.indexOf('<MealCard')
ok(allergyIdx > 0, 'the allergy warning exists')
ok(allergyIdx < targetsIdx && allergyIdx < mealsIdx, 'and is rendered before the targets and the food', 'a client should not meet it after the meals')
ok(/state-danger/.test(screen.slice(allergyIdx - 400, allergyIdx)), 'in the colour that means stop')
ok(!/dismiss|setDismissed|onClose/i.test(screenCode), 'and nothing on this screen dismisses a warning')

ok(/MacroBar/.test(screen), 'the day总 is shown as bars, not a table'.replace('总', ' total'))
ok(/over \? 'bg-brand-orange' : 'bg-brand-blue'/.test(screen), 'and going over target is visible rather than clipped')
ok(/onError=\{\(\) => setPhotoFailed\(true\)\}/.test(screen), 'a missing photo leaves a gap')
ok(
  !/placeholder|stock|unsplash/i.test(screenCode),
  'rather than a stand-in picture of somebody else’s dinner',
  'twelve of the fifty-six meals have no photo yet',
)
ok(/\{x\.amount\}/.test(screen) && /\{x\.food\}/.test(screen), 'tapping a meal shows what is in it, with amounts')

const stock = /\b(?:bg|text|border)-(?:red|green|amber|yellow|blue|orange|slate|gray|grey|zinc)-\d{2,3}\b/.exec(screen)
ok(stock === null, 'no stock Tailwind colours', stock?.[0] ?? '')

// ---- the shape and the swaps the route accepts ---------------------------
console.log('\nTHE SHAPE AND THE SWAPS THE ROUTE ACCEPTS\n')

ok(
  /MEAL_SHAPES\.some\(\(s\) => s\.value === input\.shape\)/.test(route),
  'a shape is checked against the real list',
)
ok(
  /\? \(input\.shape as MealShape\)\s*\n\s*: null/.test(route),
  'and an unrecognised one falls back to the default day rather than erroring',
  'a client did not type it; a day they did not ask the shape of beats an error',
)
ok(/\.slice\(0, 12\)/.test(route), 'the swap list is capped')
ok(
  /typeof s\.index === 'number' && typeof s\.mealId === 'string'/.test(route),
  'and every entry is checked for shape before it goes near the library',
)
ok(
  /swaps\.length \? applySwaps\(who\.targets, who\.prefs, built, swaps\) : built/.test(route),
  'swaps go through applySwaps, which re-checks each one',
)
ok(
  route.indexOf('const day = swaps.length ? applySwaps') < route.indexOf('const stored = await savePlan'),
  'and they are applied BEFORE the day is saved',
  'otherwise a client saves the plan they were not looking at',
)
ok(
  /snapshotOf\(day, who\.targets/.test(route),
  'the saved snapshot is taken from the swapped day',
)
ok(
  /status: 400/.test(route) && /swapRefused: swapped\.swapRefused/.test(route),
  'a refused swap comes back with its reason',
  'checked on the swapped day, before sizes are applied to it',
)
ok(
  /servingRefused: day\.servingRefused/.test(route),
  'and so does a refused serving size',
)

const screenCode2 = codeOnly(screen)
/* A fresh day clears BOTH lists -- the swaps and the sizes. A swap names an
   index in a specific day, and carried into a new day it points at somebody
   else's dinner; a size does exactly the same. These pinned a four-argument
   call and broke when phase 7 added the fifth, so they now assert the two
   empty lists directly. */
ok(
  /run\('build', 0, shape, \[\], \[\]\)/.test(screenCode2),
  'starting again clears the swaps and the sizes',
)
ok(/run\('build', variant \+ 1, shape, \[\], \[\]\)/.test(screenCode2), 'and so does showing another')
ok(
  /run\('build', 0, s\.value, \[\], \[\]\)/.test(screenCode2),
  'and so does changing how many meals a day',
)
ok(
  /\[\.\.\.swaps, \{ index: i, mealId \}\]/.test(screenCode2),
  'but a swap adds to the list rather than replacing it',
)
ok(/MEAL_SHAPES\.map/.test(screenCode2), 'the shapes are offered as buttons')
ok(/limitedBy === 'shape'/.test(screenCode2), 'and a day short because of the shape says so')

// ---- logging it ----------------------------------------------------------
console.log('\nLOGGING IT\n')

const sc = codeOnly(screen)
ok(/Log today&rsquo;s plan/.test(screen), 'the whole day can be logged')
ok(/Log this meal/.test(screen), 'and one meal on its own')
ok(/alreadyInLog \? 'In your log'/.test(screen), 'a meal already logged says so instead of offering again')
ok(/disabled=\{alreadyInLog\}/.test(sc), 'and cannot be logged twice from the screen')
ok(
  /date: localDate\(\)/.test(sc),
  "the browser sends its OWN date",
  'the server runs in UTC; its date would file an evening meal under tomorrow',
)
ok(
  /setLogged\(\[\]\)/.test(sc),
  'building a new day forgets what was logged from the old one',
)
ok(
  /\{logNote\}/.test(sc),
  'and whatever the server says about the log is shown',
)
ok(
  !/calories:|protein:|carbs:|fats:/.test(
    sc.slice(sc.indexOf("action: 'log'"), sc.indexOf("date: localDate()"))
  ),
  'the log request names no macro',
)

// ---- where it lives ------------------------------------------------------
console.log('\nWHERE IT LIVES\n')

ok(/\['myplan', 'My plan'\]/.test(page), 'it is a tab on the nutrition screen')
ok(/<MyPlan targets=\{targets\} \/>/.test(page), 'and it renders there')
ok(
  page.indexOf("['myplan'") < page.indexOf("['meals'"),
  'placed before the meal library, because this is an answer and that is browsing',
)
ok(
  !/href.*meal-plan/.test(read('app/studio/layout.tsx')),
  'no new navigation was added for it',
  'the brief asked for no duplicate destinations',
)

console.log(
  failed === 0
    ? '\nAll meal plan screen checks passed.\n\n(the screen has NOT been looked at -- that needs a client login.\n Everything above is about what would be wrong either way.)\n'
    : `\n${failed} CHECK${failed === 1 ? '' : 'S'} FAILED\n`
)
process.exit(failed === 0 ? 0 : 1)
