/**
 * How much to trust a scanned product's numbers.
 *
 * WHAT WAS WRONG. lib/food-recognition.ts returned `confidence: 'high'` as a
 * hardcoded literal on every barcode scan, and that value is written to
 * food_logs.confidence. The barcode path is the one clients actually use --
 * the ten most-logged foods in the app are all branded packaged products -- so
 * this was the strongest claim in the app sitting on the weakest data.
 *
 * WHERE THE DATA COMES FROM. Open Food Facts describes itself, on
 * https://world.openfoodfacts.org/who-we-are (read 29 Dec 2026), as "a
 * collaborative project with contributors from all around the world", who
 * "add products to the database". Neither that page nor
 * https://world.openfoodfacts.org/data states that the nutrition data is
 * verified, checked or reviewed by anyone. It is contributor-entered: a step
 * further from the manufacturer than the USDA Branded records that
 * lib/food-provenance.ts already stopped calling verified. The database is
 * published under the Open Database License (ODbL) 1.0, with its contents
 * under the Database Contents License.
 *
 * MEASURED, 200 US products across eight categories clients log, 29 Dec 2026:
 *
 *   human-checked by a contributor (en:checked)        1 of 200  (0.5%)
 *   carrying OFF's own kcal-vs-nutrients mismatch tag  71 of 200 (36%)
 *   energy absent entirely                              4 of 200
 *
 *   the label's stated calories vs the calories its own protein, carbs and
 *   fat imply, 194 products carrying both:
 *     median         5.0%       <- ordinary rounding
 *     p75           11.7%
 *     p90           23.6%
 *     p99           88.8%
 *     worst          158%
 *     over 10% apart   27.3%
 *     over 25% apart  ~10%
 *
 * THE DESIGN FOLLOWS THAT SHAPE, and it is the same split that worked for the
 * USDA search results: WHO said it and WHETHER IT HANGS TOGETHER are two
 * different questions, so they get two different fields.
 *
 *   provenance  -> 'crowdsourced'. Said in words, never a green tick.
 *   confidence  -> whether the label's own figures reconcile with each other.
 *
 * The median product is 5% out, because manufacturers round and the 4/4/9
 * factors are themselves approximations. So a small gap is not a defect and
 * must not be reported as one. A gap of 25% or more is the label disagreeing
 * with itself, and that is worth a client's attention.
 *
 * WHAT THIS MUST NEVER DO. It never rewrites the label. The brief is explicit
 * -- "Do not automatically overwrite manufacturer calories using a simplified
 * macro calculation" -- and a 4/4/9 estimate is exactly such a calculation.
 * Where the numbers disagree this module says so and leaves them alone.
 */

/** The 4/4/9 factors. Approximations, which is why the thresholds are wide. */
const KCAL_PER_G_PROTEIN = 4
const KCAL_PER_G_CARB = 4
const KCAL_PER_G_FAT = 9

/** Below this, a gap is ordinary rounding. Median measured product: 5.0%. */
export const RECONCILES_WITHIN_PERCENT = 10
/** At or above this, the label disagrees with itself. ~10% of products. */
export const DISAGREES_FROM_PERCENT = 25

/**
 * Open Food Facts quality tags that bear on NUTRITION.
 *
 * Most tags a product carries are about environmental score, packaging or
 * ingredient origins. Counting those as nutrition problems would overstate
 * the case badly: every one of the first seven products measured carried a
 * warning, and almost all of them were eco-score noise. Only these mean the
 * nutrition numbers themselves are in question.
 */
const MISMATCH_TAGS = [
  'en:nutrition-energy-value-in-kcal-does-not-match-value-computed-from-other-nutrients',
  'en:nutrition-energy-value-in-kj-does-not-match-value-computed-from-other-nutrients',
]
const SOFT_MISMATCH_TAGS = [
  'en:nutrition-energy-value-in-kcal-may-not-match-value-computed-from-other-nutrients',
  'en:nutrition-energy-value-in-kcal-does-not-match-value-in-kj',
  'en:nutrition-3-or-more-values-are-identical',
]

export interface OffQualitySignals {
  /** en:checked -- a contributor has reviewed it. Measured at 0.5%. */
  humanChecked: boolean
  /** False when OFF says the nutrition facts are still to be completed. */
  nutritionComplete: boolean
  /** Per 100 g, as the label states them. null means ABSENT, not zero. */
  statedCaloriesPer100: number | null
  proteinPer100: number | null
  carbsPer100: number | null
  fatsPer100: number | null
  /** data_quality_errors_tags and data_quality_warnings_tags, combined. */
  qualityTags: string[]
}

export type ScanConfidence = 'high' | 'medium' | 'low'

export interface QualityJudgment {
  confidence: ScanConfidence
  /**
   * Said to the client in plain words, or null when there is nothing to say.
   * Never shaming, never alarming: a disagreeing label is the manufacturer's
   * problem and not the client's.
   */
  note: string | null
  /** How far the stated calories are from what the macros imply, as a %. */
  gapPercent: number | null
  /** Machine-readable, for the coach dashboard and for counting. */
  flags: string[]
}

/**
 * Does the label's calorie figure agree with its own macros?
 *
 * Returns null when the comparison cannot be made -- no stated energy, or no
 * macros at all. A comparison that cannot be made is not a pass.
 */
export function caloriesGapPercent(signals: OffQualitySignals): number | null {
  const { statedCaloriesPer100, proteinPer100, carbsPer100, fatsPer100 } = signals
  if (statedCaloriesPer100 === null || statedCaloriesPer100 <= 0) return null
  // All three absent means there is nothing to reconcile against. One or two
  // absent is treated as zero for this purpose only, because a label that
  // omits fat is usually a label with no fat -- but see missingMacros below,
  // which reports the absence separately rather than hiding it here.
  if (proteinPer100 === null && carbsPer100 === null && fatsPer100 === null) return null
  const implied =
    (proteinPer100 ?? 0) * KCAL_PER_G_PROTEIN +
    (carbsPer100 ?? 0) * KCAL_PER_G_CARB +
    (fatsPer100 ?? 0) * KCAL_PER_G_FAT
  if (implied <= 0) return null
  return (Math.abs(statedCaloriesPer100 - implied) / statedCaloriesPer100) * 100
}

/**
 * Which macros the label does not state at all.
 *
 * MISSING IS NOT ZERO. The brief asks for exactly this distinction, and the
 * app had been collapsing it: a nutrient absent from the record was read as
 * 0 g and shown to the client as a confirmed zero. Measured on USDA branded
 * records, 2 of 121 are missing protein entirely.
 */
export function missingMacros(signals: OffQualitySignals): string[] {
  const out: string[] = []
  if (signals.proteinPer100 === null) out.push('protein')
  if (signals.carbsPer100 === null) out.push('carbs')
  if (signals.fatsPer100 === null) out.push('fat')
  return out
}

export function judgeScan(signals: OffQualitySignals): QualityJudgment {
  const flags: string[] = []
  const gap = caloriesGapPercent(signals)
  const missing = missingMacros(signals)
  const tags = signals.qualityTags ?? []

  if (signals.humanChecked) flags.push('human_checked')
  if (missing.length > 0) flags.push(`missing:${missing.join('+')}`)

  const hardMismatch = MISMATCH_TAGS.some((t) => tags.includes(t))
  const softMismatch = SOFT_MISMATCH_TAGS.some((t) => tags.includes(t))
  if (hardMismatch) flags.push('off_mismatch_error')
  else if (softMismatch) flags.push('off_mismatch_warning')

  // R1. The facts are not filled in. Nothing else matters.
  if (!signals.nutritionComplete) {
    flags.push('nutrition_incomplete')
    return {
      confidence: 'low',
      note: 'Nobody has finished filling in this product\u2019s nutrition facts. Check them against the packet before you log it.',
      gapPercent: gap,
      flags,
    }
  }

  // R2. No calorie figure to work from.
  if (signals.statedCaloriesPer100 === null) {
    flags.push('no_stated_calories')
    return {
      confidence: 'low',
      note: 'This product has no calorie figure on record. Type it from the packet.',
      gapPercent: null,
      flags,
    }
  }

  /*
   * R3. The label disagrees with itself BY OUR OWN ARITHMETIC.
   *
   * This used to fire on OFF's mismatch tag as well, and measurement showed
   * why that was wrong: run against 100 real products, it produced the line
   * "the calories ... do not agree -- they are 1% apart", and another at 3%.
   * Self-contradictory nonsense on a client's screen.
   *
   * The cause is that OFF computes its own check differently -- it counts
   * fibre and polyols, which carry energy and are not in the three figures
   * here -- so its tag can fire on a record whose headline numbers reconcile
   * perfectly. Both calculations are defensible; what is not defensible is
   * quoting OUR percentage while citing THEIR verdict.
   *
   * So the strong claim is made only where our own measurement supports it,
   * and the tag alone is handled at R3b below, without a percentage.
   */
  if (gap !== null && gap >= DISAGREES_FROM_PERCENT) {
    flags.push('calories_disagree')
    return {
      confidence: 'low',
      note: `The calories on this record and its own protein, carbs and fat do not agree \u2014 they are ${Math.round(
        gap
      )}% apart. Worth checking against the packet.`,
      gapPercent: gap,
      flags,
    }
  }

  /*
   * R3b. Open Food Facts' own check says the energy figure does not match the
   * nutrients, and ours does not corroborate that. Something is off, but not
   * something this module can quantify, so it says so without a number and
   * without the stronger 'low'.
   */
  if (hardMismatch) {
    return {
      confidence: 'medium',
      note: 'Open Food Facts flags this product\u2019s calorie figure as not matching its listed nutrients. The numbers may still be right, but they are worth a look.',
      gapPercent: gap,
      flags,
    }
  }

  // R4. A macro is absent. Not a zero, and not a reason to distrust the rest.
  if (missing.length > 0) {
    return {
      confidence: 'medium',
      note: `This record does not list ${missing.join(' or ')}, so ${
        missing.length === 1 ? 'that figure is' : 'those figures are'
      } blank rather than zero.`,
      gapPercent: gap,
      flags,
    }
  }

  // R5. A gap wide enough to mention but not to doubt.
  if (softMismatch || (gap !== null && gap > RECONCILES_WITHIN_PERCENT)) {
    return {
      confidence: 'medium',
      note: null,
      gapPercent: gap,
      flags,
    }
  }

  // R6. Everything the record states hangs together.
  //
  // 'high' here is a statement about INTERNAL CONSISTENCY and nothing else.
  // Who supplied the numbers is carried separately, as provenance, and for a
  // scan that is always 'crowdsourced'. The two must not be conflated: that
  // conflation is what put a green "verified" tick on 123 of 300 USDA search
  // results until it was fixed on 28 Dec 2026.
  flags.push('reconciles') // note
  return { confidence: 'high', note: null, gapPercent: gap, flags }
}
