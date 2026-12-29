/**
 * A scanned label is multiplied, never re-guessed.
 *
 * REPORTED 28 DECEMBER 2026, from a packet of Kirkwood ground chicken: 160
 * calories per 4 oz serving, four servings in a 16 oz packet. The scan read
 * the label right. Typing 16 (oz) returned calories "way higher" than 640 and
 * protein that was wrong too.
 *
 * The screen kept no memory that its numbers came off a packet, so changing
 * the amount called runTypedLookup("16 oz Kirkwood Ground Chicken") and
 * overwrote all four macros with an estimate of that phrase. 160 x 4 was never
 * computed. A different source answered a different question.
 *
 * What this pins:
 *   - the arithmetic, including the client's actual packet
 *   - that an unknowable unit (a cup of ground chicken) REFUSES rather than
 *     invents a density
 *   - that only a scanned barcode becomes a basis -- never a photo, never a
 *     typed description, which are estimates
 *   - that the screen multiplies instead of re-asking, and cancels any lookup
 *     already in flight
 */
import { readFileSync } from 'node:fs'
import { macrosForAmount, amountInBasisUnits, usableBasis, scaleLabel, basisUnitOf, VOLUME_UNIT_KEYS, OZ_IN_G, type LabelBasis } from '../lib/label-scaling.ts'
import { FL_OZ_IN_ML, CUP_IN_ML } from '../lib/portion-weight.ts'
import { parseServing } from '../lib/servings.ts'
import { OZ_IN_G as UNIT_MODULE_OZ } from '../lib/portion-weight.ts'

let failed = 0
let passed = 0
const ok = (cond: boolean, label: string, extra = '') => {
  if (cond) { passed++; console.log(`  \u2713 ${label}${extra ? '  \u2014 ' + extra : ''}`) }
  else { failed++; console.log(`  \u2716 ${label}${extra ? '  \u2014 ' + extra : ''}`) }
}
const blankComments = (src: string) =>
  src.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
     .replace(/^[ \t]*\/\/.*$/gm, (m) => ' '.repeat(m.length))
const read = (p: string) => blankComments(readFileSync(p, 'utf8').replace(/\r\n/g, '\n'))

/* The packet that was reported. 4 oz is 113 g; the label rounds it to 112. */
const kirkwood: LabelBasis = { calories: 160, protein: 22, carbs: 0, fats: 8, perServing: 112 }

console.log('\nThe reported packet comes out right')
const whole = macrosForAmount(4, 'serving', kirkwood)
ok(whole?.calories === 640, 'four servings is 640 calories, not an estimate', String(whole?.calories))
ok(whole?.protein === 88, 'and 88 g of protein', String(whole?.protein))
const oz16 = macrosForAmount(16, 'oz', kirkwood)
/* 16 oz is 453.6 g, and the label calls one serving 112 g, so 4.05 servings.
   648 rather than 640 is the label's own rounding, not a fault -- and it is
   nowhere near the "way higher" figure the lookup produced. */
ok(oz16 !== null && oz16.calories >= 640 && oz16.calories <= 660,
  'and 16 oz lands within rounding of the same number', String(oz16?.calories))
ok(macrosForAmount(1, 'serving', kirkwood)?.calories === 160,
  'one serving is still what the label says')
ok(macrosForAmount(112, 'g', kirkwood)?.calories === 160, 'and so is 112 g')
ok(macrosForAmount(448, 'g', kirkwood)?.calories === 640, 'four times the weight is four times the calories')

console.log('\nIt refuses the units nobody can know')
for (const unit of ['cup', 'tbsp', 'tsp', 'slice', 'piece', 'scoop', 'ml']) {
  ok(amountInBasisUnits(1, unit, kirkwood) === null, `a ${unit} of an arbitrary food has no known weight`)
}
ok(amountInBasisUnits(1, 'g', kirkwood) === 1, 'while a gram is a gram')
ok(amountInBasisUnits(1, 'oz', kirkwood) === 28.35, 'and an ounce is 28.35 g, by definition', String(OZ_IN_G))
ok(OZ_IN_G === 28.35, 'the constant itself is 28.35', String(OZ_IN_G))
ok(amountInBasisUnits(16, 'oz', kirkwood) === 16 * 28.35, 'so a 16 oz packet is 453.6 g',
  String(amountInBasisUnits(16, 'oz', kirkwood)))
ok(OZ_IN_G === UNIT_MODULE_OZ,
  'one ounce constant for the whole app, defined in lib/portion-weight.ts',
  `label-scaling ${OZ_IN_G}, portion-weight ${UNIT_MODULE_OZ}`)

console.log('\nA basis has to be real')
ok(usableBasis(kirkwood), 'the fixture itself is usable (anti-vacuous)')
ok(!usableBasis(null) && !usableBasis(undefined), 'nothing is not a basis')
ok(!usableBasis({ ...kirkwood, perServing: 0 }), 'no serving weight, no scaling')
ok(!usableBasis({ ...kirkwood, perServing: -5 }), 'and a negative weight is refused')
ok(!usableBasis({ ...kirkwood, calories: NaN }), 'a macro read as NaN is refused')
ok(!usableBasis({ ...kirkwood, protein: -1 }), 'and so is a negative macro')
ok(macrosForAmount(0, 'g', kirkwood) === null, 'zero of something is not a logged food')
ok(macrosForAmount(-3, 'g', kirkwood) === null, 'and neither is a negative amount')
ok(macrosForAmount(5, 'g', null) === null, 'with no label there is nothing to multiply')

console.log('\nIt is proportional, which is the whole claim')
const a = scaleLabel(kirkwood, 112)
const b = scaleLabel(kirkwood, 224)
ok(b.calories === a.calories * 2, 'double the grams, double the calories', `${a.calories} -> ${b.calories}`)
ok(b.protein === a.protein * 2, 'and double the protein')
/* A zero macro must stay zero, not drift. */
ok(scaleLabel(kirkwood, 999).carbs === 0, 'a zero stays zero at any amount')

console.log('\nOnly a scanned barcode becomes a basis')
const page = read('app/studio/nutrition/page.tsx')
const barcodeAt = page.indexOf("'/api/lookup-barcode'")
const setAt = page.indexOf('setLabelBasis(\n')
ok(barcodeAt > 0 && setAt > barcodeAt, 'the basis is set inside the barcode handler')
/* Pin it: the nearest fetch BEFORE the assignment must be the barcode one, or
   it has drifted into the photo handler, which carries an identical block. */
const fetchesBefore = [...page.matchAll(/'\/api\/[a-z-]+'/g)].filter((m) => (m.index ?? 0) < setAt)
ok(fetchesBefore[fetchesBefore.length - 1]?.[0] === "'/api/lookup-barcode'",
  'and not in the photo handler, which looks identical',
  String(fetchesBefore[fetchesBefore.length - 1]?.[0]))
ok(/perServing: scannedGrams/.test(page), 'the gram weight comes off the scanned component')
ok(/Number\.isFinite\(scannedGrams\) && scannedGrams > 0/.test(page),
  'and a missing weight leaves the basis null rather than zero')
/* A typed lookup must clear it, or an estimate becomes multipliable. */
const typedAt = page.indexOf('        if (macroFieldsTouchedRef.current) return')
ok(typedAt > 0 && /setLabelBasis\(null\)/.test(page.slice(typedAt, typedAt + 400)),
  'a typed lookup clears the basis', 'an estimate must never be multiplied')
ok(/setLabelBasis\(null\)/.test(page.slice(page.indexOf('const resetAddState'), page.indexOf('const resetAddState') + 900)),
  'and starting a new food clears it too')

console.log('\nThe screen multiplies instead of re-asking')
const applyAt = page.indexOf('const applyServing = (amount: number, unit: UnitKey) =>')
ok(applyAt > 0, 'applyServing takes the amount and the unit, not a built string')
const applyBody = page.slice(applyAt, applyAt + 1600)
ok(/const scaled = macrosForAmount\(amount, unit, labelBasis\)/.test(applyBody),
  'it asks the label first')
ok(/if \(scaled\) \{/.test(applyBody), 'and uses the answer when there is one')
/* THE RETURN IS THE FIX. Without it the lookup still runs and still wins. */
const scaledBlock = applyBody.slice(applyBody.indexOf('if (scaled) {'))
ok(/\n      return\n/.test(scaledBlock.slice(0, scaledBlock.indexOf('}\n\n'))),
  'and then RETURNS, so no lookup overwrites it')
ok(/lookupAbortRef\.current\?\.abort\(\)/.test(scaledBlock.slice(0, 900)),
  'a lookup already in flight is cancelled', 'it would otherwise land afterwards and win')
ok(/runTypedLookup\(/.test(applyBody), 'the fallback for unknowable units is still there')
/* And the call sites must actually pass what the new signature needs. */
ok(!/applyServing\(formatServing\(/.test(page),
  'no call site still passes a formatted string', 'that would scale nothing')
ok((page.match(/applyServing\(/g) ?? []).length === 3,
  'all three controls call it', String((page.match(/applyServing\(/g) ?? []).length))

console.log('\nThe controls say what the macros are for')
/*
 * The scan left them reading "1 g" beside per-serving macros, so typing 16
 * meant 16 GRAMS -- 23 calories of a 640 calorie packet.
 *
 * And the label TEXT cannot be trusted to supply the unit: parseServing
 * returns null for "112g" / "110g" / "36g", the commonest shape there is, and
 * reads "1 bagel (95 g)" as one GRAM because it finds the g in the bracket.
 * These assertions are here so a later "simplification" back to reading the
 * text cannot pass.
 */
for (const bare of ['112g', '110g', '36g']) {
  ok(parseServing(bare) === null, `parseServing still cannot read "${bare}"`,
    'so the gram weight, not the text, must set the controls')
}
ok(parseServing('1 bagel (95 g)')?.unit === 'g',
  'and still reads "1 bagel (95 g)" as grams', 'which is why a g result is discarded')
ok(parseServing('4 oz (112g)')?.unit === 'oz',
  'while a real unit does come through', 'so "4 oz" shows as 4 oz, not 112 g')
const scanAt = page.indexOf("'/api/lookup-barcode'")
/* 4000, measured: the control block sits 3021 characters past the fetch.
   The barcode handler is the LATER of the two, so a forward window cannot
   stray into the photo one. */
const ctrlBlock = page.slice(scanAt, scanAt + 4000)
ok(/if \(scannedServing && scannedServing\.unit !== 'g'\) \{/.test(ctrlBlock),
  'the screen discards a grams reading from the text',
  'pinned to the start of the if, so a false && prefix cannot satisfy it')
ok(/setServingAmount\(String\(scannedGrams\)\)/.test(ctrlBlock),
  'and falls back to the gram weight the macros are for')
ok(/if \(!unitTouchedRef\.current\)/.test(ctrlBlock),
  'without overriding a unit the client chose')

// --- A label that states a volume -------------------------------------
console.log('\n  -- a drink states millilitres, not grams --')

// A 12 fl oz can, 140 calories a serving. 355 is MILLILITRES.
const drink: LabelBasis = {
  calories: 140, protein: 0, carbs: 38, fats: 0,
  perServing: 355, basisUnit: 'ml',
}
ok(basisUnitOf(drink) === 'ml', 'the basis knows it is a volume', basisUnitOf(drink))
ok(basisUnitOf(kirkwood) === 'g', 'and a packet knows it is a weight', basisUnitOf(kirkwood))

// THE MEASURED CASE. 20 fl oz of a 12 fl oz serving is 1.667 servings, which
// is 233 calories. Reading the oz as WEIGHT gave 567 g / 355 = 1.597 servings
// and 224 calories -- 4% low, and wrong in kind rather than in degree.
ok(amountInBasisUnits(20, 'oz', drink) === 20 * FL_OZ_IN_ML,
  'on a drink, 20 oz is 20 FLUID ounces', String(amountInBasisUnits(20, 'oz', drink)))
ok(macrosForAmount(20, 'oz', drink)?.calories === 233,
  'so a 20 oz bottle reads 233 calories, not 224',
  String(macrosForAmount(20, 'oz', drink)?.calories))
ok(amountInBasisUnits(20, 'oz', drink) !== 20 * OZ_IN_G,
  'and emphatically not 567 grams of liquid')

ok(amountInBasisUnits(1, 'ml', drink) === 1, 'a millilitre is a millilitre')
ok(amountInBasisUnits(1, 'cup', drink) === CUP_IN_ML, 'a cup of a drink is 240 ml')
ok(amountInBasisUnits(1, 'fl oz', drink) === FL_OZ_IN_ML, '"fl oz" is read directly too')
ok(macrosForAmount(1, 'serving', drink)?.calories === 140, 'one serving is still one serving')
ok(macrosForAmount(2, 'serving', drink)?.calories === 280, 'and two is two')

// The two kinds never cross. This is the whole rule.
ok(amountInBasisUnits(355, 'g', drink) === null,
  'grams are REFUSED against a volume basis -- nothing says what it weighs',
  String(amountInBasisUnits(355, 'g', drink)))
ok(amountInBasisUnits(1, 'ml', kirkwood) === null,
  'and millilitres are refused against a weight basis',
  String(amountInBasisUnits(1, 'ml', kirkwood)))
ok(amountInBasisUnits(1, 'cup', kirkwood) === null, 'as is a cup of a weighed packet')

ok(!usableBasis({ ...drink, basisUnit: 'oz' as unknown as 'ml' }),
  'a basis unit that is neither g nor ml is unusable')

ok(!(VOLUME_UNIT_KEYS as readonly string[]).includes('g'),
  'the volume unit list does not offer grams')
ok((VOLUME_UNIT_KEYS as readonly string[]).includes('ml') &&
  (VOLUME_UNIT_KEYS as readonly string[]).includes('serving'),
  'but it does offer millilitres and servings')

ok(/const volumeBasis = labelBasis\?\.basisUnit === 'ml'/.test(page),
  'the screen reads the basis unit off the scan')
ok(/basisUnit: data\.servingUnit === 'ml' \? 'ml' : 'g'/.test(page),
  "and sets it from the lookup's own answer")
ok(/volumeBasis && u === 'oz' \? 'fluid ounces \(fl oz\)'/.test(page),
  'and relabels oz as fluid ounces, so the client reads what the maths does')

console.log(failed === 0 ? `\nAll ${passed} checks passed.` : `\n${failed} CHECKS FAILED (${passed} passed).`)
process.exit(failed === 0 ? 0 : 1)
