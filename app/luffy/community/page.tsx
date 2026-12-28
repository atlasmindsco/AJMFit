'use client'

import { useCallback, useEffect, useState } from 'react'
import { fetchQueue, moderate, REASON_LABEL, type QueueItem } from '@/lib/community-moderation'
import { timeAgo } from '@/lib/community'
import type { ModerationAction } from '@/lib/community-identity'
import ChallengeAdmin from '@/components/admin/ChallengeAdmin'
import CommunityHealth from '@/components/admin/CommunityHealth'

/**
 * Reported posts and comments, for Anthony.
 *
 * ONE SCREEN, ONE DECISION AT A TIME. Everything needed to decide is on the
 * card: what was written, who wrote it, who reported it and why, whether
 * anybody else reported the same thing, and whether it is already hidden.
 * Nothing here opens another screen first.
 *
 * NOTHING IS UNDONE QUIETLY. Hiding is reversible and says so; restricting
 * somebody is spelled out in full before it happens, because it is the one
 * action here that reaches a person rather than a post.
 *
 * AN EMPTY QUEUE IS THE NORMAL STATE and is written as good news rather than
 * as an error or a blank screen.
 */
export default function AdminCommunityPage() {
  const [items, setItems] = useState<QueueItem[]>([])
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [confirming, setConfirming] = useState<QueueItem | null>(null)

  const load = useCallback(async () => {
    try {
      setItems(await fetchQueue())
      setError(null)
    } catch {
      setError('Could not load the queue. Reload the page.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const act = async (item: QueueItem, action: ModerationAction, note?: string) => {
    setBusy(item.reportId)
    setError(null)
    try {
      await moderate({
        action,
        postId: item.postId,
        commentId: item.commentId,
        subjectId: item.authorId || undefined,
        reportId: item.reportId,
        note,
      })
      await load()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'That did not go through')
    } finally {
      setBusy(null)
      setConfirming(null)
    }
  }

  return (
    <div className="max-w-3xl">
      <h1 className="font-display font-bold text-white text-title">Reports</h1>
      <p className="text-ink-3 text-body font-body mt-1 mb-6">
        Posts and comments members have asked you to look at.
      </p>

      {error && (
        <p className="text-state-dangerlight text-body font-body mb-4" role="alert">
          {error}
        </p>
      )}

      {loading ? (
        <div className="bg-surface-raised rounded-card border border-white/[0.10] p-6 animate-pulse">
          <div className="h-4 w-40 bg-white/[0.06] rounded" />
        </div>
      ) : items.length === 0 ? (
        <div className="bg-surface-raised rounded-card border border-white/[0.10] p-8 text-center">
          <p className="text-white font-display font-bold text-heading">Nothing to look at</p>
          <p className="text-ink-3 text-body font-body mt-1">
            No open reports. Members can report a post or a comment from the three dots beside it.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {items.map((item) => (
            <div key={item.reportId} className="bg-surface-raised rounded-card border border-white/[0.10] p-5">
              <div className="flex items-start justify-between gap-3 flex-wrap">
                <div>
                  <p className="text-white font-display font-bold text-body">
                    {REASON_LABEL[item.reason] ?? item.reason}
                  </p>
                  <p className="text-ink-4 text-caption font-body mt-0.5">
                    Reported by {item.reporterName} · {timeAgo(item.createdAt)}
                    {item.alsoReported > 0 &&
                      ` · ${item.alsoReported} other report${item.alsoReported === 1 ? '' : 's'} on this`}
                  </p>
                </div>
                <div className="flex gap-2">
                  {item.hidden && (
                    <span className="text-brand-gold text-caption font-display font-bold uppercase">Hidden</span>
                  )}
                  {item.deleted && (
                    <span className="text-state-dangerlight text-caption font-display font-bold uppercase">Deleted</span>
                  )}
                  {item.authorRestricted && (
                    <span className="text-state-dangerlight text-caption font-display font-bold uppercase">
                      Author restricted
                    </span>
                  )}
                </div>
              </div>

              {item.detail && (
                <p className="text-ink-2 text-body font-body mt-3 leading-relaxed">
                  &ldquo;{item.detail}&rdquo;
                </p>
              )}

              <div className="bg-surface-overlay rounded-xl border border-white/[0.08] p-4 mt-3">
                <p className="text-ink-4 text-caption font-body">
                  {item.commentId ? 'Comment' : 'Post'} by {item.authorName}
                  {item.authorIsTrainer && ' (you)'}
                </p>
                {item.title && (
                  <p className="text-white font-display font-bold text-body mt-1">{item.title}</p>
                )}
                <p className="text-ink-2 text-body font-body mt-1 leading-relaxed whitespace-pre-wrap">
                  {item.body}
                </p>
              </div>

              <div className="flex flex-wrap gap-2 mt-4">
                {item.hidden ? (
                  <Action onClick={() => act(item, 'unhide')} busy={busy === item.reportId} label="Put it back" />
                ) : (
                  <Action onClick={() => act(item, 'hide')} busy={busy === item.reportId} label="Hide it" primary />
                )}
                <Action
                  onClick={() => act(item, 'dismiss_report')}
                  busy={busy === item.reportId}
                  label="Leave it up"
                />
                {!item.authorIsTrainer && !item.authorRestricted && item.authorId && (
                  <Action
                    onClick={() => setConfirming(item)}
                    busy={busy === item.reportId}
                    label={`Stop ${item.authorName} posting`}
                    danger
                  />
                )}
                {item.authorRestricted && (
                  <Action
                    onClick={() => act(item, 'unrestrict')}
                    busy={busy === item.reportId}
                    label={`Let ${item.authorName} post again`}
                  />
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {confirming && (
        <div className="fixed inset-0 z-[74] flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/80" onClick={() => setConfirming(null)} />
          <div
            role="dialog"
            aria-label="Stop this member posting"
            className="relative w-full max-w-sm bg-surface-raised border border-white/[0.12] rounded-card p-5"
          >
            <p className="font-display font-bold text-white text-heading">
              Stop {confirming.authorName} posting?
            </p>
            <p className="text-ink-3 text-body font-body mt-2 leading-relaxed">
              They will not be able to post or comment in the community. They can still read it.
            </p>
            <p className="text-ink-3 text-body font-body mt-2 leading-relaxed">
              Their training, their food log and their messages with you are not affected. You can undo
              this from this screen.
            </p>
            <div className="flex gap-2 mt-5">
              <button
                type="button"
                onClick={() => act(confirming, 'restrict')}
                className="flex-1 min-h-taplg rounded-xl bg-state-danger text-white font-display font-bold text-body uppercase tracking-wide"
              >
                Stop them
              </button>
              <button
                type="button"
                onClick={() => setConfirming(null)}
                className="flex-1 min-h-taplg rounded-xl bg-white/[0.06] text-ink-2 font-display font-bold text-body uppercase tracking-wide"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Challenges live under the report queue because reports are
          what Anthony opens this screen for; a challenge is something he
          decides to do, not something waiting on him. */}
      <CommunityHealth />

      <ChallengeAdmin />
    </div>
  )
}

function Action({
  onClick,
  label,
  busy,
  primary,
  danger,
}: {
  onClick: () => void
  label: string
  busy: boolean
  primary?: boolean
  danger?: boolean
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={busy}
      className={`min-h-tap px-4 rounded-xl font-display font-bold text-body uppercase tracking-wide transition-colors duration-200 disabled:opacity-40 ${
        primary
          ? 'bg-brand-bluefill text-white active:bg-brand-blue'
          : danger
            ? 'bg-state-danger/15 text-state-dangerlight active:bg-state-danger/25'
            : 'bg-white/[0.06] text-ink-2 active:bg-white/[0.10]'
      }`}
    >
      {label}
    </button>
  )
}
