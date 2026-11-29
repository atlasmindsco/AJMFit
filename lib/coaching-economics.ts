/**
 * What an hour of Anthony's time is worth on each membership.
 *
 * WHY THIS IS A MODULE AND NOT A SPREADSHEET. The decision it informs — is
 * $99 a month for a weekly check-in worth doing — turns entirely on how long
 * a check-in takes, and nobody knows, because this product has never
 * delivered one. Zero check-ins have ever been submitted. Zero calls have
 * ever been booked. Sixteen messages have been sent in seven months across
 * eighteen accounts, nine of them by the coach, four of those on a single
 * catch-up day.
 *
 * So every minutes-per-client figure below is an ASSUMPTION, and the point of
 * putting it in code is that it is a named assumption with a number attached
 * rather than a feeling. Change the minutes, re-run, see what it does to the
 * hourly rate. When the service has actually been performed a few times,
 * replace the guesses with measurements and the conclusions move on their
 * own.
 *
 * The one thing here that is NOT an assumption is the Stripe fee.
 */

/** Stripe's standard US card rate. The only hard number in this file. */
export const STRIPE_PERCENT = 0.029
export const STRIPE_FIXED = 0.3

/** Weeks in an average month. Four is wrong by 8% and that matters here. */
export const WEEKS_PER_MONTH = 4.345

export interface ServiceCommitment {
  /** Minutes, each week, reading what they logged and replying in writing. */
  writtenCheckInMinutes: number
  /** Minutes of live call each week — video check-in, not training. */
  weeklyCallMinutes: number
  /** Minutes of live training each week. */
  liveTrainingMinutes: number
  /** Minutes a month rebuilding or adjusting the program. */
  monthlyProgrammingMinutes: number
  /** Minutes a month of messages, form review and everything unscheduled. */
  monthlyAdHocMinutes: number
}

export interface TierEconomics {
  /** What the client pays each month. */
  price: number
  /** After Stripe takes its cut. */
  net: number
  /** Hours of the coach's month this one client commits him to. */
  hours: number
  /** What that works out to per hour of his time. */
  perHour: number
  /** How many of this client he could carry, given a monthly hour budget. */
  capacity: number
  /** Revenue if he filled his month entirely with this membership. */
  capacityRevenue: number
}

/** What Stripe leaves behind on one monthly charge. */
export function netOfFees(price: number): number {
  if (!Number.isFinite(price) || price <= 0) return 0
  return Math.round((price * (1 - STRIPE_PERCENT) - STRIPE_FIXED) * 100) / 100
}

/** Hours a month one client of this membership costs the coach. */
export function monthlyHours(c: ServiceCommitment): number {
  const weekly = c.writtenCheckInMinutes + c.weeklyCallMinutes + c.liveTrainingMinutes
  const minutes = weekly * WEEKS_PER_MONTH + c.monthlyProgrammingMinutes + c.monthlyAdHocMinutes
  return Math.round((minutes / 60) * 100) / 100
}

/**
 * The whole picture for one membership.
 *
 * `monthlyHourBudget` is how many hours the coach will actually give to
 * coaching in a month — not how many he is awake. Everything that is not
 * coaching (building programs for the library, the marketing site, answering
 * applications, his own training) comes out of the rest of the week.
 */
export function tierEconomics(price: number, c: ServiceCommitment, monthlyHourBudget: number): TierEconomics {
  const net = netOfFees(price)
  const hours = monthlyHours(c)
  const perHour = hours > 0 ? Math.round((net / hours) * 100) / 100 : net
  const capacity = hours > 0 ? Math.floor(monthlyHourBudget / hours) : Infinity
  return {
    price,
    net,
    hours,
    perHour,
    capacity,
    capacityRevenue: Number.isFinite(capacity) ? Math.round(capacity * net) : Infinity,
  }
}

/**
 * The question the $99 plan actually rests on.
 *
 * Given a price and everything else about the commitment, how long can the
 * weekly written check-in take before the membership drops below a target
 * hourly rate? This is the number to watch once real check-ins exist: the
 * day they routinely take longer than this, the plan is underpriced.
 */
export function checkInMinutesBudget(
  price: number,
  c: ServiceCommitment,
  targetPerHour: number
): number {
  const net = netOfFees(price)
  if (targetPerHour <= 0) return Infinity
  const affordableHours = net / targetPerHour
  const otherMinutes =
    (c.weeklyCallMinutes + c.liveTrainingMinutes) * WEEKS_PER_MONTH +
    c.monthlyProgrammingMinutes +
    c.monthlyAdHocMinutes
  const left = affordableHours * 60 - otherMinutes
  if (left <= 0) return 0
  return Math.round((left / WEEKS_PER_MONTH) * 10) / 10
}

/**
 * The proposed commitments, written out so they can be argued with.
 *
 * Each number is a guess at what the plan as described would really take.
 * None is measured. They are deliberately not generous: a check-in that means
 * reading somebody's logged week and writing something specific about it is
 * not a five-minute job, and pretending otherwise is how a coach ends up
 * working for nothing.
 */
export const PROPOSED: Record<'blueprint' | 'momentum' | 'accelerator' | 'full-experience', { price: number; commitment: ServiceCommitment }> = {
  blueprint: {
    price: 19.97,
    commitment: {
      writtenCheckInMinutes: 0,
      weeklyCallMinutes: 0,
      liveTrainingMinutes: 0,
      monthlyProgrammingMinutes: 0,
      /* Not zero. Blueprint promises messaging Monday to Friday, and a
         question answered is still time spent even when no plan calls it
         coaching. */
      monthlyAdHocMinutes: 10,
    },
  },
  momentum: {
    /* $154, set 29 Nov 2026, and chosen rather than guessed: it is the price
       at which a measured 25-minute check-in clears $60 an hour. At $99 the
       same plan paid $38.64, which was the worst-paid thing in the business.
       It also fixes the ladder. $19.97 to $397 was a 20x step with nothing in
       it; $19.97 / $154 / $249 / $697 is a shape somebody can choose from.
       WHAT IT BUYS IS A HARDER SELL, and that is the honest cost of the
       decision. At $99 the comparison was Kickoff at $95. At $154 it is
       Future at $149-199 and Trainwell at $99-149, both of which give far
       more contact than one written check-in a week. The thing that has to
       carry the difference is that the coach is Anthony rather than whoever
       a marketplace assigns. */
    price: 154,
    commitment: {
      /* MEASURED, NOT GUESSED — 29 Nov 2026. Anthony timed a written
         check-in at 25 minutes. This was 15 when it was a guess, and the
         guess flattered the plan badly:

           10 min  $68.94/hour
           15 min  $54.76/hour   <- the guess
           25 min  $38.64/hour   <- the truth

         At the measured figure, $99 a month is the worst-paid thing in the
         business: below Accelerator's $54.88, below Full Experience's
         $61.06, and less than half the $87.54 Accelerator earns at its
         current $397. To clear $60 an hour the plan needs about $154 a
         month; to match Accelerator's current rate it needs about $223,
         which runs into Accelerator itself.
         So a 25-minute check-in is not a $99 product. Either the price
         moves, the check-in gets shorter, or it goes fortnightly. That is a
         decision for Anthony and it is written up rather than taken. */
      writtenCheckInMinutes: 25,
      weeklyCallMinutes: 0,
      liveTrainingMinutes: 0,
      monthlyProgrammingMinutes: 20,
      monthlyAdHocMinutes: 20,
    },
  },
  accelerator: {
    price: 249,
    commitment: {
      writtenCheckInMinutes: 0,
      weeklyCallMinutes: 40,
      liveTrainingMinutes: 0,
      monthlyProgrammingMinutes: 30,
      /* Form video review is the expensive promise here: watching a lift and
         writing something useful about it is not quick. */
      monthlyAdHocMinutes: 60,
    },
  },
  'full-experience': {
    price: 697,
    commitment: {
      writtenCheckInMinutes: 0,
      weeklyCallMinutes: 40,
      liveTrainingMinutes: 90,
      monthlyProgrammingMinutes: 40,
      monthlyAdHocMinutes: 60,
    },
  },
}
