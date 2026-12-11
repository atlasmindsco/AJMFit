/**
 * Brief section 24: do the fourteen outcomes, against live data.
 *
 * READ ONLY. Writes nothing, changes nothing, sends nothing to OpenAI.
 *
 * WHAT THIS ANSWERS THAT NOTHING ELSE DID. Phases A to H built the
 * intelligence and tested it against itself. This asks the only question that
 * matters afterwards: when the app told somebody to add ten pounds, could they?
 * When it prescribed four days a week, did they train four days? The answer
 * for most of section 24's fourteen outcomes is "nobody can tell", and this
 * says so for each one rather than averaging the measurable ones into
 * something that looks like a result.
 *
 * Three availabilities, and the middle one is the honest one:
 *
 *   measured     enough rows to mean something
 *   thin         real rows, too few to carry a conclusion
 *   uncollected  the app has never recorded this, so there is no number
 *
 * 'uncollected' is never printed as zero. A zero is a fact about a client; an
 * uncollected outcome is a fact about the app.
 *
 *   node tools/ops/outcome-report.mjs
 *   ... --days=90        window for the rate measurements, default 90
 *   ... --replay         per-exercise detail for the progression replay
 */
import { parseArgs, supa } from './_lib.mjs'
import {
  EMPTY_REPLAY,
  SECTION_24_OUTCOMES,
  SECTION_24_PROHIBITIONS,
  addLoadSuccessPct,
  daysBetween,
  goalProgress,
  mergeReplay,
  nutritionLogging,
  programAdherence,
  repRunaway,
  replayProgression,
  strengthTrends,
  substitutionRate,
  trainingConsistency,
  workoutCompletion,
} from '../../lib/outcomes.ts'
import { summariseSessions } from '../../lib/exercise-sessions.ts'
import { parseRepRange } from '../../lib/progression.ts'
import { readFileSync } from 'node:fs'

/* The library, for the same 'body only' test the progression engine uses. */
const LIB = JSON.parse(readFileSync('public/exercises/exercises.json', 'utf8'))
const libByName = new Map(LIB.map((e) => [e.name, e]))
const isBodyOnly = (n) => libByName.get(n)?.equipment === 'body only'

const args = parseArgs()
const windowDays = Number(args.days ?? 90)
const db = supa()
const W = (s, n) => String(s).padEnd(n)
const today = new Date().toISOString().slice(0, 10)
const windowStart = new Date(Date.now() - windowDays * 86400000).toISOString().slice(0, 10)

const say = (n, brief, availability, value, basis, caveat) => {
  const tag = { measured: 'MEASURED', thin: 'THIN', uncollected: 'NOT COLLECTED' }[availability]
  console.log(`\n${String(n).padStart(2)}. ${brief}`)
  console.log(`    ${W(tag, 14)} ${value ?? '—'}`)
  console.log(`    ${W('', 14)} from ${basis}`)
  if (caveat) console.log(`    ${W('', 14)} NOT: ${caveat}`)
}

/* ── Load everything once ───────────────────────────────────────────────── */

/**
 * Read a table, and SAY SO when it fails.
 *
 * The first run of this report crashed on `users.filter is not a function`
 * because one select had returned { data: null, error } and the error was
 * discarded. A missing column anywhere in a 15-table load produced a stack
 * trace pointing at line 85 rather than the name of the table that failed.
 * Reporting a read error instead of destructuring past it is the same lesson
 * as lib/food-preferences.ts, where a failed read was indistinguishable from
 * a client who had never answered.
 */
async function grab(table, cols) {
  /*
   * PAGED, because the first version of this was silently wrong. PostgREST
   * returns at most 1,000 rows per request and says nothing about it, so a
   * plain select of workout_sets returned 1,000 of the 1,973 rows that exist
   * and the report printed "1000 of 1000 sets completed (100%)". The real
   * figure is 1,970 of 1,973. Worse, the progression replay had only half of
   * each client's history, so its success rate was a measurement of nothing.
   * Caught by comparing against a count(*) taken separately; a truncated read
   * looks exactly like a smaller dataset.
   */
  const page = 1000
  const out = []
  for (let from = 0; ; from += page) {
    const { data, error } = await db.from(table).select(cols).range(from, from + page - 1)
    if (error) {
      console.error(`
could not read public.${table}: ${error.message}`)
      console.error(`  columns asked for: ${cols}`)
      process.exit(1)
    }
    out.push(...(data ?? []))
    if (!data || data.length < page) break
  }
  /* A read that lands exactly on the cap is the dangerous case: assert the
     total against the server's own count so truncation cannot pass. */
  const { count } = await db.from(table).select(cols.split(",")[0], { count: 'exact', head: true })
  if (count != null && out.length !== count) {
    console.error(`
read ${out.length} rows from public.${table} but it holds ${count}. Paging is wrong; refusing to report figures from a partial read.`)
    process.exit(1)
  }
  return out
}


const users = await grab('users', 'id,name,email,status,goal_weight,current_weight,nutrition_goal,training_experience,custom_cal_target')
const workouts = await grab('workouts', 'id,user_id,date,ended_at,duration_seconds')
const sets = await grab('workout_sets', 'user_id,workout_id,exercise_name,original_exercise_name,weight,reps,rir,completed,is_intensity_set')
const assignments = await grab('program_assignments', 'id,user_id,program_id,assigned_at,ended_at,completed_at,review')
const programs = await grab('programs', 'id,name,days_per_week,level')
// A prescription hangs off a DAY, not a programme: program_exercises keys on
// program_day_id, and program_days keys on program_id. Two reads, joined here.
const programDays = await grab('program_days', 'id,program_id')
const dayExercises = await grab('program_exercises', 'program_day_id,exercise_name,reps,sets')
const programOfDay = new Map(programDays.map((d) => [d.id, d.program_id]))
const prescriptions = dayExercises.map((e) => ({
  program_id: programOfDay.get(e.program_day_id) ?? null,
  exercise_name: e.exercise_name,
  reps: e.reps,
  sets: e.sets,
}))
const swaps = await grab('exercise_swaps', 'user_id')
const checkIns = await grab('check_ins', 'user_id,week_of,nutrition_adherence,energy,weight_lb,coach_response')
const bodyMetrics = await grab('body_metrics', 'user_id,recorded_on,weight_lb')
const foodLogs = await grab('food_logs', 'user_id,date')
const adjustments = await grab('nutrition_adjustments', 'user_id,verdict,status,coach_note,decided_by')
const targetHistory = await grab('nutrition_target_history', 'user_id,source,created_at')
const exchanges = await grab('assistant_exchanges', 'verdict,validation_codes')
const coachNotes = await grab('coach_notes', 'user_id')
const feedback = await grab('feedback', 'user_id,message')

/*
 * Anthony's own account is held apart everywhere it would flatter a client
 * figure. He is by far the heaviest user of the app and including him in
 * client adherence overstates it by more than half.
 */
const COACH_EMAIL = process.env.COACH_EMAIL ?? ''
const coach = users.filter((u) => u.email === COACH_EMAIL || /anthony/i.test(u.name ?? ''))
const coachIds = coach.map((u) => u.id)
const clients = users.filter((u) => !coachIds.includes(u.id))

console.log('='.repeat(78))
console.log(`SECTION 24: DO THE OUTCOMES. ${windowStart} to ${today}, ${windowDays} days.`)
console.log('='.repeat(78))
console.log(`\n${users.length} accounts: ${clients.length} clients, ${coach.length} coach. ${clients.filter((c) => c.status === 'active').length} clients active.`)

/* ── 1. Program acceptance ──────────────────────────────────────────────── */

const completed = assignments.filter((a) => a.completed_at)
const reviewed = assignments.filter((a) => a.review)
say(1, SECTION_24_OUTCOMES[0], completed.length < 5 ? 'thin' : 'measured',
  `${assignments.length} assignments, ${completed.length} closed with a completed_at, ${reviewed.length} with a client review`,
  'program_assignments',
  'acceptance. Nobody is ever OFFERED a programme to accept: a coach assigns it. The only acceptance signal the schema has is a block being seen through to its end, and until the lifecycle policy was fixed in October that write silently did nothing for all 20 assignments then live.')

/* ── 2. Workout completion ──────────────────────────────────────────────── */

const completion = workoutCompletion({
  workouts: workouts.map((w) => ({ endedAt: w.ended_at, durationSeconds: w.duration_seconds })),
  setsLogged: sets.length,
  setsCompleted: sets.filter((s) => s.completed).length,
})
say(2, SECTION_24_OUTCOMES[1], 'measured',
  `${completion.finished} of ${completion.started} workouts finished (${completion.finishedPct}%); ${completion.setsCompleted} of ${completion.setsLogged} sets completed (${completion.setCompletionPct}%)`,
  'workouts.ended_at and workout_sets.completed',
  `effectiveness. ${completion.untimed} workouts have no duration recorded, and a finished workout is one somebody pressed the button on.`)

/* ── 3. Program adherence ───────────────────────────────────────────────── */

const programById = new Map(programs.map((p) => [p.id, p]))
const adherenceRows = []
for (const c of clients) {
  const open = assignments.filter((a) => a.user_id === c.id && !a.ended_at).sort((a, b) => b.assigned_at.localeCompare(a.assigned_at))[0]
  if (!open) continue
  const prog = programById.get(open.program_id)
  const start = open.assigned_at.slice(0, 10)
  const a = programAdherence({
    daysPerWeek: prog?.days_per_week ?? null,
    workoutDates: workouts.filter((w) => w.user_id === c.id).map((w) => w.date),
    windowStart: start > windowStart ? start : windowStart,
    windowEnd: today,
  })
  adherenceRows.push({ name: c.name, program: prog?.name ?? '(unknown)', ...a })
}
const withPct = adherenceRows.filter((r) => r.pct != null)
say(3, SECTION_24_OUTCOMES[2], withPct.length >= 5 ? 'measured' : 'thin',
  withPct.length === 0 ? 'no open assignment has a prescribed days-per-week'
    : `${withPct.length} clients with an open assignment: median ${median(withPct.map((r) => r.pct))}% of prescribed sessions trained`,
  'program_assignments against workouts.date',
  'a judgement on the client. A 20% figure here is as likely to mean the programme stopped suiting them as that they stopped trying.')
for (const r of adherenceRows.sort((a, b) => (b.pct ?? -1) - (a.pct ?? -1))) {
  console.log(`      ${W((r.name ?? '').slice(0, 22), 24)} ${W(r.pct == null ? r.note : `${r.actual} of ${r.prescribed} (${r.pct}%)`, 22)} ${r.program.slice(0, 24)}`)
}

/* ── 4. Exercise substitution ───────────────────────────────────────────── */

const swapped = sets.filter((s) => s.original_exercise_name)
const sub = substitutionRate({
  swapRows: swaps.length,
  setsUnderSwappedName: swapped.length,
  totalSets: sets.length,
  clientsWhoSwapped: new Set(swaps.map((s) => s.user_id)).size,
  clientsWhoTrained: new Set(workouts.map((w) => w.user_id)).size,
})
say(4, SECTION_24_OUTCOMES[3], sub.swaps < 10 ? 'thin' : 'measured',
  `${sub.swaps} standing swaps by ${sub.clientsWhoSwapped} of ${sub.clientsWhoTrained} clients who train; ${sub.setsAffected} sets (${sub.setsAffectedPct}%) logged under a swapped name`,
  'exercise_swaps and workout_sets.original_exercise_name',
  'a read on the exercise library. Three swaps is three decisions; it cannot tell a disliked exercise from a missing dumbbell.')

/* ── 5. Recommendation acceptance ───────────────────────────────────────── */

const byStatus = tally(adjustments.map((a) => a.status))
say(5, SECTION_24_OUTCOMES[4], adjustments.length === 0 ? 'uncollected' : 'thin',
  adjustments.length === 0 ? null : `${adjustments.length} proposals: ${JSON.stringify(byStatus)}`,
  'nutrition_adjustments.status',
  adjustments.length === 0
    ? undefined
    : 'acceptance of training advice, which has no proposal record at all.')
if (adjustments.length === 0) {
  console.log('                   The adaptive nutrition engine has never produced a single proposal.')
  console.log('                   It cannot: it needs two rolling weight averages a fortnight apart and')
  console.log('                   body_metrics holds 2 rows for 1 client, 2 days apart. See outcome 12.')
}

/* ── 6. Progression success, by replay ──────────────────────────────────── */

// Rep prescriptions, from every programme a client has ever been assigned.
const prescriptionFor = new Map() // `${userId}|${exercise}` -> reps
for (const a of assignments) {
  for (const p of prescriptions.filter((x) => x.program_id === a.program_id)) {
    const key = `${a.user_id}|${p.exercise_name}`
    if (!prescriptionFor.has(key) && p.reps) prescriptionFor.set(key, String(p.reps))
  }
}

let replay = { ...EMPTY_REPLAY }
let noPrescription = 0
const perExercise = []
const runaways = []
for (const c of users) {
  const mine = sets.filter((s) => s.user_id === c.id && s.completed && !s.is_intensity_set && s.weight != null && s.reps != null)
  if (mine.length === 0) continue
  const dateOf = new Map(workouts.map((w) => [w.id, w.date]))
  const byExercise = new Map()
  for (const s of mine) {
    const date = dateOf.get(s.workout_id)
    if (!date) continue
    const g = byExercise.get(s.exercise_name) ?? new Map()
    const row = g.get(s.workout_id) ?? { date, rows: [] }
    row.rows.push({ weight: Number(s.weight), reps: Number(s.reps), rir: s.rir })
    g.set(s.workout_id, row)
    byExercise.set(s.exercise_name, g)
  }
  for (const [exercise, groups] of byExercise) {
    const sessions = summariseSessions(Array.from(groups.values()))
    if (sessions.length < 2) continue
    const reps = prescriptionFor.get(`${c.id}|${exercise}`)
    if (!reps) { noPrescription++; continue }
    const r = replayProgression(exercise, reps, {
      goal: c.nutrition_goal === 'lose_fat' ? 'lean_out' : 'muscle',
      level: experienceOf(c),
    }, sessions)
    replay = mergeReplay(replay, r)
    if (r.addLoad > 0) perExercise.push({ client: c.name, exercise, reps, ...r })
    const range = parseRepRange(reps)
    const runaway = range ? repRunaway(sessions, range.max) : null
    if (runaway) runaways.push({ client: c.name, exercise, reps, ...runaway, advised: r.addLoad, met: r.addLoadMet })
  }
}
const successPct = addLoadSuccessPct(replay)
say(6, SECTION_24_OUTCOMES[5], replay.addLoad >= 20 ? 'measured' : replay.addLoad > 0 ? 'thin' : 'uncollected',
  replay.addLoad === 0 ? null
    : `${replay.addLoadMet} of ${replay.addLoad} named load increases were achieved (${successPct}%); ${replay.addLoadWentBackwards} sessions went backwards after one; ${replay.pushRepsMet} of ${replay.pushReps} rep pushes advanced`,
  `replaying lib/progression.ts over ${sets.length} logged sets; ${replay.advised} advices recomputed, ${replay.skipped} skipped, ${noPrescription} exercises skipped for having no rep prescription`,
  'proof the increments are right. A high rate means they were achievable; an engine advising two pounds a month would score higher still. Read it with outcome 8.')
if (args.replay) {
  for (const r of perExercise.sort((a, b) => b.addLoad - a.addLoad).slice(0, 25)) {
    console.log(`      ${W((r.client ?? '').slice(0, 16), 18)} ${W(r.exercise.slice(0, 34), 36)} ${W(r.reps, 7)} ${r.addLoadMet}/${r.addLoad} met`)
  }
}

/*
 * NOT ONE OF THE FOURTEEN. The replay turned this up and it is the most
 * actionable thing in the report, so it is printed whether or not --replay
 * was passed.
 */
if (runaways.length) {
  console.log(`\n    THE REPLAY ALSO FOUND THIS, which section 24 does not ask for:`)
  console.log(`    ${runaways.length} client-exercise pairs where the load has not moved for four or more`)
  console.log('    sessions while every set runs past the top of the prescribed range. The')
  console.log('    engine keeps naming a heavier load, the client keeps not taking it, and')
  console.log('    nothing notices: a stall needs flat weight AND flat reps, and these reps')
  console.log('    climb every week. Working at 20 lb for 40 reps is not the programme.')
  for (const r of runaways.sort((a, b) => b.worstLowestReps - a.worstLowestReps).slice(0, 14)) {
    console.log(`      ${W((r.client ?? '').slice(0, 16), 18)} ${W(r.exercise.slice(0, 32), 34)} ${W(`${r.weight}lb`, 7)} up to ${String(r.worstLowestReps).padStart(3)} reps vs ${W(r.reps, 7)} ${r.met}/${r.advised} increases taken`)
  }
}

/* ── 7. Training consistency ────────────────────────────────────────────── */

const consistency = []
for (const c of clients) {
  const dates = workouts.filter((w) => w.user_id === c.id).map((w) => w.date)
  if (dates.length === 0) continue
  consistency.push({ name: c.name, ...trainingConsistency(dates, today) })
}
const stillTraining = consistency.filter((r) => r.daysSinceLast != null && r.daysSinceLast <= 14)
say(7, SECTION_24_OUTCOMES[6], 'measured',
  `${consistency.length} of ${clients.length} clients have ever trained; ${stillTraining.length} trained in the last 14 days`,
  'workouts.date',
  'effectiveness, and not a trend either: these are the people who stayed, so every figure here is survivorship.')
for (const r of consistency.sort((a, b) => a.daysSinceLast - b.daysSinceLast)) {
  console.log(`      ${W((r.name ?? '').slice(0, 22), 24)} ${W(`${r.sessions} sessions`, 14)} ${W(`${r.perWeek}/wk`, 9)} last ${r.daysSinceLast}d ago, longest gap ${r.longestGapDays}d`)
}

/* ── 8. Strength trends ─────────────────────────────────────────────────── */

let trendRows = []
for (const c of clients) {
  const mine = sets.filter((s) => s.user_id === c.id && s.completed && !s.is_intensity_set && s.weight != null && s.reps != null)
  if (mine.length === 0) continue
  const dateOf = new Map(workouts.map((w) => [w.id, w.date]))
  const byExercise = {}
  const grouped = new Map()
  for (const s of mine) {
    const date = dateOf.get(s.workout_id)
    if (!date) continue
    const g = grouped.get(s.exercise_name) ?? new Map()
    const row = g.get(s.workout_id) ?? { date, rows: [] }
    row.rows.push({ weight: Number(s.weight), reps: Number(s.reps), rir: s.rir })
    g.set(s.workout_id, row)
    grouped.set(s.exercise_name, g)
  }
  for (const [name, groups] of grouped) byExercise[name] = summariseSessions(Array.from(groups.values()))
  for (const t of strengthTrends(byExercise, 3, isBodyOnly)) trendRows.push({ client: c.name, ...t })
}
// Counted on the measured load change, not on the 1RM estimate: the estimate
// is withheld entirely wherever a set ran past 12 reps, so counting on it
// would silently drop those pairs out of both buckets.
const rising = trendRows.filter((t) => t.changeLb > 0)
const falling = trendRows.filter((t) => t.changeLb < 0)
const noEstimate = trendRows.filter((t) => t.e1rmChangePct == null)
say(8, SECTION_24_OUTCOMES[7], trendRows.length >= 20 ? 'measured' : 'thin',
  `${trendRows.length} client-exercise pairs with 3 or more sessions: ${rising.length} gained load, ${falling.length} lost load, ${trendRows.length - rising.length - falling.length} unchanged. Bodyweight movements excluded; ${noEstimate.length} have no 1RM estimate because a set ran past 12 reps.`,
  'workout_sets grouped per exercise, first session against last',
  'muscle growth, and not caused by the programming either. Estimated 1RM above 10 reps drifts, which is why the raw top set is shown too.')
for (const t of trendRows.sort((a, b) => b.changeLb - a.changeLb).slice(0, 12)) {
  const est = t.e1rmChangePct == null
    // Both endpoints, because either one past the limit withholds it and
    // naming only the last made "withheld, 10 reps" look like a bug.
    ? `e1RM withheld, ${t.fromReps}/${t.toReps} reps`
    : `e1RM ${t.e1rmChangePct > 0 ? '+' : ''}${t.e1rmChangePct}%`
  console.log(`      ${W((t.client ?? '').slice(0, 16), 18)} ${W(t.exercise.slice(0, 30), 32)} ${W(`${t.fromWeight} to ${t.toWeight} lb`, 18)} ${W(est, 24)} ${t.sessions} sessions`)
}

/* ── 9, 10, 11 ──────────────────────────────────────────────────────────── */

say(9, SECTION_24_OUTCOMES[8], checkIns.length === 0 ? 'uncollected' : 'thin',
  checkIns.length === 0 ? null : `${checkIns.filter((c) => c.energy != null).length} energy ratings`,
  'check_ins.energy',
  checkIns.length === 0 ? undefined : 'recovery. Energy is the nearest thing collected; soreness and sleep are not asked.')
if (checkIns.length === 0) {
  console.log('                   check_ins holds ZERO rows. The table was built on 22 September 2026,')
  console.log('                   its own migration calls it "the central accountability mechanism of')
  console.log('                   both paid tiers", and in the eleven weeks since nobody has submitted')
  console.log('                   one. Outcomes 9, 10 and 11 all depend on it. Nothing in the code can')
  console.log('                   fix that: either the form is not reachable, or nobody is asked.')
}

say(10, SECTION_24_OUTCOMES[9], 'uncollected',
  null,
  'nothing. feedback holds free text with no score field; program_assignments.review holds ' + reviewed.length + ' reviews',
  undefined)
console.log(`                   ${feedback.length} feedback message(s), free text, no rating anywhere in the schema.`)
console.log('                   No NPS, no star rating, no "was this useful" on anything.')

const foodDays = {}
for (const r of foodLogs) {
  foodDays[r.user_id] ??= new Set()
  foodDays[r.user_id].add(r.date)
}
const nutrition = nutritionLogging({
  daysByUser: Object.fromEntries(Object.entries(foodDays).map(([k, v]) => [k, v.size])),
  coachUserIds: coachIds,
  windowDays,
  clientsTotal: clients.length,
})
say(11, SECTION_24_OUTCOMES[10], nutrition.clientDaysLogged < 30 ? 'thin' : 'measured',
  `${nutrition.clientsWhoLogged} of ${nutrition.clientsTotal} clients logged any food; ${nutrition.clientDaysLogged} client-days total (${nutrition.clientCoveragePct}% of the window). Coach's own: ${nutrition.coachDaysLogged} days.`,
  'food_logs.date, with the coach held separately',
  'adherence to a target. Nobody self-rates it either: check_ins.nutrition_adherence has no rows.')

/* ── 12. Progress toward goals ──────────────────────────────────────────── */

const progressRows = []
for (const c of clients) {
  const mine = bodyMetrics.filter((b) => b.user_id === c.id).map((b) => ({ recordedOn: b.recorded_on, weightLb: Number(b.weight_lb) }))
  progressRows.push({ name: c.name, goal: c.goal_weight, ...goalProgress({ weighIns: mine, goalWeightLb: c.goal_weight == null ? null : Number(c.goal_weight) }) })
}
const measurable = progressRows.filter((r) => r.status === 'measured')
say(12, SECTION_24_OUTCOMES[11], measurable.length === 0 ? 'uncollected' : 'thin',
  measurable.length === 0 ? null : `${measurable.length} clients with a usable weight series`,
  'body_metrics against users.goal_weight',
  undefined)
console.log(`                   body_metrics holds ${bodyMetrics.length} rows for ${new Set(bodyMetrics.map((b) => b.user_id)).size} client(s).`)
console.log(`                   ${clients.filter((c) => c.goal_weight != null).length} of ${clients.length} clients have a goal weight set, and ${measurable.length} have two weigh-ins`)
console.log('                   far enough apart to be a trend. Weigh-ins only started being written to')
console.log('                   body_metrics in December; before that the nutrition screens wrote')
console.log('                   users.current_weight only, which keeps no history, so nothing can be')
console.log('                   backfilled. This outcome becomes measurable about a fortnight after')
console.log('                   clients start weighing in, and not before.')

/* ── 13. Trainer corrections ────────────────────────────────────────────── */

const coachTargetWrites = targetHistory.filter((t) => t.source === 'coach')
say(13, SECTION_24_OUTCOMES[12], coachTargetWrites.length < 10 ? 'thin' : 'measured',
  `${coachTargetWrites.length} coach-sourced nutrition target changes of ${targetHistory.length} total; ${adjustments.filter((a) => a.coach_note).length} coach notes on proposals; ${coachNotes.length} coach_notes rows; ${clients.filter((c) => c.custom_cal_target != null).length} clients on a hand-set target`,
  'nutrition_target_history.source, coach_notes, users.custom_*_target',
  'a measure of how often the engine is wrong. A coach changing a number is not the same as the number having been wrong, and there is no record of WHY any of these were changed.')

/* ── 14. Recommendation errors ──────────────────────────────────────────── */

const verdicts = tally(exchanges.map((e) => e.verdict))
say(14, SECTION_24_OUTCOMES[13], exchanges.length === 0 ? 'uncollected' : exchanges.length < 20 ? 'thin' : 'measured',
  exchanges.length === 0 ? null : `${exchanges.length} assistant exchanges: ${JSON.stringify(verdicts)}`,
  'assistant_exchanges.verdict and validation_codes',
  exchanges.length === 0 ? undefined : 'a measure of truthfulness. The gate is lexical: it catches invented figures and citations, not a well-formed wrong answer.')
if (exchanges.length === 0) {
  console.log('                   Recording began 8 December 2026 and nobody has asked Kid Striker')
  console.log('                   anything since. Treat anything earlier as unmeasured, not as zero:')
  console.log('                   conversations before that lived in React state and were never saved.')
}

/* ── The warnings, every run ────────────────────────────────────────────── */

console.log(`\n${'='.repeat(78)}`)
console.log('WHAT NONE OF THE ABOVE SHOWS')
console.log('='.repeat(78))
for (const p of SECTION_24_PROHIBITIONS) {
  console.log('')
  for (const line of wrap(p, 74)) console.log('  ' + line)
}

const tallyAvail = { measured: 0, thin: 0, uncollected: 0 }
console.log(`\n${'='.repeat(78)}`)
console.log('Run with --replay for the per-exercise progression detail.')
console.log('='.repeat(78))

/* ── helpers ────────────────────────────────────────────────────────────── */

function tally(xs) {
  const o = {}
  for (const x of xs) o[x] = (o[x] ?? 0) + 1
  return o
}
function median(xs) {
  if (xs.length === 0) return null
  const s = xs.slice().sort((a, b) => a - b)
  const m = Math.floor(s.length / 2)
  return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2)
}
function experienceOf(u) {
  // users has no years_training column; training_experience is all there is.
  const y = Number.NaN
  if (Number.isFinite(y) && y >= 2) return 'advanced'
  if (Number.isFinite(y) && y >= 0.5) return 'intermediate'
  if (u.training_experience === 'consistent') return 'intermediate'
  return 'beginner'
}
function wrap(s, n) {
  const words = s.split(' ')
  const out = []
  let line = ''
  for (const w of words) {
    if ((line + ' ' + w).trim().length > n) { out.push(line.trim()); line = w }
    else line += ' ' + w
  }
  if (line.trim()) out.push(line.trim())
  return out
}
