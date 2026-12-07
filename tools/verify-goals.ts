/**
 * Checks for lib/goals.ts, the bridge between the training and nutrition goal
 * vocabularies.
 *
 * The audit found three goal vocabularies in this codebase and no translation
 * between any of them, which is why nothing on the training side could use a
 * client's recorded goal. This file is that translation, so the checks are
 * about the one way it could do damage: manufacturing a goal where the data
 * does not carry one.
 *
 * `maintain` must map to null. The temptation is to pick the nearest training
 * goal so every client gets a specific answer, and that invents confidence.
 * Null means "we do not know", and callers fall back to their own safe
 * default -- which for targetRirFor is the 2 every client got before any of
 * this existed.
 */
import {
  trainingGoalFromNutrition,
  nutritionGoalFromTraining,
  isTrainingGoal,
  isNutritionGoal,
} from '../lib/goals.ts'
import { targetRirFor } from '../lib/rep-ranges.ts'
import type { FitnessGoal } from '../lib/nutrition-goals.ts'
import type { ProgressionGoal } from '../lib/progression.ts'

const W = (s: any, n: number) => String(s).padEnd(n)
let fail = 0
const eq = (label: string, got: any, want: any, hint = '') => {
  const ok = got === want
  if (!ok) fail++
  console.log(W(ok ? '  ok' : '  FAIL', 7), W(label, 50), W(got, 20), ok ? '' : `expected ${want}. ${hint}`)
}
const ok_ = (label: string, cond: boolean, detail: string) => {
  if (!cond) fail++
  console.log(W(cond ? '  ok' : '  FAIL', 7), W(label, 50), detail)
}

const NUTRITION: FitnessGoal[] = ['lose_fat', 'build_muscle', 'body_recomposition', 'maintain']
const TRAINING: ProgressionGoal[] = ['muscle', 'strength', 'lean_out']

console.log('NUTRITION GOAL READ AS A TRAINING GOAL\n')
eq('lose_fat', trainingGoalFromNutrition('lose_fat'), 'lean_out')
eq('build_muscle', trainingGoalFromNutrition('build_muscle'), 'muscle')
eq('body_recomposition', trainingGoalFromNutrition('body_recomposition'), 'muscle')
eq('maintain carries no training intent', trainingGoalFromNutrition('maintain'), null,
  'forcing it into one of the three would invent a goal the client never stated')
eq('null in, null out', trainingGoalFromNutrition(null), null)
eq('undefined in, null out', trainingGoalFromNutrition(undefined), null)

ok_('every nutrition goal has a defined answer',
  NUTRITION.every((g) => trainingGoalFromNutrition(g) !== undefined),
  `${NUTRITION.length} checked`)
ok_('and every non-null answer is a real training goal',
  NUTRITION.map((g) => trainingGoalFromNutrition(g)).filter((x) => x !== null).every((x) => isTrainingGoal(x)),
  'nothing maps to a string the progression engine cannot read')

console.log('\nTHE OTHER DIRECTION\n')
eq('lean_out', nutritionGoalFromTraining('lean_out'), 'lose_fat')
eq('muscle', nutritionGoalFromTraining('muscle'), 'build_muscle')
eq('strength is neutral, not a surplus', nutritionGoalFromTraining('strength'), 'body_recomposition',
  'guessing build_muscle would put a strength client in a surplus they did not ask for')
eq('null in, null out', nutritionGoalFromTraining(null), null)
ok_('every answer is a real nutrition goal',
  TRAINING.map((g) => nutritionGoalFromTraining(g)).every((x) => isNutritionGoal(x)),
  `${TRAINING.length} checked`)

console.log('\nWHERE IT LEAKS, AND THAT IT IS NOT HIDDEN\n')
// strength is unreachable from the nutrition side. That is a property of the
// vocabularies, not a bug, and it must stay visible: a strength client whose
// goal is read through nutrition data will not look like one.
ok_('no nutrition goal maps to strength',
  !NUTRITION.some((g) => trainingGoalFromNutrition(g) === 'strength'),
  'the nutrition flow has no way to say "I train for strength"')
// Round-tripping is not identity, and should not pretend to be.
const roundTrip = NUTRITION.map((g) => ({ from: g, back: nutritionGoalFromTraining(trainingGoalFromNutrition(g)) }))
for (const r of roundTrip) {
  const same = r.from === r.back
  console.log(W('       ' + r.from, 50) + W(String(r.back), 20) + (same ? 'round-trips' : 'does NOT round-trip'))
}
ok_('body_recomposition does not round-trip, as expected',
  nutritionGoalFromTraining(trainingGoalFromNutrition('body_recomposition')) === 'build_muscle',
  'it maps to muscle, which maps back to build_muscle -- lossy by design, recorded in the file')

console.log('\nGUARDS AGAINST DATABASE STRINGS\n')
ok_('a stray value is not a nutrition goal', !isNutritionGoal('lose fat'), 'space instead of underscore')
ok_('nor is a training goal', !isNutritionGoal('muscle'), 'wrong vocabulary entirely')
ok_('nor null', !isNutritionGoal(null), '')
ok_('a real one passes', isNutritionGoal('body_recomposition'), '')
ok_('a stray value is not a training goal', !isTrainingGoal('lose_fat'), 'wrong vocabulary')
ok_('a real one passes', isTrainingGoal('lean_out'), '')

console.log('\nWHAT A CLIENT ACTUALLY GETS\n')
// The end of the wire: a recorded nutrition goal becomes an effort target.
// Measured against production on 3 Dec 2026: of 18 clients, 4 are lose_fat,
// 2 build_muscle, 1 maintain and 11 have none recorded.
const rirFor = (g: FitnessGoal | null) => targetRirFor(trainingGoalFromNutrition(g))
eq('a fat-loss client', rirFor('lose_fat'), 3)
eq('a muscle-gain client', rirFor('build_muscle'), 1)
eq('a recomp client', rirFor('body_recomposition'), 1)
eq('a maintenance client falls back', rirFor('maintain'), 2)
eq('the eleven with no goal fall back', rirFor(null), 2)
ok_('the fallback is what everyone got before the wiring',
  rirFor(null) === 2 && rirFor('maintain') === 2,
  'so this can only make the number more specific, never less')
ok_('and a goal-specific answer differs from the fallback',
  rirFor('lose_fat') !== 2 && rirFor('build_muscle') !== 2,
  'otherwise the wiring would have achieved nothing')

console.log('\n' + (fail === 0 ? 'ALL GOAL BRIDGE CHECKS PASSED' : `*** ${fail} FAILURES ***`))
// The sweep that runs these suites decides pass or fail from the exit code,
// so a suite that counts a failure and then exits 0 is a suite whose failures
// nobody sees. This file had no exit at all.
process.exit(fail === 0 ? 0 : 1)
