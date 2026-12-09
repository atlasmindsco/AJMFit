/**
 * Measuring whether the intelligence actually works, for brief section 24.
 *
 * Section 24 names fourteen outcomes to track and then, unusually for a
 * requirements list, spends four lines saying what NOT to conclude from them:
 *
 *   "Do not use engagement alone as proof of effectiveness."
 *   "Do not claim muscle growth based solely on increased workout volume."
 *   "Do not claim that correlations prove our programming caused improvements."
 *   "Do not automatically train or modify production models using private
 *    customer data without appropriate consent and controls."
 *
 * Those four shaped this file more than the fourteen did, and in one specific
 * way: THERE IS NO AGGREGATE SCORE HERE, and there is not going to be one.
 * No effectiveness number, no adherence index, no single figure that goes up
 * when things are good. Every function below returns the thing it measured and
 * nothing more, because the moment separate measurements are folded into one
 * number, the number gets quoted and the caveats do not travel with it. A
 * client logging more workouts is not a client getting better results, and a
 * figure that cannot tell those apart is worse than no figure.
 *
 * The fourth line is satisfied by omission and worth stating plainly: nothing
 * here feeds customer data back into any model. No fine-tuning, no embedding
 * store, no prompt that accumulates other clients' histories. The assistant
 * sees one client's own figures for one question and they are not retained for
 * training. See lib/assistant-context.ts.
 *
 * WHAT MEASURING FIRST FOUND, 8 December 2026, which is most of the value of
 * this phase. Of the fourteen outcomes, five can be measured from data that
 * exists, three can be measured thinly, and six cannot be measured at all
 * because the app has never collected a single row. In particular:
 *
 *   check_ins             0 rows, in the eleven weeks since it was built
 *   nutrition_adjustments 0 rows, ever
 *   body_metrics          2 rows, one client, two days apart
 *   assistant_exchanges   0 rows (recording started 8 Dec)
 *   coach_notes           0 rows
 *
 * The check-in table is described in its own migration as "the central
 * accountability mechanism of both paid tiers". Four of section 24's fourteen
 * outcomes depend on it, and it has never been used once. That is the finding;
 * no amount of code fixes it.
 *
 * THE ONE OUTCOME THAT TURNED OUT TO BE RICHLY MEASURABLE is progression
 * success, and it looked like the least measurable of the lot. Nothing
 * persists what the progression engine advised: nextTarget is called when a
 * screen renders and the answer is thrown away. So there is no record of what
 * the app told anybody to lift. But nextTarget is a PURE FUNCTION of the
 * sessions before it, so the advice can be recomputed for every session any
 * client has ever logged, and then compared with what they actually did next.
 * 1,973 logged sets become a few hundred real tests of whether the engine's
 * increments were achievable. Replay needs no new logging and cannot be gamed
 * by adding some: see replayProgression below.
 */
import { nextTarget, type TargetContext } from '@/lib/progression'
import type { ExerciseSession } from '@/lib/workout'

/* ── What can be measured at all ─────────────────────────────────────────── */

/**
 * Whether an outcome can be measured, and it is a three-way answer on purpose.
 *
 * 'uncollected' and a value of zero are different facts and the difference is
 * the one this project keeps getting wrong. Zero workouts logged means someone
 * did not train. Zero check-in rows means nobody has ever been asked, or asked
 * and never answered, and reporting that as "recovery: 0" would be a lie about
 * a client rather than a fact about them. Every consumer of this module has to
 * handle the three cases separately because the type makes it impossible not
 * to.
 */
export type Availability = 'measured' | 'thin' | 'uncollected'

export interface MetricReport {
  /** Section 24's own wording, verbatim. */
  brief: string
  availability: Availability
  /** The measurement, already formatted. Null when uncollected. */
  value: string | null
  /** Which rows it came from, so a reader can check it. */
  basis: string
  /** What this must NOT be read as. Present wherever misreading is easy. */
  caveat?: string
}

/* ── 2. Workout completion ───────────────────────────────────────────────── */

export interface CompletionInput {
  /** One entry per workout that was started. */
  workouts: Array<{ endedAt: string | null; durationSeconds: number | null }>
  setsLogged: number
  setsCompleted: number
}

export function workoutCompletion(i: CompletionInput) {
  const started = i.workouts.length
  const finished = i.workouts.filter((w) => w.endedAt != null).length
  const timed = i.workouts.filter((w) => w.durationSeconds != null).length
  return {
    started,
    finished,
    abandoned: started - finished,
    /** Null rather than 0 when nobody has trained: no workouts is not 0%. */
    finishedPct: started === 0 ? null : Math.round((finished / started) * 100),
    setsLogged: i.setsLogged,
    setsCompleted: i.setsCompleted,
    /*
     * One decimal, because the integer version printed "1970 of 1973 sets
     * completed (100%)" and a percentage that contradicts the counts next to
     * it teaches a reader to distrust both. 99.8% is the figure.
     */
    setCompletionPct: i.setsLogged === 0 ? null : Math.round((i.setsCompleted / i.setsLogged) * 1000) / 10,
    /**
     * Workouts with no duration recorded. Worth surfacing because a missing
     * duration is the difference between "trained for 50 minutes" and "opened
     * the screen", and 15 of 144 live workouts have none.
     */
    untimed: started - timed,
  }
}

/* ── 7. Training consistency ─────────────────────────────────────────────── */

/**
 * Workouts per week per client, and the weeks they were absent.
 *
 * Reports the gap distribution rather than a single average, because an
 * average hides the shape that matters: four workouts a week for three weeks
 * and then nothing for a month averages to something respectable and describes
 * somebody who has stopped.
 */
export function trainingConsistency(dates: string[], today: string) {
  if (dates.length === 0) {
    return { sessions: 0, weeksActive: 0, firstDate: null, lastDate: null, daysSinceLast: null, longestGapDays: null, perWeek: null }
  }
  const sorted = Array.from(new Set(dates)).sort()
  const weeks = new Set(sorted.map((d) => isoWeekKey(d)))
  let longest = 0
  for (let n = 1; n < sorted.length; n++) {
    longest = Math.max(longest, daysBetween(sorted[n - 1], sorted[n]))
  }
  const first = sorted[0]
  const last = sorted[sorted.length - 1]
  // The span is from first to TODAY, not first to last. Measuring to the last
  // workout makes somebody who stopped in August look perfectly consistent
  // across the window they were active in, which is the same mistake that had
  // the assistant telling a client who last trained in August that her
  // consistency was fine.
  const spanWeeks = Math.max(1, daysBetween(first, today) / 7)
  return {
    sessions: sorted.length,
    weeksActive: weeks.size,
    firstDate: first,
    lastDate: last,
    daysSinceLast: daysBetween(last, today),
    longestGapDays: longest,
    perWeek: Math.round((sorted.length / spanWeeks) * 10) / 10,
  }
}

/* ── 3. Program adherence ────────────────────────────────────────────────── */

/**
 * Sessions actually trained against sessions prescribed.
 *
 * Capped at 100 on purpose. Training six times on a four-day programme is not
 * 150% adherence to it, it is not following it, and a number above 100 reads
 * as a gold star. Reported alongside `over` so the case stays visible.
 */
export function programAdherence(input: {
  daysPerWeek: number | null
  workoutDates: string[]
  windowStart: string
  windowEnd: string
}) {
  const { daysPerWeek } = input
  if (daysPerWeek == null || daysPerWeek <= 0) {
    return { prescribed: null, actual: input.workoutDates.length, pct: null, over: false, note: 'no prescribed days per week on the assignment' }
  }
  const weeks = Math.max(1, daysBetween(input.windowStart, input.windowEnd) / 7)
  const prescribed = Math.round(daysPerWeek * weeks)
  const actual = input.workoutDates.filter((d) => d >= input.windowStart && d <= input.windowEnd).length
  const raw = prescribed === 0 ? null : Math.round((actual / prescribed) * 100)
  return {
    prescribed,
    actual,
    pct: raw == null ? null : Math.min(100, raw),
    over: raw != null && raw > 100,
    note: null as string | null,
  }
}

/* ── 4. Exercise substitution frequency ──────────────────────────────────── */

export function substitutionRate(input: { swapRows: number; setsUnderSwappedName: number; totalSets: number; clientsWhoSwapped: number; clientsWhoTrained: number }) {
  return {
    swaps: input.swapRows,
    clientsWhoSwapped: input.clientsWhoSwapped,
    clientsWhoTrained: input.clientsWhoTrained,
    setsAffected: input.setsUnderSwappedName,
    setsAffectedPct: input.totalSets === 0 ? null : Math.round((input.setsUnderSwappedName / input.totalSets) * 1000) / 10,
  }
}

/* ── 6. Progression success, by replay ───────────────────────────────────── */

export interface ReplayCounts {
  /** Sessions that had enough history before them to produce an advice. */
  advised: number
  /** Sessions skipped because the engine returned null (timed work, bad range). */
  skipped: number
  addLoad: number
  addLoadMet: number
  /** Advised a heavier load and the client came in lighter than LAST time. */
  addLoadWentBackwards: number
  pushReps: number
  pushRepsMet: number
  repeat: number
  cutBack: number
  changeExercise: number
  returning: number
  firstTime: number
}

export const EMPTY_REPLAY: ReplayCounts = {
  advised: 0, skipped: 0, addLoad: 0, addLoadMet: 0, addLoadWentBackwards: 0,
  pushReps: 0, pushRepsMet: 0, repeat: 0, cutBack: 0, changeExercise: 0, returning: 0, firstTime: 0,
}

/**
 * Recompute what the engine would have advised before each session, and check
 * what happened next.
 *
 * `sessions` is newest first, as everything else in this codebase passes them.
 * The walk goes oldest to newest: for session n, the engine sees only sessions
 * older than n, which is exactly what it saw on the day.
 *
 * WHAT COUNTS AS SUCCESS, stated precisely because it is the whole measurement.
 * An add_load advice is MET when the next session's top set was at or above
 * the suggested weight. Not "above the previous weight" -- the engine named a
 * number and the question is whether that number was achievable. A session
 * that came in below the previous weight after being told to add load is
 * counted separately as going backwards, because that is the signal that an
 * increment was too big, and lumping it in with an ordinary miss loses it.
 *
 * A push_reps advice is met when reps went up at the same weight or better.
 *
 * WHAT THIS CANNOT TELL YOU, and it matters. A missed increment might be a bad
 * increment or a bad night's sleep, and nothing here distinguishes them. A high
 * success rate means the engine's suggestions were achievable, which is not the
 * same as them being optimal: an engine that advised two pounds a month would
 * score beautifully. Read it with the strength trend, never instead of it.
 */
export function replayProgression(
  exerciseName: string,
  reps: string,
  ctx: Omit<TargetContext, 'daysSinceLast'>,
  sessionsNewestFirst: ExerciseSession[]
): ReplayCounts {
  const c: ReplayCounts = { ...EMPTY_REPLAY }
  const oldestFirst = sessionsNewestFirst.slice().reverse()
  for (let n = 1; n < oldestFirst.length; n++) {
    const actual = oldestFirst[n]
    const history = oldestFirst.slice(0, n).reverse() // newest first, as the engine wants
    const previous = history[0]
    const advice = nextTarget(exerciseName, reps, {
      ...ctx,
      daysSinceLast: daysBetween(previous.date, actual.date),
    }, history)
    if (!advice) {
      c.skipped++
      continue
    }
    c.advised++
    switch (advice.verdict) {
      case 'add_load': {
        c.addLoad++
        const target = advice.suggestedWeight
        if (target != null && actual.topWeight >= target) c.addLoadMet++
        else if (actual.topWeight < previous.topWeight) c.addLoadWentBackwards++
        break
      }
      case 'push_reps': {
        c.pushReps++
        if (actual.topWeight > previous.topWeight || (actual.topWeight === previous.topWeight && actual.topReps > previous.topReps)) {
          c.pushRepsMet++
        }
        break
      }
      case 'repeat': c.repeat++; break
      case 'cut_back': c.cutBack++; break
      case 'change_exercise': c.changeExercise++; break
      case 'returning': c.returning++; break
      case 'first_time': c.firstTime++; break
    }
  }
  return c
}

export function mergeReplay(a: ReplayCounts, b: ReplayCounts): ReplayCounts {
  const out = { ...EMPTY_REPLAY }
  for (const k of Object.keys(out) as Array<keyof ReplayCounts>) out[k] = a[k] + b[k]
  return out
}

/** Share of named increments that were achieved. Null when none were advised. */
export function addLoadSuccessPct(c: ReplayCounts): number | null {
  return c.addLoad === 0 ? null : Math.round((c.addLoadMet / c.addLoad) * 100)
}

/* ── 8. Strength trends ──────────────────────────────────────────────────── */

/**
 * First against last top set, PER EXERCISE, never summed.
 *
 * Deliberately returns a list and not an average. Averaging strength change
 * across exercises produces a single "getting stronger" number, which is both
 * meaningless (a 10 lb gain on a curl is not a 10 lb gain on a deadlift) and
 * exactly the sort of figure section 24 warns against quoting. It also
 * reports estimated1rm separately from topWeight so that nobody reads a rep
 * change as a load change.
 *
 * Requires at least `minSessions` sessions, because two points a week apart is
 * noise and this is where a trend claim would start being dishonest.
 */
export function strengthTrends(
  byExercise: Record<string, ExerciseSession[]>,
  minSessions = 3,
  /**
   * Exercises whose load field cannot be trusted, excluded rather than ranked.
   *
   * THE FIRST RUN OF THIS REPORTED A 916% STRENGTH GAIN. The client logs his
   * own bodyweight in the load field on two library-confirmed `body only`
   * bridges, and retypes a rounder figure as the months pass: 40, then 158,
   * 160, 165, 170, 195, 210. First session against last is a 425 lb rise on a
   * glute bridge, which came top of the strength table. A measurement that
   * presents a typo as the best result in the dataset is worse than no
   * measurement, and it is precisely the flattering figure section 24 warns
   * about. The caller passes the library's own `body only` test, so the
   * exclusion uses the same rule the progression engine does.
   */
  excludeExercise?: (exercise: string) => boolean
): Array<{ exercise: string; sessions: number; firstDate: string; lastDate: string; fromWeight: number; toWeight: number; changeLb: number; fromReps: number; toReps: number; fromE1rm: number; toE1rm: number; e1rmChangePct: number | null }> {
  const out = []
  for (const [exercise, sessions] of Object.entries(byExercise)) {
    if (sessions.length < minSessions) continue
    if (excludeExercise?.(exercise)) continue
    const oldestFirst = sessions.slice().reverse()
    const a = oldestFirst[0]
    const b = oldestFirst[oldestFirst.length - 1]
    const e1 = epley(a.topWeight, a.topReps)
    const e2 = epley(b.topWeight, b.topReps)
    /*
     * AND THE ESTIMATE IS WITHHELD WHERE IT IS NOT VALID, rather than printed
     * with a warning next to it.
     *
     * Epley is reasonable to about ten reps and nonsense far past that. The
     * second run of this report put "Dumbbell Shrug 20 -> 35 lb, e1RM +351.6%"
     * at the top of the strength table: a real 15 lb load increase, inflated
     * into a tripling by a set of fifty reps at the end. The caveat underneath
     * said estimates above ten reps drift, which is not much use when the
     * drifting number is the one the table is sorted by. A figure that cannot
     * be trusted should not be the headline, and the raw load change can be.
     */
    const reliable = a.topReps <= EPLEY_REP_LIMIT && b.topReps <= EPLEY_REP_LIMIT
    out.push({
      exercise,
      sessions: sessions.length,
      firstDate: a.date,
      lastDate: b.date,
      fromWeight: a.topWeight,
      toWeight: b.topWeight,
      changeLb: Math.round((b.topWeight - a.topWeight) * 10) / 10,
      fromReps: a.topReps,
      toReps: b.topReps,
      fromE1rm: Math.round(e1),
      toE1rm: Math.round(e2),
      /** Null when either end was logged past the rep count Epley holds at. */
      e1rmChangePct: !reliable || e1 === 0 ? null : Math.round(((e2 - e1) / e1) * 1000) / 10,
    })
  }
  // Sorted by the measured load change, not by the estimate.
  return out.sort((x, y) => y.changeLb - x.changeLb)
}

/** Reps past which Epley is not reported. */
export const EPLEY_REP_LIMIT = 12

/**
 * Epley, for comparing sets at different rep counts.
 *
 * An estimate and labelled as one everywhere it surfaces. It is used ONLY to
 * compare a client against themselves over time, never to prescribe a load and
 * never across clients. Above about 10 reps it drifts badly, which is why the
 * raw top set is always reported next to it.
 */
export function epley(weight: number, reps: number): number {
  if (!(weight > 0) || !(reps > 0)) return 0
  return weight * (1 + reps / 30)
}

/* ── The pattern the replay turned up ────────────────────────────────────── */

/**
 * A client whose load never moves while their reps run far past the
 * prescription.
 *
 * NOT ONE OF SECTION 24'S FOURTEEN, and here because replaying the engine
 * found it. One client's `Lying Dumbbell Tricep Extension` reads, session
 * after session: 20 lb for 30 reps, 20 lb for 40 reps, 20 lb for 35 reps,
 * against a prescription of 12 to 15. The engine correctly said add_load and
 * named 25 lb; he never took it, twelve times running. He owns 20 lb
 * dumbbells, or only uses them, and the smallest step the engine can offer on
 * a light dumbbell isolation lift is +5 per hand, which is a 25% jump.
 *
 * Nothing in the app notices. The stall path cannot see it, because a stall is
 * defined as no more weight AND no more reps, and his reps climb every week.
 * So the loop is invisible: advice that cannot be taken, re-issued
 * indefinitely, while the client works further and further outside the rep
 * range the programme prescribes. Forty reps on a twelve-to-fifteen
 * prescription is not the programme being followed.
 *
 * This only reports it. What to do about it -- a smaller increment, a
 * different exercise, asking what equipment they own -- is a coaching
 * decision, and section 24 is explicit that outcome data improves
 * recommendations "under human oversight".
 */
export function repRunaway(
  sessionsNewestFirst: ExerciseSession[],
  repMax: number,
  minSessions = 4,
  overrunBy = 5
): null | { sessions: number; weight: number; worstLowestReps: number; prescribedMax: number } {
  if (sessionsNewestFirst.length < minSessions || !(repMax > 0)) return null
  const recent = sessionsNewestFirst.slice(0, minSessions)
  const weight = recent[0].topWeight
  if (!(weight > 0)) return null
  // Every recent session at the same load.
  if (!recent.every((s) => s.topWeight === weight)) return null
  // And the LOWEST set of every one of them past the top of the range by a
  // clear margin. Lowest, not top: one heroic set is not the pattern, every
  // set running over is.
  if (!recent.every((s) => s.lowestReps >= repMax + overrunBy)) return null
  return {
    sessions: recent.length,
    weight,
    worstLowestReps: Math.max(...recent.map((s) => s.lowestReps)),
    prescribedMax: repMax,
  }
}

/* ── 11. Nutrition adherence ─────────────────────────────────────────────── */

/**
 * Days logged, with the coach's own days held separately.
 *
 * The separation is not fussiness. Of 226 food_log rows, 28 of the 49 logged
 * days belong to Anthony himself, so a single "days logged" figure is mostly a
 * measurement of the coach testing his own app. Any adherence number that
 * includes him overstates client adherence by more than half.
 */
export function nutritionLogging(input: {
  daysByUser: Record<string, number>
  coachUserIds: string[]
  windowDays: number
  clientsTotal: number
}) {
  const coach = new Set(input.coachUserIds)
  const clientEntries = Object.entries(input.daysByUser).filter(([id]) => !coach.has(id))
  const coachDays = Object.entries(input.daysByUser).filter(([id]) => coach.has(id)).reduce((n, [, d]) => n + d, 0)
  const clientDays = clientEntries.reduce((n, [, d]) => n + d, 0)
  return {
    clientsWhoLogged: clientEntries.length,
    clientsTotal: input.clientsTotal,
    clientDaysLogged: clientDays,
    coachDaysLogged: coachDays,
    /** Of the window, across all clients. The honest denominator. */
    clientCoveragePct: input.clientsTotal === 0 ? null
      : Math.round((clientDays / (input.clientsTotal * input.windowDays)) * 1000) / 10,
  }
}

/* ── 12. Progress toward individual goals ────────────────────────────────── */

/**
 * Movement toward a goal weight, or a refusal.
 *
 * Returns 'insufficient' with fewer than two weigh-ins at least `minSpanDays`
 * apart, rather than a number. One weigh-in is a starting point and two taken
 * two days apart, which is literally all that production holds, measures
 * hydration. The adjustment engine already refuses on the same grounds; this
 * refuses in the same shape so the two cannot disagree.
 */
export function goalProgress(input: {
  weighIns: Array<{ recordedOn: string; weightLb: number }>
  goalWeightLb: number | null
  minSpanDays?: number
}): { status: 'insufficient'; reason: string } | { status: 'measured'; fromLb: number; toLb: number; spanDays: number; changeLb: number; towardGoalLb: number | null; remainingLb: number | null } {
  const min = input.minSpanDays ?? 14
  const sorted = input.weighIns.slice().sort((a, b) => a.recordedOn.localeCompare(b.recordedOn))
  if (sorted.length < 2) {
    return { status: 'insufficient', reason: `${sorted.length} weigh-in${sorted.length === 1 ? '' : 's'} on record; two or more are needed` }
  }
  const a = sorted[0]
  const b = sorted[sorted.length - 1]
  const span = daysBetween(a.recordedOn, b.recordedOn)
  if (span < min) {
    return { status: 'insufficient', reason: `weigh-ins span ${span} days; ${min} or more are needed before this is a trend rather than noise` }
  }
  const change = Math.round((b.weightLb - a.weightLb) * 10) / 10
  if (input.goalWeightLb == null) {
    return { status: 'measured', fromLb: a.weightLb, toLb: b.weightLb, spanDays: span, changeLb: change, towardGoalLb: null, remainingLb: null }
  }
  // Signed toward the goal: positive means they moved the right way, whichever
  // direction the goal is in.
  const wantsLoss = input.goalWeightLb < a.weightLb
  const toward = wantsLoss ? -change : change
  return {
    status: 'measured',
    fromLb: a.weightLb,
    toLb: b.weightLb,
    spanDays: span,
    changeLb: change,
    towardGoalLb: Math.round(toward * 10) / 10,
    remainingLb: Math.round(Math.abs(input.goalWeightLb - b.weightLb) * 10) / 10,
  }
}

/* ── The catalogue ───────────────────────────────────────────────────────── */

/**
 * Section 24's fourteen, verbatim and in its order.
 *
 * Pinned as data so the report cannot quietly cover twelve of them and so a
 * verifier can assert all fourteen are accounted for. The brief lists them as
 * bare noun phrases; the wording here is its wording.
 */
export const SECTION_24_OUTCOMES = [
  'Program acceptance',
  'Workout completion',
  'Program adherence',
  'Exercise substitution frequency',
  'Recommendation acceptance',
  'Progression success',
  'Training consistency',
  'Strength trends',
  'Customer-reported recovery',
  'Customer satisfaction',
  'Nutrition adherence',
  'Appropriate progress toward individual goals',
  'Trainer corrections',
  'Recommendation errors',
] as const

/**
 * The four things section 24 forbids concluding, kept next to the numbers.
 *
 * Printed by the report every time it runs. A caveat in a commit message is a
 * caveat nobody reads at the moment they are looking at the figure.
 */
export const SECTION_24_PROHIBITIONS = [
  'Engagement is not effectiveness. Screens opened, workouts started and days logged say somebody is using the app, not that it is working for them.',
  'More volume is not muscle growth. Nothing here measures tissue; sets and pounds are sets and pounds.',
  'None of this shows causation. These clients were not randomised, nobody is a control, and every figure below is also explained by who chose to keep training.',
  'No customer data trains or modifies any model. There is no fine-tuning, no accumulated store of client histories, and the assistant retains nothing between questions.',
] as const

/* ── Small helpers ───────────────────────────────────────────────────────── */

/** Whole days from a to b, both YYYY-MM-DD. Negative if b is before a. */
export function daysBetween(a: string, b: string): number {
  const ms = Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)
  return Math.round(ms / 86400000)
}

/** Year and ISO week, for counting distinct active weeks. */
export function isoWeekKey(date: string): string {
  const d = new Date(`${date}T00:00:00Z`)
  const day = (d.getUTCDay() + 6) % 7
  d.setUTCDate(d.getUTCDate() - day + 3)
  const firstThursday = new Date(Date.UTC(d.getUTCFullYear(), 0, 4))
  const fday = (firstThursday.getUTCDay() + 6) % 7
  firstThursday.setUTCDate(firstThursday.getUTCDate() - fday + 3)
  const week = 1 + Math.round((d.getTime() - firstThursday.getTime()) / (7 * 86400000))
  return `${d.getUTCFullYear()}-W${String(week).padStart(2, '0')}`
}
