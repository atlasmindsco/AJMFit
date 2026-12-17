/**
 * Food log integrity: where a number came from, and whether it hangs together.
 *
 * WHAT THIS IS FOR. Brief section 14 asks the nutrition engine to "use
 * reputable food databases", "clearly distinguish raw and cooked food values",
 * "handle barcode uncertainty and incomplete food information", "never
 * fabricate calories or macros" and "identify estimated values clearly". The
 * pipeline in lib/food-recognition.ts already does most of the hard part: it
 * resolves a photo or a typed phrase into components, looks each one up in
 * USDA FoodData Central, falls back to the model's own estimate only where the
 * lookup fails, and returns a `source` of usda / mixed / gpt / off plus a
 * confidence. The add form even shows the client a badge saying which.
 *
 * AND THEN IT WAS THROWN AWAY. addFoodLog never accepted either field, so
 * every one of the 214 rows in production was written with source null. The
 * moment a client tapped Add, a USDA-verified number and a number the model
 * guessed became the same row, and nothing downstream -- not the client, not
 * Anthony, not the weekly chart -- could tell them apart again.
 *
 * WHY THAT MATTERS, MEASURED rather than asserted. Reconciling all 205 live
 * rows that carry calories against their own macros at 4/4/9:
 *
 *     median error  3.5%      p75  7.9%      p90  17.8%      max  105%
 *
 * so most rows are fine. But split them by whether the name looks like a dish
 * the model composed or a food that was looked up:
 *
 *     dish-style names   n=14    mean 26.1% off their own macros
 *     everything else    n=191   mean  6.9% off
 *
 * Nearly four times the error, concentrated in exactly the rows a source
 * column would have flagged. The worst single row states 450 calories against
 * macros summing to 924. That is not an argument for refusing the model's
 * estimates -- an estimate the client accepts is better than an unlogged meal
 * -- it is an argument for knowing which rows are estimates.
 *
 * WHAT THIS MODULE IS NOT. It does not correct anything. A reconciliation
 * failure means the stated calories and the stated macros disagree; it does
 * NOT say which of the two is wrong, and this module deliberately refuses to
 * guess. Rewriting a client's logged numbers to make the arithmetic close is
 * the one thing worse than leaving them inconsistent.
 */

/* ── Where a number came from ──────────────────────────────────────────── */

/**
 * Provenance, as the logging paths can actually distinguish it.
 *
 * Seven values rather than a boolean, because the interesting distinction is
 * not "AI or not" but "how far from a measurement". `mixed` exists because a
 * composed dish usually resolves MOSTLY through USDA with one or two
 * components falling back to the model, and calling that either verified or
 * estimated would be wrong in both directions.
 */
export type FoodLogSource =
  /** USDA FoodData Central, looked up directly. The food-search sheet and single-ingredient typed queries. */
  | 'usda'
  /** Open Food Facts, from a scanned barcode. A manufacturer's own label. */
  | 'off'
  /** Components resolved against USDA, with at least one falling back to a model estimate. */
  | 'mixed'
  /** Entirely the model's estimate: no component resolved against a database. */
  | 'gpt'
  /** Typed by the client with no lookup involved. */
  | 'manual'
  /** A lookup filled the fields and the client then changed them by hand. */
  | 'edited'
  /** Copied from the client's own earlier logging of the same food. */
  | 'repeat'
  /**
   * Logged straight from a meal plan AJM Fit built.
   *
   * Classed as 'database' because the numbers are not a lookup of a dish and
   * not a model's guess: they are computed from lib/food-table.ts -- standard
   * composition values, per 100g -- against the exact portions the client was
   * given in grams, and tools/verify-meal-portions.ts fails if any meal drifts
   * more than 12% from the macro line beside it.
   *
   * The condition on that claim, stated plainly: it holds while the client
   * eats the portions the plan named. That is true of every logged food and is
   * not a reason to mark these as estimates, but it is the reason this is not
   * called 'measured'.
   */
  | 'plan'

export const FOOD_LOG_SOURCES: readonly FoodLogSource[] = [
  'usda',
  'off',
  'mixed',
  'gpt',
  'manual',
  'edited',
  'repeat',
  'plan',
]

/**
 * How close to a measurement a source is.
 *
 * `repeat` is deliberately 'inherited' rather than resolved: a re-logged food
 * carries whatever provenance it had the first time, and this module has only
 * one row in front of it. Resolving it would mean a query, which is the
 * caller's job and not a pure function's.
 */
export type SourceTrust = 'database' | 'partial' | 'estimated' | 'inherited' | 'unknown'

const TRUST: Record<FoodLogSource, SourceTrust> = {
  usda: 'database',
  off: 'database',
  mixed: 'partial',
  gpt: 'estimated',
  manual: 'estimated',
  edited: 'estimated',
  repeat: 'inherited',
  plan: 'database',
}

export function trustOf(source: string | null | undefined): SourceTrust {
  if (!source) return 'unknown'
  return TRUST[source as FoodLogSource] ?? 'unknown'
}

/** For the client. Plain, short, and never implying more precision than there is. */
export function sourceLabel(source: string | null | undefined): string {
  switch (source) {
    case 'usda':
      return 'From the USDA food database'
    case 'off':
      return 'From the product label'
    case 'mixed':
      return 'Mostly looked up, partly estimated'
    case 'gpt':
      return 'Estimated'
    case 'manual':
      return 'You entered these'
    case 'edited':
      return 'Looked up, then you adjusted them'
    case 'repeat':
      return 'Same as last time you logged it'
    case 'plan':
      return 'From your meal plan'
    default:
      // The 214 rows written before provenance was recorded. Saying "unknown"
      // is the honest answer and better than picking a plausible source.
      return 'Source not recorded'
  }
}

/**
 * Should a logged row carry a visible "estimated" mark for the client.
 *
 * NARROWER THAN trustOf() === 'estimated', deliberately. `manual` and `edited`
 * are classed as estimates for analysis — a typed number is the least
 * verifiable figure in the table — but marking them in the client's own log
 * would be telling somebody that the number they read off a packet and typed
 * in is an estimate. They know where it came from; they put it there.
 *
 * What the client cannot know without being told is when the APP did the
 * estimating. That is `gpt` and `mixed`, and those are what get marked.
 *
 * `unknown` is not marked either: the 214 rows written before provenance was
 * recorded may well have been USDA lookups, and marking them all as estimates
 * would be inventing a fact in the other direction.
 */
export function needsEstimateMark(source: string | null | undefined): boolean {
  return source === 'gpt' || source === 'mixed'
}

/* ── Does a row hang together ──────────────────────────────────────────── */

/**
 * Atwater general factors: 4 kcal/g for protein and carbohydrate, 9 for fat.
 *
 * These are approximations by construction -- they are averages across food
 * types, which is why a row reconciling to within a few percent is the most
 * anyone should expect and why the thresholds below are not tight.
 */
export const KCAL_PER_G = { protein: 4, carbs: 4, fats: 9 } as const

export interface MacroSet {
  calories: number
  protein: number
  carbs: number
  fats: number
}

export function caloriesFromMacros(m: Pick<MacroSet, 'protein' | 'carbs' | 'fats'>): number {
  return (
    Number(m.protein) * KCAL_PER_G.protein +
    Number(m.carbs) * KCAL_PER_G.carbs +
    Number(m.fats) * KCAL_PER_G.fats
  )
}

/**
 * How far a row's stated calories are from its own macros.
 *
 * THE WARNING THRESHOLD IS SOURCED. THE NOTE THRESHOLD IS OURS.
 *
 * 21 CFR 101.9(g), read on 6 Dec 2026 and recorded as RES-018, bounds a US
 * food label's accuracy asymmetrically. Calories and fat may not be
 * understated by more than 20% of the declared value — (g)(5), "greater than
 * 20 percent in excess" — while naturally occurring protein and carbohydrate
 * may not be overstated by more than 20%, since (g)(4)(ii) requires them to be
 * "at least equal to 80 percent" of what the label says.
 *
 * So if calories may legitimately sit a fifth below the truth while protein
 * and carbohydrate may legitimately sit a fifth above it, two numbers on one
 * label can disagree with each other by around 20% with nothing wrong. Past
 * that, labelling allowance stops being an explanation. Hence 25%.
 *
 * BE HONEST ABOUT THE GAP IN THAT REASONING: the regulation bounds a label
 * against the food in the packet, not a label's calories against its own
 * macros, which is what this function compares. It bounds the explanation
 * rather than supplying the threshold, and it covers packaged US food — not a
 * restaurant meal, a home-cooked dish, or a model's estimate of either, which
 * between them are most of what gets logged here.
 *
 * The 10% note is ours and nothing suggests it. It is set from the live
 * distribution: across the 205 rows the median disagreement is 3.5% and p90 is
 * 17.8%, so 10% picks out the upper third without flagging everything.
 *
 *   NOTE at 10%     31 of 205 rows. Visible to a coach, not worth a warning.
 *   WARN at 25%     14 of 205 rows. Beyond what labelling allowance explains.
 */
export const RECONCILE_NOTE_PCT = 10
export const RECONCILE_WARN_PCT = 25

export interface Reconciliation {
  stated: number
  derived: number
  /** Signed. Positive means the macros imply MORE energy than the row claims. */
  difference: number
  /** Absolute, as a percentage of the stated calories. Null when stated is 0. */
  errorPct: number | null
  verdict: 'agrees' | 'note' | 'warn' | 'not_applicable'
}

export function reconcile(m: MacroSet): Reconciliation {
  const stated = Number(m.calories)
  const derived = Math.round(caloriesFromMacros(m) * 10) / 10
  const difference = Math.round((derived - stated) * 10) / 10

  // A zero-calorie row cannot be expressed as a percentage, and a genuine
  // zero-calorie food is real: diet soda, black coffee, most flavourings. The
  // zero case is handled by the completeness check below, not here.
  if (stated <= 0) {
    return { stated, derived, difference, errorPct: null, verdict: 'not_applicable' }
  }

  const errorPct = Math.round((Math.abs(difference) / stated) * 1000) / 10
  const verdict =
    errorPct > RECONCILE_WARN_PCT ? 'warn' : errorPct > RECONCILE_NOTE_PCT ? 'note' : 'agrees'
  return { stated, derived, difference, errorPct, verdict }
}

/* ── Findings on a single row ──────────────────────────────────────────── */

export interface LogFinding {
  code:
    | 'all_zero'
    | 'no_provenance'
    | 'estimated_values'
    | 'macros_disagree'
    | 'no_serving_size'
  severity: 'warn' | 'note'
  title: string
  detail: string
}

export interface FoodLogLike extends MacroSet {
  foodName: string
  source?: string | null
  confidence?: string | null
  servingSize?: string | null
}

/**
 * What is worth saying about one logged food.
 *
 * Severity is chosen on one question: would a coach reading the day's log be
 * misled if nobody told them? An estimated value is a note, because the
 * estimate is usable and the client chose to accept it. A row whose calories
 * and macros contradict each other is a warning, because one of the two
 * numbers is simply wrong and both are being counted.
 */
export function reviewFoodLog(row: FoodLogLike): LogFinding[] {
  const out: LogFinding[] = []

  // Every macro zero AND no calories. Distinguishing this from a real
  // zero-calorie food is impossible from the row alone, which is the point:
  // nine live rows look like this and at least one of them, a vanilla syrup,
  // is certainly not zero-calorie. The add form let an empty field save as 0.
  const allZero =
    Number(row.calories) === 0 &&
    Number(row.protein) === 0 &&
    Number(row.carbs) === 0 &&
    Number(row.fats) === 0
  if (allZero) {
    out.push({
      code: 'all_zero',
      severity: 'warn',
      title: `"${row.foodName}" was logged with no nutrition at all`,
      detail:
        'Calories and all three macros are zero. Some foods really are zero-calorie, but an empty entry saves the same way, so this row cannot be told apart from one where the numbers were never filled in. Worth re-entering if it was not a diet drink or a flavouring.',
    })
  }

  const trust = trustOf(row.source)
  if (trust === 'unknown') {
    out.push({
      code: 'no_provenance',
      severity: 'note',
      title: `No record of where "${row.foodName}"'s numbers came from`,
      detail:
        'This row was written before the app recorded provenance, so there is no way to tell whether the numbers were looked up or estimated. Nothing is wrong with the row; it just cannot be vouched for.',
    })
  } else if (trust === 'estimated' || trust === 'partial') {
    out.push({
      code: 'estimated_values',
      severity: 'note',
      title: `"${row.foodName}" is ${trust === 'partial' ? 'partly ' : ''}an estimate`,
      detail: `${sourceLabel(row.source)}${
        row.confidence ? `, confidence ${row.confidence}` : ''
      }. Estimates are worth logging, and they are not worth treating as measurements.`,
    })
  }

  const rec = reconcile(row)
  if (rec.verdict === 'warn' || rec.verdict === 'note') {
    out.push({
      code: 'macros_disagree',
      severity: rec.verdict === 'warn' ? 'warn' : 'note',
      title: `"${row.foodName}" states ${rec.stated} calories but its macros come to ${Math.round(rec.derived)}`,
      detail: `${rec.errorPct}% apart. One of the two is wrong and both are being counted — the calorie total and the macro totals cannot both be right. Which one to trust is a judgement about the food, so nothing here changes either number.`,
    })
  }

  if (!row.servingSize || !String(row.servingSize).trim()) {
    out.push({
      code: 'no_serving_size',
      severity: 'note',
      title: `No serving size recorded for "${row.foodName}"`,
      detail:
        'The macros cannot be re-scaled or sanity-checked without knowing how much was eaten.',
    })
  }

  return out
}

/* ── Findings on a day ─────────────────────────────────────────────────── */

/**
 * Below this, a day's total is treated as a partial log rather than a small
 * day of eating.
 *
 * OURS, AND THE REASON IS ARITHMETIC RATHER THAN EVIDENCE. The lowest calorie
 * target lib/nutrition-goals.ts will prescribe to anybody is 1,200, and it
 * refuses to go under that deliberately. A day totalling less than two thirds
 * of that is far more likely to be a log somebody stopped filling in than a
 * day somebody really ate. 24 of the 47 logged days in production are under
 * it, including all five of one client's.
 */
export const PARTIAL_DAY_CALORIES = 800

export interface DayFinding {
  code: 'partial_day' | 'single_entry_day' | 'day_disagrees' | 'mostly_estimated'
  severity: 'warn' | 'note'
  title: string
  detail: string
}

export interface DayReview {
  totalCalories: number
  totalProtein: number
  entries: number
  /** True when the day's total is too low to read as a complete log. */
  looksPartial: boolean
  /** Share of the day's calories whose provenance is an estimate, 0 to 1. */
  estimatedShare: number
  findings: DayFinding[]
}

/**
 * Review a day's logging as a whole.
 *
 * THE CENTRAL POINT, and brief section 15 says it outright: do not assume
 * missing food logs mean a customer ate nothing. A day totalling 390 calories
 * is almost never a 390-calorie day. The adjustment engine in
 * lib/nutrition-adjustment.ts never reads logged intake at all -- it works
 * from the weight trend and the client's own adherence answers -- so a partial
 * day cannot corrupt a calorie decision, and that is a deliberately good
 * design worth not breaking. What a partial day DOES reach is the client's own
 * weekly chart, where it draws as a very short bar and reads as a day they
 * barely ate.
 */
export function reviewDay(rows: FoodLogLike[], targetCalories?: number | null): DayReview {
  const totalCalories = rows.reduce((s, r) => s + Number(r.calories), 0)
  const totalProtein = rows.reduce((s, r) => s + Number(r.protein), 0)
  const estimatedCalories = rows
    .filter((r) => {
      const t = trustOf(r.source)
      return t === 'estimated' || t === 'partial'
    })
    .reduce((s, r) => s + Number(r.calories), 0)
  const estimatedShare = totalCalories > 0 ? estimatedCalories / totalCalories : 0

  const findings: DayFinding[] = []
  const looksPartial = rows.length > 0 && totalCalories < PARTIAL_DAY_CALORIES

  if (looksPartial) {
    findings.push({
      code: 'partial_day',
      severity: 'warn',
      title: `${rows.length} ${rows.length === 1 ? 'entry' : 'entries'} totalling ${Math.round(totalCalories)} calories`,
      detail: `Under ${PARTIAL_DAY_CALORIES} calories for a whole day is far more likely to be a log that was not finished than a day that was really eaten. Read it as incomplete rather than as a deficit${
        targetCalories ? `, against a target of ${targetCalories}` : ''
      }.`,
    })
  } else if (rows.length === 1) {
    // A single entry that clears the threshold is a different case: plausible
    // as one big meal, still not a day.
    findings.push({
      code: 'single_entry_day',
      severity: 'note',
      title: `One entry for the whole day, ${Math.round(totalCalories)} calories`,
      detail: 'Plausible as a single large meal, but unlikely to be everything eaten.',
    })
  }

  // The day-level version of the row check. Worth having separately because a
  // day can reconcile while individual rows do not, and vice versa.
  const dayRec = reconcile({
    calories: totalCalories,
    protein: totalProtein,
    carbs: rows.reduce((s, r) => s + Number(r.carbs), 0),
    fats: rows.reduce((s, r) => s + Number(r.fats), 0),
  })
  if (dayRec.verdict === 'warn') {
    findings.push({
      code: 'day_disagrees',
      severity: 'warn',
      title: `The day's calories and macros are ${dayRec.errorPct}% apart`,
      detail: `${Math.round(dayRec.stated)} calories logged, but the macros come to ${Math.round(
        dayRec.derived
      )}. Both totals are shown to the client and they cannot both be right.`,
    })
  }

  if (estimatedShare > 0.5 && totalCalories > 0) {
    findings.push({
      code: 'mostly_estimated',
      severity: 'note',
      title: `${Math.round(estimatedShare * 100)}% of the day's calories are estimates`,
      detail:
        'Usable for a trend, not for arithmetic about a specific day. Worth knowing before drawing a conclusion from one day in isolation.',
    })
  }

  return {
    totalCalories: Math.round(totalCalories * 10) / 10,
    totalProtein: Math.round(totalProtein * 10) / 10,
    entries: rows.length,
    looksPartial,
    estimatedShare: Math.round(estimatedShare * 1000) / 1000,
    findings,
  }
}
