import type { Metadata } from 'next'

/**
 * This file exists only to give /find-my-plan its own identity in search results.
 *
 * The page itself is a client component, so it cannot export metadata. Without
 * this layout it inherited the root's, which sets `alternates: { canonical:
 * '/' }` -- so /find-my-plan told Google it WAS the homepage, asking not to be
 * indexed as itself, and carried the site's title rather than its own. Four
 * pages were doing that, the pricing page among them.
 *
 * tools/verify-page-identity.ts fails the build if any public page goes back
 * to claiming it is the homepage.
 */
export const metadata: Metadata = {
  title: 'Find My Plan',
  description:
    "Six quick questions to match you with the AJM Fit plan that fits your goals, your schedule and the equipment you actually have.",
  alternates: { canonical: '/find-my-plan' },
  openGraph: {
    title: 'Find My Plan | AJM Fit',
    description: "Six quick questions to match you with the AJM Fit plan that fits your goals, your schedule and the equipment you actually have.",
    url: 'https://ajmfit.com/find-my-plan',
  },
}

export default function FindMyPlanLayout({ children }: { children: React.ReactNode }) {
  return children
}
