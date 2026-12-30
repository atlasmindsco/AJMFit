import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { isTrainer, roleOf } from '@/lib/api-auth'
import { createAdminClient } from '@/lib/supabase/admin'
import { buildDay, isRefusal, plainSummary, shoppingList } from '@/lib/meal-plan'
import { swapsForIngredient } from '@/lib/ingredient-swap'
import type { FoodPreferences } from '@/lib/food-preferences'
import type { MacroTargets } from '@/lib/nutrition'
import { resolveTargets } from '@/lib/macro-targets'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/**
 * A day of meals for one client, hitting their own numbers. Trainer-only.
 *
 * WHY THE SERVER BUILDS IT. The assembly itself is pure and could run in the
 * browser, but the inputs cannot: a client's targets, allergens and dislikes
 * are exactly the fields that must not be fetchable per-client from a page.
 * So the route reads them with the service key behind a role check, builds the
 * day, and returns the finished thing.
 *
 * WHAT IT WILL NOT DO. It returns the refusal from lib/meal-plan.ts unchanged
 * when a client is on placeholder targets or has never been asked about
 * allergies. The refusal is the product in those cases, not an error, so it
 * comes back as a 200 with a reason a coach can read and act on. Turning it
 * into a 4xx would let a caller treat it as a bug to route around.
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

  const params = new URL(request.url).searchParams
  const userId = params.get('userId')
  if (!userId) {
    return NextResponse.json({ error: 'userId required' }, { status: 400 })
  }
  /* Clamped. "Give me another" walks down a ranked list; it is not an index
     into anything unbounded, and a hand-edited query string should not be able
     to ask for the ten-thousandth-best day. */
  const asked = Number(params.get('variant') ?? 0)
  const variant = Number.isFinite(asked) ? Math.min(Math.max(Math.round(asked), 0), 50) : 0

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const db = createAdminClient() as any
  const { data, error } = await db
    .from('users')
    .select(
      'id, name, daily_cal_target, protein_target, carb_target, fat_target, custom_cal_target, custom_protein_target, custom_carb_target, custom_fat_target, eating_pattern, allergens, allergen_notes, food_dislikes, food_prefs_set_at, food_prefs_recorded_by'
    )
    .eq('id', userId)
    .single()

  if (error || !data) {
    /* Never an empty plan on a failed read. A day with no meals in it is a
       real and meaningful answer here -- it means nothing in the library fits
       this client -- and a broken query must not be able to impersonate it. */
    return NextResponse.json({ error: 'Could not read this client' }, { status: 500 })
  }

  const targets: MacroTargets = resolveTargets(data)
  const prefs: FoodPreferences = {
    eatingPattern: (data.eating_pattern ?? 'none') as FoodPreferences['eatingPattern'],
    allergens: (data.allergens ?? []) as FoodPreferences['allergens'],
    allergenNotes: data.allergen_notes ?? '',
    dislikes: data.food_dislikes ?? '',
    setAt: data.food_prefs_set_at ?? null,
  }

  /* Passed through so the day can say whose answer it rests on. A coach's
     note about somebody else's allergies is weaker than their own, and the
     plan should look different because of it. */
  const recordedBy = data.food_prefs_recorded_by === 'coach' ? 'coach' : null
  const built = buildDay(targets, prefs, { variant, recordedBy })
  if (isRefusal(built)) {
    return NextResponse.json({ clientName: data.name, targets, refusal: built })
  }

  /*
   * What each ingredient could be swapped for, worked out HERE.
   *
   * The coach portal is given a client's plan but never their allergens -- see
   * the note on fetchMealPlan in lib/admin.ts -- so the browser cannot filter
   * these itself, and should not be able to. Computing them on this side keeps
   * that true: the portal receives a list of allowed alternatives and no way to
   * work out what was excluded or why.
   *
   * Keyed by meal position and ingredient ref rather than nested into the plan,
   * so DayPlan's shape is untouched and no existing reader of it changes.
   */
  const ingredientOptions = built.meals.map((pm) =>
    Object.fromEntries(
      pm.ingredients.map((p) => [
        p.ref,
        swapsForIngredient(p, prefs).map((o) => ({
          ref: o.ref,
          label: o.label,
          caloriesDelta: o.caloriesDelta,
          proteinDelta: o.proteinDelta,
        })),
      ])
    )
  )

  return NextResponse.json({
    clientName: data.name,
    targets,
    plan: built,
    summary: plainSummary(built, targets),
    shopping: shoppingList(built),
    ingredientOptions,
  })
}
