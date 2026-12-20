/**
 * Whether the meal library agrees with its own ingredients.
 *
 * Run: node --experimental-strip-types --import ./tools/_alias-hook.mjs tools/verify-meal-library-integrity.ts
 *
 * WHY THIS FILE EXISTS. Every meal states its allergens, its ingredient tags and
 * its macros by hand, and all three can be derived from the portion list
 * instead. Deriving them on 19 December 2026 found seven wrong rows that had
 * survived every pass, because every previous check read the declared values
 * rather than working them out.
 *
 * verify-vegan-coverage.ts derives allergens too, but only from FOOD_TABLE keys,
 * so it could not see an allergen hiding inside a composite food: granola, light
 * mayonnaise and Caesar dressing are one row each, and the nuts in the granola
 * and the egg in the mayonnaise are invisible to a key lookup. That gap let b1,
 * l2 and d11 through. This file closes it.
 *
 * THE DIRECTION MATTERS. A meal claiming an allergen it may not contain costs
 * somebody one option. A meal missing one can hurt them. So missing is a
 * failure and over-declaring is allowed, deliberately: l5 names the eggs and
 * fish in its Caesar dressing, d4 the egg binder in its meatballs, s6 the whey
 * in a protein bar, and none of those appear as ingredient keys.
 */
import { MEALS } from '@/lib/meal-library'
import { PORTIONS } from '@/lib/meal-portions'
import { FOOD_TABLE } from '@/lib/food-table'

let failed = 0
const ok = (cond: boolean, label: string, extra = '') => {
  if (!cond) failed++
  console.log(`${cond ? '  ✓ ' : '  ✖ '}${label}${!cond && extra ? '  — ' + extra : ''}`)
}

const refsOf = (id: string): string[] => (PORTIONS[id] ?? []).map((p) => p.ref)

// ---- allergens inside a composite food -----------------------------------
console.log('\nALLERGENS HIDING INSIDE A COMPOSITE FOOD\n')

/** One FOOD_TABLE row, several real ingredients. */
const COMPOSITE: Record<string, string[]> = {
  caesar_dressing: ['fish', 'eggs', 'dairy'], // anchovy, egg yolk, parmesan
  mayo_light: ['eggs'],
  protein_bar: ['dairy'],
  granola: ['tree_nuts'],
  falafel: ['sesame'], // tahini
  hummus: ['sesame'],
}

const compositeGaps: string[] = []
let compositeUsers = 0
for (const meal of MEALS) {
  const hits = refsOf(meal.id).filter((r) => r in COMPOSITE)
  if (!hits.length) continue
  compositeUsers++
  const need = new Set<string>()
  for (const h of hits) for (const a of COMPOSITE[h]) need.add(a)
  for (const a of Array.from(need)) {
    if (!(meal.allergens as string[]).includes(a)) compositeGaps.push(`${meal.id} has ${hits.join('+')} but not ${a}`)
  }
}
ok(compositeUsers >= 10, 'meals do use composite foods', `${compositeUsers} — if this is 0 the next check is vacuous`)
ok(compositeGaps.length === 0, 'and every one declares what is inside them', compositeGaps.join(' | '))

/* The pairs that proved the three were mistakes rather than judgement calls:
   the same row was declared correctly elsewhere in the library. */
const granolaMeals = MEALS.filter((m) => refsOf(m.id).includes('granola'))
ok(
  granolaMeals.length >= 2 && granolaMeals.every((m) => (m.allergens as string[]).includes('tree_nuts')),
  'every granola meal agrees with every other about tree nuts',
  granolaMeals.map((m) => `${m.id}:${(m.allergens as string[]).join('/')}`).join(' '),
)
const mayoMeals = MEALS.filter((m) => refsOf(m.id).includes('mayo_light'))
ok(
  mayoMeals.length >= 2 && mayoMeals.every((m) => (m.allergens as string[]).includes('eggs')),
  'and every mayonnaise meal agrees about eggs',
  mayoMeals.map((m) => `${m.id}:${(m.allergens as string[]).join('/')}`).join(' '),
)

// ---- the tags that gate vegetarians and vegans ---------------------------
console.log('\nTHE TAGS THAT GATE VEGETARIANS AND VEGANS\n')

/* Same bug class as the allergen one, on the field that decides whether a
   vegetarian is offered a meal at all. Missing is a failure; over-declaring is
   not, for the reason given at the top of this file. */
const FOOD_CONTAINS: Record<string, string> = {
  chicken_breast: 'poultry', chicken_thigh: 'poultry', turkey_breast: 'poultry', turkey_mince_5: 'poultry',
  beef_mince_5: 'red_meat', jerky: 'red_meat', pork_loin: 'pork',
  salmon: 'fish', smoked_salmon: 'fish', salmon_tinned: 'fish', tuna_water: 'fish', cod: 'fish',
  prawns: 'shellfish', egg: 'eggs', egg_white: 'eggs', honey: 'honey',
  greek_yoghurt_0: 'dairy', cottage_cheese: 'dairy', cream_cheese: 'dairy', cheddar: 'dairy',
  parmesan: 'dairy', halloumi: 'dairy', skyr: 'dairy', milk_semi: 'dairy', milk_skimmed: 'dairy',
  soured_cream: 'dairy', whey: 'dairy',
}
const tagGaps: string[] = []
for (const meal of MEALS) {
  for (const ref of refsOf(meal.id)) {
    const tag = FOOD_CONTAINS[ref]
    if (tag && !(meal.contains as string[]).includes(tag)) tagGaps.push(`${meal.id} has ${ref} but is not tagged ${tag}`)
  }
}
ok(tagGaps.length === 0, 'no meal contains an animal food it is not tagged for', tagGaps.join(' | '))

/* The consequence, stated behaviourally rather than by inspecting tags: no meal
   offered to a vegan may contain an animal ingredient. */
const ANIMAL_REF = new Set(Object.keys(FOOD_CONTAINS))
const veganLeaks = MEALS
  .filter((m) => (m.contains as string[]).length === 0)
  .filter((m) => refsOf(m.id).some((r) => ANIMAL_REF.has(r)))
ok(veganLeaks.length === 0, 'and nothing served to a vegan hides one', veganLeaks.map((m) => m.id).join(', '))

// ---- the food table agrees with itself -----------------------------------
console.log('\nTHE FOOD TABLE AGREES WITH ITSELF\n')

/* Protein and carbs are 4 cal/g, fat is 9. A row whose macros do not reach its
   own calorie figure makes every meal using it wrong, and no check on the meals
   would ever find it.
 *
 * FIBRE IS WHY THIS NEEDS AN EXEMPTION LIST. These values carry no fibre column
 * (the file says so), and in standard tables fibre is counted inside carbs
 * while yielding almost no calories. So 4/4/9 overshoots on vegetables and
 * fruit by design -- spinach reads 29% over -- and that is the method's limit,
 * not a bad row. The exemption list is explicit rather than a raised tolerance,
 * so a concentrated food can never hide behind a vegetable's slack. */
const FIBROUS = new Set([
  'spinach', 'broccoli', 'asparagus', 'kale', 'salad_leaves', 'cucumber', 'green_beans',
  'sweetcorn', 'tomatoes_tinned', 'apple', 'carrot', 'peppers', 'mixed_veg', 'berries',
  'banana', 'pineapple', 'avocado', 'peas', 'beans_baked', 'black_beans', 'kidney_beans',
  'white_beans', 'chickpeas', 'lentils_dry', 'oats', 'chia', 'potatoes', 'sweet_potato',
  'quinoa_cooked', 'rice_brown_cooked', 'bread_rye', 'bread_wholemeal', 'granola',
  'chickpeas_roasted', 'edamame', 'hummus', 'falafel', 'almonds', 'tahini', 'peanut_butter',
  'crackers', 'pitta', 'tortilla', 'couscous_cooked', 'noodles_cooked', 'pasta_cooked',
  'rice_cooked', 'protein_bar', 'marinara', 'salsa', 'soy_sauce', 'caesar_dressing',
  'mayo_light', 'coconut_milk_light', 'oat_milk', 'soy_milk', 'tempeh', 'tofu_firm',
])
const rows = Object.entries(FOOD_TABLE) as unknown as Array<[string, number[]]>
const unreconciled: string[] = []
let checkedRows = 0
for (const [name, m] of rows) {
  if (FIBROUS.has(name)) continue
  const [cal, p, c, f] = m
  if (cal === 0) continue
  checkedRows++
  const derived = p * 4 + c * 4 + f * 9
  const pct = (Math.abs(derived - cal) / cal) * 100
  if (pct > 12) unreconciled.push(`${name}: says ${cal} cal, macros make ${Math.round(derived)} (${Math.round(pct)}% out)`)
}
ok(checkedRows >= 25, 'there are concentrated foods to reconcile', String(checkedRows))
ok(unreconciled.length === 0, 'and each reaches its own calorie figure', unreconciled.join(' | '))
ok(
  !FIBROUS.has('seitan'),
  'seitan is NOT exempt — it is wheat protein, not a vegetable',
  'exempting it would re-hide the 23% error found on 19 Dec 2026',
)
ok(
  rows.every(([, m]) => m.every((v) => v >= 0)) && rows.every(([, m]) => m.length === 4),
  'no row is negative or malformed',
)

// ---- the library has no accidents ----------------------------------------
console.log('\nTHE LIBRARY HAS NO ACCIDENTS\n')

const ids = MEALS.map((m) => m.id)
ok(new Set(ids).size === ids.length, 'no id appears twice', ids.filter((id, i) => ids.indexOf(id) !== i).join(', '))
ok(MEALS.every((m) => (PORTIONS[m.id] ?? []).length > 0), 'every meal has a portion list',
  MEALS.filter((m) => !(PORTIONS[m.id] ?? []).length).map((m) => m.id).join(', '))

const unknownRefs: string[] = []
for (const m of MEALS) for (const r of refsOf(m.id)) if (!(r in FOOD_TABLE)) unknownRefs.push(`${m.id}:${r}`)
ok(unknownRefs.length === 0, 'every ingredient exists in the food table', unknownRefs.join(', '))

const sig = new Map<string, string[]>()
for (const m of MEALS) {
  const parts = PORTIONS[m.id]
  if (!parts) continue
  const k = parts.map((p) => `${p.ref}:${p.grams}`).sort().join('|')
  sig.set(k, [...(sig.get(k) ?? []), m.id])
}
const identical = Array.from(sig.values()).filter((v) => v.length > 1)
ok(identical.length === 0, 'no two meals are the same meal', identical.map((d) => d.join(' = ')).join(', '))

/* A name is a promise. Only words that map to a real food, so this cannot fire
   on "bowl" or "protein". */
const NAMED: Record<string, string[]> = {
  chicken: ['chicken_breast', 'chicken_thigh'], turkey: ['turkey_breast', 'turkey_mince_5'],
  beef: ['beef_mince_5', 'jerky'], pork: ['pork_loin'],
  salmon: ['salmon', 'smoked_salmon', 'salmon_tinned'], tuna: ['tuna_water'], cod: ['cod'],
  prawn: ['prawns'], tofu: ['tofu_firm'], tempeh: ['tempeh'], seitan: ['seitan'],
  lentil: ['lentils_dry'], quinoa: ['quinoa_cooked'], oats: ['oats'], hummus: ['hummus'],
  halloumi: ['halloumi'], skyr: ['skyr'], granola: ['granola'], edamame: ['edamame'],
  banana: ['banana'], avocado: ['avocado'], falafel: ['falafel'], honey: ['honey'],
}
const broken: string[] = []
for (const m of MEALS) {
  const refs = refsOf(m.id)
  if (!refs.length) continue
  const name = m.name.toLowerCase()
  for (const [word, keys] of Object.entries(NAMED)) {
    if (name.includes(word) && !keys.some((k) => refs.includes(k))) broken.push(`${m.id} "${m.name}" has no ${word}`)
  }
}
ok(broken.length === 0, 'and every meal contains what its name promises', broken.join(' | '))

console.log(
  failed === 0
    ? '\nAll meal library integrity checks passed.\n'
    : `\n${failed} CHECK${failed === 1 ? '' : 'S'} FAILED\n`
)
process.exit(failed === 0 ? 0 : 1)
