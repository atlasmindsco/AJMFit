'use client'

import { useEffect } from 'react'
import Link from 'next/link'
import Button from '@/components/ui/Button'
import { reportClientError } from '@/lib/report-client-error'

/* THE OTHER DEAD END
 *
 * app/not-found.tsx was written because a wrong address returned Next.js's
 * stock page with zero links on it. A thrown error returned the same kind
 * of nothing, for the same reason: no error boundary existed anywhere in
 * the app.
 *
 * This one matters more than the 404, because the person seeing it was in
 * the middle of doing something. The first thing it says is that their
 * money is safe, since the most alarming place to meet a broken page is
 * immediately after pressing a button that buys something.
 *
 * No Navbar here, deliberately. This boundary catches render errors, and
 * if the thing that threw is in the shared chrome then mounting that same
 * chrome inside the fallback throws again and the boundary loops. Plain
 * links and no shared components is the safe shape for a fallback.
 *
 * `reset()` re-renders the segment that failed, which is a real fix for a
 * transient failure — a dropped fetch, a slow API — so it is offered first.
 *
 * Verified by making a route throw on purpose in development, watching
 * this render, then removing the throw. The throw was never committed.
 */
export default function Error({
  error,
  reset,
}: {
  error: Error & { digest?: string }
  reset: () => void
}) {
  /* This page used to be the whole response to an error: a decent screen that
     told the client their money was safe, and told nobody else anything. The
     console line went to the client's own browser console, where no one who
     could fix it would ever read it. Now it reports, so a broken screen leaves
     a record. */
  useEffect(() => {
    console.error('Page error:', error)
    reportClientError({ where: 'page', error, scope: 'render' })
  }, [error])

  return (
    <main className="min-h-screen flex items-center justify-center bg-brand-white px-6 py-20">
      <div className="max-w-xl w-full">
        <span className="font-display font-semibold text-sm uppercase tracking-[0.3em] text-brand-orangefill">
          Something broke
        </span>
        <h1 className="font-display font-extrabold text-3xl md:text-5xl uppercase tracking-[-0.02em] mt-4 text-brand-navy">
          That didn&rsquo;t load
        </h1>
        <p className="mt-6 text-lg font-body leading-relaxed text-brand-navy/80">
          <strong className="font-semibold">
            Nothing has been charged and your account is fine.
          </strong>{' '}
          This is a fault on our side, not anything you did. Trying again
          usually fixes it.
        </p>

        <div className="mt-10 flex flex-col sm:flex-row gap-4">
          <Button onClick={reset} variant="primary">
            Try Again
          </Button>
          <Button href="/" variant="secondary">
            Back To Home
          </Button>
        </div>

        <p className="mt-12 pt-8 border-t border-brand-navy/10 text-base font-body text-brand-navy/70">
          If it keeps happening, email{' '}
          <a
            href="mailto:anthony@ajmfit.com?subject=Something%20broke%20on%20ajmfit.com"
            className="inline-block py-1 font-semibold text-brand-bluefill underline underline-offset-2 hover:text-brand-navy transition-colors"
          >
            anthony@ajmfit.com
          </a>
          {error.digest ? (
            <>
              {' '}
              and quote <span className="font-mono text-sm">{error.digest}</span>, which
              tells him which fault this was.
            </>
          ) : (
            <> and tell him what you were doing when it happened.</>
          )}
        </p>

        <p className="mt-6 text-base font-body text-brand-navy/70">
          Already training with Anthony?{' '}
          <Link
            href="/members"
            className="inline-block py-1 font-semibold text-brand-bluefill underline underline-offset-2 hover:text-brand-navy transition-colors"
          >
            Log in to your account
          </Link>
          .
        </p>
      </div>
    </main>
  )
}
