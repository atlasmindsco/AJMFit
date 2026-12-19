/**
 * Which training blocks have run past their end, and what that means.
 *
 * WHY THIS EXISTS. Eleven blocks are open and five finished over a month ago --
 * two of them are twenty weeks into eight weeks of programming. Nothing in the
 * app said so. The coach signals that existed, stalled and runaway lifts, both
 * watch what happens INSIDE a block and neither notices that the block itself
 * expired in October.
 *
 * THE DISTINCTION THIS IS FOR. An overrun block means two completely different
 * things and the right response to each is the opposite of the other:
 *
 *   overrun while training    the client is turning up and has run out of
 *                             programme. Write the next block.
 *
 *   overrun while quiet       nothing has been logged in weeks. Writing a new
 *                             programme here is the wrong act -- it answers a
 *                             question nobody asked and lets a coach feel the
 *                             job is done. Ask first.
 *
 * Collapsing those two into "5 blocks overrun" would reliably produce the wrong
 * action for the three clients who most need a conversation. So the two never
 * share a verdict, and the quiet ones never get told to write a programme.
 *
 * WHAT "QUIET" MEANS, EXACTLY. Nothing LOGGED -- not "did not train". The only
 * signal here is the last logged workout, and a client who trains hard and logs
 * nothing is indistinguishable from one who stopped. The brief is explicit that
 * missing data is not evidence of poor adherence, so every verdict is phrased
 * as what the records show and the reason stays the coach's to find out.
 */

/** What a block defaults to when nobody set a length. */
export const DEFAULT_BLOCK_WEEKS = 8

/** Flagged as coming up this far ahead, so the next block can be written in time. */
export const ENDING_SOON_WEEKS = 1

/** No logged workout for this long and the block counts as quiet. */
export const QUIET_WEEKS = 3

export interface BlockInput {
  /** When the block was assigned. */
  assignedAt: string
  /** Its intended length. Null means nobody set one. */
  blockWeeks: number | null
  /** The client's most recent logged workout, of any kind. */
  lastWorkoutAt: string | null
}

export type BlockVerdict =
  | 'running'
  | 'ending_soon'
  | 'overrun_training'
  /** Inside its weeks, but nothing logged for QUIET_WEEKS or more. */
  | 'quiet'
  | 'overrun_quiet'
  | 'never_logged'

export interface BlockStatus {
  verdict: BlockVerdict
  /** Whole weeks since it was assigned. */
  weeksIn: number
  /** Whole weeks past its intended end, 0 while it is still running. */
  weeksOver: number
  /** The length used, after the default is applied. */
  weeks: number
  /** Whether a length was actually set, or this is the default. */
  lengthWasSet: boolean
  /** Whole weeks since the last logged workout, null if there has never been one. */
  weeksQuiet: number | null
}

const WEEK_MS = 7 * 24 * 60 * 60 * 1000

const wholeWeeksBetween = (from: string, to: Date): number | null => {
  const t = new Date(from).getTime()
  if (!Number.isFinite(t)) return null
  return Math.max(0, Math.floor((to.getTime() - t) / WEEK_MS))
}

/**
 * One block's standing. Null when the assignment date is unreadable, because a
 * verdict computed from a date nobody can parse is a guess wearing a label.
 */
export function blockStatusOf(input: BlockInput, now = new Date()): BlockStatus | null {
  const weeksIn = wholeWeeksBetween(input.assignedAt, now)
  if (weeksIn === null) return null

  const lengthWasSet = typeof input.blockWeeks === 'number' && input.blockWeeks > 0
  const weeks = lengthWasSet ? (input.blockWeeks as number) : DEFAULT_BLOCK_WEEKS
  const weeksOver = Math.max(0, weeksIn - weeks)

  const weeksQuiet = input.lastWorkoutAt ? wholeWeeksBetween(input.lastWorkoutAt, now) : null

  /* SILENCE IS MEASURED FROM SOMETHING. Written as "null counts as quiet", a
     block assigned two days ago to a client who has not logged anything yet
     came back quiet and went on the coach's list -- nagging him about an
     assignment he had just made. With no workout ever logged there is nothing
     to measure from except the assignment itself, so that is what is used.
     Treating an absence as evidence the moment it appears is the exact trap the
     brief warns about. */
  const quiet = weeksQuiet === null ? weeksIn >= QUIET_WEEKS : weeksQuiet >= QUIET_WEEKS

  let verdict: BlockVerdict
  if (weeksQuiet === null && weeksIn >= QUIET_WEEKS) {
    /* Assigned long enough ago to expect something, and nothing has ever been
       logged. Its own verdict rather than folded into the quiet ones, because
       "never started" and "stopped partway" need different conversations. */
    verdict = 'never_logged'
  } else if (weeksOver > 0) {
    verdict = quiet ? 'overrun_quiet' : 'overrun_training'
  } else if (quiet) {
    /* SILENCE DOES NOT WAIT FOR THE BLOCK TO EXPIRE. Written first with quiet
       only considered once weeksOver > 0, which put two real clients -- five
       weeks and three weeks without a logged workout, both inside an eight
       week block -- under 'running' with nothing asked about either. Going
       quiet in week three of eight is the same fact as going quiet in week
       nine, and arguably a more useful one, because there is still a block
       left to salvage.

       The same mistake as reporting only a worklist's first problem, made
       again in a different file, and found the same way: by printing the real
       numbers instead of trusting the shape of the code. */
    verdict = 'quiet'
  } else if (weeks - weeksIn <= ENDING_SOON_WEEKS) {
    verdict = 'ending_soon'
  } else {
    verdict = 'running'
  }

  return { verdict, weeksIn, weeksOver, weeks, lengthWasSet, weeksQuiet }
}

/**
 * Statuses for blocks the caller has ALREADY loaded.
 *
 * NO DATABASE READ. This started life as a fetchBlockStatuses() in lib/admin.ts
 * that queried program_assignments filtered on ended_at and completed_at,
 * newest first, deduplicated per client -- which is, line for line,
 * fetchActiveBlocks() in lib/programs.ts, a function the dashboard was already
 * calling on the same screen. Two reads of one table, able to disagree with
 * each other after any future change to either.
 *
 * So this takes the map that already exists and the last-workout date already
 * on the client row, and adds no query at all. The brief asks not to rebuild
 * working functionality; the cost of ignoring that here would have been a
 * second source of truth for which block a client is on.
 */
export function statusesFrom(
  blocks: ReadonlyMap<string, { assigned_at: string; block_weeks?: number | null }>,
  lastWorkoutOf: (userId: string) => string | null,
  now = new Date(),
): Map<string, BlockStatus> {
  const out = new Map<string, BlockStatus>()
  /* forEach rather than for..of: this project builds to ES5 and iterating a
     Map directly needs downlevelIteration. */
  blocks.forEach((block, userId) => {
    const status = blockStatusOf(
      {
        assignedAt: block.assigned_at,
        blockWeeks: block.block_weeks ?? null,
        lastWorkoutAt: lastWorkoutOf(userId),
      },
      now,
    )
    /* Left out rather than guessed at when the date will not parse: a verdict
       built on an unreadable date is a guess wearing a label, and this one
       tells a coach whether to phone somebody. */
    if (status) out.set(userId, status)
  })
  return out
}

/** Whether this one wants the coach's attention at all. */
export function needsAttention(s: BlockStatus): boolean {
  return s.verdict !== 'running'
}

/**
 * What to do about it, in the coach's own terms.
 *
 * A quiet block is NEVER told to write a programme. That is the one rule this
 * function exists to hold: the action for silence is a question, and a new
 * block written over the top of it would bury the thing worth knowing.
 */
export function whatToDo(s: BlockStatus): string {
  switch (s.verdict) {
    case 'never_logged':
      return 'Nothing logged since this was assigned — worth asking whether they ever got started'
    case 'overrun_quiet':
      return 'Nothing logged for weeks. Ask how they are before writing anything new'
    case 'overrun_training':
      return 'Training and out of programme — write the next block'
    case 'quiet':
      return 'Nothing logged for weeks, with block still to run — worth a message'
    case 'ending_soon':
      return 'Nearly done. Next block soon'
    case 'running':
      return ''
  }
}

export interface BlockCounts {
  total: number
  running: number
  endingSoon: number
  /** Out of programme and still turning up. These want a new block. */
  overrunTraining: number
  /** Out of programme with nothing logged. These want a conversation. */
  overrunQuiet: number
  /** Quiet inside their block. Still salvageable, which is why they are separate. */
  quiet: number
  neverLogged: number
}

export function countBlocks(rows: readonly BlockStatus[]): BlockCounts {
  const c: BlockCounts = {
    total: rows.length, running: 0, endingSoon: 0,
    overrunTraining: 0, overrunQuiet: 0, quiet: 0, neverLogged: 0,
  }
  for (const r of rows) {
    if (r.verdict === 'running') c.running++
    else if (r.verdict === 'ending_soon') c.endingSoon++
    else if (r.verdict === 'overrun_training') c.overrunTraining++
    else if (r.verdict === 'overrun_quiet') c.overrunQuiet++
    else if (r.verdict === 'quiet') c.quiet++
    else c.neverLogged++
  }
  return c
}

/** Worst first: silence outranks paperwork. */
export function blockRank(v: BlockVerdict): number {
  switch (v) {
    case 'never_logged': return 0
    case 'overrun_quiet': return 1
    case 'quiet': return 2
    case 'overrun_training': return 3
    case 'ending_soon': return 4
    case 'running': return 5
  }
}
