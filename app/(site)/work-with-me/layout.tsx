import type { Metadata } from 'next'

/**
 * This file exists only to give /work-with-me its own identity in search results.
 *
 * The page itself is a client component, so it cannot export metadata. Without
 * this layout it inherited the root's, which sets `alternates: { canonical:
 * '/' }` -- so /work-with-me told Google it WAS the homepage, asking not to be
 * indexed as itself, and carried the site's title rather than its own. Four
 * pages were doing that, the pricing page among them.
 *
 * tools/verify-page-identity.ts fails the build if any public page goes back
 * to claiming it is the homepage.
 */
export const metadata: Metadata = {
  title: 'Programs & Pricing',
  description:
    "Four coaching plans, from a self-serve training app to full one-to-one programming. Every program is built around your goals, your equipment and your schedule.",
  alternates: { canonical: '/work-with-me' },
  openGraph: {
    title: 'Programs & Pricing | AJM Fit',
    description: "Four coaching plans, from a self-serve training app to full one-to-one programming. Every program is built around your goals, your equipment and your schedule.",
    url: 'https://ajmfit.com/work-with-me',
  },
}

export default function ProgramsLayout({ children }: { children: React.ReactNode }) {
  return children
}
