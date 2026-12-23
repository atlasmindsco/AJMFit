/**
 * A slipped digit must never become a personal record.
 *
 * MEASURED IN PRODUCTION, 23 December 2026. `exercise_prs` held a Barbell
 * Bench Press at 1006 lb x 6. It was the heaviest record in the entire app --
 * above a 400 lb leg press, and above the raw world record. Somebody typed an
 * extra digit into 100 or 106, and the app accepted it, celebrated it in gold,
 * and made it that client's permanent bar to beat.
 *
 * `MAX_CREDIBLE_REPS` already existed, added after a "125 lb x 125 reps" bench
 * press reached production the same way. The weight side had no equivalent, so
 * exactly the same class of typo walked straight through.
 *
 * These checks hold one property: A RECORD MUST BE BELIEVABLE. They do not
 * judge whether a SET is believable -- the set is the client's training
 * history and is always saved. Only the record is withheld.
 *
 * The hard part is not rejecting nonsense, it is not rejecting real progress.
 * A beginner going from the empty bar to 135 has tripled their best, and that
 * is genuine. A slipped digit is different in kind: it adds hundreds of
 * pounds. So the rule needs BOTH a ratio and an absolute gain, and the cases
 * below pin that distinction down in both directions.
 */

import { implausibleLift, judgeSet } from '@/lib/records'
import { readFileSync } from 'node:fs'

let failed = 0
const ok = (cond: boolean, label: string, extra = '') => {
  console.log(`  ${cond ? '✓' : '✖'} ${label}${cond || !extra ? '' : `  — ${extra}`}`)
  if (!cond) failed++
}

const codeOnly = (s: string) =>
  s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')

console.log('\nPersonal records must be believable\n')

/* What must be rejected. */
const REJECT: [string, number, number | null][] = [
  ['the production bug: 1006 lb bench after a 225 best', 1006, 225],
  ['a slipped zero: 100 becomes 1000', 1000, 100],
  ['beyond any human lift, with no history', 2500, null],
]
for (const [label, weight, best] of REJECT) {
  ok(implausibleLift(weight, best) !== null, `rejected — ${label}`)
}

/* What must still be allowed. These matter more than the rejections: a rule
   that refuses real progress is worse than no rule, because the client is
   told their genuine lift does not count. */
const ALLOW: [string, number, number | null][] = [
  ['a beginner going from the empty bar to 135', 135, 45],
  ['a thin baseline of 60 followed by 200', 200, 60],
  ['an ordinary ten-pound PR', 235, 225],
  ['a real leg press climbing 270 to 400', 400, 270],
  ['a strong leg press climbing 400 to 700', 700, 400],
  ['the first time anybody meets a movement', 135, null],
]
for (const [label, weight, best] of ALLOW) {
  const why = implausibleLift(weight, best)
  ok(why === null, `allowed — ${label}`, why ?? '')
}

/* The gate is actually wired into the two places that matter. */
ok(
  judgeSet({ weight: 1006, reps: 6 }, { weight: 225, reps: 5 }) === null,
  'judgeSet refuses to celebrate the implausible lift',
)
ok(
  judgeSet({ weight: 235, reps: 5 }, { weight: 225, reps: 5 })?.kind === 'weight',
  'judgeSet still celebrates a genuine record',
)

const workout = codeOnly(readFileSync('lib/workout.ts', 'utf8'))
ok(
  /implausibleLift\(/.test(workout),
  'upsertPR enforces the rule at the database write, not only in the UI',
)
ok(
  /const why = implausibleLift\([\s\S]{0,120}?if \(why\) \{/.test(workout),
  'upsertPR returns without writing when the lift is implausible',
)

/* Anti-vacuous: if the rule stops rejecting everything, the ALLOW checks
   above would all pass while the feature did nothing. */
ok(
  implausibleLift(99999, 100) !== null,
  'the rule still rejects something (not vacuously permissive)',
)
/* And the converse: a rule that rejects everything would pass the REJECT
   checks while breaking every real PR. */
ok(
  implausibleLift(226, 225) === null,
  'the rule still allows something (not vacuously strict)',
)

/* The reps ceiling that was already here must not be lost. */
ok(
  judgeSet({ weight: 100, reps: 125 }, { weight: 90, reps: 10 }) === null,
  'the existing rep ceiling still rejects 125 reps',
)

console.log(failed === 0 ? `\nAll 16 checks passed.\n` : `\n${failed} CHECKS FAILED\n`)
process.exit(failed === 0 ? 0 : 1)
