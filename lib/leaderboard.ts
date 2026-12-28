/**
 * Ranking members fairly, which means ranking nobody by how much they train.
 *
 * Pure, and in its own file with no imports, so a verifier can RUN these
 * rules rather than read the route and hope.
 *
 * WHAT THE BRIEF FORBIDS, in its own words: never rank by lowest calorie
 * consumption, fastest weight loss, lowest body weight, longest workout
 * duration, excessive training volume, or ignoring scheduled rest days;
 * do not reward unnecessary additional workouts.
 *
 * A raw count of workouts breaks three of those at once. It ranks by
 * volume, it rewards every extra session, and it puts the member who
 * trains through their rest days at the top. It also cannot be won by
 * somebody whose plan is three days a week, however perfectly they follow
 * it -- which makes the board a ranking of how much time people have.
 *
 * So the measure is each member's share of THEIR OWN plan, capped at 100%.
 * Doing six when four were asked for is 100%, exactly the same as doing
 * four. There is nothing to gain by training on a rest day.
 */

/** Nobody can be ranked above finishing their own plan. */
export const MAX_SCORE = 100

export interface Contender {
  userId: string
  name: string
  /** Finished sessions with at least one working set in the window. */
  completed: number
  /** Sessions a week their live program asks for. Never zero; see scheduledFrom. */
  scheduled: number
}

export interface Leader {
  rank: number
  name: string
  completed: number
  scheduled: number
  pct: number
}

/**
 * Share of plan, capped.
 *
 * The cap is the whole anti-reward rule in one line. Without it a member
 * on three days a week who trains six scores 200 and the board is a volume
 * ranking again, wearing a percentage.
 */
export function scoreOf(completed: number, scheduled: number): number {
  if (!Number.isFinite(completed) || !Number.isFinite(scheduled) || scheduled <= 0) return 0
  if (completed <= 0) return 0
  return Math.min(MAX_SCORE, Math.round((completed / scheduled) * MAX_SCORE))
}

/**
 * The board.
 *
 * NOBODY AT ZERO IS LISTED. Modelled against production on 27 December:
 * ten of the thirteen members with a plan had done nothing in the previous
 * seven days, so ranking everyone would have filled five of the eight
 * places with 0%. A leaderboard is a list of people who did something, not
 * a wall of names with nothing beside them -- and the research behind the
 * opt-in says the people who dislike these boards cite embarrassment and
 * are the likeliest to disengage. Being absent is kinder and is also just
 * truer: you are not eighth, you are not on it.
 *
 * TIES SHARE A RANK, and within a tie the order is alphabetical. It has to
 * be something stable, and anything meaningful -- most sessions, most
 * volume -- would be the forbidden ranking creeping back in as a
 * tiebreak.
 */
export function rankContenders(contenders: Contender[], topN: number): Leader[] {
  const scored = contenders
    .map((c) => ({ ...c, pct: scoreOf(c.completed, c.scheduled) }))
    .filter((c) => c.pct > 0)
    .sort((a, b) => b.pct - a.pct || a.name.localeCompare(b.name))
    .slice(0, topN)

  let lastPct = -1
  let lastRank = 0
  return scored.map((c, i) => {
    if (c.pct !== lastPct) {
      lastRank = i + 1
      lastPct = c.pct
    }
    return { rank: lastRank, name: c.name, completed: c.completed, scheduled: c.scheduled, pct: c.pct }
  })
}

/**
 * The first day of the rolling window, as a yyyy-mm-dd string.
 *
 * Seven days rolling rather than the calendar week, because the stored
 * target is a per-week number -- so the denominator is exactly that, with
 * no pro-rating to get wrong -- and because a calendar week means every
 * Monday the board is empty and everybody is at zero.
 *
 * The caller passes today as a LOCAL date string. It must not be computed
 * from new Date() on the server: Vercel runs in UTC and would roll the
 * window over at 7pm Eastern.
 */
export const WINDOW_DAYS = 7

export function windowStart(todayLocalDate: string): string {
  const d = new Date(`${todayLocalDate}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() - (WINDOW_DAYS - 1))
  return d.toISOString().slice(0, 10)
}
