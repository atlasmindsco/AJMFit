/**
 * Today's plan: what to do, in order, today.
 *
 * NOT lib/attention.ts, AND THE LINE BETWEEN THEM IS THE WHOLE DESIGN.
 * attention.ts reports EXCEPTIONS -- the coach replied, the block is ending,
 * protein ran short across a week. Things that are news, that are usually
 * absent, and that each deserve a card when they happen. This file reports the
 * ORDINARY DAY: train or rest, eat, drink, check in. The same handful of steps
 * every day, which is why they belong in one list and not in five cards.
 *
 * Step 6 of the coaching brief asks for a daily game plan on Today. Every
 * ingredient was already on that screen -- the session, the macro rings, the
 * water control, the readiness check, one ranked attention card -- and none of
 * it said what to do first. The screen had everything and no plan.
 *
 * WHAT THIS FILE WILL NOT DO:
 *
 * It will not invent a training step for the five clients with no program.
 * attention.ts already says "no program" and this adds nothing to that.
 *
 * It will not report how much somebody has eaten. The brief is explicit that
 * incomplete food logs are not confirmed consumption, so the eating step asks
 * whether anything was LOGGED, never how close they are to a target. Today's
 * rings already show the numbers, honestly, next to this.
 *
 * It will not grow past MAX_STEPS. A plan with nine items is a chore list, and
 * for somebody who has done none of them it is worse than that. The brief says
 * not to overwhelm, and the community brief says not to use guilt. The first
 * step is the one that matters; the rest are quiet.
 */

export type StepKind = 'readiness' | 'train' | 'rest' | 'eat' | 'drink' | 'check_in'

export interface PlanStep {
  kind: StepKind
  /** Lower sorts first. Fixed per kind, so the order never depends on input. */
  rank: number
  /** Short and imperative. What to do, not how they are doing. */
  title: string
  detail: string | null
  href: string
  /** Already handled today. Ticking things off is the point of a plan. */
  done: boolean
  /**
   * True when skipping it costs nothing. The readiness check is optional by
   * instruction -- the brief says keep it quick and optional -- and a plan that
   * presents it as a duty has misread that.
   */
  optional: boolean
}

export interface PlanInput {
  /** No program means no training step. Never a guess about what to train. */
  hasProgram: boolean
  /** From lib/today.ts. False when they have never said which days they train. */
  restDay: boolean
  /** "tomorrow", "Thursday", or null when we cannot name it. */
  nextLabel: string | null
  trainedToday: boolean
  /** Whether today's readiness check has real answers on it. */
  readinessAnswered: boolean
  /**
   * Whether ANY food was logged today. Deliberately a boolean: see the header.
   * Null means the caller did not look, and then no eating step is offered --
   * an absent read is not an empty plate.
   */
  foodLoggedToday: boolean | null
  /** Ounces drunk today, or null when the caller did not look. */
  waterOz: number | null
  waterGoalOz: number
  coached: boolean
  /** Null when not coached. */
  checkInDoneThisWeek: boolean | null
}

/** Four is the ceiling. See the header for why it is not nine. */
export const MAX_STEPS = 4

const RANK: Record<StepKind, number> = {
  /* Before training, because it is what decides whether today's load goes up --
     see lib/readiness-progression.ts. Optional, so it never outranks the
     session once it has been answered. */
  readiness: 10,
  train: 20,
  rest: 20,
  eat: 30,
  /*
   * ABOVE WATER, AND THIS WAS WRONG THE FIRST TIME. With drink at 40 and the
   * list capped at four, a coached client on a training day got
   * readiness / train / eat / drink -- and the weekly check-in, the one thing
   * on this list a human being actually reads, fell off the bottom.
   *
   * Total water logged by anybody in this database, ever: 0 oz. Letting a
   * control nobody has used displace the coach's own question is exactly the
   * wrong trade.
   */
  check_in: 40,
  drink: 50,
}

export function gamePlan(i: PlanInput): PlanStep[] {
  const steps: PlanStep[] = []
  const step = (
    kind: StepKind,
    title: string,
    detail: string | null,
    href: string,
    done: boolean,
    optional = false,
  ) => steps.push({ kind, rank: RANK[kind], title, detail, href, done, optional })

  /* --- Training, or resting, which is also training ---------------------- */
  if (i.hasProgram) {
    if (i.restDay) {
      /* A rest day is DONE by definition. Anything else would mark somebody
         incomplete for following their own programme. */
      step(
        'rest',
        'Rest day',
        i.nextLabel ? `Next session ${i.nextLabel}` : null,
        '/studio/programs',
        true,
      )
    } else {
      step(
        'train',
        i.trainedToday ? 'Session done' : 'Train',
        i.trainedToday ? null : 'Ready when you are',
        '/studio/programs',
        i.trainedToday,
      )
      /* Only worth asking before the session, and only if they have not
         already said. Afterwards it cannot change anything. */
      if (!i.trainedToday && !i.readinessAnswered) {
        step('readiness', 'Check in with yourself', 'Fifteen seconds', '/studio', false, true)
      }
    }
  }

  /* --- Eating ------------------------------------------------------------ */
  /* A boolean, never a figure. The rings next to this carry the numbers. */
  if (i.foodLoggedToday !== null) {
    step(
      'eat',
      i.foodLoggedToday ? 'Food logged' : 'Log what you eat',
      i.foodLoggedToday ? null : 'Even roughly is fine',
      '/studio/nutrition',
      i.foodLoggedToday,
    )
  }

  /* --- Water ------------------------------------------------------------- */
  if (i.waterOz !== null && i.waterGoalOz > 0) {
    const met = i.waterOz >= i.waterGoalOz
    step(
      'drink',
      met ? 'Water done' : 'Drink water',
      met ? null : `${Math.max(0, Math.round(i.waterGoalOz - i.waterOz))} oz to go`,
      '/studio/nutrition',
      met,
    )
  }

  /* --- The weekly check-in ----------------------------------------------- */
  if (i.coached && i.checkInDoneThisWeek === false) {
    step('check_in', 'Weekly check-in', 'Anthony reads these', '/studio/check-in', false)
  }

  /* Undone first within a rank, so the plan leads with something to do rather
     than with a tick. Stable otherwise: equal steps keep their insertion order,
     which is fixed by the branches above. */
  return steps
    .sort((a, b) => a.rank - b.rank || Number(a.done) - Number(b.done))
    .slice(0, MAX_STEPS)
}

/**
 * The one line above the plan.
 *
 * Says what today IS, never how well it is going. "Two of four done" is a
 * statistic, and the brief asks for a plan rather than a dashboard.
 */
export function planHeadline(i: PlanInput, steps: PlanStep[] = []): string {
  if (i.restDay && i.hasProgram) return 'Rest day'
  /*
   * "Today, done" ONLY WHEN IT IS. It used to key on trainedToday alone, so a
   * client who had trained and eaten still read "Today, done" above two
   * outstanding steps, one of them the weekly check-in. A headline that
   * contradicts the list underneath it teaches people not to read either.
   */
  if (steps.length > 0 && stepsLeft(steps) === 0) return 'Today, done'
  return 'Today'
}

/** How many steps still need doing. For the caller's own layout decisions. */
export function stepsLeft(steps: PlanStep[]): number {
  return steps.filter((s) => !s.done && !s.optional).length
}
