import type { Allergen } from '@/lib/food-preferences'

/**
 * What each of the 89 generic foods in FOOD_TABLE contains.
 *
 * WHY THIS BLOCKED SOMETHING. The meal plan generator can swap one ingredient
 * for another, but the swap was never switched on, because swapping a food
 * into a plan for a client with an allergy needs to know what the replacement
 * contains, and nothing recorded that. The meal LIBRARY carries allergens per
 * meal; the food TABLE carried none. So the swap could not be made safe and
 * was left off.
 *
 * TWO LISTS, AND THE DIFFERENCE IS THE WHOLE POINT.
 *
 * `contains` is what the food is. Cheddar is dairy. Prawns are shellfish.
 * Seitan is wheat gluten -- it is made of it. These do not depend on brand,
 * recipe or country, and a client who cannot eat the allergen cannot eat the
 * food.
 *
 * `oftenContains` is what a given packet might contain. A protein bar may have
 * dairy, soy, peanuts, tree nuts and wheat in it, or none of them. Oats are
 * gluten-free as a grain and are nearly always milled where wheat is milled.
 * These CANNOT be resolved from a generic food name, and pretending otherwise
 * is how an allergic client gets handed a plan that looks checked.
 *
 * So `oftenContains` never means safe and never means unsafe. It means ask.
 * The brief is explicit -- "Do not guarantee allergen safety based on
 * incomplete ingredient information" -- and a generic name IS incomplete
 * information. Code that needs a yes or no gets a refusal here, not a guess.
 *
 * TWO JUDGEMENT CALLS WORTH NAMING.
 *
 * Coconut is listed as a tree nut. Botanically it is a drupe, and many people
 * with tree-nut allergies eat it safely, but the US FDA classifies it as a
 * tree nut and a client who has been told to avoid tree nuts has usually been
 * told that on the FDA's definition. Being wrong in the cautious direction
 * costs a swap; being wrong the other way costs more.
 *
 * Rye is listed as wheat_gluten. It is not wheat, but the allergen this app
 * records is "wheat or gluten", and rye has gluten.
 *
 * THIS IS NOT AN INGREDIENT DATABASE. It is nine yes/no questions about 89
 * generic foods, hand-entered on 29 December 2026 and checked against the
 * meal library's own allergen tags where the two overlap. It does not know
 * about a specific product, and a scanned barcode's own allergen data should
 * always win over it.
 */

export interface FoodAllergenFacts {
  /** Inherent in the food. Brand cannot change these. */
  contains: Allergen[]
  /** Depends on the product. Never read as either safe or unsafe. */
  oftenContains: Allergen[]
}

const F = (contains: Allergen[], oftenContains: Allergen[] = []): FoodAllergenFacts => ({
  contains,
  oftenContains,
})

export const FOOD_ALLERGENS: Record<string, FoodAllergenFacts> = {
  water: F([]),

  // Dairy
  halloumi: F(['dairy']),
  skyr: F(['dairy']),
  cheddar: F(['dairy']),
  greek_yoghurt_0: F(['dairy']),
  cottage_cheese: F(['dairy']),
  cream_cheese: F(['dairy']),
  parmesan: F(['dairy']),
  soured_cream: F(['dairy']),
  milk_semi: F(['dairy']),
  milk_skimmed: F(['dairy']),
  whey: F(['dairy']),

  // Eggs
  egg: F(['eggs']),
  egg_white: F(['eggs']),

  // Meat -- plain cuts carry none of the nine
  chicken_breast: F([]),
  chicken_thigh: F([]),
  turkey_breast: F([]),
  turkey_mince_5: F([]),
  beef_mince_5: F([]),
  pork_loin: F([]),
  // Jerky is marinated, and the marinade is usually soy sauce.
  jerky: F([], ['soy', 'wheat_gluten']),

  // Fish and shellfish
  salmon: F(['fish']),
  salmon_tinned: F(['fish']),
  smoked_salmon: F(['fish']),
  cod: F(['fish']),
  tuna_water: F(['fish']),
  prawns: F(['shellfish']),

  // Soy
  tofu_firm: F(['soy']),
  tempeh: F(['soy']),
  edamame: F(['soy']),
  soy_milk: F(['soy']),
  // Standard soy sauce is brewed with wheat. Tamari is not, and is a separate
  // product, so the generic name carries wheat.
  soy_sauce: F(['soy', 'wheat_gluten']),

  // Gluten by composition
  seitan: F(['wheat_gluten']),
  couscous_cooked: F(['wheat_gluten']),
  bread_wholemeal: F(['wheat_gluten'], ['soy', 'sesame']),
  bread_rye: F(['wheat_gluten'], ['sesame']),
  pitta: F(['wheat_gluten'], ['sesame']),
  // A flour tortilla has wheat; a corn one does not. The table's entry is the
  // flour kind, which is what the meals using it describe.
  tortilla: F(['wheat_gluten'], ['soy']),
  crackers: F(['wheat_gluten'], ['sesame', 'soy']),
  pasta_cooked: F(['wheat_gluten'], ['eggs']),
  noodles_cooked: F(['wheat_gluten'], ['eggs']),

  // Oats: gluten-free grain, milled with wheat nearly everywhere.
  oats: F([], ['wheat_gluten']),
  oat_milk: F([], ['wheat_gluten']),
  granola: F([], ['wheat_gluten', 'tree_nuts', 'peanuts', 'soy']),

  // Nuts and seeds
  peanut_butter: F(['peanuts'], ['tree_nuts']),
  almonds: F(['tree_nuts']),
  tahini: F(['sesame']),
  chia: F([]),
  // See the note above on coconut.
  coconut_milk_light: F(['tree_nuts']),

  // Composite foods
  hummus: F(['sesame']),
  falafel: F(['sesame'], ['wheat_gluten']),
  mayo_light: F(['eggs'], ['soy']),
  // Anchovies and parmesan are both in a classic Caesar.
  caesar_dressing: F(['dairy', 'eggs', 'fish'], ['wheat_gluten']),
  // Highly brand-dependent: this one is almost entirely oftenContains.
  protein_bar: F([], ['dairy', 'soy', 'peanuts', 'tree_nuts', 'wheat_gluten']),

  // Pulses and grains with none of the nine
  pea_protein: F([]),
  rice_cooked: F([]),
  rice_brown_cooked: F([]),
  quinoa_cooked: F([]),
  lentils_dry: F([]),
  chickpeas: F([]),
  chickpeas_roasted: F([]),
  black_beans: F([]),
  kidney_beans: F([]),
  white_beans: F([]),
  beans_baked: F([]),
  peas: F([]),

  // Fruit and vegetables
  berries: F([]),
  banana: F([]),
  apple: F([]),
  pineapple: F([]),
  avocado: F([]),
  spinach: F([]),
  kale: F([]),
  broccoli: F([]),
  asparagus: F([]),
  green_beans: F([]),
  peppers: F([]),
  mixed_veg: F([]),
  salad_leaves: F([]),
  cucumber: F([]),
  carrot: F([]),
  sweetcorn: F([]),
  potatoes: F([]),
  sweet_potato: F([]),
  tomatoes_tinned: F([]),
  salsa: F([]),
  marinara: F([]),

  // Fats and sweeteners
  olive_oil: F([]),
  honey: F([]),
}

/** How a food's allergen facts answer a question about one allergen. */
export type AllergenVerdict = 'contains' | 'may_contain' | 'free_of' | 'unknown'

/**
 * Whether a food carries an allergen.
 *
 * Four answers, not two. `unknown` is returned for a food that is not in the
 * table at all, and is NOT the same as `free_of`: a food nobody has tagged is
 * a food nobody has checked. Code that treats a missing entry as safe is how
 * an untagged food reaches an allergic client.
 */
export function verdictFor(foodRef: string, allergen: Allergen): AllergenVerdict {
  const facts = FOOD_ALLERGENS[foodRef]
  if (!facts) return 'unknown'
  if (facts.contains.includes(allergen)) return 'contains'
  if (facts.oftenContains.includes(allergen)) return 'may_contain'
  return 'free_of'
}

/**
 * Whether a food may be given to someone avoiding these allergens.
 *
 * Only `free_of` on every allergen passes. `may_contain` and `unknown` both
 * fail, which is the whole reason this file exists: a swap must be refusable,
 * and the two uncertain answers are the ones a convenient implementation would
 * quietly round down to yes.
 */
export function isSafeFor(foodRef: string, avoiding: Allergen[]): boolean {
  for (const allergen of avoiding) {
    if (verdictFor(foodRef, allergen) !== 'free_of') return false
  }
  return true
}

/** Why a food was refused, for a message a person reads. */
export function refusalFor(
  foodRef: string,
  avoiding: Allergen[]
): { allergen: Allergen; verdict: AllergenVerdict } | null {
  for (const allergen of avoiding) {
    const verdict = verdictFor(foodRef, allergen)
    if (verdict !== 'free_of') return { allergen, verdict }
  }
  return null
}
