/**
 * Logging a meal the app planned, without inventing a second set of numbers.
 *
 * ONE SOURCE OF TRUTH, WHICH IS THE WHOLE POINT. The normal logging path
 * resolves a photo or a typed phrase into components and looks each one up in
 * USDA. A planned meal needs none of that: AJM Fit already knows exactly what
 * is in it and exactly how much, because it chose both. Re-estimating it would
 * produce a second, worse number for food the app itself specified -- and the
 * client would end up with a logged day that disagrees with the plan they
 * followed. So the row is written from the meal's own macros and carries the
 * portion list as its serving, and nothing is looked up.
 *
 * It is stamped source 'plan', which is a new provenance value rather than a
 * reused one. lib/food-log-quality.ts explains why that matters: a December
 * audit measured model-composed dishes at 26.1% off their own macros against
 * 6.9% for everything else, and the column exists so those are never the same
 * row.
 *
 * THE DATE IS THE TRAP IN THIS FILE. food_logs.date defaults to current_date,
 * which is UTC on Supabase, and lib/nutrition.ts stamps localDate() explicitly
 * because an evening entry was once filed under tomorrow and vanished from
 * today the moment it was saved. That fix works because addFoodLog runs in the
 * CLIENT'S BROWSER. This path runs on a server, where localDate() is the
 * server's date -- UTC on Vercel -- so calling it here would reintroduce the
 * exact bug for every client west of Greenwich, which is all of them.
 *
 * So the browser sends its own date and the server checks it is within a day
 * of its own. That is not trusting the browser: a wrong date inside one day of
 * now is the worst a forged value can do, and no real timezone is further out
 * than that.
 */
import type { MealSlot } from '@/lib/meal-library'

/** What one planned meal becomes in the food log. */
export interface PlannedLogRow {
  slot: MealSlot
  foodName: string
  calories: number
  protein: number
  carbs: number
  fats: number
  /** The portion list. The same amounts the client was given, not a guess at them. */
  servingSize: string
}

/**
 * The four meal rows a client logs against.
 *
 * Eleven of the sixteen active clients already have exactly these four, named
 * exactly this way, and all 251 food logs written so far carry one of them.
 * Six clients have none at all -- for them the four are created on first use,
 * because a row with no meal is counted in the day's total and shown under no
 * heading, which would be a client reading 2,200 logged calories and no food.
 */
export const SLOT_MEAL_NAME: Record<MealSlot, string> = {
  breakfast: 'Breakfast',
  lunch: 'Lunch',
  dinner: 'Dinner',
  snack: 'Snack',
}

export const STANDARD_MEAL_SLOTS: ReadonlyArray<{ name: string; order: number }> = [
  { name: 'Breakfast', order: 0 },
  { name: 'Lunch', order: 1 },
  { name: 'Dinner', order: 2 },
  { name: 'Snack', order: 3 },
]

/** Shape of what a built day gives us. Structural, so this file imports no route types. */
export interface LoggableMeal {
  slot: MealSlot
  name: string
  calories: number
  protein: number
  carbs: number
  fats: number
  ingredientLine: string
}

export function rowsForMeals(meals: readonly LoggableMeal[]): PlannedLogRow[] {
  return meals.map((m) => ({
    slot: m.slot,
    foodName: m.name,
    calories: Math.round(m.calories),
    protein: Math.round(m.protein),
    carbs: Math.round(m.carbs),
    fats: Math.round(m.fats),
    servingSize: m.ingredientLine,
  }))
}

/** Days either side of the server's own date that a client's date may be. */
export const DATE_SLACK_DAYS = 1

/**
 * Is this plausibly the client's today?
 *
 * Accepts a YYYY-MM-DD within one day of the server's. Rejects anything
 * malformed, so a missing or junk value can never fall through to the UTC
 * default and file a meal under the wrong day.
 */
export function isPlausibleLogDate(claimed: unknown, serverNow: Date = new Date()): boolean {
  if (typeof claimed !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(claimed)) return false
  const asked = Date.parse(claimed + 'T12:00:00Z')
  if (Number.isNaN(asked)) return false
  const here = Date.parse(serverNow.toISOString().slice(0, 10) + 'T12:00:00Z')
  return Math.abs(asked - here) <= DATE_SLACK_DAYS * 86_400_000
}

/**
 * Which of these rows is already in the log for that day.
 *
 * Matched on the meal's name among rows that came from a plan, because that is
 * what double-logging looks like: the same plan pressed twice. A client who
 * logged "Chicken, rice and broccoli" from a plan and then ate it again for
 * real will see it refused, which is the lesser of the two wrongs -- the other
 * is a day silently showing 4,400 calories.
 */
export function alreadyLogged(
  rows: readonly PlannedLogRow[],
  existingPlanNames: readonly string[]
): PlannedLogRow[] {
  const have = new Set(existingPlanNames.map((n) => n.trim().toLowerCase()))
  return rows.filter((r) => have.has(r.foodName.trim().toLowerCase()))
}
