import { supabase } from '@/lib/supabase'
import { displayNameFor } from '@/lib/community-identity'
import type { ModerationAction } from '@/lib/community-identity'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any

/**
 * The report queue, for Anthony.
 *
 * READS GO THROUGH RLS, not the service key. community_reports_select
 * already says "your own, or a trainer", posts_select already lets a trainer
 * see hidden rows, and community_profiles_select already lets a trainer read
 * every profile. Reaching for the admin client here would mean writing those
 * same rules a second time in TypeScript, where nothing enforces them.
 *
 * WRITES DO NOT. Every action goes through /api/admin/community-moderate, so
 * the moderation log is written with the action instead of beside it.
 */

export interface QueueItem {
  reportId: string
  reason: string
  detail: string | null
  createdAt: string
  reporterName: string
  /** Exactly one of these. */
  postId: string | null
  commentId: string | null
  /** The content as it stands, so a decision is made on the thing itself. */
  authorId: string
  authorName: string
  authorIsTrainer: boolean
  authorRestricted: boolean
  title: string | null
  body: string
  hidden: boolean
  deleted: boolean
  /** How many OTHER open reports name the same item. */
  alsoReported: number
}

export const REASON_LABEL: Record<string, string> = {
  spam: 'Spam or advertising',
  harassment: 'Harassment or bullying',
  unsafe_advice: 'Unsafe training or diet advice',
  inappropriate: 'Inappropriate content',
  other: 'Something else',
}

export async function fetchQueue(): Promise<QueueItem[]> {
  const { data: reports, error } = await db
    .from('community_reports')
    .select('id, reporter_id, post_id, comment_id, reason, detail, created_at')
    .eq('status', 'open')
    .order('created_at', { ascending: true })
  if (error) throw error
  const rows = (reports ?? []) as {
    id: string
    reporter_id: string
    post_id: string | null
    comment_id: string | null
    reason: string
    detail: string | null
    created_at: string
  }[]
  if (rows.length === 0) return []

  const postIds = rows.map((r) => r.post_id).filter(Boolean) as string[]
  const commentIds = rows.map((r) => r.comment_id).filter(Boolean) as string[]

  const [posts, comments] = await Promise.all([
    postIds.length
      ? db.from('posts').select('id, user_id, title, body, author_is_trainer, hidden_at, deleted_at').in('id', postIds)
      : Promise.resolve({ data: [] }),
    commentIds.length
      ? db.from('post_comments').select('id, user_id, body, author_is_trainer, hidden_at, deleted_at').in('id', commentIds)
      : Promise.resolve({ data: [] }),
  ])

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const postById = new Map((posts.data ?? []).map((p: any) => [p.id, p]))
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const commentById = new Map((comments.data ?? []).map((c: any) => [c.id, c]))

  /* Every name on this screen, in one read: the reporters and the authors.
     Display names, not real ones -- the queue is about what was written, and
     Anthony can look a client up in his own screens if he needs to. */
  const everyone = Array.from(
    new Set([
      ...rows.map((r) => r.reporter_id),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      ...(posts.data ?? []).map((p: any) => p.user_id),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      ...(comments.data ?? []).map((c: any) => c.user_id),
    ]),
  )
  const { data: profiles } = await db
    .from('community_profiles')
    .select('user_id, display_name, restricted_at')
    .in('user_id', everyone)
  interface ProfileRow {
    user_id: string
    display_name: string | null
    restricted_at: string | null
  }
  const profileById = new Map<string, ProfileRow>(
    ((profiles ?? []) as ProfileRow[]).map((p) => [p.user_id, p]),
  )

  /* How many other open reports name the same item. A thing five people
     reported is not the same as a thing one person reported, and sorting a
     queue by arrival alone hides that. */
  const countFor = new Map<string, number>()
  for (const r of rows) {
    const key = (r.post_id ?? r.comment_id) as string
    countFor.set(key, (countFor.get(key) ?? 0) + 1)
  }

  const out: QueueItem[] = []
  for (const r of rows) {
    const key = (r.post_id ?? r.comment_id) as string
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const item: any = r.post_id ? postById.get(r.post_id) : commentById.get(r.comment_id!)
    /* The content is gone -- hard-deleted by its author. The report stays in
       the queue rather than vanishing, because "it was removed" is still an
       answer and a silently empty queue is not. */
    const author = item ? profileById.get(item.user_id) : null
    out.push({
      reportId: r.id,
      reason: r.reason,
      detail: r.detail,
      createdAt: r.created_at,
      reporterName: displayNameFor({ displayName: profileById.get(r.reporter_id)?.display_name ?? null }),
      postId: r.post_id,
      commentId: r.comment_id,
      authorId: item?.user_id ?? '',
      authorName: displayNameFor({ displayName: author?.display_name ?? null }),
      authorIsTrainer: !!item?.author_is_trainer,
      authorRestricted: !!author?.restricted_at,
      title: item?.title ?? null,
      body: item?.body ?? '(this has been removed by its author)',
      hidden: !!item?.hidden_at,
      deleted: !!item?.deleted_at,
      alsoReported: (countFor.get(key) ?? 1) - 1,
    })
  }
  return out
}

export async function moderate(input: {
  action: ModerationAction
  postId?: string | null
  commentId?: string | null
  subjectId?: string | null
  reportId?: string
  note?: string
}): Promise<void> {
  const res = await fetch('/api/admin/community-moderate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      action: input.action,
      postId: input.postId ?? undefined,
      commentId: input.commentId ?? undefined,
      subjectId: input.subjectId ?? undefined,
      reportId: input.reportId,
      note: input.note,
    }),
  })
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { error?: string }
    throw new Error(body.error ?? 'That did not go through')
  }
}
