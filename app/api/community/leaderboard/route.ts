import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'

export const runtime = 'nodejs'

/**
 * Top members by workouts logged this month. Authenticated members only.
 *
 * NOBODY IS ON THIS BOARD UNTIL THEY SAY SO.
 *
 * It used to rank every client by their REAL NAME with no way to decline.
 * Four of eighteen would have appeared this month, named, to all eighteen.
 * Two 2026 studies of physical-activity leaderboards found only 31% and 12%
 * of app users used them at all, and the people who dislike them cite
 * embarrassment and are the likeliest to disengage -- so a board that opts
 * everybody in by default is a retention risk aimed at the members who are
 * already struggling.
 *
 * Now: community_profiles.leaderboard_opt_in, which defaults to false, and
 * the name shown is the DISPLAY name. users.name is never read here, so the
 * real-name exposure is gone by construction rather than by narrowing.
 *
 * STILL A RAW COUNT, AND THAT IS NOT THE FINAL RULE. The brief asks for
 * consistency as a percentage of SCHEDULED workouts, so that somebody
 * training three days a week can win it, and so extra unscheduled sessions
 * earn nothing. That needs the program-assignment lookup the weekly report
 * also lacks, and it is Phase 2. Until then this is labelled in the UI as
 * what it is -- workouts logged -- rather than dressed up as consistency.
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
  if (eligible.length === 0) return NextResponse.json({ leaders: [], eligible: 0 })

  const names = new Map(eligible.map((p) => [p.user_id, p.display_name?.trim() || 'Member']))
  const now = new Date()
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1).toISOString().slice(0, 10)
  const TOP_N = 8

  /* A workout counts when it FINISHED and something was logged in it.
     Neither was checked, and this is a ranking shown to everybody.

     Measured on 24 Dec 2026, this month's board: d489 sat third with 6 to
     3629's 5. Two of those six were a session with zero sets and one still
     open, so the real order was 3629 third with 5 and d489 fourth with 4. A
     client was placed above another on two sessions in which nothing was
     lifted.

     A row appears the moment somebody opens a session, which is why the
     unfiltered count was never a count of workouts. first-workout-notify
     already learned this -- it refuses to congratulate an empty session --
     and the rule belongs here too, where the output is public.

     !inner keeps only workouts with at least one set, and still returns one
     row per workout rather than one per set, so the tally below is
     unchanged. */
  const { data: workouts } = await db
    .from('workouts')
    .select('user_id, workout_sets!inner(id)')
    .eq('workout_sets.is_warmup', false)
    .in('user_id', Array.from(names.keys()))
    .gte('date', monthStart)
    .not('ended_at', 'is', null)

  const counts = new Map<string, number>()
  for (const w of (workouts ?? []) as { user_id: string }[]) counts.set(w.user_id, (counts.get(w.user_id) ?? 0) + 1)

  /* Ties share a rank. Two people who did the same work are not first and
     second, and showing them that way is a lie a leaderboard does not need
     to tell. */
  const ranked = Array.from(counts.entries())
    .sort((x, y) => y[1] - x[1])
    .slice(0, TOP_N)

  let lastCount = -1
  let lastRank = 0
  const leaders = ranked.map(([id, workouts], i) => {
    if (workouts !== lastCount) {
      lastRank = i + 1
      lastCount = workouts
    }
    return { rank: lastRank, name: names.get(id) ?? 'Member', workouts }
  })

  return NextResponse.json({ leaders, eligible: eligible.length })
}
