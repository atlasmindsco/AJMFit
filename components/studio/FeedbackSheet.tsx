'use client'

import { useState } from 'react'
import { getCurrentUserId } from '@/lib/current-user'
import { createClient } from '@/lib/supabase/client'
import { submitFeedback } from '@/lib/feedback'

/**
 * Beta feedback, opened from the profile menu.
 *
 * It used to be a pill welded to the bottom-left corner of every screen in
 * the studio, 44px tall and permanently in the way, above a tab bar that was
 * already there. In five months it collected ONE message.
 *
 * So it is not a floating control any more. It is a menu item, in the place
 * people already look for the things that are about them rather than about
 * today, and it opens over the page only when they ask for it. Nothing about
 * the form changed: the same textarea, the same submit, the same table.
 *
 * `return open ? (` rather than a guard in the parent on purpose:
 * verify-floating-chrome.ts reads these files to tell a panel the client
 * OPENED from chrome that is simply always there, and it looks for the
 * condition beside the `fixed` class.
 */
export default function FeedbackSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [message, setMessage] = useState('')
  const [sending, setSending] = useState(false)
  const [done, setDone] = useState(false)

  const send = async () => {
    if (!message.trim()) return
    setSending(true)
    try {
      const userId = await getCurrentUserId()
      let name = ''
      if (userId) {
        const supabase = createClient()
        const { data } = await supabase.from('users').select('name').eq('id', userId).maybeSingle<{ name: string }>()
        name = data?.name ?? ''
      }
      await submitFeedback({
        userId,
        name,
        page: typeof window !== 'undefined' ? window.location.pathname : '',
        message: message.trim(),
      })
      setDone(true)
      setMessage('')
      setTimeout(() => { setDone(false); onClose() }, 1600)
    } catch (e) {
      console.error('[feedback] failed', e)
    } finally {
      setSending(false)
    }
  }

  return open ? (
    <div className="fixed inset-0 z-[60] flex items-end md:items-center justify-center p-4">
      <div
        className="absolute inset-0 bg-black/60 backdrop-blur-sm"
        onClick={onClose}
        aria-hidden="true"
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Send feedback"
        className="relative w-full max-w-[400px] rounded-card border border-white/[0.12] bg-surface-overlay shadow-[0_20px_60px_rgba(0,0,0,0.5)] p-5 mb-[calc(84px+env(safe-area-inset-bottom))] md:mb-0"
      >
        {done ? (
          <p className="text-state-success text-body font-body py-6 text-center">Thanks! Feedback sent. 🙌</p>
        ) : (
          <>
            <p className="text-white font-display font-bold text-label">Send feedback</p>
            <p className="text-ink-3 text-body font-body mt-0.5 mb-3">Found a bug or have a suggestion? Tell us.</p>
            <textarea
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              rows={4}
              placeholder="What's on your mind?"
              autoFocus
              className="min-h-tap w-full bg-white/[0.04] border border-white/[0.08] rounded-control px-3 py-3 text-base text-white font-body resize-none placeholder:text-ink-4 focus:outline-none focus:border-brand-blueink transition-colors duration-200"
            />
            <div className="flex justify-end gap-2 mt-3">
              <button
                onClick={onClose}
                className="min-h-tap inline-flex items-center justify-center px-4 text-ink-3 text-label font-body hover:text-ink-2 transition-colors duration-200"
              >
                Cancel
              </button>
              <button
                onClick={send}
                disabled={sending || !message.trim()}
                className="min-h-tap inline-flex items-center justify-center px-5 bg-brand-orangefill text-white text-label font-display font-bold uppercase tracking-wide rounded-control hover:bg-brand-orangefillhover active:scale-[0.98] transition-all duration-200 disabled:opacity-40"
              >
                {sending ? 'Sending…' : 'Send'}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  ) : null
}
