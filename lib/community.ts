import { supabase } from '@/lib/supabase'
import { displayNameFor, visibleTo, type CommunityProfile } from '@/lib/community-identity'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any

/**
 * Reads and writes for the community feed.
 *
 * TWO THINGS CHANGED HERE AND BOTH MATTER.
 *
 * The author's name is no longer sent by the browser. It used to be, which
 * put "Anthony Martin" within reach of any crafted write; see the migration
 * 20261227_community_foundation.sql. The name is read from
 * community_profiles, and the founder badge from author_is_trainer, which the
 * database stamps and the insert policy re-checks.
 *
 * The feed is paged. fetchPosts read every row with no limit, which was free
 * while the table held nothing and would not have stayed free.
 */

export interface Post {
  id: string
  user_id: string
  category: string
  title: string
  body: string
  author_is_trainer: boolean
  pinned: boolean
  hidden_at: string | null
  created_at: string
  /** Resolved from community_profiles. Never the member's real name. */
  authorName: string
  commentCount?: number
}

export interface Comment {
  id: string
  post_id: string
  user_id: string
  body: string
  author_is_trainer: boolean
  created_at: string
  authorName: string
}

export interface CommunityEvent {
  id: string
  title: string
  type: string | null
  starts_at: string
  description: string | null
}

export const POST_CATEGORIES = ['General', 'Wins', 'Nutrition', 'Form Check', 'Motivation']
export const FEED_PAGE_SIZE = 20

/** The ids this member has blocked, as a set the filters can use. */
export async function fetchBlockedIds(): Promise<Set<string>> {
  const { data } = await db.from('community_blocks').select('blocked_id')
  return new Set((data ?? []).map((b: { blocked_id: string }) => b.blocked_id))
}

/** Display names for a set of authors, in one read. */
async function namesFor(userIds: string[]): Promise<Map<string, string>> {
  const unique = Array.from(new Set(userIds))
  if (unique.length === 0) return new Map()
  const { data } = await db.from('community_profiles').select('user_id, display_name').in('user_id', unique)
  const m = new Map<string, string>()
  for (const p of (data ?? []) as { user_id: string; display_name: string | null }[]) {
    m.set(p.user_id, displayNameFor({ displayName: p.display_name }))
  }
  /* Anyone whose profile is not readable -- not visible, or never created --
     is "Member". Deliberately not a fallback to users.name: that is the real
     name on the coaching record. */
  for (const id of unique) if (!m.has(id)) m.set(id, 'Member')
  return m
}

export async function fetchPosts(opts: { before?: string; limit?: number } = {}): Promise<Post[]> {
  const limit = opts.limit ?? FEED_PAGE_SIZE
  let q = db
    .from('posts')
    .select('id, user_id, category, title, body, author_is_trainer, pinned, hidden_at, created_at')
    .order('pinned', { ascending: false })
    .order('created_at', { ascending: false })
    .limit(limit)
  if (opts.before) q = q.lt('created_at', opts.before)
  const { data: posts, error } = await q
  if (error) throw error

  const rows = (posts ?? []) as Omit<Post, 'authorName' | 'commentCount'>[]
  if (rows.length === 0) return []

  const [names, blocked, { data: comments }] = await Promise.all([
    namesFor(rows.map((p) => p.user_id)),
    fetchBlockedIds(),
    db.from('post_comments').select('post_id').in('post_id', rows.map((p) => p.id)),
  ])
  const counts = new Map<string, number>()
  for (const c of (comments ?? []) as { post_id: string }[]) counts.set(c.post_id, (counts.get(c.post_id) ?? 0) + 1)

  return visibleTo(rows, blocked).map((p) => ({
    ...p,
    authorName: names.get(p.user_id) ?? 'Member',
    commentCount: counts.get(p.id) ?? 0,
  }))
}

/**
 * Writing a post is how a member chooses to be seen.
 *
 * A profile is invisible until its owner says otherwise, so without this the
 * feed would fill with posts nobody could attribute. The UI asks for a
 * display name before the first post and says plainly that it will appear on
 * it; this function refuses rather than quietly posting as "Member".
 */
export async function createPost(
  userId: string,
  input: { category: string; title: string; body: string },
) {
  const { data: profile, error: pErr } = await db
    .from('community_profiles')
    .select('display_name, visible, restricted_at')
    .eq('user_id', userId)
    .maybeSingle()
  if (pErr) throw pErr
  if (!profile?.display_name) throw new Error('NEEDS_DISPLAY_NAME')
  if (profile.restricted_at) throw new Error('RESTRICTED')
  /* author_is_trainer is deliberately NOT sent. The column default sets it
     and the insert policy rejects a row where it disagrees with is_trainer(),
     so a client that adds it gets refused rather than a badge. */
  const { error } = await db.from('posts').insert({ user_id: userId, ...input })
  if (error) throw error
}

export async function fetchComments(postId: string): Promise<Comment[]> {
  const { data, error } = await db
    .from('post_comments')
    .select('id, post_id, user_id, body, author_is_trainer, created_at')
    .eq('post_id', postId)
    .order('created_at', { ascending: true })
  if (error) throw error
  const rows = (data ?? []) as Omit<Comment, 'authorName'>[]
  if (rows.length === 0) return []
  const [names, blocked] = await Promise.all([namesFor(rows.map((c) => c.user_id)), fetchBlockedIds()])
  return visibleTo(rows, blocked).map((c) => ({ ...c, authorName: names.get(c.user_id) ?? 'Member' }))
}

export async function addComment(postId: string, userId: string, body: string) {
  const { data: profile } = await db
    .from('community_profiles')
    .select('display_name, restricted_at')
    .eq('user_id', userId)
    .maybeSingle()
  if (!profile?.display_name) throw new Error('NEEDS_DISPLAY_NAME')
  if (profile.restricted_at) throw new Error('RESTRICTED')
  const { error } = await db.from('post_comments').insert({ post_id: postId, user_id: userId, body })
  if (error) throw error
}

/* -------------------------------------------------------------------------- */
/* Profile                                                                    */

export async function fetchMyProfile(userId: string): Promise<CommunityProfile | null> {
  const { data, error } = await db
    .from('community_profiles')
    .select('user_id, display_name, bio, avatar_url, visible, leaderboard_opt_in, auto_share_achievements, restricted_at')
    .eq('user_id', userId)
    .maybeSingle()
  if (error) throw error
  if (!data) return null
  return {
    userId: data.user_id,
    displayName: data.display_name,
    bio: data.bio,
    avatarUrl: data.avatar_url,
    visible: data.visible,
    leaderboardOptIn: data.leaderboard_opt_in,
    autoShareAchievements: data.auto_share_achievements,
    restrictedAt: data.restricted_at,
  }
}

export async function saveMyProfile(
  userId: string,
  patch: { displayName?: string; bio?: string | null; visible?: boolean; leaderboardOptIn?: boolean; autoShareAchievements?: boolean },
) {
  const row: Record<string, unknown> = { user_id: userId, updated_at: new Date().toISOString() }
  if (patch.displayName !== undefined) row.display_name = patch.displayName.trim()
  if (patch.bio !== undefined) row.bio = patch.bio?.trim() || null
  if (patch.visible !== undefined) row.visible = patch.visible
  if (patch.leaderboardOptIn !== undefined) row.leaderboard_opt_in = patch.leaderboardOptIn
  if (patch.autoShareAchievements !== undefined) row.auto_share_achievements = patch.autoShareAchievements
  const { error } = await db.from('community_profiles').upsert(row, { onConflict: 'user_id' })
  if (error) throw error
}

/* -------------------------------------------------------------------------- */
/* Safety                                                                     */

export const REPORT_REASONS = [
  { value: 'spam', label: 'Spam or advertising' },
  { value: 'harassment', label: 'Harassment or bullying' },
  { value: 'unsafe_advice', label: 'Unsafe training or diet advice' },
  { value: 'inappropriate', label: 'Inappropriate content' },
  { value: 'other', label: 'Something else' },
] as const

export async function reportContent(
  reporterId: string,
  target: { postId?: string; commentId?: string },
  reason: string,
  detail?: string,
) {
  const { error } = await db.from('community_reports').insert({
    reporter_id: reporterId,
    post_id: target.postId ?? null,
    comment_id: target.commentId ?? null,
    reason,
    detail: detail?.trim() || null,
  })
  /* 23505 is the one-report-per-item index. Pressing report twice is not an
     error the member needs to see. */
  if (error && error.code !== '23505') throw error
}

export async function blockMember(blockerId: string, blockedId: string) {
  const { error } = await db.from('community_blocks').insert({ blocker_id: blockerId, blocked_id: blockedId })
  if (error && error.code !== '23505') throw error
}

export async function unblockMember(blockerId: string, blockedId: string) {
  const { error } = await db.from('community_blocks').delete().eq('blocker_id', blockerId).eq('blocked_id', blockedId)
  if (error) throw error
}

/* -------------------------------------------------------------------------- */

export async function fetchEvents(): Promise<CommunityEvent[]> {
  const { data, error } = await db
    .from('community_events')
    .select('*')
    .gte('starts_at', new Date().toISOString())
    .order('starts_at', { ascending: true })
  if (error) throw error
  return (data ?? []) as CommunityEvent[]
}

export interface LeaderRow {
  /** Shared when two members did the same work -- see the route. */
  rank: number
  name: string
  workouts: number
}
export async function fetchLeaderboard(): Promise<LeaderRow[]> {
  const res = await fetch('/api/community/leaderboard')
  if (!res.ok) return []
  const body = (await res.json()) as { leaders?: LeaderRow[] }
  return body.leaders ?? []
}

export function timeAgo(iso: string): string {
  const mins = Math.floor((Date.now() - new Date(iso).getTime()) / 60000)
  if (mins < 1) return 'just now'
  if (mins < 60) return `${mins} min ago`
  const h = Math.floor(mins / 60)
  if (h < 24) return `${h}h ago`
  const d = Math.floor(h / 24)
  if (d < 7) return `${d}d ago`
  return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
}

/**
 * Pin or unpin a post. Trainer only, enforced by RLS.
 *
 * This is what a founder announcement IS. posts.pinned already existed and
 * fetchPosts already orders by it, so an announcement is a post Anthony
 * pins rather than a second kind of object with its own table, its own
 * screen and its own bugs.
 *
 * No API route and no admin client: posts_modify already reads
 * "current_user_id() = user_id or is_trainer()", so a member who calls this
 * on somebody else's post is refused by the database. A route here would be
 * a second copy of a rule that is already enforced.
 */
export async function setPinned(postId: string, pinned: boolean) {
  const { error } = await db.from('posts').update({ pinned }).eq('id', postId)
  if (error) throw error
}
