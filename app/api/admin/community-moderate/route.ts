import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { isTrainer, roleOf } from '@/lib/api-auth'
import { createAdminClient } from '@/lib/supabase/admin'
import { readJsonBody } from '@/lib/request-body'
import { MODERATION_ACTIONS, type ModerationAction } from '@/lib/community-identity'

export const runtime = 'nodejs'

/**
 * Acting on a reported post or comment. Trainer only.
 *
 * WHY THIS IS A ROUTE AND NOT A CLICK IN THE BROWSER. Every one of these
 * writes is something RLS would already allow a trainer to do from the page,
 * so the route is not what makes it safe. What the route makes CERTAIN is
 * that the moderation log is written with the action rather than beside it.
 * Two browser writes can half-succeed; a member whose post was hidden with
 * no record of who hid it or why has no way to ask about it, and that is the
 * one outcome a moderation system must not produce.
 *
 * SO THE LOG IS WRITTEN FIRST. If logging fails, nothing is hidden. A hidden
 * post with no record is worse than a post that is still up, because the
 * second is visible and the first is not.
 *
 * WHAT HIDING IS NOT. hidden_at takes the item out of the feed for everybody
 * except its author and the trainer -- the author still sees it, so somebody
 * whose post was moderated is not left wondering whether it posted at all.
 * Nothing here deletes a row outright: deleted_at is a mark, and the text
 * stays readable to the trainer, because the report queue is the record of
 * what was decided and a deletion that erases the evidence is not a record.
 *
 * RESTRICTING STOPS SOMEBODY WRITING TO THE COMMUNITY AND NOTHING ELSE.
 * Their training, their food log and their conversation with Anthony are
 * untouched. A moderation decision about a comment must never reach what
 * they pay for.
 */
export async function POST(request: Request) {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  const role = roleOf(user)
  if (!isTrainer(user, role)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  const parsed = await readJsonBody(request)
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: parsed.status })
  const body = (parsed.json ?? {}) as {
    action?: string
    postId?: string
    commentId?: string
    subjectId?: string
    reportId?: string
    note?: string
  }

  const action = body.action as ModerationAction
  if (!MODERATION_ACTIONS.includes(action)) {
    return NextResponse.json({ error: 'Unknown action' }, { status: 400 })
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const admin = createAdminClient() as any

  /* The trainer's own users row, for the log's moderator_id. auth.getUser
     gives the auth id, which is not the same thing. */
  const { data: me } = await admin.from('users').select('id').eq('auth_id', user!.id).maybeSingle()
  if (!me?.id) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

  const targetsContent = action === 'hide' || action === 'unhide' || action === 'delete'
  if (targetsContent && !body.postId && !body.commentId) {
    return NextResponse.json({ error: 'Nothing named to act on' }, { status: 400 })
  }
  if ((action === 'restrict' || action === 'unrestrict') && !body.subjectId) {
    return NextResponse.json({ error: 'Nothing named to act on' }, { status: 400 })
  }
  if (action === 'dismiss_report' && !body.reportId) {
    return NextResponse.json({ error: 'Nothing named to act on' }, { status: 400 })
  }

  /* THE LOG GOES FIRST, deliberately. See the note above: an action with no
     record is the failure this is here to prevent, so a failed log stops the
     action rather than the other way round. */
  const { error: logError } = await admin.from('community_moderation_log').insert({
    moderator_id: me.id,
    action,
    post_id: body.postId ?? null,
    comment_id: body.commentId ?? null,
    subject_id: body.subjectId ?? null,
    report_id: body.reportId ?? null,
    note: body.note?.trim()?.slice(0, 500) || null,
  })
  if (logError) {
    return NextResponse.json({ error: 'Could not record the action, so nothing was changed' }, { status: 500 })
  }

  const now = new Date().toISOString()
  const table = body.postId ? 'posts' : 'post_comments'
  const rowId = body.postId ?? body.commentId

  let error: { message: string } | null = null

  if (action === 'hide') {
    ;({ error } = await admin.from(table).update({ hidden_at: now, hidden_by: me.id }).eq('id', rowId))
  } else if (action === 'unhide') {
    ;({ error } = await admin.from(table).update({ hidden_at: null, hidden_by: null }).eq('id', rowId))
  } else if (action === 'delete') {
    ;({ error } = await admin.from(table).update({ deleted_at: now, hidden_by: me.id }).eq('id', rowId))
  } else if (action === 'restrict') {
    ;({ error } = await admin
      .from('community_profiles')
      .update({ restricted_at: now, restricted_reason: body.note?.trim()?.slice(0, 200) || null })
      .eq('user_id', body.subjectId))
  } else if (action === 'unrestrict') {
    ;({ error } = await admin
      .from('community_profiles')
      .update({ restricted_at: null, restricted_reason: null })
      .eq('user_id', body.subjectId))
  }

  if (error) {
    return NextResponse.json({ error: 'That did not go through' }, { status: 500 })
  }

  /* Closing the report is the last step and is not fatal. The content
     decision has already been made and recorded; a queue row left open is a
     nuisance, not a safety problem, and failing the whole request here would
     invite the trainer to click again and hide the post twice. */
  if (body.reportId) {
    await admin
      .from('community_reports')
      .update({
        status: action === 'dismiss_report' ? 'dismissed' : 'actioned',
        reviewed_by: me.id,
        reviewed_at: now,
      })
      .eq('id', body.reportId)
  }

  return NextResponse.json({ ok: true })
}
