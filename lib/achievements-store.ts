/**
 * Reading and writing the ledger of what a member has already announced.
 *
 * The rules live in lib/achievements.ts, which is pure and tested by being
 * run. This file is only the database half.
 */
import { supabase } from '@/lib/supabase'
import { createPost } from '@/lib/community'
import { pendingShares, shareableKeys, postFor, type ShareableMilestone } from '@/lib/achievements'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any

/** Every milestone key this member has already announced, or that was
    recorded as known when they opted in. */
export async function fetchSharedKeys(userId: string): Promise<Set<string>> {
  const { data, error } = await db
    .from('community_achievements')
    .select('milestone_key')
    .eq('user_id', userId)
  /* supabase-js RETURNS its errors. A failed read must mean "we do not
     know", and the caller must treat not-knowing as "do not post" -- the
     opposite default would announce everything again on a bad connection. */
  if (error || !data) return new Set<string>()
  return new Set((data as Array<{ milestone_key: string }>).map((r) => r.milestone_key))
}

/**
 * Record what a member already had, WITHOUT announcing any of it.
 *
 * This is what opting in does. One member has six shareable milestones and
 * a fourteen-week streak; turning the setting on must not narrate months of
 * history to the feed as though it happened today.
 *
 * post_id stays null, which is how the ledger distinguishes "known" from
 * "announced".
 */
export async function seedSharedKeys(userId: string, allMilestones: Array<{ key: string }>): Promise<number> {
  const keys = shareableKeys(allMilestones)
  if (keys.length === 0) return 0
  const rows = keys.map((milestone_key) => ({ user_id: userId, milestone_key, post_id: null }))
  /* Conflicts are expected and fine: the primary key is doing its job, and
     a member who opts out and back in should not error. */
  const { error } = await db.from('community_achievements').upsert(rows, { onConflict: 'user_id,milestone_key' })
  if (error) return 0
  return keys.length
}

/**
 * Announce anything new, as ONE post, and record it.
 *
 * Returns the keys announced, which is empty far more often than not --
 * that is the normal case and not a failure.
 *
 * THE LEDGER IS WRITTEN AFTER THE POST, deliberately. If the write fails
 * the member sees a post that could be made again, which is a duplicate on
 * the next load; writing first would risk the opposite, an achievement
 * marked announced that nobody ever saw. Of the two, a visible duplicate is
 * the one a person can report.
 */
export async function shareNewAchievements(
  userId: string,
  allMilestones: ShareableMilestone[],
): Promise<string[]> {
  const already = await fetchSharedKeys(userId)
  const pending = pendingShares(allMilestones, already)
  const post = postFor(pending)
  if (!post) return []

  let postId: string | null = null
  try {
    postId = await createPost(userId, post)
  } catch {
    /* No display name, or restricted. Both are reasons not to post and
       neither is an error worth surfacing on the Progress screen. */
    return []
  }

  const rows = pending.map((m) => ({ user_id: userId, milestone_key: m.key, post_id: postId }))
  await db.from('community_achievements').upsert(rows, { onConflict: 'user_id,milestone_key' })
  return pending.map((m) => m.key)
}

/**
 * Seed the ledger from whatever this member has already earned.
 *
 * Called at the MOMENT the setting is turned on, not on the next Progress
 * load. The difference matters: seeding later would swallow anything earned
 * in between, marking a genuine new achievement as old news and never
 * announcing it.
 *
 * Loads the same four things the Progress screen does, because the
 * milestones have to be the identical set -- a seed computed from a
 * different input than the one that announces is a seed with holes in it.
 */
export async function seedFromCurrent(userId: string): Promise<number> {
  const { milestones } = await import('@/lib/achievements-inputs')
  const all = await milestones(userId)
  return seedSharedKeys(userId, all)
}
