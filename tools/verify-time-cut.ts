/**
 * The short session is still the right session.
 *
 * A time cut is a change to somebody's training made by a machine while they
 * are standing in a gym, so the rules it follows have to be checkable. The
 * two that matter: the day's main lift survives, and nothing is dropped out
 * of order.
 *
 * The pace numbers in here are the real ones, measured from this product's
 * own finished sessions. They are biased high — the timer runs through the
 * walk to the car — which is exactly why the fallback is the lower quartile
 * and not the median, and why a client's own history wins when there is
 * enough of it.
 */
import { timeCut, paceFor, cutHeadline, FALLBACK_SECONDS_PER_SET, type CutExercise } from '@/lib/time-cut'

let failed = 0
const ok = (cond: boolean, label: string, extra = '') => {
  if (!cond) failed++
  console.log(`${cond ? '  ok  ' : ' FAIL '} ${label}${extra ? '  — ' + extra : ''}`)
}

/* A real Push day out of the library: five exercises, seventeen sets. */
const PUSH: CutExercise[] = [
  { name: 'Barbell Bench Press', sets: 4 },
  { name: 'Incline Dumbbell Press', sets: 4 },
  { name: 'Seated Shoulder Press', sets: 3 },
  { name: 'Cable Lateral Raise', sets: 3 },
  { name: 'Rope Pushdown', sets: 3 },
]
const RATE = 238 // the measured fallback, ~4 minutes a set

console.log('THE FULL SESSION IS LEFT ALONE WHEN IT FITS\n')
const roomy = timeCut(PUSH, 120, RATE)
ok(roomy.dropped.length === 0, 'nothing dropped', String(roomy.dropped.length))
ok(roomy.sets === 17, 'every set kept', `${roomy.sets} of ${roomy.plannedSets}`)
ok(roomy.keep.every((e) => !e.trimmed), 'and nothing marked as trimmed')
ok(cutHeadline(roomy) === 'The full session fits', 'and it says so', cutHeadline(roomy))

console.log('\nTHE MAIN LIFT NEVER GOES\n')
/* The whole point. A Push day without the bench press is a different day. */
for (const mins of [10, 15, 20, 30, 45, 60]) {
  const r = timeCut(PUSH, mins, RATE)
  ok(r.keep.length > 0 && r.keep[0].name === 'Barbell Bench Press', `${mins} min keeps the bench press first`, cutHeadline(r))
  ok(!r.dropped.includes('Barbell Bench Press'), `and never drops it`)
}

console.log('\nIT CUTS FROM THE BACK, IN ORDER\n')
/* A program day is written in priority order, so dropping from the end
   removes the least important work by construction. */
const twenty = timeCut(PUSH, 20, RATE)
console.log(`        ${twenty.keep.map((e) => e.name + ' x' + e.sets).join('  ·  ')}`)
console.log(`        dropped: ${twenty.dropped.join(', ') || 'none'}`)
ok(
  twenty.dropped[0] === 'Rope Pushdown',
  'the last exercise goes first',
  twenty.dropped[0] ?? 'none'
)
const order = PUSH.map((e) => e.name)
const keptIdx = twenty.keep.map((e) => order.indexOf(e.name))
ok(keptIdx.every((v, i) => i === 0 || v > keptIdx[i - 1]), 'what is kept stays in program order', keptIdx.join(','))
ok(
  twenty.dropped.every((d) => order.indexOf(d) > order.indexOf(twenty.keep[twenty.keep.length - 1].name)),
  'and everything dropped came after everything kept'
)

console.log('\nSETS GO BEFORE EXERCISES DO\n')
/* Three exercises at two sets trains more of the day than one at six. */
const mid = timeCut(PUSH, 40, RATE)
ok(mid.keep.length >= 3, 'a 40 minute cut keeps several movements', `${mid.keep.length} exercises`)
ok(mid.keep.some((e) => e.trimmed), 'by trimming them rather than removing them')
ok(mid.keep.every((e) => e.sets >= 2), 'and nothing is cut below two sets', mid.keep.map((e) => e.sets).join(','))

console.log('\nIT NEVER TURNS SOMEBODY AWAY\n')
/* Ten minutes is less than three sets at this pace. Offer the main lift and
   say it will overrun, rather than refusing. */
const tiny = timeCut(PUSH, 10, RATE)
ok(tiny.keep.length === 1, 'ten minutes leaves one exercise', cutHeadline(tiny))
ok(tiny.sets >= 1, 'with at least one set', String(tiny.sets))
ok(!tiny.overruns, 'and ten minutes genuinely fits two sets at this pace', `${tiny.minutes} min`)
/* The real overrun is a slot shorter than a single set. One set is offered
   anyway, and the caller is told it will not fit, because somebody with two
   minutes is better served by one heavy set that runs over than by a refusal. */
const sliver = timeCut(PUSH, 2, RATE)
ok(sliver.keep.length === 1 && sliver.sets === 1, 'two minutes still offers one set', cutHeadline(sliver))
ok(sliver.overruns, 'and admits it will run over', `${sliver.minutes} min of a 2 min slot`)
const zero = timeCut(PUSH, 0, RATE)
ok(zero.keep.length === 1 && zero.sets >= 1, 'even zero minutes offers something', cutHeadline(zero))

console.log('\nNOTHING ODD BREAKS IT\n')
for (const [label, ex] of [
  ['no exercises', []],
  ['an unnamed exercise', [{ name: '  ', sets: 3 }]],
  ['zero prescribed sets', [{ name: 'Bench', sets: 0 }]],
] as Array<[string, CutExercise[]]>) {
  const r = timeCut(ex, 30, RATE)
  ok(r.keep.length === 0 && r.sets === 0, label, cutHeadline(r))
}
ok(timeCut(PUSH, 30, 0).keep.length > 0, 'a nonsense pace falls back rather than dividing by zero')
ok(!/NaN|undefined/.test(JSON.stringify(timeCut(PUSH, 30, 0))), 'and produces no NaN')

console.log('\nTHE PACE COMES FROM THE CLIENT, WHEN THERE IS ENOUGH OF IT\n')
/* Measured: across 57 plausible sessions the lower quartile was 238 seconds
   a set and the median 338. The median is not used — the timer in this app
   keeps running through the conversation by the rack, so the median would
   tell somebody that four sets fill twenty minutes. */
ok(FALLBACK_SECONDS_PER_SET === 238, 'the fallback is the measured lower quartile', String(FALLBACK_SECONDS_PER_SET))
ok(paceFor([]) === FALLBACK_SECONDS_PER_SET, 'no history falls back')
ok(
  paceFor([{ durationSeconds: 3600, sets: 12 }, { durationSeconds: 3600, sets: 12 }]) === FALLBACK_SECONDS_PER_SET,
  'and so does too little history',
  '2 sessions is not a pace'
)
const brisk = paceFor([
  { durationSeconds: 1800, sets: 12 },
  { durationSeconds: 1900, sets: 12 },
  { durationSeconds: 1700, sets: 12 },
])
ok(brisk < FALLBACK_SECONDS_PER_SET, 'somebody quick gets their own faster pace', `${brisk}s per set`)
ok(timeCut(PUSH, 30, brisk).sets > timeCut(PUSH, 30, FALLBACK_SECONDS_PER_SET).sets, 'and is offered more work in the same 30 minutes')

/* The one that protects the number: a session left running must not become
   somebody's pace. This is a real failure mode in this product — it has a
   whole sweep for stale sessions. */
const withStale = paceFor([
  { durationSeconds: 1800, sets: 12 },
  { durationSeconds: 1900, sets: 12 },
  { durationSeconds: 1700, sets: 12 },
  { durationSeconds: 14 * 3600, sets: 12 },
])
ok(withStale === brisk, 'a session left running overnight is ignored, not averaged in', `${withStale}s`)
ok(paceFor([{ durationSeconds: null, sets: 12 }, { durationSeconds: 60, sets: 1 }]) === FALLBACK_SECONDS_PER_SET, 'and so is a session with no duration')

console.log(failed === 0 ? '\nAll time-cut checks passed.' : `\n${failed} CHECK${failed === 1 ? '' : 'S'} FAILED`)
process.exit(failed === 0 ? 0 : 1)
