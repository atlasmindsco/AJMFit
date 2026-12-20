/**
 * Resolving a client's macro targets from their row, in one place.
 *
 * WHY THIS FILE EXISTS. A client's targets live in two column sets: the
 * calculated `daily_cal_target` / `protein_target` / `carb_target` /
 * `fat_target`, and `custom_*` overrides a coach can set. The rule is that an
 * override wins when present, and it was written out by hand at every call
 * site, because `fetchTargets` in lib/nutrition.ts uses the BROWSER supabase
 * client and a server route cannot call it.
 *
 * Four hand-written copies, and on 19 December 2026 one of them was wrong:
 * app/api/meal-plan/route.ts -- the CLIENT's own meal planner -- read
 * `daily_cal_target` and never looked at the override at all. The coach's
 * planner honoured it. So a coach who set an override would have built a plan
 * on the new numbers while the client's own screen built one on the old,
 * against a brief that says the planned meal and the logged meal must use the
 * same source of truth.
 *
 * Nobody had hit it: no client in production has ever had an override set. It
 * would have appeared the first time Anthony used a feature that already ships.
 *
 * NO FRAMEWORK IMPORTS, deliberately, so a server route, the browser client and
 * a verifier can all call the same function. Same reason as lib/api-auth.ts.
 */

export interface MacroTargetsLike {
  calories: number
  protein: number
  carbs: number
  fats: number
}

/** The shape of the columns this reads. Nulls are expected and meaningful. */
export interface TargetRow {
  daily_cal_target?: number | string | null
  protein_target?: number | string | null
  carb_target?: number | string | null
  fat_target?: number | string | null
  custom_cal_target?: number | string | null
  custom_protein_target?: number | string | null
  custom_carb_target?: number | string | null
  custom_fat_target?: number | string | null
}

const pick = (override: unknown, calculated: unknown): number => {
  const v = override ?? calculated
  const n = Number(v)
  return Number.isFinite(n) ? n : 0
}

/**
 * A coach override wins over the calculated value, per column.
 *
 * Per column, not all-or-nothing: a coach who sets only a protein override
 * keeps the calculated calories. That is what the database allows and what
 * every correct call site already did.
 */
export function resolveTargets(row: TargetRow): MacroTargetsLike {
  return {
    calories: pick(row.custom_cal_target, row.daily_cal_target),
    protein: pick(row.custom_protein_target, row.protein_target),
    carbs: pick(row.custom_carb_target, row.carb_target),
    fats: pick(row.custom_fat_target, row.fat_target),
  }
}

/** Every column this function reads, for a select list. */
export const TARGET_COLUMNS = [
  'daily_cal_target',
  'protein_target',
  'carb_target',
  'fat_target',
  'custom_cal_target',
  'custom_protein_target',
  'custom_carb_target',
  'custom_fat_target',
] as const

/** True when a coach has overridden any column. */
export function hasOverride(row: TargetRow): boolean {
  return (
    row.custom_cal_target != null ||
    row.custom_protein_target != null ||
    row.custom_carb_target != null ||
    row.custom_fat_target != null
  )
}

/**
 * Whether a set of targets adds up to its own calorie figure.
 *
 * Protein and carbs are 4 cal/g and fat is 9. A target set whose macros do not
 * reach its stated calories is asking a client to hit two incompatible numbers,
 * and a meal plan built on it cannot land on both.
 *
 * THE FACTORY PLACEHOLDER FAILS THIS ON PURPOSE. 2,000 cal with 150/250/70
 * comes to 2,230 -- 12% out. It is not a macro split anyone computed; it is the
 * value every new account starts on, and `onPlaceholderTargets` exists to spot
 * it and refuse. Do not "fix" its arithmetic: the detector matches those four
 * numbers exactly, so changing them would stop eight live clients being
 * recognised as unset and would start building plans on figures nobody chose.
 */
export const RECONCILE_TOLERANCE = 0.05

export function caloriesFromTargets(t: MacroTargetsLike): number {
  return t.protein * 4 + t.carbs * 4 + t.fats * 9
}

export function targetsReconcile(t: MacroTargetsLike, tolerance = RECONCILE_TOLERANCE): boolean {
  if (!(t.calories > 0)) return false
  const drift = Math.abs(caloriesFromTargets(t) - t.calories) / t.calories
  return drift <= tolerance
}
