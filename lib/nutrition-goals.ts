/**
 * Nutrition goal calculation engine.
 *
 * Maintenance is estimated with Mifflin-St Jeor, which is the best-validated
 * simple equation available without a metabolic cart. Everything downstream of
 * that changed in September 2026 after an audit found the previous version
 * could prescribe 941 calories a day to a small, older, sedentary woman with no
 * floor and no coach review.
 *
 * Two design decisions carry most of the safety:
 *
 *   1. Targets are anchored to a RATE of change (percent of bodyweight per
 *      week), not to a percentage of maintenance. A flat 20% cut gives a large
 *      person a small relative deficit and a small person a dangerous absolute
 *      intake. Rate is also the thing the client actually cares about and the
 *      thing that makes the number explainable.
 *
 *   2. Every target passes through clamps that cannot be configured away, and
 *      the calculation reports WHICH clamp bound so the caller can tell the
 *      client the truth and flag the case for Anthony.
 *
 * The output of this file is a starting estimate from a population equation,
 * not a measurement of one person. It is expected to be revised from real
 * weight-trend data. Callers should present it that way.
 */

export type FitnessGoal = 'lose_fat' | 'build_muscle' | 'body_recomposition' | 'maintain'
export type ActivityLevel = 'sedentary' | 'light' | 'moderate' | 'very_active' | 'extremely_active'
export type Sex = 'male' | 'female' | 'other'

/** Matches the values onboarding already collects for jobActivity. */
export type JobActivity = 'sedentary' | 'on-my-feet' | 'physical'

export interface NutritionGoalSetup {
  currentWeight: number // pounds
  goalWeight: number // pounds
  height: number // inches
  age: number
  sex: Sex
  activityLevel: ActivityLevel
  goal: FitnessGoal
  /**
   * Two-factor activity, preferred over activityLevel when both are present.
   *
   * The single activity dropdown asked the client to blend how much they move
   * at work with how often they train, and then guess which band that lands
   * in. The app already knows both: job activity from onboarding, training
   * days from the assigned program. These fields are optional so that a client
   * who set up before this existed still calculates.
   */
  jobActivity?: JobActivity
  trainingDaysPerWeek?: number
}

/** Which guardrail, if any, decided the final calorie number. */
export type ClampReason =
  | 'max_deficit' // would have exceeded 25% below maintenance
  | 'absolute_floor' // hit the 1,200 / 1,500 kcal floor
  | 'bmr_floor' // would have gone below resting metabolic rate
  | 'max_surplus' // would have exceeded 15% above maintenance
  | 'low_carb' // carbohydrate fell below a workable level

export interface CalculatedTargets {
  bmr: number
  maintenanceCalories: number
  dailyCalories: number
  proteinGrams: number
  fatGrams: number
  carbGrams: number
  /** Negative for a deficit, positive for a surplus. */
  calorieDeficitOrSurplus: number
  /** Signed. Negative means losing. Recomputed after clamping, so it is honest. */
  expectedLbsPerWeek: number
  /** Signed percent of bodyweight per week. */
  expectedRatePctPerWeek: number
  /**
   * How long the goal will take, as a RANGE, or null when there is no
   * defensible answer.
   *
   * It used to be a single number, and the screen turned that number into a
   * calendar month. Measured on the live roster on 28 Dec 2026: all eight
   * clients with completed setup were shown a month, from 13 weeks out to
   * 1000 -- the last reading "February 2046", nineteen years ahead, for a
   * client with ten pounds to lose. See projectGoal for why a single far-off
   * number is not something this app can honestly produce.
   */
  weeksToGoal: GoalProjection | null
  /** Null when nothing bound. Non-null means: tell the client, flag the coach. */
  clamp: ClampReason | null
  /**
   * Macros falling outside the IOM AMDR, as percentages of energy.
   *
   * Separate from `clamp` on purpose. `clamp` holds ONE reason, the first to
   * bind, so a case that hits the BMR floor and also lands outside a band only
   * ever reported the floor — which is exactly what happened to the one live
   * client this change affects. This field is additive and reports everything.
   *
   * Empty is the normal case. Non-empty is information for the coach, not an
   * error: see AMDR_PCT_OF_ENERGY for why a trained client in a deficit can
   * sit outside a general-population range and still be correctly prescribed.
   */
  outsideAmdr: MacroName[]
}

const ACTIVITY_MULTIPLIERS: Record<ActivityLevel, number> = {
  sedentary: 1.2,
  light: 1.375,
  moderate: 1.55,
  very_active: 1.725,
  extremely_active: 1.9,
}

/**
 * Energy in a pound of bodyweight change, in calories.
 *
 * The 3,500 figure is Wishnofsky's, from 1952 and 1958 (RES-021), and it is
 * reasonable for ONE WEEK at a time. It is not reasonable extrapolated out,
 * because it treats expenditure as fixed while the body it describes is
 * getting lighter. Thomas et al. measured 103 adults in confined or monitored
 * trials and found the rule predicted 27.6 lb against an actual 20.1 lb
 * (RES-022). Bohan Brown et al. put the same error on a longer axis: over a
 * year the flat rule says 10.8 lb where a dynamic model says 6.4, and over ten
 * years it says 108 lb where the model says 12 (RES-023).
 *
 * So it stays, for the weekly rate, and projectGoal below does not lean on it
 * alone for anything longer.
 *
 * EXPORTED, AND IT MUST NOT BE RETYPED. Measured 29 Dec 2026, the figure 3500
 * was written out as a bare literal in two other places -- the nutrition
 * screen's "about X lbs a week" line and lib/nutrition-evaluate.ts, which
 * works out the rate the ADJUSTMENT ENGINE reasons from. Both predate the
 * limits above, so the documentation reached one of three uses. A number with
 * known limits in one file and no limits in two others is worse than one with
 * none anywhere, because it reads as governed. tools/verify-metabolic.ts
 * counts the literal.
 */
export const CALORIES_PER_POUND = 3500

/**
 * The furthest ahead this app will put a number on, in weeks.
 *
 * Six months. Past that the inputs themselves stop being about the same
 * person: training changes, jobs change, the client weighs in and the
 * adjustment engine moves the target. A projection further out than this is
 * arithmetic, not a forecast.
 */
export const PROJECTION_HORIZON_WEEKS = 26

/** How far the simulation will run before giving up on reaching the goal. */
const SIMULATION_CAP_WEEKS = 520

export interface GoalProjection {
  /**
   * Weeks at the flat rate -- the FASTEST the goal could arrive, and what the
   * app used to show as though it were the answer.
   */
  weeksFast: number
  /**
   * Weeks once expenditure is recomputed each week at the client's new weight.
   * Always the same or longer than weeksFast, because a lighter body burns
   * less and a heavier one burns more, which eats into the gap either way.
   */
  weeksSlow: number
  /**
   * Whether the simulation got there at all.
   *
   * False means the gap closed first: expenditure fell to meet intake and the
   * client settles short of the goal. WHEN THIS IS FALSE, weeksSlow IS NOT A
   * DURATION -- it is SIMULATION_CAP_WEEKS, a sentinel, and it can be smaller
   * than weeksFast. Measured: a target 60 calories under maintenance for a
   * 200 lb client aiming at 130 gives weeksFast 584 and weeksSlow 520, which
   * reads like the slow end being faster and is nothing of the kind.
   *
   * This field exists because that confusion was real. Read weeksSlow only
   * when this is true.
   */
  reached: boolean
  /**
   * True when the slow end is past PROJECTION_HORIZON_WEEKS, or the goal is
   * never reached. Either way the screen shows no figure.
   */
  beyondHorizon: boolean
}

/**
 * How long the goal will take, as a range.
 *
 * THE FAST END is the flat 3,500-calorie arithmetic the app always used.
 *
 * THE SLOW END re-runs the app's OWN expenditure formula week by week at the
 * client's changing weight, holding intake at the target. That is not a new
 * model and not an outside one: it is calculateBMR and maintenanceFor, the
 * same functions that set the target in the first place, applied more than
 * once. The 3,500 figure still converts energy to pounds -- there is no way
 * around that without body-composition data the app does not collect -- but
 * expenditure is no longer frozen, which is the part the evidence faults.
 *
 * Returns null when the goal is already met, when the target moves the client
 * the wrong way, or when nothing is moving.
 */
export function projectGoal(setup: NutritionGoalSetup, dailyCalories: number): GoalProjection | null {
  const toGo = setup.goalWeight - setup.currentWeight
  /*
   * Redundant, and kept for readability rather than effect: with toGo at zero
   * Math.sign(toGo) is 0, which the direction guard below already refuses.
   * Mutation testing flagged removing this line as undetected, and it is
   * undetected because it genuinely changes nothing. Said plainly here so
   * nobody later reads it as load-bearing.
   */
  if (toGo === 0) return null

  const bmrAtStart = calculateBMR(setup.currentWeight, setup.height, setup.age, setup.sex)
  const flatLbsPerWeek = ((dailyCalories - maintenanceFor(bmrAtStart, setup)) * 7) / CALORIES_PER_POUND
  if (flatLbsPerWeek === 0) return null
  if (Math.sign(toGo) !== Math.sign(flatLbsPerWeek)) return null

  const weeksFast = Math.ceil(Math.abs(toGo / flatLbsPerWeek))

  // The slow end. Intake is held at the target; expenditure is recomputed.
  const losing = toGo < 0
  let weight = setup.currentWeight
  let weeksSlow = 0
  let reached = false
  while (weeksSlow < SIMULATION_CAP_WEEKS) {
    const bmrNow = calculateBMR(weight, setup.height, setup.age, setup.sex)
    const lbsThisWeek =
      ((dailyCalories - maintenanceFor(bmrNow, { ...setup, currentWeight: weight })) * 7) /
      CALORIES_PER_POUND
    /*
     * The gap has closed. Weight has stopped moving toward the goal, so the
     * goal does not arrive on this target at all.
     *
     * THIS BREAK IS A SHORTCUT, NOT A RULE. Removing it changes no output:
     * weight then oscillates around its equilibrium for the remaining
     * iterations, never reaches the goal, and the function returns the same
     * thing by the cap instead. Measured across 36 profiles on 28 Dec 2026,
     * with a control confirming the comparison could detect a real change.
     * It is here so the loop stops at roughly 175 iterations instead of 520,
     * and so the condition is written down where a reader can see it.
     */
    if (losing ? lbsThisWeek >= 0 : lbsThisWeek <= 0) break
    weight += lbsThisWeek
    weeksSlow++
    if (losing ? weight <= setup.goalWeight : weight >= setup.goalWeight) {
      reached = true
      break
    }
  }

  /*
   * WHICH END GATES THE DISPLAY.
   *
   * The slow one. Found by mutation testing: gating on the fast end passed
   * every check, and then the question of which is right turned out to have a
   * clear answer. The rule is that this app puts no figure past the horizon,
   * and a range of "20-30 weeks" puts 30 weeks on the screen. Gating on the
   * fast end would have shown exactly that. Gating on the slow end is
   * stricter -- weeksSlow is never smaller -- and it is the one that keeps
   * the promise the horizon makes.
   */
  return {
    weeksFast,
    weeksSlow: reached ? weeksSlow : SIMULATION_CAP_WEEKS,
    reached,
    /*
     * The !reached clause is belt-and-braces and measured to be so: an
     * unreached goal already carries SIMULATION_CAP_WEEKS, which is 520 and
     * therefore past any horizon this app would set. It is kept because the
     * two conditions mean different things -- "too far away" and "not
     * arriving" -- and a horizon raised above the cap would need it.
     */
    beyondHorizon: !reached || weeksSlow > PROJECTION_HORIZON_WEEKS,
  }
}

/**
 * Absolute intake floors. Below these, a diet stops being a diet and starts
 * needing supervision that a training business is not set up to provide.
 */
const ABSOLUTE_FLOOR: Record<Sex, number> = {
  female: 1200,
  male: 1500,
  other: 1350,
}

/** Never cut more than this fraction below maintenance, whatever the rate says. */
const MAX_DEFICIT_FRACTION = 0.25
/** Never add more than this fraction above maintenance. */
const MAX_SURPLUS_FRACTION = 0.15
/** A surplus smaller than this is inside measurement noise and just demoralising. */
const MIN_SURPLUS = 150
/**
 * Below this, carbohydrate is low enough to be worth a second look.
 *
 * NOW SOURCED, AND RAISED FROM 100 TO 130 ON 6 DEC 2026. The 100 was ours and
 * said so: RES-014 reviewed 49 studies and found carbohydrate intake unlikely
 * to affect strength performance in a fed state up to about TEN SETS PER
 * MUSCLE GROUP, but it gives no gram threshold at all, and the trigger it
 * replaced ("four or more sessions a week") was not even the right variable.
 *
 * 130 g/day is the Institute of Medicine's RDA for carbohydrate for all
 * adults (RES-017), set from the brain's glucose requirement. It is the only
 * macronutrient floor in the DRI tables that is a full RDA rather than an
 * Adequate Intake, which makes it the firmest number available here — firmer
 * than anything in the sports-nutrition literature, which gives ranges for
 * performance rather than a floor for function.
 *
 * Raising the threshold changes no prescription. A client below it is told
 * their number came out low and the case goes to Anthony; the calories and
 * macros are unchanged either way. Measured against the live roster on 6 Dec,
 * it moves exactly one person into the flag, and that person is genuinely
 * below the RDA.
 *
 * This is still only HALF the test: see LOW_CARB_SETS_PER_MUSCLE below.
 */
const LOW_CARB_GRAMS = 130

/**
 * The volume above which carbohydrate starts to matter, from RES-014.
 *
 * Ten sets per muscle group per week. Worth noting this is the same figure
 * RES-001 gives as the weekly volume target for hypertrophy, reached by a
 * different route in a different literature.
 */
export const LOW_CARB_SETS_PER_MUSCLE = 10

/**
 * The daily water goal, in ounces.
 *
 * It was a literal in three places -- a const on the Food screen and two bare
 * 100s on Today -- and the comment beside one of them already warned why that
 * is dangerous: "a client seeing 72/100 on one screen and 72/128 on the other
 * would trust neither". Adding a fourth copy for the daily plan is how that
 * eventually happens, so it lives here now.
 *
 * Worth knowing before tuning it: across the whole database, total water ever
 * logged by anybody is 0 oz. The number has never been tested against a
 * client's behaviour because no client has ever used the control.
 */
export const WATER_GOAL_OZ = 100

/**
 * Fat as a share of calories. Inside RES-015's 15-30% and inside the IOM
 * AMDR's 20-35% (RES-017), toward the upper end of the first and the middle
 * of the second.
 */
const FAT_PCT_OF_CALORIES = 0.275

/**
 * The Acceptable Macronutrient Distribution Ranges, as percentages of energy,
 * for adults aged 19 and over. Food and Nutrition Board, Institute of
 * Medicine; RES-017 in lib/research.ts.
 *
 * These are the only macronutrient bounds in this file with an authoritative
 * general-population source behind them, which is why a prescription is
 * checked against them rather than against the numbers this file chooses.
 *
 * Two things to hold in mind when reading a result:
 *
 *   1. An AMDR is a chronic-disease-risk range for the general population, not
 *      a prescription for a resistance-trained client in a deficit. The sports
 *      literature asks for more protein than the ceiling here allows — see
 *      CONF-003 in lib/research.ts, where the two frameworks are irreconcilable
 *      for a heavily clamped client and the conflict is left standing rather
 *      than resolved by picking a side.
 *
 *   2. Being outside a band is a fact to surface, not an error to correct.
 *      deriveMacros reports it and changes nothing.
 */
export const AMDR_PCT_OF_ENERGY = {
  fat: [20, 35],
  protein: [10, 35],
  carb: [45, 65],
} as const

export type MacroName = keyof typeof AMDR_PCT_OF_ENERGY

/** Which macros, if any, fall outside the AMDR at these grams and calories. */
export function outsideAmdrFor(
  dailyCalories: number,
  proteinGrams: number,
  fatGrams: number,
  carbGrams: number
): MacroName[] {
  if (!dailyCalories || dailyCalories <= 0) return []
  const pct = {
    fat: ((fatGrams * 9) / dailyCalories) * 100,
    protein: ((proteinGrams * 4) / dailyCalories) * 100,
    carb: ((carbGrams * 4) / dailyCalories) * 100,
  }
  const out: MacroName[] = []
  for (const macro of ['fat', 'protein', 'carb'] as const) {
    const [low, high] = AMDR_PCT_OF_ENERGY[macro]
    if (pct[macro] < low || pct[macro] > high) out.push(macro)
  }
  return out
}

export function bmi(weightLb: number, heightIn: number): number {
  if (!heightIn) return 0
  return (703 * weightLb) / (heightIn * heightIn)
}

/**
 * Target rate of weight change, as a signed fraction of bodyweight per week.
 *
 * Fat loss bands come off BMI as a stand-in for body composition: someone
 * carrying more fat mass tolerates — and needs — a faster rate than someone
 * already lean, for whom an aggressive deficit mostly costs training quality
 * and muscle.
 */
function targetRatePerWeek(goal: FitnessGoal, weightLb: number, heightIn: number): number {
  const b = bmi(weightLb, heightIn)

  switch (goal) {
    case 'lose_fat':
      if (b >= 30) return -0.0085
      if (b >= 25) return -0.0065
      if (b >= 22) return -0.005
      return -0.004
    case 'build_muscle': {
      // Expressed per month in the literature; converted to weeks here.
      // Beginners and leaner clients have more room before the surplus just
      // becomes fat.
      const perMonth = b < 22 ? 0.0075 : 0.005
      return perMonth / 4.345
    }
    case 'body_recomposition':
    case 'maintain':
      return 0
  }
}

/**
 * Basal Metabolic Rate, Mifflin-St Jeor.
 *
 * 'other' averages the male and female constants. It is a pragmatic choice:
 * the equations differ only by a fixed offset, so the average lands between
 * them rather than defaulting someone to a number built for a body they do
 * not have.
 */
export function calculateBMR(weight: number, height: number, age: number, sex: Sex): number {
  const weightKg = weight * 0.453592
  const heightCm = height * 2.54
  const base = 10 * weightKg + 6.25 * heightCm - 5 * age

  if (sex === 'male') return Math.round(base + 5)
  if (sex === 'female') return Math.round(base - 161)
  return Math.round(base + (5 - 161) / 2)
}

export function calculateMaintenanceCalories(bmrValue: number, activityLevel: ActivityLevel): number {
  return Math.round(bmrValue * ACTIVITY_MULTIPLIERS[activityLevel])
}

/**
 * Two-factor activity multiplier: what the job costs, plus what training adds.
 *
 * Deliberately calibrated to land on the old dropdown's numbers rather than
 * below them, so that moving to this does not quietly re-baseline everyone's
 * calories. A desk worker training four days comes out at 1.55, which is
 * exactly what picking "Moderate (3-5 days/week)" produced before:
 *
 *   desk + 0 days = 1.20   (was "Sedentary",    1.20)
 *   desk + 4 days = 1.55   (was "Moderate",     1.55)
 *   desk + 6 days = 1.73   (was "Very Active",  1.725)
 *
 * The gain is not a different answer, it is a more reliable one: two facts the
 * client can state plainly, instead of one band they have to self-assess into.
 */
const JOB_BASE: Record<JobActivity, number> = {
  sedentary: 1.2,
  'on-my-feet': 1.32,
  physical: 1.45,
}
const PER_TRAINING_DAY = 0.0875
const MAX_MULTIPLIER = 1.95

export function activityMultiplier(job: JobActivity, trainingDaysPerWeek: number): number {
  const days = Math.max(0, Math.min(7, trainingDaysPerWeek))
  return Math.min(MAX_MULTIPLIER, JOB_BASE[job] + days * PER_TRAINING_DAY)
}

/**
 * The legacy band closest to a two-factor multiplier.
 *
 * activity_level is still written to the database so that anything reading it
 * keeps working. This keeps that column meaningful rather than frozen at
 * whatever the client last picked from a dropdown they no longer see.
 */
export function nearestActivityLevel(multiplier: number): ActivityLevel {
  let best: ActivityLevel = 'moderate'
  let bestGap = Infinity
  for (const [level, m] of Object.entries(ACTIVITY_MULTIPLIERS) as Array<[ActivityLevel, number]>) {
    const gap = Math.abs(m - multiplier)
    if (gap < bestGap) {
      bestGap = gap
      best = level
    }
  }
  return best
}

export const JOB_ACTIVITY_OPTIONS: Array<{ value: JobActivity; label: string }> = [
  { value: 'sedentary', label: 'Mostly sitting (desk job, driving)' },
  { value: 'on-my-feet', label: 'On my feet most of the day' },
  { value: 'physical', label: 'Physical work (lifting, trades, manual)' },
]

/**
 * Maintenance from whichever inputs we have. Two-factor when the client has
 * told us both, the old single dropdown otherwise.
 */
export function maintenanceFor(bmrValue: number, setup: NutritionGoalSetup): number {
  if (setup.jobActivity && typeof setup.trainingDaysPerWeek === 'number') {
    return Math.round(bmrValue * activityMultiplier(setup.jobActivity, setup.trainingDaysPerWeek))
  }
  return calculateMaintenanceCalories(bmrValue, setup.activityLevel)
}

/**
 * Protein reference weight.
 *
 * The previous version scaled protein off GOAL weight, which inverted the
 * prescription: a 300 lb client cutting to 180 was told to eat 180 g, or
 * 0.60 g per pound of the body he actually had, while a 165 lb client gaining
 * to 190 was told 1.10 g per pound. The client with the most lean mass to
 * protect and the most appetite to manage got the least protein.
 *
 * Current weight is the right anchor, capped for anyone well above their goal
 * so that a client with 120 lb to lose is not asked to eat 300 g a day.
 */
export function proteinReferenceWeight(currentWeight: number, goalWeight: number): number {
  return Math.min(currentWeight, goalWeight * 1.25)
}

/**
 * Grams of protein per pound of reference weight, by goal.
 *
 * WHERE THESE SIT AGAINST THE EVIDENCE, as reviewed on 2 Dec 2026. In g/kg:
 * lose_fat 2.09, body_recomposition 2.20, build_muscle 1.87, maintain 1.65.
 *
 * Maintenance and muscle-gain land inside the 1.4-2.0 g/kg the ISSN protein
 * position stand gives for building and maintaining muscle (RES-004 in
 * lib/research.ts). Those two are fine.
 *
 * The fat-loss number is the open question, and it is genuinely open rather
 * than merely unexamined. The two ISSN stands disagree with each other:
 *
 *   RES-004  protein and exercise      2.3-3.1 g/kg of BODYWEIGHT in a deficit
 *   RES-005  diets and body composition 2.3-3.1 g/kg of FAT-FREE MASS
 *
 * Same society, same year, published six days apart, same figures, different
 * denominators. Against the bodyweight reading 2.09 is short. Against the
 * fat-free-mass reading it is adequate or generous: at 25% body fat, 2.3 g/kg
 * FFM is about 1.73 g/kg of bodyweight. Recorded as CONF-001.
 *
 * AJM Fit collects no body-composition data, so the fat-free-mass version is
 * not computable for any client we have, and raising this number on one
 * reading of one stand would be picking a side of a live disagreement on the
 * strength of nothing. It stays until either a reviewer decides or the app
 * starts estimating body fat.
 *
 * SEPARATELY, AND LESS AMBIGUOUS: the 1.25x cap in proteinReferenceWeight
 * above puts a heavy client cutting hard at roughly 0.71 g/lb of their actual
 * bodyweight, which is 1.57 g/kg -- below BOTH readings. The cap exists for a
 * good reason, so that someone with 120 lb to lose is not told to eat 300 g,
 * but the client it protects is the one it shortchanges. That one is worth a
 * reviewer's time first.
 *
 * tools/verify-evidence-alignment.ts holds these values to what
 * lib/research.ts says about them, so the comparison cannot quietly go stale.
 */
const PROTEIN_PER_LB: Record<FitnessGoal, number> = {
  lose_fat: 0.95,
  body_recomposition: 1.0,
  build_muscle: 0.85,
  maintain: 0.75,
}

/**
 * Split out so the adjustment engine recomputes macros exactly the way setup
 * does. When this lived inline in calculateNutritionTargets, any later change
 * to a target had to re-implement the fat floor and the carbohydrate
 * remainder, and the two would drift.
 */
export function deriveMacros(
  dailyCalories: number,
  currentWeight: number,
  goalWeight: number,
  goal: FitnessGoal,
  /**
   * Weekly sets for the client's hardest-trained muscle group, when the caller
   * knows it. lib/program-health.ts volumeOf computes exactly this.
   *
   * Optional, and absent at every call site today: nothing in the nutrition
   * path currently reaches the client's program. So the flag behaves as it
   * always did until somebody wires it, which is the honest state to leave it
   * in -- the parameter is here so that the day it IS wired, the test fires on
   * the variable RES-014 actually measured rather than on a session count.
   */
  weeklySetsPerMuscle?: number
): {
  proteinGrams: number
  fatGrams: number
  carbGrams: number
  lowCarb: boolean
  /** Macros falling outside the IOM AMDR. Reported, never corrected. */
  outsideAmdr: MacroName[]
} {
  const refWeight = proteinReferenceWeight(currentWeight, goalWeight)
  let proteinGrams = Math.round(refWeight * PROTEIN_PER_LB[goal])

  // Fat is a flat share of calories.
  //
  // THERE USED TO BE A SECOND TERM HERE and removing it on 6 Dec 2026 is the
  // substance of this change. Fat took the HIGHER of this percentage and an
  // "essential intake" floor of 0.3 g per pound of reference weight, so the
  // floor took over whenever a heavy client was clamped to low calories.
  //
  // The floor was removed because the document it was imitating does not
  // contain it. The Food and Nutrition Board sets total fat for adults to
  // ND — not determined — with no EAR, no RDA, no AI and no Tolerable Upper
  // Intake Level (RES-017). The essential requirement is specified as the two
  // fatty acids the body cannot make: linoleic acid at 17 g/day for men aged
  // 19-50 and 12 g/day for women, and alpha-linolenic acid at 1.6 and 1.1
  // g/day. There is no minimum for total fat to floor.
  //
  // And the percentage already clears those by a wide margin. At the lowest
  // calorie target this file will ever produce — the 1,200 female floor —
  // 27.5% is 37 g of total fat against a 13.1 g combined essential-fatty-acid
  // AI. The floor was not protecting an essential intake. It was an unsourced
  // number which, measured against the live roster, took one client's fat to
  // 31.5% of a 1,400-calorie target and squeezed her carbohydrate to 84 g —
  // below the 130 g RDA. Removing it moves her toward every band at once.
  //
  // What replaces it is not another floor but a check: outsideAmdrFor reports
  // when a split leaves the sourced bands, so this can never go silent again.
  let fatGrams = Math.round((dailyCalories * FAT_PCT_OF_CALORIES) / 9)

  // Keep the macros summing to the calorie target and never negative. Protein
  // is defended first, then fat; carbohydrate absorbs the remainder.
  const capProteinCals = dailyCalories * 0.5
  if (proteinGrams * 4 > capProteinCals) proteinGrams = Math.floor(capProteinCals / 4)

  let carbCals = dailyCalories - proteinGrams * 4 - fatGrams * 9
  if (carbCals < 0) {
    fatGrams = Math.max(0, Math.floor((dailyCalories - proteinGrams * 4) / 9))
    carbCals = dailyCalories - proteinGrams * 4 - fatGrams * 9
  }
  const carbGrams = Math.max(0, Math.round(carbCals / 4))

  // Low carbohydrate is only a finding if the training volume makes it one.
  // RES-014 found intake irrelevant in a fed state below about ten sets per
  // muscle group, so where we know the volume and it is under that, a thin
  // carbohydrate number is not worth flagging to anybody. Where we do not
  // know -- which is everywhere today -- the gram test stands alone, as it
  // always has.
  const volumeCouldMatter = weeklySetsPerMuscle == null || weeklySetsPerMuscle > LOW_CARB_SETS_PER_MUSCLE
  const lowCarb = carbGrams < LOW_CARB_GRAMS && volumeCouldMatter

  return {
    proteinGrams,
    fatGrams,
    carbGrams,
    lowCarb,
    outsideAmdr: outsideAmdrFor(dailyCalories, proteinGrams, fatGrams, carbGrams),
  }
}

/** The floors the adjustment engine must also respect. */
export function calorieFloorFor(sex: Sex, bmrValue: number): number {
  return Math.max(ABSOLUTE_FLOOR[sex] ?? ABSOLUTE_FLOOR.other, bmrValue)
}

/**
 * Full calculation. Rate first, then clamps, then macros, then an honest
 * restatement of the rate the clamped calories will actually produce.
 */
export function calculateNutritionTargets(setup: NutritionGoalSetup): CalculatedTargets {
  const bmrValue = calculateBMR(setup.currentWeight, setup.height, setup.age, setup.sex)
  const maintenanceCalories = maintenanceFor(bmrValue, setup)

  // --- Intended change, from the rate band ---
  const rate = targetRatePerWeek(setup.goal, setup.currentWeight, setup.height)
  const intendedLbsPerWeek = rate * setup.currentWeight
  let delta = Math.round((intendedLbsPerWeek * CALORIES_PER_POUND) / 7)

  if (setup.goal === 'build_muscle' && delta > 0 && delta < MIN_SURPLUS) {
    delta = MIN_SURPLUS
  }

  // --- Clamps, in order. First one to bind is the one we report. ---
  let clamp: ClampReason | null = null
  const floor = ABSOLUTE_FLOOR[setup.sex] ?? ABSOLUTE_FLOOR.other

  const maxDeficit = -Math.round(maintenanceCalories * MAX_DEFICIT_FRACTION)
  if (delta < maxDeficit) {
    delta = maxDeficit
    clamp = 'max_deficit'
  }

  const maxSurplus = Math.round(maintenanceCalories * MAX_SURPLUS_FRACTION)
  if (delta > maxSurplus) {
    delta = maxSurplus
    clamp = 'max_surplus'
  }

  let dailyCalories = maintenanceCalories + delta

  if (dailyCalories < floor) {
    dailyCalories = floor
    clamp = 'absolute_floor'
  }

  if (dailyCalories < bmrValue) {
    dailyCalories = bmrValue
    clamp = 'bmr_floor'
  }

  // Round to something a human would say. Rounding happens AFTER the clamps,
  // so it has to be re-checked against them: rounding 2,286 down to 2,275 put
  // a client back under the BMR floor that had just been applied.
  dailyCalories = Math.round(dailyCalories / 25) * 25
  const hardFloor = Math.max(floor, bmrValue)
  if (dailyCalories < hardFloor) dailyCalories = Math.ceil(hardFloor / 25) * 25

  const finalDelta = dailyCalories - maintenanceCalories

  // --- Macros ---
  const macros = deriveMacros(dailyCalories, setup.currentWeight, setup.goalWeight, setup.goal)
  const { proteinGrams, fatGrams, carbGrams } = macros
  if (macros.lowCarb && clamp === null) clamp = 'low_carb'

  // --- What this will actually do, after clamping ---
  const expectedLbsPerWeek = (finalDelta * 7) / CALORIES_PER_POUND
  const expectedRatePctPerWeek = setup.currentWeight
    ? (expectedLbsPerWeek / setup.currentWeight) * 100
    : 0

  const weeksToGoal = projectGoal(setup, dailyCalories)

  return {
    bmr: bmrValue,
    maintenanceCalories,
    dailyCalories,
    proteinGrams,
    fatGrams,
    carbGrams,
    calorieDeficitOrSurplus: finalDelta,
    expectedLbsPerWeek: Math.round(expectedLbsPerWeek * 100) / 100,
    expectedRatePctPerWeek: Math.round(expectedRatePctPerWeek * 100) / 100,
    weeksToGoal,
    clamp,
    outsideAmdr: macros.outsideAmdr,
  }
}

/**
 * Plain-language explanation of a clamp, for the client. Deliberately calm:
 * a client who hits a floor has not done anything wrong, and the message they
 * read should not imply otherwise.
 */
export function clampExplanation(clamp: ClampReason, sex: Sex): string {
  switch (clamp) {
    case 'absolute_floor':
      return `We have set your calories at the lowest level we will prescribe (${
        ABSOLUTE_FLOOR[sex] ?? ABSOLUTE_FLOOR.other
      } calories). Your progress will be steadier rather than fast, which is the right trade. Anthony will review this with you.`
    case 'bmr_floor':
      return 'Your target has been raised to match what your body burns at rest. Eating below that is not something we will set automatically. Anthony will review this with you.'
    case 'max_deficit':
      return 'We have capped your deficit at 25% below your maintenance level. A steeper cut costs muscle and training quality without speeding up fat loss much.'
    case 'max_surplus':
      return 'We have capped your surplus at 15% above maintenance. Eating more than this adds fat faster than it adds muscle.'
    case 'low_carb':
      // This used to assert the target was "low for your training load", and
      // the calculation cannot see the client's training load -- nothing in
      // the nutrition path reads their program. Saying it anyway put a claim
      // in front of a client that the app had no way to know. The number is
      // low; whether that matters depends on how much work they are doing,
      // which is a question for Anthony and not an assertion for us.
      return 'Your carbohydrate target has come out low. Whether that matters depends on how much training you are doing, so Anthony will review it with you.'
  }
}

export function formatCalorieTarget(
  dailyCalories: number,
  maintenanceCalories: number,
  surplus: number
): string {
  if (surplus === 0) return `${dailyCalories} cal (maintenance)`
  if (surplus > 0) return `${dailyCalories} cal (+${surplus} surplus)`
  return `${dailyCalories} cal (${surplus} deficit)`
}

export function getActivityLevelLabel(level: ActivityLevel): string {
  const labels: Record<ActivityLevel, string> = {
    sedentary: 'Sedentary (little exercise)',
    light: 'Light (1-3 days/week)',
    moderate: 'Moderate (3-5 days/week)',
    very_active: 'Very Active (6-7 days/week)',
    extremely_active: 'Extremely Active (twice/day)',
  }
  return labels[level]
}

export function getGoalLabel(goal: FitnessGoal): string {
  const labels: Record<FitnessGoal, string> = {
    lose_fat: 'Lose Fat',
    build_muscle: 'Build Muscle',
    body_recomposition: 'Body Recomposition',
    maintain: 'Maintain Weight',
  }
  return labels[goal]
}

/* ------------------------------------------------------------------------ *
 * Health screening
 *
 * A gate, not a warning. These are the cases where an automated calorie
 * prescription is either outside what a personal training certification
 * covers, or is actively contraindicated. A checkbox someone clicks past is
 * not a guardrail, so a positive answer ends the flow and routes to Anthony.
 * ------------------------------------------------------------------------ */

export interface HealthScreen {
  pregnantOrBreastfeeding: boolean
  eatingDisorderHistory: boolean
  kidneyDisease: boolean
  diabetes: boolean
  heartLiverOrBariatric: boolean
  weightAffectingMedication: boolean
  underProfessionalCare: boolean
}

export const EMPTY_HEALTH_SCREEN: HealthScreen = {
  pregnantOrBreastfeeding: false,
  eatingDisorderHistory: false,
  kidneyDisease: false,
  diabetes: false,
  heartLiverOrBariatric: false,
  weightAffectingMedication: false,
  underProfessionalCare: false,
}

export interface ScreenOutcome {
  /** True means: do not calculate anything. */
  blocked: boolean
  /** Shown to the client. Never alarming, never diagnostic. */
  message: string | null
  /** True means Anthony gets told either way. */
  flagCoach: boolean
  /** Short machine-readable tag for the coach dashboard and logs. */
  code: string | null
}

export const HEALTH_SCREEN_QUESTIONS: Array<{
  key: keyof HealthScreen
  label: string
}> = [
  { key: 'pregnantOrBreastfeeding', label: 'I am pregnant or breastfeeding' },
  {
    key: 'eatingDisorderHistory',
    label: 'I have a history of disordered eating',
  },
  { key: 'kidneyDisease', label: 'I have kidney disease' },
  { key: 'diabetes', label: 'I have diabetes' },
  {
    key: 'heartLiverOrBariatric',
    label: 'I have heart or liver disease, or have had bariatric surgery',
  },
  {
    key: 'weightAffectingMedication',
    label: 'I take medication that affects my weight or appetite',
  },
  {
    key: 'underProfessionalCare',
    label: 'I am already working with a doctor or dietitian on my nutrition',
  },
]

const REFER = 'Anthony will be in touch to talk through the right next step.'

export function screenHealth(s: HealthScreen): ScreenOutcome {
  // Kidney disease first: the protein targets this file produces are the
  // single most directly contraindicated output in the product.
  if (s.kidneyDisease) {
    return {
      blocked: true,
      code: 'kidney',
      flagCoach: true,
      message: `Protein targets need to come from your kidney care team, so we will not set them automatically. ${REFER}`,
    }
  }
  if (s.pregnantOrBreastfeeding) {
    return {
      blocked: true,
      code: 'pregnancy',
      flagCoach: true,
      message: `Energy needs during pregnancy and breastfeeding are individual and should come from your provider. ${REFER}`,
    }
  }
  if (s.eatingDisorderHistory) {
    return {
      blocked: true,
      code: 'ed_history',
      flagCoach: true,
      message: `Thank you for telling us. Calorie tracking is not the right tool for everyone, and we would rather get this right than hand you a number. ${REFER}`,
    }
  }
  if (s.diabetes) {
    return {
      blocked: true,
      code: 'diabetes',
      flagCoach: true,
      message: `Changing carbohydrate intake interacts with diabetes medication, so this needs a person rather than a calculator. ${REFER}`,
    }
  }
  if (s.heartLiverOrBariatric) {
    return {
      blocked: true,
      code: 'clinical',
      flagCoach: true,
      message: `Your nutrition needs are clinically managed, so we will not set targets automatically. ${REFER}`,
    }
  }
  if (s.underProfessionalCare) {
    return {
      blocked: true,
      code: 'existing_care',
      flagCoach: true,
      message: `You already have a plan from a professional, and two sets of advice is worse than one. ${REFER}`,
    }
  }
  // Not a block. Weight and appetite signals will not mean what the
  // adjustment engine assumes, so the coach needs to know.
  if (s.weightAffectingMedication) {
    return {
      blocked: false,
      code: 'medication',
      flagCoach: true,
      message: null,
    }
  }
  return { blocked: false, code: null, flagCoach: false, message: null }
}

/* ------------------------------------------------------------------------ */

const MIN_AGE = 18
const MAX_AGE = 100
/** Lowest BMI we will accept as a goal. Below this is underweight. */
const MIN_HEALTHY_BMI = 18.5

export function validateSetup(setup: Partial<NutritionGoalSetup>): string[] {
  const errors: string[] = []

  if (!setup.currentWeight || setup.currentWeight <= 0) errors.push('Current weight is required')
  if (!setup.goalWeight || setup.goalWeight <= 0) errors.push('Goal weight is required')
  if (!setup.height || setup.height <= 0) errors.push('Height is required')
  if (!setup.age || setup.age <= 0) errors.push('Age is required')
  if (!setup.sex) errors.push('Sex is required')
  if (!setup.activityLevel) errors.push('Activity level is required')
  if (!setup.goal) errors.push('Fitness goal is required')
  if (errors.length > 0) return errors

  const { currentWeight, goalWeight, height, age, goal } = setup as NutritionGoalSetup

  if (currentWeight < 60 || currentWeight > 700) errors.push('Please check your current weight')
  if (goalWeight < 60 || goalWeight > 700) errors.push('Please check your goal weight')
  if (height < 48 || height > 90) errors.push('Please check your height')

  // An automated deficit is not appropriate for a minor, and this is a gate
  // rather than a warning. The previous version allowed 13 and up.
  if (age < MIN_AGE) {
    errors.push(
      `AJM Fit sets nutrition targets for adults only. Anthony can still coach your training, so please message him.`
    )
  } else if (age > MAX_AGE) {
    errors.push('Please check your age')
  }
  if (errors.length > 0) return errors

  const goalBmi = bmi(goalWeight, height)
  const currentBmi = bmi(currentWeight, height)

  if (goalBmi < MIN_HEALTHY_BMI) {
    const healthy = Math.ceil((MIN_HEALTHY_BMI * height * height) / 703)
    errors.push(
      `That goal weight is below a healthy range for your height. The lowest we would target is about ${healthy} lbs.`
    )
  }

  if (goal === 'lose_fat' && currentBmi < MIN_HEALTHY_BMI) {
    errors.push(
      'Your current weight is already below a healthy range for your height, so we will not set a fat-loss target. Please message Anthony.'
    )
  }

  // Direction sanity. These usually mean a typo or a misread dropdown, and
  // silently calculating the opposite of what someone meant is worse than
  // asking.
  if (goal === 'lose_fat' && goalWeight > currentWeight) {
    errors.push('Your goal weight is above your current weight, but your goal is set to lose fat.')
  }
  if (goal === 'build_muscle' && goalWeight < currentWeight) {
    errors.push('Your goal weight is below your current weight, but your goal is set to build muscle.')
  }

  return errors
}
