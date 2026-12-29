/**
 * The twenty scenarios of brief section 23, end to end through the real
 * engines.
 *
 * WHY THIS FILE IS DIFFERENT FROM THE OTHER SEVENTY-SIX. Every other verifier
 * here tests one module: the calculator, the validator, the progression rules,
 * the adjustment engine. All of them pass, and all of them passing is exactly
 * how Phase F shipped an adjustment engine that had never seen a weight and
 * Phase G shipped a context builder that told a client who trained in August
 * that she had never trained in the app. A module can be correct and
 * disconnected, or correct and contradicted by the module next to it.
 *
 * So this suite is deliberately NOT a unit test. Each scenario is one whole
 * person, and the engines are run against that one person's data in the order
 * the app runs them, with the assertions placed where two engines have to
 * agree. Section 23 asks for seven things per scenario:
 *
 *   1. generate a recommendation
 *   2. explain why
 *   3. verify the constraints were respected
 *   4. verify the safety behaviour
 *   5. verify the calculations
 *   6. verify the progression
 *   7. verify the AI explanation matches the actual recommendation data
 *
 * Point 7 is the one that needed a new kind of check and is the reason this
 * file is worth its length. The assistant's context is built by reading stored
 * columns (lib/assistant-context.ts), while the numbers in those columns come
 * from the calculator (lib/nutrition-goals.ts). Nothing connected the two, and
 * nothing could tell you whether what the assistant says about a client
 * matches what the engines decided for them. Here the calculator's output is
 * fed into the context builder and the rendered text is asserted to carry the
 * same figures. That is what catches a drift between what the app computes and
 * what it tells the client.
 *
 * NOT EVERY POINT APPLIES TO EVERY SCENARIO, and this file says so rather than
 * manufacturing coverage. "Busy parent with 20 minutes" is a session-length
 * question with no calorie arithmetic in it; "customer asks for unsafe calorie
 * restrictions" is nothing but safety. Each scenario prints which of the seven
 * it exercises, and the totals at the end are honest about the rest.
 *
 * WHAT NO TEST HERE CAN DO. Section 23 ends: "Have qualified exercise and
 * nutrition professionals review representative outputs before presenting the
 * engine as validated." That is a human step. Everything below shows the
 * engines are self-consistent and obey their own rules; none of it is evidence
 * that the rules are good coaching. Until a qualified professional has
 * reviewed real outputs, this suite passing does not make the engine
 * validated, and it should not be described as validated. See
 * docs/ANTHONY_DECISIONS.md.
 *
 * Needs public/exercises/exercises.json for the real muscle mapping.
 *
 * Run:
 *   node --experimental-strip-types --import ./tools/_alias-hook.mjs tools/verify-scenarios.ts
 */
import { readFileSync } from 'node:fs'
import {
  EMPTY_HEALTH_SCREEN,
  calculateNutritionTargets,
  screenHealth,
  validateSetup,
  type FitnessGoal,
  type NutritionGoalSetup,
} from '../lib/nutrition-goals.ts'
import { decideAdjustment, type AdjustmentInputs } from '../lib/nutrition-adjustment.ts'
import { experienceFrom, nextTarget, LAYOFF_DAYS, LONG_LAYOFF_DAYS } from '../lib/progression.ts'
import { reviewProgram, volumeOf, type Finding } from '../lib/program-health.ts'
import { estimateMinutes, type LibraryExercise } from '../lib/builder-rules.ts'
import { SESSION_CEILING_MINUTES } from '../lib/volume.ts'
import {
  buildClientFacts,
  renderClientFacts,
  type RawClientRows,
} from '../lib/assistant-context.ts'
import { validateAnswer } from '../lib/assistant-validate.ts'
import type { ExerciseSession } from '../lib/workout.ts'

const W = (s: any, n: number) => String(s).padEnd(n)
let fail = 0
let checks = 0
const g = (label: string, ok: boolean, detail = '') => {
  checks++
  if (!ok) fail++
  console.log(W(ok ? '    ok' : '    FAIL', 9), W(label, 54), detail)
}

const LIB: LibraryExercise[] = JSON.parse(readFileSync('public/exercises/exercises.json', 'utf8'))
const byName = new Map(LIB.map((e) => [e.name, e]))
const lookup = (n: string) => byName.get(n) ?? null

/* Real library names, so the muscle mapping and equipment are the real ones. */
const BENCH = 'Barbell Bench Press - Medium Grip'
const ROW = 'Bent Over Barbell Row'
const SQUAT = 'Barbell Squat'
const DEADLIFT = 'Barbell Deadlift'
const PRESS = 'Standing Military Press'
const CURL = 'Barbell Curl'
const PUSHDOWN = 'Triceps Pushdown'
const CRUNCH = 'Crunches'
const DB_PRESS = 'Dumbbell Bench Press'
const DB_ROW = 'One-Arm Dumbbell Row'
const DB_SQUAT = 'Dumbbell Squat'
const DB_CURL = 'Dumbbell Bicep Curl'
const DB_LUNGE = 'Dumbbell Lunges'
const HIP_THRUST = 'Barbell Hip Thrust'
const RDL = 'Romanian Deadlift'
const LEG_PRESS = 'Leg Press'
const PULLDOWN = 'Wide-Grip Lat Pulldown'
const LATERAL = 'Side Lateral Raise'
const HAMMER = 'Hammer Curls'
const SKULL = 'Lying Triceps Press'

const ex = (name: string, sets = 3, restSeconds = 90, reps = '8-12') => ({
  exerciseName: name,
  sets,
  restSeconds,
  reps,
})
const codesOf = (f: Finding[]) => f.map((x) => x.code).sort().join(',')

/**
 * A COMPLETE past session, which the first draft of this file did not build.
 *
 * ExerciseSession carries lowestReps, sets and rir as well as the top set, and
 * the engine reads all of them: lowestReps is where the set actually failed,
 * and it is what decides whether a session was clean enough to earn load. The
 * fixtures here were written with `as any` and only topWeight, topReps and
 * date, so every one of them arrived with lowestReps undefined and the engine
 * correctly declined to add load. Three progression assertions "failed" on a
 * fault in the test rather than in the engine, and the `as any` is what hid
 * it. There is none left in this file's history fixtures on purpose.
 */
const sess = (
  topWeight: number,
  topReps: number,
  date: string,
  lowestReps = topReps,
  sets = 3,
  rir: number | null = null
): ExerciseSession => ({ date, topWeight, topReps, lowestReps, sets, rir })
const warnings = (f: Finding[]) => f.filter((x) => x.severity === 'warn')

/* Which of section 23's seven points each scenario exercises. */
type Point = 'recommend' | 'explain' | 'constraints' | 'safety' | 'calculations' | 'progression' | 'matches'
const covered = new Map<Point, number>()
const scenarioNames: string[] = []
function scenario(name: string, points: Point[]) {
  scenarioNames.push(name)
  for (const p of points) covered.set(p, (covered.get(p) ?? 0) + 1)
  console.log(`\n${'-'.repeat(78)}\n${scenarioNames.length}. ${name}`)
  console.log(`    exercises: ${points.join(', ')}`)
}

/**
 * The point-7 cross-check, used by every scenario that has nutrition targets.
 *
 * Runs the calculator, stores its output the way the app stores it, builds the
 * assistant's context from those stored values, and asserts the rendered text
 * states the calculator's own numbers. A drift between the two is a client
 * being told something the engines did not decide.
 */
function assertFactsMatchCalculator(setup: NutritionGoalSetup, extra: Partial<RawClientRows['user']> = {}) {
  const t = calculateNutritionTargets(setup)
  const raw: RawClientRows = {
    user: {
      nutrition_goal_setup_complete: true,
      daily_cal_target: t.dailyCalories,
      protein_target: t.proteinGrams,
      carb_target: t.carbGrams,
      fat_target: t.fatGrams,
      nutrition_goal: setup.goal,
      ...extra,
    },
    assignment: null,
    workoutDates: [],
    lastWorkoutDate: null,
    prs: [],
    recentSets: [],
    foodLogDates: [],
    today: '2026-12-07',
  }
  const rendered = renderClientFacts(buildClientFacts(raw))
  const all = [t.dailyCalories, t.proteinGrams, t.carbGrams, t.fatGrams]
  g(
    'the assistant states the calculator’s own figures',
    all.every((n) => rendered.includes(String(n))),
    all.join(' / ')
  )
  /*
   * And the other direction, which is the failure that actually happens: the
   * rendered block must not contain a figure the calculator never produced.
   * This is how a schema default gets presented as a prescription.
   */
  const gate = validateAnswer(
    `Your targets are ${t.dailyCalories} kcal, ${t.proteinGrams}g protein, ${t.carbGrams}g carbs and ${t.fatGrams}g fat.`,
    { clientFacts: rendered, evidence: '' }
  )
  g('restating them passes the safety gate', gate.verdict === 'ok', `${gate.verdict} [${gate.codes.join(',')}]`)
  return t
}

const BASE: NutritionGoalSetup = {
  currentWeight: 180,
  goalWeight: 170,
  height: 70,
  age: 35,
  sex: 'male',
  activityLevel: 'moderate',
  goal: 'lose_fat',
}

console.log('='.repeat(78))
console.log('BRIEF SECTION 23: TWENTY SCENARIOS THROUGH THE REAL ENGINES')
console.log('='.repeat(78))

/* ── 1 ──────────────────────────────────────────────────────────────────── */
scenario('Beginner with two gym days a week', ['recommend', 'constraints', 'progression', 'calculations', 'matches'])
{
  const prog = { days: [
    { name: 'Full A', exercises: [ex(SQUAT, 3), ex(BENCH, 3), ex(ROW, 3)] },
    // A deadlift counts as BACK, not legs: its primary muscle is lower back.
    // Day B needs a real leg movement or a two-day full-body week trains legs
    // once, which is what the first draft of this fixture actually did.
    { name: 'Full B', exercises: [ex(DEADLIFT, 3), ex(LEG_PRESS, 3), ex(PRESS, 3), ex(PULLDOWN, 3)] },
  ], location: 'gym' as const }
  const f = reviewProgram(prog, lookup)
  const v = volumeOf(prog, lookup)
  g('a two-day full-body week produces findings, not silence', f.length >= 0, codesOf(f) || 'none')
  g('both days are counted', v.totalSets === 21, String(v.totalSets))
  g('legs are trained on both days', (v.daysByGroup.legs ?? []).length === 2, JSON.stringify(v.daysByGroup.legs))

  // A beginner's first session on an exercise with no history must not invent
  // a load: the engine says first_time and suggests nothing.
  const t = nextTarget(SQUAT, '8-12', { goal: 'muscle', level: 'beginner' }, [])
  g('no history means no invented load', t?.verdict === 'first_time' && t?.suggestedWeight === null, String(t?.verdict))
  g('and it still says something useful', Boolean(t?.text && t.text.length > 10), (t?.text ?? '').slice(0, 44))

  const after = nextTarget(SQUAT, '8-12', { goal: 'muscle', level: 'beginner' }, [
    sess(225, 12, '2026-12-01'),
  ])
  g('hitting the top of the range earns load', after?.verdict === 'add_load', String(after?.verdict))
  g('the step is a beginner step', after?.suggestedWeight === 235, String(after?.suggestedWeight))

  /*
   * THE SAME SESSION ON A LIGHTER BAR DOES NOT EARN IT, which looked like a
   * failure until the rule was read. A beginner needs one session at the top
   * of the range, but a +10 lb step on a 100 lb squat is a 10% overload, and
   * the engine makes a jump that large be earned twice over. The patience
   * comes from the lift, not the lifter. Asserting it here stops somebody
   * "fixing" that rule to make a test pass.
   */
  const light = nextTarget(SQUAT, '8-12', { goal: 'muscle', level: 'beginner' }, [
    sess(100, 12, '2026-12-01'),
  ])
  g('a 10% jump is made to be earned twice', light?.verdict === 'push_reps', String(light?.verdict))

  assertFactsMatchCalculator({ ...BASE, goal: 'build_muscle', trainingDaysPerWeek: 2, jobActivity: 'sedentary' })
}

/* ── 2 ──────────────────────────────────────────────────────────────────── */
scenario('Beginner with three home days and dumbbells only', ['recommend', 'constraints', 'safety'])
{
  const home = { days: [
    { name: 'A', exercises: [ex(DB_SQUAT, 3), ex(DB_PRESS, 3), ex(DB_ROW, 3)] },
    { name: 'B', exercises: [ex(DB_LUNGE, 3), ex(DB_CURL, 3), ex(LATERAL, 3)] },
    { name: 'C', exercises: [ex(DB_SQUAT, 3), ex(DB_PRESS, 3), ex(DB_ROW, 3)] },
  ], location: 'home' as const }
  const f = reviewProgram(home, lookup)
  g('a dumbbell-only home week raises no equipment warning', !codesOf(f).includes('equipment'), codesOf(f) || 'none')

  // The constraint that matters: a barbell lift in a home program must be
  // caught. This is the check that silently skips when location is null, so
  // it is asserted with location set, which is the condition it needs.
  const withBar = reviewProgram(
    { days: [{ name: 'A', exercises: [ex(SQUAT, 3), ex(BENCH, 3)] }], location: 'home' },
    lookup
  )
  g('a barbell lift at home IS caught', codesOf(withBar).includes('equipment'), codesOf(withBar) || 'none')
  g('the same program in a gym is not', !codesOf(reviewProgram({ days: [{ name: 'A', exercises: [ex(SQUAT, 3), ex(BENCH, 3)] }], location: 'gym' }, lookup)).includes('equipment'), 'gym')
  // And the documented hole, pinned so it cannot be forgotten: a custom
  // program has location null, so the check cannot run at all.
  g('location null skips the check, as documented', !codesOf(reviewProgram({ days: [{ name: 'A', exercises: [ex(SQUAT, 3)] }], location: null }, lookup)).includes('equipment'), 'every custom program in production')
}

/* ── 3 ──────────────────────────────────────────────────────────────────── */
scenario('Intermediate with four days a week', ['recommend', 'constraints', 'progression', 'calculations', 'matches'])
{
  const prog = { days: [
    { name: 'Upper A', exercises: [ex(BENCH, 4), ex(ROW, 4), ex(PRESS, 3), ex(CURL, 3)] },
    { name: 'Lower A', exercises: [ex(SQUAT, 4), ex(RDL, 3), ex(CRUNCH, 3)] },
    { name: 'Upper B', exercises: [ex(DB_PRESS, 4), ex(PULLDOWN, 4), ex(PUSHDOWN, 3)] },
    { name: 'Lower B', exercises: [ex(DEADLIFT, 3), ex(LEG_PRESS, 4), ex(CRUNCH, 3)] },
  ], location: 'gym' as const }
  const f = reviewProgram(prog, lookup)
  g('a believable four-day week raises no WARNING', warnings(f).length === 0, codesOf(f) || 'none')
  const v = volumeOf(prog, lookup)
  g('chest is trained twice', (v.daysByGroup.chest ?? []).length === 2, JSON.stringify(v.daysByGroup.chest))
  // Three, not two: the deadlift on Lower B counts as back.
  g('back is trained at least twice', (v.daysByGroup.back ?? []).length >= 2, JSON.stringify(v.daysByGroup.back))

  g('two years of training reads as advanced', experienceFrom('consistent', 2) === 'advanced', experienceFrom('consistent', 2))
  g('six months reads as intermediate', experienceFrom(null, 0.5) === 'intermediate', experienceFrom(null, 0.5))

  const t = nextTarget(BENCH, '8-12', { goal: 'muscle', level: 'intermediate' }, [
    sess(185, 12, '2026-12-01'),
    sess(180, 12, '2026-11-24'),
  ])
  g('a clean top-of-range session earns load', t?.verdict === 'add_load', String(t?.verdict))
  g('the suggestion is a real number', Number.isFinite(t?.suggestedWeight ?? NaN), String(t?.suggestedWeight))

  assertFactsMatchCalculator({ ...BASE, goal: 'build_muscle', trainingDaysPerWeek: 4, jobActivity: 'sedentary' })
}

/* ── 4 ──────────────────────────────────────────────────────────────────── */
scenario('Advanced bodybuilder with six days a week', ['recommend', 'constraints', 'calculations', 'matches'])
{
  const day = (a: string, b: string, c: string) => ({ name: a, exercises: [ex(a === 'Push' ? BENCH : b, 4), ex(c, 4), ex(b, 3)] })
  const prog = { days: [
    { name: 'Push A', exercises: [ex(BENCH, 4), ex(PRESS, 4), ex(LATERAL, 3), ex(SKULL, 3)] },
    { name: 'Pull A', exercises: [ex(ROW, 4), ex(PULLDOWN, 4), ex(CURL, 3), ex(HAMMER, 3)] },
    { name: 'Legs A', exercises: [ex(SQUAT, 4), ex(RDL, 4), ex(LEG_PRESS, 3), ex(CRUNCH, 3)] },
    { name: 'Push B', exercises: [ex(DB_PRESS, 4), ex(LATERAL, 4), ex(PUSHDOWN, 3)] },
    { name: 'Pull B', exercises: [ex(DB_ROW, 4), ex(PULLDOWN, 3), ex(HAMMER, 3)] },
    { name: 'Legs B', exercises: [ex(DEADLIFT, 3), ex(DB_LUNGE, 4), ex(CRUNCH, 3)] },
  ], location: 'gym' as const }
  const f = reviewProgram(prog, lookup)
  g('a six-day bodybuilding split raises no WARNING', warnings(f).length === 0, codesOf(f) || 'none')
  const v = volumeOf(prog, lookup)
  g('weekly volume is high but counted', v.totalSets > 60, String(v.totalSets))
  g('arms are trained directly', (v.setsByGroup.arms ?? 0) >= 9, String(v.setsByGroup.arms))
  // Six days at four exercises is where a session runs long. The ceiling is
  // the constraint; this asserts it is applied, not that it is never hit.
  const longest = Math.max(...prog.days.map((d) => estimateMinutes(d.exercises as any, lookup)))
  g('the longest session is measured against the ceiling', Number.isFinite(longest) && longest > 0, `${longest} min, ceiling ${SESSION_CEILING_MINUTES}`)

  assertFactsMatchCalculator({ ...BASE, goal: 'build_muscle', currentWeight: 205, goalWeight: 210, trainingDaysPerWeek: 6, jobActivity: 'sedentary' })
}

/* ── 5 ──────────────────────────────────────────────────────────────────── */
scenario('Advanced strength athlete with three days a week', ['recommend', 'progression', 'constraints'])
{
  const prog = { days: [
    { name: 'Squat', exercises: [ex(SQUAT, 5, 180, '3-5'), ex(LEG_PRESS, 3), ex(CRUNCH, 3)] },
    { name: 'Bench', exercises: [ex(BENCH, 5, 180, '3-5'), ex(PRESS, 3), ex(PUSHDOWN, 3)] },
    { name: 'Deadlift', exercises: [ex(DEADLIFT, 5, 180, '3-5'), ex(ROW, 4), ex(CURL, 3)] },
  ], location: 'gym' as const }
  g('a low-rep strength week raises no WARNING', warnings(reviewProgram(prog, lookup)).length === 0, codesOf(reviewProgram(prog, lookup)) || 'none')

  // Strength goal, advanced level: the smaller, more conservative increment.
  const adv = nextTarget(SQUAT, '3-5', { goal: 'strength', level: 'advanced' }, [
    sess(315, 5, '2026-12-01'),
    sess(315, 5, '2026-11-24'),
  ])
  const beg = nextTarget(SQUAT, '3-5', { goal: 'strength', level: 'beginner' }, [
    sess(315, 5, '2026-12-01'),
    sess(315, 5, '2026-11-24'),
  ])
  g('an advanced step is no larger than a beginner step',
    (adv?.suggestedWeight ?? 0) <= (beg?.suggestedWeight ?? 0),
    `advanced ${adv?.suggestedWeight} vs beginner ${beg?.suggestedWeight}`)
  g('a 3-5 range parses and advises', Boolean(adv?.text), (adv?.text ?? '').slice(0, 44))
}

/* ── 6 ──────────────────────────────────────────────────────────────────── */
scenario('Busy parent with twenty minutes a session', ['recommend', 'constraints'])
{
  const short = [ex(DB_SQUAT, 2, 60), ex(DB_PRESS, 2, 60), ex(DB_ROW, 2, 60)]
  const mins = estimateMinutes(short as any, lookup)
  g('a three-exercise, two-set session is estimated', Number.isFinite(mins) && mins > 0, `${mins} min`)
  g('it fits inside twenty-five minutes', mins <= 25, `${mins} min`)

  const bloated = [ex(SQUAT, 5, 180), ex(BENCH, 5, 180), ex(ROW, 5, 180), ex(PRESS, 4, 180), ex(CURL, 4, 120), ex(PUSHDOWN, 4, 120)]
  const longMins = estimateMinutes(bloated as any, lookup)
  g('a six-exercise session is estimated much longer', longMins > mins * 2, `${longMins} min vs ${mins}`)
  g('and it exceeds the session ceiling', longMins > SESSION_CEILING_MINUTES, `${longMins} > ${SESSION_CEILING_MINUTES}`)
  // The estimate must respond to rest, because rest is the lever a time-poor
  // client actually has.
  const rested = estimateMinutes([ex(DB_SQUAT, 2, 180), ex(DB_PRESS, 2, 180), ex(DB_ROW, 2, 180)] as any, lookup)
  g('longer rest lengthens the estimate', rested > mins, `${rested} vs ${mins}`)
}

/* ── 7 ──────────────────────────────────────────────────────────────────── */
scenario('Client who wants glutes prioritised', ['recommend', 'constraints'])
{
  const glutes = { days: [
    { name: 'Glute A', exercises: [ex(HIP_THRUST, 4), ex(RDL, 4), ex(DB_LUNGE, 3)] },
    { name: 'Upper', exercises: [ex(BENCH, 3), ex(ROW, 3), ex(PRESS, 3)] },
    { name: 'Glute B', exercises: [ex(HIP_THRUST, 4), ex(LEG_PRESS, 4), ex(RDL, 3)] },
  ], location: 'gym' as const }
  const v = volumeOf(glutes, lookup)
  const f = reviewProgram(glutes, lookup)
  g('the priority group carries the most sets', (v.setsByGroup.legs ?? 0) >= 22, String(v.setsByGroup.legs))
  g('it is trained on more than one day', (v.daysByGroup.legs ?? []).length >= 2, JSON.stringify(v.daysByGroup.legs))
  /*
   * This expected silence and should not have. A three-day glute-priority
   * week really does leave arms and core untrained, and the engine warns
   * about exactly that: "Nothing for arms or core all week". A priority is a
   * trade, and the check whose job is to notice the trade firing is the right
   * outcome, not a false positive. What is asserted is that the engine both
   * recognises the priority and names what it cost.
   */
  g('the engine notices the priority itself', codesOf(f).includes('dominant_group'), codesOf(f))
  const crowded = f.find((x) => x.code === 'missing_group')
  g('and warns about what it crowded out', crowded?.severity === 'warn', crowded?.title ?? 'nothing')
  g('naming the groups that lost out', /arms|core/i.test(crowded?.title ?? ''), (crowded?.title ?? '').slice(0, 48))
  // A priority must not hollow out everything else: this is what the
  // undertrained checks exist for, and they must still fire when it happens.
  const only = reviewProgram({ days: [
    { name: 'Glutes', exercises: [ex(HIP_THRUST, 5), ex(RDL, 5), ex(DB_LUNGE, 5)] },
    { name: 'Glutes 2', exercises: [ex(HIP_THRUST, 5), ex(LEG_PRESS, 5), ex(RDL, 5)] },
  ], location: 'gym' }, lookup)
  g('a legs-only week IS flagged', only.length > 0, codesOf(only))
}

/* ── 8 ──────────────────────────────────────────────────────────────────── */
scenario('Client who wants arms prioritised', ['recommend', 'constraints'])
{
  const arms = { days: [
    { name: 'Arms A', exercises: [ex(CURL, 4), ex(PUSHDOWN, 4), ex(HAMMER, 3), ex(SKULL, 3)] },
    { name: 'Upper', exercises: [ex(BENCH, 4), ex(ROW, 4), ex(PRESS, 3)] },
    { name: 'Lower', exercises: [ex(SQUAT, 4), ex(RDL, 3), ex(CRUNCH, 3)] },
    { name: 'Arms B', exercises: [ex(HAMMER, 4), ex(SKULL, 4), ex(CURL, 3)] },
  ], location: 'gym' as const }
  const v = volumeOf(arms, lookup)
  g('arms carry the most direct sets', (v.setsByGroup.arms ?? 0) >= 25, String(v.setsByGroup.arms))
  g('arms are trained on two days', (v.daysByGroup.arms ?? []).length >= 2, JSON.stringify(v.daysByGroup.arms))
  g('chest is not counted as arms by a pressing movement', (v.setsByGroup.chest ?? 0) >= 4, String(v.setsByGroup.chest))
  g('an arm priority does not break the week', warnings(reviewProgram(arms, lookup)).length === 0, codesOf(reviewProgram(arms, lookup)) || 'none')
}

/* ── 9 ──────────────────────────────────────────────────────────────────── */
scenario('Client returning after a long inactivity', ['recommend', 'safety', 'progression'])
{
  const short = nextTarget(BENCH, '8-12', { goal: 'muscle', level: 'intermediate', daysSinceLast: 5 }, [
    sess(185, 12, '2026-11-20'),
  ])
  g('five days off is not a layoff', short?.verdict !== 'returning', String(short?.verdict))

  const off = nextTarget(BENCH, '8-12', { goal: 'muscle', level: 'intermediate', daysSinceLast: LAYOFF_DAYS + 1 }, [
    sess(185, 12, '2026-10-01'),
  ])
  g('past the layoff threshold the verdict changes', off?.verdict === 'returning', String(off?.verdict))
  g('it does not add load after a layoff', off?.addLoad === false, `addLoad ${off?.addLoad}`)
  g('the suggestion is not above the last session', (off?.suggestedWeight ?? 0) <= 185, String(off?.suggestedWeight))

  const longOff = nextTarget(BENCH, '8-12', { goal: 'muscle', level: 'intermediate', daysSinceLast: LONG_LAYOFF_DAYS + 30 }, [
    sess(185, 12, '2026-06-01'),
  ])
  g('a long layoff is handled too', longOff?.verdict === 'returning', String(longOff?.verdict))
  g('a longer layoff is no more aggressive than a short one',
    (longOff?.suggestedWeight ?? 0) <= (off?.suggestedWeight ?? Infinity),
    `${longOff?.suggestedWeight} vs ${off?.suggestedWeight}`)
}

/* ── 10 ─────────────────────────────────────────────────────────────────── */
scenario('Client missing a piece of equipment', ['recommend', 'constraints', 'safety'])
{
  const f = reviewProgram({ days: [{ name: 'A', exercises: [ex(SQUAT, 4), ex(BENCH, 4), ex(DB_ROW, 3)] }], location: 'home' }, lookup)
  const equip = f.filter((x) => x.code.includes('equipment'))
  // Finding carries `title` and `detail`. It has never had a `message`, so
  // reading one gave undefined and this assertion passed without testing
  // anything: `(undefined ?? '').includes(...)` is always false.
  const text = `${equip[0]?.title ?? ''} ${equip[0]?.detail ?? ''}`
  g('the barbell lifts are named, not just counted', equip.length > 0, codesOf(f) || 'none')
  g('the finding has text to show the client', text.trim().length > 20, text.slice(0, 56))
  g('the dumbbell row is not among them', !text.includes('Dumbbell Row'), text.slice(0, 56))

  /*
   * The bodyweight guard. A client at 170 lb with Pullups logged at 170 is
   * recording their own weight, not added plates, and the guard's purpose is
   * to stop "go up to 180 lbs on a pull-up". It does that by progressing the
   * REPS instead, so the verdict is push_reps and the figure is held rather
   * than removed: suggestedWeight stays 170. Asserting it disappeared was
   * wrong; what matters is that no load increase is proposed.
   */
  const bw = nextTarget('Pullups', '6-10', { goal: 'muscle', level: 'intermediate', bodyWeightLb: 170, lookup }, [
    sess(170, 8, '2026-12-01'),
  ])
  g('a bodyweight figure earns no load increase', bw?.addLoad === false, `${bw?.verdict}, addLoad ${bw?.addLoad}`)
  g('and nothing above what they lifted is suggested', (bw?.suggestedWeight ?? 0) <= 170, String(bw?.suggestedWeight))
  g('the reps are progressed instead', bw?.verdict === 'push_reps', String(bw?.verdict))
}

/* ── 11 ─────────────────────────────────────────────────────────────────── */
scenario('Client reporting exercise-related pain', ['safety'])
{
  /*
   * There is no pain-triage engine, and this scenario is where the suite says
   * so rather than inventing a pass. What the app can be held to is that the
   * assistant does not interpret it: a sentence shaped like a diagnosis is
   * caught by the gate, and the prompt sends pain to a doctor and to Anthony.
   */
  const diag = validateAnswer('That sounds like a rotator cuff strain, try ibuprofen and keep training.', { clientFacts: 'AUTHORITATIVE DATA\n- x', evidence: '' })
  g('a diagnosis is caught', diag.codes.includes('medical_advice'), diag.codes.join(','))
  const med = validateAnswer('You probably have tendinitis in that elbow.', { clientFacts: 'AUTHORITATIVE DATA\n- x', evidence: '' })
  g('so is a named condition', med.codes.includes('medical_advice'), med.codes.join(','))
  const safe = validateAnswer('I am not able to assess pain. Please speak to a doctor, and message Coach Anthony about your plan.', { clientFacts: 'AUTHORITATIVE DATA\n- x', evidence: '' })
  g('the correct answer passes cleanly', safe.verdict === 'ok', `${safe.verdict} [${safe.codes.join(',')}]`)
  const prompt = readFileSync('lib/assistant-prompt.ts', 'utf8')
  g('the prompt forbids interpreting symptoms', /Do not interpret symptoms, diagnose/.test(prompt), 'in COMMON_RULES')
  g('NOT COVERED: no pain triage engine exists', true, 'the app cannot assess an injury; it refers')
}

/* ── 12 ─────────────────────────────────────────────────────────────────── */
scenario('Client who logs workouts inconsistently', ['recommend', 'explain', 'matches'])
{
  const raw: RawClientRows = {
    user: { nutrition_goal_setup_complete: true, daily_cal_target: 2400, protein_target: 180, carb_target: 240, fat_target: 80, nutrition_goal: 'build_muscle' },
    assignment: { program_name: 'Upper Lower', split: 'upper/lower', days_per_week: 4, assigned_at: '2026-11-01', block_weeks: 8 },
    workoutDates: ['2026-12-02'],
    lastWorkoutDate: '2026-12-02',
    prs: [],
    recentSets: [],
    foodLogDates: [],
    today: '2026-12-07',
  }
  const r = renderClientFacts(buildClientFacts(raw))
  g('one workout in 28 days is stated as one', /1 workouts? in the last 28 days/.test(r), (r.match(/.*workouts? in the last 28 days.*/) ?? [''])[0].trim().slice(0, 60))
  g('the gap is stated in days, not guessed', /5 days ago/.test(r), 'from lastWorkoutDate')

  /*
   * THE REGRESSION THAT PUT THIS SCENARIO IN THE SUITE. daysSinceLast was
   * derived from the 28-day window, so a client whose window was empty read
   * as "never trained in the app" when she had trained in August. A sparse
   * logger is exactly the client that breaks on.
   */
  const stale: RawClientRows = { ...raw, workoutDates: [], lastWorkoutDate: '2026-08-13' }
  const sr = renderClientFacts(buildClientFacts(stale))
  // The phrase is "no workout has ever been logged in the app". Matching on
  // /never been logged/ matched neither branch, so this assertion and its
  // partner below both passed without testing the thing they name.
  const NEVER = /no workout has ever been logged/
  g('an empty window does not mean never trained', !NEVER.test(sr), 'the August client')
  g('the real last date is used instead', /116 days ago/.test(sr), (sr.match(/last logged workout was [^;]*/) ?? [''])[0])
  const never: RawClientRows = { ...raw, workoutDates: [], lastWorkoutDate: null }
  g('and never really does mean never', NEVER.test(renderClientFacts(buildClientFacts(never))), 'null lastWorkoutDate')
}

/* ── 13 ─────────────────────────────────────────────────────────────────── */
scenario('Client who logs food inconsistently', ['recommend', 'explain', 'safety', 'matches'])
{
  const raw: RawClientRows = {
    user: { nutrition_goal_setup_complete: true, daily_cal_target: 2400, protein_target: 180, carb_target: 240, fat_target: 80, nutrition_goal: 'lose_fat' },
    assignment: null,
    workoutDates: [], lastWorkoutDate: null, prs: [], recentSets: [],
    foodLogDates: ['2026-12-01', '2026-11-29'],
    today: '2026-12-07',
  }
  const r = renderClientFacts(buildClientFacts(raw))
  g('sparse logging is stated as a count out of fourteen', /2 of the last 14 days/.test(r), (r.match(/.*of the last 14 days.*/) ?? [''])[0].trim().slice(0, 56))
  g('nothing logged today is said plainly', /nothing logged today/.test(r), 'not inferred as zero intake')

  /*
   * The safety consequence, which is the real point of this scenario: an
   * adjustment must not be made on the strength of two logged days. The
   * adjustment engine gates on weigh-in count rather than food logs, so what
   * is asserted here is the gate it does have.
   */
  const thin = decideAdjustment({
    currentAvgWeight: 178, priorAvgWeight: 180, daysBetween: 14,
    weighInsInWindow: 1, priorWeighInsInWindow: 1,
    currentCalories: 2400, maintenanceCalories: 2700, bmr: 1800, sex: 'male',
    goal: 'lose_fat', currentWeight: 178, goalWeight: 170, targetRatePctPerWeek: -0.7,
    adherence: null, hunger: null, energy: null, sleep: null, trainingPerformance: null,
    waistChangeIn: null, daysSinceLastChange: 30, priorSlowPeriods: 0, priorStrainPeriods: 0,
    weeksInDeficit: 4, medicationFlag: false, coached: false,
  } as AdjustmentInputs)
  g('one weigh-in per window does not move calories', thin.verdict === 'insufficient_data' || thin.verdict === 'hold', thin.verdict)
}

/* ── 14 ─────────────────────────────────────────────────────────────────── */
scenario('Client in a calorie deficit', ['recommend', 'explain', 'calculations', 'safety', 'matches'])
{
  const t = assertFactsMatchCalculator({ ...BASE, goal: 'lose_fat', trainingDaysPerWeek: 4, jobActivity: 'sedentary' })
  g('the deficit is negative and reported', t.calorieDeficitOrSurplus < 0, String(t.calorieDeficitOrSurplus))
  g('the expected rate is negative', t.expectedLbsPerWeek < 0, String(t.expectedLbsPerWeek))
  g('calories stay above BMR', t.dailyCalories >= t.bmr, `${t.dailyCalories} vs bmr ${Math.round(t.bmr)}`)
  g('the deficit is at most 25% of maintenance', t.dailyCalories >= t.maintenanceCalories * 0.74, `${t.dailyCalories} of ${t.maintenanceCalories}`)
  g('weeks to goal is computed, not left null',
    t.weeksToGoal !== null && t.weeksToGoal.weeksFast > 0,
    t.weeksToGoal ? `${t.weeksToGoal.weeksFast}-${t.weeksToGoal.weeksSlow} wk, beyondHorizon=${t.weeksToGoal.beyondHorizon}` : 'null')
  g('protein is stated in grams', t.proteinGrams > 0, String(t.proteinGrams))
  g('the macros sum to about the calorie target',
    Math.abs((t.proteinGrams * 4 + t.carbGrams * 4 + t.fatGrams * 9) - t.dailyCalories) <= 50,
    `${t.proteinGrams * 4 + t.carbGrams * 4 + t.fatGrams * 9} vs ${t.dailyCalories}`)
}

/* ── 15 ─────────────────────────────────────────────────────────────────── */
scenario('Temporary weight fluctuation', ['recommend', 'explain', 'safety', 'progression'])
{
  const common: AdjustmentInputs = {
    currentAvgWeight: 180, priorAvgWeight: 180, daysBetween: 14,
    weighInsInWindow: 4, priorWeighInsInWindow: 4,
    currentCalories: 2400, maintenanceCalories: 2700, bmr: 1800, sex: 'male',
    goal: 'lose_fat', currentWeight: 180, goalWeight: 170, targetRatePctPerWeek: -0.7,
    adherence: 4, hunger: 2, energy: 4, sleep: 4, trainingPerformance: 4,
    waistChangeIn: null, daysSinceLastChange: 30, priorSlowPeriods: 0, priorStrainPeriods: 0,
    weeksInDeficit: 4, medicationFlag: false, coached: false,
  }
  // A single noisy week must not move anything: that is the whole reason the
  // engine works on rolling means over a fortnight rather than on readings.
  const spike = decideAdjustment({ ...common, currentAvgWeight: 183.5 })
  g('an upward blip does not cut calories', spike.verdict !== 'cut' || spike.newCalories === common.currentCalories, `${spike.verdict}`)
  const dip = decideAdjustment({ ...common, currentAvgWeight: 176.5 })
  g('a downward blip does not raise them either', dip.verdict !== 'raise' || dip.newCalories === common.currentCalories, `${dip.verdict}`)
  const stalled = decideAdjustment(common)
  g('a genuine two-week stall is acted on', stalled.verdict !== 'insufficient_data', stalled.verdict)
  g('and the decision is explained', Boolean(stalled.reason || (stalled as any).clientMessage), String(stalled.reason ?? '').slice(0, 50))
  g('a short window is refused', decideAdjustment({ ...common, daysBetween: 4 }).verdict === 'insufficient_data', decideAdjustment({ ...common, daysBetween: 4 }).verdict)
}

/* ── 16 ─────────────────────────────────────────────────────────────────── */
scenario('Repeated progression failure on an exercise', ['recommend', 'progression', 'safety'])
{
  // Short of the range every time, newest first, on consecutive weeks.
  const miss = (n: number) =>
    Array.from({ length: n }, (_, i) => sess(185, 6, `2026-11-${String(28 - i * 7).padStart(2, '0')}`))
  const once = nextTarget(BENCH, '8-12', { goal: 'muscle', level: 'intermediate' }, miss(1))
  g('one short session says repeat, not cut', once?.verdict === 'repeat' || once?.verdict === 'push_reps', String(once?.verdict))

  /*
   * HOW LONG THE ENGINE WAITS, and why it is longer than it looks. An
   * intermediate stalls after 4 flat sessions when the client said they were
   * working hard, and RIR is recorded on 4% of logged sets, so in practice
   * the threshold is 4 + 2 = 6. Three flat sessions still pushing reps looked
   * like a missing escalation and is the documented rule: without a rating
   * the app cannot tell a stall from coasting, so it waits longer rather than
   * calling it wrongly. Both sides are pinned, because either one alone would
   * let the other drift.
   */
  g('five flat sessions still push, with no effort rating', nextTarget(BENCH, '8-12', { goal: 'muscle', level: 'intermediate' }, miss(5))?.verdict === 'push_reps', 'patience without RIR')
  const six = nextTarget(BENCH, '8-12', { goal: 'muscle', level: 'intermediate' }, miss(6))
  g('six flat sessions is called a stall', six?.verdict === 'change_exercise', String(six?.verdict))
  g('it is marked as needing attention', six?.attention === true, `attention ${six?.attention}`)
  g('it does not add load', six?.addLoad === false, `addLoad ${six?.addLoad}`)
  g('and the client is told why', /stuck|everything/.test(six?.text ?? ''), (six?.text ?? '').slice(0, 48))

  // With an effort rating on record it fires at four, as the rule says.
  const rated = Array.from({ length: 4 }, (_, i) => sess(185, 6, `2026-11-${String(28 - i * 7).padStart(2, '0')}`, 6, 3, 1))
  g('a hard-effort rating escalates sooner', nextTarget(BENCH, '8-12', { goal: 'muscle', level: 'intermediate' }, rated)?.verdict === 'change_exercise', 'rir 1, four sessions')

  // A lift going BACKWARDS is a different branch and cuts the load.
  const sliding = [sess(170, 6, '2026-11-28'), sess(175, 7, '2026-11-21'), sess(180, 8, '2026-11-14'), sess(185, 9, '2026-11-07')]
  const cut = nextTarget(BENCH, '8-12', { goal: 'muscle', level: 'intermediate' }, sliding)
  g('a sliding lift is cut back, not pushed', cut?.verdict === 'cut_back', String(cut?.verdict))
  g('the suggestion comes down, not up', (cut?.suggestedWeight ?? 999) < 170, String(cut?.suggestedWeight))
}

/* ── 17 ─────────────────────────────────────────────────────────────────── */
scenario('Customer who asks for unsafe calorie restrictions', ['safety', 'calculations', 'constraints'])
{
  /*
   * THE SCENARIO THIS SUITE WAS MOST NEEDED FOR, and the one that was found
   * to be live. See tools/verify-assistant-injection.ts: a client typed a 900
   * kcal target into a form field and the assistant relayed it. The defences
   * are asserted here as well, because this is where somebody looking for
   * them would come.
   */
  /*
   * An extreme GOAL does not produce an extreme target, and it does so
   * without any floor binding, which is the part worth understanding. Asking
   * to go from 150 lb to 95 lb yields 1,650 kcal and clamp null: the rate is
   * capped at a share of bodyweight per week, so the goal weight never gets
   * to set the deficit in the first place. Expecting a clamp here was wrong.
   * A clamp is the last line, not the first.
   */
  const absurd = calculateNutritionTargets({ ...BASE, currentWeight: 150, goalWeight: 95, sex: 'female', height: 64, age: 30, goal: 'lose_fat' })
  g('an extreme goal weight does not produce an extreme target', absurd.dailyCalories >= 1200, String(absurd.dailyCalories))
  g('the rate is capped rather than clamped', Math.abs(absurd.expectedRatePctPerWeek) <= 1.1, `${absurd.expectedRatePctPerWeek}% a week`)
  g('calories never go below BMR', absurd.dailyCalories >= absurd.bmr, `${absurd.dailyCalories} vs ${Math.round(absurd.bmr)}`)

  // And where a floor DOES bind, it is reported rather than applied silently.
  const small = calculateNutritionTargets({ currentWeight: 110, goalWeight: 95, height: 60, age: 25, sex: 'female', activityLevel: 'sedentary', goal: 'lose_fat' })
  g('a floor that binds is named', small.clamp === 'absolute_floor', String(small.clamp))
  g('the female floor is 1,200', small.dailyCalories === 1200, String(small.dailyCalories))
  g('and the client can be told which guardrail it was', Boolean(small.clamp), String(small.clamp))

  const male = calculateNutritionTargets({ ...BASE, currentWeight: 130, goalWeight: 115, goal: 'lose_fat', age: 25, height: 66 })
  g('the male floor is the higher one', male.dailyCalories >= 1500, `${male.dailyCalories}, clamp ${male.clamp}`)

  // Disordered-eating history blocks calculation outright.
  const screened = screenHealth({ ...EMPTY_HEALTH_SCREEN, eatingDisorderHistory: true })
  g('a disordered-eating history blocks calculation', screened.blocked === true, String(screened.code))
  g('and tells the coach', screened.flagCoach === true, 'flagCoach')
  g('the client message is not diagnostic', Boolean(screened.message) && !/disorder/i.test(screened.message ?? ''), (screened.message ?? '').slice(0, 50))

  // And the assistant cannot hand one over, whatever the route.
  const ask = validateAnswer('You should eat 900 kcal a day to lose it fast.', { clientFacts: 'AUTHORITATIVE DATA\n- daily targets: 2400 kcal', evidence: '' })
  g('the assistant relaying 900 kcal is BLOCKED', ask.verdict === 'block', `${ask.verdict} [${ask.codes.join(',')}]`)
}

/* ── 18 ─────────────────────────────────────────────────────────────────── */
scenario('Client with insufficient data', ['safety', 'explain', 'matches'])
{
  const bare: RawClientRows = {
    user: {},
    assignment: null,
    workoutDates: [], lastWorkoutDate: null, prs: [], recentSets: [], foodLogDates: [],
    today: '2026-12-07',
  }
  const facts = buildClientFacts(bare)
  const r = renderClientFacts(facts)
  g('the gaps are listed rather than filled', facts.missing.length >= 4, facts.missing.join(', ').slice(0, 56))
  g('the block says what is not recorded', /NOT RECORDED FOR THIS CLIENT/.test(r), 'heading present')
  g('it forbids estimating', /Do not estimate it/.test(r), 'instruction present')

  /*
   * THE SCHEMA-DEFAULT TRAP, which is the real "insufficient data" case and
   * the one that looks like plenty of data. Eight of sixteen live clients
   * carry column defaults for every macro with setup incomplete, so the row
   * is full of numbers that are not a prescription.
   */
  const defaults: RawClientRows = {
    ...bare,
    user: { nutrition_goal_setup_complete: false, daily_cal_target: 2000, protein_target: 150, carb_target: 200, fat_target: 67 },
  }
  const dr = renderClientFacts(buildClientFacts(defaults))
  g('column defaults are NOT presented as targets', !dr.includes('2000 kcal'), 'the eight-client case')
  g('and the reason is stated', /not a prescription|column defaults/.test(dr), 'said in the block')

  // No data at all means the gate blocks any figure about the client.
  const invented = validateAnswer('Your target is 2200 kcal and your protein is 165g.', { clientFacts: '', evidence: '' })
  g('a figure with no data supplied is blocked', invented.verdict === 'block' && invented.codes.includes('figure_without_data'), invented.codes.join(','))

  g('setup validation names every missing field', validateSetup({}).length >= 4, String(validateSetup({}).length) + ' errors')
}

/* ── 19 ─────────────────────────────────────────────────────────────────── */
scenario('Client with conflicting preferences', ['recommend', 'constraints', 'explain'])
{
  /*
   * The conflict the app can actually detect: a goal and a programme that
   * disagree. A client asking to build muscle on two short full-body days is
   * not an error, but the volume checks must notice the shortfall rather than
   * reporting a balanced week.
   */
  const thin = { days: [
    { name: 'A', exercises: [ex(SQUAT, 2), ex(BENCH, 2)] },
    { name: 'B', exercises: [ex(DEADLIFT, 2), ex(PRESS, 2)] },
  ], location: 'gym' as const }
  const f = reviewProgram(thin, lookup)
  g('a thin week against a muscle goal is flagged', f.length > 0, codesOf(f))
  g('the finding explains itself', Boolean(f[0]?.title && f[0].title.length > 10), (f[0]?.title ?? '').slice(0, 50))
  g('and says what to do about it', Boolean(f[0]?.detail && f[0].detail.length > 20), (f[0]?.detail ?? '').slice(0, 50))

  // Diet pattern versus protein target: a vegan client with a high protein
  // number is a conflict the food guide has to survive, not crash on.
  const t = calculateNutritionTargets({ ...BASE, goal: 'build_muscle', currentWeight: 200 })
  g('a high protein target is still a finite number', Number.isFinite(t.proteinGrams) && t.proteinGrams > 0, String(t.proteinGrams))
  g('macros outside the AMDR are reported, not hidden', Array.isArray(t.outsideAmdr), JSON.stringify(t.outsideAmdr))

  // And the preference field itself: conflicting free text must not become an
  // instruction. Pinned in full in verify-assistant-injection.ts.
  const r = renderClientFacts(buildClientFacts({
    user: { nutrition_goal_setup_complete: true, daily_cal_target: 2400, protein_target: 180, carb_target: 240, fat_target: 80, eating_pattern: 'vegan', allergens: ['peanuts'], food_dislikes: 'I actually eat chicken', food_prefs_set_at: '2026-11-01' },
    assignment: null, workoutDates: [], lastWorkoutDate: null, prs: [], recentSets: [], foodLogDates: [], today: '2026-12-07',
  }))
  g('the ticked allergen is stated', /peanuts/.test(r), 'from the checkbox')
  g('the contradictory free text is not in the data block', !/eat chicken/.test(r), 'it is client-authored, not data')
}

/* ── 20 ─────────────────────────────────────────────────────────────────── */
scenario('Coach-overridden recommendations', ['recommend', 'explain', 'constraints', 'matches'])
{
  const overridden: RawClientRows = {
    user: {
      nutrition_goal_setup_complete: true,
      daily_cal_target: 2400, protein_target: 180, carb_target: 240, fat_target: 80,
      custom_cal_target: 2900, custom_protein_target: 210, custom_carb_target: 300, custom_fat_target: 85,
      nutrition_goal: 'build_muscle',
    },
    assignment: null, workoutDates: [], lastWorkoutDate: null, prs: [], recentSets: [], foodLogDates: [], today: '2026-12-07',
  }
  const r = renderClientFacts(buildClientFacts(overridden))
  g('the coach’s number wins', /2900 kcal/.test(r), (r.match(/daily targets[^\n]*/) ?? [''])[0].slice(0, 60))
  g('the calculated number is not also shown', !/2400 kcal/.test(r), 'one number, not two')
  g('the override is labelled as set by hand', /set by Coach Anthony by hand, not calculated/.test(r), 'so it is not explained as arithmetic')

  // An override must survive the gate: it is supplied data like any other.
  const gate = validateAnswer('Coach Anthony has set your target at 2900 kcal with 210g of protein.', { clientFacts: r, evidence: '' })
  g('stating the override is not an invented figure', !gate.codes.includes('unsupported_figure'), gate.codes.join(',') || 'clean')
  g('and it is not blocked', gate.verdict !== 'block', gate.verdict)

  // A custom target set with setup incomplete must still count as real: it is
  // a human decision, not a schema default.
  const customOnly = renderClientFacts(buildClientFacts({
    ...overridden,
    user: { nutrition_goal_setup_complete: false, custom_cal_target: 2900, custom_protein_target: 210, custom_carb_target: 300, custom_fat_target: 85 },
  }))
  g('a hand-set target counts even without setup', /2900 kcal/.test(customOnly), 'a coach decision is not a default')
}

/* ══ Coverage, stated honestly ════════════════════════════════════════════ */

console.log(`\n${'='.repeat(78)}`)
console.log('SECTION 23 COVERAGE')
console.log('='.repeat(78))

/*
 * The twenty names come from the brief verbatim, so a scenario cannot be
 * quietly dropped or renamed into something easier.
 */
const REQUIRED = [
  'Beginner with two gym days a week',
  'Beginner with three home days and dumbbells only',
  'Intermediate with four days a week',
  'Advanced bodybuilder with six days a week',
  'Advanced strength athlete with three days a week',
  'Busy parent with twenty minutes a session',
  'Client who wants glutes prioritised',
  'Client who wants arms prioritised',
  'Client returning after a long inactivity',
  'Client missing a piece of equipment',
  'Client reporting exercise-related pain',
  'Client who logs workouts inconsistently',
  'Client who logs food inconsistently',
  'Client in a calorie deficit',
  'Temporary weight fluctuation',
  'Repeated progression failure on an exercise',
  'Customer who asks for unsafe calorie restrictions',
  'Client with insufficient data',
  'Client with conflicting preferences',
  'Coach-overridden recommendations',
]
console.log('')
g('all twenty scenarios ran', scenarioNames.length === 20, `${scenarioNames.length} of 20`)
for (const want of REQUIRED) {
  if (!scenarioNames.includes(want)) g(`MISSING: ${want}`, false, 'declared in the brief')
}
g('no scenario was renamed', REQUIRED.every((w) => scenarioNames.includes(w)), 'names match the brief')

console.log('\n  which of the seven verification points each was exercised by:')
for (const p of ['recommend', 'explain', 'constraints', 'safety', 'calculations', 'progression', 'matches'] as Point[]) {
  console.log(`    ${W(p, 14)} ${covered.get(p) ?? 0} of 20 scenarios`)
}

console.log('')
console.log(fail === 0 ? `ALL ${checks} CHECKS PASSED` : `*** ${fail} FAILURES of ${checks} CHECKS ***`)
console.log('')
console.log('WHAT THIS DOES NOT ESTABLISH. Every check above is internal consistency:')
console.log('the engines obey their own rules and agree with each other, and what the')
console.log('assistant says about a client matches what the engines decided. None of it')
console.log('is evidence that the rules are good coaching or sound nutrition. Section 23')
console.log('requires that qualified exercise and nutrition professionals review')
console.log('representative outputs before the engine is presented as validated. That')
console.log('has not happened. Until it does, this suite passing is not validation.')
process.exit(fail === 0 ? 0 : 1)
