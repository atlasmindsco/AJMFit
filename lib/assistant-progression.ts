/**
 * The progression engine's own verdicts, assembled for the assistant.
 *
 * STEP 8 OF THE COACHING BRIEF ASKS FOR SOMETHING SPECIFIC: "Separate
 * deterministic calculations and validated recommendation rules from
 * AI-generated explanations." It also asks that Kid Striker be able to explain
 * "whether progression is appropriate".
 *
 * Those two together were impossible before this file. The assistant's data
 * block carried RAW SETS -- "Bench Press 100lb x 12 on 26 Dec" -- and the
 * prompt rightly forbids the model from calculating anything. So asked "should
 * I go up on bench?", the honest answer available to it was "I cannot tell
 * you", while the app's own exercise card, two taps away, said "go up to 105".
 * The model either refused something the app knew, or guessed and broke the
 * rule.
 *
 * It now receives lib/progression.ts's ANSWER -- the verdict and the sentence
 * the client is already being shown -- as a fact like any other. The model
 * relays and explains it. It still computes nothing.
 *
 * WHY THE ENGINE AND NOT A SECOND OPINION. nextTarget is the function behind
 * the exercise card, covered by tools/verify-progression*.ts and a long
 * history of mutation testing. An answer from here and an answer on the card
 * are the same answer, because they are the same call. Two sources that agree
 * most of the time would be worse than one.
 */
import {
  nextTarget,
  type ExperienceLevel,
  type ProgressionGoal,
  type Verdict,
} from '@/lib/progression'
import type { ExerciseSession } from '@/lib/workout'

/** What the client's assigned program prescribes for one exercise. */
export interface Prescription {
  exercise: string
  /** The prescribed rep range, as written on the program, e.g. "8-12". */
  reps: string
}

export interface ProgressionVerdict {
  exercise: string
  verdict: Verdict
  /** The engine's own sentence -- the same one on the exercise card. */
  advice: string
  suggestedWeight: number | null
  suggestedReps: number | null
  /** How many past sessions the verdict was drawn from. */
  sessions: number
  /** True when the verdict needs a human rather than a congratulation. */
  attention: boolean
}

/**
 * How many exercises to report.
 *
 * The data block goes into a prompt and competes with everything else in it.
 * Six is the most recently trained handful, which is what somebody asking
 * "should I go up?" is almost always asking about. Across the live database
 * one client has 20-odd prescribed exercises; sending all of them would bury
 * the nutrition and consistency facts underneath.
 */
export const MAX_EXERCISES = 6

export interface VerdictInput {
  prescriptions: Prescription[]
  /** Sessions per exercise, newest first, keyed by lowercased exercise name. */
  sessionsByExercise: Record<string, ExerciseSession[]>
  goal: ProgressionGoal
  level: ExperienceLevel
  bodyWeightLb: number | null
  /** Today, YYYY-MM-DD, for days-since. */
  today: string
}

const daysBetween = (a: string, b: string): number | undefined => {
  const t1 = Date.parse(`${a.slice(0, 10)}T00:00:00Z`)
  const t2 = Date.parse(`${b.slice(0, 10)}T00:00:00Z`)
  if (!Number.isFinite(t1) || !Number.isFinite(t2)) return undefined
  return Math.max(0, Math.round((t1 - t2) / 86400000))
}

export function progressionVerdicts(i: VerdictInput): ProgressionVerdict[] {
  const out: ProgressionVerdict[] = []

  for (const p of i.prescriptions) {
    const key = p.exercise.trim().toLowerCase()
    const history = i.sessionsByExercise[key]
    /*
     * NO HISTORY, NO VERDICT, AND NOT A "FIRST TIME" EITHER. nextTarget
     * answers 'first_time' for an empty history, which is the right thing on
     * an exercise card about to be performed. Here it would fill the block
     * with twenty exercises the client has never touched, and push the ones
     * they actually train off the end.
     */
    if (!history || history.length === 0) continue

    const t = nextTarget(p.exercise, p.reps, {
      goal: i.goal,
      level: i.level,
      bodyWeightLb: i.bodyWeightLb,
      daysSinceLast: daysBetween(i.today, history[0].date),
      /*
       * NO readiness hold here, deliberately. The hold is about TODAY -- see
       * lib/readiness-progression.ts -- and this block is read when somebody
       * asks a question, which may be any time. Reporting "held because you
       * slept badly" against a morning that has moved on would be worse than
       * reporting the standing verdict and letting the card, which is live,
       * carry the day's adjustment.
       */
    }, history)

    /* Timed and explosive work returns null: a plank has no load to add. */
    if (!t) continue

    out.push({
      exercise: p.exercise,
      verdict: t.verdict,
      advice: t.text,
      suggestedWeight: t.suggestedWeight,
      suggestedReps: t.suggestedReps,
      sessions: history.length,
      attention: t.attention,
    })
  }

  /*
   * Most recently trained first, so the handful that survives the cap is the
   * handful they are actually working on. Ties keep their order, which is the
   * program's own.
   */
  return out
    .sort((a, b) => {
      const da = i.sessionsByExercise[a.exercise.trim().toLowerCase()]?.[0]?.date ?? ''
      const db = i.sessionsByExercise[b.exercise.trim().toLowerCase()]?.[0]?.date ?? ''
      return db.localeCompare(da)
    })
    .slice(0, MAX_EXERCISES)
}

/**
 * One line per exercise for the data block.
 *
 * The verdict is named as the APP'S conclusion, not as a fact about the
 * client's body, and the sentence is quoted rather than paraphrased so the
 * model relays the wording the client has already seen on the card.
 */
export function renderVerdicts(vs: ProgressionVerdict[]): string {
  return vs
    .map((v) => {
      const target =
        v.suggestedWeight != null
          ? `${v.suggestedWeight}lb${v.suggestedReps != null ? ` x ${v.suggestedReps}` : ''}`
          : 'no load target'
      return (
        `${v.exercise}: the app's progression engine says ${v.verdict.replace(/_/g, ' ')} ` +
        `(${target}, from ${v.sessions} recorded ${v.sessions === 1 ? 'session' : 'sessions'})` +
        `${v.attention ? ' [NEEDS COACH ANTHONY]' : ''}. ` +
        `It tells the client: "${v.advice}"`
      )
    })
    .join('\n  ')
}
