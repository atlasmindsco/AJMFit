/**
 * The rule for "how many sessions a week is this client meant to do",
 * with no imports, so a verifier can load it without a database or env.
 *
 * Split from lib/scheduled-training.ts for exactly that reason: that file
 * imports the Supabase client, which throws at import time without
 * credentials, and CI has none.
 */

/** Nobody trains eight days a week, and zero is not a plan. */
export const MIN_PER_WEEK = 1
export const MAX_PER_WEEK = 7

/**
 * training_days is the weekdays a coach picked for this client (0 = Sunday).
 * daysPerWeek is the program's own prescription. Where both exist they agree
 * today -- checked against production on 27 December: 3 of the 13 live
 * assignments carry training_days and all 3 match -- but training_days is
 * the more specific of the two, so it wins if they ever drift.
 *
 * Returns null, never a fallback number. Five of eighteen clients have no
 * live assignment, and a made-up denominator would tell somebody they
 * missed sessions nobody ever asked them to do.
 */
export function scheduledFrom(
  trainingDays: number[] | null | undefined,
  daysPerWeek: number | null | undefined,
): number | null {
  const fromDays = Array.isArray(trainingDays) && trainingDays.length > 0 ? trainingDays.length : null
  const n = fromDays ?? (typeof daysPerWeek === 'number' ? daysPerWeek : null)
  if (n === null || !Number.isFinite(n)) return null
  /* Out of range is treated as unknown rather than clamped. Clamping a 0 up
     to 1 would invent a session the client was never asked to do. */
  if (n < MIN_PER_WEEK || n > MAX_PER_WEEK) return null
  return Math.round(n)
}

/** A row as program_assignments returns it, with the program embedded. */
export interface AssignmentRow {
  user_id?: string
  training_days: number[] | null
  /* Supabase returns an embedded row as an object or an array depending on
     how it infers the relationship, and this one has been seen both ways. */
  programs: { days_per_week: number | null } | Array<{ days_per_week: number | null }> | null
}

export const daysPerWeekOf = (row: AssignmentRow): number | null => {
  const p = Array.isArray(row.programs) ? row.programs[0] : row.programs
  return p?.days_per_week ?? null
}

/**
 * Fold many assignment rows into one target per client.
 *
 * Pure, and here rather than in the query, so it can be RUN by a verifier
 * instead of read. The check that a client with no usable target is absent
 * from the map -- rather than present with a zero -- was the one mutation
 * a source-text check could not catch: a leaderboard reading that map would
 * have shown somebody "0 of 0".
 *
 * Rows must arrive newest first; the first one seen for a client wins.
 */
export function foldAssignments(rows: AssignmentRow[]): Map<string, number> {
  const out = new Map<string, number>()
  for (const r of rows) {
    const id = r.user_id
    if (!id || out.has(id)) continue
    const n = scheduledFrom(r.training_days, daysPerWeekOf(r))
    /* Absent, not zero. A caller that forgets the gap gets undefined, which
       reads as "no target", and not a number that looks like a real one. */
    if (n !== null) out.set(id, n)
  }
  return out
}
