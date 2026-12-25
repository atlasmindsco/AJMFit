/**
 * The weekly nutrition review, as a function rather than only a route.
 *
 * It lived inside its own cron route, which made it a third scheduled job.
 * Vercel's Hobby plan allows two, and three declared crons is the most likely
 * reason none of them has ever run: cron_runs and notifications_sent are both
 * empty, and the endpoints themselves answer correctly when called.
 *
 * Pulling the body out means the daily digest can run it on Mondays, the whole
 * system fits in two daily jobs on any plan, and the route stays for running
 * it by hand.
 */
import { evaluateClient, resolveTiers } from '@/lib/nutrition-evaluate'

export interface NutritionReviewResult {
  clients: number
  proposed: number
  applied: number
  escalated: number
  /**
   * Counted because "0 proposed" was reading as good news.
   *
   * Four real runs -- 30 Nov, 7, 14 and 21 Dec 2026 -- each recorded
   * "8 reviewed, 0 proposed, 0 applied, 0 escalated", and nutrition_adjustments
   * is empty. That line says the engine looked at everybody and found nothing
   * to change, which sounds like a roster of people on track.
   *
   * It is not what happened. Running the review against production on 24 Dec
   * returned the verdict `insufficient_data` for ALL NINE clients: there is no
   * client the engine can assess, because decideAdjustment needs two weigh-ins
   * in each of two fortnight windows and the whole body_metrics table holds six
   * rows. "Nothing to change" and "nothing to look at" are opposite findings
   * and the summary gave them the same number.
   *
   * Same mistake as counting unread messages as unanswered: the comfortable
   * reading of a count that actually meant no data.
   */
  insufficientData: number
  /** Dropped before evaluation -- no setup, or a health block. */
  skipped: number
  /** Clients the engine could genuinely assess this run. */
  evaluable: number
  summary: Array<Record<string, unknown>>
}

/* eslint-disable @typescript-eslint/no-explicit-any */
export async function runNutritionReview(
  admin: any,
  opts: { dryRun?: boolean } = {}
): Promise<NutritionReviewResult> {
  const dryRun = Boolean(opts.dryRun)

  const { data: users, error } = await admin
    .from('users')
    .select(
      'id, name, email, nutrition_goal_setup_complete, nutrition_goal, ' +
        'current_weight, goal_weight, height, age, sex, activity_level, ' +
        'job_activity, training_days_per_week, health_screen, nutrition_block_code, ' +
        'daily_cal_target, protein_target, carb_target, fat_target, ' +
        'custom_cal_target, custom_protein_target, custom_carb_target, custom_fat_target'
    )
    .eq('nutrition_goal_setup_complete', true)
  if (error) throw new Error(error.message)

  const tiers = await resolveTiers(admin, (users ?? []).map((u: { id: string }) => u.id))

  const summary: Array<Record<string, unknown>> = []
  let proposed = 0
  let applied = 0
  let escalated = 0
  let insufficientData = 0
  let skipped = 0
  let evaluable = 0

  for (const user of users ?? []) {
    try {
      const out = await evaluateClient(admin, { ...user, tier: tiers.get(user.id) ?? null }, { dryRun })
      if (out.skipped) {
        skipped++
        summary.push({ name: out.name, skipped: out.skipped })
        continue
      }
      const r = out.result
      summary.push({
        name: out.name,
        verdict: r.verdict,
        escalation: r.escalation,
        from: r.evidence.currentCalories,
        to: r.newCalories,
        rate: r.evidence.actualRatePct,
        target: r.evidence.targetRatePct,
        applied: out.applied,
        coachNote: r.coachNote,
      })
      /* Before the outcome counters, because a client the engine cannot
         assess is not an outcome. This verdict means "no data", and it used
         to be indistinguishable from "assessed, nothing to change". */
      if (r.verdict === 'insufficient_data') insufficientData++
      else evaluable++
      if (r.escalation) escalated++
      else if (out.applied) applied++
      else if (r.newCalories !== null) proposed++
    } catch (e) {
      // One client's bad data must not stop the other four being reviewed.
      console.error('[nutrition-review] client failed', user.id, e)
      summary.push({ name: user.name ?? user.id, error: String(e) })
    }
  }

  return {
    clients: (users ?? []).length,
    proposed,
    applied,
    escalated,
    insufficientData,
    skipped,
    evaluable,
    summary,
  }
}
