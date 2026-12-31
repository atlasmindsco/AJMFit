/**
 * Which membership counts, for a client who has more than one row.
 *
 * Three clients do: buying twice makes a second row, and only the Stripe id is
 * unique. Asking for "the" row failed for them, and the failure read as having
 * no membership. A live one beats an ended one, then the newest wins.
 */
const LIVE = new Set(['active', 'trialing', 'past_due'])

export function currentSubscription<T extends { status: string | null; created_at: string | null }>(
  rows: T[] | null | undefined
): T | null {
  const rank = (r: T) => (LIVE.has(r.status ?? '') ? 1 : 0)
  return (
    [...(rows ?? [])].sort(
      (a, b) => rank(b) - rank(a) || Date.parse(b.created_at ?? '0') - Date.parse(a.created_at ?? '0')
    )[0] ?? null
  )
}
