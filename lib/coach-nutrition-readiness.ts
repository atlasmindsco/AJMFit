/**
 * What an empty coach review queue actually means.
 *
 * WHAT WAS WRONG. app/luffy/nutrition/page.tsx showed, when the queue was
 * empty: "Nothing waiting. The review runs weekly. Clients on track never
 * appear here." The first sentence was true. The second told Anthony the queue
 * was empty BECAUSE his clients were doing well.
 *
 * MEASURED ON THE LIVE DATABASE, 29 Dec 2026:
 *
 *   nutrition_adjustments   0 rows  -- not one proposal has ever existed
 *   check_ins               0 rows  -- nobody has ever submitted one
 *   body_metrics            7 weigh-ins across 18 clients
 *   clients with 0 or 1 weigh-in                          17 of 18
 *   clients with no food logged at all                    13 of 18
 *   clients with a calorie target                         18 of 18
 *
 * The engine needs MIN_WEIGH_INS in EACH of two windows -- four weigh-ins per
 * client, two recent and two prior, separated by MIN_DAYS. The best-equipped
 * client on the roster has three. So the engine returns insufficient_data for
 * everybody and the queue is empty because NOTHING CAN REACH IT, not because
 * sixteen people are eating well.
 *
 * AN EMPTY QUEUE THAT LOOKS CALM IS THE WORST STATE A DASHBOARD CAN BE IN,
 * because it is indistinguishable from a healthy one. The same mistake was
 * found in the community analytics, where community_profiles had zero rows and
 * every downstream zero read as a choice rather than a blockage. Zero out of
 * zero is never zero per cent.
 *
 * So this module answers one question honestly: for each client, can the
 * engine form a view at all, and if not, what is missing?
 */
import { MIN_DAYS, MIN_WEIGH_INS } from '@/lib/nutrition-adjustment'

/** What exists for one client, counted from the database. */
export interface ClientEvidence {
  /** Weigh-ins with a weight recorded, ever. */
  weighIns: number
  /** Days spanned by the first and last weigh-in. 0 when fewer than two. */
  weighInSpanDays: number
  /** Check-ins submitted, which is where adherence, hunger and sleep come from. */
  checkIns: number
  /** Days of substantially logged food, per lib/log-completeness.ts. */
  substantialLogDays: number
  /** Whether a calorie target has been set for them at all. */
  hasTarget: boolean
}

export type Readiness =
  /** The engine can form a view. Silence about this client means something. */
  | 'assessable'
  /** Weighs in, but not enough times or not far enough apart. */
  | 'needs_more_weigh_ins'
  /** Has never weighed in. Nothing to reason from. */
  | 'never_weighed_in'
  /** No target set, so there is nothing to adjust. */
  | 'no_target'

/**
 * Weigh-ins a client needs in total: MIN_WEIGH_INS in the recent window and
 * MIN_WEIGH_INS in the prior one. Derived rather than retyped, so it cannot
 * drift from lib/nutrition-adjustment.ts.
 */
export const WEIGH_INS_NEEDED = MIN_WEIGH_INS * 2

/** Days the weigh-ins must span, taken from the engine's own threshold. */
export const SPAN_NEEDED = MIN_DAYS

export function readinessOf(e: ClientEvidence): Readiness {
  if (!e.hasTarget) return 'no_target'
  if (e.weighIns === 0) return 'never_weighed_in'
  if (e.weighIns < WEIGH_INS_NEEDED || e.weighInSpanDays < SPAN_NEEDED) {
    return 'needs_more_weigh_ins'
  }
  return 'assessable'
}

/** What one client is short of, in words, or null when nothing. */
export function missingFor(e: ClientEvidence): string | null {
  switch (readinessOf(e)) {
    case 'assessable':
      return null
    case 'no_target':
      return 'No calorie target set, so there is nothing for the review to adjust.'
    case 'never_weighed_in':
      return `Has never weighed in. The review needs ${WEIGH_INS_NEEDED} weigh-ins spanning ${SPAN_NEEDED} days before it can say anything.`
    case 'needs_more_weigh_ins': {
      const short = WEIGH_INS_NEEDED - e.weighIns
      if (short > 0) {
        return `${e.weighIns} ${e.weighIns === 1 ? 'weigh-in' : 'weigh-ins'} so far, and the review needs ${WEIGH_INS_NEEDED}.`
      }
      return `${e.weighIns} weigh-ins, but only ${e.weighInSpanDays} days apart, and the review needs ${SPAN_NEEDED}.`
    }
  }
}

export interface QueueMeaning {
  /** How many clients the engine could form a view about. */
  assessable: number
  /** Everybody else, by reason. */
  needsMoreWeighIns: number
  neverWeighedIn: number
  noTarget: number
  total: number
  /**
   * TRUE only when at least one client is assessable. An empty queue means
   * "nobody needs a change" ONLY if somebody could have needed one.
   */
  silenceIsMeaningful: boolean
  /** The headline to show above an empty queue. */
  headline: string
  /** The explanation under it. */
  detail: string
}

/**
 * Read an empty queue honestly.
 *
 * Called with every client, not only the ones with data: a roster of eighteen
 * where seventeen cannot be assessed is the fact worth showing.
 */
export function explainEmptyQueue(clients: readonly ClientEvidence[]): QueueMeaning {
  let assessable = 0
  let needsMoreWeighIns = 0
  let neverWeighedIn = 0
  let noTarget = 0
  for (const c of clients) {
    switch (readinessOf(c)) {
      case 'assessable':
        assessable++
        break
      case 'needs_more_weigh_ins':
        needsMoreWeighIns++
        break
      case 'never_weighed_in':
        neverWeighedIn++
        break
      case 'no_target':
        noTarget++
        break
    }
  }
  const total = clients.length
  const silenceIsMeaningful = assessable > 0
  const cannot = total - assessable

  const headline = silenceIsMeaningful
    ? 'Nothing waiting'
    : total === 0
      ? 'No clients yet'
      : 'The review cannot run for anybody yet'

  const detail = silenceIsMeaningful
    ? `${assessable} of ${total} ${
        assessable === 1 ? 'client has' : 'clients have'
      } enough weigh-ins for the review to form a view. ${
        assessable === 1 ? 'That client is' : 'Those clients are'
      } on track. The other ${cannot} ${
        cannot === 1 ? 'has' : 'have'
      } too little to go on, so an empty queue says nothing about them.`
    : total === 0
      ? 'Nobody is on the roster.'
      : `None of the ${total} clients has the ${WEIGH_INS_NEEDED} weigh-ins spanning ${SPAN_NEEDED} days that the review needs, so it returns "not enough data" for every one of them. An empty queue here does NOT mean they are on track -- it means nothing has been measured. ${
          neverWeighedIn > 0
            ? `${neverWeighedIn} ${
                neverWeighedIn === 1 ? 'has' : 'have'
              } never weighed in at all.`
            : ''
        }`.trim()

  return {
    assessable,
    needsMoreWeighIns,
    neverWeighedIn,
    noTarget,
    total,
    silenceIsMeaningful,
    headline,
    detail,
  }
}
