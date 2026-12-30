import { readFileSync } from 'node:fs'

import {
  FOOD_ALLERGENS,
  verdictFor,
  isSafeFor,
  refusalFor,
} from '../lib/food-allergens.ts'
import { FOOD_TABLE } from '../lib/food-table.ts'
import { MEALS } from '../lib/meal-library.ts'
import { PORTIONS } from '../lib/meal-portions.ts'
import type { Allergen } from '../lib/food-preferences.ts'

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

console.log('\nFOOD ALLERGENS\n')

/* ---------- coverage ---------- */

const foods = Object.keys(FOOD_TABLE)
const tagged = Object.keys(FOOD_ALLERGENS)
const untagged = foods.filter((f) => !tagged.includes(f))
const orphans = tagged.filter((f) => !foods.includes(f))

ok(untagged.length === 0, 'every food in the table is tagged', untagged.join(', '))
ok(orphans.length === 0, 'nothing is tagged that is not a food', orphans.join(', '))
ok(foods.length === 89, 'all 89 foods are accounted for', String(foods.length))
ok(tagged.length === foods.length, 'the two lists are the same length')

/* ---------- the four verdicts are genuinely four ---------- */

ok(verdictFor('cheddar', 'dairy') === 'contains', 'cheddar contains dairy')
ok(verdictFor('cheddar', 'peanuts') === 'free_of', 'cheddar is free of peanuts')
ok(verdictFor('oats', 'wheat_gluten') === 'may_contain', 'oats MAY contain gluten')
ok(
  verdictFor('not_a_food_at_all', 'dairy') === 'unknown',
  'an untagged food is unknown, not free_of'
)
/* THE WHOLE POINT. An implementation that collapses these to a boolean would
   have to pick a side for 'unknown', and picking 'safe' is the convenient one. */
ok(
  verdictFor('not_a_food_at_all', 'dairy') !== 'free_of',
  'unknown is NEVER reported as free_of'
)

/* ---------- only free_of passes ---------- */

ok(isSafeFor('cheddar', ['peanuts']), 'a food free of the allergen passes')
ok(!isSafeFor('cheddar', ['dairy']), 'a food that contains it is refused')
ok(!isSafeFor('oats', ['wheat_gluten']), 'a food that MAY contain it is refused too')
ok(!isSafeFor('not_a_food_at_all', ['dairy']), 'an unknown food is refused')
ok(isSafeFor('cheddar', []), 'avoiding nothing passes everything')
ok(
  !isSafeFor('caesar_dressing', ['peanuts', 'fish']),
  'any one hit in the list refuses the food'
)
ok(
  isSafeFor('chicken_breast', ['dairy', 'eggs', 'fish', 'shellfish', 'tree_nuts', 'peanuts', 'wheat_gluten', 'soy', 'sesame']),
  'a plain chicken breast clears all nine'
)

/* ---------- the refusal says which and why ---------- */

const r = refusalFor('oats', ['dairy', 'wheat_gluten'])
ok(r?.allergen === 'wheat_gluten', 'the refusal names the allergen that hit')
ok(r?.verdict === 'may_contain', 'and distinguishes may_contain from contains')
ok(refusalFor('cheddar', ['peanuts']) === null, 'a safe food has no refusal')
ok(refusalFor('cheddar', ['dairy'])?.verdict === 'contains', 'a definite hit says contains')

/* ---------- hand-entered facts, spot checked ---------- */

const expectContains: Array<[string, Allergen]> = [
  ['prawns', 'shellfish'],
  ['seitan', 'wheat_gluten'],
  ['tofu_firm', 'soy'],
  ['tahini', 'sesame'],
  ['almonds', 'tree_nuts'],
  ['peanut_butter', 'peanuts'],
  ['egg', 'eggs'],
  ['salmon', 'fish'],
  ['whey', 'dairy'],
  ['couscous_cooked', 'wheat_gluten'],
  ['bread_rye', 'wheat_gluten'],
  ['soy_sauce', 'wheat_gluten'],
  ['soy_sauce', 'soy'],
  ['hummus', 'sesame'],
  ['mayo_light', 'eggs'],
]
for (const [food, allergen] of expectContains) {
  ok(verdictFor(food, allergen) === 'contains', `${food} contains ${allergen}`)
}

/* Caesar dressing is the one with three, and the fish is the one people miss. */
ok(verdictFor('caesar_dressing', 'fish') === 'contains', 'caesar dressing contains fish (anchovies)')
ok(verdictFor('caesar_dressing', 'dairy') === 'contains', 'and dairy')
ok(verdictFor('caesar_dressing', 'eggs') === 'contains', 'and eggs')

/* Coconut, the judgement call. */
ok(
  verdictFor('coconut_milk_light', 'tree_nuts') === 'contains',
  'coconut is treated as a tree nut, on the FDA definition'
)

/* A protein bar should be almost all uncertainty, not a confident answer. */
ok(
  FOOD_ALLERGENS.protein_bar.contains.length === 0,
  'a protein bar asserts no allergen outright'
)
ok(
  FOOD_ALLERGENS.protein_bar.oftenContains.length >= 4,
  'but flags several as brand-dependent',
  String(FOOD_ALLERGENS.protein_bar.oftenContains.length)
)

/* Plain meat and plain veg should be clean. A tag creeping onto one of these
   would make a swap refuse for no reason. */
const shouldBeClean = [
  'chicken_breast', 'turkey_breast', 'beef_mince_5', 'pork_loin',
  'spinach', 'broccoli', 'carrot', 'apple', 'banana', 'rice_cooked',
  'potatoes', 'olive_oil', 'black_beans', 'quinoa_cooked',
]
for (const f of shouldBeClean) {
  const facts = FOOD_ALLERGENS[f]
  ok(
    facts.contains.length === 0 && facts.oftenContains.length === 0,
    `${f} carries none of the nine`,
    [...facts.contains, ...facts.oftenContains].join(', ')
  )
}

/* ---------- no allergen outside the nine ---------- */

const NINE: Allergen[] = [
  'dairy', 'eggs', 'fish', 'shellfish', 'tree_nuts',
  'peanuts', 'wheat_gluten', 'soy', 'sesame',
]
let strays = 0
for (const [food, facts] of Object.entries(FOOD_ALLERGENS)) {
  for (const a of [...facts.contains, ...facts.oftenContains]) {
    if (!NINE.includes(a)) {
      strays++
      console.log(`      ${food} has a stray allergen: ${a}`)
    }
  }
}
ok(strays === 0, 'every tag is one of the nine the app records')

/* An allergen cannot be in both lists for the same food: it is either what the
   food is, or what a packet might add. Both means nobody decided. */
let doubled = 0
for (const [food, facts] of Object.entries(FOOD_ALLERGENS)) {
  for (const a of facts.contains) {
    if (facts.oftenContains.includes(a)) {
      doubled++
      console.log(`      ${food} lists ${a} in both`)
    }
  }
}
ok(doubled === 0, 'no allergen sits in both lists for one food')

/* ---------- cross-check against the meal library ---------- */

/*
 * THE REAL TEST. The meal library declares allergens per meal, entered by hand
 * months ago. meal-portions maps each meal to its FOOD_TABLE ingredients. So
 * the ingredients' allergens can be rolled up and compared to what the meal
 * claims -- two independent hand-entered sources, which should agree.
 *
 * Only `contains` is rolled up. `oftenContains` is deliberately excluded: a
 * meal with oats in it is not claimed to contain gluten, and folding
 * brand-dependent tags into this would make every oat meal look mislabelled.
 */
let mealsChecked = 0
let missingFromMeal = 0
const gaps: string[] = []
for (const meal of MEALS) {
  const portions = PORTIONS[meal.id]
  if (!portions) continue
  mealsChecked++
  const rolled = new Set<Allergen>()
  for (const portion of portions) {
    const facts = FOOD_ALLERGENS[portion.ref]
    if (!facts) continue
    for (const a of facts.contains) rolled.add(a)
  }
  for (const a of rolled) {
    if (!meal.allergens.includes(a)) {
      missingFromMeal++
      gaps.push(`${meal.id} (${meal.name}): ingredients give ${a}, meal does not list it`)
    }
  }
}
ok(mealsChecked > 0, 'meals were actually cross-checked', String(mealsChecked))
if (gaps.length) for (const g of gaps.slice(0, 12)) console.log(`      ${g}`)
ok(
  missingFromMeal === 0,
  'no meal under-declares an allergen its own ingredients carry',
  `${missingFromMeal} gaps across ${mealsChecked} meals`
)

/* ---------- source checks ---------- */

const src = read('lib/food-allergens.ts')
ok(
  /if \(!facts\) return 'unknown'/.test(src),
  'a missing food returns unknown rather than falling through'
)
ok(
  /!== 'free_of'/.test(src),
  'safety is decided by requiring free_of, not by excluding contains'
)
/* The inverse test would pass today and rot: `verdict === 'contains'` refuses
   the same foods until the day a may_contain food is asked about. */
ok(
  !/verdict === 'contains'\) return false/.test(src),
  'and not by naming the unsafe verdicts, which would let a new one through'
)
ok(
  !/from\s+'\.\/[a-z-]+\.ts'/.test(readFileSync('lib/food-allergens.ts', 'utf8')),
  'no sibling is imported with a .ts extension'
)

console.log(
  failed === 0 ? `\nAll ${passed} checks passed.\n` : `\n${failed} CHECKS FAILED\n`
)
process.exit(failed === 0 ? 0 : 1)
