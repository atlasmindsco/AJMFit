/**
 * The meal plan builder: what it assembles, and what it refuses to.
 *
 * Run: node --experimental-strip-types --import ./tools/_alias-hook.mjs tools/verify-meal-plan.ts
 *
 * The refusals get as much attention here as the assembly, because they are
 * the part that protects somebody. A generator that quietly produces a
 * confident day from the database's placeholder calories is worse than one
 * that produces nothing, and a generator that picks food for a client nobody
 * asked about allergies is worse again.
 *
 * Every fixture is explicit. Nothing in this file reads the clock, so it
 * cannot start failing on a Monday the way verify-check-in-promise.ts did.
 */

import { readFileSync } from 'node:fs'
import {
  buildDay,
  blockersFor,
  isRefusal,
  onPlaceholderTargets,
  allergiesNeverAsked,
  plainSummary,
  shoppingList,
  distance,
  FACTORY_TARGETS,
  TOLERANCE,
  MAX_SNACKS,
  type DayPlan,
} from '@/lib/meal-plan'
import { MEALS, fitsPattern, isSafe } from '@/lib/meal-library'
import { PORTIONS } from '@/lib/meal-portions'
import type { FoodPreferences } from '@/lib/food-preferences'
import type { MacroTargets } from '@/lib/nutrition'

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
const read = (p: string) =>
  readFileSync(new URL(`../${p}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n')

/** Answered the form, nothing to avoid. The safe baseline. */
const ANSWERED: FoodPreferences = {
  eatingPattern: 'none',
  allergens: [],
  allergenNotes: '',
  dislikes: '',
  setAt: '2026-12-01T00:00:00.000Z',
}
const NEVER_ASKED: FoodPreferences = { ...ANSWERED, setAt: null }

const REAL: MacroTargets = { calories: 2200, protein: 160, carbs: 220, fats: 70 }

// ---- what it refuses ---------------------------------------------------
console.log('\nWHAT IT REFUSES TO BUILD\n')

ok(
  onPlaceholderTargets(FACTORY_TARGETS),
  'the exact column defaults are recognised as placeholders',
  '2000/150/250/70 is what every account starts on',
)
ok(
  !onPlaceholderTargets({ calories: 2000, protein: 185, carbs: 200, fats: 60 }),
  'but 2,000 calories with real macros is a real target',
  'plenty of genuine calculations land on a round 2000',
)
ok(
  !onPlaceholderTargets({ ...FACTORY_TARGETS, fats: 71 }),
  'and one macro away from the defaults is a real target too',
)

const r1 = blockersFor(FACTORY_TARGETS, ANSWERED)
ok(r1?.blocked === 'placeholder_targets', 'a client on the defaults gets a refusal, not a day')
ok(
  (r1?.whatToDo ?? '').length > 20 && /target/i.test(r1?.whatToDo ?? ''),
  'and the refusal says what would clear it',
  r1?.whatToDo ?? '(nothing)',
)

const r2 = blockersFor(REAL, NEVER_ASKED)
ok(r2?.blocked === 'allergies_never_asked', 'a client nobody asked about allergies gets a refusal')
ok(
  blockersFor(REAL, ANSWERED) === null,
  'a client who answered and has no allergies is fine to build for',
  'an answered empty list is not the same as an unanswered one',
)
ok(
  blockersFor(FACTORY_TARGETS, NEVER_ASKED)?.blocked === 'placeholder_targets',
  'with both wrong, the numbers are named first',
  'targets are the thing he can fix without the client',
)
ok(allergiesNeverAsked(NEVER_ASKED) && !allergiesNeverAsked(ANSWERED), 'setAt is what tells the two apart')

const refused = buildDay(FACTORY_TARGETS, ANSWERED)
ok(isRefusal(refused), 'buildDay returns the refusal rather than a day')
ok(
  !isRefusal(refused) || !('meals' in refused),
  'and no half-built plan rides along with it',
)

// ---- allergies and diets are never violated ----------------------------
console.log('\nWHAT IT WILL NEVER PUT IN FRONT OF SOMEBODY\n')

const nutsAndDairy: FoodPreferences = { ...ANSWERED, allergens: ['peanuts', 'dairy'] }
const allergic = buildDay(REAL, nutsAndDairy)
ok(!isRefusal(allergic), 'a client with allergies still gets a day')
/*
 * THESE READ THE RAW TAG RATHER THAN ASKING isSafe.
 *
 * They used to call isSafe(pm.meal, allergens) -- the function that does the
 * filtering, asked to grade its own work. Mutation testing on 29 Dec 2026
 * showed what that costs: rewriting isSafe to return true for everything left
 * these checks passing, while a peanut-allergic client would have been served
 * peanuts. A safety property tested through its own implementation is not
 * tested.
 *
 * meal.allergens is data in lib/meal-library.ts, and a change to the filter
 * cannot reach it. isSafe's own behaviour is asserted separately below.
 */
const carriesAny = (m: { allergens: readonly string[] }, flagged: readonly string[]) =>
  flagged.some((a) => m.allergens.includes(a))

if (!isRefusal(allergic)) {
  ok(
    allergic.meals.every((pm) => !carriesAny(pm.meal, nutsAndDairy.allergens)),
    'and not one meal in it contains something they are allergic to',
    allergic.meals.filter((pm) => carriesAny(pm.meal, nutsAndDairy.allergens)).map((pm) => pm.meal.name).join(', '),
  )
  ok(
    allergic.meals.every((pm) => pm.swaps.every((s) => !carriesAny(s, nutsAndDairy.allergens))),
    'and neither does a single one of the swaps offered alongside it',
    'a safe meal with an unsafe alternative beside it is not safe',
  )
  /* isSafe is the thing doing the work, so its own behaviour is stated here
     rather than assumed by the two checks above. */
  const unsafeMeal = MEALS.find((m) => carriesAny(m, nutsAndDairy.allergens))
  ok(unsafeMeal !== undefined && !isSafe(unsafeMeal, nutsAndDairy.allergens),
    'and isSafe itself rejects a meal that really does carry one',
    unsafeMeal?.name ?? 'none found')
}

const vegan: FoodPreferences = { ...ANSWERED, eatingPattern: 'vegan' }
const veganDay = buildDay({ calories: 1800, protein: 120, carbs: 200, fats: 60 }, vegan)
ok(!isRefusal(veganDay), 'a vegan client gets a day')
if (!isRefusal(veganDay)) {
  ok(
    veganDay.meals.every((pm) => fitsPattern(pm.meal, 'vegan')),
    'with nothing in it that a vegan would not eat',
    veganDay.meals.filter((pm) => !fitsPattern(pm.meal, 'vegan')).map((pm) => pm.meal.name).join(', '),
  )
}

const hatesFish: FoodPreferences = { ...ANSWERED, dislikes: 'salmon, tuna' }
const noFish = buildDay(REAL, hatesFish)
ok(
  isRefusal(noFish) || noFish.meals.every((pm) => !/salmon|tuna/i.test(pm.meal.name)),
  'and a food somebody told us they dislike does not turn up anyway',
)

// ---- the assembly ------------------------------------------------------
console.log('\nTHE DAY ITSELF\n')

const day = buildDay(REAL, ANSWERED)
ok(!isRefusal(day), 'a reachable target builds')
const plan = day as DayPlan
ok(plan.meals.length >= 3, 'with at least breakfast, lunch and dinner', `got ${plan.meals.length}`)
ok(plan.meals.length <= 3 + MAX_SNACKS, 'and never more than three meals plus the snack cap')
ok(
  new Set(plan.meals.map((pm) => pm.meal.id)).size === plan.meals.length,
  'no meal appears twice in the same day',
)
ok(
  ['breakfast', 'lunch', 'dinner'].every((s) => plan.meals.some((pm) => pm.meal.slot === s)),
  'one of each main slot, so it reads like a day rather than a list',
)
ok(plan.withinTolerance, 'and it lands inside a tenth of target', plainSummary(plan, REAL))
ok(
  Math.abs(plan.totals.calories - REAL.calories) <= REAL.calories * TOLERANCE,
  'calories specifically',
  `${plan.totals.calories} against ${REAL.calories}`,
)
ok(
  Math.abs(plan.totals.protein - REAL.protein) <= REAL.protein * TOLERANCE,
  'and protein specifically, which is the one that matters most',
  `${plan.totals.protein}g against ${REAL.protein}g`,
)
ok(
  plan.totals.calories === plan.meals.reduce((n, pm) => n + pm.meal.calories, 0),
  'the stated total is the sum of the meals and not a separate claim',
)

const again = buildDay(REAL, ANSWERED) as DayPlan
ok(
  again.meals.map((pm) => pm.meal.id).join() === plan.meals.map((pm) => pm.meal.id).join(),
  'asking twice gives the same day',
  'a coach comparing notes with a client needs it to be the same plan',
)
const other = buildDay(REAL, ANSWERED, { variant: 1 }) as DayPlan
ok(
  other.meals.map((pm) => pm.meal.id).join() !== plan.meals.map((pm) => pm.meal.id).join(),
  'and asking for another gives a different one',
)
ok(
  distance(other.totals, REAL) >= distance(plan.totals, REAL),
  'with the best day first, so "another" means next best rather than random',
)

/* The one target in a sweep of fifty-one where OUT_OF_BAND changes the
   answer, kept because a penalty nothing tests is a penalty that gets deleted.
   Measured both ways on 3,000 calories against 225g:

     with it     2,706 cal (-9.8%) and 242g protein (+7.6%) -- both in band
     without it  2,641 cal (-12%)  and 224g protein (-0.4%) -- calories adrift

   So it gives up a little protein accuracy, which is still well inside the
   tenth, to pull the calories inside too. Without it the ranking takes the
   near-perfect protein and leaves the day 359 calories short, which is the
   version a coach has to fix by hand. */
const banded = buildDay({ calories: 3000, protein: 225, carbs: 300, fats: 100 }, ANSWERED)
ok(
  !isRefusal(banded) && banded.withinTolerance,
  'a day with both macros in band beats one that nails a macro and drops the other out',
  isRefusal(banded)
    ? banded.blocked
    : `${Math.round(banded.totals.calories)} cal / ${Math.round(banded.totals.protein)}g against 3000 / 225g`,
)

const quick = buildDay(REAL, ANSWERED, { maxPrep: 10 })
ok(
  isRefusal(quick) || quick.meals.every((pm) => pm.meal.prep <= 10),
  'a prep limit is honoured when one is asked for',
)

// ---- the honest failure ------------------------------------------------
console.log('\nWHEN IT CANNOT BE DONE, IT SAYS SO\n')

/* A real client: 3,200 calories against 134g protein. The library is
   protein-dense, so the calories cannot be reached without blowing past the
   protein, and no amount of reshuffling fixes that. */
const unreachable: MacroTargets = { calories: 3200, protein: 134, carbs: 400, fats: 100 }
const short = buildDay(unreachable, ANSWERED) as DayPlan
ok(!isRefusal(short), 'it still returns the best day it can')
ok(!short.withinTolerance, 'but does not pretend it landed')
ok(short.limitedBy === 'library', 'and names the library as the limit, not the client')
const summary = plainSummary(short, unreachable)
ok(/calories short/.test(summary), 'the summary says how far short it is', summary)
ok(
  !/adjusting a portion or swapping a meal/.test(summary),
  'and does not send him hunting for a fix that does not exist',
  'there is no swap that solves this; saying so wastes his afternoon',
)
ok(/bigger meals|portions raised/.test(summary), 'it names the two things that would actually work')
ok(plan.limitedBy === 'nothing', 'a day that landed is not labelled as limited')

// ---- ingredients and the shopping list ---------------------------------
console.log('\nWHAT HE CAN HAND OVER\n')

ok(
  plan.meals.every((pm) => pm.ingredients.length > 0),
  'every meal in a day comes with its amounts',
  plan.meals.filter((pm) => !pm.ingredients.length).map((pm) => pm.meal.name).join(', '),
)
ok(
  MEALS.every((m) => (PORTIONS[m.id] ?? []).length > 0),
  'and every meal in the library has amounts at all, so no day can be built without them',
  MEALS.filter((m) => !(PORTIONS[m.id] ?? []).length).map((m) => m.id).join(', '),
)
ok(plan.meals.every((pm) => pm.swaps.length > 0), 'and every meal has alternatives attached up front')

const list = shoppingList(plan)
ok(list.length > 0, 'the shopping list is not empty')
ok(
  list.every((i) => i.amounts.length > 0),
  'every line has at least one amount against it',
)
ok(
  new Set(list.map((i) => i.food)).size === list.length,
  'each food appears once, with its amounts gathered',
)
ok(
  list.every((i) => i.amounts.every((a) => typeof a === 'string' && a.length > 0)),
  'and amounts are the words the client reads, not raw grams',
)

// ---- whose answer is this -----------------------------------------------
console.log('\nWHOSE ANSWER THE DAY RESTS ON\n')

const secondhand = buildDay(REAL, ANSWERED, { recordedBy: 'coach' })
ok(!isRefusal(secondhand), 'a coach-recorded answer is enough to build on')
if (!isRefusal(secondhand)) {
  ok(
    secondhand.caveats.some((c) => c.kind === 'coach_recorded_allergies'),
    'but the day says the coach answered for them',
    'once food_prefs_set_at is written the two records are identical without this',
  )
}
const firsthand = buildDay(REAL, ANSWERED) as DayPlan
ok(
  !firsthand.caveats.some((c) => c.kind === 'coach_recorded_allergies'),
  'and a day the client answered for themselves carries no such note',
)

const withNote: FoodPreferences = { ...ANSWERED, allergenNotes: 'kiwi brings him out in hives' }
const noted = buildDay(REAL, withNote) as DayPlan
const noteCaveat = noted.caveats.find((c) => c.kind === 'unmatched_allergy_note')
ok(noteCaveat !== undefined, 'a free-text allergy note raises a caveat')
ok(
  /kiwi brings him out in hives/.test(noteCaveat?.text ?? ''),
  'quoting it back word for word, because nothing filtered on it',
  noteCaveat?.text ?? '(none)',
)
ok(
  /not filtered|cannot check/i.test(noteCaveat?.text ?? ''),
  'and saying plainly that the meals were not filtered on it',
  'isSafe matches nine structured allergens and nothing else',
)
ok(
  !firsthand.caveats.some((c) => c.kind === 'unmatched_allergy_note'),
  'and no caveat appears when there is no note',
)

const shortWithNote = buildDay({ calories: 3200, protein: 134, carbs: 400, fats: 100 }, withNote) as DayPlan
ok(
  shortWithNote.caveats.some((c) => c.kind === 'unmatched_allergy_note'),
  'a day that fell short still carries its caveats',
  'the shortfall is not a reason to drop the allergy note',
)

// ---- the wiring --------------------------------------------------------
// ---- who the refusal is talking to --------------------------------------
console.log('\nWHO THE REFUSAL IS TALKING TO\n')

/* THE BUG THIS EXISTS FOR, reported by Anthony on 17 December from the app
   itself. blockersFor had one wording, written for a coach, and the client's
   own screen rendered it verbatim -- so a client opening My plan was told
   "this client has never been asked what they cannot eat", spoken about in the
   third person, and instructed to go and get a form answered as though they
   were the coach.

   Nothing was broken in the logic. The refusal fired correctly, for the right
   reason, for 14 of 16 clients. It was addressed to the wrong person. */
const coachNever = blockersFor(REAL, NEVER_ASKED, 'coach')!
const clientNever = blockersFor(REAL, NEVER_ASKED, 'client')!
const coachPlaceholder = blockersFor(FACTORY_TARGETS, ANSWERED, 'coach')!
const clientPlaceholder = blockersFor(FACTORY_TARGETS, ANSWERED, 'client')!

ok(coachNever.blocked === clientNever.blocked, 'both audiences get the same REASON')
ok(
  coachNever.headline !== clientNever.headline,
  'and a different sentence',
)
ok(
  coachPlaceholder.headline !== clientPlaceholder.headline,
  'for both kinds of refusal',
)

for (const [who, r] of [
  ['never asked', clientNever],
  ['placeholder targets', clientPlaceholder],
] as Array<[string, typeof clientNever]>) {
  ok(
    !/\bthis client\b|\btheir\b|\bthey cannot eat\b|\bon their page\b/i.test(r.headline + ' ' + r.whatToDo),
    `the client wording for "${who}" never refers to them in the third person`,
    r.headline,
  )
  ok(
    /\byou\b|\byour\b|\bwe\b/i.test(r.headline + ' ' + r.whatToDo),
    `and speaks to them directly`,
    r.headline,
  )
}

ok(
  /\bthis client\b/i.test(coachNever.headline),
  'while the coach wording still says "this client"',
  'it was right and nothing about it should move',
)
ok(
  blockersFor(REAL, NEVER_ASKED).headline === coachNever.headline,
  'and the default audience is still the coach',
  'so the coach portal, which passes nothing, is untouched',
)

/* Both wordings have to tell the reader something THEY can act on. The coach
   can record it on the client's behalf; the client can answer the form. */
ok(
  /Meal ideas/.test(clientNever.whatToDo),
  'the client is told which tab the form is on',
  clientNever.whatToDo,
)
ok(
  /nobody asked/i.test(clientNever.whatToDo) && /nobody asked/i.test(coachNever.whatToDo),
  'and both are told an empty allergy list means nobody asked',
  'which is the whole reason this refuses instead of guessing',
)
ok(
  !/\bask your coach\b/i.test(clientNever.whatToDo),
  'the client is not sent to the coach for something they can answer themselves',
)
ok(
  /ask your coach|nutrition setup/i.test(clientPlaceholder.whatToDo),
  'but is, for targets they cannot set alone',
  clientPlaceholder.whatToDo,
)

ok(
  blockersFor(REAL, ANSWERED, 'client') === null && blockersFor(REAL, ANSWERED, 'coach') === null,
  'and neither audience is blocked once both questions are answered',
)

/* AND THE WIRING, which is the whole bug.

   Everything above tests blockersFor in isolation and all of it passed while
   the client's screen was still showing the coach's sentence, because the
   defect was never in the function -- it was that the client route called it
   without saying who was asking. Reverting that one argument passed the entire
   suite above.

   Third file in this project where a check tested a function and not the
   wiring that reaches it. The lesson keeps arriving: a correct function
   reached wrongly is still a bug on somebody's screen. */
const clientRoute = read('app/api/meal-plan/route.ts')
const coachRoute = read('app/api/admin/meal-plan/route.ts')

const directCalls = clientRoute.match(/blockersFor\([^)]*\)/g) ?? []
ok(directCalls.length > 0, 'the client route asks for blockers', 'if this is 0 the check below is vacuous')
ok(
  directCalls.every((c) => /'client'/.test(c)),
  'and every one of those calls says the client is reading it',
  directCalls.join(' | '),
)

const buildCalls = clientRoute.match(/buildDay\(/g) ?? []
const audienceOpts = clientRoute.match(/audience: 'client'/g) ?? []
ok(buildCalls.length > 0, 'the client route builds days', String(buildCalls.length))
ok(
  audienceOpts.length === buildCalls.length,
  'and passes the client audience to every build it starts',
  `${buildCalls.length} buildDay calls, ${audienceOpts.length} carrying an audience`,
)
ok(
  !/audience: 'coach'/.test(clientRoute),
  'and never asks for coach wording',
)
ok(
  !/audience:/.test(coachRoute),
  'while the coach route passes none and takes the default',
  'it was right before any of this and nothing about it should move',
)

console.log('\nTHE WIRING (a route and a screen cannot be called from here)\n')

const route = read('app/api/admin/meal-plan/route.ts')
/* The shared guard, not its text. This read /role !== 'trainer'/ -- the
   mistake tools/verify-api-auth.ts now exists to stop, since that literal
   survives the one-character change that opens the route to every signed-in
   client. The guard's behaviour is proved by calling it there; what matters
   here is that this route is one of the callers. */
ok(/if \(!isTrainer\(user, role\)\)/.test(route), 'the route is gated by the shared guard')
ok(/status: 403/.test(route), 'and says forbidden rather than returning a day')
ok(
  /refusal: built/.test(route) && !/refusal[\s\S]{0,80}status: 4/.test(route),
  'a refusal comes back as an answer, not an error status',
  'a 4xx invites a caller to treat the refusal as a bug to route around',
)
/* What actually matters is the shape of what goes BACK, not whether the file
   mentions the column -- it has to select allergen_notes to build the prefs.
   So: pull out every NextResponse.json payload and check those. */
const payloads = Array.from(route.matchAll(/NextResponse\.json\(([\s\S]*?)\)\n/g)).map((m) => m[1])
ok(payloads.length >= 3, 'the route has responses to inspect', `found ${payloads.length}`)
ok(
  payloads.every((p) => !/allergen|dislike|prefs/i.test(p)),
  'and not one of them sends a client’s allergies or dislikes to the browser',
  payloads.filter((p) => /allergen|dislike|prefs/i.test(p)).join(' | ').slice(0, 120),
)
ok(/status: 500/.test(route), 'and a failed read is a failure, not an empty plan')
ok(/Math\.min\(Math\.max\(Math\.round\(asked\), 0\), 50\)/.test(route), 'the variant is clamped')

const page = read('app/luffy/meal-plan/page.tsx')
ok(/refusal/.test(page), 'the screen shows the refusal when there is one')
ok(/Give me another/.test(page), 'and offers another day')
ok(/clipboard/.test(page), 'and a way to get it out as text, which is how it reaches a client')
ok(
  /starting point/.test(page),
  'and calls it a starting point, because the library is deliberately not a meal plan',
)

const prefsRoute = read('app/api/admin/food-preferences/route.ts')
ok(
  /if \(!isTrainer\(user, role\)\)/.test(prefsRoute),
  'recording a client\u2019s answer is gated by the shared guard',
)
ok(/input\.asked !== true/.test(prefsRoute), 'and refuses unless he confirms he actually asked')
ok(
  /EATING_PATTERNS\.map/.test(prefsRoute) && /patterns\.includes/.test(prefsRoute),
  'the eating pattern is checked against the real vocabulary',
)
ok(
  /ALLERGENS\.map/.test(prefsRoute) && /known\.includes/.test(prefsRoute),
  'and so is every allergen, loudly',
  'an unknown allergen string matches no meal tag and reports a day as safe that was never filtered',
)
ok(
  /status: 409/.test(prefsRoute) && /answered the form themselves/.test(prefsRoute),
  'a client\u2019s own answer is never overwritten from the coach side',
)
ok(
  /food_prefs_recorded_by !== 'coach'/.test(prefsRoute),
  'though a previous coach entry can be corrected',
)
ok(/food_prefs_recorded_by: 'coach'/.test(prefsRoute), 'and what is written is marked as his record')

const migration = read('supabase/migrations/20261215_prefs_recorded_by.sql')
ok(
  /add column if not exists food_prefs_recorded_by text/.test(migration),
  'the column exists and has no default, so null keeps meaning "the client answered"',
)
ok(
  /food_prefs_recorded_by = 'coach'/.test(migration) && /check \(/.test(migration),
  'with a constraint rather than free text',
)
ok(!/\bupdate\b[\s\S]*set[\s\S]*food_prefs_recorded_by/i.test(migration), 'and nothing is backfilled')

ok(/allergies_never_asked/.test(page), 'the form appears on the refusal that it answers')
ok(/I asked them/.test(page), 'and the button says what he is claiming')
ok(
  /useState<Allergen\[\]>\(\[\]\)/.test(page),
  'with nothing pre-ticked, so a hurried save records nothing it was not told',
)
ok(/caveats\.map/.test(page), 'and a built day shows its caveats')

const nav = read('app/luffy/layout.tsx')
ok(/\/luffy\/meal-plan/.test(nav), 'and it is reachable from the menu')

const lib = read('lib/meal-plan.ts')
ok(
  /deliberately not a meal plan/.test(lib),
  'the module answers the library’s objection rather than ignoring it',
)

console.log(
  failed === 0
    ? '\nAll meal plan checks passed.\n\n(the screen itself has not been opened — that needs a trainer login;\n the assembler was run against all sixteen live clients separately)\n'
    : `\n${failed} CHECK${failed === 1 ? '' : 'S'} FAILED\n`
)
process.exit(failed === 0 ? 0 : 1)
