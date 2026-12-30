/**
 * Whether a logged day is complete enough to average.
 *
 * WHAT WAS WRONG. The nutrition screen averaged every day with any calories at
 * all: `weekly.filter((d) => d.calories > 0)`. One apple made a day count as a
 * logged day, and its 95 calories then dragged the average down. The figure was
 * labelled "Average X cal across N logged days", which reads as a statement
 * about what the client eats.
 *
 * MEASURED ON THE LIVE LOGS, 67 client-days, 29 Dec 2026:
 *
 *   entries per day      1: 18 days (27%)   2: 5    3: 9    4: 11    5+: 24
 *
 *   median share of the client's calorie target actually reached:
 *     1 meal slot covered   17%   (35 days)
 *     2 slots               49%   ( 8 days)
 *     3 slots               62%   (14 days)
 *     4 slots               85%   (10 days)
 *
 * A day at 17% of target is not a day somebody ate 300 calories. It is a day
 * somebody logged breakfast and stopped. Three of the five clients with enough
 * data were being shown a materially wrong average -- one read 1,292 cal/day
 * where their substantially-logged days averaged 1,913, and another 1,250
 * against 2,114. A client dieting on the lower figure would eat less than they
 * need, and a coach reading it would cut calories that did not need cutting.
 *
 * WHY MEAL COVERAGE AND NOT ENTRY COUNT. The brief is explicit -- "Do not infer
 * completeness solely from the number of food entries" -- and the measurement
 * agrees with it. Against the share of target actually reached, slots covered
 * correlates at 0.860 and entry count at 0.752. Five snacks and no meals is
 * five entries; it is not a day.
 *
 * WHAT THIS DOES NOT CLAIM. Nothing here can know a day was FULLY logged. Even
 * four-slot days reach a median 85% of target, so "substantial" means worth
 * averaging, not confirmed. That is why the screen also says how many days were
 * left out: a filtered average presented without its exclusions is its own kind
 * of lie, and the brief asks for the distinction between missing and zero to
 * survive all the way to what the client reads.
 */

import { PARTIAL_DAY_CALORIES } from '@/lib/food-log-quality'

/** One day's logging, as the screen has it. */
export interface LoggedDaySummary {
  date: string
  calories: number
  /** Distinct meal slots -- breakfast, lunch, dinner, snack -- with an entry. */
  mealsCovered: number
  /** Rows written that day. Kept for the record; NOT the completeness test. */
  entries: number
}

export type DayCompleteness =
  /** Nothing logged. Not a zero-calorie day -- an unlogged one. */
  | 'empty'
  /** Something logged, but not enough of a day to average. */
  | 'partial'
  /** Enough of the day is there to be worth averaging. Never "confirmed". */
  | 'substantial'

/**
 * Meal slots a day must cover to be worth averaging.
 *
 * Three. The measured jump is at this boundary: two slots reach a median 49%
 * of target and three reach 62%, and no three-slot day in the live data falls
 * below 31%. Two is a breakfast and a snack.
 */
export const SLOTS_FOR_SUBSTANTIAL = 3

/**
 * THERE IS ONE OTHER PARTIAL-DAY RULE IN THIS CODEBASE, and this reconciles
 * with it rather than competing.
 *
 * lib/food-log-quality.ts has PARTIAL_DAY_CALORIES (800), used by the food log
 * review to flag a day whose TOTAL is too low to read as a finished log. That
 * file's own comment already said where the damage shows -- "what a partial day
 * DOES reach is the client's own weekly chart, where it draws as a very short
 * bar" -- and the weekly average was never actually fixed. This module is that
 * fix, so the two must not disagree.
 *
 * MEASURED, 67 live client-days: the coverage rule is strictly stricter. Both
 * call 34 days partial, coverage alone calls another 9 partial, and there is
 * NOT ONE day the calorie rule calls partial that coverage calls substantial.
 *
 * WHY COVERAGE LEADS. Excluding days because their calorie total is low, then
 * averaging the calorie totals that remain, is circular -- the figure is biased
 * upward by construction. It is visible in the data: for one client the calorie
 * rule keeps a day of 807 calories, and cannot by definition keep anything
 * lower, reporting an average of 1,004. Meal coverage is independent of the
 * number being averaged, so it does not bias it.
 *
 * WHY THE CALORIE FLOOR IS STILL APPLIED. Three tiny entries across three slots
 * would pass the coverage test while totalling almost nothing. No such day
 * exists in the live data -- 0 of 67 -- but it is possible, and such a day is
 * far more likely to be an abandoned log than a real one. So a day must clear
 * BOTH tests. Honestly stated: in that corner case this reintroduces the mild
 * upward bias described above. It is accepted because the alternative is
 * averaging in a day that almost certainly did not happen, and because the
 * import means there is ONE definition of "too little to be a day" rather than
 * a second copy of the number.
 */
export function completenessOf(day: LoggedDaySummary): DayCompleteness {
  if (day.entries === 0 || day.calories <= 0) return 'empty'
  if (day.mealsCovered < SLOTS_FOR_SUBSTANTIAL) return 'partial'
  if (day.calories < PARTIAL_DAY_CALORIES) return 'partial'
  return 'substantial'
}

export interface WeeklyIntake {
  /** Mean calories over substantially-logged days, or null when there are none. */
  average: number | null
  /** How many days that average is built on. */
  countedDays: number
  /** Days with something logged but not enough of a day. */
  partialDays: number
  /** Days with nothing logged at all. */
  emptyDays: number
  /**
   * What to tell the client about the days left out, or null when none were.
   * Factual, never scolding: a partly logged day is a thing that happened, not
   * a failing, and the brief asks for confirmation to be sought "without
   * shaming users".
   */
  note: string | null
}

/**
 * The week's intake, counting only the days that can carry the claim.
 *
 * Returns average null rather than a number built on partial days. A client
 * with nothing substantial logged is told what is missing instead of being
 * shown a figure that would mislead them.
 */
export function weeklyIntake(days: readonly LoggedDaySummary[]): WeeklyIntake {
  const counted: LoggedDaySummary[] = []
  let partialDays = 0
  let emptyDays = 0
  for (const day of days) {
    const state = completenessOf(day)
    if (state === 'substantial') counted.push(day)
    else if (state === 'partial') partialDays++
    else emptyDays++
  }

  const average =
    counted.length === 0
      ? null
      : Math.round(counted.reduce((sum, d) => sum + d.calories, 0) / counted.length)

  let note: string | null = null
  if (counted.length === 0 && partialDays > 0) {
    note = `${partialDays} ${
      partialDays === 1 ? 'day has' : 'days have'
    } part of the day logged, which is not enough to average. Log a full day and this fills in.`
  } else if (partialDays > 0) {
    note = `${partialDays} other ${
      partialDays === 1 ? 'day was' : 'days were'
    } only partly logged, so ${partialDays === 1 ? 'it is' : 'they are'} not in this average.`
  }

  return { average, countedDays: counted.length, partialDays, emptyDays, note }
}

/**
 * Days at or near target, counted on the same basis as the average.
 *
 * Separate from weeklyIntake so the two can never drift onto different day
 * sets: "on target 2 of 7" beside an average built from 3 days was the kind of
 * mismatch that makes a client distrust the whole screen.
 */
export const ON_TARGET_BAND = 0.15

export function onTargetDays(
  days: readonly LoggedDaySummary[],
  targetCalories: number
): { onTarget: number; outOf: number } {
  const counted = days.filter((d) => completenessOf(d) === 'substantial')
  /*
   * BELT AND BRACES, AND MEASURED AS SUCH. Mutation testing could not kill
   * this line: with a target of 0 the band below is 0 too, so the filter
   * rejects every day anyway and the result is identical. Proved rather than
   * assumed -- 210 input combinations, byte-identical output, against a
   * control change that did differ.
   *
   * It stays because it states the intent, and because the equivalence holds
   * only while the band is a proportion of the target. Anyone making the band
   * a flat number of calories would make a no-target client "on target" every
   * day without this.
   */
  if (targetCalories <= 0) return { onTarget: 0, outOf: counted.length }
  const onTarget = counted.filter(
    (d) => Math.abs(d.calories - targetCalories) < targetCalories * ON_TARGET_BAND
  ).length
  return { onTarget, outOf: counted.length }
}
