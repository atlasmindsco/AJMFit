/**
 * One answer to "is this caller the trainer?", for every route that asks.
 *
 * WHY THIS EXISTS. Sixteen routes asked the same question in four different
 * spellings:
 *
 *   !user || role !== 'trainer'            eleven routes
 *   role !== 'trainer'                     exercises/videos, twice
 *   role === 'trainer' ? user : null       nutrition-adjustment
 *   Boolean(user) && role === 'trainer'    zoom/meeting
 *
 * All four were correct. That is the problem: four spellings are four things to
 * break, and a verifier that greps for any of them cannot tell a working guard
 * from a broken one. Changing `||` to `&&` in the first spelling opens a route
 * to every signed-in client -- a logged-in non-trainer satisfies
 * `!user === false`, so the guard stops rejecting and the service-key read runs
 * -- and the text a check was looking for is still sitting there afterwards.
 * That substitution passed a full suite on 18 December 2026 and is why these
 * are functions.
 *
 * NO FRAMEWORK IMPORTS HERE, deliberately. These are called with values the
 * route already has rather than reading the request themselves, so a verifier
 * can import this file and try every case without Next, Supabase or a request.
 * A guard that can only be tested through an HTTP round trip is a guard that
 * does not get tested.
 *
 * THIS DOES NOT CHANGE WHO MAY DO WHAT. Every route keeps the access it had,
 * its own status code and its own response shape. The only change is that the
 * boolean is now in one place and is exercised by name.
 */

/** Shape of what Supabase hands back, narrowed to what the decision needs. */
export interface CallerLike {
  id?: string
  app_metadata?: { role?: string } | Record<string, unknown> | null
}

/**
 * The role claim, read the one way.
 *
 * It lives in app_metadata rather than user_metadata because app_metadata
 * cannot be written by the account holder. Reading it from user_metadata would
 * let any client promote themselves, so there is exactly one reader.
 */
export function roleOf(user: CallerLike | null | undefined): string | undefined {
  return (user?.app_metadata as { role?: string } | undefined)?.role
}

/**
 * Signed in, and the trainer.
 *
 * Both halves, stated separately. A missing user already implies a missing
 * role today, so the first clause is belt and braces -- but it is the clause
 * whose removal is silent, and defence that costs a comparison is worth
 * keeping. Matched exactly: 'Trainer' and ' trainer' are not the trainer.
 */
export function isTrainer(user: CallerLike | null | undefined, role: string | undefined): boolean {
  if (!user) return false
  return role === 'trainer'
}

/** The same question when the caller is all you have. */
export function isTrainerCaller(user: CallerLike | null | undefined): boolean {
  return isTrainer(user, roleOf(user))
}
