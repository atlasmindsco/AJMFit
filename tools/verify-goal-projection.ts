/**
 * No client is told a date thirteen years out.
 *
 * The setup screen used to take one number -- weeks at the flat
 * 3,500-calorie rate -- and render it as a calendar month. Measured against
 * the live roster on 28 Dec 2026, ALL EIGHT clients who have completed setup
 * were shown a specific calendar month: 13, 14, 22, 34, 65, 67, 79 and 1000
 * weeks out. The last read "February 2046" -- NINETEEN YEARS -- for a client
 * with ten pounds to lose, because their expected rate is exactly 0.01 lb per
 * week and the old guard refused only rates strictly BELOW 0.01.
 *
 * Afterwards, on the same roster: three see a range of weeks, five see no
 * figure at all.
 *
 * What replaced it: a RANGE, refused entirely past PROJECTION_HORIZON_WEEKS.
 * The fast end is the old flat figure. The slow end re-runs the app's own
 * expenditure formula week by week at the client's changing weight.
 *
 * The checks below care about three things in particular, because each is a
 * way the fix could be wrong rather than merely absent:
 *   - the slow end must never be FASTER than the fast end;
 *   - the horizon must actually refuse, not just widen;
 *   - a projection inside the horizon must still appear, or the screen has
 *     simply lost a feature instead of gaining an honest one.
 */
import { readFileSync } from 'node:fs'
import {
  calculateBMR,
  calculateNutritionTargets,
  maintenanceFor,
  projectGoal,
  PROJECTION_HORIZON_WEEKS,
  type NutritionGoalSetup,
} from '../lib/nutrition-goals.ts'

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
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
    .replace(/^[ \t]*\/\/.*$/gm, (m) => ' '.repeat(m.length))
const read = (p: string) => blankComments(readFileSync(p, 'utf8').replace(/\r\n/g, '\n'))

const setupFor = (over: Partial<NutritionGoalSetup> = {}): NutritionGoalSetup => ({
  currentWeight: 200,
  goalWeight: 180,
  height: 70,
  age: 35,
  sex: 'male',
  activityLevel: 'moderate',
  goal: 'lose_fat',
  ...over,
})

console.log('\ngoal projection: how long, and when to say nothing\n')

// --- 1. The range itself --------------------------------------------------
console.log('  -- a range, not a number --')

const near = setupFor({ currentWeight: 200, goalWeight: 190 })
const nearT = calculateNutritionTargets(near)
const nearP = nearT.weeksToGoal
ok(nearP !== null, 'a reachable goal gets a projection')
ok(nearP !== null && nearP.weeksFast > 0, 'with a positive fast end',
  String(nearP?.weeksFast))
ok(nearP !== null && !nearP.beyondHorizon, 'and 10 lbs is inside the horizon',
  `${nearP?.weeksFast}-${nearP?.weeksSlow} wk`)

/*
 * THE CORE INVARIANT. Expenditure falls as weight falls, so a fixed intake
 * buys less deficit every week. The adaptive end can therefore equal the flat
 * end or trail it, and can never beat it. If this ever fails, the simulation
 * is running the wrong way round and the "range" is reassuring nonsense.
 */
let slowNeverFaster = 0
let strictlySlower = 0
let cases = 0
for (const currentWeight of [150, 180, 200, 230, 280, 320]) {
  for (const drop of [5, 10, 20, 40, 80]) {
    if (currentWeight - drop < 100) continue
    for (const sex of ['male', 'female'] as const) {
      const p = projectGoal(
        setupFor({ currentWeight, goalWeight: currentWeight - drop, sex }),
        calculateNutritionTargets(setupFor({ currentWeight, goalWeight: currentWeight - drop, sex }))
          .dailyCalories
      )
      if (p === null) continue
      // Only a REACHED goal has a real weeksSlow. Where the gap closes first
      // it holds the cap sentinel, which can sit below weeksFast and means
      // something else entirely -- see GoalProjection.reached.
      if (!p.reached) continue
      cases++
      if (p.weeksSlow >= p.weeksFast) slowNeverFaster++
      if (p.weeksSlow > p.weeksFast) strictlySlower++
    }
  }
}
ok(cases >= 40, `enough cases to mean something`, `${cases} fat-loss profiles`)
ok(slowNeverFaster === cases, 'the slow end is NEVER faster than the fast end',
  `${slowNeverFaster}/${cases}`)
// Anti-vacuous: if they were always equal, the simulation would be doing
// nothing and the first check would still pass.
ok(strictlySlower > cases / 2, 'and it is strictly slower in most of them, so the simulation bites',
  `${strictlySlower}/${cases} strictly slower`)

// --- 2. The horizon refuses ----------------------------------------------
console.log('\n  -- past the horizon, no figure at all --')

ok(PROJECTION_HORIZON_WEEKS === 26, 'the horizon is 26 weeks')

// 1000 weeks was the real case. Reproduce the shape: a long way to go on a
// rate that barely moves.
const far = setupFor({ currentWeight: 200, goalWeight: 130 })
const farP = projectGoal(far, calculateNutritionTargets(far).dailyCalories)
ok(farP !== null, 'a 70 lb goal still returns a projection object')
ok(farP !== null && farP.beyondHorizon, 'but it is marked beyond the horizon',
  `${farP?.weeksFast} wk fast`)
ok(farP !== null && farP.weeksFast > PROJECTION_HORIZON_WEEKS,
  'because the fast end alone already passes 26 weeks')

/*
 * WHICH END GATES THE DISPLAY. Mutation testing caught this: swapping the
 * gate from the slow end to the fast end passed every other check here.
 *
 * It has to be the slow end. A range of "20-30 weeks" shown under a 26-week
 * horizon puts 30 weeks on the screen, which is the exact thing the horizon
 * exists to stop. So a case whose fast end is inside and slow end is outside
 * must be REFUSED -- and such a case has to exist, or this proves nothing.
 */
let straddling = 0
let straddlingRefused = 0
for (let drop = 1; drop <= 90; drop++) {
  const s2 = setupFor({ currentWeight: 200, goalWeight: 200 - drop })
  const p = projectGoal(s2, calculateNutritionTargets(s2).dailyCalories)
  if (p === null) continue
  if (p.weeksFast <= PROJECTION_HORIZON_WEEKS && p.weeksSlow > PROJECTION_HORIZON_WEEKS) {
    straddling++
    if (p.beyondHorizon) straddlingRefused++
  }
}
ok(straddling > 0, 'cases exist whose fast end is inside the horizon and slow end is outside',
  `${straddling} of them`)
ok(straddling > 0 && straddlingRefused === straddling,
  'and every one of them is refused, so no figure past the horizon reaches the screen',
  `${straddlingRefused}/${straddling}`)

/*
 * A PLATEAU IS NOT AN ARRIVAL. Also found by mutation testing: deleting the
 * break that detects the deficit closing went unnoticed, because no case here
 * plateaued. This one does -- a 70 lb goal on a target barely under
 * maintenance. Expenditure falls as weight falls until the gap is gone and
 * the client simply stops where they are.
 */
const plateauSetup = setupFor({ currentWeight: 200, goalWeight: 130 })
const bmrStart = calculateBMR(200, 70, 35, 'male')
const maintStart = maintenanceFor(bmrStart, plateauSetup)
const plateau = projectGoal(plateauSetup, maintStart - 60)
ok(plateau !== null, 'a target 60 cal under maintenance still returns something')
ok(plateau !== null && plateau.beyondHorizon,
  'but a goal it will never reach is marked beyond the horizon, not given a figure',
  plateau ? `fast ${plateau.weeksFast} wk, slow ${plateau.weeksSlow} wk` : '')
ok(plateau !== null && plateau.reached === false,
  'and it reports plainly that it never arrived',
  String(plateau?.reached))
ok(plateau !== null && plateau.weeksSlow === 520,
  'with the slow end holding the cap sentinel rather than a duration',
  String(plateau?.weeksSlow))
/*
 * The confusion this guards against, measured: weeksFast 584 against a
 * weeksSlow of 520. Without the reached flag that reads as the slow end
 * being faster, which would look like the core invariant failing.
 */
ok(plateau !== null && plateau.weeksFast > plateau.weeksSlow,
  'and in this case weeksFast exceeds it, which is exactly why reached exists',
  plateau ? `fast ${plateau.weeksFast} vs slow ${plateau.weeksSlow}` : '')

// A reached goal must set the flag the other way, or it is a constant.
ok(nearP !== null && nearP.reached === true, 'a reachable goal reports reached')

// A goal just over the line must be refused, and just under it allowed. This
// is what proves the horizon is a boundary rather than decoration.
let lastInside: number | null = null
let firstOutside: number | null = null
for (let drop = 1; drop <= 90; drop++) {
  const s = setupFor({ currentWeight: 200, goalWeight: 200 - drop })
  const p = projectGoal(s, calculateNutritionTargets(s).dailyCalories)
  if (p === null) continue
  if (!p.beyondHorizon) lastInside = drop
  else if (firstOutside === null) firstOutside = drop
}
ok(lastInside !== null && firstOutside !== null, 'the boundary exists in both directions',
  `inside up to ${lastInside} lb, refused from ${firstOutside} lb`)
ok(
  lastInside !== null && firstOutside !== null && firstOutside === lastInside + 1,
  'and it is a clean boundary with no gap or overlap',
  `${lastInside} then ${firstOutside}`
)

// --- 3. Refusals ----------------------------------------------------------
console.log('\n  -- when there is nothing to project --')

ok(projectGoal(setupFor({ currentWeight: 180, goalWeight: 180 }), 2000) === null,
  'a goal already reached projects nothing')
// Eating at a surplus will not reach a lower goal weight, however long you wait.
ok(projectGoal(setupFor({ currentWeight: 200, goalWeight: 180 }), 4000) === null,
  'and neither does a target pointing the wrong way')
ok(projectGoal(setupFor({ currentWeight: 180, goalWeight: 200, goal: 'build_muscle' }), 1200) === null,
  'in either direction')

const maintain = setupFor({ currentWeight: 180, goalWeight: 180, goal: 'maintain' })
ok(calculateNutritionTargets(maintain).weeksToGoal === null,
  'maintenance has no timeline, as it always did')

// Gaining must work too -- it is the same code and the easiest half to break.
const gain = setupFor({ currentWeight: 160, goalWeight: 168, goal: 'build_muscle', age: 26 })
const gainP = calculateNutritionTargets(gain).weeksToGoal
ok(gainP !== null, 'a muscle-gain goal projects')
ok(gainP !== null && gainP.weeksSlow >= gainP.weeksFast,
  'and the slow end trails there too, because a heavier body burns more',
  gainP ? `${gainP.weeksFast}-${gainP.weeksSlow}` : '')

// --- 4. The screen --------------------------------------------------------
console.log('\n  -- the setup screen --')

const page = read('app/studio/setup-nutrition/page.tsx')
ok(!/toLocaleDateString\('en-US', \{ month: 'long', year: 'numeric' \}\)/.test(page),
  'NO calendar month is rendered from a projection any more')
ok(!/Date\.now\(\) \+ calculated\.weeksToGoal/.test(page),
  'and nothing adds weeks to the clock to make a date')
ok(/!calculated\.weeksToGoal\.beyondHorizon/.test(page),
  'the figure is shown only inside the horizon')
ok(/weeksFast\}\\u2013\$\{calculated\.weeksToGoal\.weeksSlow\} weeks/.test(page) ||
  /weeksFast\}–\$\{calculated\.weeksToGoal\.weeksSlow\} weeks/.test(page),
  'and it reads as a range of weeks')
ok(/guide and not a date/.test(page), 'the copy says it is a guide and not a date')
ok(/will not put a date on it/.test(page), 'and past the horizon it says so plainly')
// The reason must be there, not just the hedge: a caveat with no explanation
// reads as the app covering itself.
ok(/lighter body burns fewer calories/.test(page) && /heavier body burns more calories/.test(page),
  'with the reason given, correctly for both directions')

// --- 5. The evidence ------------------------------------------------------
console.log('\n  -- the sources --')

const research = read('lib/research.ts')
for (const id of ['RES-021', 'RES-022', 'RES-023']) {
  ok(research.includes(`id: '${id}'`), `${id} is recorded`)
}
ok(/'13594881'/.test(research), 'Wishnofsky 1958 carries its PMID')
ok(/'23628852'/.test(research), 'Thomas et al. 2013 carries its PMID')
ok(/'25842201'/.test(research), 'Bohan Brown et al. 2014 carries its PMID')
ok(/findings: \['RES-021', 'RES-022', 'RES-023'\]/.test(research),
  'and all three are wired to the rule they govern')
// The honest label. Marking this "supported" would overstate it: the 26-week
// horizon is ours and the iterative model is unvalidated.
const entry = research.slice(research.indexOf("rule: 'lib/nutrition-goals.ts projectGoal"))
ok(entry.slice(0, 4000).includes("alignment: 'above_evidence'"),
  'the rule is recorded as going beyond what the sources establish')

/*
 * The reverse link is DOCUMENTATION, not code, and this check says so.
 *
 * A first draft asserted "the code points back at them" against the blanked
 * source and failed, correctly: every RES reference in lib/nutrition-goals.ts
 * lives in a comment. That is the right place for it -- the machine-readable
 * wiring is the ALIGNMENT entry checked above -- but the assertion had to
 * match the truth rather than the other way round.
 */
const goalsRaw = readFileSync('lib/nutrition-goals.ts', 'utf8').replace(/\r\n/g, '\n')
ok(/RES-021/.test(goalsRaw) && /RES-022/.test(goalsRaw) && /RES-023/.test(goalsRaw),
  'and the code comments point back at them')
ok(!/RES-02[123]/.test(read('lib/nutrition-goals.ts')),
  'as comments, which is what they are: no rule branches on a RES id')
// The constant the sources are about must still be the one the code uses,
// or the citations describe a number that is no longer there.
ok(/const CALORIES_PER_POUND = 3500/.test(read('lib/nutrition-goals.ts')),
  'and the figure they are about is still 3500')

console.log(
  failed === 0 ? `\nAll ${passed} checks passed.\n` : `\n${failed} CHECKS FAILED (${passed} passed)\n`
)
process.exit(failed === 0 ? 0 : 1)
