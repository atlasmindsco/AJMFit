import type { Allergen, EatingPattern, FoodPreferences } from '@/lib/food-preferences'

/**
 * A small, filterable meal library.
 *
 * Deliberately not a meal plan. Fixed seven-day plans assume a client will eat
 * what they are told, for weeks, including the parts they dislike and the
 * meals they cannot make on a Tuesday; adherence collapses and the client
 * concludes they failed. A library plus swaps preserves choice, which is what
 * actually predicts whether someone is still doing this in March.
 *
 * Suitability for an eating pattern is DERIVED from ingredient tags rather
 * than hand-listed per meal. Hand-listing means every new meal is a chance to
 * forget that a Caesar dressing has anchovies in it; deriving means the rule
 * is written once and applied the same way every time.
 */

/** What a meal contains, for pattern rules. Distinct from allergens. */
export type Ingredient =
  | 'red_meat'
  | 'poultry'
  | 'pork'
  | 'fish'
  | 'shellfish'
  | 'dairy'
  | 'eggs'
  | 'honey'

export type MealSlot = 'breakfast' | 'lunch' | 'dinner' | 'snack'

export interface Meal {
  id: string
  name: string
  slot: MealSlot
  calories: number
  protein: number
  carbs: number
  fats: number
  /** Hands-on time, in minutes. */
  prep: number
  contains: Ingredient[]
  allergens: Allergen[]
}

export const MEALS: Meal[] = [
  // --- Breakfast ---
  /* FOUR MEALS UNDER-DECLARED, CORRECTED 29 DECEMBER 2026.
   *
   * d2, d13 and v20 all contain soy sauce and all declared `soy` alone.
   * Standard soy sauce is brewed with wheat, so each of them should also have
   * declared wheat_gluten -- three meals that a client avoiding gluten could
   * have been handed. d9 contains coconut milk and declared `soy` alone;
   * coconut is a tree nut on the FDA's definition, which is the definition a
   * client avoiding tree nuts has usually been given.
   *
   * None of these was found by reading the list. They were found by
   * lib/food-allergens.ts, which tags all 89 foods in FOOD_TABLE, rolling the
   * ingredients in lib/meal-portions.ts up per meal and comparing the result
   * with what the meal claims. Two hand-entered sources, cross-checked, and
   * the disagreement was real four times out of 66.
   *
   * tools/verify-food-allergens.ts runs that comparison on every build, so a
   * meal added later with a mis-stated allergen list fails rather than ships.
   */
  // --- Allergens hidden inside a composite food ---
  //
  // CORRECTED 19 December 2026. FOOD_TABLE holds granola, light mayonnaise and
  // Caesar dressing as single rows, so deriving a meal's allergens from its
  // ingredient keys cannot see the nuts in the granola or the egg in the mayo.
  // Three meals under-declared because of it: b1 (granola, no tree nuts), l2
  // and d11 (mayonnaise, no eggs).
  //
  // The library itself proved these were mistakes rather than judgement calls:
  // s11 already declared tree nuts for the SAME granola row, and l9 already
  // declared eggs for the SAME mayonnaise row. One of each pair was right.
  //
  // Over-declaring is left alone. l5 names eggs and fish it gets from Caesar
  // dressing, d4 names the egg in its meatballs, s6 names the whey in a protein
  // bar -- none of which appear in the ingredient keys. Claiming an allergen a
  // meal might contain costs somebody one option; missing one hurts them.

  { id: 'b1', name: 'Greek yoghurt with berries and honey', slot: 'breakfast', calories: 372, protein: 30, carbs: 53, fats: 5, prep: 5, contains: ['dairy', 'honey'], allergens: ['dairy', 'tree_nuts'] },
  { id: 'b2', name: 'Three-egg scramble with spinach and toast', slot: 'breakfast', calories: 475, protein: 32, carbs: 37, fats: 22, prep: 10, contains: ['eggs'], allergens: ['eggs', 'wheat_gluten'] },
  { id: 'b3', name: 'Protein oats with banana and peanut butter', slot: 'breakfast', calories: 474, protein: 34, carbs: 66, fats: 10, prep: 8, contains: ['dairy'], allergens: ['dairy', 'peanuts'] },
  { id: 'b4', name: 'Cottage cheese with pineapple', slot: 'breakfast', calories: 305, protein: 28, carbs: 24, fats: 11, prep: 3, contains: ['dairy'], allergens: ['dairy'] },
  { id: 'b5', name: 'Smoked salmon on rye with cream cheese', slot: 'breakfast', calories: 432, protein: 26, carbs: 40, fats: 18, prep: 5, contains: ['fish', 'dairy'], allergens: ['fish', 'dairy', 'wheat_gluten'] },
  { id: 'b6', name: 'Tofu scramble with peppers', slot: 'breakfast', calories: 363, protein: 25, carbs: 11, fats: 27, prep: 12, contains: [], allergens: ['soy'] },
  { id: 'b7', name: 'Overnight oats with whey and chia', slot: 'breakfast', calories: 419, protein: 36, carbs: 46, fats: 10, prep: 5, contains: ['dairy'], allergens: ['dairy'] },
  { id: 'b8', name: 'Turkey and egg white wrap', slot: 'breakfast', calories: 402, protein: 48, carbs: 34, fats: 6, prep: 10, contains: ['poultry', 'eggs'], allergens: ['eggs', 'wheat_gluten'] },
  { id: 'b9', name: 'Chocolate protein smoothie with oats', slot: 'breakfast', calories: 400, protein: 44, carbs: 51, fats: 4, prep: 3, contains: ['dairy'], allergens: ['dairy'] },

  // --- Lunch ---
  { id: 'l1', name: 'Chicken, rice and broccoli', slot: 'lunch', calories: 531, protein: 49, carbs: 58, fats: 11, prep: 20, contains: ['poultry'], allergens: [] },
  { id: 'l2', name: 'Tuna salad on greens with crackers', slot: 'lunch', calories: 435, protein: 61, carbs: 25, fats: 10, prep: 8, contains: ['fish'], allergens: ['fish', 'wheat_gluten', 'eggs'] },
  { id: 'l3', name: 'Turkey chilli', slot: 'lunch', calories: 495, protein: 42, carbs: 39, fats: 21, prep: 30, contains: ['poultry'], allergens: [] },
  { id: 'l4', name: 'Lentil and chickpea curry with rice', slot: 'lunch', calories: 537, protein: 23, carbs: 74, fats: 17, prep: 25, contains: [], allergens: [] },
  { id: 'l5', name: 'Chicken Caesar wrap', slot: 'lunch', calories: 560, protein: 48, carbs: 37, fats: 23, prep: 10, contains: ['poultry', 'dairy', 'eggs', 'fish'], allergens: ['dairy', 'eggs', 'fish', 'wheat_gluten'] },
  { id: 'l6', name: 'Beef and black bean burrito bowl', slot: 'lunch', calories: 571, protein: 51, carbs: 69, fats: 10, prep: 20, contains: ['red_meat'], allergens: [] },
  { id: 'l7', name: 'Prawn and vegetable stir fry with noodles', slot: 'lunch', calories: 472, protein: 40, carbs: 40, fats: 17, prep: 15, contains: ['shellfish'], allergens: ['shellfish', 'soy', 'wheat_gluten'] },
  { id: 'l8', name: 'Tempeh buddha bowl', slot: 'lunch', calories: 531, protein: 36, carbs: 49, fats: 24, prep: 20, contains: [], allergens: ['soy', 'sesame'] },
  { id: 'l9', name: 'Egg salad sandwich with side salad', slot: 'lunch', calories: 535, protein: 37, carbs: 38, fats: 25, prep: 10, contains: ['eggs', 'dairy'], allergens: ['eggs', 'dairy', 'wheat_gluten'] },

  // --- Dinner ---
  { id: 'd1', name: 'Grilled salmon, potatoes and asparagus', slot: 'dinner', calories: 576, protein: 40, carbs: 43, fats: 26, prep: 25, contains: ['fish'], allergens: ['fish'] },
  { id: 'd2', name: 'Lean beef stir fry with rice', slot: 'dinner', calories: 595, protein: 54, carbs: 66, fats: 12, prep: 20, contains: ['red_meat'], allergens: ['soy', 'wheat_gluten'] },
  { id: 'd3', name: 'Chicken thigh traybake with sweet potato', slot: 'dinner', calories: 605, protein: 49, carbs: 56, fats: 20, prep: 40, contains: ['poultry'], allergens: [] },
  { id: 'd4', name: 'Turkey meatballs with pasta and marinara', slot: 'dinner', calories: 631, protein: 61, carbs: 61, fats: 16, prep: 30, contains: ['poultry', 'eggs', 'dairy'], allergens: ['eggs', 'wheat_gluten', 'dairy'] },
  { id: 'd5', name: 'Cod with white beans and greens', slot: 'dinner', calories: 489, protein: 47, carbs: 42, fats: 17, prep: 25, contains: ['fish'], allergens: ['fish'] },
  { id: 'd6', name: 'Black bean and sweet potato chilli', slot: 'dinner', calories: 501, protein: 17, carbs: 79, fats: 15, prep: 35, contains: [], allergens: [] },
  { id: 'd7', name: 'Pork loin with rice and green beans', slot: 'dinner', calories: 576, protein: 46, carbs: 50, fats: 22, prep: 30, contains: ['pork'], allergens: [] },
  { id: 'd8', name: 'Chicken fajitas with tortillas', slot: 'dinner', calories: 570, protein: 49, carbs: 54, fats: 15, prep: 25, contains: ['poultry', 'dairy'], allergens: ['wheat_gluten', 'dairy'] },
  { id: 'd9', name: 'Tofu and vegetable curry with rice', slot: 'dinner', calories: 522, protein: 34, carbs: 59, fats: 18, prep: 25, contains: [], allergens: ['soy', 'tree_nuts'] },

  // --- Snacks ---
  { id: 's1', name: 'Whey shake with water', slot: 'snack', calories: 120, protein: 24, carbs: 3, fats: 2, prep: 1, contains: ['dairy'], allergens: ['dairy'] },
  { id: 's2', name: 'Apple with peanut butter', slot: 'snack', calories: 270, protein: 8, carbs: 31, fats: 15, prep: 2, contains: [], allergens: ['peanuts'] },
  { id: 's3', name: 'Beef jerky', slot: 'snack', calories: 182, protein: 21, carbs: 7, fats: 7, prep: 0, contains: ['red_meat'], allergens: ['soy'] },
  { id: 's4', name: 'Greek yoghurt with almonds', slot: 'snack', calories: 269, protein: 27, carbs: 13, fats: 13, prep: 2, contains: ['dairy'], allergens: ['dairy', 'tree_nuts'] },
  { id: 's5', name: 'Three hard-boiled eggs', slot: 'snack', calories: 215, protein: 19, carbs: 1, fats: 14, prep: 12, contains: ['eggs'], allergens: ['eggs'] },
  { id: 's6', name: 'Protein bar', slot: 'snack', calories: 220, protein: 20, carbs: 24, fats: 7, prep: 0, contains: ['dairy'], allergens: ['dairy', 'soy'] },
  { id: 's7', name: 'Edamame with sea salt', slot: 'snack', calories: 195, protein: 18, carbs: 16, fats: 8, prep: 5, contains: [], allergens: ['soy'] },
  { id: 's8', name: 'Cottage cheese with cucumber', slot: 'snack', calories: 182, protein: 19, carbs: 9, fats: 7, prep: 3, contains: ['dairy'], allergens: ['dairy'] },
  { id: 's9', name: 'Hummus with carrots and pitta', slot: 'snack', calories: 295, protein: 11, carbs: 47, fats: 8, prep: 3, contains: [], allergens: ['sesame', 'wheat_gluten'] },

  // --- Plant-based, added to balance the library ---
  //
  // The first pass left a vegan client with 8 meals across all four slots and
  // only two dinners, which is not a library, it is a rut. These bring vegan
  // to 16 and, because vegan meals are also vegetarian, lift vegetarian
  // dinners from 2 to 4. Several deliberately carry no allergens at all, so
  // that a vegan client with allergies still has something to eat.
  //
  // CORRECTED 19 December 2026. That last sentence was false of v1 and v2. Both
  // contain 190ml of soy milk and declared no soy; v1 declared no allergens
  // whatsoever. A vegan avoiding soy was being offered both -- the exact client
  // this paragraph claimed to protect. Found by deriving every meal's allergens
  // from its portion list and comparing, never by reading the lists, which is
  // how it survived every pass since. d4 (parmesan) and d8 (soured cream) were
  // missing dairy for the same reason.
  { id: 'v1', name: 'Chia pudding with pea protein and berries', slot: 'breakfast', calories: 361, protein: 35, carbs: 26, fats: 13, prep: 5, contains: [], allergens: ['soy'] },
  { id: 'v2', name: 'Peanut butter and banana protein smoothie', slot: 'breakfast', calories: 424, protein: 37, carbs: 37, fats: 16, prep: 3, contains: [], allergens: ['peanuts', 'soy'] },
  { id: 'v3', name: 'Falafel and quinoa salad bowl', slot: 'lunch', calories: 535, protein: 21, carbs: 62, fats: 24, prep: 15, contains: [], allergens: ['sesame', 'wheat_gluten'] },
  { id: 'v4', name: 'Black bean and corn salad with avocado', slot: 'lunch', calories: 482, protein: 23, carbs: 78, fats: 12, prep: 10, contains: [], allergens: [] },
  { id: 'v5', name: 'Seitan stir fry with rice', slot: 'dinner', calories: 506, protein: 43, carbs: 73, fats: 4, prep: 20, contains: [], allergens: ['wheat_gluten', 'soy'] },
  { id: 'v6', name: 'Red lentil dahl with brown rice', slot: 'dinner', calories: 523, protein: 26, carbs: 88, fats: 8, prep: 30, contains: [], allergens: [] },
  { id: 'v7', name: 'Roasted chickpeas', slot: 'snack', calories: 196, protein: 10, carbs: 31, fats: 4, prep: 2, contains: [], allergens: [] },
  { id: 'v8', name: 'Pea protein shake with water', slot: 'snack', calories: 120, protein: 24, carbs: 2, fats: 2, prep: 1, contains: [], allergens: [] },

  // --- Filling four measured holes ---
  //
  // Counted across the 44 meals above, not guessed at:
  //
  //   1. NO dinner took under 15 minutes. Breakfast had ten such options and
  //      snacks had ten; dinner had none. Dinner is the meal where a hard day
  //      turns into a takeaway, and the library had nothing to offer it.
  //   2. NO snack carried 35g of protein. In a lifting app that is backwards:
  //      a snack is how someone closes a protein gap at 9pm.
  //   3. A vegan avoiding soy saw two breakfasts and two dinners. Two is not
  //      a choice, it is the same meal twice.
  //   4. Vegetarian dinner stood at four.
  //
  // The quick dinners lean on tinned fish, a cooked chicken, frozen veg and
  // a microwave rice pouch. That is deliberate: a fifteen-minute dinner made
  // from scratch is still fifteen minutes someone does not have.

  // Dinners you can make in ten minutes.
  { id: 'd10', name: 'Tinned salmon with microwave rice and peas', slot: 'dinner', calories: 541, protein: 34, carbs: 70, fats: 13, prep: 7, contains: ['fish'], allergens: ['fish'] },
  { id: 'd11', name: 'Shop-cooked chicken with bagged salad and pitta', slot: 'dinner', calories: 464, protein: 53, carbs: 37, fats: 10, prep: 5, contains: ['poultry'], allergens: ['wheat_gluten', 'eggs'] },
  { id: 'd12', name: 'Eggs, beans and toast', slot: 'dinner', calories: 568, protein: 39, carbs: 60, fats: 18, prep: 8, contains: ['eggs'], allergens: ['eggs', 'wheat_gluten'] },
  // Vegan as well as fast, which is why it carries no `contains` tags.
  { id: 'd13', name: 'Frozen stir fry vegetables with tofu', slot: 'dinner', calories: 475, protein: 43, carbs: 30, fats: 24, prep: 9, contains: [], allergens: ['soy', 'wheat_gluten'] },
  // The vegetarian dinner count was four; this makes five.
  { id: 'd14', name: 'Halloumi and roasted vegetable couscous', slot: 'dinner', calories: 591, protein: 31, carbs: 52, fats: 29, prep: 25, contains: ['dairy'], allergens: ['dairy', 'wheat_gluten'] },

  // Snacks that carry real protein.
  { id: 's10', name: 'Chicken strips with salsa', slot: 'snack', calories: 270, protein: 47, carbs: 4, fats: 6, prep: 5, contains: ['poultry'], allergens: [] },
  { id: 's11', name: 'Skyr with protein granola', slot: 'snack', calories: 365, protein: 35, carbs: 37, fats: 9, prep: 2, contains: ['dairy'], allergens: ['dairy', 'tree_nuts'] },
  { id: 's12', name: 'Turkey and cheese roll-ups', slot: 'snack', calories: 363, protein: 54, carbs: 1, fats: 16, prep: 3, contains: ['poultry', 'dairy'], allergens: ['dairy'] },

  // Vegan, and carrying no soy, no sesame and no nuts -- the combination the
  // count above showed was down to two options a slot.
  { id: 'v9', name: 'Jacket potato with baked beans and salad', slot: 'lunch', calories: 478, protein: 20, carbs: 95, fats: 2, prep: 12, contains: [], allergens: [] },
  { id: 'v10', name: 'Lentil bolognese with pasta', slot: 'dinner', calories: 610, protein: 29, carbs: 101, fats: 10, prep: 25, contains: [], allergens: ['wheat_gluten'] },
  { id: 'v11', name: 'Oat milk overnight oats with pea protein', slot: 'breakfast', calories: 481, protein: 30, carbs: 69, fats: 10, prep: 5, contains: [], allergens: [] },
  { id: 'v12', name: 'Roasted vegetable and butter bean traybake', slot: 'dinner', calories: 564, protein: 28, carbs: 78, fats: 17, prep: 30, contains: [], allergens: [] },

  // --- Lifting the vegan protein ceiling ---
  //
  // MEASURED FIRST. Picking the best meal in every slot, the most protein a
  // vegan day could contain was 158g, and the builder reached 135g because the
  // calorie band stopped it taking all five of the best at once. A vegan client
  // on 190g of protein could not be fed, at any serving size, by any
  // combination of what the library held. Not a ranking problem -- an
  // arithmetic one.
  //
  // IT WAS NEVER THE INGREDIENTS. The food table already carries seitan at 25g
  // of protein per 141 calories, tempeh at 20g, firm tofu at 17g per 144, and
  // pea protein at 80g. The gap was that almost no vegan MEAL used them in
  // quantity: the vegan dinners leaned on lentils and beans, which are good
  // food and carry about a third of the protein per calorie.
  //
  // DESIGNED VEGAN, not de-meated. The brief asks that a vegan client get
  // genuinely vegan meals rather than normal ones with the meat removed, and
  // none of these is a substitution -- they are built around what the plant
  // ingredients are actually good at.
  //
  // SOY IS NOT ASSUMED. High-protein plant cooking drifts towards soy, and a
  // vegan avoiding soy was already the thinnest case in the library. Three of
  // these eight carry no soy at all -- a breakfast, a dinner and a snack -- so
  // that vegan-and-soy-free is still a day rather than a refusal.
  //
  // SEITAN IS GLUTEN. It is wheat protein, so every seitan meal is flagged
  // wheat_gluten. Getting that wrong would be the single worst mistake
  // available in this file.
  //
  // Every macro below was computed from lib/food-table.ts by weight and none
  // was typed by hand; the portions in lib/meal-portions.ts are the source, and
  // verify-meal-portions.ts fails if a meal drifts from them.
  { id: 'v13', name: 'Pea protein oats with oat milk and banana', slot: 'breakfast', calories: 565, protein: 36, carbs: 85, fats: 10, prep: 5, contains: [], allergens: [] },
  { id: 'v14', name: 'Tofu scramble with seitan and wholemeal toast', slot: 'breakfast', calories: 511, protein: 51, carbs: 35, fats: 22, prep: 12, contains: [], allergens: ['soy', 'wheat_gluten'] },
  { id: 'v15', name: 'Tempeh hash with sweet potato and spinach', slot: 'breakfast', calories: 488, protein: 35, carbs: 46, fats: 22, prep: 15, contains: [], allergens: ['soy'] },
  { id: 'v16', name: 'Seitan, rice and edamame bowl', slot: 'lunch', calories: 561, protein: 52, carbs: 70, fats: 8, prep: 18, contains: [], allergens: ['wheat_gluten', 'soy'] },
  { id: 'v17', name: 'Tofu and quinoa salad with hummus', slot: 'lunch', calories: 499, protein: 38, carbs: 46, fats: 21, prep: 15, contains: [], allergens: ['soy', 'sesame'] },
  { id: 'v18', name: 'Seitan steaks with potatoes and broccoli', slot: 'dinner', calories: 621, protein: 54, carbs: 64, fats: 18, prep: 25, contains: [], allergens: ['wheat_gluten'] },
  { id: 'v19', name: 'Pea protein shake with oat milk and peanut butter', slot: 'snack', calories: 341, protein: 34, carbs: 22, fats: 14, prep: 2, contains: [], allergens: ['peanuts'] },
  { id: 'v20', name: 'Tofu and edamame bowl', slot: 'snack', calories: 274, protein: 29, carbs: 14, fats: 14, prep: 5, contains: [], allergens: ['soy', 'wheat_gluten'] },

  // --- The hole the false comment described ---
  //
  // Correcting v1 and v2 to declare their soy dropped vegan-and-soy-free
  // breakfast to TWO, which is what it had always really been. Both of these
  // carry no allergen at all -- no soy, no gluten, no nuts, no dairy -- so the
  // client that paragraph above claimed to protect now actually is.
  { id: 'v21', name: 'Chia and pea protein pudding with oat milk', slot: 'breakfast', calories: 406, protein: 35, carbs: 38, fats: 14, prep: 5, contains: [], allergens: [] },
  { id: 'v22', name: 'Quinoa porridge with pea protein and banana', slot: 'breakfast', calories: 515, protein: 35, carbs: 76, fats: 9, prep: 8, contains: [], allergens: [] },
]

const has = (m: Meal, ...items: Ingredient[]) => items.some((i) => m.contains.includes(i))

/**
 * Whether a meal fits an eating pattern.
 *
 * Halal and kosher are handled as the dietary-law subset this library can
 * honestly speak to -- no pork, and for kosher also no shellfish and no meat
 * served with dairy. Certification and preparation are beyond what a meal list
 * can promise, which is why the UI says so rather than implying otherwise.
 */
export function fitsPattern(meal: Meal, pattern: EatingPattern): boolean {
  switch (pattern) {
    case 'none':
      return true
    case 'vegan':
      return !has(meal, 'red_meat', 'poultry', 'pork', 'fish', 'shellfish', 'dairy', 'eggs', 'honey')
    case 'vegetarian':
      return !has(meal, 'red_meat', 'poultry', 'pork', 'fish', 'shellfish')
    case 'pescatarian':
      return !has(meal, 'red_meat', 'poultry', 'pork')
    case 'halal':
      return !has(meal, 'pork')
    case 'kosher': {
      if (has(meal, 'pork', 'shellfish')) return false
      const meat = has(meal, 'red_meat', 'poultry')
      return !(meat && has(meal, 'dairy'))
    }
  }
}

export function isSafe(meal: Meal, allergens: FoodPreferences['allergens']): boolean {
  return !meal.allergens.some((a) => allergens.includes(a))
}

/** Soft filter. A disliked food is hidden, not forbidden. */
function isDisliked(meal: Meal, dislikes: string): boolean {
  const terms = dislikes
    .toLowerCase()
    .split(/[,;\n]/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 3)
  if (terms.length === 0) return false
  const name = meal.name.toLowerCase()
  return terms.some((t) => name.includes(t))
}

export interface LibraryQuery {
  slot?: MealSlot
  /** Cap on calories, e.g. a third of the day's target. */
  maxCalories?: number
  /** Only meals at or above this protein. */
  minProtein?: number
  /** Only meals this quick. */
  maxPrep?: number
}

export function filterMeals(
  prefs: FoodPreferences,
  query: LibraryQuery = {}
): Meal[] {
  return MEALS.filter((m) => {
    if (query.slot && m.slot !== query.slot) return false
    if (!fitsPattern(m, prefs.eatingPattern)) return false
    if (!isSafe(m, prefs.allergens)) return false
    if (isDisliked(m, prefs.dislikes)) return false
    if (query.maxCalories !== undefined && m.calories > query.maxCalories) return false
    if (query.minProtein !== undefined && m.protein < query.minProtein) return false
    if (query.maxPrep !== undefined && m.prep > query.maxPrep) return false
    return true
  })
}

/**
 * Up to three alternatives at a similar calorie and protein cost, so swapping
 * does not require the client to understand macros.
 */
export function swapsFor(meal: Meal, prefs: FoodPreferences, limit = 3): Meal[] {
  return filterMeals(prefs, { slot: meal.slot })
    .filter((m) => m.id !== meal.id)
    .map((m) => ({
      meal: m,
      gap:
        Math.abs(m.calories - meal.calories) / Math.max(1, meal.calories) +
        Math.abs(m.protein - meal.protein) / Math.max(1, meal.protein),
    }))
    .sort((a, b) => a.gap - b.gap)
    .slice(0, limit)
    .map((x) => x.meal)
}
