import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { foldAssignments, type AssignmentRow } from '@/lib/scheduled-training-rule'
import { rankContenders, windowStart, WINDOW_DAYS, type Contender } from '@/lib/leaderboard'
import { localDateFor, DEFAULT_TIMEZONE } from '@/lib/reminders'

export const runtime = 'nodejs'

/**
 * The board: each member's share of their OWN plan over the last seven
 * days. Authenticated members only.
 *
 * NOBODY IS ON IT UNTIL THEY SAY SO. It used to rank every client by their
 * REAL NAME with no way to decline. Two 2026 studies of physical-activity
 * leaderboards found only 31% and 12% of app users used them at all, and
 * the people who dislike them cite embarrassment and are the likeliest to
 * disengage -- so a board that opts everybody in by default is a retention
 * risk aimed at the members already struggling. It now reads
 * community_profiles.leaderboard_opt_in, which defaults to false, and shows
 * the DISPLAY name; users.name is never read here, so the real-name
 * exposure is gone by construction rather than by narrowing.
 *
 * IT IS NO LONGER A COUNT OF WORKOUTS, which is what this route has said
 * it should become since the day it was written. A raw count ranks by
 * volume, rewards every extra session, puts whoever trains through their
 * rest days on top, and cannot be won by a member on three days a week
 * however perfectly they follow it -- three things the brief forbids
 * outright and one that makes the board a ranking of free time. The rules
 * live in lib/leaderboard.ts, pure, so they are tested by being run.
 *
 * WHAT CHANGES IN PRACTICE. Modelled against production on 27 December,
 * the old board read 22, 10, 5, 5 workouts. The new one reads 5 of 6, 2 of
 * 4 and 1 of 3 -- and the two members tied on 5 workouts separate, because
 * one trained in the last week and one did not.
 *
 * MEMBERS WITH NO LIVE PROGRAM CANNOT BE RANKED and are reported as
 * `unranked` rather than quietly dropped, because silently missing from a
 * list looks like a bug to the person missing from it.
 */
export async function GET() {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const db = createAdminClient() as any

  /* Who agreed to be ranked. Read FIRST, so everything after this is scoped
     to people who chose it; an empty list short-circuits to an empty board
     rather than counting workouts for members who are not on it. */
  const { data: optedIn } = await db
    .from('community_profiles')
    .select('user_id, display_name')
    .eq('leaderboard_opt_in', true)
    .eq('visible', true)

  const eligible = (optedIn ?? []) as { user_id: string; display_name: string | null }[]
  if (eligible.length === 0) {
    return NextResponse.json({ leaders: [], eligible: 0, unranked: 0, windowDays: WINDOW_DAYS })
  }

  const names = new Map(eligible.map((p) => [p.user_id, p.display_name?.trim() || 'Member']))
  const ids = Array.from(names.keys())

  /* Each member's own target, from their live program assignment. Folded
     with the same pure rule the weekly report uses, so the two screens can
     never disagree about what somebody's plan is. Read with the admin
     client because this route has one; lib/scheduled-training.ts is the
     browser-side path to the same rule. */
  const { data: assignments } = await db
    .from('program_assignments')
    .select('user_id, training_days, assigned_at, programs(days_per_week)')
    .in('user_id', ids)
    .is('ended_at', null)
    .order('assigned_at', { ascending: false })
  const targets = foldAssignments((assignments ?? []) as AssignmentRow[])

  /* THE WINDOW IS COMPUTED IN THE COACH'S TIMEZONE, not the server's.
     Vercel runs in UTC, so new Date() here would roll the window over at
     7pm Eastern and quietly move a member's sessions into last week. */
  const today = localDateFor(DEFAULT_TIMEZONE)
  const from = windowStart(today)

  /* A workout counts when it FINISHED and real work was logged in it.
     Neither was checked before, on a ranking shown to everybody: a row
     appears the moment somebody opens a session, so on 24 December one
     client sat above another on two sessions in which nothing was lifted.
     !inner keeps only workouts with at least one non-warm-up set, and
     still returns one row per workout rather than one per set. */
  const { data: workouts } = await db
    .from('workouts')
    .select('user_id, workout_sets!inner(id)')
    .eq('workout_sets.is_warmup', false)
    .in('user_id', ids)
    .gte('date', from)
    .lte('date', today)
    .not('ended_at', 'is', null)

  const counts = new Map<string, number>()
  for (const w of (workouts ?? []) as { user_id: string }[]) {
    counts.set(w.user_id, (counts.get(w.user_id) ?? 0) + 1)
  }

  const contenders: Contender[] = []
  let unranked = 0
  for (const id of ids) {
    const scheduled = targets.get(id)
    /* No live program means no honest denominator. Counted and reported,
       never guessed at -- a made-up target would rank somebody against a
       plan nobody gave them. */
    if (scheduled === undefined) {
      unranked++
      continue
    }
    contenders.push({ userId: id, name: names.get(id) ?? 'Member', completed: counts.get(id) ?? 0, scheduled })
  }

  const TOP_N = 8
  const leaders = rankContenders(contenders, TOP_N)

  return NextResponse.json({ leaders, eligible: eligible.length, unranked, windowDays: WINDOW_DAYS })
}
