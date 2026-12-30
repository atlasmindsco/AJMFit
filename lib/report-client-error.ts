/**
 * Post a browser-side error to /api/client-error.
 *
 * Separate from the boundaries that call it so the same few lines are not
 * written twice, and so the truncation happens in one place. Never throws and
 * never awaits anything the page depends on.
 */
export function reportClientError(input: {
  where: string
  error: Error & { digest?: string }
  scope: 'browser' | 'render'
}): void {
  try {
    const payload = JSON.stringify({
      where: input.where.slice(0, 80),
      message: String(input.error?.message ?? 'Unknown error').slice(0, 500),
      stack: input.error?.stack ? String(input.error.stack).slice(0, 2000) : null,
      digest: input.error?.digest ? String(input.error.digest).slice(0, 80) : null,
      scope: input.scope,
    })
    /* keepalive, because the most useful errors happen as the page is going
       away and an ordinary fetch is cancelled with it. */
    void fetch('/api/client-error', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: payload,
      keepalive: true,
    }).catch(() => {})
  } catch {
    /* A failed report is not worth a second error. */
  }
}
