/**
 * Which milestones may reach the community, and how they read when they do.
 *
 * Pure, no imports, so a verifier RUNS these rules instead of reading them.
 * Every one of them is a rule the brief states outright, and each is the
 * kind that looks fine in a diff when it is wrong.
 *
 * 1. BODY DATA NEVER LEAVES. "Never expose private contact information,
 *    body measurements, progress photos, medical information, private
 *    coaching notes, nutrition targets or subscription billing information
 *    without explicit authorization." A milestone reading "20 lbs down" is
 *    a body measurement, and a member ticking "share my achievements" has
 *    not authorized the feed to announce their weight. It is excluded by
 *    key, here, rather than by whoever writes the next caller.
 *
 * 2. A STREAK ANNOUNCES AT THRESHOLDS, NOT EVERY WEEK. milestones() keys a
 *    streak by its length -- streak-4, then streak-5 -- so a member on a
 *    run would post a new achievement every Monday for as long as it
 *    lasted. That is the notification fatigue the brief asks to prevent,
 *    and it would also make the one genuinely impressive thing on the feed
 *    boring by the fourth week.
 *
 * 3. OPTING IN DOES NOT NARRATE YOUR HISTORY. One member already has six
 *    shareable milestones and a fourteen-week streak. Turning the setting
 *    on must not dump six posts dated months ago into the feed as news, so
 *    everything already earned is recorded as known and never announced.
 *
 * 4. ONE POST, NOT FIVE. Several milestones landing together are batched
 *    into a single post.
 */

/**
 * Keys that are private no matter what the member has agreed to.
 *
 * A PREFIX rather than a list of exact keys, because milestones() generates
 * weight-5, weight-10, weight-20 and weight-30, and a list is a thing
 * somebody extends the generator without updating.
 */
export const PRIVATE_KEY_PREFIXES = ['weight-'] as const

/** Week counts worth announcing. A run of 5 is not news; a month is. */
export const STREAK_TIERS = [4, 8, 12, 26, 52] as const

/** Never more than this in one post, however many land at once. */
export const MAX_PER_POST = 3

export interface ShareableMilestone {
  key: string
  label: string
  detail: string
}

/**
 * May this milestone ever be announced?
 *
 * Note what this does NOT ask: whether the member opted in. That is a
 * separate question with a separate answer, and folding the two together is
 * how "they agreed to share achievements" quietly becomes "they agreed to
 * share their weight".
 */
export function isShareable(key: string): boolean {
  if (!key) return false
  /* Belt and braces: the private list is checked first even though the
     allowlist below would reject a weight key anyway. Two independent
     reasons to refuse, because this is the rule that must not fail. */
  for (const p of PRIVATE_KEY_PREFIXES) if (key.startsWith(p)) return false

  const streak = /^streak-(\d+)$/.exec(key)
  if (streak) return (STREAK_TIERS as readonly number[]).includes(Number(streak[1]))
  if (key === 'first-workout' || key === 'first-pr') return true
  if (/^workouts-\d+$/.test(key)) return true
  /*
   * ANYTHING UNRECOGNISED IS PRIVATE.
   *
   * This was a denylist and it ended with "return true", so a milestone
   * type added to lib/milestones.ts in six months would have been public
   * the day it was written, without anybody deciding that. A malformed key
   * sailed through too. The default for "should this go on a public feed"
   * has to be no.
   */
  return false
}

/** Every key a member currently qualifies for that could ever be posted. */
export function shareableKeys(all: Array<{ key: string }>): string[] {
  return all.map((m) => m.key).filter(isShareable)
}

/**
 * What to announce now: shareable, not already recorded, capped.
 *
 * `alreadyShared` is the ledger -- both things actually posted and the
 * backfill written when the member opted in. Either way the answer is the
 * same: not again.
 */
export function pendingShares(
  all: ShareableMilestone[],
  alreadyShared: Set<string>,
  max: number = MAX_PER_POST,
): ShareableMilestone[] {
  const out: ShareableMilestone[] = []
  for (const m of all) {
    if (!isShareable(m.key)) continue
    if (alreadyShared.has(m.key)) continue
    out.push(m)
    if (out.length >= max) break
  }
  return out
}

/**
 * One post for everything new.
 *
 * Written flatly and in the member's own terms. No exclamation marks, no
 * "crushing it" -- the brief rules out optimising for engagement, and a
 * feed of identical hype posts is what that looks like when it is built.
 */
export function postFor(ms: ShareableMilestone[]): { category: string; title: string; body: string } | null {
  if (ms.length === 0) return null
  const title = ms.length === 1 ? ms[0].label : `${ms[0].label}, and ${ms.length - 1} more`
  const body = ms.map((m) => `${m.label} — ${m.detail}`).join('\n')
  return { category: 'Milestone', title, body }
}
