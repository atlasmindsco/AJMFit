import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { foldAssignments, type AssignmentRow } from '@/lib/scheduled-training-rule'
import {
  progressOf,
  hasCompleted,
  phaseOf,
  scheduledOver,
  weeksBetween,
  weekIndexOf,
  isVisibleToMembers,
  type Challenge,
  type GoalType,
} from '@/lib/challenges'
import { localDateFor, DEFAULT_TIMEZONE } from '@/lib/reminders'
import { readJsonBody } from '@/lib/request-body'

export const runtime = 'nodejs'

/**
 * Published challenges, and how the caller is doing in each.
 *
 * EVERY NUMBER HERE IS COMPUTED ON THE SERVER. "Never trust client-generated
 * leaderboard scores or achievement calculations" -- so the browser is told
 * its standing and is never asked for it. Nothing in the request body can
 * influence a count.
 *
 * A MEMBER ONLY EVER SEES A PUBLISHED CHALLENGE. Enforced by the row level
 * security policy and again here, because "do not release unfinished social
 * functionality to production" is worth two layers.
 *
 * COUNTS USE THE SAME BAR AS EVERYTHING ELSE: ended, at least one set, and
 * no warm-ups. A workouts row exists the moment a session is opened, and 18
 * of 171 "completed" workouts had no sets in them.
 */

/* The generated Supabase types predate these two tables. Narrowed to the
   writes that need it rather than casting the whole client, so every read
   above keeps its checking. Same approach as lib/community.ts. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const untyped = (c: unknown) => c as any

interface ChallengeRow {
  id: string
  title: string
  description: string | null
  starts_on: string
  ends_on: string
  goal_type: GoalType
  goal_percent: number | null
  published_at: string | null
}

export async function GET() {
  const supabase = await createClient()
  const { data: auth } = await supabase.auth.getUser()
  if (!auth?.user) return NextResponse.json({ error: 'unauthorized' }, { status: 401 })
  const me = auth.user.id

  const { data: rows, error } = await supabase
    .from('community_challenges')
    .select('id, title, description, starts_on, ends_on, goal_type, goal_percent, published_at')
    .not('published_at', 'is', null)
    .order('starts_on', { ascending: false })
    .limit(20)
  if (error) return NextResponse.json({ error: 'unavailable' }, { status: 503 })

  /* Belt and braces: the policy already filters this, and a published_at of
     null must never reach a member even if the policy is ever loosened. */
  const challenges = ((rows ?? []) as ChallengeRow[]).filter((r) =>
    isVisibleToMembers({ publishedAt: r.published_at }),
  )
  if (challenges.length === 0) return NextResponse.json({ challenges: [] })

  const { data: joinedRows } = await supabase
    .from('challenge_participants')
    .select('challenge_id, completed')
    .eq('user_id', me)
  const joined = new Map<string, boolean | null>(
    ((joinedRows ?? []) as Array<{ challenge_id: string; completed: boolean | null }>).map((r) => [
      r.challenge_id,
      r.completed,
    ]),
  )

  /* How many sessions a week this member's own plan calls for. The admin
     client reads program_assignments because a member cannot see their own
     assignment row under RLS; nothing from it is returned except the
     caller's own number. */
  const admin = createAdminClient()
  const { data: assignRows } = await admin
    .from('program_assignments')
    .select('user_id, assigned_at, programs(days_per_week), training_days')
    .eq('user_id', me)
    .is('ended_at', null)
    .order('assigned_at', { ascending: false })
  const perWeek = foldAssignments((assignRows ?? []) as AssignmentRow[]).get(me)

  const today = localDateFor(DEFAULT_TIMEZONE)

  /* One read for the whole span rather than one per challenge. */
  const earliest = challenges.reduce((a, c) => (c.starts_on < a ? c.starts_on : a), challenges[0].starts_on)
  const { data: workoutRows, error: wErr } = await supabase
    .from('workouts')
    .select('date, workout_sets!inner(id)')
    .eq('user_id', me)
    .eq('workout_sets.is_warmup', false)
    .not('ended_at', 'is', null)
    .gte('date', earliest)
    .lte('date', today)
    .limit(1, { foreignTable: 'workout_sets' })
    .limit(500)
  /* supabase-js RETURNS its errors. A failed read is "unknown", never
     "zero" -- reporting zero would tell somebody they have done nothing. */
  if (wErr) return NextResponse.json({ error: 'unavailable' }, { status: 503 })
  const dates = ((workoutRows ?? []) as Array<{ date: string }>).map((w) => w.date)

  const out = challenges.map((c) => {
    const shaped: Challenge = {
      id: c.id,
      title: c.title,
      startsOn: c.starts_on,
      endsOn: c.ends_on,
      goalType: c.goal_type,
      goalPercent: c.goal_percent,
      publishedAt: c.published_at,
    }
    /* Clipped at today: a running challenge is measured on what has
       happened, not on the days still to come. */
    const until = c.ends_on < today ? c.ends_on : today
    const inWindow = dates.filter((d) => d >= c.starts_on && d <= until)
    const weeksTotal = weeksBetween(c.starts_on, c.ends_on)
    const standing = {
      completed: inWindow.length,
      scheduled: scheduledOver(perWeek, c.starts_on, c.ends_on) ?? 0,
      /* Seven-day blocks from the challenge start, the same unit
         weeksBetween counts, so "5 of 4 weeks" cannot happen. */
      weeksTrained: new Set(
        inWindow.map((d) => weekIndexOf(c.starts_on, d, c.ends_on)).filter((n) => n != null),
      ).size,
      weeksTotal,
    }
    const isIn = joined.has(c.id)
    return {
      id: c.id,
      title: c.title,
      description: c.description,
      startsOn: c.starts_on,
      endsOn: c.ends_on,
      goalType: c.goal_type,
      goalPercent: c.goal_percent,
      phase: phaseOf(shaped, today),
      joined: isIn,
      /* No standing at all for somebody who has not joined -- a challenge
         they are not in is an invitation, not a scoreboard. */
      progress: isIn ? progressOf(shaped, standing) : null,
      completed: isIn ? joined.get(c.id) ?? hasCompleted(shaped, standing) : null,
      /* Named rather than silently zeroed: five of eighteen members have no
         live program, and "0 of 0" reads like a bug to the person it is
         shown to. */
      hasPlan: perWeek != null,
      sessions: isIn && perWeek != null ? { done: standing.completed, of: standing.scheduled } : null,
      weeks: isIn ? { trained: standing.weeksTrained, of: weeksTotal } : null,
    }
  })

  return NextResponse.json({ challenges: out })
}

/**
 * Join or leave. Nothing else: a member cannot write a score, a completion
 * or anybody else's row.
 */
export async function POST(request: Request) {
  const supabase = await createClient()
  const { data: auth } = await supabase.auth.getUser()
  if (!auth?.user) return NextResponse.json({ error: 'unauthorized' }, { status: 401 })
  const me = auth.user.id

  const parsed = await readJsonBody(request)
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: parsed.status })
  const body = parsed.json as { challengeId?: unknown; join?: unknown }
  const challengeId = typeof body.challengeId === 'string' ? body.challengeId : null
  const join = body.join === true
  if (!challengeId) return NextResponse.json({ error: 'challengeId required' }, { status: 400 })

  /* The challenge has to exist and be published. Joining a draft would let
     a member find one by guessing an id. */
  const { data: c } = await supabase
    .from('community_challenges')
    .select('id, published_at, ends_on')
    .eq('id', challengeId)
    .maybeSingle()
  if (!c || !isVisibleToMembers({ publishedAt: (c as ChallengeRow).published_at })) {
    return NextResponse.json({ error: 'not found' }, { status: 404 })
  }

  if (!join) {
    const { error } = await supabase
      .from('challenge_participants')
      .delete()
      .eq('challenge_id', challengeId)
      .eq('user_id', me)
    if (error) return NextResponse.json({ error: 'unavailable' }, { status: 503 })
    return NextResponse.json({ joined: false })
  }

  /* user_id is the AUTHENTICATED caller, never a value from the body. */
  const { error } = await untyped(supabase)
    .from('challenge_participants')
    .upsert({ challenge_id: challengeId, user_id: me }, { onConflict: 'challenge_id,user_id' })
  if (error) return NextResponse.json({ error: 'unavailable' }, { status: 503 })
  return NextResponse.json({ joined: true })
}
