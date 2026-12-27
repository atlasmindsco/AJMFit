import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { isTrainer, roleOf } from '@/lib/api-auth'
import { createAdminClient } from '@/lib/supabase/admin'
import { ALLERGENS, EATING_PATTERNS } from '@/lib/food-preferences'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/**
 * Record a client's food preferences on their behalf. Trainer-only.
 *
 * WHY THIS EXISTS. Seven active clients cannot be given a meal plan for one
 * reason: nobody has ever asked them what they cannot eat. The meal plan
 * builder refuses on that, correctly. The practical way through is the way a
 * coach already works -- he asks on a call and writes it down -- and until now
 * there was nowhere to write it down, because savePreferences runs in the
 * client's own browser against their own row.
 *
 * THREE THINGS IT IS CAREFUL ABOUT.
 *
 * It will not overwrite an answer the client gave themselves. A coach's note
 * is the weaker of the two records and must never silently replace the
 * stronger one; a client who has answered gets a 409 and the coach gets told
 * why. Re-recording over a previous COACH entry is fine -- that is a
 * correction, not an overwrite.
 *
 * It requires `asked: true` in the body. Not a dark pattern and not paperwork:
 * the entire value of this record is that somebody actually asked, and a
 * request that cannot say so is a request that should not be written.
 *
 * It validates every value against the fixed vocabularies rather than trusting
 * the body. `allergens` is matched against meal tags later, so an unrecognised
 * string there does not fail loudly -- it silently matches nothing and the
 * meal filter reports a day as safe that was never filtered.
 */
export async function POST(request: Request) {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  const role = roleOf(user)
  if (!isTrainer(user, role)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  let body: unknown
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'Expected a JSON body' }, { status: 400 })
  }
  const input = (body ?? {}) as {
    userId?: unknown
    eatingPattern?: unknown
    allergens?: unknown
    allergenNotes?: unknown
    dislikes?: unknown
    asked?: unknown
  }

  if (typeof input.userId !== 'string' || !input.userId) {
    return NextResponse.json({ error: 'userId required' }, { status: 400 })
  }
  if (input.asked !== true) {
    return NextResponse.json(
      { error: 'Confirm that you actually asked them before this can be recorded.' },
      { status: 400 }
    )
  }

  const patterns = EATING_PATTERNS.map((p) => p.value) as string[]
  if (typeof input.eatingPattern !== 'string' || !patterns.includes(input.eatingPattern)) {
    return NextResponse.json({ error: 'Unrecognised eating pattern' }, { status: 400 })
  }

  const known = ALLERGENS.map((a) => a.value) as string[]
  if (!Array.isArray(input.allergens) || input.allergens.some((a) => typeof a !== 'string' || !known.includes(a))) {
    /* Loudly, because the failure mode of a silent one is a day reported as
       safe that was filtered on nothing. */
    return NextResponse.json({ error: 'Unrecognised allergen' }, { status: 400 })
  }
  const allergens = Array.from(new Set(input.allergens as string[]))

  const notes = typeof input.allergenNotes === 'string' ? input.allergenNotes.trim().slice(0, 500) : ''
  const dislikes = typeof input.dislikes === 'string' ? input.dislikes.trim().slice(0, 500) : ''

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const db = createAdminClient() as any
  const { data: existing, error: readError } = await db
    .from('users')
    .select('id, food_prefs_set_at, food_prefs_recorded_by')
    .eq('id', input.userId)
    .single()
  if (readError || !existing) {
    return NextResponse.json({ error: 'Could not read this client' }, { status: 500 })
  }
  if (existing.food_prefs_set_at && existing.food_prefs_recorded_by !== 'coach') {
    return NextResponse.json(
      {
        error:
          'This client answered the form themselves. Their own answer is the better record, so it is not overwritten from here.',
      },
      { status: 409 }
    )
  }

  const now = new Date().toISOString()
  const { error } = await db
    .from('users')
    .update({
      eating_pattern: input.eatingPattern,
      allergens,
      allergen_notes: notes || null,
      food_dislikes: dislikes || null,
      food_prefs_set_at: now,
      food_prefs_recorded_by: 'coach',
      updated_at: now,
    })
    .eq('id', input.userId)
  if (error) {
    return NextResponse.json({ error: 'Could not save' }, { status: 500 })
  }

  return NextResponse.json({ ok: true, recordedBy: 'coach', recordedAt: now })
}
