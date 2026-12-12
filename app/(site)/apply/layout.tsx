import type { Metadata } from 'next'

/**
 * This file exists only to give /apply its own identity in search results.
 *
 * The page itself is a client component, so it cannot export metadata. Without
 * this layout it inherited the root's, which sets `alternates: { canonical:
 * '/' }` -- so /apply told Google it WAS the homepage, asking not to be
 * indexed as itself, and carried the site's title rather than its own. Four
 * pages were doing that, the pricing page among them.
 *
 * tools/verify-page-identity.ts fails the build if any public page goes back
 * to claiming it is the homepage.
 */
export const metadata: Metadata = {
  title: 'Apply for Coaching',
  description:
    "Apply for one-to-one coaching with AJM Fit. Tell Anthony your goals, your schedule and what equipment you have, and your plan gets built from there.",
  alternates: { canonical: '/apply' },
  openGraph: {
    title: 'Apply for Coaching | AJM Fit',
    description: "Apply for one-to-one coaching with AJM Fit. Tell Anthony your goals, your schedule and what equipment you have, and your plan gets built from there.",
    url: 'https://ajmfit.com/apply',
  },
}

export default function ApplyLayout({ children }: { children: React.ReactNode }) {
  return children
}
