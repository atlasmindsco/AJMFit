/**
 * A cup is not a weight.
 *
 * lib/food-recognition.ts used to map every cup to 240 g, every tablespoon to
 * 15 g and every millilitre to 1 g, for every food. Measured against the food
 * database's own answer on 28 Dec 2026, "1 cup spinach" produced 65 calories
 * where the truth is 7 -- and it was labelled source 'usda', confidence
 * 'high'. This file exists so that table cannot come back.
 *
 * Two halves. The first tests lib/portion-weight.ts directly, because it is
 * pure. The second reads lib/food-recognition.ts as text, because the wiring
 * -- identify the food FIRST, weigh it SECOND -- is an ordering that cannot be
 * tested without the network.
 */
import { readFileSync } from 'node:fs'
import {
  gramsFor,
  unitKind,
  weightInGrams,
  volumeInMl,
  gramsPerUnitFromMeasures,
  normaliseUnit,
  OZ_IN_G,
  LB_IN_G,
  FL_OZ_IN_ML,
  CUP_IN_ML,
  type FoodMeasure,
} from '../lib/portion-weight.ts'
import { parseServingMeasure } from '../lib/food-recognition.ts'

let failed = 0
let passed = 0
const ok = (cond: boolean, label: string, extra = '') => {
  if (cond) {
    passed++
    console.log(`  ✓ ${label}`)
  } else {
    failed++
    console.log(`  ✖ ${label}${extra ? `  [${extra}]` : ''}`)
  }
}

/** Comments must not satisfy a source check. */
const blankComments = (src: string) =>
  src
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
    .replace(/^[ \t]*\/\/.*$/gm, (m) => ' '.repeat(m.length))
const read = (p: string) => blankComments(readFileSync(p, 'utf8').replace(/\r\n/g, '\n'))

console.log('\nportion weights: a cup is a volume, not a weight\n')

// --- 1. Weight units are definitions and apply to every food -------------
console.log('  -- a weight is a weight, for every food --')

// The literals, not the constants. Comparing OZ_IN_G to OZ_IN_G would pass
// however the number was changed.
ok(OZ_IN_G === 28.35, 'an ounce is 28.35 g', String(OZ_IN_G))
ok(LB_IN_G === 453.6, 'a pound is 453.6 g', String(LB_IN_G))
ok(weightInGrams(16, 'oz') === 16 * 28.35, '16 oz is 453.6 g', String(weightInGrams(16, 'oz')))
ok(weightInGrams(1, 'kg') === 1000, 'a kilogram is 1000 g')
ok(weightInGrams(2, 'lbs') === 2 * 453.6, 'two pounds is 907.2 g')
ok(gramsFor(4, 'oz', null) === 4 * 28.35, 'a weight needs no portion list at all',
  String(gramsFor(4, 'oz', null)))
ok(gramsFor(100, 'g', undefined) === 100, 'grams are grams')

// --- 2. A volume is refused without this food's own density ---------------
console.log('\n  -- a volume is refused unless the food says what it weighs --')

for (const unit of ['cup', 'cups', 'tbsp', 'tsp', 'ml', 'litre', 'fl oz', 'pint']) {
  ok(gramsFor(1, unit, null) === null, `"${unit}" alone gives no gram weight`,
    String(gramsFor(1, unit, null)))
}
ok(weightInGrams(1, 'cup') === null, 'a cup is not in the weight table')
ok(volumeInMl(1, 'cup') === CUP_IN_ML, 'a cup is in the volume table')
ok(CUP_IN_ML === 240, 'the labelling cup is 240 ml', String(CUP_IN_ML))
ok(volumeInMl(1, 'tbsp') === 14.7868, 'a tablespoon is 14.7868 ml', String(volumeInMl(1, 'tbsp')))
ok(volumeInMl(1, 'tsp') === 4.92892, 'a teaspoon is 4.92892 ml', String(volumeInMl(1, 'tsp')))

// THE DISTINCTION THE BRIEF NAMES: a fluid ounce is not an ounce.
ok(FL_OZ_IN_ML === 29.5735, 'a fluid ounce is 29.5735 ml', String(FL_OZ_IN_ML))
ok(unitKind('oz') === 'weight', 'an ounce is a weight', String(unitKind('oz')))
ok(unitKind('fl oz') === 'volume', 'a FLUID ounce is a volume', String(unitKind('fl oz')))
ok(unitKind('floz') === 'volume', 'and so is "floz"', String(unitKind('floz')))
ok(FL_OZ_IN_ML !== OZ_IN_G, 'the two ounces are not the same number')
ok(volumeInMl(1, 'fl oz') !== weightInGrams(1, 'oz'),
  'so a fluid ounce and an ounce never resolve alike')

// --- 3. A count is refused for every food --------------------------------
console.log('\n  -- a slice is a count, not a measurement --')

for (const unit of ['slice', 'slices', 'piece', 'scoop', 'serving', 'can', 'egg']) {
  ok(unitKind(unit) === 'count', `"${unit}" is a count`, String(unitKind(unit)))
  ok(gramsFor(1, unit, null) === null, `and "${unit}" gives no gram weight on its own`)
}

// --- 4. The spinach case, which is the bug ------------------------------
console.log('\n  -- the measured case: one cup of spinach --')

// Exactly what USDA returned for "spinach, raw" on 28 Dec 2026.
const spinach: FoodMeasure[] = [
  { disseminationText: '1 cup', gramWeight: 25 },
  { disseminationText: '1 bunch', gramWeight: 340 },
  { disseminationText: '1 leaf', gramWeight: 10 },
]
ok(gramsFor(1, 'cup', spinach) === 25, 'a cup of spinach is 25 g, from USDA itself',
  String(gramsFor(1, 'cup', spinach)))
ok(gramsFor(1, 'cup', spinach) !== 240, 'and emphatically NOT 240 g')
ok(gramsFor(2, 'cups', spinach) === 50, 'two cups is 50 g', String(gramsFor(2, 'cups', spinach)))
// At 27 kcal/100 g this is the whole finding, in one line.
ok(Math.round((27 * (gramsFor(1, 'cup', spinach) as number)) / 100) === 7,
  'so one cup reads 7 calories, where the old table said 65')

// A food whose portion list has no cup must still refuse.
const honey: FoodMeasure[] = [{ disseminationText: '1 tbsp', gramWeight: 21 }]
ok(gramsFor(1, 'cup', honey) === null,
  'a food with no cup portion refuses the cup rather than guessing',
  String(gramsFor(1, 'cup', honey)))
ok(gramsFor(1, 'tbsp', honey) === 21, 'but its tablespoon resolves')

// --- 5. Reading USDA's portion text ------------------------------------
console.log('\n  -- matching USDA portion text --')

ok(gramsPerUnitFromMeasures('cup', [{ disseminationText: '1 cup, chopped', gramWeight: 30 }]) === 30,
  '"1 cup, chopped" is a cup')
ok(gramsPerUnitFromMeasures('cup', [{ disseminationText: '2 cups', gramWeight: 60 }]) === null,
  '"2 cups" is skipped rather than divided')
ok(gramsPerUnitFromMeasures('cup', [{ disseminationText: '1 cupcake', gramWeight: 60 }]) === null,
  '"1 cupcake" is not a cup')
ok(gramsPerUnitFromMeasures('cup', [{ disseminationText: '1 cups', gramWeight: 25 }]) === 25,
  'the plural still matches')
ok(gramsPerUnitFromMeasures('cups', [{ disseminationText: '1 cup', gramWeight: 25 }]) === 25,
  'and so does a plural query')
ok(gramsPerUnitFromMeasures('cup', [{ disseminationText: '1 cup' }]) === null,
  'a portion with no gram weight is unusable')
ok(gramsPerUnitFromMeasures('cup', [{ disseminationText: '1 cup', gramWeight: 0 }]) === null,
  'and a zero gram weight is refused, not treated as zero grams')
ok(gramsPerUnitFromMeasures('cup', []) === null, 'an empty portion list resolves nothing')
ok(gramsPerUnitFromMeasures('cup', undefined) === null, 'and so does a missing one')
ok(normaliseUnit('  FL  OZ ') === 'fl oz', 'units are normalised before matching',
  JSON.stringify(normaliseUnit('  FL  OZ ')))

// --- 6. Nonsense in, null out -------------------------------------------
console.log('\n  -- refusals --')

ok(gramsFor(0, 'oz', null) === null, 'zero is not an amount')
ok(gramsFor(-4, 'oz', null) === null, 'nor is a negative one')
ok(gramsFor(Number.NaN, 'oz', null) === null, 'nor is NaN')
ok(gramsFor(1, 'handful', null) === null, 'an unknown unit resolves nothing')
ok(unitKind('handful') === null, 'and is not classified as any kind')
ok(unitKind('') === null, 'nor is an empty unit')

// Anti-vacuous: the tables above must actually have entries, or every
// "returns null" check passes for the wrong reason.
console.log('\n  -- the tables are not empty --')
const weightUnits = ['g', 'gram', 'grams', 'gm', 'kg', 'oz', 'ounce', 'lb', 'lbs', 'pound']
const volumeUnits = ['ml', 'l', 'tsp', 'tbsp', 'cup', 'pint', 'quart', 'fl oz']
ok(weightUnits.every((u) => unitKind(u) === 'weight'), `all ${weightUnits.length} weight words classify as weight`)
ok(volumeUnits.every((u) => unitKind(u) === 'volume'), `all ${volumeUnits.length} volume words classify as volume`)
ok(weightUnits.every((u) => weightInGrams(1, u) !== null), 'and every weight word converts')
ok(volumeUnits.every((u) => volumeInMl(1, u) !== null), 'and every volume word converts')

// --- 7. The wiring in food-recognition.ts -------------------------------
console.log('\n  -- the lookup order in lib/food-recognition.ts --')

const rec = read('lib/food-recognition.ts')

ok(!rec.includes('UNIT_TO_GRAMS'),
  'the one-size-fits-all gram table is gone')
ok(!/cup:\s*240/.test(rec), 'nothing maps a cup to 240 grams')
ok(!/tbsp:\s*15/.test(rec), 'nothing maps a tablespoon to 15 grams')
ok(!/\bml:\s*1\b/.test(rec), 'nothing maps a millilitre to one gram')

ok(rec.includes('foodMeasures?: FoodMeasure[]'),
  "the USDA response type carries the food's portion weights")
ok(/from '@\/lib\/portion-weight'/.test(rec), 'and the unit module is imported')

// The ordering. Pin it to the call, not to the identifier: an import line
// containing "gramsFor" would satisfy a bare substring test.
const branch = rec.slice(rec.indexOf('looksLikeSingleIngredient(trimmed)'))
const call = branch.indexOf('gramsFor(parsed.amount, parsed.unit, usda.foodMeasures)')
ok(call !== -1, "grams come from the food's own portion weights")
const lookupAt = branch.indexOf('await lookupUsda(')
ok(lookupAt !== -1 && call !== -1 && lookupAt < call,
  'and the food is looked up BEFORE its amount is weighed',
  `lookupUsda at ${lookupAt}, gramsFor at ${call}`)

// The null path must stop the USDA answer being returned, not be decorative.
ok(branch.includes('if (grams !== null) {'),
  'an unresolvable amount is checked for explicitly')
const nullGuard = branch.indexOf('if (grams !== null) {')
const sourceUsda = branch.indexOf("source: 'usda'")
ok(nullGuard !== -1 && sourceUsda !== -1 && nullGuard < sourceUsda,
  "and the check sits before anything is labelled source 'usda'",
  `guard at ${nullGuard}, label at ${sourceUsda}`)

// parseQuantity must refuse a word that is not a unit, or "2 chicken breasts"
// loses the word "chicken".
ok(/if \(unitKind\(unit\) === null\) return null/.test(rec),
  'a word that is not a unit is not treated as one')

// --- 8. Reading a label's serving size ---------------------------------
console.log('\n  -- a label serving is read WITH its unit --')

const m = (t: string) => parseServingMeasure(t)

// The bug: both of these used to come back as a bare number, and the caller
// filed every one of them as grams.
ok(m('4 oz (112 g)')?.unit === 'g' && m('4 oz (112 g)')?.amount === 112,
  '"4 oz (112 g)" is 112 GRAMS', JSON.stringify(m('4 oz (112 g)')))
ok(m('12 fl oz (355 ml)')?.unit === 'ml' && m('12 fl oz (355 ml)')?.amount === 355,
  '"12 fl oz (355 ml)" is 355 MILLILITRES, not 355 grams',
  JSON.stringify(m('12 fl oz (355 ml)')))
ok(m('1 serving (240 ml)')?.unit === 'ml', 'and a bare "(240 ml)" is millilitres too',
  JSON.stringify(m('1 serving (240 ml)')))
ok(m('1 bagel (95 g)')?.unit === 'g' && m('1 bagel (95 g)')?.amount === 95,
  'a bagel is still weighed', JSON.stringify(m('1 bagel (95 g)')))
ok(m('112g')?.unit === 'g' && m('112g')?.amount === 112,
  'a bare "112g" still works -- no space needed', JSON.stringify(m('112g')))
ok(m('250ml')?.unit === 'ml', 'and a bare "250ml" is a volume', JSON.stringify(m('250ml')))

// A FLUID ounce must be read before the weight ounce or it becomes 227 g.
ok(m('8 fl oz')?.unit === 'ml', '"8 fl oz" with no parenthesis is a VOLUME',
  JSON.stringify(m('8 fl oz')))
ok(Math.abs((m('8 fl oz')?.amount ?? 0) - 236.6) < 0.1,
  'and comes to 236.6 ml', String(m('8 fl oz')?.amount))
ok(m('4 oz')?.unit === 'g', 'while "4 oz" with no parenthesis is a WEIGHT',
  JSON.stringify(m('4 oz')))
ok(Math.abs((m('4 oz')?.amount ?? 0) - 113.4) < 0.1,
  'and comes to 113.4 g', String(m('4 oz')?.amount))
ok(m('8 fl oz')?.unit !== m('8 oz')?.unit,
  'so the two ounces are read as different kinds of thing')

ok(m('13') === null, 'a bare number with no unit is still refused')
ok(m('') === null, 'and so is an empty serving size')
ok(m(undefined) === null, 'and a missing one')

// The barcode path must not call a millilitre figure grams.
const recSrc = read('lib/food-recognition.ts')
ok(!recSrc.includes('parseServingGrams'),
  'nothing still reads a serving as grams regardless of its unit')
ok(/unit: fromText\?\.unit \?\? \('g' as const\)/.test(recSrc),
  "Open Food Facts' unitless figure takes its unit from the label text")
ok(/servingUnit: macros\.basis === 'serving' && measure\?\.unit === 'ml' \? 'ml' : 'g'/.test(recSrc),
  'and the volume is reported to the screen only when the label itself said so')

console.log(
  failed === 0 ? `\nAll ${passed} checks passed.\n` : `\n${failed} CHECKS FAILED (${passed} passed)\n`
)
process.exit(failed === 0 ? 0 : 1)
