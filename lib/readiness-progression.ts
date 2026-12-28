/**
 * The one place readiness is allowed to touch a training recommendation.
 *
 * WHY THIS FILE EXISTS. The brief for the coaching engine lists "Recovery" as
 * an input the recommendation engine must account for. It was not one. The
 * readiness check has existed since 20 December: it asks how you slept, your
 * energy, soreness, stress, motivation and whether anything hurts, and it
 * writes a considered sentence onto the Today screen. lib/progression.ts --
 * the file that decides whether a lift goes up today -- contained no mention
 * of readiness, soreness, sleep or pain. A client could report pain and a bad
 * night and the exercise card would still say "go up to 185 lbs".
 *
 * THE RULE IS DELIBERATELY ONE-DIRECTIONAL. Readiness may hold an increase
 * back. It may never cause one, and it may never make a session harder.
 *
 * A high score does NOT add load beyond what the progression rule already
 * earned. That asymmetry is the safety property of this file, and it is the
 * thing worth protecting: an app that adds weight because somebody ticked
 * "feeling good" has started coaching off a mood. Holding back when the
 * signal is poor costs one session; pushing on a bad one is how people get
 * hurt, and the brief says not to talk anyone into training through pain.
 *
 * Absence is not a bad signal either. Unanswered and part-answered checks
 * hold nothing back -- 17 of 18 clients have never filled one in, and the
 * engine must behave for them exactly as it did before this file existed.
 */
import type { ReadinessVerdict } from '@/lib/readiness'

export interface IncreaseHold {
  /**
   * Said to the client, in place of "go up to X". Explains the hold, because
   * the brief asks that every recommendation explain why it was made -- and
   * because advice that withholds something without saying why reads as the
   * app being broken.
   */
  why: string
}

/**
 * Whether today's readiness answers should hold back a load increase that the
 * progression rule has otherwise earned.
 *
 * Returns null for every case that should change nothing, which is most of
 * them.
 */
export function holdIncreaseFor(v: ReadinessVerdict | null | undefined): IncreaseHold | null {
  if (!v) return null
  /* Nothing to go on. Not a low score -- an absent one. */
  if (v.kind === 'unanswered') return null
  /* Too little to average. lib/readiness.ts already refuses to score it, and
     a number it will not compute is not a number this should act on. */
  if (v.kind === 'thin') return null

  /* PAIN FIRST, AND IT WINS, exactly as suggestTraining does it. Checked
     before the band so a high score can never clear a hold that pain placed.
     Someone can sleep well, feel strong and still have a shoulder that hurts. */
  if (v.pain) {
    return {
      why: 'you told us something hurts today, so this is not the day to put more weight on it',
    }
  }

  if (v.band === 'low') {
    return v.shortSleep
      ? { why: 'you slept under six hours and everything you reported is on the low side' }
      : { why: 'everything you reported this morning is on the low side' }
  }

  /* 'normal' and 'high' both hold nothing back. 'high' in particular earns no
     extra load -- see the header. */
  return null
}
