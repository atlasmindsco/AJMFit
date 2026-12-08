/**
 * Checks for lib/exercise-mechanics.ts.
 *
 * Eighteen corrections to vendored exercise data, each a judgement call by one
 * stated definition: compound means more than one joint moves under load. The
 * risks are specific, so the checks are too.
 *
 * DRIFT. The corrections record what the library said at the time (`was`). If
 * upstream is ever re-pulled and has fixed a label, that correction is now
 * redundant and asserting against a stale `was` is how a knowledge base rots.
 * Every one is checked against the live data.
 *
 * COVERAGE. tools/verify-exercise-db.ts flags 27 lifts whose label disagrees
 * with the movement in their name. All 27 must be accounted for here, either
 * corrected or explicitly confirmed as already right. A suspect in neither
 * list is one nobody looked at.
 *
 * REACH. A correction that is not resolved at the point of use changes
 * nothing. The integration checks at the end exercise the real consumers.
 */
import { CORRECTIONS, CONFIRMED_CORRECT, resolveMechanic, mechanicOf } from '../lib/exercise-mechanics.ts'
import { TYPE_FILTERS, defaultRestSeconds, defaultPrescription, type LibraryExercise } from '../lib/builder-rules.ts'
import exdb from '../public/exercises/exercises.json' with { type: 'json' }

const W = (s: any, n: number) => String(s).padEnd(n)
let fail = 0
const eq = (label: string, got: any, want: any, hint = '') => {
  const ok = got === want
  if (!ok) fail++
  console.log(W(ok ? '  ok' : '  FAIL', 7), W(label, 50), W(got, 12), ok ? '' : `expected ${want}. ${hint}`)
}
const ok_ = (label: string, cond: boolean, detail: string) => {
  if (!cond) fail++
  console.log(W(cond ? '  ok' : '  FAIL', 7), W(label, 50), detail)
}

type Row = { name: string; category: string; mechanic?: string | null; equipment?: string | null; primaryMuscles: string[] }
const rows = exdb as unknown as Row[]
const byName: Record<string, Row> = {}
for (const e of rows) byName[e.name.toLowerCase()] = e

console.log('THE CORRECTIONS POINT AT REAL ROWS\n')
eq('corrections recorded', CORRECTIONS.length, 18)
eq('confirmed-correct recorded', CONFIRMED_CORRECT.length, 9)
eq('and together they cover the 27 suspects', CORRECTIONS.length + CONFIRMED_CORRECT.length, 27)

const overlap = CORRECTIONS.filter((c) => CONFIRMED_CORRECT.some((k) => k.name === c.name))
eq('no exercise is both corrected and confirmed', overlap.length, 0, overlap.map((o) => o.name).join(', '))
eq('no duplicate corrections', new Set(CORRECTIONS.map((c) => c.name)).size, CORRECTIONS.length)

for (const c of CORRECTIONS) {
  const row = byName[c.name.toLowerCase()]
  const problems: string[] = []
  if (!row) problems.push('no such exercise')
  else if (row.mechanic !== c.was) problems.push(`library now says "${row.mechanic}", not "${c.was}" -- correction may be redundant`)
  if (c.was === c.is) problems.push('corrects nothing')
  // The joints are the entire argument. A correction without them is an
  // assertion, and this file has no standing to make assertions.
  if (!c.joints || c.joints.length < 8) problems.push('does not name the joints')
  ok_(`${c.name.slice(0, 44)}`, problems.length === 0, problems.length ? problems.join('; ') : `${c.was} -> ${c.is}, ${c.joints}`)
}

console.log('\nTHE CONFIRMED ONES STILL MATCH THE LIBRARY\n')
for (const k of CONFIRMED_CORRECT) {
  const row = byName[k.name.toLowerCase()]
  const ok = row != null && row.mechanic === k.mechanic
  ok_(`${k.name.slice(0, 44)}`, ok, ok ? `${k.mechanic}: ${k.why}` : `library says "${row?.mechanic}", we recorded "${k.mechanic}"`)
}

console.log('\nRESOLUTION\n')
eq('a corrected fly resolves to isolation', resolveMechanic('Decline Dumbbell Flyes', 'compound'), 'isolation')
eq('a corrected row resolves to compound', resolveMechanic('Alternating Kettlebell Row', 'isolation'), 'compound')
eq('Glute Ham Raise is left alone', resolveMechanic('Glute Ham Raise', 'compound'), 'compound')
eq('Lying Triceps Press is left alone', resolveMechanic('Lying Triceps Press', 'isolation'), 'isolation')
eq('an uncorrected exercise passes through', resolveMechanic('Barbell Squat', 'compound'), 'compound')
eq('an unclassified lift stays unclassified', resolveMechanic('Side Bridge', null), null)
eq('matching ignores case and padding', resolveMechanic('  decline DUMBBELL flyes  ', 'compound'), 'isolation')
eq('a missing name does not crash', resolveMechanic(null, 'compound'), 'compound')
eq('mechanicOf reads a row', mechanicOf({ name: 'Drag Curl', mechanic: 'compound' }), 'isolation')

console.log('\nIT REACHES THE CONSUMERS\n')
const fly = byName['decline dumbbell flyes'] as unknown as LibraryExercise
const row = byName['alternating kettlebell row'] as unknown as LibraryExercise
const ghr = byName['glute ham raise'] as unknown as LibraryExercise

ok_('a fly now gets the isolation rest default', defaultRestSeconds(fly) === 60, `${defaultRestSeconds(fly)}s, was 90`)
ok_('and the isolation prescription', defaultPrescription(fly).reps === '12-15', `${defaultPrescription(fly).sets}x${defaultPrescription(fly).reps}`)
ok_('a corrected row gets compound rest', defaultRestSeconds(row) >= 90, `${defaultRestSeconds(row)}s`)
ok_('Glute Ham Raise keeps compound treatment', defaultRestSeconds(ghr) >= 90, `${defaultRestSeconds(ghr)}s`)

const compoundFilter = TYPE_FILTERS.find((f) => f.key === 'compound')!
const isolationFilter = TYPE_FILTERS.find((f) => f.key === 'isolation')!
ok_('a fly is out of the Compound filter', !compoundFilter.match(fly), 'filtered by resolved mechanic')
ok_('and into the Isolation filter', isolationFilter.match(fly), 'where a client looking for one will find it')
ok_('a corrected row is in Compound', compoundFilter.match(row), 'elbow and shoulder both move')
ok_('no corrected exercise lands in both filters',
  CORRECTIONS.every((c) => {
    const e = byName[c.name.toLowerCase()] as unknown as LibraryExercise
    return !e || !(compoundFilter.match(e) && isolationFilter.match(e))
  }),
  `${CORRECTIONS.length} checked`)

console.log('\nEVERY SUSPECT IS ACCOUNTED FOR\n')
// The same heuristic verify-exercise-db.ts uses, re-run here so the two
// cannot drift apart: a suspect nobody ruled on is the failure to catch.
const SINGLE_JOINT = /\b(fly|flye|flyes|curl|curls|extension|extensions|raise|raises|shrug|shrugs|pushdown|kickback|pullover|lateral|calf)\b/i
const MULTI_JOINT = /\b(squat|deadlift|press|row|pull.?up|chin.?up|dip|lunge|clean|snatch|jerk|thrust|step.?up|push.?up)\b/i
const LIFTING = ['strength', 'powerlifting', 'olympic weightlifting', 'strongman']
const lifts = rows.filter((e) => LIFTING.indexOf(e.category) !== -1)
const suspects = [
  ...lifts.filter((e) => e.mechanic === 'compound' && SINGLE_JOINT.test(e.name) && !MULTI_JOINT.test(e.name)),
  ...lifts.filter((e) => e.mechanic === 'isolation' && MULTI_JOINT.test(e.name) && !SINGLE_JOINT.test(e.name)),
]
eq('the audit still flags 27', suspects.length, 27, 'if this moved, upstream data or the heuristic changed')
const unaccounted = suspects.filter(
  (s) => !CORRECTIONS.some((c) => c.name === s.name) && !CONFIRMED_CORRECT.some((k) => k.name === s.name)
)
eq('none is unaccounted for', unaccounted.length, 0, unaccounted.map((u) => u.name).join(', '))

console.log('\n' + (fail === 0 ? 'ALL EXERCISE MECHANIC CHECKS PASSED' : `*** ${fail} FAILURES ***`))
// The sweep that runs these suites decides pass or fail from the exit code,
// so a suite that counts a failure and then exits 0 is a suite whose failures
// nobody sees. This file had no exit at all.
process.exit(fail === 0 ? 0 : 1)
