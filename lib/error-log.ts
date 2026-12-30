/**
 * Somewhere for a production error to go.
 *
 * WHAT WAS MISSING. Nothing watched production. If the app threw for a client
 * at 9pm, nobody found out -- not Anthony, not me, not the client, who just saw
 * a broken screen and closed it. Across five months that is the largest gap in
 * the codebase, and it is not a feature anybody asked for, which is why it
 * stayed open.
 *
 * WHY NOT SENTRY. An error service means an account, a payment method and
 * client data leaving the app. The brief says not to introduce paid services
 * without approval, and signing Anthony up for anything is not mine to do. So
 * errors go where every other operational record already goes:
 * ops_action_log, a table that exists, holds 109 rows, has no RLS exposure and
 * is already read through the service role. No migration, no third party, no
 * bill.
 *
 * THREE RULES THIS FILE KEEPS.
 *
 * IT NEVER THROWS. A reporter that fails loudly turns one broken screen into
 * two, and a catch block that can itself raise is worse than no catch block.
 * Every path here swallows its own failure and returns false.
 *
 * IT CARRIES NO CLIENT DATA. No names, no email addresses, no message bodies,
 * no food names, no notes. A user is recorded as the first eight characters of
 * their id and nothing else. The repository that reads this table was public
 * until three weeks ago and nine client names were readable in it; that is not
 * happening twice.
 *
 * IT DOES NOT TURN DELIBERATE SILENCE INTO NOISE. Most of the empty catch
 * blocks in this codebase are intentional and carry a comment saying why -- a
 * failed analytics write should not break a workout. Those are left alone. This
 * is wired where silence means a client silently gets nothing: the cron jobs,
 * the root error boundary, and unhandled errors in the browser.
 */

/** Where the error happened. Kept short and fixed, so the log can be grouped. */
export type ErrorScope =
  | 'cron'
  | 'api'
  | 'browser'
  | 'render'
  | 'job'

export interface ErrorRecord {
  scope: ErrorScope
  /** A stable name for the site, e.g. 'cron/reminders'. Never a user's words. */
  where: string
  /** The message, truncated. Never a request body or a client's text. */
  message: string
  /** Optional stack, truncated hard. */
  stack?: string | null
  /** Optional user, recorded as a short id prefix only. */
  userId?: string | null
}

/** Hard caps, so one runaway error cannot fill the table. */
export const MAX_MESSAGE_CHARS = 500
export const MAX_STACK_CHARS = 2000

/**
 * Patterns that must never reach the log, checked against the message.
 *
 * An error message is written by whoever threw it, which includes libraries
 * that helpfully interpolate the thing that broke -- and the thing that broke
 * is sometimes a row with an email address in it.
 */
const SECRET_SHAPES: readonly RegExp[] = [
  /[\w.+-]+@[\w-]+\.[\w.]+/g, // an email address
  /\b(?:sk|pk|rk)_(?:live|test)_[A-Za-z0-9]+/g, // a Stripe key
  /\beyJ[A-Za-z0-9_-]{10,}/g, // a JWT
  /\bBearer\s+[A-Za-z0-9._-]+/gi,
  /\bpostgres(?:ql)?:\/\/[^\s]+/gi, // a connection string
]

/**
 * Strip anything that looks like a secret or an address, then truncate.
 *
 * Redaction runs BEFORE truncation on purpose: truncating first can cut an
 * email in half and leave a fragment that no longer matches the pattern but
 * still identifies somebody.
 */
export function scrub(text: string, maxChars: number): string {
  let out = text
  for (const shape of SECRET_SHAPES) out = out.replace(shape, '[redacted]')
  return out.length > maxChars ? `${out.slice(0, maxChars)}...` : out
}

/** A user id reduced to something that groups errors without naming anybody. */
export function shortId(userId: string | null | undefined): string | null {
  if (!userId) return null
  return userId.slice(0, 8)
}

/** The row this becomes, separated out so it can be tested without a database. */
export function errorRow(e: ErrorRecord): {
  actor: string
  action: string
  target: string
  summary: string
  detail: Record<string, unknown>
} {
  return {
    actor: 'app',
    action: 'app_error',
    target: e.where,
    summary: scrub(e.message, MAX_MESSAGE_CHARS),
    detail: {
      scope: e.scope,
      user: shortId(e.userId),
      stack: e.stack ? scrub(e.stack, MAX_STACK_CHARS) : null,
    },
  }
}

/**
 * Record an error. Returns whether it was written; never throws.
 *
 * Takes the client rather than building one, so this file imports nothing and
 * can be tested on its own. Callers pass the admin client they already hold.
 */
export async function recordError(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  admin: any,
  e: ErrorRecord
): Promise<boolean> {
  try {
    const { error } = await admin.from('ops_action_log').insert(errorRow(e))
    /* supabase-js RETURNS its errors rather than throwing, so a bare await
       would report success on a failed insert. */
    return !error
  } catch {
    /* The reporter failing must not become the thing that breaks the page. */
    return false
  }
}
