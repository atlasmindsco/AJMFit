/**
 * THE WEEKLY REPORT, and the refusals that make up most of it.
 *
 * The brief says: do not generate conclusions when insufficient data exists.
 * On this app that is not an edge case, it is the usual answer. When this was
 * written, across eighteen clients: four had trained in a fortnight, two had
 * logged any food, there were seven weigh-ins in total, and nobody had ever
 * completed a check-in. A report that produced seven confident paragraphs
 * from that would be fiction with charts on it.
 *
 * So a section is one of two things and never a blend:
 *
 *   finding       -- there was enough to say something, and here it is.
 *   insufficient  -- there was not. It says WHY, and what would change it.
 *
 * An "insufficient" section is not a failure and is not hidden. A client who
 * sees "two weigh-ins is not a trend, four would be" learns something true
 * and knows what to do. A client shown a trend line through two dots learns
 * something false.
 *
 * NOTHING HERE READS A DATABASE. Pure in, pure out, so the thresholds can be
 * exercised directly -- see tools/verify-weekly-report.ts.
 */

/* ---- thresholds, each with the reason it is that number ---------------- */

/** A line through two points is a line through any two points. */
export const MIN_WEIGH_INS_FOR_TREND = 3
/** Day-to-day weight is mostly water. Under a fortnight is noise. */
export const MIN_DAYS_SPAN_FOR_TREND = 14
/** Under half a week logged says nothing about how somebody eats. */
export const MIN_DAYS_FOOD_FOR_PATTERN = 4
/** One session is a session. Two is the first thing that can be compared. */
export const MIN_SESSIONS_FOR_LIFT_TREND = 2
/** Three days of self-checks before calling anything a pattern. */
export const MIN_DAYS_READINESS_FOR_PATTERN = 3
/** Below this, a weight change over a week is inside normal fluctuation. */
export const MEANINGFUL_WEIGHT_CHANGE_LB = 1

export interface WeeklyReportInput {
  /** Finished sessions with at least one set. An opened-and-abandoned row is not a workout. */
  workoutsCompleted: number
  workoutsScheduled: number | null
  setsLogged: number
  prs: Array<{ exercise: string; weight: number; reps: number }>
  /** Same lift, top set, across the week's sessions. */
  liftSessions: Array<{ exercise: string; topWeights: number[] }>
  /** Days in the week with at least one food log. Logging, not intake. */
  daysFoodLogged: number
  weighIns: Array<{ date: string; weightLb: number }>
  /* score is null for a check that was opened but not answered. See
     recoverySection: those days are counted separately and never averaged. */
  readiness: Array<{ date: string; score: number | null; pain: boolean }>
}

export type ReportSection =
  | { id: string; title: string; kind: 'finding'; headline: string; detail: string | null }
  | { id: string; title: string; kind: 'insufficient'; why: string; whatWouldHelp: string }

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

function trainingSection(i: WeeklyReportInput): ReportSection {
  /*
   * A ZERO AGAINST A KNOWN TARGET IS A FINDING, NOT A GAP IN THE DATA.
   *
   * "insufficient" means the app cannot say anything. That was true while
   * nothing looked up the schedule, and it is still true for the five
   * clients who have no live program assignment. But for somebody on five
   * days a week who did none, the app knows exactly what happened, and
   * answering with a definition of the word "session" pretends it does
   * not. Ten of the thirteen clients with a target were in that position
   * in the week this was written.
   *
   * Stated flatly, with the same wording as any other week. "0 of 5
   * sessions" is a fact; the report does not scold, and the priority line
   * underneath already offers the one next step.
   */
  if (i.workoutsCompleted === 0 && (i.workoutsScheduled ?? 0) <= 0) {
    return {
      id: 'training',
      title: 'Training',
      kind: 'insufficient',
      why: 'No finished sessions this week.',
      whatWouldHelp: 'A session counts once it is finished with at least one set logged.',
    }
  }
  const target = i.workoutsScheduled
  const headline =
    target && target > 0
      ? `${i.workoutsCompleted} of ${target} sessions`
      : plural(i.workoutsCompleted, 'session', 'sessions')
  return {
    id: 'training',
    title: 'Training',
    kind: 'finding',
    headline,
    /* With no sets there is nothing to total, so the detail explains what
       the headline is counting instead of showing "0 sets logged." */
    detail:
      i.setsLogged > 0
        ? `${plural(i.setsLogged, 'set', 'sets')} logged.`
        : i.workoutsCompleted === 0
          ? 'A session counts once it is finished with at least one set logged.'
          : null,
  }
}

function strengthSection(i: WeeklyReportInput): ReportSection {
  if (i.prs.length > 0) {
    const first = i.prs[0]
    return {
      id: 'strength',
      title: 'Strength',
      kind: 'finding',
      headline:
        i.prs.length === 1
          ? 'A personal record'
          : `${i.prs.length} personal records`,
      detail: `${first.exercise} at ${first.weight} lbs \u00d7 ${first.reps}${
        i.prs.length > 1 ? `, and ${plural(i.prs.length - 1, 'other', 'others')}.` : '.'
      }`,
    }
  }
  /* No PR is not the same as no progress. A lift that went up across two
     sessions in the week is a real, smaller finding. */
  const moved = i.liftSessions.filter(
    (l) =>
      l.topWeights.length >= MIN_SESSIONS_FOR_LIFT_TREND &&
      l.topWeights[l.topWeights.length - 1] > l.topWeights[0],
  )
  if (moved.length > 0) {
    const l = moved[0]
    return {
      id: 'strength',
      title: 'Strength',
      kind: 'finding',
      headline: 'A lift moved up',
      detail: `${l.exercise} went from ${l.topWeights[0]} to ${l.topWeights[l.topWeights.length - 1]} lbs.`,
    }
  }
  const comparable = i.liftSessions.filter((l) => l.topWeights.length >= MIN_SESSIONS_FOR_LIFT_TREND)
  if (comparable.length === 0) {
    return {
      id: 'strength',
      title: 'Strength',
      kind: 'insufficient',
      why: 'No lift was done twice this week, so there is nothing to compare.',
      whatWouldHelp: 'Repeating a lift within the week is what makes a change visible.',
    }
  }
  return {
    id: 'strength',
    title: 'Strength',
    kind: 'finding',
    headline: 'Weights held steady',
    detail: 'Nothing went up this week, and nothing went down.',
  }
}

function nutritionSection(i: WeeklyReportInput): ReportSection {
  /* CONSISTENCY ONLY, NEVER INTAKE. The brief forbids treating an incomplete
     log as confirmed calories, and a week with two days logged is not a week
     of eating -- it is two days of typing. So this section reports how often
     food was logged and never how much was eaten. */
  if (i.daysFoodLogged < MIN_DAYS_FOOD_FOR_PATTERN) {
    return {
      id: 'nutrition',
      title: 'Nutrition',
      kind: 'insufficient',
      why:
        i.daysFoodLogged === 0
          ? 'No food logged this week.'
          : `Food was logged on ${plural(i.daysFoodLogged, 'day', 'days')}.`,
      whatWouldHelp: `${MIN_DAYS_FOOD_FOR_PATTERN} days in a week is enough to see a pattern. Below that, what is missing matters more than what is there.`,
    }
  }
  return {
    id: 'nutrition',
    title: 'Nutrition',
    kind: 'finding',
    headline: `Logged on ${plural(i.daysFoodLogged, 'day', 'days')}`,
    detail:
      i.daysFoodLogged >= 6
        ? 'That is enough to work from.'
        : 'Enough to see a pattern, not yet enough to set targets by.',
  }
}

function weightSection(i: WeeklyReportInput): ReportSection {
  const sorted = [...i.weighIns].sort((a, b) => a.date.localeCompare(b.date))
  if (sorted.length < MIN_WEIGH_INS_FOR_TREND) {
    return {
      id: 'weight',
      title: 'Weight',
      kind: 'insufficient',
      why:
        sorted.length === 0
          ? 'No weigh-ins recorded.'
          : `${plural(sorted.length, 'weigh-in', 'weigh-ins')} recorded.`,
      whatWouldHelp: `A trend needs ${MIN_WEIGH_INS_FOR_TREND} weigh-ins over at least ${MIN_DAYS_SPAN_FOR_TREND} days. Fewer than that is mostly water.`,
    }
  }
  const first = sorted[0]
  const last = sorted[sorted.length - 1]
  const spanDays = Math.round(
    (new Date(last.date).getTime() - new Date(first.date).getTime()) / 86400000,
  )
  if (spanDays < MIN_DAYS_SPAN_FOR_TREND) {
    return {
      id: 'weight',
      title: 'Weight',
      kind: 'insufficient',
      why: `All ${sorted.length} weigh-ins fall inside ${plural(spanDays, 'day', 'days')}.`,
      whatWouldHelp: `Day-to-day weight moves with water and food. ${MIN_DAYS_SPAN_FOR_TREND} days is the shortest span worth reading.`,
    }
  }
  const change = Math.round((last.weightLb - first.weightLb) * 10) / 10
  if (Math.abs(change) < MEANINGFUL_WEIGHT_CHANGE_LB) {
    return {
      id: 'weight',
      title: 'Weight',
      kind: 'finding',
      headline: 'Holding steady',
      detail: `${first.weightLb} to ${last.weightLb} lbs over ${plural(spanDays, 'day', 'days')}.`,
    }
  }
  return {
    id: 'weight',
    title: 'Weight',
    kind: 'finding',
    headline: `${change > 0 ? 'Up' : 'Down'} ${Math.abs(change)} lbs`,
    detail: `${first.weightLb} to ${last.weightLb} lbs over ${plural(spanDays, 'day', 'days')}.`,
  }
}

function recoverySection(i: WeeklyReportInput): ReportSection {
  /*
   * DAYS THAT PRODUCED A SCORE, not days that have a row. A check opened and
   * submitted empty is not a check-in, and counting it both inflated the day
   * count past the threshold and dragged the average to 0.
   */
  const scored = i.readiness.filter((r) => typeof r.score === 'number') as Array<{
    date: string
    score: number
    pain: boolean
  }>
  const days = scored.length
  if (days < MIN_DAYS_READINESS_FOR_PATTERN) {
    return {
      id: 'recovery',
      title: 'Recovery',
      kind: 'insufficient',
      why:
        days === 0
          ? 'No daily check-ins this week.'
          : `${plural(days, 'check-in', 'check-ins')} this week.`,
      whatWouldHelp: `${MIN_DAYS_READINESS_FOR_PATTERN} days is enough to see a direction. The check takes about fifteen seconds.`,
    }
  }
  /* Pain is read from EVERY row, not only the scored ones: somebody can tick
     "something hurts" and answer nothing else, and that must still be heard.
     It is counted, never averaged. */
  const painDays = i.readiness.filter((r) => r.pain).length
  const mean = Math.round((scored.reduce((a, r) => a + r.score, 0) / days) * 10) / 10
  if (painDays > 0) {
    return {
      id: 'recovery',
      title: 'Recovery',
      kind: 'finding',
      headline: `Pain reported on ${plural(painDays, 'day', 'days')}`,
      detail: 'Worth raising with Anthony on the Coach tab rather than training around it.',
    }
  }
  return {
    id: 'recovery',
    title: 'Recovery',
    kind: 'finding',
    headline: mean >= 4 ? 'Felt good most days' : mean >= 2.5 ? 'About average' : 'Ran low most days',
    detail: `Averaging ${mean} out of 5 across ${plural(days, 'day', 'days')} of self-checks.`,
  }
}

export function buildWeeklyReport(i: WeeklyReportInput): ReportSection[] {
  return [
    trainingSection(i),
    strengthSection(i),
    nutritionSection(i),
    weightSection(i),
    recoverySection(i),
  ]
}

/**
 * One priority for next week.
 *
 * When most of the report is a refusal, the priority is the thing that would
 * turn a refusal into a finding -- which is more useful than coaching advice
 * invented on top of no data.
 */
export function nextWeekPriority(sections: ReportSection[], i: WeeklyReportInput): string {
  const insufficient = sections.filter((s) => s.kind === 'insufficient')

  if (i.workoutsCompleted === 0) {
    return 'One finished session. Everything else in this report is downstream of that.'
  }
  if (insufficient.length >= 3) {
    return 'The app does not know enough about your week to say much. Logging food and stepping on the scale twice would change most of this report.'
  }
  const first = insufficient[0]
  if (first && first.kind === 'insufficient') {
    return first.whatWouldHelp
  }
  const target = i.workoutsScheduled
  if (target && i.workoutsCompleted < target) {
    return `Hitting all ${target} sessions. You finished ${i.workoutsCompleted}.`
  }
  return 'Keep going as you are, and add a little where the first working set feels easy.'
}
