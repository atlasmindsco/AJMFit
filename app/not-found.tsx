import type { Metadata } from 'next'
import Link from 'next/link'
import SkipLink from '@/components/ui/SkipLink'
import Navbar from '@/components/ui/Navbar'
import Footer from '@/components/ui/Footer'
import Button from '@/components/ui/Button'

/* WHAT A WRONG URL USED TO GIVE SOMEBODY
 *
 * Measured on ajmfit.com, 11 December 2026: a bad address returned Next.js's
 * stock page — the words "404 This page could not be found.", and then,
 * counted from the live DOM, zero links, zero images, no navigation and no
 * logo. Not a brand failure so much as a dead end: somebody following an
 * old link from Instagram, or mistyping an address, arrived at a white page
 * with no route back to the site and nothing to tell them they were even in
 * the right place.
 *
 * This lives at app/not-found.tsx, the ROOT one, because that is what Next
 * serves for an address matching no route at all. The marketing layout does
 * not wrap it, so the navbar and footer are mounted here by hand — without
 * them this page would be the same dead end in better type.
 *
 * The padding repeats the CheckoutNotice arithmetic for the same reason:
 * the utility bar is `fixed top-0 h-9` and the navbar `fixed top-9 h-20`,
 * both z-50, so anything at the top of the page is covered to 116px. It is
 * written as the two bar heights added rather than as 116, so changing
 * either bar makes the sum obviously wrong instead of quietly wrong.
 *
 * The links are the four real places somebody who got here wanted: the
 * programs they were probably looking for, the site itself, their account,
 * and Anthony, who can answer the thing no page will.
 */
export const metadata: Metadata = {
  title: 'Page not found',
  description: 'That page is not here. The training still is.',
  robots: { index: false, follow: true },
}

export default function NotFound() {
  return (
    <>
      <SkipLink />
      <Navbar />
      <main id="main" tabIndex={-1} className="focus:outline-none">
        <section className="pt-[calc(2.25rem+5rem)]">
          <div className="max-w-4xl mx-auto px-6 lg:px-8 py-20 md:py-28">
            <span className="font-display font-semibold text-sm uppercase tracking-[0.3em] text-brand-orangefill">
              404
            </span>
            <h1 className="font-display font-extrabold text-4xl md:text-6xl uppercase tracking-[-0.02em] mt-4 text-brand-navy">
              That page isn&rsquo;t here
            </h1>
            <p className="mt-6 text-lg font-body leading-relaxed text-brand-navy/80 max-w-2xl">
              The link may be old, or the address may have a typo in it.
              Nothing is wrong with your account and nothing has been
              charged. Here is where you were probably heading.
            </p>

            <div className="mt-10 flex flex-col sm:flex-row gap-4">
              <Button href="/work-with-me" variant="primary">
                See The Programs
              </Button>
              <Button href="/" variant="secondary">
                Back To Home
              </Button>
            </div>

            <div className="mt-12 pt-8 border-t border-brand-navy/10">
              <p className="text-base font-body text-brand-navy/70">
                Already training with Anthony?{' '}
                <Link
                  href="/members"
                  className="inline-block py-1 font-semibold text-brand-bluefill underline underline-offset-2 hover:text-brand-navy transition-colors"
                >
                  Log in to your account
                </Link>
                .
              </p>
              <p className="mt-3 text-base font-body text-brand-navy/70">
                Looking for something that used to be here? Email{' '}
                <a
                  href="mailto:anthony@ajmfit.com?subject=Broken%20link%20on%20ajmfit.com"
                  className="inline-block py-1 font-semibold text-brand-bluefill underline underline-offset-2 hover:text-brand-navy transition-colors"
                >
                  anthony@ajmfit.com
                </a>{' '}
                and he will point you at it.
              </p>
            </div>
          </div>
        </section>
      </main>
      <Footer />
    </>
  )
}
