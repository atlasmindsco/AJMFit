import { currentSubscription } from '@/lib/current-subscription'
import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { DAYS_TO_SPLIT, isValidSplitForDays, type BlueprintGoal, type BlueprintLocation } from '@/lib/blueprint'

export const runtime = 'nodejs'

const GOALS: BlueprintGoal[] = ['muscle', 'strength', 'lean_out']
const LOCATIONS: BlueprintLocation[] = ['gym', 'home']

/** Matches the check constraint on users.training_experience. */
type Experience = 'new' | 'returning' | 'consistent'
const EXPERIENCES: Experience[] = ['new', 'returning', 'consistent']

/**
 * Blueprint self-assign. A Blueprint client picks Goal + Days/week + Location;
 * we resolve the matching pre-made template and assign it to them. Runs with the
 * service role because RLS lets only the trainer write program_assignments — we
 * gate it here by confirming the caller is a Blueprint-tier member and the
 * target program is a blueprint template.
 */
export async function POST(request: Request) {
  // 1. Who's calling?
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  // 2. Validate input.
  let goal: string, location: string, days: number, splitKey: string | undefined
  let trainingDays: unknown = null
  let experience: Experience | null = null
  // Null means not asked, and lib/equipment.ts reads that as YES. Only an
  // explicit false ever substitutes anything.
  let hasBench: boolean | null = null
  try {
    const body = (await request.json()) as { goal?: string; location?: string; days?: number; splitKey?: string; trainingDays?: unknown; experience?: unknown; hasBench?: unknown }
    goal = String(body.goal)
    location = String(body.location)
    days = Number(body.days)
    splitKey = body.splitKey
    trainingDays = Array.isArray(body.trainingDays) ? body.trainingDays : null
    // Only the three the column allows. Anything else is dropped rather than
    // rejected: a bad value here should not cost somebody their program.
    experience = EXPERIENCES.includes(body.experience as Experience)
      ? (body.experience as Experience)
      : null
    hasBench = typeof body.hasBench === 'boolean' ? body.hasBench : null
  } catch {
    return NextResponse.json({ error: 'Invalid request' }, { status: 400 })
  }

  // The client sends the split it picked; anything that is not a real option
  // for that day count falls back to the recommended one rather than being
  // trusted. The old shape mapped two separate choice vocabularies onto
  // hardcoded day numbers, which is how the 4-day emphasis options ended up
  // pointing at split keys that had never been seeded.
  const split = splitKey && isValidSplitForDays(days, splitKey, goal as BlueprintGoal) ? splitKey : DAYS_TO_SPLIT[days]

  if (!GOALS.includes(goal as BlueprintGoal) || !LOCATIONS.includes(location as BlueprintLocation) || !split) {
    return NextResponse.json({ error: 'Invalid choices' }, { status: 400 })
  }

  // Never trust the shape off the wire: a stray 7 or a duplicate would sit in
  // the column forever and silently never match a weekday.
  const cleanDays = Array.isArray(trainingDays)
    ? Array.from(
        new Set(
          trainingDays
            .map((d) => Number(d))
            .filter((d) => Number.isInteger(d) && d >= 0 && d <= 6)
        )
      ).sort((a, b) => a - b)
    : null

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const admin = createAdminClient() as any

  // 3. Resolve the caller's DB user + confirm Blueprint tier.
  const { data: dbUser } = await admin.from('users').select('id').eq('auth_id', user.id).single()
  if (!dbUser) return NextResponse.json({ error: 'No account' }, { status: 404 })

  // Prefer the Stripe subscription; fall back to the latest application's tier
  // (beta testers and admin-activated clients have no subscriptions row —
  // matches fetchMyTier in lib/scheduling.ts, which is what shows the picker).
  const { data: subs, error: subErr } = await admin
    .from('subscriptions')
    .select('tier, status, created_at')
    .eq('user_id', dbUser.id)
  if (subErr) return NextResponse.json({ error: 'Could not check your plan. Please try again.' }, { status: 500 })
  const sub = currentSubscription(
    subs as Array<{ tier: string; status: string | null; created_at: string | null }> | null
  )
  let tier: string | undefined = sub?.tier
  if (!tier) {
    const { data: app } = await admin
      .from('applications')
      .select('tier')
      .eq('user_id', dbUser.id)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle()
    tier = app?.tier
  }
  if (tier !== 'blueprint') {
    return NextResponse.json({ error: 'This picker is for Blueprint members.' }, { status: 403 })
  }

  // 4. Find the one matching template.
  const { data: program } = await admin
    .from('programs')
    .select('id')
    .eq('source', 'blueprint')
    .eq('goal', goal)
    .eq('split_key', split)
    .eq('location', location)
    .maybeSingle()
  if (!program) {
    return NextResponse.json({ error: 'That program is not available yet.' }, { status: 404 })
  }

  // 5. Assign it — end any current assignment, then open the new one.
  await admin.from('program_assignments').update({ ended_at: new Date().toISOString() }).eq('user_id', dbUser.id).is('ended_at', null)
  const { error: aErr } = await admin.from('program_assignments').insert({
    user_id: dbUser.id,
    program_id: program.id,
    notes: `Blueprint self-select: ${goal} / ${days}d ${split} / ${location}`,
    // Which weekdays they intend to train, so a workout reminder can name a
    // real day. Null when they skipped the question, and the reminder then
    // stays silent rather than being wrong four days a week.
    training_days: cleanDays,
  })
  if (aErr) return NextResponse.json({ error: aErr.message }, { status: 500 })

  /* Where they said they are starting from.
     Written after the assignment, and a failure here is logged rather than
     returned: they have a program, which is what they came for, and the cost
     of losing this is that the progression engine keeps using the cautious
     default it has always used. Not worth failing the request over. */
  if (experience || hasBench !== null) {
    const patch: Record<string, unknown> = {}
    if (experience) patch.training_experience = experience
    // Only written when they actually answered. A null here must stay null:
    // it is what tells lib/equipment.ts to leave the program alone.
    if (hasBench !== null) patch.has_bench = hasBench
    const { data: updated, error: uErr } = await admin
      .from('users')
      .update(patch)
      .eq('id', dbUser.id)
      .select('id')
    // PostgREST calls a filtered-out update a success with no rows, so the
    // row count is the only honest signal.
    if (uErr || !updated || updated.length === 0) {
      console.error('[Blueprint assign] could not store experience or bench:', uErr?.message ?? 'no rows updated')
    }
  }

  return NextResponse.json({ ok: true, programId: program.id })
}
