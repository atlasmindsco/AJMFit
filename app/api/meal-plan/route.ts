/**
 * The client's own meal plan: build one, save it, read it back.
 *
 * FOUR THINGS THIS ROUTE REFUSES TO DO, each of which would be easier.
 *
 * 1. IT NEVER TRUSTS A MACRO FROM THE BROWSER. A save does not accept a plan;
 *    it accepts a variant number, rebuilds that exact day on the server and
 *    stores what the server computed. buildDay is deterministic for a given
 *    set of targets, preferences and variant, so the day stored is provably
 *    the day the client was looking at -- without the browser ever being in a
 *    position to state a calorie figure. A route that accepted `{ meals,
 *    totals }` would let anything POST a day of food with any numbers on it,
 *    and the client would later read those numbers back as fact.
 *
 * 2. IT NEVER TAKES A USER ID FROM THE BODY. The row is resolved from the
 *    verified session's auth_id, every time. A userId parameter on a
 *    client-facing route is a cross-customer data path waiting to be found.
 *
 * 3. IT DOES NOT GATE READING. Building a new plan needs an active membership;
 *    reading one that is already saved does not, and never will. A plan a
 *    client saved while paying is their nutrition record, and the standing
 *    rule is that members keep those -- including after they downgrade or
 *    cancel. Taking it away would be removing something they were given.
 *
 * 4. IT DOES NOT HIDE A STALE PLAN'S PROBLEMS. Every read reports whether the
 *    targets have moved past tolerance, whether the library has drifted under
 *    it, and -- the one that matters -- whether an allergy has been declared
 *    since the plan was filtered. See lib/meal-plan-store.ts.
 *
 * The entitlement check is deliberately NOT a tier comparison. The brief puts
 * the planner in Blueprint and every plan above it, which is every plan there
 * is, and lib/tiers.ts already carries a comment about a typed-out tier list
 * that omitted momentum and quietly dropped a paying group out of a feature.
 * "Is this membership active" is the question that actually matters here, and
 * it cannot be got wrong by adding a tier later.
 */
import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import {
  MEAL_SHAPES,
  applySwaps,
  blockersFor,
  buildDay,
  isRefusal,
  isSwapRefusal,
  type DayPlan,
  type MealShape,
} from '@/lib/meal-plan'
import {
  currentPlan,
  reusePlan,
  savePlan,
  snapshotOf,
  stalenessOf,
} from '@/lib/meal-plan-store'
import { mealImageUrl } from '@/lib/meal-images'
import { ingredientsFor, portionLine } from '@/lib/meal-portions'
import { ALLERGENS, type Allergen, type FoodPreferences } from '@/lib/food-preferences'
import type { MacroTargets } from '@/lib/nutrition'

export const dynamic = 'force-dynamic'

const MAX_VARIANT = 50

/** Everything the screen needs about who is asking, read from the session only. */
async function whoIsAsking() {
  const supabase = createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return { error: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) } as const

  /* as any, like every other route here: the generated types do not carry the
     preference columns and a select string narrows the row to never. */
  const db = createAdminClient() as any
  const { data, error } = await db
    .from('users')
    .select(
      'id, status, daily_cal_target, protein_target, carb_target, fat_target, eating_pattern, allergens, allergen_notes, food_dislikes, food_prefs_set_at, food_prefs_recorded_by'
    )
    // auth id in auth_id. Matching on id finds nobody, silently.
    .eq('auth_id', user.id)
    .single()
  if (error || !data) {
    return { error: NextResponse.json({ error: 'No account found' }, { status: 404 }) } as const
  }

  const targets: MacroTargets = {
    calories: data.daily_cal_target ?? 0,
    protein: data.protein_target ?? 0,
    carbs: data.carb_target ?? 0,
    fats: data.fat_target ?? 0,
  }
  const prefs: FoodPreferences = {
    eatingPattern: data.eating_pattern ?? 'none',
    allergens: (data.allergens ?? []) as Allergen[],
    allergenNotes: data.allergen_notes ?? '',
    dislikes: data.food_dislikes ?? '',
    setAt: data.food_prefs_set_at ?? null,
  }
  return {
    db,
    userId: data.id as string,
    /* Building needs an active membership; reading never does. See note 3. */
    canBuild: data.status === 'active',
    targets,
    prefs,
    recordedBy: data.food_prefs_recorded_by === 'coach' ? ('coach' as const) : null,
  } as const
}

/** A day of food, shaped for the screen. Photos resolved, portions spelled out. */
function forTheScreen(plan: DayPlan, targets: MacroTargets) {
  return {
    meals: plan.meals.map((m) => ({
      mealId: m.meal.id,
      slot: m.meal.slot,
      name: m.meal.name,
      calories: m.meal.calories,
      protein: m.meal.protein,
      carbs: m.meal.carbs,
      fats: m.meal.fats,
      prepMinutes: m.meal.prep,
      photo: mealImageUrl(`${m.meal.id}.jpg`),
      ingredients: m.ingredients.map((p) => ({ amount: p.amount, food: p.food })),
      ingredientLine: portionLine(m.ingredients),
      /* The alternatives this day offers for this slot. The screen may send
         one of these ids back; applySwaps checks membership again server-side,
         so the list being visible is not the list being trusted. */
      swaps: m.swaps.map((sw) => ({
        mealId: sw.id,
        name: sw.name,
        calories: sw.calories,
        protein: sw.protein,
      })),
    })),
    totals: plan.totals,
    targets,
    gap: plan.gap,
    withinTolerance: plan.withinTolerance,
    limitedBy: plan.limitedBy,
    caveats: plan.caveats,
  }
}



export async function GET() {
  const who = await whoIsAsking()
  if ('error' in who) return who.error

  const saved = await currentPlan(who.db, who.userId)
  return NextResponse.json({
    targets: who.targets,
    canBuild: who.canBuild,
    blocked: blockersFor(who.targets, who.prefs),
    plan: saved,
    staleness: saved ? stalenessOf(saved, who.targets, who.prefs) : null,
  })
}

export async function POST(request: Request) {
  const who = await whoIsAsking()
  if ('error' in who) return who.error

  let body: unknown
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'Expected a JSON body' }, { status: 400 })
  }
  const input = (body ?? {}) as {
    action?: unknown
    variant?: unknown
    planId?: unknown
    shape?: unknown
    swaps?: unknown
  }

  if (input.action === 'reuse') {
    if (typeof input.planId !== 'string' || !input.planId) {
      return NextResponse.json({ error: 'planId required' }, { status: 400 })
    }
    /* Scoped to this client inside reusePlan as well -- a plan id is not a
       capability, and an id from another account must find nothing. */
    const again = await reusePlan(who.db, who.userId, input.planId)
    if (!again) return NextResponse.json({ error: 'No such plan' }, { status: 404 })
    return NextResponse.json({ plan: again })
  }

  if (input.action !== 'build' && input.action !== 'save') {
    return NextResponse.json({ error: 'Unknown action' }, { status: 400 })
  }

  if (!who.canBuild) {
    return NextResponse.json(
      {
        error: 'A new plan needs an active membership. Your saved plans stay where they are.',
      },
      { status: 403 }
    )
  }

  const variant =
    typeof input.variant === 'number' && Number.isFinite(input.variant)
      ? Math.min(MAX_VARIANT, Math.max(0, Math.floor(input.variant)))
      : 0

  /* An unrecognised shape falls back to the original day rather than being
     rejected. A client is not the one who typed it, and a day they did not
     ask the shape of still beats an error. */
  const shape =
    typeof input.shape === 'string' && MEAL_SHAPES.some((s) => s.value === input.shape)
      ? (input.shape as MealShape)
      : null

  /* The browser may name a MEAL. It may not name a number, and it may not name
     a meal the day did not offer for that slot -- applySwaps checks both, and
     checks the client's allergies and diet again on top. */
  const swaps: Array<{ index: number; mealId: string }> = Array.isArray(input.swaps)
    ? input.swaps
        .slice(0, 12)
        .filter(
          (s: any) =>
            s && typeof s.index === 'number' && typeof s.mealId === 'string' && s.mealId
        )
        .map((s: any) => ({ index: Math.floor(s.index), mealId: s.mealId }))
    : []

  const refusal = blockersFor(who.targets, who.prefs)
  if (refusal) {
    /* 200 with a reason, not an error. Refusing to build on placeholder
       calories or unasked allergies is the feature working, and an error
       status would have the screen render it as a fault. */
    return NextResponse.json({ blocked: refusal })
  }

  const built = buildDay(who.targets, who.prefs, {
    variant,
    shape,
    recordedBy: who.recordedBy,
  })
  if (isRefusal(built)) return NextResponse.json({ blocked: built })

  const day = swaps.length ? applySwaps(who.targets, who.prefs, built, swaps) : built
  if (isSwapRefusal(day)) {
    return NextResponse.json({ error: day.message, swapRefused: day.swapRefused }, { status: 400 })
  }

  if (input.action === 'build') {
    return NextResponse.json({ day: forTheScreen(day, who.targets), variant, shape })
  }

  /* SAVE. The day stored is the one this server just built and swapped, not
     one the browser described. See note 1 at the top of the file. */
  const stored = await savePlan(
    who.db,
    who.userId,
    snapshotOf(day, who.targets, who.prefs, who.recordedBy)
  )
  return NextResponse.json({
    plan: stored,
    day: forTheScreen(day, who.targets),
    variant,
    shape,
  })
}
