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
  intensity_technique?: string | null
  is_warmup?: boolean | null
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
  /**
   * Ticked as a warm-up. It is still LISTED -- somebody looking back at a
   * session wants to see what they actually did, warm-ups included -- and
   * it is marked, and it is out of the totals.
   */
  isWarmup: boolean
  /** 'dropset' | 'restpause' | 'partial', when the row carries one. */
  technique: string | null
  /** False when there is no rep count: it happened, it cannot be added up. */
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
      isWarmup: r.is_warmup === true,
      technique: (r.intensity_technique ?? '').trim() || null,
      /* A warm-up never counts, whatever its reps say. This is the same
         field the rep-less intensity sets use, so the "not in the totals
         above" note below covers warm-ups too without a second mechanism. */
      countsTowardTotals: r.is_warmup !== true && reps !== null && reps > 0,
    })
  }

  order.sort((a, b) => (firstSeen.get(a) ?? 0) - (firstSeen.get(b) ?? 0))
  const out = order.map((n) => byName.get(n)!)
  /*
   * Working sets first, then the intensity sets, each by their own numbering.
   *
   * An intensity set's set_number RESTARTS at 1, so sorting on the number
   * alone drops a drop set in between working sets 1 and 2 -- which is the
   * opposite of what happened. All three techniques are prescribed "after
   * your last working set", so they always come last.
   */
  for (const ex of out) {
    ex.sets.sort(
      (a, b) =>
        Number(a.isIntensitySet) - Number(b.isIntensitySet) || a.setNumber - b.setNumber,
    )
  }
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
    /*
     * TWO DIFFERENT FACTS, AND THEY MUST NOT READ THE SAME.
     *
     * An intensity set has no rep count because the app never asks for one:
     * the drop-set, rest-pause and partials loggers offer Weight and Fail,
     * and all three techniques are prescribed "to failure". That row is a
     * COMPLETE record of what was asked for. Every one of the 218 rep-less
     * sets in production is one of these.
     *
     * A plain set with no reps would be a gap -- somebody ticked it and the
     * number never got written down. There are none of those today, and
     * canLogSet is what keeps it that way, but the two must not share a
     * sentence: telling a client they forgot something the app never asked
     * for is a lie about their own training.
     */
    const how = s.isIntensitySet ? 'to failure' : 'reps not recorded'
    return s.weight !== null ? `${s.weight} lb · ${how}` : how
  }
  return s.weight !== null ? `${s.weight} lb × ${s.reps}` : `× ${s.reps}`
}

/** "Drop Set", for the marker beside a set the client pushed past failure. */
export function techniqueLabel(s: DetailSet): string | null {
  if (!s.isIntensitySet) return null
  switch (s.technique) {
    case 'dropset':
      return 'Drop Set'
    case 'restpause':
      return 'Rest-Pause'
    case 'partial':
      return 'Partials'
    default:
      return 'Intensity'
  }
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
  let warmups = 0
  let toFailure = 0
  let missing = 0
  for (const ex of exercises) {
    for (const s of ex.sets) {
      if (s.countsTowardTotals) continue
      /* Checked FIRST. A warm-up usually has a perfectly good rep count --
         it is excluded because it is a warm-up, not because anything is
         missing -- so without this it would be reported as "no reps
         recorded", which is both wrong and alarming. */
      if (s.isWarmup) warmups++
      else if (s.isIntensitySet) toFailure++
      else missing++
    }
  }
  if (warmups === 0 && toFailure === 0 && missing === 0) return null

  const parts: string[] = []
  if (warmups > 0) {
    parts.push(warmups === 1 ? 'one set was a warm-up' : `${warmups} sets were warm-ups`)
  }
  if (toFailure > 0) {
    parts.push(
      toFailure === 1
        ? 'one set was taken to failure, so it has no rep count'
        : `${toFailure} sets were taken to failure, so they have no rep count`,
    )
  }
  if (missing > 0) {
    parts.push(
      missing === 1
        ? 'one set has no reps recorded'
        : `${missing} sets have no reps recorded`,
    )
  }
  /* Why the numbers above do not add up from the sets below. Saying it is
     cheaper than a client doing the subtraction and deciding the app is
     broken.
     Capitalised here rather than in the clauses: either one can come first,
     so writing "One set..." into the clause gives "2 sets were taken to
     failure, and One set has no reps recorded". */
  const sentence = parts.join(', and ')
  /* "One set was a warm-up. Those are not in the totals above." did not
     agree with itself. The tail follows the number of uncounted sets, not
     the number of clauses. */
  const tail = warmups + toFailure + missing === 1
    ? 'That one is not in the totals above.'
    : 'Those are not in the totals above.'
  return `${sentence.charAt(0).toUpperCase()}${sentence.slice(1)}. ${tail}`
}
