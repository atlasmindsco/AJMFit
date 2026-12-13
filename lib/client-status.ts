import { weekOf, previousWeekOf, type CheckIn } from '@/lib/check-ins'

/**
 * Triage for the coach dashboard.
 *
 * The dashboard previously showed active clients, pending applications and
 * revenue — business numbers, not coaching ones. Finding out who was struggling
 * meant opening every client in turn, which does not survive a growing roster.
 *
 * Order matters: a client can be several of these at once, and the status shown
 * is the one that most needs the coach to do something.
 */
export type ClientStatus =
  | 'reported_pain'
  | 'no_program'
  | 'review_needed'
  | 'never_started'
  | 'not_started_yet'
  | 'at_risk'
  | 'needs_attention'
  | 'check_in_due'
  | 'on_track'

export const STATUS_META: Record<ClientStatus, { label: string; tone: string; dot: string }> = {
  reported_pain: { label: 'Something hurts', tone: 'text-state-danger', dot: 'bg-state-danger' },
  no_program: { label: 'Needs a program', tone: 'text-state-danger', dot: 'bg-state-danger' },
  review_needed: { label: 'Review needed', tone: 'text-brand-blue', dot: 'bg-brand-blue' },
  never_started: { label: 'Never started', tone: 'text-state-danger', dot: 'bg-state-danger' },
  /* Amber, not red: this is a nudge, not a verdict. Six of the eight people
     who ever trained here were in this state first. */
  not_started_yet: { label: 'Not started yet', tone: 'text-state-warning', dot: 'bg-state-warning' },
  at_risk: { label: 'At risk', tone: 'text-state-danger', dot: 'bg-state-danger' },
  needs_attention: { label: 'Needs attention', tone: 'text-state-warning', dot: 'bg-state-warning' },
  check_in_due: { label: 'Check-in due', tone: 'text-white/60', dot: 'bg-white/40' },
  on_track: { label: 'On track', tone: 'text-state-success', dot: 'bg-state-success' },
}

export interface StatusInput {
  /** Users on a coached tier are expected to check in; Blueprint clients are not. */
  coached: boolean
  lastWorkoutAt: string | null
  checkIns: CheckIn[]
  /**
   * Days until this client's training block ends, when one is running.
   *
   * Surfaced BEFORE the block finishes rather than after, so the next one is
   * ready on the day. A coached client who reaches their final session and
   * then waits a week for their coach to decide what is next has been handed
   * the dead end this whole feature exists to remove.
   */
  blockEndsInDays?: number | null
  /**
   * When this client signed up, so a brand-new account is not confused with
   * someone who paid and then never came back.
   */
  signedUpAt?: string | null
  /**
   * Lifts the progression engine has called stuck or declining.
   *
   * The engine works this out every time a client opens the exercise and has
   * never told the coach. It is the only signal here that catches a client who
   * turns up reliably and gets nowhere — every other number about them looks
   * fine, which is exactly why they quit without warning.
   */
  stalledLifts?: Array<{ exerciseName: string; verdict: string; lastWeight?: number }>
  /**
   * Hours this client's tier promised a reply within, from TIER_EXPERIENCE.
   * Null for Blueprint, which promises best effort.
   */
  responseHours?: number | null
  /**
   * Whether a program has ever been assigned to this client.
   *
   * Optional, and undefined means "do not judge": a caller that has not
   * loaded assignments should not have every client accused of having no
   * program. Only an explicit `false` raises the status.
   */
  hasProgram?: boolean
  /**
   * Exercises this client swapped out because something hurt, recently.
   *
   * The client already has a way to say it — swapping an exercise offers
   * "Doesn't feel right" as a reason, and a pain swap is deliberately stored
   * even when the swap itself is only for one session. `fetchPainSwaps` has
   * existed the whole time. Nothing ever called it, so the one signal in the
   * product that a client might be getting injured was collected and thrown
   * away, and the app told them to go and write a message instead.
   */
  painSwaps?: Array<{ exerciseName: string; at: string }>
}

export interface StatusResult {
  status: ClientStatus
  /** One line naming the actual trigger, so the coach knows why without digging. */
  reason: string
}

const hoursSince = (iso: string | null): number | null =>
  iso == null ? null : Math.floor((Date.now() - new Date(iso).getTime()) / 3600000)

const daysSince = (iso: string | null): number | null =>
  iso == null ? null : Math.floor((Date.now() - new Date(iso).getTime()) / 86400000)

/**
 * A new account gets this long to log its first session before it is a problem.
 *
 * Shorter than the 10-day quiet rule on purpose. Someone who has trained for
 * two months and then stopped has a motivation or life problem and the program
 * is waiting for them. Someone who has never started usually has a SETUP
 * problem — they could not find it, the program was not assigned, the first
 * session did not make sense — and every day that goes unanswered makes it
 * less likely they ever begin. The fix is also completely different, which is
 * why the two share a severity but not a status.
 */
// How long a reported pain stays on the coach's list. Long enough that a
// weekend does not bury it, short enough that it clears once addressed.
const PAIN_WINDOW_DAYS = 14

/**
 * THE WINDOW IN WHICH PEOPLE ACTUALLY BEGIN, measured rather than assumed.
 *
 * This used to be one number: three days, after which a client was labelled
 * "Never started" in red. Checked against every client who has ever trained
 * here, that label would have been wrong about most of them.
 *
 *   same day  Ramon — then 17 sessions
 *   same day  Tobias
 *     2 days  Jay
 *     9 days  Dana
 *    19 days  (test account)
 *    27 days  Hugo — then 55 sessions, the most of anyone
 *    53 days  Marcus — then 6
 *    59 days  Anthony — then 8
 *
 * Five of the eight people who ever logged a set would have been marked
 * "Never started" in danger red before they began, including the two who went
 * on to train most. A status that is wrong about the best client in the
 * product is worse than no status: it teaches the coach to ignore the colour,
 * and it is a verdict delivered during the window when a message would
 * actually have worked.
 *
 * So there are two states now. Up to thirty days somebody has NOT STARTED
 * YET, which is a prompt — six of the eight arrived inside it. Past thirty it
 * says never, which by then is a fair description.
 *
 * These are small numbers from one small roster and they should be re-read
 * when there are more. The point is not that thirty is exact; it is that
 * three was contradicted by the only evidence available.
 */
const NEVER_STARTED_GRACE_DAYS = 3
const STILL_MIGHT_START_DAYS = 30

export function clientStatus({
  coached,
  lastWorkoutAt,
  checkIns,
  blockEndsInDays,
  signedUpAt,
  stalledLifts,
  responseHours,
  hasProgram,
  painSwaps,
}: StatusInput): StatusResult {
  const sorted = [...checkIns].sort((a, b) => b.week_of.localeCompare(a.week_of))
  const thisWeek = weekOf()
  const lastWeek = previousWeekOf(thisWeek)
  const sinceWorkout = daysSince(lastWorkoutAt)

  // 0. Paid, and has nothing to train.
  //
  // Above everything, including a waiting check-in, because it is the only
  // state where the client physically cannot use what they bought. It is also
  // the one the dashboard was getting wrong rather than missing: a coached
  // client with no program has logged no workouts, so they showed as "never
  // started — joined 210 days ago, never trained", which reads as the client
  // losing interest. The actual fact was that nobody had given them a program.
  // One real client sat in that state for seven months.
  if (coached && hasProgram === false) {
    const age = daysSince(signedUpAt ?? null)
    return {
      status: 'no_program',
      reason:
        age == null
          ? 'Paid, and has no program to train'
          : age === 0
            ? 'Joined today — needs a program'
            : `Joined ${age} days ago and still has no program`,
    }
  }

  // 0.5 Something hurt.
  //
  // Above a waiting check-in because the cost of being late is different in
  // kind: a reply one day late is a disappointed client, and training through
  // a joint that hurts for another week is an injury. It is also the only
  // signal here the client cannot be relied on to repeat — they already told
  // the app once, by swapping the exercise, and someone who has to compose a
  // message about it often just stops doing that movement quietly instead.
  const hurts = painSwaps ?? []
  if (hurts.length) {
    const recent = hurts
      .filter((p) => {
        const d = daysSince(p.at)
        return d != null && d <= PAIN_WINDOW_DAYS
      })
      .sort((a, b) => b.at.localeCompare(a.at))
    if (recent.length) {
      const d = daysSince(recent[0].at) ?? 0
      const when = d === 0 ? 'today' : d === 1 ? 'yesterday' : `${d}d ago`
      return {
        status: 'reported_pain',
        reason:
          recent.length === 1
            ? `Swapped ${recent[0].exerciseName} — did not feel right, ${when}`
            : `${recent.length} exercises swapped for pain, most recently ${when}`,
      }
    }
  }

  // 1. Waiting on the coach beats everything else — the coach's own backlog.
  //
  // Measured against what the TIER promised, not a flat number. Accelerator
  // sells a reply within 48 hours and Full Experience within 24; both are
  // displayed to the client and neither was ever checked, so the promise could
  // be broken with nothing anywhere saying so.
  const awaiting = sorted.find((c) => !c.coach_response)
  if (awaiting) {
    const d = daysSince(awaiting.submitted_at) ?? 0
    const hrs = hoursSince(awaiting.submitted_at)
    const overdue = responseHours != null && hrs != null && hrs > responseHours
    return {
      status: 'review_needed',
      reason: overdue
        ? `Checked in ${d}d ago — past the ${responseHours}h promised`
        : d <= 0
          ? 'Checked in today'
          : `Checked in ${d}d ago, no reply yet`,
    }
  }

  // 2. Never began. Distinct from going quiet because the conversation is
  // different: "did you get stuck setting up" rather than "how's it going".
  if (sinceWorkout == null) {
    const age = daysSince(signedUpAt ?? null)
    if (age != null && age < NEVER_STARTED_GRACE_DAYS) {
      return { status: 'on_track', reason: `Joined ${age === 0 ? 'today' : `${age}d ago`}, not started yet` }
    }
    if (age != null && age < STILL_MIGHT_START_DAYS) {
      return {
        status: 'not_started_yet',
        reason: `Joined ${age} days ago, hasn't trained yet`,
      }
    }
    return {
      status: 'never_started',
      reason: age == null ? 'Has never logged a workout' : `Joined ${age} days ago, never trained`,
    }
  }
  if (sinceWorkout >= 10) {
    return { status: 'at_risk', reason: `No workout logged in ${sinceWorkout} days` }
  }
  if (coached && !sorted.some((c) => c.week_of === lastWeek || c.week_of === thisWeek)) {
    return { status: 'at_risk', reason: 'Missed the last two check-ins' }
  }

  // 3. A coached client's block is about to end and needs a decision.
  //
  // Sits above the check-in signals because it has a deadline the others do
  // not: those can be answered tomorrow, and this one stops being useful the
  // moment the client finishes their last session.
  // The window used to be 0 to 7 days, which meant the warning appeared a
  // week out and then went SILENT the moment the block actually ended — the
  // coach was reminded right up until the point it became a real problem, and
  // not after. A client sitting three weeks past the end of their block is
  // more overdue than one with two days left, not less, so an ended block
  // escalates rather than disappearing.
  if (coached && blockEndsInDays != null && blockEndsInDays <= 7) {
    const over = blockEndsInDays < 0 ? Math.abs(blockEndsInDays) : 0
    return {
      status: over > 0 ? 'at_risk' : 'needs_attention',
      reason:
        over > 0
          ? over === 1
            ? 'Training block ended yesterday — they have nothing new to run'
            : `Training block ended ${over} days ago — they have nothing new to run`
          : blockEndsInDays === 0
            ? 'Training block ends today — next block needed'
            : `Training block ends in ${blockEndsInDays} ${blockEndsInDays === 1 ? "day" : "days"} — decide what is next`,
    }
  }

  // 4. Training, but something in the last check-in needs a response.
  const latest = sorted[0]
  if (latest) {
    if (latest.energy != null && latest.energy <= 2) {
      return { status: 'needs_attention', reason: `Energy ${latest.energy}/5 at last check-in` }
    }
    if (latest.nutrition_adherence != null && latest.nutrition_adherence <= 2) {
      return { status: 'needs_attention', reason: `Nutrition ${latest.nutrition_adherence}/5 at last check-in` }
    }
    // Three consecutive weeks within a pound is a stall worth a conversation,
    // whichever direction they were aiming for.
    const weights = sorted.slice(0, 3).map((c) => c.weight_lb).filter((w): w is number => w != null)
    if (weights.length === 3 && Math.abs(Number(weights[0]) - Number(weights[2])) < 1) {
      return { status: 'needs_attention', reason: 'Weight flat for three weeks' }
    }
  }

  // 5. Training hard and going nowhere.
  //
  // Below the check-in signals because those carry a client's own words, which
  // outrank an inference. Above the "quiet 5 days" nudge because this one does
  // not resolve itself: a client who is turning up is not going to notice the
  // plateau, and will quit over it without ever mentioning it.
  const declining = (stalledLifts ?? []).filter((l) => l.verdict === 'cut_back')
  if (declining.length > 0) {
    return {
      status: 'needs_attention',
      reason:
        declining.length === 1
          ? `${declining[0].exerciseName} going backwards`
          : `${declining.length} lifts going backwards`,
    }
  }
  /*
   * Working hard, outside the programme, on advice that cannot be taken.
   *
   * Above the plain stall below it because the app is actively issuing an
   * instruction every session and it is not being followed -- the lift is not
   * merely stuck, the coaching is being ignored, and nobody has been told.
   * Below `cut_back` because a lift going backwards is worse than one going
   * sideways at the wrong weight.
   *
   * The reason names the load rather than the reps, because the load is the
   * decision: the reps are a symptom of it.
   */
  const runaway = (stalledLifts ?? []).filter((l) => l.verdict === 'rep_runaway')
  if (runaway.length > 0) {
    const first = runaway[0] as { exerciseName: string; lastWeight?: number }
    return {
      status: 'needs_attention',
      reason:
        runaway.length === 1
          ? `${first.exerciseName} stuck at ${first.lastWeight ?? '?'} lb, reps way over target`
          : `${runaway.length} lifts stuck at the same weight, reps way over target`,
    }
  }

  const stuck = (stalledLifts ?? []).filter((l) => l.verdict === 'change_exercise')
  if (stuck.length > 0) {
    return {
      status: 'needs_attention',
      reason: stuck.length === 1 ? `${stuck[0].exerciseName} stalled` : `${stuck.length} lifts stalled`,
    }
  }

  if (sinceWorkout >= 5) {
    return { status: 'needs_attention', reason: `Last workout ${sinceWorkout} days ago` }
  }

  // 6. Nothing wrong, but this week's check-in has not arrived yet.
  if (coached && !sorted.some((c) => c.week_of === thisWeek)) {
    return { status: 'check_in_due', reason: 'No check-in for this week yet' }
  }

  /* "checking in" is only true of somebody who does. The Blueprint is sold
     no check-in at all, so this line described a self-guided client by a
     thing that is not part of their plan -- on the screen the coach reads
     to decide who needs them. */
  return coached
    ? { status: 'on_track', reason: 'Training and checking in' }
    : { status: 'on_track', reason: 'Training steadily' }
}

/** Sort key so the dashboard leads with whatever needs the coach first. */
export const STATUS_ORDER: ClientStatus[] = [
  'reported_pain',
  'no_program',
  'review_needed',
  'never_started',
  'at_risk',
  /* Below at_risk: somebody who has stopped is a more urgent conversation
     than somebody who has not begun, because they have already judged it. */
  'not_started_yet',
  'needs_attention',
  'check_in_due',
  'on_track',
]
