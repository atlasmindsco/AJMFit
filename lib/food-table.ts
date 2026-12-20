/**
 * What 100g of each ingredient contains.
 *
 * WHY THIS FILE EXISTS, AND WHY IT IS A MOVE RATHER THAN A NEW TABLE.
 *
 * These values have been correct and in use since the portions work: they were
 * the reference table inside tools/verify-meal-portions.ts, which adds every
 * meal's portion list up and fails when a meal drifts more than 12% from its
 * stated calories or protein. That check is how the first draft of the portions
 * file was corrected rather than shipped, and it still runs, still against this
 * data -- the verifier now imports it from here instead of holding its own copy.
 *
 * But being inside a test file meant the APPLICATION could not read it. The app
 * knew "270g Greek yoghurt" and did not know what 100g of Greek yoghurt
 * contains, so two things were impossible to compute:
 *
 *   - changing a serving size and getting honest numbers back
 *   - swapping one ingredient for another
 *
 * Both were asked for. Neither needed new nutrition data. They needed the data
 * that already existed to be somewhere the app could reach, which is all this
 * file is. Not one number changed in the move; the values were copied
 * programmatically, not retyped, and the count is checked.
 *
 * WHERE THE VALUES COME FROM. Standard food composition tables, cooked where
 * the portion says cooked. They are not brand-accurate and are not meant to be:
 * the question they answer is whether a portion list lands near its stated
 * macros, not whether one supermarket's yoghurt is 59 or 61 calories.
 *
 * WHAT IS DELIBERATELY MISSING. Fibre, sodium and sugar. They were asked for
 * "where available" and they are not available -- not here, not in the meal
 * library. So they are modelled as genuinely unknown rather than quietly zero,
 * because a sodium figure of 0 against a halloumi dish is not a gap, it is a
 * false statement. FOOD_MICROS below is empty on purpose and nutritionFor
 * returns null for every one of them. When a value is actually sourced for a
 * food, it goes in that table and starts being reported for that food only; a
 * day's total stays null until EVERY ingredient in it is known, because a
 * partial sum presented as a total understates it.
 */

/** Per 100g: calories, protein, carbs, fats. */
export type Macros100 = readonly [number, number, number, number]

/** Per 100g. Every field optional because most are genuinely not known. */
export interface Micros100 {
  fiber?: number
  sodium?: number
  sugar?: number
}

/**
 * Grams of a food, and the key it resolves through. Structural on purpose so
 * this file imports nothing: Portion in lib/meal-portions.ts satisfies it, and
 * so does anything else that carries an amount and a reference.
 */
export interface WeighedFood {
  grams: number
  ref: string
}

/** A computed amount. Null means not known, and never zero standing in for it. */
export interface Nutrition {
  calories: number
  protein: number
  carbs: number
  fats: number
  fiber: number | null
  sodium: number | null
  sugar: number | null
}

export const FOOD_TABLE: Record<string, Macros100> = {
  water: [0, 0, 0, 0],
  // Added alongside the twelve meals that fill the measured gaps. The quick
  // dinners lean on tinned fish, frozen veg and a cooked chicken, none of
  // which the original forty-four needed.
  salmon_tinned: [142, 21, 0, 6],
  peas: [81, 5.4, 14, 0.4],
  halloumi: [321, 22, 2.2, 25],
  couscous_cooked: [112, 3.8, 23, 0.2],
  oat_milk: [45, 0.8, 7.0, 1.5],
  skyr: [63, 11, 4, 0.2],
  cheddar: [402, 25, 1.3, 33],
  beans_baked: [78, 4.8, 13, 0.5],
  // Dairy and eggs
  greek_yoghurt_0: [59, 10.2, 3.6, 0.4],
  cottage_cheese: [98, 11, 3.4, 4.3],
  cream_cheese: [342, 6, 4, 34],
  parmesan: [420, 38, 4, 28],
  soured_cream: [198, 2.4, 4.6, 19],
  milk_semi: [50, 3.4, 4.8, 1.8],
  milk_skimmed: [35, 3.4, 5, 0.2],
  egg: [143, 12.6, 0.7, 9.5],
  egg_white: [52, 11, 0.7, 0.2],
  // Meat and fish
  chicken_breast: [165, 31, 0, 3.6],
  chicken_thigh: [179, 24.8, 0, 8.2],
  turkey_breast: [135, 29, 0, 1.7],
  turkey_mince_5: [152, 27, 0, 5],
  beef_mince_5: [170, 27, 0, 7],
  pork_loin: [160, 28, 0, 5],
  salmon: [208, 20, 0, 13],
  smoked_salmon: [117, 18, 0, 4.3],
  cod: [90, 20, 0, 0.7],
  tuna_water: [116, 26, 0, 1],
  prawns: [99, 24, 0.2, 0.3],
  jerky: [280, 33, 11, 11],
  // Plant protein
  tofu_firm: [144, 17, 2.8, 8.7],
  tempeh: [192, 20, 7.6, 11],
  /* CORRECTED 19 Dec 2026, carbs 14 -> 6. The row contradicted itself: 25g
     protein, 14g carbs and 2g fat come to 174 calories by 4/4/9, not the 141
     stated -- a 23% gap, and the largest in the table among foods with little
     fibre to explain it (chicken, cod, egg, whey and pea protein all reconcile
     within 6%). Published values vary widely by brand -- roughly 107-148 cal,
     18-30g protein, 5-14g carbs -- so no single figure is authoritative, and
     USDA FoodData Central carries only branded labels. But 141 cal and 25g
     protein sit mid-range and match a commonly cited pair, while 14g carbs sits
     at the very top of the range when most sources cluster near 6. At 6g the
     row reconciles to 142 against its stated 141. Arithmetic and the modal
     published figures point the same way, so the carbs figure was the outlier.
     Seitan still varies by brand; this is a reference value, not a label. */
  seitan: [141, 25, 6, 2],
  edamame: [122, 11, 10, 5],
  pea_protein: [400, 80, 5, 7],
  whey: [400, 80, 10, 5],
  protein_bar: [367, 33, 40, 12],
  // Grains and starch
  oats: [380, 13, 67, 7],
  bread_wholemeal: [247, 13, 41, 3.4],
  bread_rye: [259, 9, 48, 3.3],
  tortilla: [310, 8, 51, 7],
  pitta: [275, 9, 55, 1.2],
  crackers: [430, 9, 70, 13],
  rice_cooked: [130, 2.7, 28, 0.3],
  rice_brown_cooked: [123, 2.7, 26, 1],
  pasta_cooked: [158, 6, 31, 0.9],
  noodles_cooked: [138, 4.5, 25, 2.1],
  quinoa_cooked: [120, 4.4, 21, 1.9],
  granola: [471, 10, 64, 20],
  potatoes: [77, 2, 17, 0.1],
  sweet_potato: [86, 1.6, 20, 0.1],
  // Pulses
  lentils_dry: [352, 25, 60, 1],
  chickpeas: [139, 7.3, 22, 2.6],
  chickpeas_roasted: [392, 19, 61, 7],
  black_beans: [132, 8.9, 24, 0.5],
  kidney_beans: [127, 8.7, 23, 0.5],
  white_beans: [114, 8, 21, 0.3],
  falafel: [333, 13, 32, 18],
  hummus: [166, 8, 14, 10],
  // Fruit and veg
  berries: [50, 0.8, 12, 0.3],
  banana: [89, 1.1, 23, 0.3],
  apple: [52, 0.3, 14, 0.2],
  pineapple: [50, 0.5, 13, 0.1],
  avocado: [160, 2, 9, 15],
  spinach: [23, 2.9, 3.6, 0.4],
  kale: [49, 4.3, 9, 0.9],
  broccoli: [34, 2.8, 7, 0.4],
  asparagus: [20, 2.2, 3.9, 0.1],
  green_beans: [31, 1.8, 7, 0.1],
  peppers: [31, 1, 6, 0.3],
  mixed_veg: [45, 2.5, 8, 0.4],
  salad_leaves: [17, 1.4, 3.3, 0.2],
  cucumber: [15, 0.7, 3.6, 0.1],
  carrot: [41, 0.9, 10, 0.2],
  sweetcorn: [86, 3.2, 19, 1.2],
  tomatoes_tinned: [32, 1.6, 7, 0.3],
  // Fats, sauces, extras
  olive_oil: [884, 0, 0, 100],
  peanut_butter: [588, 25, 20, 50],
  almonds: [579, 21, 22, 50],
  chia: [486, 17, 42, 31],
  tahini: [595, 17, 21, 54],
  honey: [304, 0.3, 82, 0],
  mayo_light: [250, 0.5, 8, 24],
  caesar_dressing: [430, 2, 4, 46],
  salsa: [36, 1.5, 7, 0.2],
  marinara: [55, 1.6, 8, 1.8],
  soy_sauce: [53, 8, 5, 0.1],
  soy_milk: [43, 3.3, 2.5, 1.8],
  coconut_milk_light: [73, 0.7, 2, 7],
}

/**
 * Empty, and that is the honest state. See the note at the top of the file:
 * nothing in AJM Fit has ever recorded fibre, sodium or sugar, so there is
 * nothing to put here that would not be invented. Adding a food here starts it
 * being reported, for that food, immediately.
 */
export const FOOD_MICROS: Record<string, Micros100> = {}

/** How many foods the table carries. Checked, so the move cannot silently lose rows. */
export const FOOD_COUNT = Object.keys(FOOD_TABLE).length

export function knowsFood(ref: string): boolean {
  return Object.prototype.hasOwnProperty.call(FOOD_TABLE, ref)
}

/** Every food the table has no micro values for -- which, for now, is all of them. */
export function foodsMissingMicros(): string[] {
  return Object.keys(FOOD_TABLE).filter((ref) => {
    const m = FOOD_MICROS[ref]
    return !m || m.fiber === undefined || m.sodium === undefined || m.sugar === undefined
  })
}

const micro = (ref: string, key: keyof Micros100, factor: number): number | null => {
  const v = FOOD_MICROS[ref]?.[key]
  return v === undefined ? null : v * factor
}

/**
 * What `grams` of `ref` contains. Null when the food is unknown, because a
 * meal that cannot be costed must say so rather than cost as nothing.
 */
export function nutritionFor(ref: string, grams: number): Nutrition | null {
  const row = FOOD_TABLE[ref]
  if (!row) return null
  const f = grams / 100
  return {
    calories: row[0] * f,
    protein: row[1] * f,
    carbs: row[2] * f,
    fats: row[3] * f,
    fiber: micro(ref, 'fiber', f),
    sodium: micro(ref, 'sodium', f),
    sugar: micro(ref, 'sugar', f),
  }
}

/**
 * Add amounts up. An unknown in any part makes that FIELD unknown in the total
 * -- adding 4g of fibre and an unknown gives 4g only if you pretend the unknown
 * was zero, which is the mistake this whole file is arranged to avoid.
 */
export function sumNutrition(parts: readonly Nutrition[]): Nutrition {
  const total: Nutrition = {
    calories: 0, protein: 0, carbs: 0, fats: 0,
    fiber: 0, sodium: 0, sugar: 0,
  }
  for (const p of parts) {
    total.calories += p.calories
    total.protein += p.protein
    total.carbs += p.carbs
    total.fats += p.fats
    for (const k of ['fiber', 'sodium', 'sugar'] as const) {
      total[k] = total[k] === null || p[k] === null ? null : (total[k] as number) + (p[k] as number)
    }
  }
  return total
}

/** The same, straight from a list of weighed ingredients. Null if any is unknown. */
export function nutritionForPortions(parts: readonly WeighedFood[]): Nutrition | null {
  const each: Nutrition[] = []
  for (const part of parts) {
    const n = nutritionFor(part.ref, part.grams)
    if (!n) return null
    each.push(n)
  }
  return sumNutrition(each)
}

/** Whole numbers for display. Nulls stay null -- rounding never invents a value. */
export function roundNutrition(n: Nutrition): Nutrition {
  const r = (v: number | null) => (v === null ? null : Math.round(v))
  return {
    calories: Math.round(n.calories),
    protein: Math.round(n.protein),
    carbs: Math.round(n.carbs),
    fats: Math.round(n.fats),
    fiber: r(n.fiber),
    sodium: r(n.sodium),
    sugar: r(n.sugar),
  }
}
