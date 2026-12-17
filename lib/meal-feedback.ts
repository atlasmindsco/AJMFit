/**
 * What a client has told us about a meal, and what it is allowed to do.
 *
 * ONE RULE ABOVE ALL THE OTHERS: this never filters. A verdict of 'less' makes
 * a meal rank lower and nothing else. It cannot hide a meal and it cannot empty
 * a pool -- four vegan breakfasts exist, and a client who presses "not for me"
 * on all four still gets one, ranked worst, rather than a refusal.
 *
 * The route to "never show me this again" is the dislikes field in the
 * preferences form, which the client can read and undo. A button press is not
 * allowed to turn into a permanent invisible filter, because a client who taps
 * something once should not have to wonder for a month why a meal stopped
 * appearing.
 *
 * IT IS NOT AN ALLERGY, EITHER. Nothing here is read as a restriction, shown as
 * one, or merged into the allergen list. The brief says do not infer allergies
 * or medical restrictions from behaviour, and the way to honour that is for the
 * two to share no code path at all.
 *
 * WHAT IS NOT RECORDED, deliberately:
 *   * Not logging a meal. Silence is not a preference, and the brief is
 *     explicit that missing data is not evidence.
 *   * "Show me another". That rejects a day, not a meal, and spreading it over
 *     five meals would be guessing which one they meant.
 */
import type { Meal } from '@/lib/meal-library'

export type Verdict = 'more' | 'less'
export type FeedbackSource = 'button' | 'swap'

export interface MealFeedback {
  mealId: string
  verdict: Verdict
  source: FeedbackSource
}

/** Keyed by meal id, as the ranking needs it. */
export type FeedbackMap = Record<string, MealFeedback>

export function feedbackByMeal(rows: readonly MealFeedback[]): FeedbackMap {
  const map: FeedbackMap = {}
  for (const r of rows) map[r.mealId] = r
  return map
}

/**
 * How hard each signal pushes.
 *
 * All four numbers are far below the penalty a day carries for missing its
 * calorie or protein target (OUT_OF_BAND, which is 1 in lib/meal-plan.ts). That
 * is the arithmetic that makes "this can never misfeed somebody" true rather
 * than merely intended: no accumulation of preferences can outrank being fed
 * the right amount.
 */
export const MORE_WEIGHT = 0.08
export const LESS_WEIGHT = 0.12

/**
 * A swap counts for a third of a button press.
 *
 * Choosing meal B over meal A is a real choice, but an ambiguous one: "not
 * today" and "never again" look identical from here. The weaker reading is the
 * safer one, because the stronger reading quietly degrades a plan on the
 * strength of somebody fancying a change.
 */
export const SWAP_WEIGHT_FRACTION = 1 / 3

/** Never more than this in total, in either direction. */
export const MAX_FEEDBACK_SHIFT = 0.3

export function weightOf(f: MealFeedback): number {
  const base = f.verdict === 'more' ? MORE_WEIGHT : -LESS_WEIGHT
  return f.source === 'swap' ? base * SWAP_WEIGHT_FRACTION : base
}

/**
 * The nudge for a whole day, positive meaning the client has asked for more of
 * this food. Clamped at both ends.
 */
export function feedbackShift(meals: readonly Meal[], map: FeedbackMap): number {
  let shift = 0
  for (const m of meals) {
    const f = map[m.id]
    if (f) shift += weightOf(f)
  }
  return Math.max(-MAX_FEEDBACK_SHIFT, Math.min(MAX_FEEDBACK_SHIFT, shift))
}

/**
 * What to show the client about what the app has picked up.
 *
 * Shown rather than applied silently. A preference the app acts on and does not
 * disclose is one the client cannot correct, and this is the phase where that
 * goes wrong most easily.
 */
export interface FeedbackSummary {
  more: Array<{ mealId: string; name: string; fromSwap: boolean }>
  less: Array<{ mealId: string; name: string; fromSwap: boolean }>
}

export function summarise(rows: readonly MealFeedback[], meals: readonly Meal[]): FeedbackSummary {
  const nameOf = (id: string) => meals.find((m) => m.id === id)?.name
  const out: FeedbackSummary = { more: [], less: [] }
  for (const r of rows) {
    const name = nameOf(r.mealId)
    /* A retired meal leaves a row matching nothing. Left out rather than shown
       as a blank, and deliberately not deleted: if the meal comes back, so does
       what the client said about it. */
    if (!name) continue
    out[r.verdict === 'more' ? 'more' : 'less'].push({
      mealId: r.mealId,
      name,
      fromSwap: r.source === 'swap',
    })
  }
  for (const k of ['more', 'less'] as const) {
    out[k].sort((a, b) => a.name.localeCompare(b.name))
  }
  return out
}

export function isVerdict(x: unknown): x is Verdict {
  return x === 'more' || x === 'less'
}

// ---- the database -------------------------------------------------------

/** The client is passed in, never reached for. Same pattern as the plan store. */
export interface Db {
  from: (table: string) => any
}

const ROW_COLUMNS = 'meal_id, verdict, source'

const rowToFeedback = (r: any): MealFeedback => ({
  mealId: r.meal_id,
  verdict: r.verdict,
  source: r.source,
})

export async function feedbackFor(db: Db, userId: string): Promise<MealFeedback[]> {
  const { data, error } = await db
    .from('meal_feedback')
    .select(ROW_COLUMNS)
    .eq('user_id', userId)
    .order('updated_at', { ascending: false })
  if (error) throw new Error(error.message)
  return (data ?? []).map(rowToFeedback)
}

/**
 * Record a verdict.
 *
 * A SWAP NEVER OVERWRITES A BUTTON PRESS. Written as a read-then-write rather
 * than a blind upsert for exactly this: a client who pressed "more of this" and
 * later swapped past that meal once should not have their deliberate answer
 * replaced by an ambiguous one. A button press overwrites anything, including
 * an earlier button press, because the client is allowed to change their mind
 * out loud.
 */
export async function recordFeedback(
  db: Db,
  userId: string,
  mealId: string,
  verdict: Verdict,
  source: FeedbackSource,
): Promise<MealFeedback | null> {
  const { data: existing } = await db
    .from('meal_feedback')
    .select('id, source')
    .eq('user_id', userId)
    .eq('meal_id', mealId)
    .maybeSingle()

  if (existing && source === 'swap' && existing.source === 'button') return null

  if (existing) {
    const { error } = await db
      .from('meal_feedback')
      .update({ verdict, source, updated_at: new Date().toISOString() })
      .eq('id', existing.id)
      .eq('user_id', userId)
    if (error) throw new Error(error.message)
  } else {
    const { error } = await db
      .from('meal_feedback')
      .insert({ user_id: userId, meal_id: mealId, verdict, source })
    if (error) throw new Error(error.message)
  }
  return { mealId, verdict, source }
}

/**
 * Take it back.
 *
 * The only delete in this module, and it exists because a preference the client
 * cannot undo is a trap. Scoped to the client, so an id from another account
 * removes nothing.
 */
export async function clearFeedback(db: Db, userId: string, mealId: string): Promise<void> {
  const { error } = await db
    .from('meal_feedback')
    .delete()
    .eq('user_id', userId)
    .eq('meal_id', mealId)
  if (error) throw new Error(error.message)
}
