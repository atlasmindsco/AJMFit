import { daysBetween } from '@/lib/reminders'

/**
 * Telling "has never begun" apart from "has stopped".
 *
 * WHY THIS EXISTS. The daily digest's quiet list was
 * `activeIds.filter((id) => !trainedRecently.has(id))` — every active client
 * with no workout in ten days — and every row of it read "no workout in 10+
 * days". Measured on 13 Dec 2026 that list held twelve names, SIX of whom had
 * never logged a workout in their lives. One of them joined 239 days ago.
 *
 * Two things were wrong with that, and the second is worse than the first.
 *
 * The label was wrong. "No workout in 10+ days" is literally true of somebody
 * who has never trained and describes a completely different situation:
 * somebody who trained a fortnight ago has a habit that lapsed, and somebody
 * 239 days in has never had one. The coaching conversation is not the same,
 * and the one the app had been suggesting was the wrong one.
 *
 * And they were hidden. The section caps at five rows, the twelve were in
 * database order, so which five Anthony saw was effectively arbitrary — and
 * the coach dashboard shows the top THREE clients, ranked by who is waiting on
 * a reply first, which these six are not. The product knew about all six. It
 * had nowhere to say so.
 *
 * THE CLIENT-FACING SIDE IS DELIBERATELY NOT TOUCHED. lib/reminders.ts stops
 * nudging a client who never began after twelve days (START_CEILING_DAYS) and
 * argues for it with data: past that it is a conversation, not a notification,
 * and chasing somebody for 239 days is an app shouting into an empty room.
 * That reasoning holds. What did not hold is that the app handed these people
 * to the coach and then buried them, so the handoff went nowhere. This fixes
 * the handoff, not the policy.
 */

export interface QuietClient {
  userId: string
  /** YYYY-MM-DD of their last logged workout EVER, or null if there is none. */
  lastWorkoutDate: string | null
  /** ISO timestamp of signup. Null for a row old enough to have none. */
  signedUpAt: string | null
  /**
   * Has a program ever been assigned to them?
   *
   * Carried because for a client with nothing assigned, not training is not a
   * motivation problem — there is nothing on their screen to do. Three of the
   * six are in that state. It belongs on the row so the coach reads "never
   * trained · no program yet" and knows which half of it is his.
   */
  hasProgram: boolean
  /**
   * Have they ever opened the app at all?
   *
   * Added 23 December 2026. Until now a client who had signed in thirty times
   * and not trained read EXACTLY the same as one who had never got in: both
   * said "joined N days ago, never trained". They are opposite problems. The
   * first is a conversation about what is in the way. The second is a client
   * who never reached the door -- a login that never arrived, an email that
   * went nowhere -- and no amount of coaching fixes it.
   *
   * On the day this was added, five clients with active subscriptions had
   * never opened a single screen. The oldest signed up 250 days earlier.
   */
  hasOpenedApp: boolean
}

export interface NeverTrained extends QuietClient {
  /** Days since they joined. The only number that applies to them. */
  daysSinceJoining: number
}

export interface Lapsed extends QuietClient {
  /** Days since their last session. */
  daysSinceWorkout: number
}

export interface QuietSplit {
  /** Joined, never logged a workout. Longest-neglected first. */
  neverTrained: NeverTrained[]
  /** Trained at least once and then stopped. Longest-quiet first. */
  lapsed: Lapsed[]
}

/**
 * Split the quiet list, worst first within each half.
 *
 * Worst-first matters more than it looks: the digest caps a section at five
 * rows, so the order decides who Anthony actually sees. Sorted by neglect, the
 * cap hides the least urgent. In database order it hid whoever happened to be
 * last, which for a 239-day-old account is the opposite of the job.
 *
 * `today` is passed in rather than read from the clock so this can be tested.
 */
export function splitQuiet(clients: QuietClient[], today: string): QuietSplit {
  const neverTrained: NeverTrained[] = []
  const lapsed: Lapsed[] = []

  for (const c of clients) {
    if (c.lastWorkoutDate) {
      lapsed.push({ ...c, daysSinceWorkout: daysBetween(c.lastWorkoutDate, today) })
      continue
    }
    /* No signup date means no number to report. Still listed -- the fact that
       they have never trained does not depend on knowing when they arrived --
       and sorted last, because an unknown age cannot be ranked against 239
       days and guessing one would invent the very thing being reported. */
    neverTrained.push({
      ...c,
      daysSinceJoining: c.signedUpAt ? daysBetween(c.signedUpAt.slice(0, 10), today) : -1,
    })
  }

  neverTrained.sort((a, b) => b.daysSinceJoining - a.daysSinceJoining)
  lapsed.sort((a, b) => b.daysSinceWorkout - a.daysSinceWorkout)
  return { neverTrained, lapsed }
}

/**
 * How a never-trained client is described on their row.
 *
 * Says the two things the coach has to know to decide what to do, and nothing
 * else. No encouragement, no verdict on the client, and never a guess at an
 * age the database does not hold.
 */
export function neverTrainedLabel(c: NeverTrained): string {
  const age =
    c.daysSinceJoining < 0
      ? 'never trained'
      : c.daysSinceJoining === 0
        ? 'joined today, never trained'
        : `joined ${c.daysSinceJoining} ${c.daysSinceJoining === 1 ? 'day' : 'days'} ago, never trained`
  /* Never having opened the app outranks everything else on the row. If they
     have not got in, nothing assigned to them and nothing said to them can
     land, so the coach should be asking whether their login ever worked
     rather than how to motivate them. It replaces the "never trained" phrase
     instead of joining it, because never opening already says that. */
  if (!c.hasOpenedApp) {
    return c.daysSinceJoining < 0
      ? 'never opened the app'
      : `joined ${c.daysSinceJoining} ${c.daysSinceJoining === 1 ? 'day' : 'days'} ago, never opened the app`
  }
  /* The second half is about US, not them. A client with nothing assigned
     cannot train no matter how motivated they are, and the coach reading this
     should not be deciding how to motivate somebody who has nothing to open. */
  return c.hasProgram ? age : `${age} · nothing assigned yet`
}

/**
 * The phrase for the digest subject line, or null when there is nothing to say.
 *
 * Separate from the lapsed count on purpose. They used to share one number and
 * one word, and "12 gone quiet" is the sentence that let six people who had
 * never begun hide inside a list of people who had stopped.
 */
export function neverTrainedHeadline(split: QuietSplit): string | null {
  const n = split.neverTrained.length
  if (n === 0) return null
  return n === 1 ? '1 has never trained' : `${n} have never trained`
}
