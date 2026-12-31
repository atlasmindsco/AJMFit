import { stalledLifts, runawayLifts, signalRank, stallSummary, REP_RUNAWAY } from '../lib/coach-signals.ts'
import type { ExerciseSession } from '../lib/workout.ts'
import { readFileSync } from 'node:fs'

const W = (s: any, n: number) => String(s).padEnd(n)
let fail = 0
const g = (label: string, ok: boolean, detail = '') => {
  if (!ok) fail++
  console.log(W(ok ? '  ok' : '  FAIL', 7), W(label, 52), detail)
}

const ago = (d: number) => new Date(Date.now() - d * 86400000).toISOString().slice(0, 10)
const s = (topWeight: number, topReps: number, daysAgo: number, rir: number | null = null): ExerciseSession =>
  ({ date: ago(daysAgo), topWeight, topReps, lowestReps: topReps, rir }) as ExerciseSession

console.log('THE CLIENT WHO TURNS UP AND GETS NOWHERE\n')
{
  // Three sessions going backwards: the cut_back verdict.
  const declining = [s(170, 8, 3), s(175, 8, 7), s(180, 8, 11), s(185, 9, 15)]
  const r = stalledLifts({ history: { 'Barbell Bench Press': declining }, prescriptions: { 'Barbell Bench Press': '8-10' } })
  g('a lift going backwards is surfaced', r.length === 1, `${r.length} found`)
  g('and named as cut_back', r[0]?.verdict === 'cut_back', r[0]?.verdict ?? 'none')
  g('carrying the engine’s own sentence', Boolean(r[0]?.text?.length))

  // Flat at the top of the range with nothing left in the tank.
  const stuck = [s(185, 10, 3, 0), s(185, 10, 10, 1), s(185, 10, 17, 0), s(185, 10, 24, 1), s(185, 10, 31, 0), s(185, 10, 38, 1)]
  const r2 = stalledLifts({ history: { 'Barbell Squat': stuck }, prescriptions: { 'Barbell Squat': '8-10' }, level: 'beginner' })
  g('a real plateau is surfaced', r2.some((x) => x.verdict === 'change_exercise'), r2[0]?.verdict ?? 'none')
}

console.log('\nWHAT MUST NOT BE FLAGGED\n')
{
  // Climbing normally.
  const climbing = [s(190, 9, 3), s(185, 9, 10), s(180, 8, 17)]
  g('a progressing lift is silent', stalledLifts({ history: { Bench: climbing } }).length === 0)

  // One session down is an off day, not a stall.
  const oneDown = [s(180, 8, 3), s(185, 9, 10), s(180, 8, 17)]
  g('one session down is silent', stalledLifts({ history: { Bench: oneDown } }).length === 0)

  // A single session has nothing to compare.
  g('a first-ever session is silent', stalledLifts({ history: { Bench: [s(135, 10, 2)] } }).length === 0)
  g('no history at all is silent', stalledLifts({ history: {} }).length === 0)
}

console.log('\nSTALE LIFTS ARE NOT STALLS\n')
{
  // Going backwards, but nobody has trained it in two months. That client is
  // quiet, which is a louder and separate signal.
  const old = [s(170, 8, 60), s(175, 8, 67), s(180, 8, 74), s(185, 9, 81)]
  g('a lift abandoned 60 days ago is silent', stalledLifts({ history: { Bench: old } }).length === 0)

  const recent = [s(170, 8, 12), s(175, 8, 19), s(180, 8, 26), s(185, 9, 33)]
  g('12 days ago still counts', stalledLifts({ history: { Bench: recent } }).length === 1)

  // The boundary that caught the first version out: past 14 days the engine
  // returns 'returning' for everything, so a wider window finds nothing.
  const layoff = [s(170, 8, 16), s(175, 8, 23), s(180, 8, 30), s(185, 9, 37)]
  g('16 days ago is a layoff, not a stall', stalledLifts({ history: { Bench: layoff } }).length === 0)
}

console.log('\nORDERING: WORST FIRST\n')
{
  const declining = [s(170, 8, 2), s(175, 8, 9), s(180, 8, 16), s(185, 9, 23)]
  const stuck = [s(185, 10, 1, 0), s(185, 10, 8, 1), s(185, 10, 15, 0), s(185, 10, 22, 1), s(185, 10, 29, 0), s(185, 10, 36, 1)]
  const r = stalledLifts({
    history: { Squat: stuck, Bench: declining },
    prescriptions: { Squat: '8-10', Bench: '8-10' },
  })
  g('both are found', r.length === 2, `${r.length}`)
  g('going backwards ranks above stuck', r[0]?.verdict === 'cut_back', r.map((x) => x.verdict).join(' then '))
}

console.log('\nTHE DASHBOARD LINE\n')
{
  const declining = [s(170, 8, 2), s(175, 8, 9), s(180, 8, 16), s(185, 9, 23)]
  const one = stalledLifts({ history: { 'Barbell Bench Press': declining } })
  g('one lift names it', stallSummary(one) === 'Barbell Bench Press going backwards at 170 lb', String(stallSummary(one)))

  const stuck = [s(185, 10, 1, 0), s(185, 10, 8, 1), s(185, 10, 15, 0), s(185, 10, 22, 1), s(185, 10, 29, 0), s(185, 10, 36, 1)]
  const two = stalledLifts({ history: { 'Barbell Bench Press': declining, Squat: stuck } })
  g('several lifts count the rest', String(stallSummary(two)).includes('+1 more'), String(stallSummary(two)))
  g('no lifts gives no line', stallSummary([]) === null)
}

console.log('\nTIMED AND BODYWEIGHT WORK\n')
{
  // A run has no rep range, so the engine returns null and nothing is flagged.
  const run = [s(0, 0, 3), s(0, 0, 10)]
  g('timed work cannot stall-flag', stalledLifts({ history: { 'Treadmill Run': run }, prescriptions: { 'Treadmill Run': '20 min' } }).length === 0)
}

console.log('\nADVICE THAT CANNOT BE TAKEN\n')
{
  /*
   * The client from brief section 24: load flat, reps climbing past the range,
   * the engine naming a heavier weight every session and nobody taking it.
   * Neither older verdict can see him, which is the whole reason this exists:
   * a stall needs flat weight AND flat reps, and his reps climb.
   */
  const r = (w: number, reps: number, daysAgo: number): ExerciseSession =>
    ({ date: ago(daysAgo), topWeight: w, topReps: reps, lowestReps: reps, sets: 3, rir: null }) as ExerciseSession

  const TRI = 'Lying Dumbbell Tricep Extension'
  const runaway = [r(20, 35, 1), r(20, 30, 5), r(20, 40, 9), r(20, 40, 12)]

  const old = stalledLifts({ history: { [TRI]: runaway }, prescriptions: { [TRI]: '12-15' } })
  g('the two older verdicts cannot see him', old.length === 0, `${old.length} found`)

  const r1 = runawayLifts({ history: { [TRI]: runaway }, prescriptions: { [TRI]: '12-15' } })
  g('the runaway signal does', r1.length === 1, `${r1.length} found`)
  g('  named as rep_runaway', r1[0]?.verdict === REP_RUNAWAY, r1[0]?.verdict ?? 'none')
  g('  carrying the load that never moved', r1[0]?.lastWeight === 20, String(r1[0]?.lastWeight))
  g('  and the prescription it overran', r1[0]?.prescribed === '12-15', r1[0]?.prescribed ?? 'none')
  g('  and how far over they went', r1[0]?.worstLowestReps === 40, String(r1[0]?.worstLowestReps))
  g('  and the instruction they were given', /\d/.test(r1[0]?.text ?? ''), (r1[0]?.text ?? '').slice(0, 44))

  /*
   * THE FALSE POSITIVE THIS MUST NEVER PRODUCE, and the reason the signal
   * refuses to guess a prescription. Against stalledLifts' 8-10 fallback, a
   * client correctly working a prescribed 12-15 looks like they are running
   * seven reps over. Flagging a compliant client is worse than missing one,
   * because a coach who is told good news is bad news stops reading.
   */
  const compliant = [r(20, 15, 1), r(20, 14, 5), r(20, 15, 9), r(20, 15, 12)]
  g('a client doing exactly 12-15 is silent',
    runawayLifts({ history: { [TRI]: compliant }, prescriptions: { [TRI]: '12-15' } }).length === 0)
  g('and with no prescription known, nothing is guessed',
    runawayLifts({ history: { [TRI]: runaway } }).length === 0, 'skipped, not defaulted')
  g('an unparseable prescription is skipped too',
    runawayLifts({ history: { [TRI]: runaway }, prescriptions: { [TRI]: 'AMRAP' } }).length === 0)

  // Someone who IS adding load is progressing, however high the reps.
  const progressing = [r(35, 30, 1), r(30, 30, 5), r(25, 30, 9), r(20, 30, 12)]
  g('a client adding load is silent',
    runawayLifts({ history: { [TRI]: progressing }, prescriptions: { [TRI]: '12-15' } }).length === 0)

  // Three sessions is not yet a pattern, and a stale lift is a quiet client.
  g('three flat sessions is not enough',
    runawayLifts({ history: { [TRI]: runaway.slice(0, 3) }, prescriptions: { [TRI]: '12-15' } }).length === 0)
  const stale = [r(20, 40, 30), r(20, 40, 34), r(20, 40, 38), r(20, 40, 42)]
  g('a lift nobody has touched in a month is not this signal',
    runawayLifts({ history: { [TRI]: stale }, prescriptions: { [TRI]: '12-15' } }).length === 0)

  // Ranking across all three, and the summary line.
  g('backwards outranks a runaway', signalRank('cut_back') < signalRank(REP_RUNAWAY))
  g('a runaway outranks a plain stall', signalRank(REP_RUNAWAY) < signalRank('change_exercise'))
  g('the summary line does not call it a plain stall',
    (stallSummary(r1) ?? '').includes('over target'), stallSummary(r1) ?? 'null')
}

/*
 * The sentence the coach actually reads is asserted in
 * tools/verify-client-status.ts, not here: client-status pulls in the browser
 * Supabase client at module load, and that verifier already carries the
 * throwaway env values needed to import it.
 */

console.log('\nTHE READ THAT WAS SILENTLY TRUNCATED\n')
{
  // A source-level tripwire, because this one cannot be caught by behaviour:
  // an unpaged read returns a short array that looks exactly like a small gym.
  const src = readFileSync('lib/admin.ts', 'utf8')
  const fn = src.slice(src.indexOf('export async function fetchStalledLifts'), src.indexOf('async function fetchPrescriptions'))
  // The paging itself is run for real in tools/verify-complete-reads.ts.
  g('the sets read is paged', /readAllRows<unknown>\('logged sets'/.test(fn) && /\.range\(from, to\)/.test(fn), 'readAllRows')
  g('in an order that cannot repeat or skip a row', /\.in\('workout_id', workoutIds\)\s*\.order\('id'\)/.test(fn), 'order id')
  g('real prescriptions are loaded, not defaulted', /prescriptions: perClient/.test(fn), 'passed through')
  g('both signals run over the same history', /runawayLifts\(\{ history, prescriptions: perClient \}\)/.test(fn))
}

console.log('\n' + (fail === 0 ? 'ALL COACH SIGNAL CHECKS PASSED' : `*** ${fail} FAILURES ***`))
if (fail > 0) process.exitCode = 1
