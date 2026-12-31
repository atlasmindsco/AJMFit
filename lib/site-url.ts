/**
 * The one address every emailed link is built from.
 *
 * FOUND 31 December 2026. The Blueprint resend route and the Stripe webhook
 * built the `redirectTo` for invite and password-recovery emails from
 * `new URL(request.url).origin`, which is whatever Host header the request
 * arrived with. Anyone who can make the server see a different host can make
 * a real AJM Fit email carry a link to an address of their choosing, and the
 * recovery token rides along in that link. That is reset-link poisoning.
 *
 * A link that goes into somebody's inbox must never depend on the request
 * that triggered it. It comes from configuration, and if configuration is
 * missing or malformed it comes from the production address, never from the
 * request.
 *
 * NEXT_PUBLIC_SITE_URL lets a staging deployment mail links to itself. Only
 * https is accepted, except localhost for development.
 */
export const DEFAULT_SITE_URL = 'https://ajmfit.com'

export function siteUrl(raw: string | undefined = process.env.NEXT_PUBLIC_SITE_URL): string {
  const value = raw?.trim()
  if (!value) return DEFAULT_SITE_URL
  try {
    const url = new URL(value)
    const isLocal = url.hostname === 'localhost' || url.hostname === '127.0.0.1'
    if (url.protocol !== 'https:' && !(isLocal && url.protocol === 'http:')) return DEFAULT_SITE_URL
    return url.origin
  } catch {
    return DEFAULT_SITE_URL
  }
}

/**
 * Where Supabase invite and recovery emails send people. A bare path on
 * purpose: a query string fails the Supabase redirect allow-list and falls
 * back to the Site URL. The callback defaults to /members/reset.
 */
export function authCallbackUrl(raw?: string): string {
  return `${siteUrl(raw)}/auth/callback`
}
