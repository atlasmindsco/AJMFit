/**
 * Turn an untrusted `next` value into a path on this site.
 *
 * /auth/callback forwards to `?next=` after exchanging an emailed code for a
 * session. It used `new URL(next, origin)`, and that resolves an absolute URL
 * or a protocol-relative one (`//evil.example`) to another site. A link that
 * signs somebody in and then hands them to an attacker's page is an open
 * redirect at the worst possible moment.
 *
 * Only a single-slash relative path is allowed. Anything else, including a
 * backslash (browsers treat `/\evil.example` as `//evil.example`) or a control
 * character, falls back to the default.
 */
export function safeNextPath(next: string | null | undefined, fallback = '/members/reset'): string {
  if (!next) return fallback
  if (!next.startsWith('/')) return fallback
  if (next.startsWith('//')) return fallback
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f\\]/.test(next)) return fallback
  return next
}
