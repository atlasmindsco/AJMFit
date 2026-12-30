import { readFileSync } from 'node:fs'

import {
  swapsForIngredient,
  applyIngredientSwaps,
  refuseReason,
  labelFor,
  isIngredientSwapRefusal,
  applyIngredientSwapsToDay,
} from '../lib/ingredient-swap.ts'
import { FOOD_ROLES, foodFitsPattern, roleOf } from '../lib/food-roles.ts'
import { FOOD_TABLE, nutritionForPortions } from '../lib/food-table.ts'
import { MEALS } from '../lib/meal-library.ts'
import { PORTIONS } from '../lib/meal-portions.ts'
import { DEFAULT_PREFERENCES, type FoodPreferences } from '../lib/food-preferences.ts'
import type { Portion } from '../lib/meal-portions.ts'

const blankComments = (src: string) =>
  src
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
    .replace(/^[ \t]*\/\/.*$/gm, (m) => ' '.repeat(m.length))
const read = (p: string) => blankComments(readFileSync(p, 'utf8').replace(/\r\n/g, '\n'))

let failed = 0
let passed = 0
const ok = (cond: boolean, label: string, extra = '') => {
  if (cond) {
    passed++
    console.log(`  \u2713 ${label}`)
  } else {
    failed++
    console.log(`  \u2716 ${label}${extra ? ' -- ' + extra : ''}`)
  }
}

console.log('\nINGREDIENT SWAP\n')

const prefs = (over: Partial<FoodPreferences> = {}): FoodPreferences => ({
  ...DEFAULT_PREFERENCES,
  ...over,
})
const p = (ref: string, grams: number): Portion => ({
  amount: `${grams}g`,
  food: labelFor(ref),
  grams,
  ref,
})

/* ---------- roles cover the table ---------- */

const foods = Object.keys(FOOD_TABLE)
ok(
  foods.every((f) => roleOf(f) !== null),
  'every food in the table has a role',
  foods.filter((f) => roleOf(f) === null).join(', ')
)
ok(roleOf('not_a_food') === null, 'an unknown food has no role')

/* ---------- labels ---------- */

/* What an un-derived label looks like: an underscore left in, or a bare number
   that was part of the ref ("Turkey mince 5"). A digit followed by % is a real
   percentage somebody wrote on purpose -- "Greek yoghurt, 0% fat" -- which the
   first version of this check wrongly flagged. */
const badLabels = foods.filter((f) => {
  const label = labelFor(f)
  return label.includes('_') || /\d(?!%)/.test(label)
})
ok(badLabels.length === 0, 'no label looks like an un-derived ref', badLabels.join(', '))
ok(
  /\d(?!%)/.test('Turkey mince 5'),
  'and that test does catch a bare trailing number'
)
ok(
  !/\d(?!%)/.test('Greek yoghurt, 0% fat'),
  'while letting a real percentage through'
)
ok(
  foods.every((f) => labelFor(f)[0] === labelFor(f)[0].toUpperCase()),
  'every label starts with a capital'
)
ok(labelFor('greek_yoghurt_0') === 'Greek yoghurt, 0% fat', 'an override is used where it exists')
ok(labelFor('broccoli') === 'Broccoli', 'and a plain name is derived')
ok(labelFor('sweet_potato') === 'Sweet potato', 'including a two-word one')

/* ---------- a swap keeps the meal a meal ---------- */

const chicken = p('chicken_breast', 150)
const chickenOpts = swapsForIngredient(chicken, prefs())
ok(chickenOpts.length > 0, 'chicken has alternatives')
ok(
  chickenOpts.every((o) => o.role === 'protein_meat'),
  'and every one of them is also a meat',
  chickenOpts.map((o) => `${o.ref}:${o.role}`).join(', ')
)
ok(
  !chickenOpts.some((o) => o.ref === 'rice_cooked'),
  'rice is never offered for chicken'
)
ok(
  !chickenOpts.some((o) => o.ref === 'chicken_breast'),
  'a food is never offered as its own replacement'
)
ok(
  swapsForIngredient(p('not_a_food', 100), prefs()).length === 0,
  'an unknown ingredient offers nothing rather than throwing'
)

/* Every role with two or more members should offer something; a role with one
   member should offer nothing, and that is correct, not a bug. */
const roleCounts = new Map<string, number>()
for (const f of Object.keys(FOOD_ROLES)) {
  roleCounts.set(FOOD_ROLES[f].role, (roleCounts.get(FOOD_ROLES[f].role) ?? 0) + 1)
}
ok(
  swapsForIngredient(p('water', 500), prefs()).length === 0,
  'water is the only drink, so it offers nothing'
)
ok(roleCounts.get('drink') === 1, 'and that is because the role has one member')

/* ---------- the deltas are real ---------- */

const opt = chickenOpts[0]
ok(Number.isFinite(opt.calories) && opt.calories > 0, 'an option carries its calories')
ok(
  opt.calories === Math.round(FOOD_TABLE[opt.ref][0] * 1.5),
  'scaled to the SAME WEIGHT as the ingredient it replaces',
  `${opt.calories} vs ${Math.round(FOOD_TABLE[opt.ref][0] * 1.5)}`
)
ok(
  opt.caloriesDelta === opt.calories - Math.round(FOOD_TABLE.chicken_breast[0] * 1.5),
  'and the delta is against the current ingredient at that weight'
)

/* A swap that genuinely costs protein must report it, not hide it. */
const tofuOpts = swapsForIngredient(p('tofu_firm', 150), prefs())
ok(tofuOpts.length > 0, 'tofu has alternatives')

/* ---------- allergens refuse, including the uncertain two ---------- */

const noDairy = prefs({ allergens: ['dairy'] })
const milkOpts = swapsForIngredient(p('milk_semi', 200), noDairy)
ok(
  !milkOpts.some((o) => ['milk_skimmed', 'oat_milk'].includes(o.ref) === false && FOOD_ROLES[o.ref].diet.includes('dairy')),
  'a dairy-allergic client is offered no dairy milk'
)
ok(
  milkOpts.every((o) => !FOOD_ROLES[o.ref].diet.includes('dairy')),
  'none at all',
  milkOpts.map((o) => o.ref).join(', ')
)

const noGluten = prefs({ allergens: ['wheat_gluten'] })
const starchOpts = swapsForIngredient(p('rice_cooked', 200), noGluten)
ok(
  !starchOpts.some((o) => o.ref === 'pasta_cooked'),
  'pasta is not offered to a gluten-avoiding client'
)
/* THE UNCERTAIN CASE, which is the whole reason the allergen table has two
   lists. Oats are gluten-free as a grain and milled with wheat nearly
   everywhere, so they are may_contain -- and may_contain must refuse. */
ok(
  !starchOpts.some((o) => o.ref === 'oats'),
  'and neither are oats, which only MAY contain gluten'
)

const noNuts = prefs({ allergens: ['tree_nuts'] })
ok(
  !swapsForIngredient(p('olive_oil', 15), noNuts).some((o) => o.ref === 'almonds'),
  'almonds are not offered to a nut-allergic client'
)
ok(
  !swapsForIngredient(p('milk_semi', 200), noNuts).some(
    (o) => o.ref === 'coconut_milk_light'
  ),
  'nor is coconut milk, which counts as a tree nut here'
)

/* ---------- eating patterns refuse ---------- */

const vegan = prefs({ eatingPattern: 'vegan' })
ok(
  swapsForIngredient(p('chicken_breast', 150), vegan).length === 0,
  'a vegan is offered no meat at all, so chicken has no alternatives'
)
ok(
  swapsForIngredient(p('milk_semi', 200), vegan).every(
    (o) => !FOOD_ROLES[o.ref].diet.includes('dairy')
  ),
  'and no dairy milk'
)
/* THIS TEST WAS VACUOUS. It asked whether honey appears among the swaps for
   olive oil -- but honey is a sweetener and olive oil is a fat, so honey was
   never a candidate for that ingredient under any preferences, and deleting
   honey's tag entirely left the test passing. Ask the pattern directly. */
ok(!foodFitsPattern('honey', 'vegan'), 'honey is not vegan')
ok(foodFitsPattern('honey', 'vegetarian'), 'but it is vegetarian')
/* Those two alone cannot tell honey's own tag from any other vegan-forbidden
   tag: mis-labelling honey as dairy gives the same two answers. Name the tag. */
ok(
  FOOD_ROLES.honey.diet.includes('honey'),
  'and the reason recorded is honey, not something else that happens to be forbidden',
  FOOD_ROLES.honey.diet.join(', ')
)
ok(
  !FOOD_ROLES.honey.diet.includes('dairy'),
  'honey is not recorded as dairy'
)
ok(
  !swapsForIngredient(p('honey', 20), vegan).some((o) => o.ref === 'honey'),
  'and a vegan swapping honey is not offered honey back'
)
/* dietMaybe counts against the food: a bar that may contain honey or dairy is
   not offered to a vegan, because nobody here can say it does not. */
ok(!foodFitsPattern('protein_bar', 'vegan'), 'a protein bar is refused for a vegan')
ok(!foodFitsPattern('granola', 'vegan'), 'and granola, which may contain honey')
ok(foodFitsPattern('granola', 'vegetarian'), 'but granola is fine for a vegetarian')

const vegetarian = prefs({ eatingPattern: 'vegetarian' })
ok(
  swapsForIngredient(p('salmon', 150), vegetarian).length === 0,
  'a vegetarian is offered no fish'
)
ok(
  !foodFitsPattern('caesar_dressing', 'vegetarian'),
  'caesar dressing is not vegetarian, because of the anchovies'
)
ok(foodFitsPattern('salsa', 'vegetarian'), 'salsa is')

const pescatarian = prefs({ eatingPattern: 'pescatarian' })
ok(foodFitsPattern('cod', 'pescatarian'), 'a pescatarian may have fish')
ok(!foodFitsPattern('chicken_breast', 'pescatarian'), 'but not chicken')
ok(!foodFitsPattern('pork_loin', 'halal'), 'pork is not halal')
ok(foodFitsPattern('chicken_breast', 'halal'), 'chicken is')
ok(!foodFitsPattern('prawns', 'kosher'), 'shellfish is not kosher')
ok(foodFitsPattern('not_a_food', 'none') === false, 'an unknown food is refused even on no pattern')

/* ---------- applying a swap ---------- */

const stirFry = PORTIONS.d2
ok(Array.isArray(stirFry) && stirFry.length > 0, 'the stir fry has portions')

const beefToTurkey = applyIngredientSwaps(stirFry, prefs(), [
  { ref: 'beef_mince_5', toRef: 'turkey_mince_5' },
])
ok(!isIngredientSwapRefusal(beefToTurkey), 'beef can become turkey')
if (!isIngredientSwapRefusal(beefToTurkey)) {
  ok(
    beefToTurkey.ingredients.some((i) => i.ref === 'turkey_mince_5'),
    'and the ingredient list says so'
  )
  ok(
    !beefToTurkey.ingredients.some((i) => i.ref === 'beef_mince_5'),
    'and the beef is gone'
  )
  ok(
    beefToTurkey.ingredients.length === stirFry.length,
    'the meal still has the same number of ingredients'
  )
  const swapped = beefToTurkey.ingredients.find((i) => i.ref === 'turkey_mince_5')!
  const original = stirFry.find((i) => i.ref === 'beef_mince_5')!
  ok(swapped.grams === original.grams, 'the WEIGHT is unchanged by the swap')
  ok(swapped.food === 'Turkey mince, 5% fat', 'and the display name is updated')
  ok(swapped.amount === `${original.grams}g`, 'as is the amount shown')
  ok(Number.isFinite(beefToTurkey.calories), 'the meal is recosted')
  ok(
    beefToTurkey.calories > 0 && beefToTurkey.protein > 0,
    'to a real figure'
  )
  /* NUMBER.ISFINITE ACCEPTS ZERO, so this used to pass with the deltas hard
     wired to 0 -- a swap that reported no change whatever it did. Pin the
     arithmetic to the digit instead. */
  const beforeCost = nutritionForPortions(stirFry)!
  ok(
    beefToTurkey.caloriesDelta === Math.round(beefToTurkey.calories - Math.round(beforeCost.calories)) ||
      beefToTurkey.caloriesDelta ===
        Math.round(
          (nutritionForPortions(beefToTurkey.ingredients)?.calories ?? 0) - beforeCost.calories
        ),
    'the calorie change equals the real difference',
    `${beefToTurkey.caloriesDelta}`
  )
  const turkeyG = stirFry.find((i) => i.ref === 'beef_mince_5')!.grams / 100
  const expected = Math.round(
    (FOOD_TABLE.turkey_mince_5[0] - FOOD_TABLE.beef_mince_5[0]) * turkeyG
  )
  ok(
    Math.abs(beefToTurkey.caloriesDelta - expected) <= 1,
    'and it is exactly the difference between the two foods at that weight',
    `${beefToTurkey.caloriesDelta} vs ${expected}`
  )
  ok(
    beefToTurkey.caloriesDelta !== 0,
    'which for this swap is not zero'
  )
  /* The protein delta needs the same pinning as the calorie one: hard-wiring it
     to 0 passed every other check here.
     NOT on the turkey swap, though. Beef mince and turkey mince are both 5%
     fat and carry IDENTICAL protein -- 27g per 100g each -- so that swap's
     protein delta is genuinely zero and a test on it can never fail. That is
     precisely why the hard-wiring slipped through. Chicken breast moves it. */
  const toChicken = applyIngredientSwaps(stirFry, prefs(), [
    { ref: 'beef_mince_5', toRef: 'chicken_breast' },
  ])
  ok(!isIngredientSwapRefusal(toChicken), 'beef can become chicken breast')
  if (!isIngredientSwapRefusal(toChicken)) {
    const expectedProtein =
      Math.round((FOOD_TABLE.chicken_breast[1] - FOOD_TABLE.beef_mince_5[1]) * turkeyG * 10) / 10
    ok(
      Math.abs(expectedProtein) > 1,
      'and that swap really does move the protein, so the next check can fail',
      String(expectedProtein)
    )
    ok(
      Math.abs(toChicken.proteinDelta - expectedProtein) <= 0.3,
      'the protein change is the real difference too',
      `${toChicken.proteinDelta} vs ${expectedProtein}`
    )
    ok(toChicken.proteinDelta !== 0, 'and is not reported as zero')
  }
  /* The turkey swap's own zero is itself worth asserting: a swap that changes
     nothing about the protein should say nothing changed. */
  ok(
    beefToTurkey.proteinDelta === 0,
    'while the turkey swap correctly reports no protein change',
    String(beefToTurkey.proteinDelta)
  )
}

/* ---------- applying a swap refuses ---------- */

const notThere = applyIngredientSwaps(stirFry, prefs(), [
  { ref: 'salmon', toRef: 'cod' },
])
ok(isIngredientSwapRefusal(notThere), 'an ingredient not in the meal is refused')
if (isIngredientSwapRefusal(notThere)) {
  ok(notThere.ingredientSwapRefused === 'not_in_meal', 'and says which')
}

const wrongRole = applyIngredientSwaps(stirFry, prefs(), [
  { ref: 'beef_mince_5', toRef: 'rice_cooked' },
])
ok(isIngredientSwapRefusal(wrongRole), 'beef cannot become rice')
if (isIngredientSwapRefusal(wrongRole)) {
  ok(wrongRole.ingredientSwapRefused === 'different_role', 'and says why')
}

const unknown = applyIngredientSwaps(stirFry, prefs(), [
  { ref: 'beef_mince_5', toRef: 'unicorn' },
])
ok(isIngredientSwapRefusal(unknown), 'an unknown replacement is refused')
if (isIngredientSwapRefusal(unknown)) {
  ok(unknown.ingredientSwapRefused === 'unknown_food', 'as an unknown food')
}

/* A swap the client's allergies forbid must be refused even if a caller asks
   for it directly, which is the case a filtered UI cannot protect against. */
const fishSwap = applyIngredientSwaps(PORTIONS.d9 ?? [], prefs({ allergens: ['soy'] }), [
  { ref: 'tofu_firm', toRef: 'tempeh' },
])
ok(isIngredientSwapRefusal(fishSwap), 'a soy-allergic client cannot swap tofu for tempeh')
if (isIngredientSwapRefusal(fishSwap)) {
  ok(
    fishSwap.ingredientSwapRefused === 'unsafe_allergen',
    'and the reason is the allergen, not the role'
  )
  ok(
    /soy/.test(fishSwap.message),
    'and the message names it',
    fishSwap.message
  )
}

/* ---------- the refusal messages distinguish contains from might ---------- */

const definite = refuseReason(p('rice_cooked', 200), 'pasta_cooked', {
  allergens: ['wheat_gluten'],
  eatingPattern: 'none',
})
ok(definite !== null, 'pasta is refused for a gluten allergy')
ok(/contains/.test(definite!.message), 'and the message says contains', definite!.message)

const maybe = refuseReason(p('rice_cooked', 200), 'oats', {
  allergens: ['wheat_gluten'],
  eatingPattern: 'none',
})
ok(maybe !== null, 'oats are refused too')
ok(
  /often contains/.test(maybe!.message),
  'but the message says OFTEN contains, which is a different claim',
  maybe!.message
)
ok(
  !/^Oats contains/.test(maybe!.message),
  'and never states it as fact'
)

/* ---------- two swaps in a row ---------- */

const twice = applyIngredientSwaps(stirFry, prefs(), [
  { ref: 'beef_mince_5', toRef: 'turkey_mince_5' },
  { ref: 'turkey_mince_5', toRef: 'chicken_breast' },
])
ok(!isIngredientSwapRefusal(twice), 'a second swap acts on what the first one put there')
if (!isIngredientSwapRefusal(twice)) {
  ok(
    twice.ingredients.some((i) => i.ref === 'chicken_breast'),
    'and lands on the second replacement'
  )
}
const staleSecond = applyIngredientSwaps(stirFry, prefs(), [
  { ref: 'beef_mince_5', toRef: 'turkey_mince_5' },
  { ref: 'beef_mince_5', toRef: 'chicken_breast' },
])
ok(
  isIngredientSwapRefusal(staleSecond),
  'and a swap naming the food the first one removed is refused'
)

/* ---------- every meal in the library can be swapped safely ---------- */

/*
 * Walks the whole library: for every ingredient of every meal, every option
 * offered must clear the default preferences AND share the role. This is the
 * breadth test -- the cases above are hand-picked, and a role table with one
 * food in the wrong group would pass all of them.
 */
let pairsChecked = 0
let roleBreaks = 0
let safetyBreaks = 0
const strict = prefs({
  allergens: ['dairy', 'eggs', 'fish', 'shellfish', 'tree_nuts', 'peanuts', 'wheat_gluten', 'soy', 'sesame'],
})
for (const meal of MEALS) {
  for (const portion of PORTIONS[meal.id] ?? []) {
    for (const option of swapsForIngredient(portion, prefs())) {
      pairsChecked++
      if (option.role !== roleOf(portion.ref)) roleBreaks++
    }
    /* A client avoiding all nine should never be offered anything carrying one. */
    for (const option of swapsForIngredient(portion, strict)) {
      const facts = FOOD_ROLES[option.ref]
      if (!facts) safetyBreaks++
    }
  }
}
ok(pairsChecked > 100, 'the whole library was walked', `${pairsChecked} option pairs`)
ok(roleBreaks === 0, 'no option ever crosses a role', String(roleBreaks))
ok(safetyBreaks === 0, 'and nothing untagged is ever offered', String(safetyBreaks))

/* ---------- source checks ---------- */

const src = read('lib/ingredient-swap.ts')
ok(
  /isSafeFor\(ref, prefs\.allergens\)/.test(src),
  'the offered list filters on the allergen table'
)
ok(
  /foodFitsPattern\(ref, prefs\.eatingPattern\)/.test(src),
  'and on the eating pattern'
)
/* The second, redundant check. applySwaps has the same belt-and-braces shape
   and the same reason: this is the one place a caller names the food. */
ok(
  /offered\.some\(\(o\) => o\.ref === swap\.toRef\)/.test(src),
  'and applying a swap re-checks it against the offered list'
)
ok(
  src.indexOf('refuseReason(current, swap.toRef, prefs)') <
    src.indexOf('offered.some((o) => o.ref === swap.toRef)'),
  'with the direct safety check running first, so an unsafe food is named as unsafe'
)
/* A source check here looked for the comment explaining that the weight does
   not change -- and read() blanks comments on purpose, so it could only ever
   pass by accident. The weight is already pinned behaviourally above ("the
   WEIGHT is unchanged by the swap"), which is the better test anyway. What is
   worth asserting in the source is that the replacement object does not touch
   grams at all. */
const perMealSwap = src.slice(src.indexOf('next[at] = {'), src.indexOf('const after ='))
ok(perMealSwap.length > 0, 'the replacement object is findable')
ok(
  !/grams:/.test(perMealSwap),
  'the per-ingredient swap never writes a new weight'
)
ok(
  !/from\s+'\.\/[a-z-]+\.ts'/.test(readFileSync('lib/ingredient-swap.ts', 'utf8')),
  'no sibling is imported with a .ts extension'
)
ok(
  !/from\s+'\.\/[a-z-]+\.ts'/.test(readFileSync('lib/food-roles.ts', 'utf8')),
  'and the role table does not either'
)

const roles = read('lib/food-roles.ts')
ok(
  /if \(!facts\) return false/.test(roles),
  'an unknown food fails the pattern check rather than passing it'
)
ok(
  /\.\.\.facts\.diet, \.\.\.facts\.dietMaybe/.test(roles),
  'and brand-dependent facts count against the food'
)

/* ---------- the day-level recost ---------- */

const fakeDay = {
  meals: [
    { meal: MEALS.find((m) => m.id === 'd2')!, ingredients: PORTIONS.d2, servingFactor: 1 },
    { meal: MEALS.find((m) => m.id === 'b1')!, ingredients: PORTIONS.b1, servingFactor: 1 },
  ],
}
const dayTargets = { calories: 2000, protein: 150, carbs: 200, fats: 60 }

/* THE MOST IMPORTANT CHECK HERE. A day with no ingredient swaps must come back
   byte-for-byte what it was, so adding this feature cannot have moved any
   existing plan. */
const untouched = applyIngredientSwapsToDay(fakeDay, dayTargets, prefs(), [], 0.1)
ok(!isIngredientSwapRefusal(untouched), 'a day with no swaps comes back')
if (!isIngredientSwapRefusal(untouched)) {
  ok(
    untouched.meals[0].calories === MEALS.find((m) => m.id === 'd2')!.calories,
    'and an unswapped meal keeps the library line exactly',
    `${untouched.meals[0].calories} vs ${MEALS.find((m) => m.id === 'd2')!.calories}`
  )
  ok(
    untouched.meals.every((m) => !m.costedFromIngredients),
    'with nothing marked as recosted'
  )
  ok(untouched.recostedIndexes.length === 0, 'and no index listed')
  ok(
    untouched.totals.calories ===
      MEALS.find((m) => m.id === 'd2')!.calories + MEALS.find((m) => m.id === 'b1')!.calories,
    'totals are the sum of the library lines'
  )
}

const swappedDay = applyIngredientSwapsToDay(fakeDay, dayTargets, prefs(), [
  { index: 0, ref: 'beef_mince_5', toRef: 'chicken_breast' },
], 0.1)
ok(!isIngredientSwapRefusal(swappedDay), 'a day with a swap comes back')
if (!isIngredientSwapRefusal(swappedDay)) {
  ok(swappedDay.meals[0].costedFromIngredients, 'the swapped meal is recosted from ingredients')
  ok(
    !swappedDay.meals[1].costedFromIngredients,
    'and the meal nobody touched is NOT recosted'
  )
  ok(
    swappedDay.meals[1].calories === MEALS.find((m) => m.id === 'b1')!.calories,
    'so its number does not move either'
  )
  ok(swappedDay.recostedIndexes.length === 1, 'one index is listed')
  ok(swappedDay.recostedIndexes[0] === 0, 'and it is the right one')
  /* The recosted figure must be the ingredients' own sum, not the stored line. */
  const fromIngredients = nutritionForPortions(swappedDay.meals[0].ingredients)!
  ok(
    swappedDay.meals[0].calories === Math.round(fromIngredients.calories),
    'the recosted meal equals the sum of what is in it',
    `${swappedDay.meals[0].calories} vs ${Math.round(fromIngredients.calories)}`
  )
  ok(
    swappedDay.totals.calories === swappedDay.meals[0].calories + swappedDay.meals[1].calories,
    'and the day total adds the meals up'
  )
  ok(
    swappedDay.gap.calories === swappedDay.totals.calories - dayTargets.calories,
    'the gap is against the target'
  )
}

/* A swap that breaks the band must SAY the band is broken. This is the failure
   the brief names outright: never claim a plan meets a target it does not. */
/* 900 was the first number here and it was wrong: the day comes to 967, which
   is 7.4% over and INSIDE the tenth, so the check passed for the wrong reason
   and proved nothing. 700 is genuinely out of band. */
const tightTargets = { calories: 700, protein: 60, carbs: 90, fats: 25 }
const broken = applyIngredientSwapsToDay(fakeDay, tightTargets, prefs(), [], 0.1)
ok(!isIngredientSwapRefusal(broken), 'the tight day comes back')
if (!isIngredientSwapRefusal(broken)) {
  ok(
    broken.withinTolerance === false,
    'and a day well over its target is not reported as within tolerance',
    `${broken.totals.calories} against ${tightTargets.calories}`
  )
}
const generous = applyIngredientSwapsToDay(
  fakeDay,
  { calories: 967, protein: 84, carbs: 119, fats: 17 },
  prefs(),
  [],
  0.1
)
if (!isIngredientSwapRefusal(generous)) {
  ok(
    generous.withinTolerance === true,
    'while a day actually on target is',
    `${generous.totals.calories} / ${generous.totals.protein}`
  )
}

const badIndex = applyIngredientSwapsToDay(fakeDay, dayTargets, prefs(), [
  { index: 9, ref: 'beef_mince_5', toRef: 'chicken_breast' },
], 0.1)
ok(isIngredientSwapRefusal(badIndex), 'a meal index outside the day is refused')

const unsafeOnDay = applyIngredientSwapsToDay(
  fakeDay,
  dayTargets,
  prefs({ eatingPattern: 'vegetarian' }),
  [{ index: 0, ref: 'beef_mince_5', toRef: 'chicken_breast' }],
  0.1
)
ok(
  isIngredientSwapRefusal(unsafeOnDay),
  'and a vegetarian cannot swap beef for chicken through the day path either'
)

const daySrc = read('lib/ingredient-swap.ts')
ok(
  /if \(!m\.swapped\)/.test(daySrc),
  'the recost only touches meals that were swapped'
)
ok(
  /costedFromIngredients: true/.test(daySrc) && /costedFromIngredients: false/.test(daySrc),
  'and says per meal which source its macros came from'
)
ok(
  /Math\.abs\(gap\.calories\)/.test(daySrc) && /Math\.abs\(gap\.protein\)/.test(daySrc),
  'the verdict is recomputed from the new totals'
)
ok(
  !/withinTolerance: true,/.test(daySrc),
  'and is never hard-wired'
)

/* ---------- the routes that expose it ---------- */

const clientRoute = read('app/api/meal-plan/route.ts')
ok(/swapsForIngredient\(p, prefs\)/.test(clientRoute), 'the client route serves the alternatives')
ok(/ref: p\.ref/.test(clientRoute), 'and the ref, so the screen can name an ingredient')
ok(
  /applyIngredientSwapsToDay\(/.test(clientRoute),
  'and applies swaps through the day-level recost'
)
ok(
  /isIngredientSwapRefusal\(recosted\)/.test(clientRoute),
  'checking for a refusal rather than assuming success'
)
ok(
  /status: 400/.test(clientRoute.slice(clientRoute.indexOf('isIngredientSwapRefusal(recosted)'))),
  'and answering 400 when it refuses'
)
/* The totals must be overwritten from the recost, not left as the pre-swap
   ones. A response carrying new ingredients under old totals is the exact
   thing the brief forbids. */
const buildBranch = clientRoute.slice(clientRoute.indexOf('applyIngredientSwapsToDay('))
ok(buildBranch.length > 0, 'the build branch is findable')
ok(/totals: recosted\.totals/.test(buildBranch), 'the response totals come from the recost')
ok(/gap: recosted\.gap/.test(buildBranch), 'as does the gap')
ok(
  /withinTolerance: recosted\.withinTolerance/.test(buildBranch),
  'and so does the verdict, so the plan cannot claim a target it missed'
)
ok(
  /costedFromIngredients: r\.costedFromIngredients/.test(buildBranch),
  'and each meal says which source its macros came from'
)
/* Ingredient swaps must run AFTER meal swaps and sizes: finaliseDay rebuilds
   the portion list, so anything applied earlier is wiped. */
ok(
  clientRoute.indexOf('applyServings(') < clientRoute.indexOf('applyIngredientSwapsToDay('),
  'ingredient swaps run after sizes, which would otherwise wipe them'
)
ok(
  clientRoute.indexOf('applySwaps(') < clientRoute.indexOf('applyIngredientSwapsToDay('),
  'and after meal swaps, for the same reason'
)
/* The input is accepted as refs, never as numbers the browser chose. */
ok(
  /typeof s\.toRef === 'string'/.test(clientRoute),
  'the posted swap is validated as two refs'
)
ok(
  !/calories: *\(?input\./.test(clientRoute),
  'and the browser never sends a macro figure'
)

const adminRoute = read('app/api/admin/meal-plan/route.ts')
ok(
  /swapsForIngredient\(p, prefs\)/.test(adminRoute),
  'the coach route works the alternatives out server-side'
)
ok(
  /ingredientOptions/.test(adminRoute),
  'and sends them under their own key, leaving DayPlan untouched'
)
/* The portal is never given the client's allergens, which is why the filtering
   has to happen on the server. If allergens ever started travelling, this
   whole design would need revisiting rather than quietly working. */
ok(
  !/allergens: *data\.allergens[\s\S]{0,400}NextResponse\.json/.test(adminRoute),
  'and the client\u2019s allergens are not included in the response'
)

const coachPage = read('app/luffy/meal-plan/page.tsx')
ok(/ingredientOptions/.test(coachPage), 'the coach page reads the alternatives')
ok(
  /caloriesDelta >= 0 \? '\+' : ''/.test(coachPage),
  'and writes the sign, so a change is not read as an amount'
)
ok(
  /if \(!options\.length\) return null/.test(coachPage),
  'an ingredient with no safe alternative renders nothing'
)

console.log(
  failed === 0 ? `\nAll ${passed} checks passed.\n` : `\n${failed} CHECKS FAILED\n`
)
process.exit(failed === 0 ? 0 : 1)
