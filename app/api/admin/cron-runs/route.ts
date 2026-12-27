import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { isTrainer, roleOf } from '@/lib/api-auth'
import { createAdminClient } from '@/lib/supabase/admin'

export const runtime = 'nodejs'
/* Health, not history: never serve this from a cache, or the dashboard will
   cheerfully report yesterday's answer about whether something ran today. */
export const dynamic = 'force-dynamic'

/**
 * The last fortnight of daily-job runs. Trainer-only.
 *
 * WHY THIS ROUTE EXISTS, rather than the dashboard reading the table.
 * `cron_runs` has row level security enabled and no policy on it at all —
 * 20261004_communication_signals.sql turns RLS on and only drops a policy,
 * never creating one. That is correct and should stay: the service role
 * bypasses RLS, so the cron endpoints write their rows, and nothing else can
 * read them.
 *
 * The cost was that the coach's own dashboard could not read them either. It
 * fetched the table with the browser client, got zero rows every time, and
 * `cronHealth` turned that into "digest has never run · reminders has never
 * run" — a red banner on the first screen of the portal, permanently, while
 * all three jobs were running on schedule.
 *
 * That is worse than having no alarm. lib/cron-health.ts exists because the
 * jobs really did stop once, silently, for five weeks; an alarm that is always
 * on teaches the only person who reads it to scroll past the one time it means
 * something.
 *
 * So the read moves to the server, where the service key is allowed to answer
 * and the trainer check decides who may ask. The RLS policy is untouched.
 */
export async function GET() {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  const role = roleOf(user)
  if (!isTrainer(user, role)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const db = createAdminClient() as any
  const since = new Date(Date.now() - 14 * 86400000).toISOString()
  const { data, error } = await db
    .from('cron_runs')
    .select('job, ran_at, ok')
    .gte('ran_at', since)
    .order('ran_at', { ascending: false })

  if (error) {
    /* Say so rather than returning an empty list. An empty list is a
       meaningful answer here — it means nothing ran — and a failed read must
       never be able to impersonate it. That confusion is the whole reason
       this route was needed. */
    return NextResponse.json({ error: 'Could not read job history' }, { status: 500 })
  }

  return NextResponse.json({ runs: data ?? [] })
}
