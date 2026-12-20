/**
 * NO SECRETS IN THIS FILE, ON PURPOSE.
 *
 * It exists only so a CLIENT component can state the newsletter cadence. The
 * obvious home for this was lib/blog.ts, but that module is server-only -- it
 * carries KIT_API_KEY -- and components/newsletter/NewsletterSignup.tsx is a
 * client component. Importing blog.ts there would be exactly what its own
 * header warns against. Keep this file free of anything that must not reach a
 * browser bundle.
 */
/**
 * HOW OFTEN THE NEWSLETTER ACTUALLY GOES OUT.
 *
 * Three places on the public site promised a WEEKLY newsletter: the "what you
 * get" list on /blog, and two lines in the signup component that appears on
 * /blog and under every post.
 *
 * Measured against the live Kit archive on 20 December 2026: ONE issue, dated
 * 21 June 2026. That is a single send in roughly 26 weeks. A weekly newsletter
 * would have run about 26 issues in that time.
 *
 * The promise was attached to a form asking for an email address, which is
 * what makes it worse than ordinary marketing drift -- people handed over an
 * address for a cadence that has never once been met.
 *
 * So the copy no longer states a frequency. This constant is the single place
 * that decides whether it may: set it back to 'weekly' WHEN THE SENDING IS
 * WEEKLY, not in order to say so, and the copy and its checks follow
 * automatically. Do not edit the copy to reinstate a cadence while this is
 * null -- tools/verify-marketing-claims.ts will reject it, which is the point.
 */
export type NewsletterCadence = 'weekly' | 'monthly' | null
export const NEWSLETTER_CADENCE: NewsletterCadence = null

/**
 * WHEN THE LINE ABOVE WAS LAST CHECKED AGAINST THE REAL KIT ARCHIVE (ISO date).
 *
 * A cadence is a claim about ongoing behaviour, so it goes stale in a way a
 * price does not: true in March, false by June, with nobody editing a line.
 * No verifier can call Kit -- that needs an API key, and CI has none -- so the
 * honest substitute is the same one used for testimonials: record who checked
 * and when, and let the claim EXPIRE.
 *
 * While NEWSLETTER_CADENCE is null nothing is claimed and this is ignored. The
 * moment it states a cadence, verify-marketing-claims.ts requires this date to
 * be present and no more than 90 days old. Setting a cadence without opening
 * the archive therefore fails, and so does one that was true last quarter.
 *
 * Checked 20 December 2026: one issue, dated 21 June 2026. Not weekly.
 */
export const CADENCE_VERIFIED: string | null = '2026-12-20'

/** How long a cadence claim stands before it must be checked again. */
export const CADENCE_MAX_AGE_DAYS = 90

/** Leading word for a sentence, e.g. 'Weekly ' -- empty when none is claimable. */
/**
 * Opens a sentence with the cadence when there is one, and capitalises what
 * follows when there is not.
 *
 * Needed because the capital letter used to ride on the cadence word itself:
 * dropping "Weekly" from "Weekly training insights" left a page reading
 * "training insights", lowercase. Every check still passed -- none of them
 * reads capital letters -- and it was only caught by loading the page.
 *
 * So call sites pass the REST of the sentence and let this decide the case,
 * rather than concatenating a word that may be empty.
 */
export function cadenceLead(rest: string): string {
  const word = cadenceWord()
  if (word) return word + rest
  return rest.charAt(0).toUpperCase() + rest.slice(1)
}

/** Leading word for a sentence, e.g. 'Weekly ' -- empty when none is claimable. */
export function cadenceWord(): string {
  if (NEWSLETTER_CADENCE === 'weekly') return 'Weekly '
  if (NEWSLETTER_CADENCE === 'monthly') return 'Monthly '
  return ''
}

/** Trailing phrase, e.g. ' every week' -- empty when none is claimable. */
export function cadenceSuffix(): string {
  if (NEWSLETTER_CADENCE === 'weekly') return ' every week'
  if (NEWSLETTER_CADENCE === 'monthly') return ' every month'
  return ''
}
