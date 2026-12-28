/**
 * What a challenge measures, and whether somebody finished it.
 *
 * Pure, no imports, so a verifier RUNS these rules instead of reading them.
 *
 * THE METRIC IS THE WHOLE POINT. The brief forbids ranking members by
 * lowest calories, fastest weight loss, lowest body weight, longest
 * workout, excessive volume or ignoring rest days, and forbids rewarding
 * unnecessary extra workouts. Both goals here measure a member against
 * THEIR OWN prescribed plan, which is the metric the leaderboard moved to
 * on 27 December: somebody training three days a week can finish a
 * challenge as completely as somebody training six, and nobody gains
 * anything by training through a rest day.
 *
 * The database refuses any other goal (see the CHECK constraint in
 * supabase/migrations/20261228_community_challenges.sql). This file is the
 * second of the two layers, not the only one.
 */

/** The only goals that exist. Mirrors the CHECK constraint exactly. */
export const GOAL_TYPES = ['plan_completion', 'weekly_consistency'] as const
export type GoalType = (typeof GOAL_TYPES)[number]

/**
 * Metrics a challenge may never be built on, named so a verifier can check
 * that none of them appears as a goal. Listed because every one of them is
 * an obvious thing to build in a fitness app and writes itself.
 */
export const FORBIDDEN_METRICS = [
  'weight_loss',
  'lowest_weight',
  'lowest_calories',
  'longest_workout',
  'total_volume',
  'most_workouts',
] as const

/** Nothing more than your whole plan is ever asked for. */
export const MAX_GOAL_PERCENT = 100
/** A window shorter than a week cannot carry a weekly measure. */
export const MIN_WINDOW_DAYS = 7

export interface Challenge {
  id: string
  title: string
  startsOn: string
  endsOn: string
  goalType: GoalType
  goalPercent: number | null
  publishedAt: string | null
}

/** One member's standing in one challenge. */
export interface Standing {
  /** Sessions finished inside the window, warm-ups and empty sessions out. */
  completed: number
  /** Sessions their own plan called for across the window. */
  scheduled: number
  /** Weeks of the window in which they trained at all. */
  weeksTrained: number
  /** Weeks the window spans. */
  weeksTotal: number
}

export function isGoalType(v: string): v is GoalType {
  return (GOAL_TYPES as readonly string[]).includes(v)
}

/**
 * How far through, as a percentage, capped at 100.
 *
 * Capped for the same reason the leaderboard is: without it, the way to
 * lead is to train more than you were asked to, which is the volume race
 * the brief rules out. Returns 0 rather than NaN when nothing was
 * scheduled, because a member with no live program has no plan to complete
 * and must never be shown as having finished one.
 */
export function progressOf(c: Pick<Challenge, 'goalType' | 'goalPercent'>, s: Standing): number {
  if (c.goalType === 'weekly_consistency') {
    if (!Number.isFinite(s.weeksTotal) || s.weeksTotal <= 0) return 0
    if (!Number.isFinite(s.weeksTrained) || s.weeksTrained <= 0) return 0
    return Math.min(100, Math.round((s.weeksTrained / s.weeksTotal) * 100))
  }
  if (!Number.isFinite(s.scheduled) || s.scheduled <= 0) return 0
  if (!Number.isFinite(s.completed) || s.completed <= 0) return 0
  return Math.min(100, Math.round((s.completed / s.scheduled) * 100))
}

/**
 * Did they finish it?
 *
 * weekly_consistency means every week, which is why it compares to 100 and
 * not to a target -- "most weeks" is a different, softer promise and the
 * challenge does not make it.
 */
export function hasCompleted(c: Pick<Challenge, 'goalType' | 'goalPercent'>, s: Standing): boolean {
  const p = progressOf(c, s)
  if (c.goalType === 'weekly_consistency') return p >= 100
  const target = c.goalPercent
  if (target == null || !Number.isFinite(target) || target <= 0) return false
  return p >= Math.min(MAX_GOAL_PERCENT, target)
}

/**
 * Whole weeks the window spans, counting a part week as one.
 *
 * A WEEK HERE IS SEVEN DAYS FROM THE START DATE, not a calendar week. This
 * first counted calendar weeks on one side and window-length-over-seven on
 * the other, and the two disagree whenever a challenge does not begin on a
 * Monday: modelled over 1-28 December, a member came out at "5 of 4 weeks".
 * The cap kept the percentage honest, so nothing was scored wrongly -- but
 * "5 of 4 weeks" would have been printed on the screen, and a number that
 * cannot be true is worse than a number that is merely unflattering.
 *
 * Seven-day blocks from the start also happen to be the fair reading of
 * "train every week it runs": with calendar weeks, a challenge starting on
 * a Saturday would demand a session in a one-day week nobody could plan
 * for.
 */
export function weeksBetween(startsOn: string, endsOn: string): number {
  const days = daysBetween(startsOn, endsOn)
  if (days <= 0) return 0
  return Math.max(1, Math.ceil(days / 7))
}

/**
 * Which seven-day block of the challenge a date falls in, counting from 0.
 *
 * The counterpart to weeksBetween, and the reason the two can no longer
 * disagree: both measure from the start date in sevens. Returns null for a
 * date outside the window, so a session logged before a challenge began
 * cannot count toward it.
 */
export function weekIndexOf(startsOn: string, date: string, endsOn?: string): number | null {
  const a = Date.parse(startsOn + 'T00:00:00Z')
  const d = Date.parse(date + 'T00:00:00Z')
  if (!Number.isFinite(a) || !Number.isFinite(d) || d < a) return null
  if (endsOn) {
    const e = Date.parse(endsOn + 'T00:00:00Z')
    if (Number.isFinite(e) && d > e) return null
  }
  return Math.floor(Math.round((d - a) / 86400000) / 7)
}

/**
 * Is this challenge running on this date? Both ends inclusive.
 *
 * Takes the date as a string rather than reading a clock, because on the
 * server a clock is UTC and says tomorrow after 7pm in New York. Callers
 * pass localDateFor(timezone).
 */
export function phaseOf(c: Pick<Challenge, 'startsOn' | 'endsOn'>, todayLocalDate: string):
  'upcoming' | 'running' | 'finished' {
  if (todayLocalDate < c.startsOn) return 'upcoming'
  if (todayLocalDate > c.endsOn) return 'finished'
  return 'running'
}

/* daysBetween is declared before weeksBetween uses it; both are plain
   function declarations, so order does not matter to the runtime, but it
   does to somebody reading. */
/** Days the window spans, both ends inclusive. */
export function daysBetween(startsOn: string, endsOn: string): number {
  const x = Date.parse(startsOn + 'T00:00:00Z')
  const y = Date.parse(endsOn + 'T00:00:00Z')
  if (!Number.isFinite(x) || !Number.isFinite(y) || y < x) return 0
  return Math.round((y - x) / 86400000) + 1
}

/**
 * How many sessions this member's own plan calls for across the window.
 *
 * Pro-rated by DAYS, not rounded up to whole weeks. A ten-day window asks
 * for about one and a half weeks of training, and counting it as two weeks
 * would set a target nobody was ever prescribed -- which, on a goal
 * measured as a share of your own plan, quietly turns into "train more
 * than your plan to pass".
 *
 * Returns null, never a number, when there is no live program to read.
 * There is no default of three sessions a week and there must not be: five
 * of the eighteen members have no target at all, and inventing one would
 * mark them failed against a plan nobody gave them.
 */
export function scheduledOver(
  perWeek: number | null | undefined,
  startsOn: string,
  endsOn: string,
): number | null {
  if (perWeek == null || !Number.isFinite(perWeek) || perWeek <= 0) return null
  const days = daysBetween(startsOn, endsOn)
  if (days <= 0) return null
  return Math.max(1, Math.round((perWeek * days) / 7))
}

/** Members only ever see a published challenge. */
export function isVisibleToMembers(c: Pick<Challenge, 'publishedAt'>): boolean {
  return c.publishedAt != null
}
