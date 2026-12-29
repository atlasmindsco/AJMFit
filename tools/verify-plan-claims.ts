/**
 * What a meal plan CLAIMS about itself.
 *
 * The brief: "Never claim a meal plan meets its targets when it does not."
 *
 * The generator is good. Measured across 108 plans built for real adult
 * targets, the median plan lands 0.8% from its calorie target and 0.0% from
 * its protein target, allergen filtering leaks nothing, and a logged day
 * matches the displayed plan to the calorie. What was wrong was one sentence.
 *
 * withinBand judges CALORIES AND PROTEIN ONLY. A plan can satisfy it while
 * carbs or fats sit well wide, and the summary then said "Both inside a tenth
 * of target" -- accurate about the two figures it had just printed, and easy
 * for a coach to read as "this plan matches their macros". Measured: 92 of the
 * 108 plans reported being inside the band, and 9 drifted macros across 8 of
 * those 92, the worst 15% out.
 *
 * The generator is deliberately NOT changed. Altering which macros the band
 * covers would change which plans clients are served, which is not something
 * to slip into an audit. Only the claim is fixed.
 */
import { readFileSync } from 'node:fs'
import {
  buildDay,
  plainSummary,
  driftedMacros,
  withinBand,
  servedMacros,
  applyServings,
  isServingRefusal,
  TOLERANCE,
  BAND_MACROS,
} from '../lib/meal-plan.ts'
import { MEALS, isSafe } from '../lib/meal-library.ts'
import { rowsForMeals } from '../lib/plan-logging.ts'
import type { FoodPreferences } from '../lib/food-preferences.ts'
import type { MacroTargets } from '../lib/nutrition.ts'

let failed = 0
let passed = 0
const ok = (cond: boolean, label: string, extra = '') => {
  if (cond) {
    passed++
    console.log(`  ✓ ${label}${extra ? `  (${extra})` : ''}`)
  } else {
    failed++
    console.log(`  ✖ ${label}${extra ? `  [${extra}]` : ''}`)
  }
}

const ANSWERED: FoodPreferences = {
  eatingPattern: 'none',
  allergens: [],
  allergenNotes: '',
  dislikes: '',
  setAt: '2026-12-01',
}

/** The same spread of real adult targets the measurements were taken on. */
const PROFILES: MacroTargets[] = []
for (const calories of [1500, 1700, 1900, 2100, 2300, 2500, 2700, 3000, 3300]) {
  for (const ratio of [0.22, 0.28, 0.34]) {
    const protein = Math.round((calories * ratio) / 4)
    const fats = Math.round((calories * 0.28) / 9)
    const carbs = Math.round((calories - protein * 4 - fats * 9) / 4)
    PROFILES.push({ calories, protein, carbs, fats })
  }
}

console.log('\nmeal plan: what it claims about itself\n')

// --- 1. The drift report ---------------------------------------------------
console.log('  -- a macro outside the band is reported, not omitted --')

const t: MacroTargets = { calories: 2000, protein: 150, carbs: 188, fats: 62 }
ok(driftedMacros(t, t).length === 0, 'an exact match reports no drift')
ok(driftedMacros({ ...t, carbs: Math.round(t.carbs * 1.05) }, t).length === 0,
  'and 5% off is inside the band, so still nothing to say')
/* The boundary, in both directions, because a one-sided test would miss half. */
ok(driftedMacros({ ...t, carbs: Math.round(t.carbs * 1.3) }, t).length === 1,
  'carbs 30% OVER are reported')
ok(driftedMacros({ ...t, carbs: Math.round(t.carbs * 0.7) }, t).length === 1,
  'and carbs 30% UNDER are reported too')
const bothOut = driftedMacros({ ...t, carbs: Math.round(t.carbs * 1.4), fats: Math.round(t.fats * 0.5) }, t)
ok(bothOut.length === 2, 'both macros out are both reported', String(bothOut.length))
ok(bothOut.some((d) => d.offBy > 0) && bothOut.some((d) => d.offBy < 0),
  'with the sign kept, so over and under are distinguishable')

/*
 * ONLY carbs and fats. Calories and protein are the band's own business and
 * reporting them here would double up the sentence.
 */
const wildCalories = driftedMacros({ ...t, calories: t.calories * 2, protein: t.protein * 2 }, t)
ok(wildCalories.length === 0,
  'calories and protein are never reported as drift, because the band judges them')

// --- 2. The sentence -------------------------------------------------------
console.log('\n  -- the sentence says which macros were checked --')

const page = readFileSync('lib/meal-plan.ts', 'utf8').replace(/\r\n/g, '\n')
ok(!page.includes("'Both inside a tenth of target.'"),
  'the bare "Both inside a tenth of target" claim is gone')
ok(page.includes('Calories and protein are both inside a tenth of target.'),
  'and names the two it actually checked')
ok(page.includes('which the band does not check'),
  'while a drifted macro is marked as unchecked rather than implied fine')

/*
 * END TO END, over every profile. Every accepted plan whose carbs or fats
 * drift MUST say so. This is the claim the brief is about, and it is checked
 * by building real plans rather than by reading the source.
 */
let accepted = 0
let drifting = 0
let disclosed = 0
let silentlyWrong = 0
for (const target of PROFILES) {
  for (const variant of [0, 1, 2, 3]) {
    const day = buildDay(target, ANSWERED, { variant })
    if (!('meals' in day) || day.meals.length === 0) continue
    const summary = plainSummary(day, target)
    const drift = driftedMacros(day.totals, target)
    if (day.withinTolerance) {
      accepted++
      if (drift.length > 0) {
        drifting++
        if (summary.includes('which the band does not check')) disclosed++
        else silentlyWrong++
      }
    }
  }
}
/*
 * AND THE SAME FOR PLANS THE BAND REJECTED. All three branches of the verdict
 * carry the note, including the library-limited one -- a plan that cannot be
 * fixed by shuffling should not tell a coach LESS about where it sits than one
 * that can. Checked separately because the loop above only counts accepted
 * plans, so an omission in the other branches would have gone unseen.
 */
let rejected = 0
let rejectedDrifting = 0
let rejectedSilent = 0
for (const target of PROFILES) {
  for (const variant of [0, 1, 2, 3]) {
    const d = buildDay(target, ANSWERED, { variant })
    if (!('meals' in d) || d.meals.length === 0 || d.withinTolerance) continue
    rejected++
    if (driftedMacros(d.totals, target).length > 0) {
      rejectedDrifting++
      if (!plainSummary(d, target).includes('which the band does not check')) rejectedSilent++
    }
  }
}
ok(rejectedSilent === 0, 'a rejected plan reports its drift as well',
  `${rejectedDrifting - rejectedSilent}/${rejectedDrifting} of ${rejected} rejected`)

ok(accepted > 50, 'enough accepted plans to mean something', `${accepted}`)
ok(drifting > 0, 'and some of them really do drift, so this is not vacuous', `${drifting}`)
ok(silentlyWrong === 0, 'every drifting plan discloses it', `${disclosed}/${drifting} disclosed`)

/* A clean plan must stay clean: the caveat must not appear on every plan. */
let cleanPlans = 0
let falseAlarms = 0
for (const target of PROFILES) {
  const day = buildDay(target, ANSWERED, { variant: 0 })
  if (!('meals' in day) || day.meals.length === 0) continue
  if (driftedMacros(day.totals, target).length === 0) {
    cleanPlans++
    if (plainSummary(day, target).includes('which the band does not check')) falseAlarms++
  }
}
ok(cleanPlans > 0 && falseAlarms === 0,
  'and a plan with nothing wrong says nothing', `${cleanPlans} clean, ${falseAlarms} false alarms`)

// --- 3. The band itself ----------------------------------------------------
console.log('\n  -- the band is what it says it is --')

ok(TOLERANCE === 0.1, 'tolerance is a tenth')
ok(BAND_MACROS.length === 2 && BAND_MACROS.includes('calories') && BAND_MACROS.includes('protein'),
  'and it covers calories and protein', BAND_MACROS.join('+'))
ok(!(BAND_MACROS as readonly string[]).includes('carbs') &&
   !(BAND_MACROS as readonly string[]).includes('fats'),
  'and does NOT cover carbs or fats, which is why the drift report exists')

/* withinBand must actually use both, not pass on calories alone. */
const okBoth: MacroTargets = { calories: 2000, protein: 150, carbs: 188, fats: 62 }
ok(withinBand(okBoth, okBoth), 'an exact plan is inside the band')
ok(!withinBand({ ...okBoth, protein: 100 }, okBoth),
  'protein alone can fail it, so protein is really checked')
ok(!withinBand({ ...okBoth, calories: 3000 }, okBoth),
  'and calories alone can fail it too')
ok(withinBand({ ...okBoth, carbs: 1, fats: 1 }, okBoth),
  'while carbs and fats cannot, which is the gap the sentence now admits to')

// --- 4. Allergens: measured, not assumed -----------------------------------
console.log('\n  -- nothing a client is allergic to reaches their plan --')

const ALLERGENS = ['dairy', 'eggs', 'fish', 'shellfish', 'tree_nuts', 'peanuts', 'wheat_gluten', 'soy'] as const

/*
 * READ THE RAW TAG, NOT THE PREDICATE. Found by mutation testing, and it was
 * the worst thing in this file: the first version asked isSafe(pm.meal, ...)
 * whether each served meal was safe. Breaking isSafe to return true for
 * everything then passed the check, because the check was asking the broken
 * function to grade its own work. A safety property tested through the thing
 * that implements it is not tested at all.
 *
 * tools/verify-meal-plan.ts asserts the same property the same circular way,
 * at line 118. tools/verify-meals.ts does NOT -- it reads m.allergens
 * directly -- so filterMeals is genuinely covered; the plan path was not.
 *
 * So this reads meal.allergens, which is data in lib/meal-library.ts and
 * cannot be rewritten by a change to the filter.
 */
let leaks = 0
let mealsChecked = 0
for (const allergen of ALLERGENS) {
  for (const variant of [0, 1, 2, 3, 4, 5]) {
    const day = buildDay(PROFILES[12], { ...ANSWERED, allergens: [allergen] }, { variant })
    if (!('meals' in day)) continue
    for (const pm of day.meals) {
      mealsChecked++
      if (pm.meal.allergens.includes(allergen)) leaks++
    }
  }
}

/*
 * AND isSafe ITSELF MUST NOT BE VACUOUS. The check above no longer depends on
 * it, so its own behaviour needs stating separately: it has to reject a meal
 * that really does carry the allergen, and accept one that does not.
 */
const dairyMeal = MEALS.find((m) => m.allergens.includes('dairy'))
const cleanMeal = MEALS.find((m) => m.allergens.length === 0)
ok(dairyMeal !== undefined && cleanMeal !== undefined,
  'the library has both a dairy meal and an allergen-free one to test with')
if (dairyMeal && cleanMeal) {
  ok(!isSafe(dairyMeal, ['dairy']), 'isSafe rejects a meal that carries the allergen',
    dairyMeal.name)
  ok(isSafe(cleanMeal, ['dairy']), 'and accepts one that does not', cleanMeal.name)
  ok(isSafe(dairyMeal, []), 'and accepts anything when nothing is flagged')
}
ok(MEALS.filter((m) => !isSafe(m, ['dairy'])).length > 5,
  'and it rejects a real share of the library, not one meal',
  `${MEALS.filter((m) => !isSafe(m, ['dairy'])).length} of ${MEALS.length}`)
ok(mealsChecked > 100, 'enough meals checked', `${mealsChecked}`)
ok(leaks === 0, 'no meal carrying a flagged allergen reaches a plan', `${leaks} leaks`)

/*
 * THE CONTROL. Without the allergy set, meals carrying those tags MUST appear.
 * Otherwise "0 leaks" could mean the library has no tagged meals at all, or
 * that the generator returns nothing, and the check above would be worthless.
 */
let taggedSeen = 0
for (const variant of [0, 1, 2, 3, 4, 5]) {
  const day = buildDay(PROFILES[12], ANSWERED, { variant })
  if (!('meals' in day)) continue
  for (const pm of day.meals) if (pm.meal.allergens.length > 0) taggedSeen++
}
ok(taggedSeen > 0, 'CONTROL: unfiltered plans do serve allergen-tagged meals', `${taggedSeen}`)
ok(MEALS.filter((m) => m.allergens.length > 0).length > 20,
  'and the library really is tagged, so filtering has something to do',
  `${MEALS.filter((m) => m.allergens.length > 0).length} of ${MEALS.length}`)

/* Never asked is not the same as no restrictions. */
const neverAsked = buildDay(PROFILES[12], { ...ANSWERED, setAt: null }, {})
ok(!('meals' in neverAsked), 'a client never asked about allergies gets no plan at all')
ok('blocked' in neverAsked && neverAsked.blocked === 'allergies_never_asked',
  'and the refusal says exactly why')

/* A free-text note cannot be checked, and the plan must say so. */
const noted = buildDay(PROFILES[12], { ...ANSWERED, allergenNotes: 'sesame and mustard' }, {})
ok('meals' in noted && noted.caveats.some((c) => c.kind === 'unmatched_allergy_note'),
  'an unparseable allergy note raises a caveat')
ok('meals' in noted &&
   noted.caveats.some((c) => c.kind === 'unmatched_allergy_note' && /Nothing below was filtered/.test(c.text)),
  'which states plainly that nothing was filtered on it')
ok('meals' in noted && noted.caveats.some((c) => c.text.includes('sesame and mustard')),
  'and quotes what they actually wrote')

// --- 5. A logged plan is a snapshot ---------------------------------------
console.log('\n  -- editing a recipe cannot rewrite a logged day --')

/*
 * The brief: "Ensure recipe modifications do not silently change historical
 * food logs." rowsForMeals copies the macros as numbers and carries no
 * reference to the library meal, so a later edit to MEALS cannot reach a row
 * already written. Pinned here because the cheap implementation -- storing a
 * meal id and joining -- would look identical from the outside.
 */
/*
 * THE MAPPING IS THE ROUTE'S OWN. PlannedMeal carries no macros of its own --
 * it has the library meal and a servingFactor -- so the figures come from
 * servedMacros, exactly as app/api/meal-plan/route.ts does it. My first
 * version of this block read pm.calories, which does not exist, and every
 * row came out NaN.
 *
 * Worse, it still passed: `typeof r.calories === 'number'` is TRUE for NaN.
 * An assertion that a value is a number must ask whether it is FINITE, or it
 * waves through the one value that breaks every sum downstream.
 */
const toLoggable = (pm: (typeof day.meals)[number]) => {
  const got = servedMacros(pm)
  return {
    slot: pm.meal.slot,
    name: pm.meal.name,
    calories: got.calories,
    protein: got.protein,
    carbs: got.carbs,
    fats: got.fats,
    ingredientLine: 'x',
  }
}

const day = buildDay(PROFILES[12], ANSWERED, {})
if (!('meals' in day)) throw new Error('fixture plan was refused')
const rows = rowsForMeals(day.meals.map(toLoggable))
ok(rows.length === day.meals.length, 'every meal becomes a row', `${rows.length}`)
ok(
  rows.every(
    (r) =>
      Number.isFinite(r.calories) &&
      Number.isFinite(r.protein) &&
      Number.isFinite(r.carbs) &&
      Number.isFinite(r.fats)
  ),
  'carrying its macros as FINITE numbers, NaN included in what that rules out'
)
ok(rows.every((r) => r.calories > 0), 'and none of them is an empty row', `${rows[0].calories}`)
ok(!Object.keys(rows[0]).some((k) => /mealId|meal_id|recipeId|libraryId/i.test(k)),
  'and NO reference to the library meal it came from',
  Object.keys(rows[0]).join(','))

/* The logged day must equal the displayed plan, or a client followed one
   number and was charged another. */
let worstDrift = 0
for (const target of PROFILES) {
  for (const variant of [0, 1, 2]) {
    const d = buildDay(target, ANSWERED, { variant })
    if (!('meals' in d) || d.meals.length === 0) continue
    const rs = rowsForMeals(d.meals.map(toLoggable))
    worstDrift = Math.max(
      worstDrift,
      Math.abs(rs.reduce((a, r) => a + r.calories, 0) - d.totals.calories)
    )
  }
}
ok(worstDrift < 1, 'the logged day matches the displayed plan to under a calorie',
  `worst ${worstDrift.toFixed(2)}`)

/*
 * AND AT A SIZE THE CLIENT ASKED FOR, which is where this actually breaks.
 * A plan eaten at one and a half portions logged at its single-portion figure
 * is the plan and the log disagreeing, and the route says so in a comment. A
 * default-serving test alone would never see it, because servingFactor is 1
 * everywhere until somebody changes it.
 */
const scaled = applyServings(PROFILES[12], ANSWERED, day, [
  { index: 0, factor: 1.5 },
  { index: 1, factor: 0.5 },
])
ok(!isServingRefusal(scaled), 'a plan can be re-served at 1.5x and 0.5x')
if (!isServingRefusal(scaled)) {
  const scaledRows = rowsForMeals(scaled.meals.map(toLoggable))
  const loggedCal = scaledRows.reduce((a, r) => a + r.calories, 0)
  ok(Math.abs(loggedCal - scaled.totals.calories) < scaled.meals.length,
    'and the logged total still matches the re-served plan',
    `${loggedCal} vs ${Math.round(scaled.totals.calories)}`)
  /* The control: re-serving must actually have moved something, or the
     comparison above is between two copies of the same unscaled day. */
  ok(Math.abs(scaled.totals.calories - day.totals.calories) > 1,
    'CONTROL: re-serving really did change the day',
    `${Math.round(day.totals.calories)} -> ${Math.round(scaled.totals.calories)}`)
  ok(scaled.meals[0].servingFactor === 1.5, 'and the factor is recorded on the meal',
    String(scaled.meals[0].servingFactor))
}

console.log(
  failed === 0 ? `\nAll ${passed} checks passed.\n` : `\n${failed} CHECKS FAILED (${passed} passed)\n`
)
process.exit(failed === 0 ? 0 : 1)
