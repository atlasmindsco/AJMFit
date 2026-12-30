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
import { MEALS } from '@/lib/meal-library'
import {
  clearFeedback,
  feedbackByMeal,
  feedbackFor,
  isVerdict,
  recordFeedback,
  summarise,
} from '@/lib/meal-feedback'
import { resolveTargets } from '@/lib/macro-targets'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import {
  MEAL_SHAPES,
  SERVING_CHOICES,
  applyServings,
  isServingRefusal,
  servedMacros,
  servedPortions,
  applySwaps,
  TOLERANCE,
  blockersFor,
  buildDay,
  isRefusal,
  isSwapRefusal,
  type DayPlan,
  type MealShape,
} from '@/lib/meal-plan'
import {
  SLOT_MEAL_NAME,
  STANDARD_MEAL_SLOTS,
  alreadyLogged,
  isPlausibleLogDate,
  rowsForMeals,
} from '@/lib/plan-logging'
import {
  currentPlan,
  planAgeDays,
  planHistory,
  reusePlan,
  savePlan,
  snapshotOf,
  stalenessOf,
  whatMoved,
} from '@/lib/meal-plan-store'
import { mealImageUrl } from '@/lib/meal-images'
import { ingredientsFor, portionLine } from '@/lib/meal-portions'
import {
  swapsForIngredient,
  applyIngredientSwapsToDay,
  isIngredientSwapRefusal,
} from '@/lib/ingredient-swap'
import { ALLERGENS, type Allergen, type FoodPreferences } from '@/lib/food-preferences'
import type { MacroTargets } from '@/lib/nutrition'

export const dynamic = 'force-dynamic'

const MAX_VARIANT = 50

/** Everything the screen needs about who is asking, read from the session only. */
async function whoIsAsking() {
  const supabase = await createClient()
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
      'id, status, daily_cal_target, protein_target, carb_target, fat_target, custom_cal_target, custom_protein_target, custom_carb_target, custom_fat_target, eating_pattern, allergens, allergen_notes, food_dislikes, food_prefs_set_at, food_prefs_recorded_by'
    )
    // auth id in auth_id. Matching on id finds nobody, silently.
    .eq('auth_id', user.id)
    .single()
  if (error || !data) {
    return { error: NextResponse.json({ error: 'No account found' }, { status: 404 }) } as const
  }

  const targets: MacroTargets = {
    ...resolveTargets(data),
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
function forTheScreen(plan: DayPlan, targets: MacroTargets, prefs: FoodPreferences) {
  return {
    meals: plan.meals.map((m) => {
      /* What the meal provides AT THE SIZE ASKED FOR, and the grams to match.
         Reading m.meal.calories straight would have the screen showing the
         library's own portion under a meal the client had resized. */
      const got = servedMacros(m)
      const portions = servedPortions(m)
      return {
      mealId: m.meal.id,
      slot: m.meal.slot,
      name: m.meal.name,
      calories: got.calories,
      protein: got.protein,
      carbs: got.carbs,
      fats: got.fats,
      servingFactor: m.servingFactor,
      servingChoices: SERVING_CHOICES,
      prepMinutes: m.meal.prep,
      photo: mealImageUrl(`${m.meal.id}.jpg`),
      /* The ref travels with each ingredient now, because an ingredient swap
         needs the screen to be able to name one. It is an opaque key into the
         food table, not anything about the client. */
      ingredients: portions.map((p) => ({
        ref: p.ref,
        amount: p.amount,
        food: p.food,
        /* What this ingredient could become, already filtered on the client's
           allergies and diet. As with meal swaps, the list being visible is
           not the list being trusted -- applyIngredientSwaps checks membership
           again, and checks safety directly, server-side. */
        swaps: swapsForIngredient(p, prefs).map((o) => ({
          ref: o.ref,
          label: o.label,
          caloriesDelta: o.caloriesDelta,
          proteinDelta: o.proteinDelta,
        })),
      })),
      ingredientLine: portionLine(portions),
      /* The alternatives this day offers for this slot. The screen may send
         one of these ids back; applySwaps checks membership again server-side,
         so the list being visible is not the list being trusted. */
      swaps: m.swaps.map((sw) => ({
        mealId: sw.id,
        name: sw.name,
        calories: sw.calories,
        protein: sw.protein,
      })),
      }
    }),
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
    blocked: blockersFor(who.targets, who.prefs, 'client'),
    plan: saved,
    staleness: saved ? stalenessOf(saved, who.targets, who.prefs) : null,
    /* Which numbers moved, worked out once, here. The screen showing its own
       arithmetic is how two parts of an app start disagreeing about a figure
       the client can see in both. */
    moved: saved ? whatMoved(saved, who.targets) : [],
    /* Nothing is ever deleted from meal_plans -- a save inserts, and this is
       how a client gets back to a plan they liked. Ten is a screen's worth,
       not a limit on what is kept. */
    /* Shown, not applied silently. A preference the app acts on and does not
       disclose is one the client cannot correct, and that is how this phase
       goes wrong. */
    learned: summarise(await feedbackFor(who.db, who.userId), MEALS),
    history: (await planHistory(who.db, who.userId, 10)).map((p) => ({
      id: p.id,
      createdAt: p.createdAt,
      ageDays: planAgeDays(p),
      targets: p.targets,
      totals: p.totals,
      mealCount: p.meals.length,
      names: p.meals.map((m) => m.name),
      isCurrent: saved ? p.id === saved.id : false,
    })),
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
    ingredientSwaps?: unknown
    /* The CLIENT'S date, not the server's. See lib/plan-logging.ts: this path
       runs on a server in UTC, and stamping that would file an evening meal
       under tomorrow for everybody west of Greenwich. */
    date?: unknown
    mealIndex?: unknown
    servings?: unknown
    mealId?: unknown
    verdict?: unknown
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

  /* A serving size the browser names is checked against SERVING_CHOICES, so
     the only sizes reachable are the six the plan offers. Resizing is the one
     change a client can make that cannot introduce an allergen -- it is the
     same food in a different amount -- but a free-form number would still walk
     straight past the clamp in lib/meal-portions.ts. */
  const servings: Array<{ index: number; factor: number }> = Array.isArray(input.servings)
    ? input.servings
        .slice(0, 12)
        .filter(
          (s: unknown): s is { index: number; factor: number } =>
            typeof s === 'object' &&
            s !== null &&
            typeof (s as { index?: unknown }).index === 'number' &&
            typeof (s as { factor?: unknown }).factor === 'number'
        )
    : []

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

  /* And it may name an INGREDIENT inside a meal. Same rule as a meal swap: the
     browser names two food refs and a position, never a number, and
     applyIngredientSwapsToDay checks the replacement against the alternatives
     that ingredient actually offered AND re-checks it against the client's
     allergies and diet. A ref here is an opaque key into the food table. */
  const ingredientSwaps: Array<{ index: number; ref: string; toRef: string }> = Array.isArray(
    input.ingredientSwaps
  )
    ? input.ingredientSwaps
        .slice(0, 12)
        .filter(
          (s: any) =>
            s &&
            typeof s.index === 'number' &&
            typeof s.ref === 'string' &&
            s.ref &&
            typeof s.toRef === 'string' &&
            s.toRef
        )
        .map((s: any) => ({
          index: Math.floor(s.index),
          ref: String(s.ref).slice(0, 48),
          toRef: String(s.toRef).slice(0, 48),
        }))
    : []

  /* Logging is NOT behind the membership gate, and that is deliberate rather
     than an oversight. Every food log written so far goes through the browser
     under row level security with no status check at all, so gating this one
     path would quietly take away something every client has today. Only
     BUILDING a new plan needs an active membership. */
  if (input.action === 'log') {
    if (!isPlausibleLogDate(input.date)) {
      return NextResponse.json(
        { error: 'A date is needed and it has to be close to today.' },
        { status: 400 }
      )
    }
    const forDate = input.date as string

    const built = buildDay(who.targets, who.prefs, {
      variant,
      recordedBy: who.recordedBy,
      shape,
      audience: 'client' as const,
      feedback: feedbackByMeal(await feedbackFor(who.db, who.userId)),
    })
    if (isRefusal(built)) {
      return NextResponse.json(
        { error: built.headline, whatToDo: built.whatToDo, blocked: built.blocked },
        { status: 409 }
      )
    }
    /* Swaps FIRST, then sizes. A swap rebuilds the day and resets every meal to
       the library's own portion, which is right -- a size chosen for one meal
       means nothing once a different meal is in that slot -- but it also means
       applying sizes first would silently discard them. */
    const swapped = swaps.length ? applySwaps(who.targets, who.prefs, built, swaps) : built
    if (isSwapRefusal(swapped)) {
      return NextResponse.json({ error: swapped.message, swapRefused: swapped.swapRefused }, { status: 400 })
    }
    const day = servings.length
      ? applyServings(who.targets, who.prefs, swapped, servings)
      : swapped
    if (isServingRefusal(day)) {
      return NextResponse.json(
        { error: day.message, servingRefused: day.servingRefused },
        { status: 400 }
      )
    }

    /* One meal or the whole day. An index out of range is refused rather than
       quietly logging everything, because "log this meal" turning into "log
       all five" is the kind of mistake a client finds a day later. */
    let chosen = day.meals
    if (input.mealIndex !== undefined) {
      const i = input.mealIndex
      if (typeof i !== 'number' || !Number.isInteger(i) || i < 0 || i >= day.meals.length) {
        return NextResponse.json({ error: 'No such meal in this plan.' }, { status: 400 })
      }
      chosen = [day.meals[i]]
    }

    /* THE SIZE THEY ASKED FOR, logged. Reading m.meal.calories here would log
       a meal eaten at one and a half portions at its single-portion figure --
       the plan and the log disagreeing, which is the one thing phase 5 was
       built to prevent. The portion line is rescaled with it, so the serving
       recorded is the grams actually eaten. */
    const rows = rowsForMeals(
      chosen.map((m) => {
        const got = servedMacros(m)
        return {
          slot: m.meal.slot,
          name: m.meal.name,
          calories: got.calories,
          protein: got.protein,
          carbs: got.carbs,
          fats: got.fats,
          ingredientLine: portionLine(servedPortions(m)),
        }
      })
    )

    /* Pressing it twice is the obvious accident and it doubles the day, so the
       second press is refused and says which meals are already there. Checked
       against rows this client logged FROM A PLAN on that date -- food they
       logged by hand is their business and is not matched against. */
    const { data: existing } = await who.db
      .from('food_logs')
      .select('food_name')
      .eq('user_id', who.userId)
      .eq('date', forDate)
      .eq('source', 'plan')
    const clash = alreadyLogged(rows, ((existing ?? []) as Array<{ food_name: string }>).map((r) => r.food_name))
    if (clash.length) {
      return NextResponse.json(
        {
          error:
            clash.length === rows.length
              ? 'This is already in your log for today.'
              : `Already logged today: ${clash.map((c: { foodName: string }) => c.foodName).join(', ')}.`,
          alreadyLogged: clash.map((c: { foodName: string }) => c.foodName),
        },
        { status: 409 }
      )
    }

    /* A row with no meal is counted in the day's total and shown under no
       heading, so the four standard slots are created for the six active
       clients who have none. Same four names, same order as the other eleven
       have -- nothing invented, just the rows the rest of the app assumes. */
    const { data: slotRows } = await who.db
      .from('meals')
      .select('id, name')
      .eq('user_id', who.userId)
    let slots = (slotRows ?? []) as Array<{ id: string; name: string }>
    const missing = STANDARD_MEAL_SLOTS.filter(
      (s: { name: string; order: number }) =>
        !slots.some((r) => r.name.trim().toLowerCase() === s.name.toLowerCase())
    )
    if (missing.length) {
      const { data: made } = await who.db
        .from('meals')
        .insert(missing.map((s: { name: string; order: number }) => ({
          user_id: who.userId,
          name: s.name,
          meal_order: s.order,
        })))
        .select('id, name')
      slots = slots.concat(((made ?? []) as Array<{ id: string; name: string }>))
    }
    const slotId = (slot: keyof typeof SLOT_MEAL_NAME) => {
      const want = SLOT_MEAL_NAME[slot].toLowerCase()
      return slots.find((r) => r.name.trim().toLowerCase() === want)?.id ?? null
    }

    const { data: written, error: writeError } = await who.db
      .from('food_logs')
      .insert(
        rows.map((r) => ({
          user_id: who.userId,
          meal_id: slotId(r.slot),
          date: forDate,
          food_name: r.foodName,
          calories: r.calories,
          protein: r.protein,
          carbs: r.carbs,
          fats: r.fats,
          serving_size: r.servingSize,
          /* The numbers come from lib/food-table.ts against the portions this
             plan named. Not a lookup of a dish and not a model's estimate, so
             it gets its own provenance value rather than borrowing one. */
          source: 'plan',
          confidence: null,
        }))
      )
      .select('id, food_name, calories')
    if (writeError) {
      return NextResponse.json({ error: 'Could not write to your log.' }, { status: 500 })
    }

    return NextResponse.json({
      logged: (written ?? []).map((w: { food_name: string; calories: number }) => ({
        foodName: w.food_name,
        calories: w.calories,
      })),
      date: forDate,
    })
  }

  /* Telling us what you like, and taking it back. Both sit before the
     membership gate for the same reason logging does: recording a preference
     costs nothing, and gating it would make a lapsed client's plan quietly
     worse than it was. */
  if (input.action === 'feedback' || input.action === 'clear-feedback') {
    if (typeof input.mealId !== 'string' || !MEALS.some((m) => m.id === input.mealId)) {
      return NextResponse.json({ error: 'No such meal.' }, { status: 400 })
    }
    if (input.action === 'clear-feedback') {
      await clearFeedback(who.db, who.userId, input.mealId)
      return NextResponse.json({ cleared: input.mealId })
    }
    if (!isVerdict(input.verdict)) {
      return NextResponse.json({ error: 'Say more or less.' }, { status: 400 })
    }
    /* source is fixed to 'button' and is NOT read from the body. A client could
       otherwise label a press as a swap, or a swap as a press, and the two are
       weighted differently on purpose. */
    const saved = await recordFeedback(who.db, who.userId, input.mealId, input.verdict, 'button')
    return NextResponse.json({ feedback: saved })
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


  const refusal = blockersFor(who.targets, who.prefs, 'client')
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
    /* This route is the CLIENT'S own screen, so any refusal it produces is read
       by the client. Without this a client was told "this client has never been
       asked what they cannot eat" about themselves. */
    audience: 'client' as const,
    feedback: feedbackByMeal(await feedbackFor(who.db, who.userId)),
  })
  if (isRefusal(built)) return NextResponse.json({ blocked: built })

  /* A swap is a real choice and is recorded -- at a third of the weight of a
     button press, because "not today" and "never again" look identical from
     here, and recordFeedback refuses to let it overwrite a press. Recorded for
     the meal being swapped AWAY from, the only one the client rejected.

     Only on this path. The log path rebuilds the same day to write it down,
     and recording there would count one swap again every time a client logged
     a meal from the plan it produced. */
  for (const sw of swaps) {
    const left = built.meals[sw.index]
    if (left && left.meal.id !== sw.mealId) {
      await recordFeedback(who.db, who.userId, left.meal.id, 'less', 'swap')
    }
  }

  /* Swaps FIRST, then sizes. A swap rebuilds the day and resets every meal to
     the library's own portion, which is right -- a size chosen for one meal
     means nothing once a different meal is in that slot -- but it also means
     applying sizes first would silently discard them. */
  const swapped = swaps.length ? applySwaps(who.targets, who.prefs, built, swaps) : built
  if (isSwapRefusal(swapped)) {
    return NextResponse.json({ error: swapped.message, swapRefused: swapped.swapRefused }, { status: 400 })
  }
  const day = servings.length
    ? applyServings(who.targets, who.prefs, swapped, servings)
    : swapped
  if (isServingRefusal(day)) {
    return NextResponse.json(
      { error: day.message, servingRefused: day.servingRefused },
      { status: 400 }
    )
  }

  if (input.action === 'build') {
    const screen = forTheScreen(day, who.targets, who.prefs)
    if (!ingredientSwaps.length) {
      return NextResponse.json({ day: screen, variant, shape })
    }

    /*
     * INGREDIENT SWAPS RUN LAST, after meals and after sizes.
     *
     * They have to. finaliseDay rebuilds every portion list from the library,
     * so anything applied before a meal swap or a resize is wiped by it. And
     * the macro line stored on a meal stops being true the moment an
     * ingredient changes, so the meals that were swapped are recosted from
     * what is actually in them -- see lib/ingredient-swap.ts.
     *
     * The totals, the gap and the within-tolerance verdict are all recomputed
     * from the new numbers. A plan that still claimed to hit a target it no
     * longer hits is the one thing this feature could get badly wrong.
     */
    const recosted = applyIngredientSwapsToDay(
      day,
      who.targets,
      who.prefs,
      ingredientSwaps,
      TOLERANCE
    )
    if (isIngredientSwapRefusal(recosted)) {
      return NextResponse.json(
        {
          error: recosted.message,
          ingredientSwapRefused: recosted.ingredientSwapRefused,
        },
        { status: 400 }
      )
    }

    return NextResponse.json({
      day: {
        ...screen,
        meals: screen.meals.map((m, i) => {
          const r = recosted.meals[i]
          if (!r) return m
          return {
            ...m,
            calories: r.calories,
            protein: r.protein,
            carbs: r.carbs,
            fats: r.fats,
            /* Says which number the client is reading. A meal costed from its
               own ingredients is a different claim from one costed off the
               library's stored line, and the screen should be able to say so
               rather than presenting both as the same kind of fact. */
            costedFromIngredients: r.costedFromIngredients,
            ingredients: r.ingredients.map((p) => ({
              ref: p.ref,
              amount: p.amount,
              food: p.food,
              swaps: swapsForIngredient(p, who.prefs).map((o) => ({
                ref: o.ref,
                label: o.label,
                caloriesDelta: o.caloriesDelta,
                proteinDelta: o.proteinDelta,
              })),
            })),
          }
        }),
        totals: recosted.totals,
        gap: recosted.gap,
        withinTolerance: recosted.withinTolerance,
      },
      variant,
      shape,
    })
  }

  /* SAVE. The day stored is the one this server just built and swapped, not
     one the browser described. See note 1 at the top of the file. */

  /* Read BEFORE the save, so the client can be told which plan this one
     replaces and still get back to it. Saving inserts -- the older plan is not
     touched, let alone deleted -- but a client has no way of knowing that
     unless the app says so and offers the way back. There is deliberately no
     "are you sure" dialog here, because nothing is being destroyed and a
     warning about a reversible act teaches people to click through warnings. */
  const beingReplaced = await currentPlan(who.db, who.userId)

  const stored = await savePlan(
    who.db,
    who.userId,
    snapshotOf(day, who.targets, who.prefs, who.recordedBy)
  )
  return NextResponse.json({
    plan: stored,
    day: forTheScreen(day, who.targets, who.prefs),
    variant,
    shape,
    replaced:
      beingReplaced && beingReplaced.id !== stored.id
        ? { id: beingReplaced.id, createdAt: beingReplaced.createdAt }
        : null,
  })
}
