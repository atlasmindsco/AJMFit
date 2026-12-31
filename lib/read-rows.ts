/**
 * Reads that either give the whole answer or say they could not.
 *
 * Two ways a read here has lied. A dropped connection came back as an empty
 * list, so "could not look" became "there are none". And the database hands
 * over at most 1,000 rows without mentioning it: on 30 Dec 2026 the reminder
 * job saw 61 of 162 logged workouts, had the wrong last session for five
 * clients, and thought one who had trained never had.
 */

interface Reply {
  data: unknown
  error: { message?: string } | null
}

const PAGE = 1000

/** One read, tried again after a blip. Throws rather than returning nothing. */
export async function readOrThrow<T>(
  what: string,
  query: () => PromiseLike<Reply>,
  opts: { tries?: number; waitMs?: number } = {}
): Promise<T> {
  const tries = opts.tries ?? 3
  let last = ''
  for (let i = 0; i < tries; i++) {
    if (i > 0) await new Promise((r) => setTimeout(r, (opts.waitMs ?? 400) * i))
    const { data, error } = await query()
    if (!error) return data as T
    last = error.message ?? 'unknown error'
  }
  throw new Error(`Could not read ${what}: ${last}`)
}

/**
 * Every row, a page at a time.
 *
 * The query must end in an order that is unique, normally `.order('id')`.
 * Without one the database may repeat a row on two pages and skip another.
 */
export async function readAllRows<T>(
  what: string,
  page: (from: number, to: number) => PromiseLike<Reply>,
  opts?: { tries?: number; waitMs?: number }
): Promise<T[]> {
  const out: T[] = []
  for (let from = 0; ; from += PAGE) {
    const rows = (await readOrThrow<T[] | null>(what, () => page(from, from + PAGE - 1), opts)) ?? []
    out.push(...rows)
    if (rows.length < PAGE) return out
  }
}

/**
 * Load several parts of one screen, keeping the ones that arrive.
 *
 * `missing` names what did not, so the screen can say so instead of drawing
 * an empty list that reads as good news.
 */
export function partialLoad() {
  const missing: string[] = []
  return {
    missing,
    part<T>(label: string, load: Promise<T>, fallback: T): Promise<T> {
      return load.catch((err) => {
        console.error(`[load] ${label}:`, err)
        missing.push(label)
        return fallback
      })
    },
  }
}
