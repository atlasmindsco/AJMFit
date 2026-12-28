/**
 * Who a post says it is from, and who is allowed to write one.
 *
 * Pure. No imports, no database, so the rules can be tested with real values
 * rather than inferred from a screen.
 *
 * THE RULE THIS FILE EXISTS FOR: the community never shows a member's real
 * name. posts.author_name was a free-text column the browser filled in, which
 * made "Anthony Martin" available to anybody who could craft a write. Nothing
 * reads it now. A display name comes from community_profiles, and when there
 * is none the answer is "Member" -- never a fallback to users.name, because
 * that is the real name on the coaching record and the whole point of a
 * separate profile is that it does not have to be.
 */

export interface CommunityProfile {
  userId: string
  displayName: string | null
  bio: string | null
  avatarUrl: string | null
  visible: boolean
  leaderboardOptIn: boolean
  autoShareAchievements: boolean
  restrictedAt: string | null
}

/** What goes above a post. Never a real name, never an empty string. */
export function displayNameFor(profile: Pick<CommunityProfile, 'displayName'> | null): string {
  const n = (profile?.displayName ?? '').trim()
  return n === '' ? 'Member' : n
}

/**
 * The badge beside the name.
 *
 * Driven by the column the DATABASE stamps on insert (default is_trainer(),
 * re-checked by the insert policy), not by anything the client sends and not
 * by matching a name against a string.
 */
export type AuthorBadge = 'founder' | null
export function badgeFor(authorIsTrainer: boolean): AuthorBadge {
  return authorIsTrainer ? 'founder' : null
}

export const DISPLAY_NAME_MIN = 2
export const DISPLAY_NAME_MAX = 32
export const BIO_MAX = 280

/**
 * Why a display name was refused, or null when it is fine.
 *
 * Mirrors the check constraints in 20261227_community_foundation.sql. The
 * database is the authority; this exists so a member gets a sentence instead
 * of a failed request.
 */
export function displayNameProblem(raw: string): string | null {
  const n = raw.trim()
  if (n.length < DISPLAY_NAME_MIN) return `Pick a name with at least ${DISPLAY_NAME_MIN} characters.`
  if (n.length > DISPLAY_NAME_MAX) return `That is longer than ${DISPLAY_NAME_MAX} characters.`
  /* Nobody gets to call themselves the coach. Checked on the trimmed,
     case-folded name with spacing and punctuation removed, because "A n t h
     o n y" and "AnthonyMartin" are the same attempt. */
  const flat = n.toLowerCase().replace(/[^a-z0-9]/g, '')
  const taken = ['anthony', 'anthonymartin', 'ajmfit', 'ajm', 'coach', 'coachanthony', 'founder', 'admin', 'moderator', 'ajmfitadmin']
  if (taken.includes(flat)) return 'That name is reserved. Pick another one.'
  return null
}

/** Why the bio was refused, or null. */
export function bioProblem(raw: string): string | null {
  return raw.trim().length > BIO_MAX ? `Keep it under ${BIO_MAX} characters.` : null
}

/**
 * Whether this member may post, comment or react right now.
 *
 * A restriction stops them WRITING to the community. It does not touch
 * training, nutrition or their coach conversation -- those are what they pay
 * for, and a moderation decision about a comment must never reach them.
 */
export function canWriteToCommunity(profile: Pick<CommunityProfile, 'restrictedAt'> | null): boolean {
  return !profile?.restrictedAt
}

/**
 * Hide anything written by somebody this member has blocked.
 *
 * Applied on the way OUT of the store rather than in the query, so one rule
 * covers the feed, a single post's comments and anywhere else a list of
 * authored things is shown. A block that works on the feed and not in the
 * comments is not a block.
 *
 * A trainer's post is never hidden this way: Anthony is the coach, and
 * blocking him would silently remove the announcements a member's plan
 * depends on. Blocking the coach is a conversation, not a toggle.
 */
export function visibleTo<T extends { user_id: string; author_is_trainer?: boolean | null }>(
  items: T[],
  blockedIds: ReadonlySet<string>,
): T[] {
  if (blockedIds.size === 0) return items
  return items.filter((i) => i.author_is_trainer === true || !blockedIds.has(i.user_id))
}

/**
 * What a moderator can do, as one list.
 *
 * Mirrors the check constraint on community_moderation_log.action. Kept here
 * rather than in the route so the API can validate against the same list the
 * database enforces, instead of two lists that agree until one of them does
 * not.
 */
export const MODERATION_ACTIONS = [
  'hide',
  'unhide',
  'delete',
  'restrict',
  'unrestrict',
  'dismiss_report',
] as const
export type ModerationAction = (typeof MODERATION_ACTIONS)[number]
