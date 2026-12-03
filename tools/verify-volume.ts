/**
 * Checks for lib/volume.ts, and the standing report it produces.
 *
 * Two jobs. First the usual: the comparison logic behaves on cases where the
 * right answer is known. Then it runs over the real 13 splits in
 * program-library/blueprint-library.json and prints where the splits AJM Fit
 * offers as alternatives are not equivalent.
 *
 * That second half deliberately does NOT fail the suite. Every divergence it
 * finds is a real property of programs clients are running today, and a
 * verifier that goes red over the current catalogue would be red for weeks
 * while coaching decisions get made, which is how a suite stops being read.
 * It fails only if the mechanism breaks.
 *
 * UNITS. The local library has exercise names and roles, no sets. Sets live on
 * program_exercises in the database. So the report below counts EXERCISES, and
 * says so on every line. The >=10 sets/week evidence threshold cannot be
 * evaluated from here at all, and the check that would do it refuses to run on
 * the wrong unit, which is itself verified below.
 */
import {
  findDivergences,
  splitClassOf,
  meetsHypertrophyVolume,
  divergenceSummary,
  DIVERGENCE_RATIO,
  HYPERTROPHY_SETS_PER_WEEK,
  type ProgramVolume,
} from '../lib/volume.ts'
import { MUSCLE_GROUPS } from '../lib/builder-rules.ts'
import lib from '../program-library/blueprint-library.json' with { type: 'json' }
import exdb from '../public/exercises/exercises.json' with { type: 'json' }

const W = (s: any, n: number) => String(s).padEnd(n)
let fail = 0
const eq = (label: string, got: any, want: any) => {
  const ok = got === want
  if (!ok) fail++
  console.log(W(ok ? '  ok' : '  FAIL', 7), W(label, 52), W(got, 12), ok ? '' : `expected ${want}`)
}
const ok_ = (label: string, cond: boolean, detail: string) => {
  if (!cond) fail++
  console.log(W(cond ? '  ok' : '  FAIL', 7), W(label, 52), detail)
}

const GROUPS = MUSCLE_GROUPS.map((g) => g.key)

/* ── The mechanism ─────────────────────────────────────────────────────── */
console.log('SPLIT CLASSIFICATION\n')
eq('a strength split', splitClassOf('5day_ulppl'), 'strength')
eq('the bodybuilding split', splitClassOf('5day_bro'), 'strength')
eq('a hybrid track', splitClassOf('hybrid_athletic'), 'hybrid')
eq('another hybrid', splitClassOf('hybrid_strength_run'), 'hybrid')

console.log('\nDIVERGENCE DETECTION\n')
const pv = (splitKey: string, trainingDays: number, volume: Record<string, number>): ProgramVolume => ({
  splitKey,
  trainingDays,
  volume,
  unit: 'exercises',
})

const identical = findDivergences(
  [pv('a_split', 4, { chest: 4, legs: 8 }), pv('b_split', 4, { chest: 4, legs: 8 })],
  ['chest', 'legs']
)
eq('identical splits diverge nowhere', identical.length, 0)

const doubled = findDivergences(
  [pv('a_split', 5, { legs: 5 }), pv('b_split', 5, { legs: 10 })],
  ['legs']
)
eq('a 2x gap is caught', doubled.length, 1)
eq('  and measured', doubled[0].ratio, 2)
eq('  attributed to the lower split', doubled[0].lowest.splitKey, 'a_split')
eq('  and the higher', doubled[0].highest.splitKey, 'b_split')
eq('  as a warning', doubled[0].level, 'warn')
eq('  naming the unit', doubled[0].unit, 'exercises')

const justUnder = findDivergences([pv('a', 4, { legs: 7 }), pv('b', 4, { legs: 10 })], ['legs'])
ok_(`a ${(10 / 7).toFixed(2)}x gap is under the ${DIVERGENCE_RATIO}x threshold`, justUnder.length === 0, 'not reported')
const justOver = findDivergences([pv('a', 4, { legs: 6 }), pv('b', 4, { legs: 9 })], ['legs'])
ok_('a 1.5x gap is reported', justOver.length === 1, `ratio ${justOver[0]?.ratio}`)

const zeroed = findDivergences([pv('a', 4, { arms: 0 }), pv('b', 4, { arms: 4 })], ['arms'])
eq('zero versus something is infinite, not a crash', zeroed[0]?.ratio, Infinity)
const bothZero = findDivergences([pv('a', 4, { arms: 0 }), pv('b', 4, { arms: 0 })], ['arms'])
eq('zero versus zero is not a divergence', bothZero.length, 0)

// Different day counts are different products and are never compared.
const acrossDays = findDivergences([pv('a', 3, { legs: 4 }), pv('b', 6, { legs: 12 })], ['legs'])
eq('splits at different day counts are not compared', acrossDays.length, 0)

// A hybrid carrying less lifting than a strength split is expected.
const crossClass = findDivergences(
  [pv('5day_x', 5, { legs: 10, chest: 4 }), pv('hybrid_y', 5, { legs: 3, chest: 1 })],
  ['legs', 'chest']
)
ok_('strength vs hybrid is a note, never a warning',
  crossClass.length > 0 && crossClass.every((d) => d.level === 'note'),
  crossClass.map((d) => d.level).join(','))
eq('  and it is about the week as a whole', crossClass[0]?.muscleGroup, 'all')

// Two hybrids ARE peers and get held to each other.
const twoHybrids = findDivergences(
  [pv('hybrid_a', 5, { legs: 3 }), pv('hybrid_b', 5, { legs: 9 })],
  ['legs']
)
ok_('two hybrids are compared as equals', twoHybrids.some((d) => d.level === 'warn'), `${twoHybrids.length} found`)

console.log('\nUNIT SAFETY\n')
let threw = false
try {
  meetsHypertrophyVolume({ chest: 12 }, 'exercises', ['chest'])
} catch {
  threw = true
}
ok_('the sets threshold refuses exercise counts', threw, 'threw, as it must')
const onSets = meetsHypertrophyVolume({ chest: 12, arms: 4 }, 'sets', ['chest', 'arms'])
eq('12 sets clears the threshold', onSets.find((r) => r.muscleGroup === 'chest')?.meets, true)
eq('4 sets does not', onSets.find((r) => r.muscleGroup === 'arms')?.meets, false)
eq('the threshold is the ACSM figure', HYPERTROPHY_SETS_PER_WEEK, 10)

let mixedThrew = false
try {
  findDivergences(
    [{ splitKey: 'a', trainingDays: 4, volume: { legs: 4 }, unit: 'sets' }, pv('b', 4, { legs: 9 })],
    ['legs']
  )
} catch {
  mixedThrew = true
}
ok_('mixing sets and exercises is refused', mixedThrew, 'threw, as it must')

/* ── The real catalogue ────────────────────────────────────────────────── */
type Ex = { name: string; primaryMuscles: string[] }
const byName: Record<string, Ex> = {}
for (const e of exdb as Ex[]) byName[e.name.toLowerCase()] = e

const groupOf = (name: string): string | null => {
  const e = byName[String(name).toLowerCase()]
  if (!e) return null
  for (const g of MUSCLE_GROUPS) if (e.primaryMuscles.some((m) => g.muscles.includes(m))) return g.key
  return null
}

const splits = (lib as { splits: Record<string, { days: Array<{ exercises: Array<{ gym: string }> }> }> }).splits
const programs: ProgramVolume[] = Object.keys(splits).map((key) => {
  const volume: Record<string, number> = {}
  for (const g of GROUPS) volume[g] = 0
  let trainingDays = 0
  for (const day of splits[key].days) {
    if (day.exercises.length === 0) continue // an Active Rest day is not a training day
    trainingDays++
    for (const ex of day.exercises) {
      const g = groupOf(ex.gym)
      if (g) volume[g]++
    }
  }
  return { splitKey: key, trainingDays, volume, unit: 'exercises' as const }
})

console.log('\nTHE LIBRARY AS IT STANDS  (exercises per week, NOT sets)\n')
console.log(W('  SPLIT', 29) + W('days', 6) + GROUPS.map((g) => W(g, 10)).join('') + 'total')
for (const p of programs.slice().sort((a, b) => a.trainingDays - b.trainingDays || a.splitKey.localeCompare(b.splitKey))) {
  const total = GROUPS.reduce((n, g) => n + p.volume[g], 0)
  console.log(W('  ' + p.splitKey, 29) + W(p.trainingDays, 6) + GROUPS.map((g) => W(p.volume[g], 10)).join('') + total)
}

ok_('every split resolved its exercises', programs.every((p) => GROUPS.reduce((n, g) => n + p.volume[g], 0) > 0),
  `${programs.length} splits`)
ok_('an Active Rest day is not counted as training',
  programs.find((p) => p.splitKey === '6day_ppl_arnold')?.trainingDays === 6,
  `6day_ppl_arnold has ${programs.find((p) => p.splitKey === '6day_ppl_arnold')?.trainingDays} training days from 7 entries`)

const found = findDivergences(programs, GROUPS)
console.log('\nWHERE THE CHOICE IS NOT A CHOICE BETWEEN EQUALS\n')
for (const d of found) {
  console.log(W(d.level === 'warn' ? '  WARN' : '  note', 8) + W(`${d.ratio}x`, 8) + d.detail)
}
console.log()
console.log('  ' + (divergenceSummary(found) ?? 'Nothing to report.'))
console.log()
console.log('  Read as a report, not a failure. RES-003 endorses letting a client pick a')
console.log('  split on preference ONLY where weekly volume is equated. These are the')
console.log('  places that condition does not hold. Fixing them edits programs clients')
console.log('  are running, so it is a coaching decision, not a refactor.')

// The mechanism must work on the real data; the findings themselves do not fail.
ok_('\n  the comparison ran over the real catalogue', found.length >= 0, `${found.length} divergences`)
ok_('  warnings stay within a split class',
  found.filter((d) => d.level === 'warn').every((d) => splitClassOf(d.lowest.splitKey) === splitClassOf(d.highest.splitKey)),
  'no strength-vs-hybrid warning')
ok_('  every divergence names both sides and a ratio',
  found.every((d) => d.lowest.splitKey && d.highest.splitKey && Number.isFinite(d.ratio) === (d.lowest.value > 0)),
  `${found.length} checked`)

console.log('\n' + (fail === 0 ? 'ALL VOLUME CHECKS PASSED' : `*** ${fail} FAILURES ***`))
