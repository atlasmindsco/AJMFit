/**
 * Send what is waiting on the phone, without losing what arrives meanwhile.
 *
 * Shared by the set queue and the food queue, which each had their own copy of
 * the same mistake: read the queue once, send for however long that took, then
 * write back the remainder of the copy read at the start. Anything logged
 * during the sending was overwritten and gone, with its tick still green. On a
 * weak signal a flush takes seconds and a lifter logs a set every few of them.
 *
 * So the queue is read again around every send, and only the exact row that
 * landed is taken out. A row corrected while its old copy was in the air stays,
 * and goes next.
 */

interface Held {
  payload: unknown
  attempts: number
}

/**
 * The server read this row and said no, rather than never hearing it.
 *
 * Postgres and PostgREST put a code on a refusal; a dropped connection has
 * none. The difference matters because a dropped connection means stop, while
 * one refused row must not hold everything behind it for ever.
 */
export function wasRefused(err: unknown): boolean {
  const code = (err as { code?: unknown } | null)?.code
  return typeof code === 'string' && /^([0-9A-Z]{5}|PGRST\d+)$/.test(code)
}

export async function drainQueue<T extends Held>(
  read: () => T[],
  write: (rows: T[]) => void,
  keyOf: (row: T) => string,
  send: (payload: unknown) => Promise<unknown>
): Promise<{ sentKeys: string[]; remaining: number }> {
  const stamp = (r: T) => `${keyOf(r)}\n${JSON.stringify(r.payload)}`
  // Every row is tried at most once per flush, whatever storage does.
  const tried = new Set<string>()
  const sentKeys: string[] = []

  for (;;) {
    const row = read().find((r) => !tried.has(stamp(r)))
    if (!row) break
    const mine = stamp(row)
    tried.add(mine)
    try {
      await send(row.payload)
      sentKeys.push(keyOf(row))
      write(read().filter((r) => stamp(r) !== mine))
    } catch (err) {
      write(read().map((r) => (stamp(r) === mine ? { ...r, attempts: r.attempts + 1 } : r)))
      if (!wasRefused(err)) break
    }
  }

  return { sentKeys, remaining: read().length }
}
