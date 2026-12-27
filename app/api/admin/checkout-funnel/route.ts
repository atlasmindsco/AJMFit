import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { isTrainer, roleOf } from '@/lib/api-auth'
import { createAdminClient } from '@/lib/supabase/admin'

export const runtime = 'nodejs'
/* Never cached. The whole value of this card is that it is current: a stale
   answer to "is anybody failing to buy right now" is worse than no answer. */
export const dynamic = 'force-dynamic'

/**
 * Buy-button clicks and what became of them. Trainer-only.
 *
 * WHY A ROUTE AND NOT A TABLE READ. `checkout_attempts` has RLS with a
 * trainer-only policy, so the browser client would in principle work — but the
 * whole reason this data has never been looked at is that reading it required
 * something nobody was going to do. Server-side with the service key behind an
 * explicit role check has no such failure mode, and it keeps "how many people
 * are abandoning checkout" off the public API surface entirely, which the
 * table's own migration comment asks for.
 *
 * Returns rows, not conclusions. The judgement lives in lib/checkout-funnel.ts
 * where it can be tested without a database; this route's only job is to fetch
 * the four fields that judgement needs. user_agent and referer are
 * deliberately not among them: they are for the ops report, and a visitor's
 * browser string has no business being sent to a browser.
 */
export async function GET(request: Request) {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  const role = roleOf(user)
  if (!isTrainer(user, role)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  /* Clamped. A hand-edited query string should not be able to ask for a scan
     of the whole table, and no window beyond a year says anything useful
     about a checkout that is being changed. */
  const asked = Number(new URL(request.url).searchParams.get('days') ?? 30)
  const days = Number.isFinite(asked) ? Math.min(Math.max(Math.round(asked), 1), 365) : 30

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const db = createAdminClient() as any
  const since = new Date(Date.now() - days * 86400000).toISOString()
  const { data, error } = await db
    .from('checkout_attempts')
    .select('created_at, flow, looks_like_bot, outcome')
    .gte('created_at', since)
    .order('created_at', { ascending: false })

  if (error) {
    /* Say so rather than returning an empty list. "Nobody clicked Buy" is a
       real and meaningful answer here, and a failed read must never be able to
       impersonate it — the dashboard would quietly report a healthy funnel
       while the table was unreachable. */
    return NextResponse.json({ error: 'Could not read checkout history' }, { status: 500 })
  }

  return NextResponse.json({ days, attempts: data ?? [] })
}
