import type { Metadata } from 'next'

/**
 * This file exists only to give /about its own identity in search results.
 *
 * The page itself is a client component, so it cannot export metadata. Without
 * this layout it inherited the root's, which sets `alternates: { canonical:
 * '/' }` -- so /about told Google it WAS the homepage, asking not to be
 * indexed as itself, and carried the site's title rather than its own. Four
 * pages were doing that, the pricing page among them.
 *
 * tools/verify-page-identity.ts fails the build if any public page goes back
 * to claiming it is the homepage.
 */
export const metadata: Metadata = {
  title: 'About Anthony Martin',
  description:
    "Why AJM Fit exists, from ISSA-certified coach Anthony Martin: most people are not short on effort, they are short on the right plan and someone to hold them to a higher standard.",
  alternates: { canonical: '/about' },
  openGraph: {
    title: 'About Anthony Martin | AJM Fit',
    description: "Why AJM Fit exists, from ISSA-certified coach Anthony Martin: most people are not short on effort, they are short on the right plan and someone to hold them to a higher standard.",
    url: 'https://ajmfit.com/about',
  },
}

export default function AboutLayout({ children }: { children: React.ReactNode }) {
  return children
}
