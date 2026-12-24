/**
 * Food logs that failed to save, kept until they do.
 *
 * Built 24 December 2026, after the food screen was found swallowing a failed
 * write entirely: `console.error`, a stopped spinner, no row and no message.
 * The first fix was to say so. This is the rest of it — the same protection
 * the workout screen has had all along, for the screen used in the same gym on
 * the same signal.
 *
 * WHY THIS IS NOT lib/set-queue.ts WITH A WIDER TYPE. The two differ in the
 * one place that matters, which is what makes a replay safe:
 *
 *   A set upserts on (workout, exercise, set number, intensity). Those four
 *   ARE the set. Logging the same set twice is not a thing a person does, so
 *   replaying a set that already landed overwrites it with itself.
 *
 *   Food has no such key. Eating two bananas is ordinary, and two identical
 *   rows are the correct record of it. Nothing about the payload can tell
 *   "the write that failed" from "another banana".
 *
 * So the id is chosen on the phone before the first attempt and travels with
 * the payload. `addFoodLog` upserts on it. That is the whole idempotency
 * story, and it is why the queue can retry without ever inventing a meal.
 *
 * The date travels too, for the same reason in a different dimension: a log
 * made at 11pm on one bar and flushed at 7am belongs to the night before.
 *
 * Deliberately not a service worker, for the reason set-queue gives: the real
 * gym failure is a request that times out while the tab is open and the person
 * is standing there, which a queue in the page handles completely.
 */

const KEY = 'ajmfit_pending_foods'
/** Beyond this something is wrong in a way retrying will not fix. */
const MAX = 100

export interface PendingFood {
  /** The row id, which is also what makes replaying it safe. */
  id: string
  /** The AddFoodInput, stored whole, including its original date. */
  payload: unknown
  queuedAt: number
  attempts: number
}

function read(): PendingFood[] {
  if (typeof window === 'undefined') return []
  try {
    const raw = window.localStorage.getItem(KEY)
    const parsed = raw ? JSON.parse(raw) : []
    return Array.isArray(parsed) ? parsed : []
  } catch {
    // Private window, blocked storage, or corrupt JSON. An unreadable queue is
    // an empty one; it must never stop someone logging their dinner.
    return []
  }
}

function write(rows: PendingFood[]): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(KEY, JSON.stringify(rows.slice(-MAX)))
  } catch {
    // Quota or blocked storage. Nothing to do but carry on.
  }
}

export function pendingFoodCount(): number {
  return read().length
}

/** The queued entries, newest last, for showing them in the day's list. */
export function pendingFoods(): PendingFood[] {
  return read()
}

/**
 * Hold a food log that did not save.
 *
 * Keyed by id, so a retry that failed again replaces its entry rather than
 * stacking a duplicate — and replaces it IN PLACE.
 *
 * The in-place part was a bug, caught by running the queue rather than
 * reading it. set-queue's enqueue filters the old entry out and pushes the
 * new one on the end, which is harmless there because every set slot is
 * independent. Here it meant an entry that failed twice went to the back of
 * the line, behind everything logged since, and an entry on a genuinely bad
 * connection could drift backwards forever while newer food sailed past it.
 *
 * Its age is kept too. A retry that failed is not a newer log; it is the same
 * log, still waiting, and attempts is how we know.
 */
export function enqueueFood(id: string, payload: unknown): number {
  const rows = read()
  const at = rows.findIndex((r) => r.id === id)
  if (at >= 0) {
    rows[at] = { ...rows[at], payload, attempts: rows[at].attempts + 1 }
  } else {
    rows.push({ id, payload, queuedAt: Date.now(), attempts: 0 })
  }
  write(rows)
  return rows.length
}

/** Drop one entry, for when the client deletes something still waiting. */
export function dropPendingFood(id: string): number {
  const rows = read().filter((r) => r.id !== id)
  write(rows)
  return rows.length
}

export function clearFoodQueue(): void {
  write([])
}

/**
 * Try everything in the queue, oldest first.
 *
 * Stops at the first failure rather than grinding through on a connection that
 * is still down; the next flush picks up where this one left off. Returns what
 * is left so the screen can say so.
 */
export async function flushFoodQueue(
  send: (payload: unknown) => Promise<unknown>
): Promise<{ sent: number; remaining: number; sentIds: string[] }> {
  const rows = read()
  if (rows.length === 0) return { sent: 0, remaining: 0, sentIds: [] }

  let sent = 0
  const sentIds: string[] = []
  for (const row of rows) {
    try {
      await send(row.payload)
      sentIds.push(row.id)
      sent++
    } catch {
      row.attempts++
      break
    }
  }

  const remaining = rows.slice(sent)
  write(remaining)
  return { sent, remaining: remaining.length, sentIds }
}
