/**
 * Which reminder, if any, a client is due today.
 *
 * Pure: takes a snapshot of one client and returns at most one reminder. No
 * database, no clock beyond the `today` passed in, no sending. The cron does
 * the fetching and the sending; everything that decides WHETHER to speak lives
 * here so it can be tested against the cases that matter.
 *
 * The governing rule is that silence is the default and the common output. Of
 * eleven live clients, a correct day's run should be quiet for most of them.
 */

export type ReminderKind =
  | 'quiet_4d'
  | 'quiet_7d'
  | 'check_in_due'
  | 'training_day'
  | 'weekly_summary'
  /* Joined and never trained. See START_RUNGS. */
  | 'get_started'
  | 'still_not_started'
  /* Joined, never trained, and has nothing to train. See the same block. */
  | 'pick_a_program'

export interface ReminderPrefs {
  training: boolean
  check_ins: boolean
  progress: boolean
  send_hour: number
}

export const DEFAULT_PREFS: ReminderPrefs = {
  training: true,
  check_ins: true,
  progress: true,
  send_hour: 18,
}

export interface ClientSnapshot {
  userId: string
  /** Coached tiers are expected to check in; Blueprint clients are not. */
  coached: boolean
  /** YYYY-MM-DD of the last logged workout, or null if they never have. */
  lastWorkoutDate: string | null
  /** ISO timestamp of signup. */
  signedUpAt: string | null
  /** Monday-keyed weeks this client has already checked in for. */
  checkInWeeks: string[]
  /**
   * Does this client actually have a program assigned?
   *
   * Separate from trainingDays, which is null both for "no program" and for
   * "program chosen before anybody asked which days". The never-started
   * messages name the first session and send somebody to the Programs page,
   * so promising that to one of the five accounts with nothing assigned
   * would be a lie that lands them on an empty screen.
   */
  hasProgram: boolean
  /**
   * Days of the week they intend to train: 0=Sunday .. 6=Saturday.
   *
   * Null means nobody ever asked, which is every client who picked a program
   * before this existed. The reminder stays silent rather than guessing: a
   * client who trains Tue/Thu/Sat would otherwise be wrong-footed four days a
   * week until they muted the app.
   */
  trainingDays: number[] | null
  /** Sessions logged in the last 7 days and the 7 before that. */
  sessionsThisWeek?: number
  sessionsLastWeek?: number
  prefs: ReminderPrefs
}

export interface DueReminder {
  userId: string
  kind: ReminderKind
  /**
   * Groups this send into one occurrence, so the database can refuse a repeat.
   *
   * For the quiet ladder it is the last workout date: the day-4 nudge then
   * fires once per spell of inactivity rather than every day from day four
   * onward, and a client who trains and later goes quiet again correctly gets
   * a fresh one.
   */
  occurrenceKey: string
  /** Days since the last workout, for the message body. */
  daysQuiet: number
}

const DAY = 86400000

/** Whole days between two calendar dates, ignoring time of day. */
export function daysBetween(fromDate: string, toDate: string): number {
  const a = Date.parse(`${fromDate}T00:00:00Z`)
  const b = Date.parse(`${toDate}T00:00:00Z`)
  if (!Number.isFinite(a) || !Number.isFinite(b)) return 0
  return Math.round((b - a) / DAY)
}

/**
 * The quiet ladder.
 *
 * Nothing for the first three days — life happens and a rotation absorbs it.
 * A nudge on day 4, a fuller message on day 7, and then nothing: by day 10 the
 * client is flagged to the coach, and past three weeks an automated message is
 * an app shouting into an empty room. That last silence is deliberate and is
 * the rung most systems get wrong.
 */
const QUIET_RUNGS: Array<{ day: number; kind: ReminderKind }> = [
  { day: 4, kind: 'quiet_4d' },
  { day: 7, kind: 'quiet_7d' },
]

/**
 * The ladder for somebody who has joined and never trained at all.
 *
 * THIS USED TO BE NOBODY'S JOB. The quiet ladder above deliberately skipped
 * anyone with no last-workout date, on the reasoning that the problem is
 * setup rather than motivation and therefore belongs to the coach, who is
 * told by the never_started status. That is a defensible design and the data
 * says it did not happen: of the ten people who have never logged a set, ten
 * had received no app message of any kind, and six had never heard from the
 * coach either. Three of those six had been paying for over two months.
 *
 * So the app says something now. Twice, early, and then it stops — past that
 * it genuinely is a conversation, not a notification.
 *
 * Day 2 rather than day 4, because this is not a lapse. Somebody who has
 * never started has nothing to pick back up, and the gap being closed is
 * between paying and beginning. Measured across everyone who ever did start
 * here, the median was about two weeks and the longest was fifty-nine days,
 * so two early nudges and silence is the honest shape: reach them inside the
 * window people actually arrive in, without chasing somebody for two months.
 */
const START_RUNGS: Array<{ day: number; kind: ReminderKind }> = [
  { day: 2, kind: 'get_started' },
  { day: 6, kind: 'still_not_started' },
]

/** Past this, a client who never began is the coach's conversation. */
export const START_CEILING_DAYS = 12

/** Past this, automated encouragement stops and it becomes the coach's call. */
export const QUIET_CEILING_DAYS = 10

/**
 * Consecutive unanswered weeks before the app stops asking for a check-in.
 *
 * The same reasoning as the quiet ceiling. After three ignored asks the answer
 * is not a fourth ask — the client is flagged `at_risk` to the coach after two
 * missed check-ins, and a human message or nothing is the honest choice from
 * there.
 */
export const CHECK_IN_GIVE_UP_WEEKS = 3

/** Has this client ignored the ask for too many weeks running? */
function tooManyMissed(client: ClientSnapshot, today: string): boolean {
  const weeks = new Set(client.checkInWeeks)
  let missed = 0
  // Walk back from the week that just ended.
  const cursor = new Date(`${mondayOf(today)}T00:00:00Z`)
  for (let i = 0; i < CHECK_IN_GIVE_UP_WEEKS; i++) {
    const key = cursor.toISOString().slice(0, 10)
    if (weeks.has(key)) return false
    missed++
    cursor.setUTCDate(cursor.getUTCDate() - 7)
  }
  return missed >= CHECK_IN_GIVE_UP_WEEKS
}

/**
 * Work out the one reminder this client is due, or null.
 *
 * `today` is a YYYY-MM-DD in the CLIENT's timezone, not the server's, so a
 * nudge lands on the right day for someone five hours off.
 */
export function dueReminder(client: ClientSnapshot, today: string): DueReminder | null {
  const { prefs } = client
  const weekday = new Date(`${today}T00:00:00Z`).getUTCDay() // 0 = Sunday

  // --- Never started at all ------------------------------------------------
  //
  // Counted from signup rather than from a last workout, because there isn't
  // one. See START_RUNGS for why this exists at all: the old comment here
  // said a client who had never trained belonged to the coach, and ten out of
  // ten of them had heard from nobody.
  //
  // The occurrence key is the signup date, which never changes, so each rung
  // claims once and a repeated run finds the claim taken — the same mechanism
  // the quiet ladder uses.
  //
  // Above the training-day branch on purpose. Both would fire for somebody
  // who has never trained, and "today is a training day" assumes a habit
  // that has not started yet. After two rungs this falls through to the
  // training-day reminder like everybody else.
  if (prefs.training && !client.lastWorkoutDate && client.signedUpAt) {
    const since = daysBetween(client.signedUpAt.slice(0, 10), today)
    const key = client.signedUpAt.slice(0, 10)
    if (since < START_CEILING_DAYS) {
      /* Nothing assigned. Three accounts are in this state, one of them for
         226 days, and the two messages above would be a lie to all three:
         both name a first session and both land them on a page with no
         program on it.

         Who fixes that depends on what they bought. A Blueprint client picks
         their own from the library, so there is something useful to say and
         one message saying it. A coached client's program is Anthony's work,
         he is already shown 'Needs a program' in red on his own list, and
         telling the client to go and pick one would be the app handing them
         the blame for work the coach owns — the same bug that had somebody
         reading 'joined 210 days ago, never trained'. So: silence to them,
         and it stays with him. */
      if (client.hasProgram) {
        const rung = [...START_RUNGS].reverse().find((r) => since >= r.day)
        if (rung) {
          return { userId: client.userId, kind: rung.kind, occurrenceKey: key, daysQuiet: since }
        }
      } else if (!client.coached && since >= START_RUNGS[0].day) {
        /* One message, not two: there is only one thing to say. The second
           rung would claim the same (kind, key) pair and be refused anyway,
           and relying on the database to swallow a duplicate is not the same
           as deciding not to send one. */
        return { userId: client.userId, kind: 'pick_a_program', occurrenceKey: key, daysQuiet: since }
      }
    }
  }

  // --- Today is a training day ---------------------------------------------
  //
  // Above the quiet ladder because it is the more specific statement: "you
  // train Tuesdays and it is Tuesday" beats "you have not trained for four
  // days". Silent when they already trained today, because a reminder to do
  // what you have just done is how an app teaches you to ignore it.
  if (prefs.training && client.trainingDays && client.trainingDays.includes(weekday)) {
    if (client.lastWorkoutDate !== today) {
      return {
        userId: client.userId,
        kind: 'training_day',
        occurrenceKey: today,
        daysQuiet: client.lastWorkoutDate ? daysBetween(client.lastWorkoutDate, today) : 0,
      }
    }
  }

  // --- The quiet ladder ----------------------------------------------------
  //
  // Only for somebody who HAS trained: this one refers to their last session,
  // so it needs there to have been one. The never-started case is handled
  // above.
  if (prefs.training && client.lastWorkoutDate) {
    const quiet = daysBetween(client.lastWorkoutDate, today)
    if (quiet < QUIET_CEILING_DAYS) {
      // The highest rung they have REACHED, not the one they land on exactly.
      //
      // `r.day === quiet` meant a rung only existed for one day. Miss that day
      // — a cron that does not run, a client whose local date rolls over
      // differently, a run that fails and retries tomorrow — and the nudge is
      // gone for good rather than late. With a once-daily job that is a real
      // chance of silence every time.
      //
      // Sending once per quiet spell instead: the occurrence key is the last
      // workout date, which is fixed for as long as they stay quiet, and each
      // rung claims under its own kind. So day 4 sends quiet_4d, days 5 and 6
      // find the claim taken, day 7 sends quiet_7d, and days 8 and 9 are quiet
      // again.
      const rung = [...QUIET_RUNGS].reverse().find((r) => quiet >= r.day)
      if (rung) {
        return {
          userId: client.userId,
          kind: rung.kind,
          occurrenceKey: client.lastWorkoutDate,
          daysQuiet: quiet,
        }
      }
    }
  }

  // --- The weekly summary --------------------------------------------------
  //
  // Monday morning, and ONLY when there is something to compare against.
  //
  // "Here is what you did" is a report and goes unread; "four sessions, your
  // best week yet" is news. A client with no sessions in either week gets
  // nothing at all — telling someone who did not train that they did not train
  // is the guilt message this whole ladder exists to avoid, and the quiet
  // rungs above already have them covered.
  if (prefs.progress && weekday === 1) {
    // Only when they actually trained. Nothing to celebrate and nothing to
    // compare means nothing to send.
    if ((client.sessionsThisWeek ?? 0) > 0) {
      return {
        userId: client.userId,
        kind: 'weekly_summary',
        occurrenceKey: mondayOf(today),
        daysQuiet: 0,
      }
    }
  }

  // --- The weekly check-in -------------------------------------------------
  //
  // Only coached clients, because nothing asks a Blueprint client to check in
  // and reminding them to do something the product does not offer them is
  // worse than saying nothing.
  //
  // And only clients who have actually trained. Asking someone who has never
  // logged a session how their training week went is a question with no
  // answer, and simulating this against the live roster showed it firing twice
  // a week forever at a client 168 days into an Accelerator subscription with
  // no sessions at all. He needs a person, and the coach is already told.
  if (prefs.check_ins && client.coached && client.lastWorkoutDate && !tooManyMissed(client, today)) {
    const isSunday = weekday === 0
    const isMonday = weekday === 1
    if (isSunday || isMonday) {
      const week = mondayOf(today)
      if (!client.checkInWeeks.includes(week)) {
        return {
          userId: client.userId,
          kind: 'check_in_due',
          // Keyed by week AND by which of the two attempts this is, so Sunday
          // asks and Monday follows up — and neither can repeat.
          occurrenceKey: `${week}:${isSunday ? 'ask' : 'followup'}`,
          daysQuiet: 0,
        }
      }
    }
  }

  return null
}

/**
 * The Monday that owns a date, matching `weekOf()` in check-ins.
 *
 * On a Sunday the check-in being asked for is the week that is ENDING, not the
 * one about to start — which is the Monday six days back, not tomorrow.
 */
export function mondayOf(date: string): string {
  const d = new Date(`${date}T00:00:00Z`)
  const offset = (d.getUTCDay() + 6) % 7 // Monday = 0
  d.setUTCDate(d.getUTCDate() - offset)
  return d.toISOString().slice(0, 10)
}

/** Today's date in a client's own timezone, falling back to the server's. */
export function localDateFor(timezone: string | null, now: Date = new Date()): string {
  timezone = timezone || DEFAULT_TIMEZONE
  try {
    // en-CA gives YYYY-MM-DD, which is what every day-keyed table here uses.
    return new Intl.DateTimeFormat('en-CA', { timeZone: timezone }).format(now)
  } catch {
    return now.toISOString().slice(0, 10)
  }
}

/** The local hour for a client, so a reminder lands when they asked for it. */
/**
 * Where a client is, when nobody has said.
 *
 * Every one of the fourteen rows in production has a null timezone — nothing
 * in the app asks — so the old UTC fallback meant the 18:00 "evening" nudge
 * landed at 2pm Eastern for everyone. The coaching business and all its
 * clients are US Eastern, so that is the honest default until a client sets
 * their own.
 */
export const DEFAULT_TIMEZONE = 'America/New_York'

export function localHourFor(timezone: string | null, now: Date = new Date()): number {
  timezone = timezone || DEFAULT_TIMEZONE
  try {
    const h = new Intl.DateTimeFormat('en-GB', {
      timeZone: timezone,
      hour: '2-digit',
      hour12: false,
    }).format(now)
    const n = Number(h)
    return Number.isFinite(n) ? n % 24 : now.getUTCHours()
  } catch {
    return now.getUTCHours()
  }
}
