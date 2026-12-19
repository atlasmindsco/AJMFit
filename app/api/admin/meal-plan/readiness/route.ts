import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import {
  countReadiness,
  mayReadAllClients,
  readinessOf,
  type ReadinessRow,
} from '@/lib/meal-plan-readiness'
import type { FoodPreferences } from '@/lib/food-preferences'
import type { MacroTargets } from '@/lib/nutrition'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/**
 * Who can have a meal plan built, across every active client at once.
 *
 * Trainer-only, and server-side for the same reason the per-client build is:
 * targets, allergens and dislikes are exactly the fields that must not be
 * readable per-client from a page. The difference is what comes back.
 *
 * WHAT IT RETURNS. An id and two booleans per client. No names, no email
 * addresses, no allergens, no targets, no notes. The coach page already has
 * names from the client list it loads anyway and joins them locally, so the
 * sensitive fields are read here, answered here, and never travel. This
 * repository was public with nine client names and six real email addresses
 * readable in it until last week; a new endpoint should carry the least it can.
 *
 * ACTIVE CLIENTS ONLY. A cancelled client is not a job on anyone's list, and a
 * worklist padded with people who left is one a coach stops reading.
 */
export async function GET() {
  const supabase = createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  const role = (user?.app_metadata as { role?: string } | undefined)?.role
  /* A function rather than a line, because a line here was changed from || to
     && by a regression and the whole suite still passed -- that one character
     lets any signed-in client read every client's readiness. */
  if (!mayReadAllClients(user, role)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const db = createAdminClient() as any
  const { data, error } = await db
    .from('users')
    .select(
      'id, daily_cal_target, protein_target, carb_target, fat_target, custom_cal_target, custom_protein_target, custom_carb_target, custom_fat_target, eating_pattern, allergens, allergen_notes, food_dislikes, food_prefs_set_at'
    )
    .eq('status', 'active')

  if (error || !data) {
    /* Never a cheerful empty list on a failed read. "Nobody is blocked" and
       "the query broke" look identical on screen and mean opposite things, and
       the first would have him stop asking clients a question he still needs
       to ask. */
    return NextResponse.json({ error: 'Could not read the client list' }, { status: 500 })
  }

  const rows: ReadinessRow[] = (data as Array<Record<string, unknown>>).map((d) => {
    const targets: MacroTargets = {
      calories: Number(d.custom_cal_target ?? d.daily_cal_target),
      protein: Number(d.custom_protein_target ?? d.protein_target),
      carbs: Number(d.custom_carb_target ?? d.carb_target),
      fats: Number(d.custom_fat_target ?? d.fat_target),
    }
    const prefs: FoodPreferences = {
      eatingPattern: (d.eating_pattern ?? 'none') as FoodPreferences['eatingPattern'],
      allergens: (d.allergens ?? []) as FoodPreferences['allergens'],
      allergenNotes: (d.allergen_notes ?? '') as string,
      dislikes: (d.food_dislikes ?? '') as string,
      setAt: (d.food_prefs_set_at ?? null) as string | null,
    }
    return { id: String(d.id), ...readinessOf(targets, prefs) }
  })

  return NextResponse.json({ rows, counts: countReadiness(rows) })
}
