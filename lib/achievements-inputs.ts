/**
 * The one place that assembles a member's milestones from the database.
 *
 * Both the Progress screen and the opt-in seed need the identical set. When
 * they were two call sites with the same four queries copied between them,
 * the seed and the announcement could compute different milestones and a
 * real achievement would fall down the gap.
 */
import { fetchBodyMetrics } from '@/lib/body-metrics'
import { fetchPRs, fetchWorkoutHistory, fetchWeekStreak, type PRRow, type WorkoutHistoryRow } from '@/lib/workout'
import { milestones as build, type Milestone } from '@/lib/milestones'

export async function milestones(userId: string): Promise<Milestone[]> {
  const [metrics, prs, hist, streak] = await Promise.all([
    fetchBodyMetrics(userId).catch(() => []),
    fetchPRs(userId).catch(() => [] as PRRow[]),
    fetchWorkoutHistory(userId, 300).catch(() => [] as WorkoutHistoryRow[]),
    fetchWeekStreak(userId).catch(() => 0),
  ])
  /* A workout row exists the moment a session is OPENED. Ended, and at
     least one set -- the same bar the leaderboard, the week streak and the
     weekly report use. An achievement must come from real training. */
  const real = hist.filter((w) => w.ended_at != null && w.set_count > 0)
  return build({
    workoutCount: real.length,
    firstWorkoutAt: real.length ? (real[real.length - 1].date ?? null) : null,
    prs,
    weekStreak: streak,
    metrics,
  })
}
