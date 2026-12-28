'use client'

import { useState } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { REPORT_REASONS, reportContent, blockMember } from '@/lib/community'

/**
 * Reporting a post or comment, and blocking whoever wrote it.
 *
 * BOTH IN ONE SHEET ON PURPOSE. They answer different needs -- reporting
 * asks Anthony to look at something, blocking just makes it go away for you
 * -- and somebody upset enough to use one usually wants to know the other
 * exists. Splitting them into two menus buried in different places is how
 * safety controls end up unused.
 *
 * BLOCKING NEEDS NO REASON AND NO CONFIRMATION FROM ANYBODY. It takes effect
 * for the member who chose it and nobody is told, because a block that
 * notifies the blocked person is a way to start the argument it was meant to
 * end. The coach cannot be blocked -- see visibleTo in community-identity --
 * and the sheet does not offer it on his posts.
 *
 * Reporting the same thing twice is not an error the member sees. The
 * database has one report per person per item; pressing it again says
 * "already reported" rather than failing.
 */
export default function ReportSheet({
  open,
  onClose,
  target,
  authorId,
  authorName,
  authorIsTrainer,
  viewerId,
  onBlocked,
}: {
  open: boolean
  onClose: () => void
  target: { postId?: string; commentId?: string }
  authorId: string
  authorName: string
  authorIsTrainer: boolean
  viewerId: string
  onBlocked: () => void
}) {
  const [reason, setReason] = useState<string | null>(null)
  const [detail, setDetail] = useState('')
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState<'reported' | 'blocked' | null>(null)
  const [error, setError] = useState<string | null>(null)

  const close = () => {
    setReason(null)
    setDetail('')
    setDone(null)
    setError(null)
    onClose()
  }

  const submitReport = async () => {
    if (!reason) return
    setBusy(true)
    setError(null)
    try {
      await reportContent(viewerId, target, reason, detail)
      setDone('reported')
    } catch {
      setError('That did not send. Check your connection and try again.')
    } finally {
      setBusy(false)
    }
  }

  const block = async () => {
    setBusy(true)
    setError(null)
    try {
      await blockMember(viewerId, authorId)
      setDone('blocked')
      onBlocked()
    } catch {
      setError('That did not go through. Try again.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-[73] flex items-end sm:items-center sm:justify-center">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="absolute inset-0 bg-black/80"
            onClick={close}
          />
          <motion.div
            role="dialog"
            aria-label="Report or block"
            initial={{ y: 48, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 24, opacity: 0 }}
            transition={{ type: 'spring', stiffness: 380, damping: 34 }}
            className="relative w-full sm:max-w-sm max-h-[92vh] overflow-y-auto bg-surface-raised border-t sm:border border-white/[0.12] rounded-t-card sm:rounded-card px-card pt-3"
            style={{ paddingBottom: 'max(1.25rem, env(safe-area-inset-bottom))' }}
          >
            <div className="w-10 h-1 rounded-full bg-white/20 mx-auto mb-4" />

            {done === 'reported' ? (
              <Finished
                title="Thanks, that is with Coach Anthony"
                body="He sees reports in his own screen. You will not hear back automatically, and nobody is told who reported it."
                onClose={close}
              />
            ) : done === 'blocked' ? (
              <Finished
                title={`You will not see ${authorName} any more`}
                body="Their posts and comments are hidden from you across the community. They are not told. You can undo this from your profile."
                onClose={close}
              />
            ) : (
              <>
                <p className="font-display font-bold text-white text-heading">
                  Report this {target.commentId ? 'comment' : 'post'}
                </p>
                <p className="text-ink-3 text-body font-body mt-1 mb-4 leading-relaxed">
                  Only Coach Anthony sees reports. {authorName} is not told who sent it.
                </p>

                <div className="space-y-1.5">
                  {REPORT_REASONS.map((r) => (
                    <button
                      key={r.value}
                      type="button"
                      onClick={() => setReason(r.value)}
                      aria-pressed={reason === r.value}
                      className={`w-full min-h-tap text-left px-4 rounded-xl border text-body font-body transition-colors duration-150 ${
                        reason === r.value
                          ? 'bg-brand-blue/15 border-brand-blue text-white'
                          : 'bg-surface-overlay border-white/[0.10] text-ink-2 active:bg-white/[0.06]'
                      }`}
                    >
                      {r.label}
                    </button>
                  ))}
                </div>

                {reason && (
                  <textarea
                    value={detail}
                    onChange={(e) => setDetail(e.target.value)}
                    maxLength={500}
                    rows={2}
                    placeholder="Anything else he should know (optional)"
                    className="w-full min-h-tap mt-3 bg-surface-overlay border border-white/[0.12] rounded-xl px-4 py-3 text-white text-body font-body placeholder:text-ink-4 focus:outline-none focus:border-brand-blue resize-none"
                  />
                )}

                {error && (
                  <p className="text-state-dangerlight text-body font-body mt-3" role="alert">
                    {error}
                  </p>
                )}

                <button
                  type="button"
                  onClick={submitReport}
                  disabled={!reason || busy}
                  className={`w-full min-h-taplg rounded-xl mt-4 font-display font-bold text-body uppercase tracking-wide transition-colors duration-200 ${
                    reason && !busy
                      ? 'bg-brand-bluefill text-white active:bg-brand-blue'
                      : 'bg-white/[0.06] text-ink-4 cursor-not-allowed'
                  }`}
                >
                  {busy ? 'Sending\u2026' : 'Send report'}
                </button>

                {/* Blocking the coach is not offered. It would silently cut
                    this member off from the announcements their plan depends
                    on, and it is a conversation rather than a toggle. */}
                {!authorIsTrainer && (
                  <button
                    type="button"
                    onClick={block}
                    disabled={busy}
                    className="w-full min-h-tap mt-2 text-state-dangerlight text-body font-body font-semibold active:bg-white/[0.04] rounded-xl"
                  >
                    Block {authorName} instead
                  </button>
                )}

                <button
                  type="button"
                  onClick={close}
                  className="w-full min-h-tap mt-1 text-ink-3 text-body font-body active:bg-white/[0.04] rounded-xl"
                >
                  Cancel
                </button>
              </>
            )}
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  )
}

function Finished({ title, body, onClose }: { title: string; body: string; onClose: () => void }) {
  return (
    <>
      <p className="font-display font-bold text-white text-heading">{title}</p>
      <p className="text-ink-3 text-body font-body mt-2 leading-relaxed">{body}</p>
      <button
        type="button"
        onClick={onClose}
        className="w-full min-h-taplg rounded-xl mt-5 bg-brand-bluefill text-white font-display font-bold text-body uppercase tracking-wide active:bg-brand-blue"
      >
        Done
      </button>
    </>
  )
}
