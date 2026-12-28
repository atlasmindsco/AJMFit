/**
 * DAILY READINESS: turning five self-reported numbers into a suggestion.
 *
 * WHAT THIS IS NOT. It is not a measurement of recovery, and it is not
 * validated against anything. It is the average of what somebody tapped on a
 * phone thirty seconds ago. HRV, sleep staging and the rest are real
 * instruments; this is a mood check with arithmetic on it, and every string
 * it produces has to be honest about that or it becomes a number clients
 * trust more than their own judgement.
 *
 * The brief is explicit: do not present a readiness score as a medically
 * validated measurement, and explain the inputs and limitations. So
 * `explain()` is not decoration -- nothing may show a score without it.
 *
 * WHY EVERY SCALE RUNS 1 (worst) TO 5 (best), including soreness and stress
 * where plain language runs the other way: a plain average of same-signed
 * numbers is a thing anyone can check by hand. A mix of signs is a thing
 * nobody checks, and one flipped field would be invisible for months.
 *
 * PAIN IS NOT A SCALE AND IS NEVER AVERAGED. It is a flag, and it changes
 * what the app is ALLOWED to say: with pain reported there is no advice to
 * push, at any score. Averaging it would let four good answers outvote it.
 */

export const READINESS_SCALES = ['sleepQuality', 'energy', 'soreness', 'stress', 'motivation'] as const
export type ReadinessScale = (typeof READINESS_SCALES)[number]

/** Answers must be present for a score. Three of five, so the check can be */
/** part-filled and still say something, but two cannot stand for five. */
export const MIN_ANSWERS_FOR_SCORE = 3

/** Below this many hours, sleep is worth mentioning on its own. */
export const SHORT_SLEEP_HOURS = 6

export interface ReadinessInput {
  sleepHours: number | null
  sleepQuality: number | null
  energy: number | null
  soreness: number | null
  stress: number | null
  motivation: number | null
  pain: boolean | null
}

/**
 * Did the person actually answer anything?
 *
 * FOUND 28 DECEMBER 2026, IN THE DATA. Three daily_logs rows carried a
 * readiness_at timestamp -- the app's own record that the check was answered
 * -- with every single scale null. The save button was disabled only while
 * saving, so tapping it on an untouched form recorded an answer that did not
 * exist, and saveReadiness stamped the time unconditionally.
 *
 * That is the email-ledger mistake again: a record that argues against
 * looking. Anything reading readiness_at as "they told us how they feel" was
 * reading three days on which nothing was said.
 *
 * `pain: false` IS an answer -- somebody said no. Only null is silence.
 */
export function hasAnyAnswer(input: ReadinessInput): boolean {
  for (const s of READINESS_SCALES) {
    /* THE SAME RANGE THE SCORER USES, deliberately. Counting a value that
       scaleValue() will throw away would let a row be stamped "answered"
       and still be unscoreable, which is the bug this function exists to
       stop -- just arriving by a different door. */
    if (scaleValue(input, s) !== null) return true
  }
  /* Not a 1-5 scale. Any positive figure is somebody reporting their night;
     zero or negative is not a night anyone had. */
  if (typeof input.sleepHours === 'number' && Number.isFinite(input.sleepHours) && input.sleepHours > 0) {
    return true
  }
  if (typeof input.pain === 'boolean') return true
  return false
}

export type ReadinessBand = 'low' | 'normal' | 'high'

export type ReadinessVerdict =
  /** Nothing was answered. Not a low score -- an absent one. */
  | { kind: 'unanswered' }
  /** Something was answered, but too little to average. */
  | { kind: 'thin'; answered: number; needed: number }
  | {
      kind: 'scored'
      /** Mean of the answered scales, 1-5, one decimal. */
      score: number
      band: ReadinessBand
      answered: number
      /** Which scales fed the score, for explain(). */
      used: ReadinessScale[]
      /** True when pain was reported. Suppresses any advice to push. */
      pain: boolean
      shortSleep: boolean
    }

const scaleValue = (input: ReadinessInput, s: ReadinessScale): number | null => {
  const v = input[s]
  if (typeof v !== 'number' || !Number.isFinite(v)) return null
  /* Out of range means something wrote a value the check constraint should
     have refused. Treat it as missing rather than letting it move an
     average -- a silent 50 would read as a perfect week. */
  if (v < 1 || v > 5) return null
  return v
}

export function scoreReadiness(input: ReadinessInput): ReadinessVerdict {
  const used: ReadinessScale[] = []
  let total = 0
  for (const s of READINESS_SCALES) {
    const v = scaleValue(input, s)
    if (v === null) continue
    used.push(s)
    total += v
  }
  const pain = input.pain === true

  if (used.length === 0) {
    /* Pain on its own, with no scales, is still worth acting on -- but it is
       not a score, and calling it one would invent four answers. */
    return pain
      ? { kind: 'scored', score: 0, band: 'low', answered: 0, used: [], pain: true, shortSleep: false }
      : { kind: 'unanswered' }
  }
  if (used.length < MIN_ANSWERS_FOR_SCORE && !pain) {
    return { kind: 'thin', answered: used.length, needed: MIN_ANSWERS_FOR_SCORE }
  }

  const score = Math.round((total / used.length) * 10) / 10
  const band: ReadinessBand = score >= 4 ? 'high' : score >= 2.5 ? 'normal' : 'low'
  const shortSleep =
    typeof input.sleepHours === 'number' &&
    Number.isFinite(input.sleepHours) &&
    input.sleepHours > 0 &&
    input.sleepHours < SHORT_SLEEP_HOURS

  return { kind: 'scored', score, band, answered: used.length, used, pain, shortSleep }
}

const SCALE_WORDS: Record<ReadinessScale, string> = {
  sleepQuality: 'sleep quality',
  energy: 'energy',
  soreness: 'soreness',
  stress: 'stress',
  motivation: 'motivation',
}

/**
 * The limitations sentence. Required wherever a score is shown.
 *
 * It names the inputs, says the number is an average of self-reported
 * answers, and says what it is not. Short enough to be read.
 */
export function explainReadiness(v: ReadinessVerdict): string {
  if (v.kind !== 'scored' || v.used.length === 0) {
    return 'This is a quick self-check, not a measurement of recovery.'
  }
  const names = v.used.map((s) => SCALE_WORDS[s])
  const list =
    names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`
  return `An average of what you reported for ${list}. It is a self-check, not a measurement of recovery, and it has not been validated against anything.`
}

/**
 * A suggestion, never a change.
 *
 * The brief forbids changing somebody's program without confirmation or coach
 * authorization, so this returns words. Nothing here writes a set, a weight
 * or a plan.
 */
export function suggestTraining(v: ReadinessVerdict): string | null {
  if (v.kind === 'unanswered') return null
  if (v.kind === 'thin') return null

  /* PAIN FIRST, AND IT WINS. Checked before the band so that a high score
     can never produce "a good day to push" alongside reported pain. */
  if (v.pain) {
    return 'You reported pain or discomfort. Training through pain is not something this app should talk you into \u2014 tell Anthony on the Coach tab before today\u2019s session, and stop if anything hurts.'
  }

  if (v.band === 'low') {
    return v.shortSleep
      ? 'Everything you reported is on the low side, and you slept under six hours. Today is a reasonable day to keep the weight where it was and finish every set, rather than chase a number.'
      : 'Everything you reported is on the low side. Today is a reasonable day to keep the weight where it was and finish every set, rather than chase a number.'
  }
  if (v.band === 'high') {
    return v.shortSleep
      ? 'You are feeling good, though you slept under six hours. If the first working set moves well, this is a fair day to add a little.'
      : 'You are feeling good. If the first working set moves well, this is a fair day to add a little.'
  }
  return 'Nothing stands out either way. Train as planned and let the first working set tell you the rest.'
}

/** Short label for the card. Never the word "recovery", which it is not. */
export function readinessLabel(v: ReadinessVerdict): string {
  if (v.kind === 'unanswered') return 'Not answered'
  if (v.kind === 'thin') return 'Partly answered'
  if (v.pain && v.answered === 0) return 'Pain reported'
  return v.band === 'high' ? 'Feeling good' : v.band === 'low' ? 'Running low' : 'About average'
}
