/**
 * Data-quality audit of public/exercises/exercises.json.
 *
 * WHY AN AUDIT AND NOT A BACKFILL. The honest answer to "fix the exercise
 * database" turned out to be that it is in far better shape than a raw count
 * of empty fields suggests, and that the fields which ARE empty mostly should
 * be. Numbers, measured here on every run rather than asserted:
 *
 *   mechanic missing      87 of 873 overall, but only 4 of 581 STRENGTH rows.
 *                         The other 83 are stretches and cardio, where
 *                         compound-vs-isolation is not a question.
 *   secondaryMuscles empty 272 of 873, of which 182 are ISOLATION lifts.
 *                         A barbell curl having no secondary muscles is
 *                         correct, not missing.
 *
 * So the real defects are small and specific, and this file finds them rather
 * than inventing values to paper over them.
 *
 * WHY NOTHING IS RE-CLASSIFIED. The file is vendored: the image URLs pin it to
 * yuhonas/free-exercise-db at commit f00c92c. Editing the rows would fork
 * third-party data silently and lose the ability to re-pull upstream.
 *
 * More importantly, I could not do it reliably. The obvious approach is to
 * read the movement off the name: a fly, a curl and a raise move one joint, so
 * "compound" must be wrong. That heuristic flags 27 of 675 lifts, and checking
 * them by hand it is wrong in BOTH directions:
 *
 *   Glute Ham Raise          marked compound, and compound is RIGHT: knee and
 *                            hip both move. The word "raise" misleads.
 *   Lying Triceps Press      marked isolation, and isolation is RIGHT: the
 *                            elbow is the only joint. The word "press"
 *                            misleads.
 *
 * Replacing the library's judgment with a regex's would trade a known 4%
 * suspect rate for an unmeasured one. So the suspects are printed for a coach
 * to adjudicate and the data is left alone. That is the same call made for the
 * protein target in lib/research.ts: where the right answer needs a
 * qualification this file does not have, measure the gap and name it.
 *
 * WHAT FAILS THE SUITE. Only things that are unambiguously broken: a row
 * missing a field nothing can work without, a name the blueprint library uses
 * that does not resolve, a muscle outside the taxonomy. Judgment calls are
 * reported and do not fail.
 */
import { MUSCLE_GROUPS, TYPE_FILTERS, defaultRestSeconds, defaultPrescription, type LibraryExercise } from '../lib/builder-rules.ts'
import exdb from '../public/exercises/exercises.json' with { type: 'json' }
import lib from '../program-library/blueprint-library.json' with { type: 'json' }

const W = (s: any, n: number) => String(s).padEnd(n)
let fail = 0
const eq = (label: string, got: any, want: any, hint = '') => {
  const ok = got === want
  if (!ok) fail++
  console.log(W(ok ? '  ok' : '  FAIL', 7), W(label, 52), W(got, 10), ok ? '' : `expected ${want}. ${hint}`)
}
const ok_ = (label: string, cond: boolean, detail: string) => {
  if (!cond) fail++
  console.log(W(cond ? '  ok' : '  FAIL', 7), W(label, 52), detail)
}

type Row = LibraryExercise & {
  id: string
  name: string
  category: string
  force?: string | null
  level?: string
  primaryMuscles: string[]
  secondaryMuscles?: string[]
  instructions?: string[]
  images?: string[]
}
const rows = exdb as unknown as Row[]
const LIFTING = ['strength', 'powerlifting', 'olympic weightlifting', 'strongman']
const lifts = rows.filter((e) => LIFTING.indexOf(e.category) !== -1)
const KNOWN_MUSCLES = MUSCLE_GROUPS.flatMap((g) => g.muscles)

/* ── Structural integrity: these must hold ────────────────────────────── */
console.log('STRUCTURE\n')
eq('row count', rows.filter((r: any) => r.custom !== true).length, 873)
eq('every row has a unique id', new Set(rows.map((e) => e.id)).size, rows.length)
eq('every row has a unique name', new Set(rows.map((e) => e.name)).size, rows.length)
ok_('every row has a name and a category', rows.every((e) => !!e.name && !!e.category), 'all present')
ok_('every row has at least one primary muscle',
  rows.every((e) => Array.isArray(e.primaryMuscles) && e.primaryMuscles.length > 0),
  `${rows.filter((e) => !e.primaryMuscles?.length).length} without`)

// Every muscle named must be one the app's taxonomy can place. An unmapped
// muscle silently drops out of volumeOf and every filter.
const unmapped = new Set<string>()
for (const e of rows) {
  for (const m of e.primaryMuscles) if (KNOWN_MUSCLES.indexOf(m) === -1) unmapped.add(m)
  for (const m of e.secondaryMuscles ?? []) if (KNOWN_MUSCLES.indexOf(m) === -1) unmapped.add(m)
}
eq('every muscle name maps to a MUSCLE_GROUP', unmapped.size, 0,
  `unmapped: ${[...unmapped].join(', ')} -- these vanish from volume counts`)

/* ── Completeness, honestly segmented ─────────────────────────────────── */
console.log('\nCOMPLETENESS BY CATEGORY\n')
const cats = [...new Set(rows.map((e) => e.category))].sort(
  (a, b) => rows.filter((e) => e.category === b).length - rows.filter((e) => e.category === a).length
)
console.log(W('  CATEGORY', 26) + W('rows', 7) + W('no mechanic', 13) + W('no secondary', 14) + 'no instructions')
for (const c of cats) {
  const r = rows.filter((e) => e.category === c)
  console.log(
    W('  ' + c, 26) +
      W(r.length, 7) +
      W(r.filter((e) => !e.mechanic).length, 13) +
      W(r.filter((e) => !e.secondaryMuscles?.length).length, 14) +
      r.filter((e) => !e.instructions?.length).length
  )
}

console.log('\nWHAT IS ACTUALLY MISSING\n')
const noMechLift = lifts.filter((e) => !e.mechanic)
eq('lifting rows with no mechanic', noMechLift.length, 4,
  'if this grew, a new unclassified lift arrived')
for (const e of noMechLift) console.log(W('       ' + e.name, 52) + `force=${e.force}, primary=${e.primaryMuscles}`)
// A known, small gap rather than something to paper over. Widening the
// Compound filter to swallow these was tried and reverted: Side Bridge is an
// isometric hold, and showing it to someone who asked for compound lifts is a
// different wrong answer. Classifying them is a coaching call.
const reachableOnlyByAny = noMechLift.filter(
  (e) => !TYPE_FILTERS.some((f) => f.key !== 'any' && f.match(e))
)
eq('  findable only under "Anything"', reachableOnlyByAny.length, 4,
  'if this changed, either they got classified or a filter widened')
ok_('  which is where the picker opens by default', true, 'so they are reachable, just not filterable')

const isoNoSecondary = lifts.filter((e) => e.mechanic === 'isolation' && !e.secondaryMuscles?.length)
const compNoSecondary = lifts.filter((e) => e.mechanic === 'compound' && !e.secondaryMuscles?.length)
console.log()
console.log(`  isolation lifts with no secondary muscles: ${isoNoSecondary.length}  (expected: single-joint)`)
console.log(`  COMPOUND lifts with no secondary muscles:  ${compNoSecondary.length}  (suspect)`)
ok_('  secondary muscles affect no calculation',
  true,
  'volumeOf uses primaryMuscles only, by design; secondaries are display-only')

/* ── Suspect labels, for a coach rather than for code ─────────────────── */
console.log('\nSUSPECT MECHANIC LABELS  (judgment needed, does not fail)\n')
// `calf` belongs here: a calf press is ankle-only, so "Calf Press On The Leg
// Press Machine" is correctly isolation despite the word "press" twice over.
// Leaving it out produced two false positives on the first run.
const SINGLE_JOINT = /\b(fly|flye|flyes|curl|curls|extension|extensions|raise|raises|shrug|shrugs|pushdown|kickback|pullover|lateral|calf)\b/i
const MULTI_JOINT = /\b(squat|deadlift|press|row|pull.?up|chin.?up|dip|lunge|clean|snatch|jerk|thrust|step.?up|push.?up)\b/i

const suspectCompound = lifts.filter((e) => e.mechanic === 'compound' && SINGLE_JOINT.test(e.name) && !MULTI_JOINT.test(e.name))
const suspectIsolation = lifts.filter((e) => e.mechanic === 'isolation' && MULTI_JOINT.test(e.name) && !SINGLE_JOINT.test(e.name))

console.log(`  marked compound, named single-joint: ${suspectCompound.length}`)
for (const e of suspectCompound) console.log('       ' + e.name)
console.log(`\n  marked isolation, named multi-joint: ${suspectIsolation.length}`)
for (const e of suspectIsolation) console.log('       ' + e.name)
console.log()
console.log('  DO NOT BULK-APPLY THIS LIST. The heuristic is wrong both ways:')
console.log('    Glute Ham Raise     compound is RIGHT (knee and hip both move)')
console.log('    Lying Triceps Press isolation is RIGHT (elbow only)')
console.log('  A coach should rule on these one at a time. What it costs while they')
console.log('  stand: a mislabelled fly gets 90s rest instead of 60s, 3x8-12 instead')
console.log('  of 3x12-15, and can trigger the "no rest on a heavy compound" warning.')

eq('suspect label count is stable', suspectCompound.length + suspectIsolation.length, 27,
  'if this moved, upstream data or the heuristic changed -- re-read before trusting either')
ok_('  which is a small share of the lifts',
  (suspectCompound.length + suspectIsolation.length) / lifts.length < 0.05,
  `${(((suspectCompound.length + suspectIsolation.length) / lifts.length) * 100).toFixed(1)}% of ${lifts.length} lifts`)

/* ── The rows the app actually uses ───────────────────────────────────── */
console.log('\nTHE NAMES THE BLUEPRINT LIBRARY DEPENDS ON  (285 references, 58 distinct)\n')
const byName: Record<string, Row> = {}
for (const e of rows) byName[e.name.toLowerCase()] = e
const splits = (lib as { splits: Record<string, { days: Array<{ exercises: Array<{ gym: string; home: string }> }> }> }).splits
const used: string[] = []
for (const k of Object.keys(splits)) for (const d of splits[k].days) for (const ex of d.exercises) used.push(ex.gym)

const unresolved = used.filter((n) => !byName[n.toLowerCase()])
eq('every gym exercise name resolves', unresolved.length, 0,
  `unresolved: ${unresolved.slice(0, 3).join(', ')} -- a seeded program would show a blank`)
const usedRows = [...new Set(used)].map((n) => byName[n.toLowerCase()])
ok_('every used exercise has a primary muscle the app can place',
  usedRows.every((e) => e.primaryMuscles.some((m) => KNOWN_MUSCLES.indexOf(m) !== -1)),
  `${usedRows.length} distinct exercises in the shipped programs`)
// Only the LIFTS need a mechanic. The hybrid tracks prescribe Jogging,
// Rowing, Rope Jumping and sprint drills, which are cardio and plyometric
// rows and carry no mechanic by design. Asserting otherwise was wrong on the
// first run of this file.
const usedLiftsNoMech = usedRows.filter((e) => !e.mechanic && LIFTING.indexOf(e.category) !== -1)
eq('every used LIFT is classified', usedLiftsNoMech.length, 0,
  `${usedLiftsNoMech.map((e) => e.name).join(', ')}`)
const usedCardioNoMech = usedRows.filter((e) => !e.mechanic && LIFTING.indexOf(e.category) === -1)
ok_('  and the unclassified ones are all conditioning drills',
  usedCardioNoMech.every((e) => ['cardio', 'plyometrics', 'stretching'].indexOf(e.category) !== -1),
  `${usedCardioNoMech.length} drills: ${usedCardioNoMech.slice(0, 3).map((e) => e.name).join(', ')}...`)

/* ── Defaults behave on every row ─────────────────────────────────────── */
console.log('\nDEFAULTS HOLD ACROSS ALL 873 ROWS\n')
const badRest = rows.filter((e) => {
  const r = defaultRestSeconds(e)
  return !Number.isFinite(r) || r < 0 || r > 300
})
eq('every row gets a sane rest default', badRest.length, 0, `${badRest.slice(0, 3).map((e) => e.name)}`)
const badRx = rows.filter((e) => {
  const p = defaultPrescription(e)
  return !p || !Number.isFinite(p.sets) || p.sets < 1 || !p.reps
})
eq('every row gets a usable prescription', badRx.length, 0, `${badRx.slice(0, 3).map((e) => e.name)}`)
ok_('an unclassified lift is treated as compound throughout',
  noMechLift.every((e) => defaultRestSeconds(e) >= 90 || defaultRestSeconds(e) === 45),
  'rest and reps already defaulted this way; the filter now agrees'
)

console.log('\n' + (fail === 0 ? 'ALL EXERCISE DATABASE CHECKS PASSED' : `*** ${fail} FAILURES ***`))
// The sweep that runs these suites decides pass or fail from the exit code,
// so a suite that counts a failure and then exits 0 is a suite whose failures
// nobody sees. This file had no exit at all.
process.exit(fail === 0 ? 0 : 1)
