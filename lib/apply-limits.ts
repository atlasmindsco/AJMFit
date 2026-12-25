/**
 * How much of the public application form one stranger may use.
 *
 * /api/apply takes no authentication, by design -- it is the front door of the
 * business and all seventeen current clients came through it. But it writes
 * rows and, for a Blueprint application, creates a confirmed auth account and
 * EMAILS A PASSWORD to whatever address was typed in. Nothing stopped that
 * running in a loop, so anyone could have made ajmfit.com send "Welcome to
 * AJM Fit, here is your password" to a thousand strangers, from Anthony's own
 * domain and at the cost of its sending reputation.
 *
 * Nobody has: 19 applications in eight months. This is a bound on the damage,
 * not a response to an incident.
 *
 * THE NUMBERS ARE DELIBERATELY ENORMOUS. Measured against production on
 * 24 Dec 2026: the busiest hour ever had ONE application, the busiest day
 * THREE, and nobody has ever sent two in a day. A real applicant cannot reach
 * these limits; only a script can.
 *
 * Counted from the applications table itself, so there is no new table to keep
 * and no shared memory to rely on -- which matters, because this runs
 * serverless and an in-process counter would reset with every cold start and
 * disagree between instances.
 */

/** Across everybody. A flood with a fresh email each time is still a flood. */
export const APPLY_MAX_PER_HOUR = 20

/** From one person, who may legitimately correct a typo and resubmit. */
export const APPLY_MAX_PER_PERSON_PER_DAY = 3

export interface ApplyCounts {
  /** Applications from anyone in the last hour. */
  lastHour: number
  /** Applications from THIS person in the last day; 0 for an email never seen. */
  personLastDay: number
}

export interface ApplyVerdict {
  ok: boolean
  /** Shown to the person. Never says which limit, or what the limits are. */
  message?: string
}

/**
 * Pure, so the thresholds can be tested without a database.
 *
 * A caller that cannot count must pass nothing and be allowed through: a
 * failed COUNT is a reason to let an application in, never to lose one. That
 * is the whole reason this returns a verdict instead of throwing.
 */
export function applyLimitVerdict(counts: ApplyCounts | null): ApplyVerdict {
  if (!counts) return { ok: true }

  if (counts.personLastDay >= APPLY_MAX_PER_PERSON_PER_DAY) {
    return {
      ok: false,
      message: 'We already have your application. Anthony will be in touch shortly.',
    }
  }
  if (counts.lastHour >= APPLY_MAX_PER_HOUR) {
    return {
      ok: false,
      message: 'We are getting a lot of applications right now. Please try again shortly.',
    }
  }
  return { ok: true }
}
