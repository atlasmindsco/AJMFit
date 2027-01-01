'use client'

import { useEffect } from 'react'
import Link from 'next/link'
import { reportClientError } from '@/lib/report-client-error'

/* When one studio screen breaks, the client stays in the studio.
 *
 * Without this the root boundary caught it: a white page in the middle of a
 * dark app, no tab bar, and "Back to home" leading out to the marketing site.
 * This one renders INSIDE the studio layout, so the header and tabs survive,
 * and mounts none of that chrome itself -- see app/error.tsx on why a
 * fallback that draws the thing that threw will loop.
 */
export default function StudioError({
  error,
  reset,
}: {
  error: Error & { digest?: string }
  reset: () => void
}) {
  useEffect(() => {
    console.error('Studio screen error:', error)
    reportClientError({ where: 'studio page', error, scope: 'render' })
  }, [error])

  return (
    <div className="max-w-2xl mx-auto bg-surface-raised rounded-card border border-white/[0.10] p-6" role="alert">
      <h1 className="font-display font-extrabold text-2xl text-white leading-tight">This screen didn&rsquo;t load</h1>
      <p className="text-ink-2 text-body font-body mt-2 leading-relaxed">
        That&rsquo;s a fault on our side, not anything you did. Trying again usually fixes it.
      </p>
      <button
        type="button"
        onClick={reset}
        className="w-full min-h-tap mt-5 py-3.5 rounded-control bg-brand-bluefill text-white text-label font-display font-bold uppercase tracking-[0.1em] hover:bg-brand-bluefillhover active:scale-[0.98] transition-transform duration-200"
      >
        Try again
      </button>
      <Link
        href="/studio"
        className="w-full min-h-tap mt-2.5 flex items-center justify-center rounded-control bg-white/[0.06] border border-white/[0.08] text-ink-2 text-label font-body hover:bg-white/[0.10] transition-colors duration-200"
      >
        Back to Today
      </Link>
      <p className="text-ink-3 text-body font-body mt-5 leading-relaxed">
        Still stuck?{' '}
        <Link href="/studio/messages" className="text-brand-blueink underline underline-offset-2">
          Tell Coach Anthony
        </Link>{' '}
        what you were doing
        {error.digest ? (
          <>
            {' '}and give him this code: <span className="text-white">{error.digest}</span>
          </>
        ) : null}
        .
      </p>
    </div>
  )
}
