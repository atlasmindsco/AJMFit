/**
 * Scaling a scanned label, instead of asking an AI to guess again.
 *
 * REPORTED 28 DECEMBER 2026, from a packet of Kirkwood ground chicken.
 * The label says 160 calories per 4 oz serving, four servings in a 16 oz
 * packet. Scanning it read the label correctly: 160 calories. Then the client
 * typed 16 (oz, the whole packet) and the calories came back "way higher" than
 * 640, with the protein wrong too.
 *
 * WHAT WAS HAPPENING. The barcode scan filled the macro boxes off the label and
 * kept no record that it had. Changing the amount called applyServing, which
 * called runTypedLookup("16 oz Kirkwood Ground Chicken") -- the TEXT lookup --
 * and that overwrote all four macros with an independent estimate of a phrase.
 *
 * So the label's own numbers were thrown away at the exact moment the client
 * did the one thing the screen invites them to do. 160 x 4 was never computed.
 * Nothing multiplied anything; a different source answered a different
 * question.
 *
 * THE FIX IS ARITHMETIC, AND THAT IS THE POINT. A label is a measurement. Once
 * we know what one serving weighs and what is in it, every other amount of that
 * food is a multiplication -- no estimate, no model, no network call, and the
 * same answer every time. An AI should never be asked a question a label has
 * already answered.
 *
 * WHAT THIS DELIBERATELY REFUSES. Scaling needs a weight per unit, and for
 * cups, tablespoons, slices and pieces of an arbitrary food we do not have one:
 * a cup of ground chicken is not a knowable weight. gramsForAmount returns null
 * for those, and the caller falls back to the lookup rather than inventing a
 * density. Refusing to answer is the whole reason the numbers can be trusted
 * when it does answer.
 */

/** Grams in one ounce. The same constant lib/servings.ts uses. */
export { OZ_IN_G } from '@/lib/portion-weight'
import { OZ_IN_G } from '@/lib/portion-weight'

export interface LabelBasis {
  /** What the label states for one serving. */
  calories: number
  protein: number
  carbs: number
  fats: number
  /** What that one serving weighs, in grams. 0 or less means unusable. */
  gramsPerServing: number
}

export interface ScaledMacros {
  calories: number
  protein: number
  carbs: number
  fats: number
}

/**
 * Is this basis solid enough to scale from?
 *
 * A serving weight is the whole mechanism, so no weight means no scaling. Every
 * macro must also be a real number: a label read as NaN would otherwise
 * propagate silently into a logged row, which is the failure
 * lib/food-recognition.ts already fixed once for zeros.
 */
export function usableBasis(basis: LabelBasis | null | undefined): basis is LabelBasis {
  if (!basis) return false
  if (!Number.isFinite(basis.gramsPerServing) || basis.gramsPerServing <= 0) return false
  for (const v of [basis.calories, basis.protein, basis.carbs, basis.fats]) {
    if (!Number.isFinite(v) || v < 0) return false
  }
  return true
}

/**
 * How many grams is `amount` of `unit`, for a food whose serving we know?
 *
 * null means "we cannot say", and the caller must not guess.
 *
 *   g        1 gram is 1 gram
 *   oz       28.35 g, a definition rather than an estimate
 *   serving  whatever the label says one serving weighs
 *
 * Everything else -- cup, tbsp, tsp, slice, piece, scoop, ml -- depends on the
 * food, and this module does not know the food.
 */
export function gramsForAmount(
  amount: number,
  unit: string,
  basis: LabelBasis | null | undefined
): number | null {
  if (!Number.isFinite(amount) || amount <= 0) return null
  if (!usableBasis(basis)) return null

  if (unit === 'g') return amount
  if (unit === 'oz') return amount * OZ_IN_G
  if (unit === 'serving') return amount * basis.gramsPerServing
  return null
}

/**
 * The label's numbers, for `grams` of the food.
 *
 * Rounded the way the rest of the food screen rounds: calories whole, macros to
 * one decimal. A quarter of a gram of protein is not a measurement anybody
 * needs, and trailing noise makes a computed figure look less certain than it
 * is.
 */
export function scaleLabel(basis: LabelBasis, grams: number): ScaledMacros {
  const f = grams / basis.gramsPerServing
  return {
    calories: Math.round(basis.calories * f),
    protein: Math.round(basis.protein * f * 10) / 10,
    carbs: Math.round(basis.carbs * f * 10) / 10,
    fats: Math.round(basis.fats * f * 10) / 10,
  }
}

/**
 * The whole job: an amount and a unit in, the label's own macros out.
 *
 * null when it cannot be done from the label alone, which tells the caller to
 * fall back to the lookup rather than to publish a guess as a measurement.
 */
export function macrosForAmount(
  amount: number,
  unit: string,
  basis: LabelBasis | null | undefined
): ScaledMacros | null {
  const grams = gramsForAmount(amount, unit, basis)
  if (grams == null || !usableBasis(basis)) return null
  return scaleLabel(basis, grams)
}
