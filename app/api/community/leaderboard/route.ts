import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'

export const runtime = 'nodejs'

/** Top members by workouts logged this month. Authenticated members only. */
export async function GET() {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const db = createAdminClient() as any
  const now = new Date()
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1).toISOString().slice(0, 10)

  const TOP_N = 8

  /* A workout counts when it FINISHED and something was logged in it.
     Neither was checked, and this is a ranking shown by name to everybody.

     Measured on 24 Dec 2026, this month's board: d489 sat third with 6 to
     3629's 5. Two of those six were a session with zero sets and one still
     open, so the real order was 3629 third with 5 and d489 fourth with 4. A
     client was placed above another on two sessions in which nothing was
     lifted.

     A row appears the moment somebody opens a session, which is why the
     unfiltered count was never a count of workouts. first-workout-notify
     already learned this -- it refuses to congratulate an empty session -- and
     the rule belongs here too, where the output is public.

     !inner keeps only workouts with at least one set, and still returns one
     row per workout rather than one per set, so the tally below is unchanged. */
  const { data: workouts } = await db
    .from('workouts')
    .select('user_id, workout_sets!inner(id)')
    .gte('date', monthStart)
    .not('ended_at', 'is', null)
  const counts = new Map<string, number>()
  for (const w of (workouts ?? []) as { user_id: string }[]) counts.set(w.user_id, (counts.get(w.user_id) ?? 0) + 1)

  /* Rank on ids, THEN fetch only the names that will actually be returned.

     This used to read every row of `users` -- all eighteen names -- through
     the admin client, which bypasses row-level security, and then throw all
     but eight away. The response was correct; the exposure was not. Anything
     that ever saw this function mid-flight -- a log line, an error reporter,
     a later edit returning more of the map -- saw the whole client roster.

     Narrowed so the blast radius matches the output: at most TOP_N names are
     read, and the names read are exactly the names sent. */
  const ranked = Array.from(counts.entries())
    .sort((x, y) => y[1] - x[1])
    .slice(0, TOP_N)

  const { data: users } = ranked.length
    ? await db.from('users').select('id, name').in('id', ranked.map(([id]) => id))
    : { data: [] as { id: string; name: string }[] }
  const names = new Map((users ?? []).map((u: { id: string; name: string }) => [u.id, u.name]))

  const leaders = ranked.map(([id, workouts]) => ({ name: (names.get(id) as string) ?? 'Member', workouts }))

  return NextResponse.json({ leaders })
}
