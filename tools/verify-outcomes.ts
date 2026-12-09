/**
 * The outcome measurement of brief section 24.
 *
 * The thing most worth testing here is the progression replay, because it is
 * the only measurement in the app that grades the app's own intelligence
 * against what clients then did, and because a replay is easy to get subtly
 * and invisibly wrong. If it leaked future sessions into the history it would
 * score the engine on information it never had; if it classified a miss as a
 * pass the number would be flattering and useless. Both are tested with
 * synthetic histories where the right answer is known by construction.
 *
 * The second thing worth testing is the absence/zero distinction, which this
 * project has now got wrong four separate times: a client who last trained in
 * August read as never having trained, an empty 28-day window read as zero
 * workouts, schema-default macros read as a prescription, and a failed
 * preferences read read as "never asked". Every function here that could
 * return 0 for "nothing recorded" is asserted to return null or 'insufficient'
 * instead.
 *
 * Run:
 *   node --experimental-strip-types --import ./tools/_alias-hook.mjs tools/verify-outcomes.ts
 */
import {
  EMPTY_REPLAY,
  SECTION_24_OUTCOMES,
  SECTION_24_PROHIBITIONS,
  addLoadSuccessPct,
  daysBetween,
  epley,
  goalProgress,
  isoWeekKey,
  mergeReplay,
  nutritionLogging,
  programAdherence,
  repRunaway,
  replayProgression,
  strengthTrends,
  substitutionRate,
  trainingConsistency,
  workoutCompletion,
} from '../lib/outcomes.ts'
import { summariseSessions } from '../lib/exercise-sessions.ts'
import type { ExerciseSession } from '../lib/workout.ts'
import { readFileSync } from 'node:fs'

const W = (s: any, n: number) => String(s).padEnd(n)
let fail = 0
let checks = 0
const g = (label: string, ok: boolean, detail = '') => {
  checks++
  if (!ok) fail++
  console.log(W(ok ? '  ok' : '  FAIL', 7), W(label, 58), detail)
}

const sess = (w: number, r: number, date: string, lowestReps = r, sets = 3, rir: number | null = null): ExerciseSession =>
  ({ date, topWeight: w, topReps: r, lowestReps, sets, rir })

const BENCH = 'Barbell Bench Press - Medium Grip'
const CTX = { goal: 'muscle' as const, level: 'intermediate' as const }

/* ══ The replay ═══════════════════════════════════════════════════════════ */

console.log('\nPROGRESSION REPLAY: DOES IT SEE ONLY THE PAST?\n')
{
  // A perfect client: tops the range, then makes every increment asked of
  // them. Built by hand so the expected classification is not in doubt.
  const perfect = [
    sess(200, 12, '2026-10-01'),
    sess(205, 12, '2026-10-08'),
    sess(210, 12, '2026-10-15'),
    sess(215, 12, '2026-10-22'),
  ].reverse() // the module takes newest first
  const r = replayProgression(BENCH, '8-12', CTX, perfect)
  g('three sessions produce three advices', r.advised + r.skipped === 3, `${r.advised} advised, ${r.skipped} skipped`)
  g('every add_load was met', r.addLoad > 0 && r.addLoadMet === r.addLoad, `${r.addLoadMet} of ${r.addLoad}`)
  g('success reads 100%', addLoadSuccessPct(r) === 100, String(addLoadSuccessPct(r)))
  g('nobody went backwards', r.addLoadWentBackwards === 0, String(r.addLoadWentBackwards))

  // THE LEAK TEST. If the replay ever passed the whole history to the engine,
  // the first session would be judged with knowledge of the last. A client who
  // improves and then collapses must score the collapse as a miss, not have it
  // smoothed away. Equally, the first advice must be a first_time or a
  // push_reps on ONE session of history, never a verdict that needs more.
  const collapse = [
    sess(200, 12, '2026-10-01'),
    sess(205, 12, '2026-10-08'),
    sess(150, 5, '2026-10-15'),
  ].reverse()
  const c = replayProgression(BENCH, '8-12', CTX, collapse)
  g('a collapse is counted as a miss', c.addLoadMet < c.addLoad, `${c.addLoadMet} of ${c.addLoad} met`)
  g('and recorded as going backwards', c.addLoadWentBackwards >= 1, String(c.addLoadWentBackwards))

  // Counts must account for every session. A classification that silently
  // dropped a verdict would make the denominator wrong and the rate flattering.
  const total = c.addLoad + c.pushReps + c.repeat + c.cutBack + c.changeExercise + c.returning + c.firstTime
  g('every advice lands in exactly one bucket', total === c.advised, `${total} buckets vs ${c.advised} advised`)
}

console.log('\nPROGRESSION REPLAY: EDGES\n')
{
  g('one session produces no advices', replayProgression(BENCH, '8-12', CTX, [sess(200, 12, '2026-10-01')]).advised === 0, 'nothing to compare')
  g('no sessions produce no advices', replayProgression(BENCH, '8-12', CTX, []).advised === 0, 'empty')

  // Timed work has no rep range, so the engine returns null and the replay must
  // count it as skipped rather than as a failure.
  const timed = replayProgression('Trail Running/Walking', '20 min', CTX, [
    sess(0, 1, '2026-10-08'), sess(0, 1, '2026-10-01'),
  ])
  g('timed work is skipped, not failed', timed.skipped === 1 && timed.advised === 0, `${timed.skipped} skipped`)

  // A gap long enough to be a layoff must be classified as returning, which
  // proves daysSinceLast is computed from the REAL dates rather than assumed.
  const gap = [sess(200, 12, '2026-12-01'), sess(200, 12, '2026-08-01')]
  const gr = replayProgression(BENCH, '8-12', CTX, gap)
  g('a four-month gap replays as returning', gr.returning === 1, `returning ${gr.returning}`)
  const tight = [sess(200, 12, '2026-10-08'), sess(200, 12, '2026-10-01')]
  g('a one-week gap does not', replayProgression(BENCH, '8-12', CTX, tight).returning === 0, 'same data, closer dates')

  g('an empty replay has a null rate, not 0%', addLoadSuccessPct(EMPTY_REPLAY) === null, String(addLoadSuccessPct(EMPTY_REPLAY)))
  const merged = mergeReplay({ ...EMPTY_REPLAY, addLoad: 2, addLoadMet: 1 }, { ...EMPTY_REPLAY, addLoad: 2, addLoadMet: 2 })
  g('merging sums every field', merged.addLoad === 4 && merged.addLoadMet === 3, `${merged.addLoadMet}/${merged.addLoad}`)
  g('and merged rates are computed from the sum', addLoadSuccessPct(merged) === 75, String(addLoadSuccessPct(merged)))
}

/*
 * THE REPLAY MUST USE THE LIVE GROUPING. If lib/outcomes.ts summarised sets
 * its own way, the measurement would be of an engine nobody runs. The shared
 * function is pinned at source level, because a pure test cannot see somebody
 * copy-pasting the logic back.
 */
console.log('\nTHE REPLAY MEASURES THE ENGINE CLIENTS ACTUALLY GET\n')
{
  const wk = readFileSync('lib/workout.ts', 'utf8')
  const es = readFileSync('lib/exercise-sessions.ts', 'utf8')
  g('fetchExerciseHistory delegates to summariseSessions', /out\[name\] = summariseSessions\(/.test(wk), 'one implementation')
  g('the grouping lives in a module with no client', /export function summariseSessions/.test(es), 'lib/exercise-sessions.ts')
  g('and workout.ts re-exports rather than reimplements', !/export function summariseSessions/.test(wk), 'no copy left behind')
  /*
   * The pure module must stay pure. It exists because lib/workout.ts opens a
   * Supabase client at load, so a verifier cannot import from it; an import
   * added here would quietly take the measurement offline again.
   */
  g('the pure module imports nothing at runtime', (es.match(/^import (?!type )/gm) ?? []).length === 0, 'type-only imports')
  const oc = readFileSync('lib/outcomes.ts', 'utf8')
  g('outcomes.ts does not summarise sets itself', !/topWeight:\s*Number\(top\.weight\)/.test(oc), 'no second implementation')
  g('and the replay calls the real engine', /nextTarget\(exerciseName, reps/.test(oc), 'not a reimplementation of the rules')

  // The grouping itself: lowest reps across the sets, not the top set's reps.
  const s = summariseSessions([{ date: '2026-10-01', rows: [
    { weight: 200, reps: 12, rir: null }, { weight: 200, reps: 8, rir: 2 }, { weight: 195, reps: 10, rir: null },
  ] }])
  g('top set is the heaviest', s[0].topWeight === 200, String(s[0].topWeight))
  g('lowest reps is where it failed', s[0].lowestReps === 8, String(s[0].lowestReps))
  g('rir is the lowest reported', s[0].rir === 2, String(s[0].rir))
  g('set count is every set', s[0].sets === 3, String(s[0].sets))
}

/* ══ Absence is not zero ══════════════════════════════════════════════════ */

console.log('\nNOTHING RECORDED IS NOT ZERO\n')
{
  const none = workoutCompletion({ workouts: [], setsLogged: 0, setsCompleted: 0 })
  g('no workouts gives a null rate, not 0%', none.finishedPct === null, String(none.finishedPct))
  g('no sets gives a null rate, not 0%', none.setCompletionPct === null, String(none.setCompletionPct))

  const some = workoutCompletion({
    workouts: [{ endedAt: 'x', durationSeconds: 3000 }, { endedAt: 'x', durationSeconds: null }, { endedAt: null, durationSeconds: null }],
    setsLogged: 100, setsCompleted: 97,
  })
  g('finished counts only ended workouts', some.finished === 2, String(some.finished))
  g('abandoned is the remainder', some.abandoned === 1, String(some.abandoned))
  g('untimed workouts are surfaced', some.untimed === 2, String(some.untimed))
  g('set completion is a real percentage', some.setCompletionPct === 97, String(some.setCompletionPct))

  const quiet = trainingConsistency([], '2026-12-08')
  g('no training dates give null, not zero per week', quiet.perWeek === null && quiet.daysSinceLast === null, JSON.stringify([quiet.perWeek, quiet.daysSinceLast]))

  const g1 = goalProgress({ weighIns: [], goalWeightLb: 170 })
  g('no weigh-ins refuse rather than report', g1.status === 'insufficient', g1.status)
  const g2 = goalProgress({ weighIns: [{ recordedOn: '2026-11-23', weightLb: 212 }], goalWeightLb: 200 })
  g('one weigh-in refuses too', g2.status === 'insufficient', g2.status === 'insufficient' ? g2.reason.slice(0, 40) : '')
  /*
   * THE LIVE CASE. body_metrics holds exactly two rows, both for one client,
   * two days apart. Two points is enough to compute a number and not enough
   * to mean anything, so it is refused by span as well as by count.
   */
  const g3 = goalProgress({ weighIns: [
    { recordedOn: '2026-11-23', weightLb: 212 }, { recordedOn: '2026-11-25', weightLb: 209 },
  ], goalWeightLb: 200 })
  g('two weigh-ins two days apart are refused', g3.status === 'insufficient', g3.status === 'insufficient' ? g3.reason.slice(0, 46) : '')
  const g4 = goalProgress({ weighIns: [
    { recordedOn: '2026-10-01', weightLb: 212 }, { recordedOn: '2026-11-25', weightLb: 205 },
  ], goalWeightLb: 200 })
  g('a real span is measured', g4.status === 'measured', g4.status)
  if (g4.status === 'measured') {
    g('  losing toward a lower goal counts as progress', g4.towardGoalLb === 7, String(g4.towardGoalLb))
    g('  and the remainder is stated', g4.remainingLb === 5, String(g4.remainingLb))
  }
  // The other direction: gaining toward a higher goal is also progress.
  const g5 = goalProgress({ weighIns: [
    { recordedOn: '2026-10-01', weightLb: 180 }, { recordedOn: '2026-11-25', weightLb: 186 },
  ], goalWeightLb: 200 })
  g('gaining toward a higher goal counts as progress', g5.status === 'measured' && g5.towardGoalLb === 6, g5.status === 'measured' ? String(g5.towardGoalLb) : '')
}

/* ══ Figures that must not flatter ════════════════════════════════════════ */

console.log('\nNO FIGURE MAY FLATTER\n')
{
  const over = programAdherence({ daysPerWeek: 4, workoutDates: Array.from({ length: 30 }, (_, i) => `2026-11-${String(i + 1).padStart(2, '0')}`), windowStart: '2026-11-01', windowEnd: '2026-11-28' })
  g('training more than prescribed is not over 100%', over.pct === 100, String(over.pct))
  g('but the overshoot is still visible', over.over === true, `over ${over.over}`)
  const half = programAdherence({ daysPerWeek: 4, workoutDates: ['2026-11-02', '2026-11-05', '2026-11-09', '2026-11-12', '2026-11-16', '2026-11-19', '2026-11-23', '2026-11-26'], windowStart: '2026-11-01', windowEnd: '2026-11-28' })
  g('half the prescribed sessions reads as about half', half.pct !== null && half.pct >= 45 && half.pct <= 60, String(half.pct))
  const noPrescription = programAdherence({ daysPerWeek: null, workoutDates: ['2026-11-02'], windowStart: '2026-11-01', windowEnd: '2026-11-28' })
  g('no prescribed days gives null and says why', noPrescription.pct === null && Boolean(noPrescription.note), noPrescription.note ?? '')

  /*
   * The coach's own food logging is held apart. Of 49 logged days in
   * production, 28 are Anthony's, so a combined figure would overstate client
   * adherence by more than half.
   */
  const n = nutritionLogging({
    daysByUser: { coach: 28, a: 5, b: 4, c: 5, d: 7 },
    coachUserIds: ['coach'], windowDays: 90, clientsTotal: 17,
  })
  g('the coach is excluded from client adherence', n.clientDaysLogged === 21, String(n.clientDaysLogged))
  g('and his days are reported separately', n.coachDaysLogged === 28, String(n.coachDaysLogged))
  g('coverage uses every client as the denominator', n.clientCoveragePct !== null && n.clientCoveragePct < 2, `${n.clientCoveragePct}%`)
  g('clients who logged nothing are counted as clients', n.clientsWhoLogged === 4 && n.clientsTotal === 17, `${n.clientsWhoLogged} of ${n.clientsTotal}`)

  // Strength is reported per exercise and never averaged into one number.
  const trends = strengthTrends({
    [BENCH]: [sess(225, 8, '2026-12-01'), sess(215, 8, '2026-11-01'), sess(200, 8, '2026-10-01')],
    'Barbell Curl': [sess(60, 10, '2026-12-01'), sess(60, 10, '2026-11-01'), sess(65, 10, '2026-10-01')],
    'Leg Press': [sess(300, 10, '2026-12-01')],
  })
  g('an exercise with too few sessions is omitted', !trends.some((t) => t.exercise === 'Leg Press'), `${trends.length} trends`)
  g('a rising lift reports a rise', (trends.find((t) => t.exercise === BENCH)?.changeLb ?? 0) === 25, String(trends.find((t) => t.exercise === BENCH)?.changeLb))
  g('a falling lift reports a fall', (trends.find((t) => t.exercise === 'Barbell Curl')?.changeLb ?? 0) === -5, String(trends.find((t) => t.exercise === 'Barbell Curl')?.changeLb))
  g('trends are a list, never one number', Array.isArray(trends) && trends.length === 2, `${trends.length} exercises`)

  g('epley is 0 for a bodyweight row', epley(0, 10) === 0, String(epley(0, 10)))
  g('epley rises with reps at the same load', epley(200, 10) > epley(200, 5), `${Math.round(epley(200, 10))} vs ${Math.round(epley(200, 5))}`)

  /*
   * THE TWO WAYS THIS TABLE FLATTERED, both found by running it on real data
   * rather than by reading it.
   *
   * First, a client logs his own bodyweight in the load field on two
   * library-confirmed `body only` bridges and the figure drifts upward over
   * months, 40 to 210. First session against last made that the best result
   * in the dataset: "+916%". The caller now passes the library's own body-only
   * test and those exercises are excluded.
   *
   * Second, with the bridges gone the top of the table became "Dumbbell Shrug
   * 20 to 35 lb, e1RM +351.6%" -- a real 15 lb gain tripled by a closing set
   * of fifty reps. Epley holds to about ten reps. The estimate is now withheld
   * past twelve rather than printed under a caveat, and the table is ranked by
   * the load change that was actually measured.
   */
  const junk = strengthTrends({
    'Butt Lift (Bridge)': [sess(210, 45, '2026-12-08'), sess(195, 100, '2026-11-24'), sess(158, 25, '2026-09-27')],
    [BENCH]: [sess(225, 8, '2026-12-01'), sess(215, 8, '2026-11-01'), sess(200, 8, '2026-10-01')],
  }, 3, (name) => name === 'Butt Lift (Bridge)')
  g('an excluded bodyweight movement is dropped', junk.length === 1 && junk[0].exercise === BENCH, `${junk.length} rows`)
  g('and the real lift survives', junk[0]?.changeLb === 25, String(junk[0]?.changeLb))

  const wild = strengthTrends({
    'Dumbbell Shrug': [sess(35, 50, '2026-12-01'), sess(30, 40, '2026-11-01'), sess(20, 12, '2026-10-01')],
  })
  g('a 50-rep set withholds the 1RM estimate', wild[0]?.e1rmChangePct === null, String(wild[0]?.e1rmChangePct))
  g('but the measured load change is still reported', wild[0]?.changeLb === 15, String(wild[0]?.changeLb))
  g('and both rep counts are available to explain why', wild[0]?.fromReps === 12 && wild[0]?.toReps === 50, `${wild[0]?.fromReps}/${wild[0]?.toReps}`)
  const clean = strengthTrends({
    [BENCH]: [sess(225, 8, '2026-12-01'), sess(215, 8, '2026-11-01'), sess(200, 8, '2026-10-01')],
  })
  g('an in-range set keeps its estimate', typeof clean[0]?.e1rmChangePct === 'number', String(clean[0]?.e1rmChangePct))
  g('trends are ranked by measured load, not the estimate', /sort\(\(x, y\) => y\.changeLb - x\.changeLb\)/.test(readFileSync('lib/outcomes.ts', 'utf8')), 'changeLb')

  /*
   * The runaway: load flat while every set runs past the prescription. One
   * client's tricep extension sat at 20 lb for 30 to 40 reps against a 12-15
   * prescription for twelve sessions while the engine kept naming 25 lb.
   */
  const stuck = [sess(20, 35, '2026-12-07', 35), sess(20, 30, '2026-12-03', 30), sess(20, 40, '2026-11-30', 30), sess(20, 40, '2026-11-26', 25)]
  const run = repRunaway(stuck, 15)
  g('a load stuck under runaway reps is flagged', run !== null, run ? `${run.weight}lb up to ${run.worstLowestReps} reps` : 'null')
  g('  it names the prescription it overran', run?.prescribedMax === 15, String(run?.prescribedMax))
  g('somebody inside the range is not flagged', repRunaway([sess(20, 15, 'a', 14), sess(20, 14, 'b', 13), sess(20, 15, 'c', 14), sess(20, 13, 'd', 12)], 15) === null, 'working as prescribed')
  g('a client who IS adding load is not flagged', repRunaway([sess(35, 30, 'a', 30), sess(30, 30, 'b', 30), sess(25, 30, 'c', 30), sess(20, 30, 'd', 30)], 15) === null, 'weight moving')
  g('three sessions is not yet a pattern', repRunaway(stuck.slice(0, 3), 15) === null, 'needs four')
  g('and a zero-rep prescription cannot divide by it', repRunaway(stuck, 0) === null, 'guarded')

  const sub = substitutionRate({ swapRows: 3, setsUnderSwappedName: 52, totalSets: 1973, clientsWhoSwapped: 3, clientsWhoTrained: 10 })
  g('substitution is a share of sets, to one decimal', sub.setsAffectedPct === 2.6, String(sub.setsAffectedPct))
  g('and names how many clients it was', sub.clientsWhoSwapped === 3, `${sub.clientsWhoSwapped} of ${sub.clientsWhoTrained}`)
}

/* ══ The catalogue and the prohibitions ═══════════════════════════════════ */

console.log('\nSECTION 24 IS COVERED AND ITS WARNINGS TRAVEL WITH IT\n')
{
  g('all fourteen outcomes are listed', SECTION_24_OUTCOMES.length === 14, String(SECTION_24_OUTCOMES.length))
  g('the names are unique', new Set(SECTION_24_OUTCOMES).size === 14, String(new Set(SECTION_24_OUTCOMES).size))
  for (const want of ['Progression success', 'Customer-reported recovery', 'Recommendation errors', 'Appropriate progress toward individual goals']) {
    g(`  "${want.slice(0, 40)}" is present`, (SECTION_24_OUTCOMES as readonly string[]).includes(want))
  }
  g('all four prohibitions are carried', SECTION_24_PROHIBITIONS.length === 4, String(SECTION_24_PROHIBITIONS.length))
  g('engagement is named as not effectiveness', SECTION_24_PROHIBITIONS.some((p) => /[Ee]ngagement is not effectiveness/.test(p)), 'first')
  g('volume is named as not growth', SECTION_24_PROHIBITIONS.some((p) => /not muscle growth/.test(p)), 'second')
  g('causation is disclaimed', SECTION_24_PROHIBITIONS.some((p) => /causation/.test(p)), 'third')
  g('model training on customer data is disclaimed', SECTION_24_PROHIBITIONS.some((p) => /trains or modifies any model/.test(p)), 'fourth')

  /*
   * THERE IS NO AGGREGATE SCORE, and this is the assertion that keeps it that
   * way. One number that rises when things look good is the shape every one of
   * section 24's four warnings is about, and it is the thing somebody will add
   * in six months with the best of intentions.
   */
  const src = readFileSync('lib/outcomes.ts', 'utf8')
  const scoreish = src.match(/export function (\w*(?:[Ss]core|[Ee]ffectiveness|[Oo]verall|[Ii]ndex)\w*)/g) ?? []
  g('no effectiveness or score function exists', scoreish.length === 0, scoreish.join(', ') || 'none')
  g('and the file says why not', /THERE IS NO AGGREGATE SCORE/.test(src), 'stated in the header')

  // The report has to print the prohibitions, not just hold them.
  const report = readFileSync('tools/ops/outcome-report.mjs', 'utf8')
  g('the report prints the prohibitions', /SECTION_24_PROHIBITIONS/.test(report), 'every run')
  g('the report distinguishes uncollected from zero', /uncollected/.test(report), 'three-way availability')
}

console.log('\nDATE HELPERS\n')
{
  g('days between two dates', daysBetween('2026-11-23', '2026-11-25') === 2, String(daysBetween('2026-11-23', '2026-11-25')))
  g('across a month boundary', daysBetween('2026-11-28', '2026-12-01') === 3, String(daysBetween('2026-11-28', '2026-12-01')))
  g('backwards is negative', daysBetween('2026-12-01', '2026-11-28') === -3, String(daysBetween('2026-12-01', '2026-11-28')))
  g('the August client is 116 days ago', daysBetween('2026-08-13', '2026-12-07') === 116, String(daysBetween('2026-08-13', '2026-12-07')))
  g('a week key groups the same week', isoWeekKey('2026-12-07') === isoWeekKey('2026-12-08'), `${isoWeekKey('2026-12-07')} / ${isoWeekKey('2026-12-08')}`)
  g('and separates different weeks', isoWeekKey('2026-12-07') !== isoWeekKey('2026-12-14'), `${isoWeekKey('2026-12-07')} / ${isoWeekKey('2026-12-14')}`)
}

console.log('')
console.log(fail === 0 ? `ALL ${checks} CHECKS PASSED` : `*** ${fail} FAILURES of ${checks} CHECKS ***`)
process.exit(fail === 0 ? 0 : 1)
