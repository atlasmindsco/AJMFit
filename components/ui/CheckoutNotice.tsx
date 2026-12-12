'use client'

import { Suspense } from 'react'
import { useSearchParams } from 'next/navigation'

/**
 * THE FAILURE THAT SAID NOTHING.
 *
 * `app/api/stripe/checkout-blueprint/route.ts` gives up in three different
 * ways, and all three end the same: a 303 back to `/` or `/work-with-me`
 * carrying `?checkout=unavailable`.
 *
 *   line  85  the tier asked for is not self-serve
 *   line 144  there is no live Stripe price for it
 *   line 183  Stripe made a session but returned no URL
 *
 * Nothing in `app/(site)` or `components` read that parameter. Grep for
 * `searchParams` across the marketing site and the only hit is
 * `blueprint/welcome` reading `session_id`. So a visitor pressed the button
 * on a paid plan, the page reloaded, the page looked completely normal, and
 * a word nobody can see appeared in the address bar.
 *
 * From their side that is not an error. It is a button that does nothing,
 * on the one page where the business takes money.
 *
 * Mounted in the (site) layout rather than on either page, because the
 * redirect targets are two different routes today and whichever route is
 * added next would otherwise be silent again.
 */
function Notice() {
  const params = useSearchParams()
  if (params.get('checkout') !== 'unavailable') return null

  /* The first render of this sat underneath the chrome and was unreadable:
     the utility bar is `fixed top-0 h-9` and the navbar `fixed top-9 h-20`,
     both z-50, so anything at the top of <main> is covered to 116px. The
     padding is written as the two bar heights added together rather than as
     116, so that changing either bar makes the sum obviously wrong instead
     of quietly wrong. Measured at 375x812 and at 800x600: both 116. */
  return (
    <div className="pt-[calc(2.25rem+5rem)]">
      <div
        role="alert"
        className="bg-state-danger/5 border-y border-state-danger/20 px-6 py-4"
      >
        <div className="max-w-4xl mx-auto text-center">
        <p className="font-display font-bold text-sm uppercase tracking-[0.15em] text-state-dangerink">
          That checkout didn&rsquo;t open
        </p>
        <p className="mt-2 text-sm font-body leading-relaxed text-brand-navy">
          <strong className="font-semibold">Nothing has been charged.</strong>{' '}
          Try again in a moment, or email{' '}
          <a
            href="mailto:anthony@ajmfit.com?subject=Checkout%20didn%27t%20open"
            className="inline-block py-1 font-semibold text-brand-bluefill underline underline-offset-2 hover:text-brand-navy transition-colors"
          >
            anthony@ajmfit.com
          </a>{' '}
          and he will set it up for you.
        </p>
        </div>
      </div>
    </div>
  )
}

/* useSearchParams needs a boundary or the statically rendered marketing
   pages opt into client rendering wholesale. The fallback is nothing,
   because on every normal visit this component is nothing. */
export default function CheckoutNotice() {
  return (
    <Suspense fallback={null}>
      <Notice />
    </Suspense>
  )
}
