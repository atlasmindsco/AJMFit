/**
 * What counts as a personal record.
 *
 * The app recognised exactly one kind: a heavier top-set weight than the
 * stored record. Three things follow from that, all wrong.
 *
 * 70x12 after 70x10 is unmistakable progress and registered as nothing. An
 * 80x8 after an 85x3 is stronger on any formula and was read as a regression.
 * And because the check fell through to "weight > 0" when no record existed,
 * the first time a client ever did an exercise, every set they logged came up
 * gold — the meaningless-record case, live in production until Phase 1.
 *
 * So: four kinds, each with its own bar, and nothing celebrates a baseline.
 *
 * And a fifth, added in phase 5: a HOLD, measured in seconds. See judgeHold.
 */
import { formatHold } from '@/lib/holds'
import type { Measure } from '@/lib/record-measures'

export type RecordKind = 'weight' | 'reps' | 'e1rm' | 'hold'

export interface Lift {
  weight: number
  reps: number
}

export interface PersonalBest {
  /** Heaviest weight ever lifted on this movement, at any rep count. */
  weight: number
  /** Reps achieved at that weight. */
  reps: number
}

export interface RecordHit {
  kind: RecordKind
  /** One line for the client, in their words not the engine's. */
  text: string
  /** True for the kinds worth interrupting a workout over. */
  celebrate: boolean
  /** The new figure, for storing. */
  value: number
  /** What it beat. */
  previous: number
}

/**
 * Epley. One formula, applied everywhere, so comparisons stay consistent.
 *
 * Deliberately not used above about 12 reps: every 1RM estimate drifts badly
 * into high-rep sets, and a 20-rep back-off set should not be allowed to
 * announce a strength record.
 */
export function estimate1RM(weight: number, reps: number): number | null {
  if (!Number.isFinite(weight) || !Number.isFinite(reps)) return null
  if (weight <= 0 || reps <= 0 || reps > 12) return null
  return Math.round(weight * (1 + reps / 30) * 10) / 10
}

const round = (n: number) => Math.round(n * 10) / 10

/**
 * Above this, a rep count is a typo rather than a set.
 *
 * Production holds a Barbell Bench Press logged at "125 lb x 125 reps" — the
 * weight typed into both boxes — and a Light Cardio entry at 65, which is
 * minutes in the rep field. Celebrating those as records teaches clients the
 * records mean nothing. Forty-rep calf raises and glute bridges are real and
 * stay under the line.
 */
const MAX_CREDIBLE_REPS = 50

/**
 * Above this, a weight is a typo rather than a lift. A deliberately absurd
 * backstop: nothing a human does in this app approaches it.
 */
const MAX_CREDIBLE_WEIGHT = 2000

/**
 * A new best this many times the old one, AND this many pounds above it, is a
 * slipped digit rather than progress.
 *
 * MEASURED IN PRODUCTION, 23 December 2026. exercise_prs held a Barbell Bench
 * Press at 1006 lb x 6 -- the heaviest record in the whole app, above a 400 lb
 * leg press, and above the raw world record. Somebody typed an extra digit
 * into 100 or 106. It was accepted as a record, which means that client can
 * never beat their own bench again and the gold PR styling is celebrating a
 * typo.
 *
 * WHY TWO CONDITIONS AND NOT ONE. A ratio alone punishes beginners: a first
 * logged bench of 45 lb (the empty bar) followed by 135 is a tripling, and
 * completely real. A slipped digit is different in kind -- it adds HUNDREDS.
 * So a jump must be both disproportionate and enormous before we disbelieve
 * it. 45 -> 135 is 3x but only +90, and is allowed. 225 -> 1006 is 4.5x and
 * +781, and is not.
 *
 * WHAT THIS DELIBERATELY DOES NOT DO. It does not block the set from being
 * saved. The set is the client's training record and losing it is worse than
 * a wrong PR; only the RECORD is withheld. Nothing here deletes or edits the
 * bad row already in production -- that is somebody's training history and
 * Anthony's call, not a migration I run quietly.
 */
const TYPO_JUMP_RATIO = 2.5
const TYPO_JUMP_MIN_GAIN = 200

/**
 * Why this lift cannot be believed as a record, or null if it can.
 *
 * Returns a reason rather than a boolean so the caller can log something
 * useful instead of a silent no.
 */
export function implausibleLift(weight: number, bestWeight: number | null): string | null {
  if (!Number.isFinite(weight)) return 'weight is not a number'
  if (weight > MAX_CREDIBLE_WEIGHT) {
    return `${weight} lb is beyond any human lift`
  }
  if (
    bestWeight != null &&
    Number.isFinite(bestWeight) &&
    bestWeight > 0 &&
    weight > bestWeight * TYPO_JUMP_RATIO &&
    weight - bestWeight > TYPO_JUMP_MIN_GAIN
  ) {
    return `${weight} lb is ${(weight / bestWeight).toFixed(1)}x the previous best of ${bestWeight} lb`
  }
  return null
}

/**
 * Judge one completed set against what the client has done before.
 *
 * `best` is null the first time they meet a movement — that is a baseline,
 * never a record, which is the same reasoning already applied to first-session
 * progression targets.
 *
 * Returns at most one hit, the most meaningful: a heavier weight outranks more
 * reps, which outranks an estimate.
 */
export function judgeSet(set: Lift, best: PersonalBest | null): RecordHit | null {
  const { weight, reps } = set
  if (!Number.isFinite(weight) || !Number.isFinite(reps) || reps <= 0) return null
  if (reps > MAX_CREDIBLE_REPS) return null
  // A bodyweight movement logged at 0 has nothing to compare.
  if (weight <= 0) return null
  if (!best) return null
  // A slipped digit is not a record. See implausibleLift.
  if (implausibleLift(weight, best.weight)) return null

  if (weight > best.weight) {
    return {
      kind: 'weight',
      celebrate: true,
      value: weight,
      previous: best.weight,
      text: `${weight} lb × ${reps} — heaviest you've lifted on this, up from ${best.weight}.`,
    }
  }

  // Same weight, more reps. Real progress, and the old model ignored it.
  if (weight === best.weight && reps > best.reps) {
    return {
      kind: 'reps',
      celebrate: true,
      value: reps,
      previous: best.reps,
      // Deliberately not "N more reps than your best": where the previous best
      // was a single, that reads as "14 more reps", which is true, strange,
      // and draws attention to the thin baseline rather than the achievement.
      text: `${weight} lb × ${reps} — most reps you've done at this weight.`,
    }
  }

  // Lighter bar, more reps, more work. Shown at the end of the session rather
  // than mid-set: it is a real result but not one worth a banner over.
  const now = estimate1RM(weight, reps)
  const then = estimate1RM(best.weight, best.reps)
  if (now != null && then != null && now > then) {
    return {
      kind: 'e1rm',
      celebrate: false,
      value: now,
      previous: then,
      text: `${weight} lb × ${reps} — your strongest set yet on this, working out to about ${round(now)} lb for one.`,
    }
  }

  return null
}

/* -------------------------------------------------------------------------- */

/**
 * Above this, a hold is a forgotten timer rather than a plank.
 *
 * Thirty minutes. The longest hold anyone here has logged is sixty seconds,
 * so this only catches a client who started the clock and walked away.
 */
const MAX_CREDIBLE_HOLD_SECONDS = 1800

/** Below this, a hold is a mis-tap. */
const MIN_CREDIBLE_HOLD_SECONDS = 3

/**
 * A record on something you hold.
 *
 * Production holds three Plank records, written as weight x reps: "130 lb x
 * 20", "45 x 60" and "1 x 60". The weight is noise -- a client typed
 * something into the box so the set would save -- and the rep count is
 * SECONDS. The logger already knew, and stopped SHOWING a record banner for
 * a held exercise; it went on writing the row anyway, which is how a 130 lb
 * plank was recorded on 22 December. Suppressing the celebration was never
 * the fix. A hold has a record: the longest one.
 *
 * Compared on seconds alone. There is no weight to beat and no 1RM to
 * estimate, and a heavier body held for the same time is not a stronger hold
 * that this app could prove.
 */
export function judgeHold(seconds: number, bestSeconds: number | null): RecordHit | null {
  if (!Number.isFinite(seconds)) return null
  if (seconds < MIN_CREDIBLE_HOLD_SECONDS || seconds > MAX_CREDIBLE_HOLD_SECONDS) return null
  // Nothing celebrates a baseline -- the same rule the weight records follow.
  if (bestSeconds == null || !Number.isFinite(bestSeconds) || bestSeconds <= 0) return null
  if (seconds <= bestSeconds) return null
  return {
    kind: 'hold',
    celebrate: true,
    value: seconds,
    previous: bestSeconds,
    text: `${formatHold(seconds)} — your longest hold, up from ${formatHold(bestSeconds)}.`,
  }
}

/** Is this duration one a person actually held? */
export function implausibleHold(seconds: number): string | null {
  if (!Number.isFinite(seconds)) return 'duration is not a number'
  if (seconds > MAX_CREDIBLE_HOLD_SECONDS) return `${seconds}s is a timer left running`
  if (seconds < MIN_CREDIBLE_HOLD_SECONDS) return `${seconds}s is a mis-tap`
  return null
}

/**
 * How a stored record reads, given what the movement is measured in.
 *
 * The row is the same shape for all three -- weight and reps -- so this is
 * the only place that decides what those two numbers MEAN. A held movement
 * never shows its weight, because the weight is noise. A movement done with
 * your own body shows reps first and the logged weight plainly, without
 * calling it bodyweight: nobody can tell from the row whether 170 was the
 * client or a dip belt.
 */
export function formatRecord(
  row: { exercise_name: string; weight: number; reps: number },
  measure: Measure,
): { headline: string; detail: string | null } {
  const weight = Number(row.weight)
  const reps = Number(row.reps)
  if (measure === 'hold') {
    return { headline: formatHold(reps), detail: null }
  }
  if (measure === 'bodyweight') {
    return {
      headline: `${reps} ${reps === 1 ? 'rep' : 'reps'}`,
      detail: weight > 0 ? `${weight} lb logged` : null,
    }
  }
  const e1rm = estimate1RM(weight, reps)
  return {
    headline: `${weight} lb × ${reps}`,
    detail: e1rm == null ? null : `${e1rm} lb estimated max`,
  }
}

export interface TimedEffort {
  durationSeconds: number
  /** Null when the client only logged time. */
  distanceMi: number | null
}

/**
 * A record for running and rowing, which cannot be judged on time alone.
 *
 * A longer session is not a better one — the programs here prescribe fixed 10
 * and 20 minute slots, so "longest ever" would reward nothing but having more
 * time that day. What improves is ground covered and the pace it was covered
 * at, and neither is computable from a duration by itself. So: no distance, no
 * record. That is why the duration field now has a distance beside it.
 */
export function judgeTimed(effort: TimedEffort, best: TimedEffort | null): RecordHit | null {
  const { durationSeconds, distanceMi } = effort
  if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) return null
  if (distanceMi == null || !Number.isFinite(distanceMi) || distanceMi <= 0) return null
  if (!best || best.distanceMi == null || best.distanceMi <= 0) return null

  const paceNow = durationSeconds / distanceMi
  const paceBefore = best.durationSeconds / best.distanceMi
  const fmt = (secPerMi: number) => {
    const m = Math.floor(secPerMi / 60)
    const s = Math.round(secPerMi % 60)
    return `${m}:${String(s).padStart(2, '0')}`
  }

  // Faster over a distance at least as long. Beating a 5-mile pace over half a
  // mile is not the same achievement, so the distance has to hold up.
  if (paceNow < paceBefore && distanceMi >= best.distanceMi * 0.9) {
    return {
      kind: 'e1rm',
      celebrate: true,
      value: round(paceNow),
      previous: round(paceBefore),
      text: `${round(distanceMi)} miles at ${fmt(paceNow)} per mile — your quickest yet, down from ${fmt(paceBefore)}.`,
    }
  }

  // Further than ever, regardless of pace.
  if (distanceMi > best.distanceMi) {
    return {
      kind: 'reps',
      celebrate: true,
      value: round(distanceMi),
      previous: round(best.distanceMi),
      text: `${round(distanceMi)} miles — furthest you've gone, up from ${round(best.distanceMi)}.`,
    }
  }

  return null
}

/**
 * The best single record from a whole session, per exercise.
 *
 * Used by the completion screen, which should say "you set a record" once,
 * naming the best one, rather than listing every set that beat something.
 */
export function sessionRecords(
  sets: Array<{ exerciseName: string } & Lift>,
  bests: Record<string, PersonalBest | null>
): Array<{ exerciseName: string } & RecordHit> {
  const out: Array<{ exerciseName: string } & RecordHit> = []
  /* A hold ranks with the heaviest lift: it is the only record a held
     movement can set, so there is never a second kind to outrank it. */
  const rank: Record<RecordKind, number> = { weight: 3, hold: 3, reps: 2, e1rm: 1 }

  for (const set of sets) {
    const hit = judgeSet(set, bests[set.exerciseName] ?? null)
    if (!hit) continue
    const existing = out.findIndex((r) => r.exerciseName === set.exerciseName)
    if (existing === -1) {
      out.push({ exerciseName: set.exerciseName, ...hit })
    } else if (rank[hit.kind] > rank[out[existing].kind] || hit.value > out[existing].value) {
      out[existing] = { exerciseName: set.exerciseName, ...hit }
    }
  }
  return out
}
