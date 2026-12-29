/**
 * A scanned product's numbers are judged, not asserted.
 *
 * WHAT THIS EXISTS TO STOP COMING BACK. lib/food-recognition.ts returned
 * `confidence: 'high'` as a hardcoded literal on every barcode scan, and that
 * value is written to food_logs.confidence. The barcode path is the one
 * clients use most -- every one of the ten most-logged foods in the app is a
 * branded packaged product -- so the app's most confident claim sat on its
 * least checked data.
 *
 * The measurements behind every threshold are in lib/food-quality.ts. The
 * figures are restated as literals here on purpose: importing the module's own
 * constants and comparing them to themselves is an assertion that cannot fail.
 */
import { readFileSync } from 'node:fs'
import {
  judgeScan,
  caloriesGapPercent,
  missingMacros,
  RECONCILES_WITHIN_PERCENT,
  DISAGREES_FROM_PERCENT,
  type OffQualitySignals,
} from '../lib/food-quality.ts'
import { offQualitySignals } from '../lib/food-recognition.ts'
import {
  provenanceOf,
  provenanceLabel,
  provenanceShortLabel,
  isUsdaVerified,
} from '../lib/food-provenance.ts'

let failed = 0
let passed = 0
const ok = (cond: boolean, label: string, extra = '') => {
  if (cond) {
    passed++
    console.log(`  ✓ ${label}${extra ? `  (${extra})` : ''}`)
  } else {
    failed++
    console.log(`  ✖ ${label}${extra ? `  [${extra}]` : ''}`)
  }
}

/*
 * THE ORDER OF THESE RULES MATTERS, and getting it wrong cost two checks.
 *
 * A JSX-specific rule used to run first here, matching a brace, a comment,
 * then a closing brace. In a className template a comment sits inside a
 * ${ ... } expression, so that pattern started at the ${, found the
 * comment's end marker, then needed a closing brace -- and where the next
 * character was code instead, the lazy match ran ON to a later comment that
 * did end in a brace, blanking everything between. It ate the whole badge
 * region of the nutrition screen, and two assertions failed against source
 * that was no longer there to match.
 *
 * Blanking ordinary block comments first removes the body, so nothing is
 * left for a JSX rule to over-span and no such rule is needed. The stray
 * braces left behind match nothing anybody asserts on.
 */
const blankComments = (src: string) =>
  src
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
    .replace(/^[ \t]*\/\/.*$/gm, (m) => ' '.repeat(m.length))
const read = (p: string) => blankComments(readFileSync(p, 'utf8').replace(/\r\n/g, '\n'))

/** A record that reconciles and states everything. The baseline. */
const clean: OffQualitySignals = {
  humanChecked: false,
  nutritionComplete: true,
  statedCaloriesPer100: 400,
  proteinPer100: 20,
  carbsPer100: 50,
  fatsPer100: 13.3,
  qualityTags: [],
}

console.log('\nscanned food: judged, not asserted\n')

// --- 1. The literal is gone -----------------------------------------------
console.log('  -- the hardcoded claim is gone --')

const recognition = read('lib/food-recognition.ts')
ok(!/confidence: 'high',/.test(recognition),
  "no scan returns confidence: 'high' as a literal any more")
ok(/const judgment = judgeScan\(offQualitySignals\(product\)\)/.test(recognition),
  'the barcode path judges the record instead')
ok(/confidence: judgment\.confidence,/.test(recognition), 'and returns that judgment')
ok(/provenance: 'crowdsourced',/.test(recognition),
  "and records the scan's provenance as crowdsourced")
ok(/qualityNote: judgment\.note,/.test(recognition), 'and carries the caveat with it')

/*
 * The signals must come from OFF's real fields. A judgment fed hardcoded
 * optimism would pass every behavioural check below.
 */
ok(/humanChecked: states\.includes\('en:checked'\)/.test(recognition),
  'human-checked is read from the real state tag')
ok(/states\.includes\('en:nutrition-facts-to-be-completed'\)/.test(recognition),
  'and completeness from the real one too')
ok(/data_quality_errors_tags \?\? \[\]/.test(recognition), "OFF's own error tags are read")
ok(/data_quality_warnings_tags \?\? \[\]/.test(recognition), 'and its warning tags')

// --- 2. Missing is not zero ------------------------------------------------
console.log('\n  -- a missing figure is not a zero --')

ok(missingMacros(clean).length === 0, 'a complete record reports nothing missing')
ok(missingMacros({ ...clean, proteinPer100: null }).join() === 'protein',
  'an absent protein is reported as absent')
ok(missingMacros({ ...clean, proteinPer100: 0 }).length === 0,
  'and a stated zero is NOT reported as absent, which is the whole distinction')
const missingAll = missingMacros({ ...clean, proteinPer100: null, carbsPer100: null, fatsPer100: null })
ok(missingAll.length === 3, 'all three absent are all three reported', missingAll.join('+'))

/*
 * FOUND BY MUTATION TESTING, AND IT WAS A REAL GAP. Everything above tests
 * missingMacros on signals handed to it already shaped. Rewriting the
 * EXTRACTOR -- num(n.proteins_100g) to Number(n.proteins_100g ?? 0) -- defeats
 * the whole distinction one layer earlier and passed every check, because
 * nothing exercised offQualitySignals itself. The rule was guarded; the place
 * where a missing value actually becomes a null was not.
 *
 * These feed it the shape Open Food Facts really returns, absent key and all.
 */
const fromAbsent = offQualitySignals({
  nutriments: { 'energy-kcal_100g': 280, proteins_100g: 20, carbohydrates_100g: 50 },
} as Parameters<typeof offQualitySignals>[0])
ok(fromAbsent.fatsPer100 === null,
  'an absent key comes out of extraction as null, not 0',
  String(fromAbsent.fatsPer100))
ok(fromAbsent.proteinPer100 === 20, 'while a stated figure comes through intact',
  String(fromAbsent.proteinPer100))

const fromZero = offQualitySignals({
  nutriments: { 'energy-kcal_100g': 280, proteins_100g: 20, carbohydrates_100g: 50, fat_100g: 0 },
} as Parameters<typeof offQualitySignals>[0])
ok(fromZero.fatsPer100 === 0, 'and a stated zero comes out as 0, not null',
  String(fromZero.fatsPer100))
/* The two must not collapse into each other, in either direction. */
ok(fromAbsent.fatsPer100 !== fromZero.fatsPer100,
  'so absent and zero survive extraction as different things')
ok(missingMacros(fromAbsent).join() === 'fat' && missingMacros(fromZero).length === 0,
  'and the rule downstream reads them differently, end to end')

/*
 * EACH MACRO SEPARATELY, because the first version of this block only ever
 * left out the FAT. Mutating the protein extraction to Number(... ?? 0) kept
 * passing: protein was present in every case, so turning its absence into a
 * zero was never exercised. One guarded field is not three guarded fields.
 */
const MACRO_KEYS = [
  ['proteins_100g', 'proteinPer100', 'protein'],
  ['carbohydrates_100g', 'carbsPer100', 'carbs'],
  ['fat_100g', 'fatsPer100', 'fat'],
] as const
for (const [offKey, signalKey, label] of MACRO_KEYS) {
  const full: Record<string, number> = {
    'energy-kcal_100g': 280,
    proteins_100g: 20,
    carbohydrates_100g: 50,
    fat_100g: 0,
  }
  const without = { ...full }
  delete without[offKey]
  const absent = offQualitySignals({ nutriments: without } as Parameters<typeof offQualitySignals>[0])
  const present = offQualitySignals({ nutriments: { ...full, [offKey]: 7 } } as Parameters<typeof offQualitySignals>[0])
  const zero = offQualitySignals({ nutriments: { ...full, [offKey]: 0 } } as Parameters<typeof offQualitySignals>[0])
  ok(absent[signalKey] === null, `an absent ${label} extracts as null`, String(absent[signalKey]))
  ok(present[signalKey] === 7, `a stated ${label} extracts intact`, String(present[signalKey]))
  ok(zero[signalKey] === 0, `and a ${label} of zero stays zero`, String(zero[signalKey]))
  ok(missingMacros(absent).includes(label), `so ${label} is reported missing end to end`)
  ok(!missingMacros(zero).includes(label), `and a zero ${label} is never reported missing`)
}

/* The calorie figure takes the same treatment. */
const noCals = offQualitySignals({
  nutriments: { proteins_100g: 20 },
} as Parameters<typeof offQualitySignals>[0])
ok(noCals.statedCaloriesPer100 === null, 'an absent calorie figure is null too')
ok(offQualitySignals({ nutriments: { 'energy-kcal_100g': 0 } } as Parameters<typeof offQualitySignals>[0])
  .statedCaloriesPer100 === 0, 'and a stated zero stays zero')

/*
 * MY FIRST VERSION OF THESE THREE WAS WRONG, and the verifier caught it.
 * They took the baseline record and set fats to null -- which removes 13.3 g,
 * so the stated 400 kcal no longer matches the 280 its remaining macros
 * imply, and R3 fired on the 30% gap before R4 could speak. The test was
 * measuring the gap rule, not the missing rule, and the "genuine zero" case
 * was broken the same way: zero fat gives the same 30% gap.
 *
 * So the record here states calories that reconcile WITHOUT the fat. Now the
 * only thing that differs between the three cases is absent-versus-zero,
 * which is the distinction under test.
 */
const fatless: OffQualitySignals = { ...clean, statedCaloriesPer100: 280, fatsPer100: null }
ok(caloriesGapPercent({ ...fatless, fatsPer100: 0 }) === 0,
  'the control record reconciles exactly, so the gap rule stays out of the way')
const missingJudgment = judgeScan(fatless)
ok(missingJudgment.confidence === 'medium', 'an absent macro is worth a caveat, not alarm',
  missingJudgment.confidence)
ok(/blank rather than zero/.test(missingJudgment.note ?? ''),
  'and the client is told exactly that, in those words')
ok(judgeScan({ ...fatless, fatsPer100: 0 }).note === null,
  'while a genuine zero says nothing at all')
ok(judgeScan({ ...fatless, fatsPer100: 0 }).confidence === 'high',
  'and reaches high, which the absent one must not')

// --- 3. The reconciliation -------------------------------------------------
console.log('\n  -- does the label agree with itself --')

ok(RECONCILES_WITHIN_PERCENT === 10, 'rounding band is 10%, as measured (median product 5.0%)')
ok(DISAGREES_FROM_PERCENT === 25, 'and a real disagreement starts at 25%')
ok(DISAGREES_FROM_PERCENT > RECONCILES_WITHIN_PERCENT,
  'with a gap between them, so a middling record is neither trusted nor condemned')

ok(caloriesGapPercent(clean) !== null && caloriesGapPercent(clean)! < 1,
  'a consistent label measures as consistent', `${caloriesGapPercent(clean)?.toFixed(2)}%`)
/*
 * A comparison that CANNOT be made is not a pass. Each of these returns null,
 * and null must never be read downstream as "fine".
 */
ok(caloriesGapPercent({ ...clean, statedCaloriesPer100: null }) === null,
  'no stated calories means no comparison, not a passing one')
ok(caloriesGapPercent({ ...clean, proteinPer100: null, carbsPer100: null, fatsPer100: null }) === null,
  'and no macros at all means the same')
ok(caloriesGapPercent({ ...clean, proteinPer100: 0, carbsPer100: 0, fatsPer100: 0 }) === null,
  'and so does a record whose macros are all zero')

// The real worst case measured on live data, which must come out as such.
const worst = judgeScan({ ...clean, statedCaloriesPer100: 100, proteinPer100: 20, carbsPer100: 20, fatsPer100: 10 })
ok(worst.confidence === 'low', 'a label 158%-style out is low confidence',
  `${worst.gapPercent?.toFixed(0)}%`)
ok(/do not agree/.test(worst.note ?? ''), 'and says so plainly')
ok(/\d+% apart/.test(worst.note ?? ''), 'with the figure, because the figure is the evidence')

// --- 4. The contradiction that measurement caught --------------------------
console.log('\n  -- the message matches the evidence --')

/*
 * THE BUG THIS PINS. R3 once fired on OFF's mismatch tag as well as on our own
 * arithmetic, and run against 100 real products it produced "the calories ...
 * do not agree -- they are 1% apart", and another at 3%. OFF counts fibre and
 * polyols in its own check, so its tag fires on records whose three headline
 * figures reconcile exactly. Quoting OUR percentage while citing THEIR verdict
 * is indefensible on a client's screen.
 */
const taggedButFine = judgeScan({
  ...clean,
  qualityTags: ['en:nutrition-energy-value-in-kcal-does-not-match-value-computed-from-other-nutrients'],
})
ok(taggedButFine.confidence === 'medium',
  "OFF's tag alone is a caveat, not a verdict, when our own sum reconciles")
ok(!/% apart/.test(taggedButFine.note ?? ''),
  'and it quotes NO percentage, because ours would contradict it',
  taggedButFine.note?.slice(0, 40))
ok(/Open Food Facts flags/.test(taggedButFine.note ?? ''),
  'it attributes the concern to whoever actually raised it')
ok(taggedButFine.flags.includes('off_mismatch_error'), 'and records the flag for counting')

/*
 * THE CONTROL FOR THE WHOLE RULE SET. No note may ever quote a percentage
 * below the rounding band. This is the invariant the live measurement
 * checked across 250 products, restated so it holds for any input.
 */
let contradictions = 0
for (const stated of [50, 100, 200, 400, 700]) {
  for (const p of [0, 5, 20, 40]) {
    for (const c of [0, 10, 50, 90]) {
      for (const f of [0, 3, 13, 30]) {
        for (const tags of [[], ['en:nutrition-energy-value-in-kcal-does-not-match-value-computed-from-other-nutrients']]) {
          const j = judgeScan({ ...clean, statedCaloriesPer100: stated, proteinPer100: p, carbsPer100: c, fatsPer100: f, qualityTags: tags })
          const m = j.note?.match(/they are (\d+)% apart/)
          if (m && Number(m[1]) < RECONCILES_WITHIN_PERCENT) contradictions++
        }
      }
    }
  }
}
ok(contradictions === 0, 'across 640 label shapes, no note contradicts its own figure',
  `${contradictions} contradictions`)

// --- 5. Incompleteness outranks everything ---------------------------------
console.log('\n  -- an unfinished record says so first --')

const incomplete = judgeScan({ ...clean, nutritionComplete: false })
ok(incomplete.confidence === 'low', 'unfinished nutrition facts are low confidence')
ok(/has finished filling in/.test(incomplete.note ?? ''), 'and said in plain words',
  incomplete.note?.slice(0, 34))
ok(incomplete.flags.includes('nutrition_incomplete'), 'with a flag')
// Even a human-checked, perfectly reconciling record is still unfinished.
ok(judgeScan({ ...clean, nutritionComplete: false, humanChecked: true }).confidence === 'low',
  'and nothing else overrides that, not even a human having looked')

const noCalories = judgeScan({ ...clean, statedCaloriesPer100: null })
ok(noCalories.confidence === 'low', 'no calorie figure at all is low confidence')
ok(/Type it from the packet/.test(noCalories.note ?? ''), 'and asks for the packet')

// --- 6. 'high' means consistent, never verified ----------------------------
console.log('\n  -- high is about consistency, not about trust --')

ok(judgeScan(clean).confidence === 'high', 'a self-consistent record reaches high')
ok(judgeScan(clean).note === null, 'and says nothing, because there is nothing to say')
/*
 * The point of the whole design: being consistent is not being verified. A
 * scan is 'crowdsourced' whatever its confidence, and crowdsourced is never
 * USDA-verified.
 */
ok(!isUsdaVerified('crowdsourced'), 'a crowdsourced record is never USDA-verified')
ok(!isUsdaVerified('manufacturer'), 'and neither is a manufacturer label')
ok(isUsdaVerified('usda_analysed') && isUsdaVerified('usda_reference'),
  "while USDA's own measured data still is")
ok(provenanceLabel('crowdsourced') === 'Entered by a volunteer, not checked by anyone',
  'and it is described to the client in those words')
ok(provenanceShortLabel('crowdsourced') === 'Community', 'with a short mark of its own')
ok(provenanceOf('Branded') === 'manufacturer',
  'a USDA branded record stays manufacturer, not crowdsourced')

// --- 7. The manufacturer's calories are never overwritten ------------------
console.log('\n  -- a label is never rewritten by arithmetic --')

/*
 * The brief: "Do not automatically overwrite manufacturer calories using a
 * simplified macro calculation." usdaCalories derives from macros when Energy
 * is absent, which is right for a Foundation record and forbidden for a
 * Branded one.
 */
ok(/if \(provenanceOf\(food\.dataType\) === 'manufacturer'\) return 0/.test(recognition),
  'the Atwater fallback refuses to answer for a manufacturer record')
const guardAt = recognition.indexOf("if (provenanceOf(food.dataType) === 'manufacturer') return 0")
const derivationAt = recognition.indexOf('extractMacro(food, USDA_NUTRIENTS.protein) * 4')
ok(guardAt > 0 && derivationAt > 0 && guardAt < derivationAt,
  'and the guard sits BEFORE the derivation, not after it',
  `${guardAt} < ${derivationAt}`)
ok(/if \(stated > 0\) return stated/.test(recognition),
  'a stated figure is always returned unchanged')
ok(/confidence: isUsdaVerified\(provenanceOf\(usda\.dataType\)\) \? 'high' : 'medium',/.test(recognition),
  "and the typed path's confidence follows provenance, not a literal")

// --- 8. The screen ---------------------------------------------------------
console.log('\n  -- what the screen does with it --')

const page = read('app/studio/nutrition/page.tsx')
ok(/const \[analysisQualityNote, setAnalysisQualityNote\]/.test(page),
  'the screen keeps the caveat')
ok((page.match(/setAnalysisQualityNote\(data\.qualityNote \?\? null\)/g) ?? []).length === 3,
  'set at all three analysis handlers, so a stale note cannot outlive its food',
  String((page.match(/setAnalysisQualityNote\(data\.qualityNote \?\? null\)/g) ?? []).length))
/*
 * THE RESET. In Phase 2 the provenance field was added to every handler and
 * left out of resetAddState, so a stale source could outlive its food. Same
 * mistake, same shape, pinned this time.
 */
const resetAt = page.indexOf('const resetAddState')
const resetEnd = page.indexOf('macroFieldsTouchedRef.current = false', resetAt)
ok(resetAt > 0 && resetEnd > resetAt &&
   page.slice(resetAt, resetEnd).includes('setAnalysisQualityNote(null)'),
  'and cleared inside resetAddState, not merely somewhere in the file')

ok(/\{analysisQualityNote && \(/.test(page), 'the caveat is rendered under a real guard')
ok(/\{analysisQualityNote\}/.test(page), 'and its text reaches the page')
// A sentence must be body size. verify-readable-mobile enforces this too, but
// a check here names the reason.
const noteBlock = page.slice(page.indexOf('{analysisQualityNote && ('), page.indexOf('{analysisError && ('))
ok(/text-body/.test(noteBlock), 'at text-body, because it is a sentence')
ok(!/text-2xs|text-xs\b|text-sm\b/.test(noteBlock), 'and not at a legacy size')

ok(/provenanceShortLabel\(analysisProvenance \?\? 'crowdsourced'\)/.test(page),
  'a scanned food is named by its provenance, not called the product label')
ok(!/\? 'Product label'/.test(page),
  "and the words \"Product label\" are gone from the Open Food Facts branch")
/*
 * Green is USDA's. Pinning the guard, not just the absence of a string:
 * a JSX branch can be present and switched off, which three were in Phase 2.
 */
ok(/analysisSource === 'usda'\n *\? 'bg-state-success/.test(page.replace(/\r/g, '')),
  'the green treatment is reserved for USDA data alone')

console.log(
  failed === 0 ? `\nAll ${passed} checks passed.\n` : `\n${failed} CHECKS FAILED (${passed} passed)\n`
)
process.exit(failed === 0 ? 0 : 1)
