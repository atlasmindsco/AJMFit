/**
 * How many sessions a week a client is actually meant to do.
 *
 * WHY THIS EXISTS. The weekly report has been able to say "3 of 4 sessions"
 * since it was built -- buildWeeklyReport takes workoutsScheduled and uses
 * it -- but the only caller passed null, with a comment saying the target
 * "lives behind a program assignment lookup this screen does not do". So
 * every client has been reading "3 sessions" with nothing to measure it
 * against. This is that lookup.
 *
 * IT IS ALSO WHAT MAKES A FAIR LEADERBOARD POSSIBLE. Ranking members by raw
 * workout count rewards whoever trains most, which the community brief
 * forbids outright: no ranking by excessive training volume, no rewarding
 * unnecessary additional workouts, no rewarding ignored rest days. The only
 * honest comparison between a client on three days and a client on six is
 * how much of their OWN plan each one did, which needs a denominator.
 *
 * NULL IS A REAL ANSWER AND MUST SURVIVE. Five of eighteen clients have no
 * live program assignment, so there is no number to report for them. Every
 * caller has to keep handling null rather than falling back to a guess: a
 * made-up denominator would tell somebody they missed sessions that were
 * never prescribed. That is worse than saying nothing, which is what the
 * report already does well.
 */
import { supabase } from '@/lib/supabase'
/* The rule itself lives in a file with no imports so verifiers can load it
   without credentials. Re-exported here so callers need only one import. */
import { scheduledFrom, daysPerWeekOf, foldAssignments, type AssignmentRow } from '@/lib/scheduled-training-rule'

export { scheduledFrom, foldAssignments, MIN_PER_WEEK, MAX_PER_WEEK } from '@/lib/scheduled-training-rule'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any

/** The live assignment for one client, or null if they have no plan. */
export async function fetchScheduledPerWeek(userId: string): Promise<number | null> {
  const { data, error } = await db
    .from('program_assignments')
    .select('training_days, assigned_at, programs(days_per_week)')
    .eq('user_id', userId)
    .is('ended_at', null)
    .order('assigned_at', { ascending: false })
    .limit(1)
  /* supabase-js RETURNS its errors rather than throwing. A failed read is
     "we do not know", not "zero sessions scheduled". */
  if (error || !data || data.length === 0) return null
  const row = data[0] as AssignmentRow
  return scheduledFrom(row.training_days, daysPerWeekOf(row))
}

/**
 * The same thing for many clients at once, which is what a leaderboard
 * needs. One query, not one per member.
 *
 * Clients with no live assignment are simply absent from the map rather
 * than present with a zero, so a caller that forgets to handle the gap gets
 * undefined and not a number that reads like a real target.
 */
export async function fetchScheduledPerWeekFor(userIds: string[]): Promise<Map<string, number>> {
  const out = new Map<string, number>()
  if (userIds.length === 0) return out
  const { data, error } = await db
    .from('program_assignments')
    .select('user_id, training_days, assigned_at, programs(days_per_week)')
    .in('user_id', userIds)
    .is('ended_at', null)
    .order('assigned_at', { ascending: false })
  if (error || !data) return out
  /* Ordered newest first; foldAssignments takes the first one it sees for
     each client and leaves a client with no usable target OUT of the map
     rather than in it with a zero. That rule is pure and tested by running
     it, not by reading this file. */
  return foldAssignments(data as AssignmentRow[])
}
