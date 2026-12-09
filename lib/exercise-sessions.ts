/**
 * Turning logged sets into session summaries. Pure, and deliberately alone.
 *
 * WHY THIS IS ITS OWN MODULE. This function started inside
 * fetchExerciseHistory in lib/workout.ts, which is the right place for it
 * right up until something other than a browser screen needs it. The outcome
 * measurement in lib/outcomes.ts needs it, because replaying the progression
 * engine over a client's history is only a measurement of the engine clients
 * actually get if the sets are grouped into sessions exactly the way the live
 * path groups them. Grouping by date rather than by workout, or taking the
 * mean rep count rather than the lowest, would produce a number about an
 * engine nobody runs.
 *
 * But lib/workout.ts opens a Supabase client at module load, so importing
 * anything from it drags in a client and fails outright without credentials:
 * a verifier cannot touch it. Rather than copy twenty lines and let the two
 * drift, the shared logic lives here with no imports at all beyond a type, and
 * both sides call it.
 */
import type { ExerciseSession } from '@/lib/workout'

/** One workout's worth of sets on one exercise, before summarising. */
export interface SessionGroup {
  date: string
  rows: Array<{ weight: number | null; reps: number | null; rir: number | null }>
}

/**
 * Summarise grouped sets into sessions, newest first.
 *
 * `perExercise` caps the list, which the live path uses to keep the engine's
 * window at six sessions. The measurement passes no cap, because it wants
 * every session a client has ever logged.
 *
 * The four summary fields each exist for a reason the engine depends on:
 * topWeight and topReps are the heaviest set, lowestReps is where the set
 * actually failed and is what decides whether a session was clean enough to
 * earn load, and rir is the lowest effort rating anybody reported.
 */
export function summariseSessions(
  groups: SessionGroup[],
  perExercise = Number.POSITIVE_INFINITY
): ExerciseSession[] {
  return groups
    .map(({ date, rows }) => {
      const top = rows.reduce((a, b) => (Number(b.weight) > Number(a.weight) ? b : a))
      const reps = rows.map((r) => Number(r.reps) || 0)
      const rirs = rows.map((r) => r.rir).filter((r): r is number => r != null)
      return {
        date,
        topWeight: Number(top.weight) || 0,
        topReps: Number(top.reps) || 0,
        lowestReps: reps.length ? Math.min(...reps) : 0,
        sets: rows.length,
        rir: rirs.length ? Math.min(...rirs) : null,
      }
    })
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, perExercise)
}
