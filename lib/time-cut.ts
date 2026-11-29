/**
 * "I've only got twenty minutes."
 *
 * The most common reason a session does not happen is not motivation, it is
 * that the hour it needs is not there — and the choice on offer today is the
 * whole workout or nothing. People pick nothing. This turns that into a
 * shorter session that still trains the thing the day was for.
 *
 * TWO RULES, AND THE SECOND IS THE ONE THAT MATTERS.
 *
 * Cut from the BACK. A program day is already written in priority order: the
 * heavy compound the day is named after comes first and the accessories trail
 * it. Dropping from the end removes the least important work by construction,
 * and the first exercise is never dropped at all — a Squat day without squats
 * is a different day, not a shorter one.
 *
 * Take SETS before EXERCISES. Three exercises at two sets trains more of the
 * day's purpose than one exercise at six, because the movement patterns
 * survive. So everything after the first lift is trimmed toward a floor
 * before anything is removed, and an exercise is only dropped once it would
 * fall below that floor.
 *
 * WHAT IT WILL NOT DO. It never silently changes the weight, the rep target
 * or the order, and it never drops the first exercise. The client is told
 * exactly what was removed — a session that quietly becomes easier is how
 * somebody loses trust in the number at the end of it.
 *
 * Pure, so the rules can be checked rather than inferred from a screen.
 */

/** The least an exercise can be cut to and still be worth doing. */
const MIN_SETS = 2

/**
 * Seconds a set takes, when we have nothing better than an average.
 *
 * MEASURED, AND THE MEASUREMENT IS BIASED. Across 57 finished sessions of at
 * least four sets and under a hundred minutes, the median was 338 seconds a
 * set and the lower quartile 238. Both are higher than the time anybody
 * spends training, because the timer in this app runs through the conversation
 * by the rack and the walk to the car, and because a session left open is
 * capped rather than discarded. Taking the median would quietly tell a client
 * that four sets fill twenty minutes.
 *
 * So the fallback is the lower quartile, and the real answer is `paceFor`,
 * which uses the client's own sessions. Somebody who genuinely takes six
 * minutes a set should be offered fewer, not hurried.
 */
export const FALLBACK_SECONDS_PER_SET = 238

/** The fewest sessions worth trusting a personal pace from. */
const PACE_MIN_SESSIONS = 3

export interface PastSession {
  /** As recorded on the workout row. */
  durationSeconds: number | null
  /** Sets actually logged in it. */
  sets: number
}

/**
 * How long a set takes THIS client, from their own history.
 *
 * The median of their own sessions, not the mean: one workout left running
 * overnight would drag a mean past anything useful, and that happens in this
 * product often enough to have its own sweep. Sessions that are implausible
 * on their face — no duration, under five minutes, over a hundred, fewer than
 * four sets — are left out rather than cleaned, because a guess about what
 * somebody meant is worse than the roster average.
 */
export function paceFor(history: PastSession[]): number {
  const per = history
    .filter((h) => h.durationSeconds != null && h.sets >= 4)
    .filter((h) => h.durationSeconds! > 300 && h.durationSeconds! <= 100 * 60)
    .map((h) => h.durationSeconds! / h.sets)
    .sort((a, b) => a - b)
  if (per.length < PACE_MIN_SESSIONS) return FALLBACK_SECONDS_PER_SET
  return Math.round(per[Math.floor(per.length / 2)])
}

export interface CutExercise {
  name: string
  /** Sets as the program prescribes them. */
  sets: number
}

export interface CutResult {
  /** What to do, in the original order. Sets may be lower than prescribed. */
  keep: Array<{ name: string; sets: number; trimmed: boolean }>
  /** Exercises removed entirely, in the order they were dropped. */
  dropped: string[]
  /** Sets in the result, and what was prescribed. */
  sets: number
  plannedSets: number
  /** Roughly how long the kept work takes, in whole minutes. */
  minutes: number
  /**
   * True when even the smallest honest session does not fit the time. The
   * caller should offer it anyway and say so — somebody with ten minutes is
   * better served by one heavy exercise that overruns than by being told no.
   */
  overruns: boolean
}

/**
 * Trim a day to the time available.
 *
 * `secondsPerSet` comes from paceFor. Minutes is what the client said they
 * have, taken at face value.
 */
export function timeCut(exercises: CutExercise[], minutes: number, secondsPerSet: number): CutResult {
  const planned = exercises.filter((e) => e.name.trim().length > 0 && e.sets > 0)
  const plannedSets = planned.reduce((n, e) => n + e.sets, 0)
  const budget = Math.max(0, Math.floor(minutes)) * 60
  const rate = secondsPerSet > 0 ? secondsPerSet : FALLBACK_SECONDS_PER_SET
  const afford = Math.max(1, Math.floor(budget / rate))

  if (planned.length === 0) {
    return { keep: [], dropped: [], sets: 0, plannedSets: 0, minutes: 0, overruns: false }
  }

  /* Already fits: hand it back untouched rather than inventing a cut. */
  if (plannedSets <= afford) {
    return {
      keep: planned.map((e) => ({ name: e.name, sets: e.sets, trimmed: false })),
      dropped: [],
      sets: plannedSets,
      plannedSets,
      minutes: Math.round((plannedSets * rate) / 60),
      overruns: false,
    }
  }

  const sets = planned.map((e) => e.sets)
  const dropped: string[] = []

  /* 1. Trim toward the floor from the back, leaving the first lift alone
        until everything else has already given up what it can. */
  for (let i = sets.length - 1; i >= 1; i--) {
    while (sets[i] > MIN_SETS && sets.reduce((a, b) => a + b, 0) > afford) sets[i]--
    if (sets.reduce((a, b) => a + b, 0) <= afford) break
  }

  /* 2. Still over: drop whole exercises from the back. The first survives
        whatever happens — see the note at the top. */
  let last = sets.length - 1
  while (last >= 1 && sets.reduce((a, b) => a + b, 0) > afford) {
    dropped.push(planned[last].name)
    sets[last] = 0
    last--
  }

  /* 3. The first lift alone is still too much. It is kept anyway and the
        caller is told, because one heavy exercise that overruns beats being
        turned away. */
  let overruns = false
  if (sets.reduce((a, b) => a + b, 0) > afford) {
    const only = Math.max(1, afford)
    if (sets[0] > only) sets[0] = only
    overruns = sets[0] * rate > budget
  }

  const keep = planned
    .map((e, i) => ({ name: e.name, sets: sets[i], trimmed: sets[i] < e.sets }))
    .filter((e) => e.sets > 0)
  const total = keep.reduce((n, e) => n + e.sets, 0)

  return {
    keep,
    dropped,
    sets: total,
    plannedSets,
    minutes: Math.round((total * rate) / 60),
    overruns,
  }
}

/**
 * What the client is told, in one line.
 *
 * Never an apology and never a congratulation. It states what the session is
 * now, because the one thing that must not happen is somebody finishing a
 * trimmed workout without having understood that it was trimmed.
 */
export function cutHeadline(result: CutResult): string {
  if (result.keep.length === 0) return 'Nothing to train'
  if (result.dropped.length === 0 && result.sets === result.plannedSets) {
    return 'The full session fits'
  }
  const ex = result.keep.length === 1 ? '1 exercise' : `${result.keep.length} exercises`
  const st = result.sets === 1 ? '1 set' : `${result.sets} sets`
  return `${ex}, ${st} — about ${result.minutes} min`
}
