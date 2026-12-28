/**
 * One past session, in full: every exercise, every set.
 *
 * Anthony, 27 December 2026: a client looking back "can't see exactly what
 * workout they did" -- the History list says "Full Body C, 18 sets, 87 min"
 * and stops there. His example is somebody who trained on Tuesday, meant to
 * post about it, and by Thursday has nothing to post FROM.
 *
 * WHAT THE DATA ALREADY HELD. Nothing here needed a migration. workout_sets
 * has carried exercise_name, set_number, weight, reps, rir, is_intensity_set
 * and original_exercise_name for 2,589 sets across 157 sessions. Every bit of
 * this screen was already on disk and had simply never been shown.
 *
 * THE COUNTING TRAP, which is the reason this file exists rather than a
 * fifteen-line query. Of those 2,589 rows, 220 have a weight, are ticked
 * completed, and have NO REPS. Somebody typed 85 lb, did the set, and never
 * filled the rep box. They are real work. But:
 *
 *   - sessionTotals ignores them, correctly: with no rep count there is no
 *     volume to add and no reps to add.
 *   - fetchWorkoutHistory counted them, so the list said 18.
 *
 * In 48 of 157 sessions those two disagree, once by ten sets. Build the
 * detail naively and a client taps "18 sets" and is shown 8, which reads as
 * a bug and quietly poisons every other number on the screen.
 *
 * So this module draws the line once, here, and both the list and the sheet
 * use it: A SET IS WHAT THE CLIENT TICKED. Reps decide whether it can be
 * added up, not whether it happened. A set with no reps is listed, labelled,
 * and left out of the totals -- which the sheet says out loud rather than
 * leaving a client to find a subtraction that does not work.
 */

/** A row as workout_sets stores it. Strings, because numeric() arrives as one. */
export interface RawSetRow {
  exercise_name: string
  original_exercise_name?: string | null
  set_number: number | string
  weight: number | string | null
  reps: number | string | null
  rir?: number | string | null
  is_intensity_set?: boolean | null
  completed: boolean
  logged_at: string
}

export interface DetailSet {
  setNumber: number
  /** Pounds. Null means bodyweight, or that no load was typed. */
  weight: number | null
  /** Null means the client ticked the set and never typed a rep count. */
  reps: number | null
  rir: number | null
  isIntensitySet: boolean
  /** False when the reps are missing: it happened, it cannot be added up. */
  countsTowardTotals: boolean
}

export interface DetailExercise {
  name: string
  /** Set when the client trained something other than what the program named. */
  swappedFrom: string | null
  sets: DetailSet[]
}

const num = (v: number | string | null | undefined): number | null => {
  if (v === null || v === undefined || v === '') return null
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}

/**
 * Group raw rows into exercises, in the order they were performed.
 *
 * Order is by the first logged_at of each exercise, not alphabetical and not
 * by set_number: a client reading back their session is reliving it, and the
 * order they did it in is the order it makes sense in. Sets within an
 * exercise go by set_number, because that is the client's own numbering --
 * logged_at would reorder a set that was corrected after the fact.
 *
 * Only ticked sets appear. An untouched row is the program talking, not the
 * client, and the whole point of this screen is what the client did.
 */
export function groupSets(rows: RawSetRow[]): DetailExercise[] {
  const order: string[] = []
  const byName = new Map<string, DetailExercise>()
  const firstSeen = new Map<string, number>()

  for (const r of rows) {
    if (!r.completed) continue
    const name = String(r.exercise_name ?? '').trim()
    if (!name) continue

    if (!byName.has(name)) {
      const from = (r.original_exercise_name ?? '').trim()
      byName.set(name, {
        name,
        swappedFrom: from && from !== name ? from : null,
        sets: [],
      })
      order.push(name)
      firstSeen.set(name, Date.parse(r.logged_at) || 0)
    }

    const reps = num(r.reps)
    const weight = num(r.weight)
    byName.get(name)!.sets.push({
      setNumber: num(r.set_number) ?? 0,
      weight: weight !== null && weight > 0 ? weight : null,
      reps: reps !== null && reps > 0 ? reps : null,
      rir: num(r.rir),
      isIntensitySet: r.is_intensity_set === true,
      countsTowardTotals: reps !== null && reps > 0,
    })
  }

  order.sort((a, b) => (firstSeen.get(a) ?? 0) - (firstSeen.get(b) ?? 0))
  const out = order.map((n) => byName.get(n)!)
  for (const ex of out) ex.sets.sort((a, b) => a.setNumber - b.setNumber)
  return out.filter((ex) => ex.sets.length > 0)
}

/**
 * How one set reads on the screen.
 *
 * Three idioms, because each is how that kind of work is actually written
 * down. "135 lb × 8" is a loaded set. "× 12" is bodyweight -- writing it as
 * "0 lb × 12" would be arithmetic rather than English. And a set with no reps
 * says so in words, because a dash or a zero would read as "no reps done"
 * when what happened is "nobody wrote it down".
 */
export function setLine(s: DetailSet): string {
  if (s.reps === null) {
    return s.weight !== null ? `${s.weight} lb · reps not recorded` : 'reps not recorded'
  }
  return s.weight !== null ? `${s.weight} lb × ${s.reps}` : `× ${s.reps}`
}

/** How many ticked sets, and how many of those can be added up. */
export function countSets(exercises: DetailExercise[]): { ticked: number; counted: number } {
  let ticked = 0
  let counted = 0
  for (const ex of exercises) {
    for (const s of ex.sets) {
      ticked++
      if (s.countsTowardTotals) counted++
    }
  }
  return { ticked, counted }
}

/**
 * The sentence that explains a gap between the two, or null when there is
 * none. Shown rather than left for a client to notice a subtraction failing.
 */
export function uncountedNote(exercises: DetailExercise[]): string | null {
  const { ticked, counted } = countSets(exercises)
  const missing = ticked - counted
  if (missing <= 0) return null
  return missing === 1
    ? 'One set has no reps recorded, so it is not in the totals above.'
    : `${missing} sets have no reps recorded, so they are not in the totals above.`
}
