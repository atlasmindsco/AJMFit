/**
 * How much does this amount of this food weigh?
 *
 * WHY THIS FILE EXISTS. Three places in the app turned an amount and a unit
 * into grams, and two of them were wrong in the same way: they treated a
 * measure of SPACE as a measure of WEIGHT.
 *
 * lib/food-recognition.ts mapped every cup to 240 g, every tablespoon to 15 g
 * and every millilitre to 1 g. Measured against the food database's own answer
 * on 28 Dec 2026, "1 cup spinach" came out at 65 calories where the truth is 7
 * -- 9.6x over, because a cup of spinach weighs 25 g and not 240. The same
 * table gave a cup of honey 240 g where it weighs about 340. There is no
 * single gram weight for a cup, which is the whole point: a cup of lead and a
 * cup of feathers are the same cup.
 *
 * THE RULE THIS FILE ENFORCES, and it is the only interesting thing here:
 *
 *   A WEIGHT unit converts to grams by definition, for every food.
 *   A VOLUME unit converts to grams ONLY with that food's own density.
 *   A COUNT unit ("slice", "piece") converts to grams for no food at all
 *     without a portion weight for that food.
 *
 * So gramsFor() returns null far more often than the old table returned a
 * number, and that is the improvement. A null means "ask something that knows
 * this food", not "assume". Nothing in this file estimates.
 *
 * WHERE A DENSITY COMES FROM. USDA FoodData Central already sends portion
 * weights in the same search response the app reads its calories out of --
 * foodMeasures, each with a disseminationText like "1 cup" and a gramWeight.
 * The app was discarding them. gramsFromMeasures() reads them.
 *
 * MEASURED LIMIT, recorded so nobody is surprised: those portions come back
 * for some records and not others. Checked on 28 Dec 2026, "spinach raw"
 * (Survey/FNDDS) carried five measures including "1 cup" = 25 g, while "all
 * purpose flour" (Foundation) and "honey" (SR Legacy) carried none at all.
 * This is therefore a real fix for a part of the problem and not all of it.
 * Where there is no portion weight the caller must fall back to something
 * that is labelled as an estimate, never to a number from here.
 *
 * This file is pure and imports nothing, so a verifier can load it.
 */

/** One ounce, avoirdupois. A definition, not an estimate. */
export const OZ_IN_G = 28.35

/** One pound. 16 oz, to the same precision. */
export const LB_IN_G = 453.6

/**
 * One US fluid ounce in millilitres. Also a definition.
 *
 * Note how far this is from OZ_IN_G. "oz" written on a drink means this one
 * and "oz" written on a packet of chicken means the other, and reading one as
 * the other is the mistake this file is here to stop.
 */
export const FL_OZ_IN_ML = 29.5735

/**
 * One cup in millilitres, for LABELS: 240.
 *
 * The US customary cup is 236.588 ml, and the FDA uses 240 ml as the cup for
 * nutrition labelling (21 CFR 101.9). The gap is 1.4%, well inside what a
 * label rounds away, and a label is what the app is usually reading. Where
 * the number came from matters more than the number: this converts a volume
 * to a VOLUME. It never becomes grams without a density.
 */
export const CUP_IN_ML = 240

export type UnitKind = 'weight' | 'volume' | 'count'

/** Weight units, in grams each. Every food, no exceptions. */
const WEIGHT_IN_G: Record<string, number> = {
  g: 1,
  gram: 1,
  grams: 1,
  gm: 1,
  kg: 1000,
  kilogram: 1000,
  kilograms: 1000,
  oz: OZ_IN_G,
  ounce: OZ_IN_G,
  ounces: OZ_IN_G,
  lb: LB_IN_G,
  lbs: LB_IN_G,
  pound: LB_IN_G,
  pounds: LB_IN_G,
}

/** Volume units, in millilitres each. NOT grams. */
const VOLUME_IN_ML: Record<string, number> = {
  ml: 1,
  millilitre: 1,
  millilitres: 1,
  milliliter: 1,
  milliliters: 1,
  l: 1000,
  litre: 1000,
  litres: 1000,
  liter: 1000,
  liters: 1000,
  tsp: 4.92892,
  teaspoon: 4.92892,
  teaspoons: 4.92892,
  tbsp: 14.7868,
  tablespoon: 14.7868,
  tablespoons: 14.7868,
  cup: CUP_IN_ML,
  cups: CUP_IN_ML,
  pint: 473.176,
  pints: 473.176,
  quart: 946.353,
  quarts: 946.353,
  'fl oz': FL_OZ_IN_ML,
  floz: FL_OZ_IN_ML,
  'fluid ounce': FL_OZ_IN_ML,
  'fluid ounces': FL_OZ_IN_ML,
}

/**
 * Units that are a countable thing rather than a measurement.
 *
 * These have no conversion at all. A slice of bread is 28 g and a slice of
 * cake is 100, and neither is derivable from the word "slice".
 */
const COUNT_UNITS = new Set([
  'slice',
  'slices',
  'piece',
  'pieces',
  'scoop',
  'scoops',
  'serving',
  'servings',
  'bar',
  'bars',
  'egg',
  'eggs',
  'can',
  'cans',
  'bottle',
  'bottles',
  'packet',
  'packets',
])

/** Lower-cased, trimmed, inner whitespace collapsed. "FL  OZ" -> "fl oz". */
export function normaliseUnit(unit: string): string {
  return String(unit ?? '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/\.$/, '')
}

/** What kind of measurement is this word, if any? */
export function unitKind(unit: string): UnitKind | null {
  const u = normaliseUnit(unit)
  if (!u) return null
  if (u in WEIGHT_IN_G) return 'weight'
  if (u in VOLUME_IN_ML) return 'volume'
  if (COUNT_UNITS.has(u)) return 'count'
  return null
}

/** Grams, for a weight unit only. Null for volume, counts and nonsense. */
export function weightInGrams(amount: number, unit: string): number | null {
  if (!Number.isFinite(amount) || amount <= 0) return null
  const per = WEIGHT_IN_G[normaliseUnit(unit)]
  if (per === undefined) return null
  return amount * per
}

/** Millilitres, for a volume unit only. Null for weight, counts and nonsense. */
export function volumeInMl(amount: number, unit: string): number | null {
  if (!Number.isFinite(amount) || amount <= 0) return null
  const per = VOLUME_IN_ML[normaliseUnit(unit)]
  if (per === undefined) return null
  return amount * per
}

/** A portion weight as USDA FoodData Central sends it. */
export interface FoodMeasure {
  /** e.g. "1 cup", "1 tbsp", "1 slice". */
  disseminationText?: string
  /** What one of those weighs. */
  gramWeight?: number
  modifier?: string
}

/**
 * The gram weight of one `unit` of this food, from its own portion list.
 *
 * Matches on the unit word inside USDA's text, which looks like "1 cup",
 * "1 cup, chopped" or "1 tbsp". Only portions describing exactly ONE of the
 * unit are used -- "2 tbsp" would need dividing and USDA's text is not
 * reliable enough to parse arithmetic out of, so those are skipped rather
 * than guessed at.
 *
 * Returns null when this food has no portion for this unit, which is the
 * common case for Foundation and SR Legacy records.
 */
export function gramsPerUnitFromMeasures(
  unit: string,
  measures: FoodMeasure[] | undefined | null
): number | null {
  const u = normaliseUnit(unit)
  if (!u || !Array.isArray(measures) || measures.length === 0) return null

  // Match the singular and the plural of the unit, and nothing else. A bare
  // \b on "cup" would also match "cupcake"; the alternation is explicit.
  const singular = u.replace(/s$/, '')
  const forms = new Set([singular, `${singular}s`])

  for (const m of measures) {
    const text = normaliseUnit(m?.disseminationText ?? '')
    const grams = Number(m?.gramWeight)
    if (!text || !Number.isFinite(grams) || grams <= 0) continue

    // "1 cup", "1 cup, chopped", "1 tbsp" -- the leading amount must be 1.
    const match = text.match(/^(\d+(?:\.\d+)?)\s+([a-z ]+?)(?:,|$)/)
    if (!match) continue
    if (parseFloat(match[1]) !== 1) continue
    if (!forms.has(match[2].trim())) continue

    return grams
  }

  return null
}

/**
 * Grams for an amount of a food, or null when the app does not know.
 *
 * Null is a real answer and the caller must handle it. It means: this is a
 * volume or a count, and this food has no portion weight on file, so there is
 * no honest way to turn it into grams here.
 */
export function gramsFor(
  amount: number,
  unit: string,
  measures?: FoodMeasure[] | null
): number | null {
  if (!Number.isFinite(amount) || amount <= 0) return null

  // A weight is a weight. The food's identity is irrelevant and a portion
  // list cannot override a definition.
  const byWeight = weightInGrams(amount, unit)
  if (byWeight !== null) return byWeight

  // Everything else needs this food's own portion weight.
  const perUnit = gramsPerUnitFromMeasures(unit, measures)
  if (perUnit === null) return null
  return amount * perUnit
}
