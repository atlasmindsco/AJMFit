/**
 * The equation that sets every client's calories, and the constant that
 * converts its output into pounds.
 *
 * TWO THINGS THIS GUARDS.
 *
 * First, calculateBMR must stay exactly the published Mifflin-St Jeor form.
 * It sets the maintenance figure, which sets the target, which sets every
 * macro. A drifted coefficient would move every number in the app and break
 * nothing visible.
 *
 * Second, CALORIES_PER_POUND must exist once. Measured 29 Dec 2026, the
 * figure 3500 was written out as a bare literal in TWO other places: the
 * nutrition screen's "about X lbs a week" line, and lib/nutrition-evaluate.ts,
 * which computes the rate the adjustment engine reasons from. RES-021, 022 and
 * 023 document that figure's limits in lib/nutrition-goals.ts, so the
 * documentation was reaching one use of three. A number that reads as governed
 * and is not is worse than one nobody has sourced at all.
 */
import { readFileSync } from 'node:fs'
import {
  calculateBMR,
  calculateMaintenanceCalories,
  CALORIES_PER_POUND,
  maintenanceFor,
  type NutritionGoalSetup,
} from '../lib/nutrition-goals.ts'
import { FINDINGS, ALIGNMENT, findingById } from '../lib/research.ts'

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

const blankComments = (src: string) =>
  src
    .replace(/\{\s*\/\*[\s\S]*?\*\/\s*\}/g, (m) => m.replace(/[^\n]/g, ' '))
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
    .replace(/^[ \t]*\/\/.*$/gm, (m) => ' '.repeat(m.length))
const read = (p: string) => blankComments(readFileSync(p, 'utf8').replace(/\r\n/g, '\n'))

/* Unblanked, because the conversion literals are what is being pinned. */
const goalsRaw = readFileSync('lib/nutrition-goals.ts', 'utf8').replace(/\r\n/g, '\n')

console.log('\nmetabolic engine: the equation and the constant\n')

// --- 1. Mifflin-St Jeor, to the digit -------------------------------------
console.log('  -- the equation matches the paper --')

/*
 * Quoted from the abstract of Mifflin MD et al. 1990 (RES-024), read via NCBI
 * E-utilities on 29 Dec 2026:
 *
 *   REE (males)   = 10 x weight (kg) + 6.25 x height (cm) - 5 x age (y) + 5
 *   REE (females) = 10 x weight (kg) + 6.25 x height (cm) - 5 x age (y) - 161
 *
 * The coefficients are written out here as literals on purpose. Importing the
 * app's own constants and comparing them to themselves would be an assertion
 * that cannot fail -- the exact trap found in verify-label-scaling earlier
 * this month.
 */
const published = (weightLb: number, heightIn: number, age: number, male: boolean) => {
  const kg = weightLb * 0.453592
  const cm = heightIn * 2.54
  return Math.round(10 * kg + 6.25 * cm - 5 * age + (male ? 5 : -161))
}

let matched = 0
let cases = 0
for (const weightLb of [110, 140, 180, 220, 275, 340]) {
  for (const heightIn of [60, 66, 70, 74, 78]) {
    for (const age of [19, 30, 45, 60, 78]) {
      for (const male of [true, false]) {
        cases++
        if (calculateBMR(weightLb, heightIn, age, male ? 'male' : 'female') ===
            published(weightLb, heightIn, age, male)) matched++
      }
    }
  }
}
ok(cases >= 200, 'enough profiles to mean something', `${cases}`)
ok(matched === cases, 'calculateBMR equals the published equation on every one',
  `${matched}/${cases}`)

// The two sexes must differ by exactly the published 166, or one branch drifted.
const m = calculateBMR(180, 70, 35, 'male')
const f = calculateBMR(180, 70, 35, 'female')
ok(m - f === 166, 'male and female differ by exactly 166, as published', `${m} - ${f}`)
// 'other' must sit between them, not alias one of them: aliasing would be a
// silent choice about a client's body made by a fallback.
const o = calculateBMR(180, 70, 35, 'other')
ok(o > f && o < m, 'an unspecified sex lands between the two, not on one of them',
  `${f} < ${o} < ${m}`)

// Direction, which a transposed coefficient would reverse.
ok(calculateBMR(200, 70, 35, 'male') > calculateBMR(150, 70, 35, 'male'), 'heavier burns more')
ok(calculateBMR(180, 74, 35, 'male') > calculateBMR(180, 66, 35, 'male'), 'taller burns more')
ok(calculateBMR(180, 70, 25, 'male') > calculateBMR(180, 70, 55, 'male'), 'younger burns more')

/*
 * THE CONVERSIONS, PINNED AS LITERALS.
 *
 * Found by mutation testing, and my first reading of it was wrong. Truncating
 * 0.453592 to 0.4536 slipped past every check above, and I took that for a
 * no-op on the grounds that rounding would absorb it. Measured instead of
 * assumed: across 25,640 profiles from 60 to 700 lbs, 808 of them -- about
 * 3% -- come out 1 kcal apart. The grid above simply contains none of them.
 *
 * A single kilocalorie changes nothing a client experiences. The reason to
 * hold the figure anyway is that the brief asks for full precision internally
 * with rounding only for display, and that a coarser truncation DOES bite:
 * 0.45 moves 5,769 of the same profiles, by up to 25 kcal. Pinning the exact
 * literal catches the whole family, which a sampled grid cannot.
 */
const bmrSource = goalsRaw
ok(bmrSource.includes('const weightKg = weight * 0.453592'),
  'pounds convert at the full 0.453592, not a truncation')
ok(bmrSource.includes('const heightCm = height * 2.54'), 'and inches at exactly 2.54')

// --- 2. One equation, not an average --------------------------------------
console.log('\n  -- one equation, not a blend --')

/*
 * RES-025 tested four equations and found one better. Averaging them to hedge
 * would discard that result, and the brief forbids it outright: "Do not
 * average multiple formulas arbitrarily."
 */
const goals = read('lib/nutrition-goals.ts')
for (const other of ['harris', 'benedict', 'katch', 'mcardle', 'cunningham', 'owen', 'schofield']) {
  ok(!new RegExp(other, 'i').test(goals), `no ${other} equation has crept in alongside it`)
}
ok((goals.match(/6\.25 \* heightCm/g) ?? []).length === 1,
  'the equation is implemented exactly once',
  String((goals.match(/6\.25 \* heightCm/g) ?? []).length))

// Body composition is not required of anyone, and RES-024 says FFM would
// predict better -- so the absence is a known limit, not an oversight.
ok(!/bodyFat|body_fat|leanMass|fatFreeMass/.test(goals),
  'and it asks for no body-fat estimate, which the app cannot obtain honestly')

// --- 3. The constant exists once ------------------------------------------
console.log('\n  -- 3500 is written down once --')

ok(CALORIES_PER_POUND === 3500, 'the constant is 3500')
ok(/export const CALORIES_PER_POUND = 3500/.test(goals), 'and it is exported for reuse')

/*
 * THE CENSUS. Any new bare 3500 in app/, lib/ or components/ breaks this
 * deliberately. lib/research.ts is excluded because the findings quote the
 * figure in prose.
 */
const SCANNED = [
  'lib/nutrition-goals.ts',
  'lib/nutrition-evaluate.ts',
  'lib/nutrition-adjustment.ts',
  'app/studio/nutrition/page.tsx',
  'app/studio/setup-nutrition/page.tsx',
]
let literals = 0
const offenders: string[] = []
for (const file of SCANNED) {
  let src: string
  try {
    src = read(file)
  } catch {
    continue
  }
  for (const line of src.split('\n')) {
    // The declaration itself is the one legitimate occurrence.
    if (line.includes('export const CALORIES_PER_POUND')) continue
    if (/\b3500\b/.test(line)) {
      literals++
      offenders.push(`${file}: ${line.trim().slice(0, 60)}`)
    }
  }
}
ok(literals === 0, 'no file retypes it as a bare literal', offenders.join(' | ') || 'none')

// And the two that used to, now import it. A census alone would pass if both
// call sites were simply deleted.
const evaluate = read('lib/nutrition-evaluate.ts')
ok(/CALORIES_PER_POUND/.test(evaluate), 'the adjustment engine uses the constant')
ok(/\/ CALORIES_PER_POUND \/ setup\.currentWeight/.test(evaluate),
  'in the rate it reasons from, which is where it matters most')
const page = read('app/studio/nutrition/page.tsx')
ok(/\(delta \* 7\) \/ CALORIES_PER_POUND/.test(page), 'and the nutrition screen uses it too')

// --- 4. The client is told it is an estimate ------------------------------
console.log('\n  -- said to be an estimate, where the client reads it --')

ok(/You burn an estimated/.test(page), 'the nutrition screen calls the burn an estimate')
ok(!/You burn roughly/.test(page), 'and no longer states it as a bare fact')
const setupPage = read('app/studio/setup-nutrition/page.tsx')
ok(/a starting estimate/.test(setupPage), 'the setup screen says the same, in full')
// Collapsed because the sentence is wrapped across lines in the source.
ok(/not a measurement of you/.test(setupPage.replace(/\s+/g, ' ')),
  'and says plainly that it is not a measurement of them')

// --- 5. The evidence ------------------------------------------------------
console.log('\n  -- the sources --')

for (const id of ['RES-024', 'RES-025']) {
  ok(findingById(id) !== null, `${id} is recorded`)
}
const mifflin = findingById('RES-024')
ok(mifflin?.citation.pmid === '2305711', 'Mifflin 1990 carries its PMID', mifflin?.citation.pmid)
ok(mifflin?.sampleSize === 498, 'and its real sample size', String(mifflin?.sampleSize))
ok(/19-78/.test(mifflin?.participantExperience ?? ''),
  'and the age range it was derived on, which the app does not match')
const frank = findingById('RES-025')
ok(frank?.citation.pmid === '15883556', 'Frankenfield 2005 carries its PMID', frank?.citation.pmid)
/*
 * The limitation must survive in the record, not just the recommendation. A
 * review that found this equation best AND warned about applying it to one
 * person is only useful if both halves are written down.
 */
ok(/applied to individuals/.test(frank?.outcome ?? ''),
  'and the warning about individuals is quoted in the finding itself')
ok(/underrepresented/.test(frank?.limitations ?? ''),
  'with the groups its own authors say are underrepresented')

const bmrRule = ALIGNMENT.find((a) => a.rule.includes('calculateBMR'))
ok(bmrRule !== undefined, 'the equation has an alignment entry at last')
ok(bmrRule?.findings.includes('RES-024') && bmrRule?.findings.includes('RES-025'),
  'pointing at both sources')
ok(/19-78/.test(bmrRule?.note ?? ''), 'and recording the age range the app exceeds')

// Nothing in the registry may be left uncited, which is how these two were
// found missing in the first place.
const uncited = FINDINGS.filter((x) => !ALIGNMENT.some((a) => a.findings.includes(x.id)))
ok(uncited.length === 0, 'and no finding is left applying to nothing',
  uncited.map((x) => x.id).join(', ') || 'none')

// --- 6. No double counting ------------------------------------------------
console.log('\n  -- exercise is counted once --')

/*
 * The brief: "Prevent double counting exercise expenditure." Training enters
 * the target exactly once, through the activity multiplier. If a workout's
 * calories were ever added on top of that, a client would be credited twice
 * for the same session.
 */
const setup: NutritionGoalSetup = {
  currentWeight: 180, goalWeight: 170, height: 70, age: 35, sex: 'male',
  activityLevel: 'moderate', goal: 'lose_fat',
}
const bmr = calculateBMR(180, 70, 35, 'male')
ok(maintenanceFor(bmr, setup) === calculateMaintenanceCalories(bmr, 'moderate'),
  'maintenance is BMR times one activity multiplier and nothing else',
  `${maintenanceFor(bmr, setup)}`)
/*
 * THIS BLOCK REPLACES A CHECK THAT COULD NOT FAIL. The first draft asserted
 * maintenanceFor(...) === maintenanceFor(...) with identical arguments -- a
 * value compared to itself, which is the same vacuous-assertion trap found in
 * verify-label-scaling earlier this month. Recorded rather than quietly
 * swapped out, because writing one is evidently easy.
 *
 * The real claim: training enters the target as a MULTIPLIER on resting
 * expenditure and never as an addition on top of it. An addition would be a
 * fixed number of calories whatever the body; a multiplier is the same RATIO
 * at any body size. So the test is whether that ratio holds across a 160 lb
 * span, for the single-factor form and the two-factor form alike.
 */
const bigBmr = calculateBMR(340, 70, 35, 'male')
const ratioSmall = maintenanceFor(bmr, setup) / bmr
const ratioBig = maintenanceFor(bigBmr, setup) / bigBmr
ok(Math.abs(ratioSmall - ratioBig) < 0.001,
  'the activity factor is the same ratio at 180 lbs and 340 lbs',
  `${ratioSmall.toFixed(4)} vs ${ratioBig.toFixed(4)}`)

const twoFactor = { ...setup, jobActivity: 'sedentary' as const, trainingDaysPerWeek: 4 }
const tfSmall = maintenanceFor(bmr, twoFactor) / bmr
const tfBig = maintenanceFor(bigBmr, twoFactor) / bigBmr
ok(Math.abs(tfSmall - tfBig) < 0.001,
  'and so is the two-factor one, so training is never added on top',
  `${tfSmall.toFixed(4)} vs ${tfBig.toFixed(4)}`)

/*
 * ANTI-VACUOUS. Those two would both pass if the multiplier were a constant 1
 * -- that is, if activity did nothing at all. Training days have to move the
 * number, and in the right direction.
 */
const noTraining = maintenanceFor(bmr, { ...twoFactor, trainingDaysPerWeek: 0 })
const fourDays = maintenanceFor(bmr, twoFactor)
const sixDays = maintenanceFor(bmr, { ...twoFactor, trainingDaysPerWeek: 6 })
ok(noTraining < fourDays && fourDays < sixDays,
  'more training days raise maintenance, so the factor is not inert',
  `${noTraining} < ${fourDays} < ${sixDays}`)
ok(tfSmall > 1.0, 'and the factor is above 1, not a no-op', tfSmall.toFixed(3))

console.log(
  failed === 0 ? `\nAll ${passed} checks passed.\n` : `\n${failed} CHECKS FAILED (${passed} passed)\n`
)
process.exit(failed === 0 ? 0 : 1)
