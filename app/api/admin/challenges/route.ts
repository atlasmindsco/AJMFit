import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { isTrainer, roleOf } from '@/lib/api-auth'
import { createAdminClient } from '@/lib/supabase/admin'
import { readJsonBody } from '@/lib/request-body'
import { isGoalType, MAX_GOAL_PERCENT, MIN_WINDOW_DAYS, daysBetween } from '@/lib/challenges'

export const runtime = 'nodejs'

/**
 * Creating, publishing and retiring a challenge. Trainer only.
 *
 * WHY A MEMBER CAN NEVER REACH THIS. "Do not allow ordinary members to
 * impersonate administrators or coaches." The row level security policy on
 * community_challenges already restricts writes to is_trainer(), so this
 * guard is the second layer, not the only one.
 *
 * NOTHING IS VISIBLE UNTIL IT IS PUBLISHED. A challenge is created as a
 * draft and stays invisible to members until published_at is set, because
 * the brief says not to release unfinished social functionality and a
 * half-written challenge with people already in it cannot be taken back.
 *
 * THE GOAL IS CHECKED HERE AND IN THE DATABASE. The CHECK constraint is
 * what actually makes a weight-loss challenge unstorable; this gives the
 * trainer a readable refusal instead of a constraint violation.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const untyped = (c: unknown) => c as any

export async function GET() {
  const supabase = await createClient()
  const { data: auth } = await supabase.auth.getUser()
  if (!isTrainer(auth?.user, roleOf(auth?.user))) {
    return NextResponse.json({ error: 'forbidden' }, { status: 403 })
  }
  const admin = createAdminClient()
  const { data, error } = await untyped(admin)
    .from('community_challenges')
    .select('id, title, description, starts_on, ends_on, goal_type, goal_percent, published_at, created_at')
    .order('starts_on', { ascending: false })
    .limit(50)
  if (error) return NextResponse.json({ error: 'unavailable' }, { status: 503 })

  /* How many have joined each one, so the trainer can see whether anybody
     is in it before deciding anything. */
  const ids = ((data ?? []) as Array<{ id: string }>).map((c) => c.id)
  const counts = new Map<string, number>()
  if (ids.length) {
    const { data: parts } = await untyped(admin)
      .from('challenge_participants')
      .select('challenge_id')
      .in('challenge_id', ids)
    for (const p of (parts ?? []) as Array<{ challenge_id: string }>) {
      counts.set(p.challenge_id, (counts.get(p.challenge_id) ?? 0) + 1)
    }
  }
  return NextResponse.json({
    challenges: ((data ?? []) as Array<Record<string, unknown>>).map((c) => ({
      ...c,
      participants: counts.get(c.id as string) ?? 0,
    })),
  })
}

export async function POST(request: Request) {
  const supabase = await createClient()
  const { data: auth } = await supabase.auth.getUser()
  if (!isTrainer(auth?.user, roleOf(auth?.user))) {
    return NextResponse.json({ error: 'forbidden' }, { status: 403 })
  }

  const parsed = await readJsonBody(request)
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: parsed.status })
  const b = parsed.json as Record<string, unknown>
  const admin = createAdminClient()

  /* Publishing or retiring an existing one. */
  if (typeof b.id === 'string') {
    const publish = b.publish
    if (publish !== true && publish !== false) {
      return NextResponse.json({ error: 'publish must be true or false' }, { status: 400 })
    }
    const { error } = await untyped(admin)
      .from('community_challenges')
      .update({ published_at: publish ? new Date().toISOString() : null })
      .eq('id', b.id)
    if (error) return NextResponse.json({ error: 'unavailable' }, { status: 503 })
    return NextResponse.json({ ok: true, published: publish })
  }

  const title = typeof b.title === 'string' ? b.title.trim() : ''
  const description = typeof b.description === 'string' ? b.description.trim() : ''
  const startsOn = typeof b.startsOn === 'string' ? b.startsOn : ''
  const endsOn = typeof b.endsOn === 'string' ? b.endsOn : ''
  const goalType = typeof b.goalType === 'string' ? b.goalType : ''
  const goalPercent = typeof b.goalPercent === 'number' ? Math.round(b.goalPercent) : null

  if (title.length < 3 || title.length > 80) {
    return NextResponse.json({ error: 'A title needs 3 to 80 characters.' }, { status: 400 })
  }
  if (description.length > 500) {
    return NextResponse.json({ error: 'The description is too long.' }, { status: 400 })
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(startsOn) || !/^\d{4}-\d{2}-\d{2}$/.test(endsOn)) {
    return NextResponse.json({ error: 'Both dates are needed.' }, { status: 400 })
  }
  const days = daysBetween(startsOn, endsOn)
  if (days < MIN_WINDOW_DAYS) {
    return NextResponse.json(
      { error: `A challenge runs at least ${MIN_WINDOW_DAYS} days. This one is ${days}.` },
      { status: 400 },
    )
  }
  if (!isGoalType(goalType)) {
    /* The refusal names what IS allowed rather than only what is not, so
       the answer to "why can I not run a weight-loss challenge" is in the
       same sentence as the refusal. */
    return NextResponse.json(
      {
        error:
          'A challenge can measure how much of your own plan you finish, or whether you trained every week. It cannot measure weight, calories, workout length or total volume.',
      },
      { status: 400 },
    )
  }
  if (goalType === 'plan_completion') {
    if (goalPercent == null || goalPercent < 1 || goalPercent > MAX_GOAL_PERCENT) {
      return NextResponse.json(
        { error: `Set a target between 1 and ${MAX_GOAL_PERCENT} percent of their plan.` },
        { status: 400 },
      )
    }
  } else if (goalPercent != null) {
    return NextResponse.json(
      { error: 'Training every week has no percentage to set.' },
      { status: 400 },
    )
  }

  const { data, error } = await untyped(admin)
    .from('community_challenges')
    .insert({
      title,
      description: description || null,
      starts_on: startsOn,
      ends_on: endsOn,
      goal_type: goalType,
      goal_percent: goalType === 'plan_completion' ? goalPercent : null,
      created_by: auth!.user!.id,
      /* Created as a DRAFT, always. Publishing is a second, deliberate act. */
      published_at: null,
    })
    .select('id')
    .single()
  if (error) return NextResponse.json({ error: 'unavailable' }, { status: 503 })
  return NextResponse.json({ ok: true, id: data?.id ?? null, published: false })
}
