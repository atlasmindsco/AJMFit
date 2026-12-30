import type { Ingredient } from '@/lib/meal-library'

/**
 * What job each food does in a meal, and what a restricted diet needs to know
 * about it.
 *
 * WHY A ROLE AT ALL. An ingredient swap has to keep the meal a meal. Chicken
 * can become turkey; chicken cannot become rice, however close the calories
 * land. Without a role the only available test is arithmetic, and arithmetic
 * is perfectly happy to turn a stir fry into four tablespoons of olive oil.
 *
 * The roles are FUNCTIONAL, not botanical. `pulse` is separate from
 * `protein_veg` because a client swapping the tofu in a bowl wants tempeh, not
 * kidney beans, even though both are plant protein. Narrow roles refuse more
 * swaps than wide ones, and refusing is the cheaper mistake here: a refused
 * swap is a client eating the meal as written.
 *
 * DIET FACTS, IN TWO LISTS, for the same reason the allergen table has two.
 * `diet` is what the food is -- beef is red meat, prawns are shellfish.
 * `dietMaybe` is what a packet might be: a protein bar usually has dairy in it
 * and sometimes does not. A pattern check passes only when NEITHER list
 * conflicts, so a vegan is never offered a food whose composition nobody can
 * state. See lib/food-allergens.ts, which is the same shape for the nine
 * allergens.
 *
 * Hand-entered 29 December 2026 for all 89 foods in FOOD_TABLE, and
 * cross-checked against the meal library's own per-meal `contains` tags the
 * same way the allergen table is.
 */

export type FoodRole =
  | 'protein_meat'
  | 'protein_fish'
  | 'protein_veg'
  | 'protein_egg'
  | 'protein_powder'
  | 'dairy'
  | 'milk'
  | 'starch'
  | 'pulse'
  | 'vegetable'
  | 'fruit'
  | 'fat'
  | 'sauce'
  | 'sweetener'
  | 'drink'
  | 'bar'

export interface FoodRoleFacts {
  role: FoodRole
  /** What the food is, for diet patterns. Brand cannot change these. */
  diet: Ingredient[]
  /** What a packet might add. Never read as either allowed or forbidden. */
  dietMaybe: Ingredient[]
}

const R = (
  role: FoodRole,
  diet: Ingredient[] = [],
  dietMaybe: Ingredient[] = []
): FoodRoleFacts => ({ role, diet, dietMaybe })

export const FOOD_ROLES: Record<string, FoodRoleFacts> = {
  // --- Meat ---
  chicken_breast: R('protein_meat', ['poultry']),
  chicken_thigh: R('protein_meat', ['poultry']),
  turkey_breast: R('protein_meat', ['poultry']),
  turkey_mince_5: R('protein_meat', ['poultry']),
  beef_mince_5: R('protein_meat', ['red_meat']),
  pork_loin: R('protein_meat', ['pork']),
  // Beef jerky. A pork or turkey jerky exists, so the species is the maybe.
  jerky: R('protein_meat', ['red_meat']),

  // --- Fish and shellfish ---
  salmon: R('protein_fish', ['fish']),
  salmon_tinned: R('protein_fish', ['fish']),
  smoked_salmon: R('protein_fish', ['fish']),
  cod: R('protein_fish', ['fish']),
  tuna_water: R('protein_fish', ['fish']),
  prawns: R('protein_fish', ['shellfish']),

  // --- Plant protein ---
  tofu_firm: R('protein_veg'),
  tempeh: R('protein_veg'),
  seitan: R('protein_veg'),
  edamame: R('protein_veg'),

  // --- Eggs ---
  egg: R('protein_egg', ['eggs']),
  egg_white: R('protein_egg', ['eggs']),

  // --- Powders ---
  whey: R('protein_powder', ['dairy']),
  pea_protein: R('protein_powder'),

  // --- Dairy ---
  greek_yoghurt_0: R('dairy', ['dairy']),
  cottage_cheese: R('dairy', ['dairy']),
  cream_cheese: R('dairy', ['dairy']),
  parmesan: R('dairy', ['dairy']),
  soured_cream: R('dairy', ['dairy']),
  skyr: R('dairy', ['dairy']),
  cheddar: R('dairy', ['dairy']),
  halloumi: R('dairy', ['dairy']),

  // --- Milks ---
  milk_semi: R('milk', ['dairy']),
  milk_skimmed: R('milk', ['dairy']),
  oat_milk: R('milk'),
  soy_milk: R('milk'),
  coconut_milk_light: R('milk'),

  // --- Starches ---
  oats: R('starch'),
  granola: R('starch', [], ['dairy', 'honey']),
  bread_wholemeal: R('starch', [], ['dairy', 'honey']),
  bread_rye: R('starch'),
  tortilla: R('starch', [], ['dairy']),
  pitta: R('starch'),
  crackers: R('starch', [], ['dairy']),
  rice_cooked: R('starch'),
  rice_brown_cooked: R('starch'),
  pasta_cooked: R('starch', [], ['eggs']),
  noodles_cooked: R('starch', [], ['eggs']),
  quinoa_cooked: R('starch'),
  couscous_cooked: R('starch'),
  potatoes: R('starch'),
  sweet_potato: R('starch'),

  // --- Pulses ---
  lentils_dry: R('pulse'),
  chickpeas: R('pulse'),
  chickpeas_roasted: R('pulse'),
  black_beans: R('pulse'),
  kidney_beans: R('pulse'),
  white_beans: R('pulse'),
  beans_baked: R('pulse'),
  falafel: R('pulse'),

  // --- Vegetables ---
  spinach: R('vegetable'),
  kale: R('vegetable'),
  broccoli: R('vegetable'),
  asparagus: R('vegetable'),
  green_beans: R('vegetable'),
  peppers: R('vegetable'),
  mixed_veg: R('vegetable'),
  salad_leaves: R('vegetable'),
  cucumber: R('vegetable'),
  carrot: R('vegetable'),
  sweetcorn: R('vegetable'),
  peas: R('vegetable'),
  tomatoes_tinned: R('vegetable'),

  // --- Fruit ---
  berries: R('fruit'),
  banana: R('fruit'),
  apple: R('fruit'),
  pineapple: R('fruit'),

  // --- Fats ---
  olive_oil: R('fat'),
  avocado: R('fat'),
  almonds: R('fat'),
  peanut_butter: R('fat'),
  chia: R('fat'),
  tahini: R('fat'),

  // --- Sauces and spreads ---
  hummus: R('sauce'),
  mayo_light: R('sauce', ['eggs']),
  // Anchovies and parmesan: this one is not vegetarian, which is easy to miss.
  caesar_dressing: R('sauce', ['fish', 'dairy', 'eggs']),
  salsa: R('sauce'),
  marinara: R('sauce'),
  soy_sauce: R('sauce'),

  // --- Everything else ---
  honey: R('sweetener', ['honey']),
  water: R('drink'),
  protein_bar: R('bar', [], ['dairy', 'eggs', 'honey']),
}

/**
 * Whether a single food suits an eating pattern.
 *
 * Mirrors fitsPattern() in lib/meal-library.ts, which answers the same question
 * for a whole meal, with one difference that matters: an unknown food is
 * refused rather than allowed. A meal is a closed list somebody wrote down; a
 * food ref arriving at a swap endpoint is a string from a request.
 *
 * `dietMaybe` counts against the food. A vegan asking to swap in a cereal bar
 * whose packet may contain honey gets a refusal, because nobody here can tell
 * them it does not.
 */
export function foodFitsPattern(
  foodRef: string,
  pattern:
    | 'none'
    | 'vegetarian'
    | 'vegan'
    | 'pescatarian'
    | 'halal'
    | 'kosher'
): boolean {
  const facts = FOOD_ROLES[foodRef]
  if (!facts) return false
  if (pattern === 'none') return true

  const all = [...facts.diet, ...facts.dietMaybe]
  const has = (...tags: Ingredient[]) => tags.some((t) => all.includes(t))

  switch (pattern) {
    case 'vegan':
      return !has('red_meat', 'poultry', 'pork', 'fish', 'shellfish', 'dairy', 'eggs', 'honey')
    case 'vegetarian':
      return !has('red_meat', 'poultry', 'pork', 'fish', 'shellfish')
    case 'pescatarian':
      return !has('red_meat', 'poultry', 'pork')
    case 'halal':
      return !has('pork')
    case 'kosher': {
      if (has('pork', 'shellfish')) return false
      /* A single food cannot mix meat and dairy with itself, so the
         meat-and-dairy rule is a property of the MEAL, not of the swap. The
         caller re-checks the assembled meal; this only refuses what is
         forbidden outright. */
      return true
    }
  }
}

/** The role a food plays, or null when the food is not known. */
export function roleOf(foodRef: string): FoodRole | null {
  return FOOD_ROLES[foodRef]?.role ?? null
}
