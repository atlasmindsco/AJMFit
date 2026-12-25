/**
 * A weigh-in that cannot be right, and one that probably is not.
 *
 * `validateSetup` already refuses a weight outside 60-700 lb at onboarding.
 * The WEEKLY check-in -- the one clients are actually asked to do, every week,
 * forever -- validated nothing at all: a bare `Number(input)` straight into
 * body_metrics. Its placeholder is "185", so "1850" is one slipped finger away.
 *
 * WHAT THAT COSTS, precisely, because the engine turned out to be well
 * defended. Running a typo through decideAdjustment on 24 Dec 2026: 1850 lb
 * returns `gaining_in_deficit`, 18.5 lb returns `rapid_loss`, and BOTH
 * escalate to a human and change no calories. MAX_STEP caps any single move at
 * 10% and calorieFloorFor sets a hard floor underneath. The engine will not
 * act on a typo.
 *
 * But escalating is not free. `gaining_in_deficit` tells Anthony a client is
 * putting on weight while eating in a deficit -- a signal he is meant to take
 * seriously and possibly act on medically. Spending that on a slipped digit
 * wastes his attention and teaches him to discount the alarm, which is how a
 * real one gets missed. The client meanwhile sees a progress chart with a
 * spike in it.
 *
 * TWO RULES, DELIBERATELY DIFFERENT IN STRENGTH.
 *
 * The absolute bound REFUSES, because no honest weigh-in lands outside it and
 * the same range is already enforced at onboarding.
 *
 * The jump check only WARNS. A long gap between weigh-ins makes a large real
 * change ordinary, and refusing it would throw away true data to catch a
 * typo -- the wrong trade when the engine already declines to act on either.
 * The client is told, and decides.
 */

/** Same range validateSetup enforces at onboarding. One rule, two doors. */
export const MIN_CREDIBLE_WEIGHT = 60
export const MAX_CREDIBLE_WEIGHT = 700

/**
 * Daily allowance for the jump check. Water alone can move a person a few
 * pounds overnight, so this is generous: it exists to catch a digit, not to
 * audit anybody's week.
 */
const LB_PER_DAY = 2
/** Never flag a change smaller than this, however short the gap. */
const MIN_JUMP = 10

/** Why this number cannot be a bodyweight, or null if it could be. */
export function implausibleWeight(lb: unknown): string | null {
  const n = Number(lb)
  if (!Number.isFinite(n)) return 'That does not look like a number.'
  if (n < MIN_CREDIBLE_WEIGHT) return `${n} lb is lower than we can record. Check the number.`
  if (n > MAX_CREDIBLE_WEIGHT) return `${n} lb is higher than we can record. Check the number.`
  return null
}

/**
 * A change worth a second look, or null. Never an error — the caller shows
 * this and carries on if the client says it is right.
 *
 * `daysApart` falls back to a week, which is the check-in cadence.
 */
export function surprisingWeightChange(
  lb: number,
  previous: number | null | undefined,
  daysApart: number | null | undefined
): string | null {
  const n = Number(lb)
  const p = Number(previous)
  if (!Number.isFinite(n) || !Number.isFinite(p) || p <= 0) return null

  const days = Number.isFinite(Number(daysApart)) && Number(daysApart) > 0 ? Number(daysApart) : 7
  const allowed = Math.max(MIN_JUMP, days * LB_PER_DAY)
  const change = n - p
  if (Math.abs(change) <= allowed) return null

  const dir = change > 0 ? 'more' : 'less'
  return `That is ${Math.abs(Math.round(change))} lb ${dir} than your last weigh-in. Worth double-checking before you send it.`
}
