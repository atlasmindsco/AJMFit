/**
 * The coaching signals the app works out and then keeps to itself.
 *
 * The progression engine decides, every time a client opens an exercise,
 * whether that lift is climbing, flat or going backwards. Two of its verdicts
 * are the moments a coach earns their fee:
 *
 *   cut_back        — this lift has gone backwards three sessions running
 *   change_exercise — stuck at the same weight for several sessions AND
 *                     reporting nothing left in the tank, which is the
 *                     difference between an effort problem and a real plateau
 *
 * Both are computed. Both produce a sentence for the client. Neither has ever
 * reached Anthony, so the one client who turns up reliably and gets nowhere is
 * also the one client no surface in the app flags — every obvious number about
 * them looks fine.
 *
 * This runs the same engine over the same history, server-side, so the verdicts
 * can be ranked on the coach dashboard.
 */

import { nextTarget, parseRepRange, type ExperienceLevel, type ProgressionGoal } from '@/lib/progression'
import { repRunaway } from '@/lib/outcomes'
import type { ExerciseSession } from '@/lib/workout'

export interface StalledLift {
  exerciseName: string
  /** 'cut_back' | 'change_exercise' */
  verdict: string
  /** The engine's own sentence, so the coach reads what the client read. */
  text: string
  /** Most recent top set, for context in a list. */
  lastWeight: number
  lastReps: number
  /** Days since that session. */
  daysSince: number
}

/** Only these two verdicts are worth a coach's attention. */
const COACH_VERDICTS = new Set(['cut_back', 'change_exercise'])

export interface StallInput {
  /** Exercise name to its sessions, newest first. */
  history: Record<string, ExerciseSession[]>
  /** The rep range each exercise is prescribed at, when known. */
  prescriptions?: Record<string, string>
  level?: ExperienceLevel
  goal?: ProgressionGoal
  bodyWeightLb?: number | null
}

/**
 * Lifts that need a decision, worst first.
 *
 * A lift nobody has touched in a fortnight is not a stall, it is part of a
 * quiet client, and that is already a separate and louder signal.
 *
 * Thirteen days rather than a rounder number because the progression engine
 * treats a 14-day gap as a layoff and returns `returning` for anything older,
 * which can never be `cut_back` or `change_exercise`. Setting this any higher
 * would silently filter to nothing. Tested, because the first version used 21
 * and found no stalls at all between days 14 and 21.
 */
const STALE_AFTER_DAYS = 13

export function stalledLifts(input: StallInput): StalledLift[] {
  const { history, prescriptions = {}, level = 'beginner', goal = 'muscle', bodyWeightLb = null } = input
  const out: StalledLift[] = []

  for (const [exerciseName, sessions] of Object.entries(history)) {
    const latest = sessions[0]
    if (!latest) continue

    const daysSince = Math.max(
      0,
      Math.round((Date.now() - Date.parse(latest.date + 'T00:00:00')) / 86400000)
    )
    if (daysSince > STALE_AFTER_DAYS) continue

    // Without the real prescription the engine cannot tell "topped the range"
    // from "still climbing", so the two verdicts we want would never fire
    // correctly. 8-10 is the most common range in the library and the least
    // wrong default.
    const reps = prescriptions[exerciseName] ?? '8-10'

    const t = nextTarget(
      exerciseName,
      reps,
      { goal, level, daysSinceLast: daysSince, bodyWeightLb },
      sessions
    )
    if (!t || !COACH_VERDICTS.has(t.verdict)) continue

    out.push({
      exerciseName,
      verdict: t.verdict,
      text: t.text,
      lastWeight: latest.topWeight,
      lastReps: latest.topReps,
      daysSince,
    })
  }

  // A lift going backwards outranks one that is merely stuck, and within each,
  // the one trained most recently is the one still happening.
  const rank = (v: string) => (v === 'cut_back' ? 0 : 1)
  return out.sort((a, b) => rank(a.verdict) - rank(b.verdict) || a.daysSince - b.daysSince)
}

/* ── The third signal: advice that cannot be taken ───────────────────────── */

/**
 * A lift whose load has not moved for several sessions while every set runs
 * far past the prescribed range.
 *
 * WHY THIS NEEDED A THIRD SIGNAL AT ALL. The two verdicts above cannot see
 * this client, for a precise reason: the engine calls a lift stuck when the
 * weight is flat AND the reps are flat. These reps are not flat. They climb
 * every week, past the top of the range and then well past it, so the client
 * reads as progressing while the load never moves.
 *
 * Found by replaying the engine over every logged session for brief section
 * 24. One client had ten exercises in this state. His tricep extension:
 * 20 lb for thirty reps, then forty, then thirty-five, against a prescription
 * of twelve to fifteen, with the engine naming 25 lb twelve sessions running.
 * He never took it once. The likeliest reason is that he trains at home and
 * 20 lb is the heaviest pair he owns, which no amount of repeating the
 * instruction will change.
 *
 * Forty reps of a twelve-to-fifteen prescription is not the programme being
 * followed, and it is not a rep-range problem either -- it is a load problem
 * wearing a rep-range costume. What to do about it is a coaching decision
 * (smaller jumps, a different exercise, or asking what equipment they own),
 * which is why this reports and does not act.
 */
export const REP_RUNAWAY = 'rep_runaway'

export interface RunawayLift extends StalledLift {
  /** The range they were actually prescribed, e.g. "12-15". */
  prescribed: string
  /** Worst lowest-rep count across the flat sessions: how far over they went. */
  worstLowestReps: number
  /** How many consecutive recent sessions sat at this load. */
  flatSessions: number
}

export function runawayLifts(input: StallInput): RunawayLift[] {
  const { history, prescriptions = {}, level = 'beginner', goal = 'muscle', bodyWeightLb = null } = input
  const out: RunawayLift[] = []

  for (const [exerciseName, sessions] of Object.entries(history)) {
    const latest = sessions[0]
    if (!latest) continue

    const daysSince = Math.max(
      0,
      Math.round((Date.now() - Date.parse(latest.date + 'T00:00:00')) / 86400000)
    )
    if (daysSince > STALE_AFTER_DAYS) continue

    /*
     * THE REAL PRESCRIPTION OR NOTHING, with no default.
     *
     * stalledLifts above falls back to '8-10' when it does not know, which is
     * defensible there: the fallback makes the engine's verdict approximate.
     * Here it would manufacture the signal outright. This whole measurement is
     * "reps running past the range", so guessing the range guesses the answer
     * -- against a default of 8-10, anyone correctly working a prescribed
     * 12-15 would be flagged for doing exactly as they were told. A lift whose
     * prescription is unknown is skipped and stays invisible, which is the
     * right failure: a missed warning costs less than a false one, because a
     * coach who gets told a compliant client is non-compliant stops reading
     * the warnings.
     */
    const reps = prescriptions[exerciseName]
    if (!reps) continue
    const range = parseRepRange(reps)
    if (!range) continue

    const run = repRunaway(sessions, range.max)
    if (!run) continue

    // What the client was actually told, so the coach reads the instruction
    // that was not followed rather than a description of it.
    const t = nextTarget(
      exerciseName,
      reps,
      { goal, level, daysSinceLast: daysSince, bodyWeightLb },
      sessions
    )

    out.push({
      exerciseName,
      verdict: REP_RUNAWAY,
      text: t?.text ?? '',
      lastWeight: latest.topWeight,
      lastReps: latest.topReps,
      daysSince,
      prescribed: reps,
      worstLowestReps: run.worstLowestReps,
      flatSessions: run.sessions,
    })
  }

  // Furthest past the prescription first: that is the one least likely to be
  // doing the programme at all.
  return out.sort((a, b) => b.worstLowestReps - a.worstLowestReps || a.daysSince - b.daysSince)
}

/**
 * Rank across all three signals, for a coach list that mixes them.
 *
 * A lift going backwards outranks everything. A runaway outranks a plain
 * stall because the app is actively issuing an instruction that is not being
 * followed, so every week it goes unnoticed is a week of advice wasted; a
 * stall is at least honestly stuck.
 */
export function signalRank(verdict: string): number {
  if (verdict === 'cut_back') return 0
  if (verdict === REP_RUNAWAY) return 1
  return 2
}

/**
 * Group raw set rows into per-client, per-exercise session histories.
 *
 * Shaped the same way the progression engine already expects, so the coach side
 * and the client side read the identical thing. Intensity sets are excluded for
 * the same reason the engine excludes them: a drop set is not a working set and
 * reading it as one makes every exercise look like it went backwards.
 */
export function historyFromSets(
  rows: Array<{
    user_id: string
    exercise_name: string
    weight: number | string | null
    reps: number | string | null
    rir: number | null
    workout_id: string
    is_intensity_set?: boolean | null
  }>,
  dateOfWorkout: Record<string, string>
): Record<string, Record<string, ExerciseSession[]>> {
  const byUser: Record<string, Record<string, Record<string, Array<{ w: number; r: number; rir: number | null }>>>> = {}

  for (const row of rows) {
    if (row.is_intensity_set) continue
    const w = Number(row.weight)
    const r = Number(row.reps)
    if (!Number.isFinite(w) || !Number.isFinite(r) || w <= 0 || r <= 0) continue
    const date = dateOfWorkout[row.workout_id]
    if (!date) continue
    const byExercise = (byUser[row.user_id] ??= {})
    const byDate = (byExercise[row.exercise_name] ??= {})
    ;(byDate[date] ??= []).push({ w, r, rir: row.rir })
  }

  const out: Record<string, Record<string, ExerciseSession[]>> = {}
  for (const [userId, byExercise] of Object.entries(byUser)) {
    const perExercise: Record<string, ExerciseSession[]> = {}
    for (const [exercise, byDate] of Object.entries(byExercise)) {
      perExercise[exercise] = Object.entries(byDate)
        .sort((a, b) => b[0].localeCompare(a[0]))
        .map(([date, sets]) => {
          const top = sets.reduce((best, s) => (s.w > best.w ? s : best))
          return {
            date,
            topWeight: top.w,
            topReps: top.r,
            lowestReps: Math.min(...sets.map((s) => s.r)),
            rir: top.rir,
          } as ExerciseSession
        })
    }
    out[userId] = perExercise
  }
  return out
}

/** One line for the dashboard, naming the lift rather than the verdict. */
export function stallSummary(lifts: StalledLift[]): string | null {
  if (lifts.length === 0) return null
  const first = lifts[0]
  // Three verdicts now, so the two-way conditional this used to be would have
  // called a runaway a plain stall -- the one thing it is not.
  const what =
    first.verdict === 'cut_back' ? 'going backwards'
    : first.verdict === REP_RUNAWAY ? 'stuck, reps over target'
    : 'stuck'
  if (lifts.length === 1) return `${first.exerciseName} ${what} at ${first.lastWeight} lb`
  return `${first.exerciseName} ${what}, +${lifts.length - 1} more`
}
