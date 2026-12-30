/**
 * Whether what a client logged and what the scale did can say what they burn.
 *
 * Phase 7 of the nutrition brief asks for adaptive expenditure: instead of
 * trusting the Mifflin-St Jeor estimate forever, work out what somebody
 * actually burns from their own data. The concept is sound -- expenditure
 * genuinely adapts ([[RES-027]]) -- and the arithmetic is trivial:
 *
 *     observed maintenance = mean daily intake - (pounds changed x 3500 / days)
 *
 * THE ARITHMETIC IS NOT THE PROBLEM. Both of its inputs are, and this module
 * exists to say so in code rather than in a comment nobody reads.
 *
 * WHAT THE EVIDENCE SAYS ABOUT THE INTAKE TERM. [[RES-026]], Lichtman 1992 in
 * the NEJM, measured ten people who reported they could not lose weight under
 * 1,200 calories a day. Their measured expenditure was "within 5 percent of the
 * predicted values" -- the equation was right. They had "underreported their
 * actual food intake by an average (+/- SD) of 47 +/- 16 percent". Put that
 * error into the formula above and the derived maintenance comes out far too
 * LOW, so the app would tell a client with a normal metabolism that theirs is
 * slow, and then advise eating even less. That is the precise false conclusion
 * the paper was written to refute, and the app would be saying it in its own
 * voice, which a client has more reason to believe than a guess.
 *
 * WHAT THE EVIDENCE SAYS ABOUT THE WEIGHT TERM. [[RES-027]], Hall 2011 in the
 * Lancet: "the bodyweight response to a change of energy intake is slow, with
 * half times of about 1 year". A fortnight of weigh-ins is mostly water, gut
 * contents and noise. The 3,500-per-pound constant is a short-horizon
 * approximation, which is also why the goal-date projection is capped at 26
 * weeks.
 *
 * WHAT THIS MODULE THEREFORE DOES. It does not produce an expenditure figure.
 * It produces either a refusal with a reason, or a COMPARISON: whether the
 * client's own data is consistent with the equation's estimate, and when it is
 * not, which explanation the evidence favours -- which is the logging, not the
 * metabolism. It returns a range, never a point.
 *
 * MEASURED AGAINST THE LIVE DATABASE, 29 Dec 2026: 7 weigh-ins exist in total
 * across 18 clients, 5 clients have exactly one, one client has three. Zero
 * clients clear the gates below. So this ships refusing everybody, which is
 * the honest state of the data and not a bug.
 *
 * AND IT IS WIRED TO NOTHING. No screen reads it, no target is derived from
 * it, and ADAPTIVE_EXPENDITURE_ENABLED is false. The brief requires a feature
 * flag for experimental algorithms and requires that an adaptive model not be
 * called validated before it is tested. It has not been tested. It is off.
 */

/**
 * The flag the brief asks for. FALSE, and it must stay false until a
 * registered dietitian has reviewed the method and there is enough data to
 * test it against. Flipping this alone does not wire it to anything; it is the
 * switch that would allow that work to begin.
 */
export const ADAPTIVE_EXPENDITURE_ENABLED = false

/**
 * Days of substantially logged food needed before the intake term means
 * anything. lib/log-completeness.ts decides what counts as substantial; a
 * partly logged day is worse than no day here, because it biases the mean down
 * in the same direction as the reporting error.
 */
export const MIN_LOGGED_DAYS = 14

/**
 * Weigh-ins needed. THREE, not two, matching MIN_WEIGH_INS_FOR_TREND in
 * lib/weekly-report.ts: two points are a line through noise, and the brief
 * says not to infer expenditure from isolated weigh-ins.
 */
export const MIN_WEIGH_INS = 3

/**
 * Days the weigh-ins must span. Four weeks is already short against a response
 * half-time of about a year ([[RES-027]]); it is the floor at which the signal
 * begins to clear daily fluctuation, not a window that settles anything.
 */
export const MIN_SPAN_DAYS = 28

/**
 * The share of days in the window that must be logged. Fourteen logged days
 * spread over three months is not a fortnight of data: the unlogged days carry
 * calories too, and treating the logged ones as representative assumes exactly
 * what cannot be assumed.
 */
export const MIN_LOGGED_SHARE = 0.7

/**
 * How wide the reported range is, as a share either side of the midpoint.
 *
 * NOT A CONFIDENCE INTERVAL, and not called one. It is set from the standard
 * deviation of the under-reporting error in [[RES-026]] -- 47 +/- 16 percent --
 * which bounds how far wrong the intake term can be even in a client who is
 * trying. Anyone computing a real interval would need a validation set this app
 * does not have.
 */
export const RANGE_SHARE = 0.16

export type AdaptiveRefusal =
  /** The flag is off. Checked first, so nothing else can override it. */
  | 'disabled'
  | 'not_enough_logged_days'
  | 'not_enough_weigh_ins'
  | 'window_too_short'
  | 'logging_too_sparse'

export interface AdaptiveInputs {
  /** Days judged substantial by lib/log-completeness.ts, with their calories. */
  substantialDays: readonly { date: string; calories: number }[]
  /** Every weigh-in in the window, earliest first. */
  weighIns: readonly { date: string; weightLb: number }[]
  /** What lib/nutrition-goals.ts estimates this client burns. */
  equationMaintenance: number
}

export type AgreementVerdict =
  /** The client's data sits inside the range around the equation's figure. */
  | 'consistent'
  /** The data implies they burn LESS. Most likely explanation: under-logging. */
  | 'implies_lower'
  /** The data implies they burn MORE. */
  | 'implies_higher'

export interface AdaptiveComparison {
  verdict: AgreementVerdict
  /** The arithmetic's own answer, for the record. NOT to be shown as fact. */
  impliedMaintenance: number
  /** The range around it. Always reported instead of the midpoint alone. */
  low: number
  high: number
  daysOfLogging: number
  weighIns: number
  spanDays: number
  poundsChanged: number
  /**
   * What to say. Names the likelier explanation when the data disagrees, and
   * never tells anyone their metabolism is slow.
   */
  note: string
}

export type AdaptiveResult =
  | { ok: false; refusal: AdaptiveRefusal; detail: string }
  | { ok: true; comparison: AdaptiveComparison }

/** Days between two ISO dates. */
function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(b) - Date.parse(a)) / 86400000)
}

/**
 * The constant the comparison leans on, re-exported from where it is defined
 * rather than retyped. Phase 3 found this number written out by hand in three
 * separate files.
 */
import { CALORIES_PER_POUND } from '@/lib/nutrition-goals'

/**
 * Whether the DATA alone would allow a comparison, ignoring the flag.
 *
 * Separated from compareToEquation so the gates can be tested without a test
 * hook that bypasses the flag -- a hook like that is the very thing the flag
 * exists to prevent, and it would be the first thing to rot. Returns null when
 * every gate is cleared, which never by itself permits anything: the flag is
 * still checked first by the only exported entry point.
 */
export function dataRefusal(
  i: AdaptiveInputs
): { refusal: AdaptiveRefusal; detail: string } | null {
  if (i.substantialDays.length < MIN_LOGGED_DAYS) {
    return {
      refusal: 'not_enough_logged_days',
      detail: `${i.substantialDays.length} fully logged ${
        i.substantialDays.length === 1 ? 'day' : 'days'
      }, and this needs ${MIN_LOGGED_DAYS}.`,
    }
  }

  if (i.weighIns.length < MIN_WEIGH_INS) {
    return {
      refusal: 'not_enough_weigh_ins',
      detail: `${i.weighIns.length} ${
        i.weighIns.length === 1 ? 'weigh-in' : 'weigh-ins'
      }, and this needs ${MIN_WEIGH_INS}. Two points cannot tell a trend from a bad morning.`,
    }
  }

  const first = i.weighIns[0]
  const last = i.weighIns[i.weighIns.length - 1]
  const spanDays = daysBetween(first.date, last.date)
  if (spanDays < MIN_SPAN_DAYS) {
    return {
      refusal: 'window_too_short',
      detail: `The weigh-ins cover ${spanDays} days, and this needs ${MIN_SPAN_DAYS}. Weight takes about a year to come halfway to a new level, so a short window is mostly water.`,
    }
  }

  const share = i.substantialDays.length / (spanDays + 1)
  if (share < MIN_LOGGED_SHARE) {
    return {
      refusal: 'logging_too_sparse',
      detail: `${i.substantialDays.length} logged days across ${
        spanDays + 1
      } means ${Math.round(share * 100)}% of the window, and this needs ${Math.round(
        MIN_LOGGED_SHARE * 100
      )}%. The unlogged days had calories in them too.`,
    }
  }

  return null
}

/**
 * The only entry point. Checks the flag FIRST, then the data.
 */
export function compareToEquation(i: AdaptiveInputs): AdaptiveResult {
  if (!ADAPTIVE_EXPENDITURE_ENABLED) {
    return {
      ok: false,
      refusal: 'disabled',
      detail:
        'Adaptive expenditure is switched off. The method has not been tested against real outcomes and no dietitian has reviewed it.',
    }
  }

  const refused = dataRefusal(i)
  if (refused) return { ok: false, ...refused }

  return { ok: true, comparison: buildComparison(i) }
}

/**
 * The comparison arithmetic, separated so it can be tested.
 *
 * FOUND BY MUTATION TESTING: while this lived inside compareToEquation it was
 * unreachable, because the flag refuses before it runs. Three deliberate
 * breakages went unnoticed -- comparing the equation to the midpoint instead
 * of the range, flipping the verdict direction, and collapsing the range to
 * one side -- because nothing exercised the maths at all. The gates were
 * extracted for the same reason and this follows them.
 *
 * Calling this does not deliver anything to anybody: compareToEquation is the
 * only entry point and it still checks the flag first. It assumes the gates
 * have passed, so it is not safe to call on thin data.
 */
export function buildComparison(i: AdaptiveInputs): AdaptiveComparison {
  const first = i.weighIns[0]
  const last = i.weighIns[i.weighIns.length - 1]
  const spanDays = daysBetween(first.date, last.date)

  const meanIntake =
    i.substantialDays.reduce((s, d) => s + d.calories, 0) / i.substantialDays.length
  const poundsChanged = last.weightLb - first.weightLb
  /*
   * TWO DIFFERENT QUANTITIES, AND THEY ARE NOT THE SAME NUMBER. Found by
   * mutation testing: removing the "+ 1" here changed the answer and no check
   * noticed, because the assertion covering it was a loose range.
   *
   * The energy difference accumulated over the time ELAPSED between the first
   * and last weigh-in, which is spanDays -- 29 days between 1 and 30 November,
   * not 30. The logging-share gate above divides by spanDays + 1 for a
   * different reason: it counts how many calendar days were AVAILABLE to log,
   * and both endpoints are days you could log on. Conflating the two put the
   * implied figure out by about 16 calories a day on a four-pound change.
   */
  const impliedMaintenance =
    meanIntake - (poundsChanged * CALORIES_PER_POUND) / spanDays

  const low = Math.round(impliedMaintenance * (1 - RANGE_SHARE))
  const high = Math.round(impliedMaintenance * (1 + RANGE_SHARE))

  /* The verdict compares the RANGE to the equation, not the midpoint. A
     midpoint comparison would call almost everything a disagreement. */
  let verdict: AgreementVerdict = 'consistent'
  if (i.equationMaintenance > high) verdict = 'implies_lower'
  else if (i.equationMaintenance < low) verdict = 'implies_higher'

  /*
   * THE WORDING IS THE WHOLE POINT OF THIS MODULE.
   *
   * When the data says somebody burns less than the equation predicts, the
   * evidence says the likeliest cause is the logging, not the metabolism
   * ([[RES-026]]: measured expenditure within 5% of predicted, intake
   * under-reported by 47%). So that branch names the logging first and never
   * uses the phrase a client is braced to hear.
   */
  const note =
    verdict === 'consistent'
      ? `Your logged food and your weight change line up with the estimate of about ${Math.round(
          i.equationMaintenance
        )} calories a day. This is a check, not a measurement.`
      : verdict === 'implies_lower'
        ? `Your logged food and your weight change work out lower than the ${Math.round(
            i.equationMaintenance
          )} a day we estimate. The usual reason is calories that did not get logged rather than a slow metabolism -- when this was actually measured, people's metabolisms matched the estimate and their food diaries were out by about half. Worth logging a careful fortnight before changing anything.`
        : `Your logged food and your weight change work out higher than the ${Math.round(
            i.equationMaintenance
          )} a day we estimate. That can happen with more daily movement than the activity setting assumes.`

  return {
      verdict,
      impliedMaintenance: Math.round(impliedMaintenance),
      low,
      high,
      daysOfLogging: i.substantialDays.length,
      weighIns: i.weighIns.length,
      spanDays,
      poundsChanged: Number(poundsChanged.toFixed(1)),
      note,
  }
}
