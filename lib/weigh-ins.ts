/**
 * Recording a bodyweight from the server, where the client typed one.
 *
 * WHY THIS IS NOT IN lib/body-metrics.ts, which is where it belongs by
 * subject. That module opens with `import { supabase } from '@/lib/supabase'`,
 * a browser client constructed at import time, because everything else in it
 * is called from a React component. An API route importing it would pull a
 * browser Supabase client into the server bundle to reach one function that
 * takes its own admin client as an argument. lib/nutrition-history.ts already
 * solved this by importing nothing but a type, and this file follows it.
 *
 * THE DEFECT IT CLOSES, found on 6 Dec 2026. lib/body-metrics.ts says in its
 * own header that the table exists because "weight used to live on
 * users.current_weight, a single column that was overwritten on every update
 * — so no trend existed". That was correct, and the nutrition routes were
 * never migrated to it: /api/nutrition/setup and /api/nutrition/update wrote
 * current_weight and last_weight_update and nothing else.
 *
 * So six of the seven clients with a weight on file had updated it — Anthony
 * as recently as 5 December — while body_metrics held two rows, both Rich
 * Okonkwo's, entered from the Progress page. The adjustment engine reads
 * body_metrics and needs two weigh-ins in each of two fortnight windows.
 * When the weekly review ran for real on Monday 30 November it recorded "8
 * reviewed, 0 proposed, 0 applied, 0 escalated", and a dry run on 6 December
 * gives the reason for all eight: seven have no weigh-ins at all, and the
 * eighth has one in each window where two are needed. Every weight any client
 * had ever entered was invisible to the engine meant to act on it.
 *
 * NO BACKFILL IS POSSIBLE, which is worth stating rather than leaving as an
 * omission. Each client has exactly one current_weight and one
 * last_weight_update: a single point, not a history. Two windows of two
 * weigh-ins cannot be reconstructed from one number, and dating it to invent
 * them would be fabricating the measurements the engine reasons from. This
 * makes the engine work from the next time anybody updates their weight.
 */
import { localDateFor } from '@/lib/reminders'
import { implausibleWeight } from '@/lib/weight-plausibility'

/**
 * Record a weight as a dated weigh-in, so it joins the trend.
 *
 * WRITING THIS MUST NEVER BREAK THE THING THAT CHANGED THE WEIGHT, the rule
 * lib/nutrition-history.ts follows for the same reason: a client whose targets
 * saved but whose weigh-in row did not is worse off if they are then shown an
 * error. Failures are logged and swallowed.
 *
 * @param admin a Supabase client with the service role. The callers are
 *              already holding one to write the users row.
 */
export async function recordWeighIn(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  admin: any,
  userId: string,
  weightLb: number | null | undefined,
  recordedOn?: string,
  timezone?: string | null
): Promise<void> {
  const w = Number(weightLb)
  if (!Number.isFinite(w) || w <= 0) return
  /* A weight outside the range onboarding already refuses is a typo, and this
     table feeds the adjustment engine. Returning rather than throwing keeps
     the existing contract: this function has never broken its caller, and the
     routes that call it are saving other things in the same request. */
  if (implausibleWeight(w)) {
    console.warn(`[weigh-in] refused an implausible weight: ${w}`)
    return
  }
  try {
    // Upsert, not insert. A client correcting their weight twice in one day
    // should move that day's figure rather than leave two conflicting rows
    // which the rolling average would then both count.
    const { error } = await admin
      .from('body_metrics')
      .upsert(
        // localDateFor, NOT localDate. Both callers are API routes, so this
        // runs on a server and localDate() would be UTC -- filing an evening
        // weigh-in under tomorrow and, worse, letting one real day hold two
        // rows, which is the single thing the upsert above exists to stop.
        // Nothing has hit it yet: all six weigh-ins on file were entered
        // before 7pm Eastern. It was waiting, not absent.
        {
          user_id: userId,
          recorded_on: recordedOn ?? localDateFor(timezone ?? null),
          weight_lb: w,
        },
        { onConflict: 'user_id,recorded_on' }
      )
    if (error) console.error('[weigh-ins] upsert failed', error)
  } catch (e) {
    console.error('[weigh-ins] upsert threw', e)
  }
}
