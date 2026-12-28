import type { ExerciseSession } from '@/lib/workout'

/**
 * Progression rules for the Blueprint program library.
 *
 * The model is double progression, chosen because it needs no training max, no
 * percentage tables and no testing session — a self-guided client can follow it
 * unsupervised, which is the constraint that matters for this tier.
 *
 * What changed in October 2026: the engine used to see exactly one past session
 * per exercise. That is enough to say "beat this" and nothing else. It could
 * not tell a first stall from a fourth, could not see a lift sliding backwards,
 * and had no answer except "stay and push reps" for everything that went wrong.
 *
 * The consequence was measurable rather than theoretical. Across every exercise
 * any client had repeated, seven had gone DOWN over weeks and nothing noticed —
 * one main lift fell from 90 lb to 60 lb across nine sessions while the app
 * kept printing the same encouraging sentence.
 *
 * It now reads the last six sessions and can say: repeat it, cut back and
 * rebuild, change the exercise, or take a day. Every threshold is deliberately
 * slow. Crying plateau at someone who slept badly is how a client learns to
 * ignore the app.
 */

export type ProgressionGoal = 'strength' | 'muscle' | 'lean_out'

/** Training age. Changes how fast load moves and how long before a stall counts. */
export type ExperienceLevel = 'beginner' | 'intermediate' | 'advanced'

export interface GoalProgression {
  /** One line the client sees on their program. */
  rule: string
  /** How hard to push a working set. */
  effort: string
}

export const PROGRESSION: Record<ProgressionGoal, GoalProgression> = {
  strength: {
    rule: 'Hit every prescribed rep on all sets, then add weight next session.',
    effort: 'Leave 1–2 reps in reserve on working sets. Never grind to failure on the main lifts.',
  },
  muscle: {
    rule: 'Work to the top of the rep range on every set, then add weight and start again at the bottom.',
    effort: 'Take working sets to 1–3 reps in reserve. The last rep should be hard, not a grind.',
  },
  lean_out: {
    rule: 'Hold the weight and beat your reps or your rest time before you add load.',
    effort: 'Stop 2–3 reps short of failure. The goal is quality work you can repeat.',
  },
}

/**
 * How experience changes the numbers.
 *
 * Three levers only: how big a jump, how many good sessions before it, and how
 * many flat sessions before we call it. An advanced lifter adding 5 lb a week
 * to their bench for a year would be benching 400 — when their progress slows,
 * that is the sport working correctly, not a problem to solve.
 */
interface LevelRules {
  upperIncrementLb: number
  lowerIncrementLb: number
  /** Sessions at the top of the range before load goes up. */
  sessionsAtTopToAdd: number
  /** Flat or declining sessions before we call it a stall. */
  stallAfter: number
}

const LEVELS: Record<ExperienceLevel, LevelRules> = {
  beginner: { upperIncrementLb: 5, lowerIncrementLb: 10, sessionsAtTopToAdd: 1, stallAfter: 3 },
  intermediate: { upperIncrementLb: 5, lowerIncrementLb: 10, sessionsAtTopToAdd: 1, stallAfter: 4 },
  advanced: { upperIncrementLb: 2.5, lowerIncrementLb: 5, sessionsAtTopToAdd: 2, stallAfter: 6 },
}

/**
 * A jump this big, as a share of what they are lifting, earns extra patience.
 *
 * The increments above are flat pounds, and a flat pound is a different
 * exercise depending on the bar. Measured against the 1,371 sets clients have
 * actually logged: +5 on a 125 lb bench is 4%, and +5 on a 20 lb lateral
 * raise is 25%. Thirty-two of the sixty exercises clients log would get a
 * jump worth more than a tenth of the weight in their hands.
 *
 * So the LIFT decides the patience, not the lifter. A client cannot answer
 * "how experienced are you" in a way the app can trust — three features have
 * already broken on self-reported fields nobody fills in — but "how big is
 * this jump for you" is measured from what they just lifted.
 */
const BIG_JUMP = 0.1
const MODERATE_JUMP = 0.05

/**
 * Dumbbells come in fives, per hand.
 *
 * A 10 lb jump on a dumbbell lift is not a jump, it is skipping a rung: the
 * next pair up IS +5 each. Dumbbell Lunges sit at a 25 lb median in the logs,
 * so the old +10 was a 40% overload in one step — the largest single error in
 * this file.
 *
 * Read off the name rather than the library's equipment field, which this
 * module cannot reach. Unlike a bench, which is implicit and invisible, an
 * exercise called "Dumbbell Lunges" is telling you what is in the client's
 * hands.
 */
// Just the word. A "|db" alternative was meant to carry a word boundary and
// the escape turned into a literal control character on its way into the
// file, which is its own argument for keeping this simple.
const DUMBBELL = /dumbbell/i

/** Consecutive declining sessions before we cut the load and rebuild. */
const DECLINE_BEFORE_CUTBACK = 3
/** How much to take off when rebuilding. */
const CUTBACK_FRACTION = 0.1
/** A layoff longer than this softens the next session's targets. */
/**
 * Extra flat sessions required before calling a stall when nobody said how
 * hard it felt.
 *
 * The stall branch required `rir <= 1` — proof they were working hard. RIR is
 * recorded on 56 of 1,371 sets, four per cent, so in practice the branch
 * never fired and a client grinding the same weight for two months was told
 * to keep pushing toward the top of the range forever. The fifth feature
 * gated on a field nobody fills in.
 *
 * Without the rating we cannot tell a stall from coasting, so we wait longer
 * rather than not at all. Six flat sessions at the same weight is a stall
 * whatever the effort was.
 */
const STALL_PATIENCE_WITHOUT_RIR = 2

/**
 * When a comeback stops being a continuation.
 *
 * Exported because the home screen has to agree with this. It greets a
 * returning client, and it used to say "start where you left off — the
 * weights are still there" from seven days onward, while this file quietly
 * took 10% off at fourteen and 15% at twenty-eight. Somebody back after a
 * month was promised their old numbers on one screen and handed a deload on
 * the next. Two sources, and the friendlier one was the dangerous one.
 */
export const LAYOFF_DAYS = 14
export const LONG_LAYOFF_DAYS = 28

/**
 * Did onboarding actually tell us anything about training age?
 *
 * `experienceFrom` falls back to 'beginner' when it knows nothing, which is the
 * right call for load increments — guessing small is safe. It is the wrong call
 * for hiding features, and that distinction got lost: gating the intensity
 * panel on `level !== 'beginner'` hid drop sets, rest-pause and partials from
 * every client on the platform, because all nine have null experience answers.
 *
 * Absence of evidence is not evidence. Anything that takes a tool AWAY asks
 * this first.
 */
export function experienceKnown(
  experience: string | undefined | null,
  yearsTraining: string | number | undefined | null
): boolean {
  const years = Number(yearsTraining)
  if (yearsTraining != null && yearsTraining !== '' && Number.isFinite(years) && years > 0) return true
  return (
    experience === 'consistent' ||
    experience === 'returning' ||
    experience === 'new' ||
    // The quiz's vocabulary. All three are answers somebody gave, so all
    // three count as knowing. 'some' and 'experienced' previously read as
    // unknown, which meant a person who had just told us they have trained
    // for years was treated as somebody who had said nothing.
    experience === 'some' ||
    experience === 'experienced'
  )
}

/** Map whatever onboarding collected onto a training age. */
export function experienceFrom(
  experience: string | undefined | null,
  yearsTraining: string | number | undefined | null
): ExperienceLevel {
  const years = Number(yearsTraining)
  if (Number.isFinite(years)) {
    if (years >= 2) return 'advanced'
    if (years >= 0.5) return 'intermediate'
    if (years > 0) return 'beginner'
  }
  if (experience === 'consistent') return 'intermediate'
  if (experience === 'returning') return 'beginner'

  /* The find-my-plan quiz asks the same thing in a third vocabulary.
   *
   * lib/assessment.ts uses 'new' | 'some' | 'experienced', and without these
   * cases every one of them fell through to beginner -- so somebody who
   * answered "Years of it" was handed a novice's load increments.
   *
   * The mapping comes from what the question ASKS, not from what the values
   * are called, and the two disagree. 'some' reads like "some experience",
   * which sounds intermediate; the prompt offers it as "On and off for a
   * while", which is the returning case and belongs on beginner increments.
   * Somebody training on and off has not accumulated the consistent practice
   * intermediate assumes. 'experienced' is offered as "Years of it", which is
   * the years >= 2 branch above, so it lands on advanced -- and note that is
   * the CONSERVATIVE direction for load: advanced takes 2.5 lb steps where
   * beginner takes 5, and waits two sessions at the top instead of one.
   */
  if (experience === 'experienced') return 'advanced'
  if (experience === 'some') return 'beginner'
  return 'beginner'
}

/** "12-15" -> {min:12,max:15}; "8" -> {min:8,max:8}. */
export function parseRepRange(reps: string): { min: number; max: number } | null {
  const m = String(reps ?? '').match(/(\d+)\s*(?:[-–]\s*(\d+))?/)
  if (!m) return null
  const min = parseInt(m[1], 10)
  const max = m[2] ? parseInt(m[2], 10) : min
  if (!Number.isFinite(min)) return null
  return { min, max }
}

/** Upper-body lifts take smaller jumps than lower-body ones. */
function isLowerBody(exerciseName: string): boolean {
  return /squat|deadlift|lunge|leg press|hip thrust|calf|leg curl|leg extension|glute|split squat|step.?up/i.test(
    exerciseName
  )
}

/**
 * Enough of a library record to tell what loads an exercise.
 *
 * Deliberately one field. This module takes a function rather than importing
 * the catalog because the catalog is a 2 MB JSON file the server has no reason
 * to parse, and because every caller that cares already holds a lookup for its
 * own purposes.
 */
export interface EquipmentLookup {
  (exerciseName: string): { equipment: string } | null
}

/**
 * Movements loaded by the body rather than by a bar.
 *
 * Used to catch a client typing their bodyweight into a load field, which has
 * already happened: an Inverted Row logged at 160 lb and a Floor Glute-Ham
 * Raise at 158 lb, both of them the client's own weight, now sitting in their
 * personal-record history.
 *
 * Measured across all 327 sets logged on `body only` exercises: the MEDIAN
 * load is 101% of the client's bodyweight, and the 25th percentile is 100%.
 * Typing your bodyweight into the load box is not an edge case here, it is
 * what most of this data is.
 */
export function isBodyweightMovement(
  exerciseName: string,
  lookup?: EquipmentLookup | null
): boolean {
  /* THE FIELD FIRST, WHERE THERE IS ONE.
   *
   * This module's comment used to say it "cannot reach" the library, so it
   * matched names. Measured against the 85 exercises the 68 programs
   * prescribe, the regex gets two kinds of thing wrong:
   *
   *   MISSES 8 tagged `body only` — Air Bike, Carioca Quick Step, Dead Bug,
   *   Knee Tuck Jump, Lateral Bound, Linear Acceleration Wall Drill, Russian
   *   Twist, Trail Running/Walking. No name pattern reaches that list, and
   *   hand-extending one is how it got here.
   *
   *   AND CLAIMS ONE IT SHOULD NOT: `Barbell Glute Bridge` matches "bridge",
   *   and the field says `barbell`. It is prescribed in three programs, and
   *   loadLabel(null, 'Barbell Glute Bridge') returns "Bodyweight" today —
   *   the app telling somebody a barbell lift needs no weight, which is the
   *   exact failure tools/verify-load-label.ts exists to prevent.
   *
   * So the field decides when the caller can supply one, and the regex is the
   * fallback for a name the library does not hold — a swapped-in exercise, or
   * a row older than the catalog. */
  const lib = lookup?.(exerciseName)
  if (lib) return lib.equipment === 'body only'

  // `dip\b` missed every dip in the library, because they are all named in
  // the plural: "Dips - Triceps Version", "Dips - Chest Version". The word
  // boundary after "dip" cannot match the "s". Caught by verify-load-label,
  // which asked for the label on each bodyweight movement by its real name.
  return /pull.?up|chin.?up|push.?up|dips?\b|inverted row|glute.?ham|bridge|plank|sit.?up|crunch|air squat|burpee|mountain climber|hanging|bodyweight/i.test(
    exerciseName
  )
}

export type Verdict =
  | 'first_time'
  | 'add_load'
  | 'push_reps'
  | 'repeat'
  | 'cut_back'
  | 'change_exercise'
  | 'returning'

export interface NextTarget {
  verdict: Verdict
  /** Short instruction for this exercise today. */
  text: string
  /** True when last session earned a load increase. Drives the highlight. */
  addLoad: boolean
  /** True when this needs the client's attention rather than congratulation. */
  attention: boolean
  /** Suggested working load, when there is one. */
  suggestedWeight: number | null
  /**
   * Suggested reps for the first working set.
   *
   * Exists so the set row can arrive filled in. The advice sentence has always
   * carried this number in words — "go up to 185 and start again at 8" — and
   * the client then typed 185 and 8 by hand into two boxes. Saying it twice,
   * once in prose and once in the field, costs nothing; making them transcribe
   * it costs four taps a set.
   */
  suggestedReps: number | null
}

export interface TargetContext {
  goal: ProgressionGoal
  level: ExperienceLevel
  /** Days since this exercise was last trained. */
  daysSinceLast?: number
  /** Used to spot a bodyweight figure sitting in a load field. */
  bodyWeightLb?: number | null
  /**
   * The exercise library, so the bodyweight guard can read a field instead of
   * matching a name.
   *
   * Optional, and the guard falls back to the name regex without it rather
   * than going silent — unlike the equipment check in lib/program-health.ts,
   * because here the fallback is the behaviour that shipped and has been
   * mostly right, not a worse guess than nothing.
   */
  lookup?: EquipmentLookup | null
  /*
   * Today's readiness, already reduced to a decision by
   * lib/readiness-progression.ts, which is the only file allowed to turn how
   * somebody feels into a change of advice.
   *
   * A PLAIN SHAPE RATHER THAN THE VERDICT ITSELF, so this file goes on
   * importing nothing but a type and a verifier can still drive it with
   * invented numbers. It also means this file cannot grow a second opinion
   * about what a readiness score means.
   *
   * Absent or null changes nothing, which is the path 17 of 18 clients take.
   */
  holdIncrease?: { why: string } | null
}

/**
 * Whether a recorded load on a bodyweight movement is really the client's own
 * weight rather than added plates.
 *
 * Checked when READING history, not only when typing. hugo has an Inverted Row
 * and a Floor Glute-Ham Raise recorded at roughly his bodyweight, and without
 * this the engine reads those as loads and cheerfully says "go up to 165 lbs"
 * on a movement with no bar. Guarding the input stops new bad rows; this stops
 * the rows already there from producing nonsense advice.
 */
export function loadIsActuallyBodyweight(
  exerciseName: string,
  weight: number,
  bodyWeightLb: number | null | undefined,
  lookup?: EquipmentLookup | null
): boolean {
  const confirmed = lookup?.(exerciseName)?.equipment === 'body only'
  if (!isBodyweightMovement(exerciseName, lookup)) return false

  /* NO WEIGHT ON RECORD USED TO MEAN NO PROTECTION.
   *
   * This returned false without a bodyweight, and only 5 of 18 clients have
   * one. The live consequence: a client with `Push-Ups - Close Triceps
   * Position` logged at 230 lb and no weight on file is being told to go up
   * to 235 lbs on a push-up.
   *
   * So when the LIBRARY confirms there is no bar on this movement and we
   * cannot check the number against anything, progress the reps instead.
   * Measured cost: 4 (client, exercise) pairs, and three of them are the
   * junk rows this is about — a Plank at 1 lb, a Butt Lift at 10 lb, a Plank
   * at 45 lb. Nobody doing real weighted dips loses anything, and recording a
   * bodyweight restores load progression for anyone who did.
   *
   * Only on the FIELD, never on the regex. A regex match with no bodyweight
   * to check against is two guesses stacked on each other. */
  if (bodyWeightLb == null || bodyWeightLb <= 0) return confirmed

  if (Math.abs(weight - bodyWeightLb) <= 12) return true

  /* AND A FLOOR, WHEN THE LIBRARY CONFIRMS THERE IS NO BAR, because the
   * window above is defeated by its own tolerance the moment the junk figure
   * drifts.
   *
   * Found by replaying this engine over real history for brief section 24.
   * hugo has `Butt Lift (Bridge)` and `Single Leg Glute Bridge`, both marked
   * `body only` in the library, logged with his own bodyweight in the load
   * field — and the figure CLIMBS, because he retypes a rounder number each
   * month: 158, 160, 165, 170, 195, 210, against the 158 on his profile. The
   * window held until 195, where the gap reached 37 lb, and then the engine
   * read it as a genuine load and advised "add_load -> 200 lb" on a glute
   * bridge. The guard did not fail because the rule was wrong; it failed
   * because a stale bodyweight plus a drifting typo walks straight out of a
   * fixed window.
   *
   * So on a movement the library CONFIRMS has no bar, a figure at or above
   * the client's own bodyweight is their bodyweight. Nobody adds their entire
   * bodyweight again to a bridge. This cannot touch the weighted-dip case the
   * tolerance was protecting: added load is 25, 45, 90 lb, all far below the
   * floor, and the two cases in tools/verify-progression.ts pin exactly that.
   *
   * The 120-lb-on-a-185-lb-client case below the floor is still missed, and
   * is still left alone for the reason given when it was written: every
   * share-of-bodyweight threshold that catches it also suppresses a real
   * 100 lb weighted dip. */
  if (confirmed && weight >= bodyWeightLb - 12) return true

  return false
}

/**
 * What this client should aim for on this exercise today.
 *
 * `history` is newest-first. Returns null only for work that has no load to
 * progress — conditioning and mobility are prescribed in minutes and are
 * handled by their own model, not this one.
 */
export function nextTarget(
  exerciseName: string,
  reps: string,
  ctx: TargetContext,
  history: ExerciseSession[] | undefined
): NextTarget | null {
  if (/min|sec|hour|km|mile/i.test(String(reps ?? ''))) return null
  const range = parseRepRange(reps)
  if (!range) return null

  const sessions = (history ?? []).filter((s) => s && s.topWeight > 0 && s.topReps > 0)
  const rules = LEVELS[ctx.level]
  // A lower-body DUMBBELL lift takes the upper-body increment, because five
  // pounds a hand is the smallest step the rack allows. See DUMBBELL above.
  const jump =
    isLowerBody(exerciseName) && !DUMBBELL.test(exerciseName)
      ? rules.lowerIncrementLb
      : rules.upperIncrementLb
  // Dumbbells round to fives for the same reason; a barbell to 2.5.
  const loadStep = DUMBBELL.test(exerciseName) ? 5 : 2.5

  if (sessions.length === 0) {
    return {
      verdict: 'first_time',
      addLoad: false,
      attention: false,
      suggestedWeight: null,
      suggestedReps: range.min,
      /**
       * A procedure, not an estimate.
       *
       * This used to read "pick a weight you could do about N reps with",
       * which asks somebody to simulate a set they have never performed. An
       * experienced lifter can do that; a true beginner cannot, and they are
       * the one being asked — it is the only guidance in this app that can
       * injure a person, aimed at the client least able to judge it.
       *
       * Starting light cannot hurt anyone. The error case is one easy set.
       */
      text: `First time here. Start light — lighter than you think. Finish the set, and if it felt easy, go up next set.`,
    }
  }

  const last = sessions[0]

  /*
   * THE LOAD IN THE FIELD IS THEIR OWN BODYWEIGHT -- HANDLED FIRST.
   *
   * This guard already existed, and it ran in exactly one branch: the one
   * that fires when an increase has been EARNED. Every other branch handed
   * last.topWeight straight back as the suggestion, which on these rows is
   * the client's bodyweight. The box then proposed it, the client tapped Log
   * Set, and the number wrote itself back for the next session to suggest
   * again.
   *
   * That loop is visible in the data: 321 sets across 4 clients that this
   * guard identifies, 65 of them Chin-Ups averaging 165 lb, one client's
   * figure drifting 148 -> 170 as his own weight moved. They carry 1,089,380
   * lb of 2,904,024 total volume -- 37% -- and ten of them reached a personal
   * record: "Decline Push-Up 170 lb x 40", "Push-Ups, Close Triceps 235 lb
   * x 15", "Butt Lift (Bridge) 210 lb x 30".
   *
   * So the question is asked ONCE, here, before any branch can quote the
   * number. Below this line no advice names a load, because on these rows
   * there is no load to name.
   */
  if (loadIsActuallyBodyweight(exerciseName, last.topWeight, ctx.bodyWeightLb, ctx.lookup)) {
    return bodyweightTarget(range, last, ctx.daysSinceLast ?? 0, consecutiveDeclines(sessions))
  }

  // --- Coming back from a layoff outranks everything else -------------------
  //
  // Handing someone the same targets they left on, a month later, is how a
  // comeback session becomes an injury. Strength holds up for a couple of
  // weeks; past that it does not.
  const away = ctx.daysSinceLast ?? 0
  if (away >= LAYOFF_DAYS) {
    const off = away >= LONG_LAYOFF_DAYS ? 0.15 : 0.1
    const target = roundLoad(last.topWeight * (1 - off))
    return {
      verdict: 'returning',
      addLoad: false,
      attention: false,
      suggestedWeight: target,
      suggestedReps: range.min,
      text: `Welcome back — it's been ${Math.round(away / 7)} weeks. Start around ${target} lbs today and build back up. It'll come back faster than you think.`,
    }
  }

  // --- Going backwards, repeatedly ------------------------------------------
  const declining = consecutiveDeclines(sessions)
  if (declining >= DECLINE_BEFORE_CUTBACK) {
    const target = roundLoad(last.topWeight * (1 - CUTBACK_FRACTION))
    return {
      verdict: 'cut_back',
      addLoad: false,
      attention: true,
      suggestedWeight: target,
      suggestedReps: range.min,
      text: `This one's slipped ${declining} sessions running. Drop to ${target} lbs and build back up — that clears it faster than grinding the same weight.`,
    }
  }

  // --- Genuinely stuck, and working hard for it -----------------------------
  // Stuck means no more weight AND no more reps. Flat weight on its own is
  // what double progression looks like while it is working.
  const flat = stalledSessions(sessions)
  const workingHard = last.rir != null && last.rir <= 1
  // Nobody said how hard it felt, which is the normal case. Wait longer
  // rather than never calling it at all.
  const stallAt = workingHard ? rules.stallAfter : rules.stallAfter + STALL_PATIENCE_WITHOUT_RIR
  if (flat >= stallAt) {
    return {
      verdict: 'change_exercise',
      addLoad: false,
      attention: true,
      suggestedWeight: last.topWeight,
      suggestedReps: last.topReps,
      // Only claim they were working hard if they actually said so. With no
      // rating on record the honest sentence is about the weight, not the
      // effort — the app does not know how hard it felt.
      text: workingHard
        ? `${flat} sessions at ${last.topWeight} lbs and you're giving it everything. Time to swap this for something similar — a fresh movement usually gets things moving again.`
        : `${flat} sessions stuck at ${last.topWeight} lbs. Swap this for something similar — a fresh movement usually gets things moving again.`,
    }
  }

  // --- Earned the increase --------------------------------------------------
  const atTop = sessionsAtTopOfRange(sessions, range.max)
  const needed = sessionsBeforeAdding(rules.sessionsAtTopToAdd, jump, last.topWeight)

  // The bodyweight case used to be caught here, and only here. It is handled
  // above now, before any branch can quote the number -- see bodyweightTarget.

  if (atTop >= needed) {
    const target = roundLoad(last.topWeight + jump, loadStep)

    /*
     * THE SAME ADVICE, FOR THE FOURTH TIME, IS NOT ADVICE.
     *
     * Everything below this is correct and has been correct every week for
     * three months on one client's ten exercises, which is how it was found:
     * replaying the engine over real history for brief section 24 showed 143
     * named load increases and 27 taken. The sentence was right. Repeating it
     * unchanged while the client worked further and further outside the
     * prescription was not.
     *
     * Note what this does NOT assume. It makes no claim about why the weight
     * is not moving -- not equipment, not effort, not strength. All it knows
     * is that the app has said this three times and nothing changed, which is
     * the point at which a coach would stop saying it too and ask a question
     * instead.
     *
     * `change_exercise` rather than a verdict of its own, because that is
     * genuinely the decision in front of them and because the coach surface in
     * lib/coach-signals.ts already routes that verdict to a human, which this
     * needs. The reps are reported back to the client as the evidence, since
     * "you are doing 35 of a prescribed 15" is the part they can see is true.
     */
    if (timesIncreaseDeclined(sessions, range.max, needed) >= REPEATS_BEFORE_ACCEPTING_DECLINED) {
      return {
        verdict: 'change_exercise',
        addLoad: false,
        attention: true,
        // Their current load, not the target they have not been taking: the
        // box should prefill with something true.
        suggestedWeight: last.topWeight,
        suggestedReps: range.max,
        text: `You've been at ${last.topWeight} lbs here for a while and you're well past ${range.max} reps, so adding more reps isn't doing much now. This one needs a change rather than another rep — message Anthony and he'll sort it.`,
      }
    }

    /*
     * RECOVERY, AND IT ONLY EVER HOLDS BACK.
     *
     * The increase has been earned by the sets -- that is settled above and
     * is not revisited here. All this does is decline to spend it today,
     * when the client has reported pain or a poor morning.
     *
     * IT SITS AT THE add_load RETURN ON PURPOSE, the only place in this
     * function that asks for more weight. It cannot reach cut_back,
     * change_exercise, push_reps, repeat, first_time or returning, so no
     * readiness answer can ever make a session harder, and a verdict that
     * already needs attention keeps its own words.
     *
     * The earned increase is still named, and the decision is handed back
     * rather than taken. The program has not changed: the brief is explicit
     * that the app must not rewrite somebody's program on its own, and
     * holding one day's suggestion is not rewriting it.
     */
    if (ctx.holdIncrease) {
      return {
        verdict: 'repeat',
        addLoad: false,
        attention: false,
        // Their current load: what the box should prefill with if they
        // take this advice.
        suggestedWeight: last.topWeight,
        suggestedReps: range.max,
        text: `You earned ${target} lbs here, but ${ctx.holdIncrease.why}. Stay at ${last.topWeight} and finish every set. If the first working set moves well, the increase is still there next time.`,
      }
    }

    return {
      verdict: 'add_load',
      addLoad: true,
      attention: false,
      suggestedWeight: target,
      suggestedReps: range.min,
      text:
        range.min === range.max
          ? `You hit all ${range.max}s last time — go up to ${target} lbs.`
          : `You topped the range last time — go up to ${target} lbs and start again at ${range.min}.`,
    }
  }

  // --- Sliding, but not far enough to act on --------------------------------
  //
  // One or two sessions down is not a stall and gets no alarm, but telling
  // someone to "push toward 12" while they are going backwards ignores what is
  // actually in front of them. Run the same weight back instead.
  if (declining >= 1) {
    return {
      verdict: 'repeat',
      addLoad: false,
      attention: false,
      suggestedWeight: last.topWeight,
      suggestedReps: last.topReps,
      text:
        declining === 1
          ? `Last time was a bit down on the one before. Run ${last.topWeight} lbs back — everyone has an off day.`
          : `${last.topWeight} lbs again today. Two sessions have come in under, so let's match it before pushing on.`,
    }
  }

  // --- Still climbing -------------------------------------------------------
  return {
    verdict: 'push_reps',
    addLoad: false,
    attention: false,
    suggestedWeight: last.topWeight,
    suggestedReps: Math.min(range.max, last.topReps + 1),
    text:
      range.min === range.max
        ? `Stay at ${last.topWeight} lbs and get all ${range.max}s. Lowest set last time was ${last.lowestReps}.`
        : `Stay at ${last.topWeight} lbs and push toward ${range.max}. Lowest set last time was ${last.lowestReps}.`,
  }
}

/**
 * Advice for a movement whose recorded "load" is the client's own body.
 *
 * Same shape of decision as the main chain -- a layoff still matters, going
 * backwards still matters -- but nothing here prescribes or quotes a weight,
 * because there is no weight. "Run 165 lbs back" on a chin-up is not advice,
 * it is the app repeating a typo at somebody.
 *
 * suggestedWeight is null throughout. That is the whole point of this
 * function, and the workout screen must not demand a figure on these
 * movements or the client cannot log a chin-up at all -- the weight box in
 * app/studio/programs/page.tsx is optional here for exactly that reason.
 */
function bodyweightTarget(
  range: { min: number; max: number },
  last: ExerciseSession,
  away: number,
  declining: number
): NextTarget {
  if (away >= LAYOFF_DAYS) {
    return {
      verdict: 'returning',
      addLoad: false,
      attention: false,
      suggestedWeight: null,
      suggestedReps: Math.max(1, Math.round(last.topReps * 0.8)),
      text: `Welcome back — it's been ${Math.round(away / 7)} weeks. Stop a couple of reps short today and build back up.`,
    }
  }
  if (declining >= DECLINE_BEFORE_CUTBACK) {
    return {
      verdict: 'cut_back',
      addLoad: false,
      attention: true,
      suggestedWeight: null,
      suggestedReps: Math.max(1, Math.round(last.topReps * (1 - CUTBACK_FRACTION))),
      text: `This one's slipped ${declining} sessions running. Take the reps back a little and build up again — that clears it faster than grinding.`,
    }
  }
  if (declining >= 1) {
    return {
      verdict: 'repeat',
      addLoad: false,
      attention: false,
      suggestedWeight: null,
      suggestedReps: last.topReps,
      text: `Last time was a bit down on the one before. Match ${last.topReps} today — everyone has an off day.`,
    }
  }
  return {
    verdict: 'push_reps',
    addLoad: false,
    attention: false,
    suggestedWeight: null,
    suggestedReps: Math.min(range.max, last.topReps + 1),
    text: `Strong — you're on top of this one. Add a rep or two rather than weight, and leave the weight box empty unless you're holding a plate.`,
  }
}

/**
 * Round to something a client can actually load: 2.5 lb, a pair of 1.25s.
 *
 * This used to round to the nearest 5 above 100 lb, which silently destroyed
 * the whole advanced tier — a 2.5 lb jump from 100 rounded straight back to
 * 105, so an advanced lifter got the beginner's increment anyway. Any rounding
 * step coarser than the smallest increment eats that increment.
 */
function roundLoad(lb: number, step = 2.5): number {
  return Math.round(lb / step) * step
}

/**
 * How many sessions at the top of the range before the load moves.
 *
 * The experience table sets a floor; the size of the jump relative to the
 * weight in their hands can only raise it. A 4% jump on a bench goes up after
 * one good session exactly as it always did. A 25% jump on a lateral raise
 * waits for three.
 */
function sessionsBeforeAdding(base: number, jump: number, currentLoad: number): number {
  if (currentLoad <= 0) return base
  const share = jump / currentLoad
  if (share > BIG_JUMP) return Math.max(base, 3)
  if (share > MODERATE_JUMP) return Math.max(base, 2)
  return base
}

/**
 * How many sessions in a row got worse, walking back from the most recent.
 *
 * Worse means less total work, not just less weight: dropping from 135x10 to
 * 135x7 is a decline even though the load is unchanged.
 */
function consecutiveDeclines(sessions: ExerciseSession[]): number {
  let n = 0
  for (let i = 0; i < sessions.length - 1; i++) {
    const now = sessions[i].topWeight * sessions[i].topReps
    const before = sessions[i + 1].topWeight * sessions[i + 1].topReps
    if (now < before) n++
    else break
  }
  return n
}

/** How many recent sessions sat at the same top weight without beating it. */
function flatSessions(sessions: ExerciseSession[]): number {
  if (sessions.length === 0) return 0
  const w = sessions[0].topWeight
  let n = 0
  for (const s of sessions) {
    if (s.topWeight === w) n++
    else break
  }
  return n
}

/**
 * How many recent sessions made NO progress at all — not in weight, not in
 * reps.
 *
 * `flatSessions` compares the top weight only, which is the right measure for
 * "have they been at this load a while" and the wrong one for "are they
 * stuck". Double progression — the thing rep ranges exist to make possible —
 * looks exactly like a flat weight: 20 lb for eight reps, then ten, then
 * twelve, is a client getting stronger every single session.
 *
 * Gating the stall on flat WEIGHT alone would have told nine clients in the
 * live data to swap an exercise they were steadily improving at. Caught by
 * replaying all 1,371 logged sets through both versions before shipping.
 */
function stalledSessions(sessions: ExerciseSession[]): number {
  let n = 0
  for (let i = 0; i < sessions.length - 1; i++) {
    const now = sessions[i]
    const before = sessions[i + 1]
    const heavier = now.topWeight > before.topWeight
    const moreReps = now.topWeight === before.topWeight && now.topReps > before.topReps
    if (heavier || moreReps) break
    n++
  }
  // The loop counts gaps between sessions; the one at the near end is stuck
  // too, so a run of two gaps is three stuck sessions.
  return n === 0 ? 0 : n + 1
}

/** How many of the most recent sessions hit the top of the rep range. */
function sessionsAtTopOfRange(sessions: ExerciseSession[], max: number): number {
  let n = 0
  for (const s of sessions) {
    if (s.lowestReps >= max) n++
    else break
  }
  return n
}

/**
 * How many times this client has been told to add weight here and has not.
 *
 * The count above is deliberately blind to the load, which is right for
 * deciding whether an increase has been EARNED. It is useless for noticing
 * that the increase is not HAPPENING: it keeps counting while the weight sits
 * still, so the engine reads a client who has ignored twelve suggestions as a
 * client who has earned a thirteenth.
 *
 * This one is weight-aware. Sessions from the newest back, while the client is
 * both at the top of the range AND at the same load, are sessions where the
 * add-load advice was already on screen. Subtract the ones that earned the
 * first suggestion and what is left is the number of times it was declined.
 *
 * MEASURED, not guessed. Replaying this engine over every logged session for
 * brief section 24 found one client with ten exercises in this state. His
 * tricep extension reads 20 lb for thirty reps, then forty, then thirty-five,
 * against a prescription of twelve to fifteen, with this engine naming 25 lb
 * twelve sessions running.
 *
 * THE THING I FIRST GOT WRONG, recorded because the wrong version is the
 * tempting one: I assumed he could not make the jump, and started building an
 * equipment ceiling from onboarding so the engine would stop asking. His own
 * history refutes it. He has logged 110 lb on a stiff-legged dumbbell
 * deadlift, 80 lb on a dumbbell bench press, and 25 lb on three other lifts,
 * so a 25 lb pair is plainly within reach -- and a man doing thirty-five reps
 * at 20 lb is not failing at twelve reps at 25. He is not short of equipment.
 * On small isolation lifts he adds reps instead of weight, every week, and the
 * engine has never noticed it is being ignored.
 *
 * So this counts what can actually be observed -- the advice was given, the
 * weight did not move -- and makes no claim about why.
 */
function timesIncreaseDeclined(
  sessions: ExerciseSession[],
  max: number,
  earned: number
): number {
  const load = sessions[0]?.topWeight
  if (load == null) return 0
  let n = 0
  for (const s of sessions) {
    if (s.lowestReps >= max && s.topWeight === load) n++
    else break
  }
  return Math.max(0, n - earned)
}

/**
 * How many times the same suggestion is repeated before the engine accepts it
 * is not being taken.
 *
 * Three, not one: a client can miss a step-up twice for ordinary reasons -- a
 * rushed session, a shared rack, simply not reading the line. By the third
 * time it has stopped being an oversight and the engine is just repeating
 * itself. The client who prompted this was on twelve.
 */
const REPEATS_BEFORE_ACCEPTING_DECLINED = 3

/* -------------------------------------------------------------------------- */

export interface FatigueSignal {
  /** Exercises that went backwards in the session just finished. */
  downCount: number
  text: string | null
}

/**
 * Whether the session just finished looks like a recovery problem rather than
 * a programming one.
 *
 * A single lift going backwards is noise. Several going backwards on the same
 * day is the body saying something, and it is visible in data already being
 * collected — the app simply never looked across exercises before.
 */
export function sessionFatigue(
  todayByExercise: Record<string, { topWeight: number; topReps: number }>,
  history: Record<string, ExerciseSession[]>
): FatigueSignal {
  let down = 0
  let compared = 0
  for (const [name, today] of Object.entries(todayByExercise)) {
    const prev = (history[name] ?? [])[0]
    if (!prev || !today.topWeight || !today.topReps) continue
    compared++
    if (today.topWeight * today.topReps < prev.topWeight * prev.topReps) down++
  }
  if (compared < 3 || down < 3) return { downCount: down, text: null }
  return {
    downCount: down,
    text: `${down} lifts came in under last time today. That's usually sleep, stress or food rather than training — worth an easy day before the next one.`,
  }
}

/**
 * What to show in the "Today" slot when the engine has nothing to suggest.
 *
 * `nextTarget` returns `suggestedWeight: null` to mean "I do not know yet" —
 * a first session on this exercise, or a swap with no history behind it. The
 * workout screen rendered that as the literal string "Bodyweight", which is
 * not an absence of an instruction but a different instruction, and a wrong
 * one: a client with a 155 lb squat record opened a swapped squat slot and
 * was told "Today — Bodyweight x 5".
 *
 * Two unknowns had been collapsed into one word. A pull-up genuinely has no
 * load to prescribe; a barbell squat on its first session has a load nobody
 * has worked out yet. Only the first of those is "Bodyweight".
 */
export function loadLabel(
  suggestedWeight: number | null,
  exerciseName: string,
  lookup?: EquipmentLookup | null
): string {
  if (suggestedWeight != null) return `${suggestedWeight} lb`
  /* Takes the lookup for one reason: 'Barbell Glute Bridge' reads "Bodyweight"
     without it. The regex matches "bridge"; the field says `barbell`; the
     exercise is prescribed in three programs. Saying "Bodyweight" on a
     barbell lift is the same class of error as the squat Anthony was shown
     under his own 155 lb record, which is why this function exists. */
  return isBodyweightMovement(exerciseName, lookup) ? 'Bodyweight' : 'Your call'
}
