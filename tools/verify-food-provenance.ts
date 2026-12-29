/**
 * A green tick must mean something.
 *
 * app/api/food-search/route.ts set `verified: true` on every result it
 * returned -- a literal, not a judgment -- and FoodSearchSheet drew a green
 * shield labelled "Verified nutrition data" wherever it saw that flag.
 *
 * Measured on 29 Dec 2026 against twelve real client queries, 300 results:
 * 123 Branded, 162 SR Legacy, 15 Foundation. USDA's own documentation calls
 * Branded data "received from a number of food industry data providers", who
 * "are therefore responsible for the data". So two in five results wore a
 * verification badge for a number nobody had verified -- and the ten foods
 * these clients log most are all branded products.
 *
 * The checks below guard both directions. A badge that appears on everything
 * is worthless; so is one that appears on nothing.
 */
import { readFileSync } from 'node:fs'
import {
  provenanceOf,
  isUsdaVerified,
  provenanceLabel,
  provenanceShortLabel,
  type FoodProvenance,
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
 * THE ORDER OF THESE THREE MATTERS, and getting it wrong cost two checks.
 *
 * The JSX rule used to run first, matching \{ ... /* ... *\/ ... \}. In a
 * className template a comment sits inside \${ ... }, so that pattern starts
 * at the \${, finds the comment's closing marker, then needs a closing brace
 * -- and when the next character is code instead, the lazy match runs ON to a
 * later comment that does end in a brace, blanking everything between. It ate
 * the whole badge region of the nutrition screen, and two assertions failed
 * against source that was no longer there.
 *
 * Blanking ordinary /* *\/ comments FIRST removes the comment body, so
 * nothing is left for the JSX rule to over-span. The stray braces it leaves
 * behind match nothing anybody asserts on.
 */
const blankComments = (src: string) =>
  src
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
    .replace(/^[ \t]*\/\/.*$/gm, (m) => ' '.repeat(m.length))
    .replace(/\{\s*\/\*[\s\S]*?\*\/\s*\}/g, (m) => m.replace(/[^\n]/g, ' '))
const read = (p: string) => blankComments(readFileSync(p, 'utf8').replace(/\r\n/g, '\n'))

console.log('\nfood provenance: who actually produced this number\n')

// --- 1. USDA's dataTypes, mapped ----------------------------------------
console.log('  -- the four datasets --')

// Exactly the strings USDA returns, as observed in live search responses.
ok(provenanceOf('Foundation') === 'usda_analysed', 'Foundation is USDA laboratory analysis')
ok(provenanceOf('SR Legacy') === 'usda_reference', 'SR Legacy is USDA reference data')
ok(provenanceOf('Survey (FNDDS)') === 'usda_derived', 'Survey is compiled from the other two')
ok(provenanceOf('Branded') === 'manufacturer', "Branded is the manufacturer's own label")

// Case and spacing vary between USDA's docs and its API.
ok(provenanceOf('branded') === 'manufacturer', 'and case does not matter')
ok(provenanceOf('  Branded  ') === 'manufacturer', 'nor does surrounding space')
ok(provenanceOf('Foundation Foods') === 'usda_analysed', "nor does USDA's longer name for Foundation")

/*
 * THE DEFAULT MUST BE DISTRUST. USDA adds data types -- Experimental Foods
 * exists now -- and a default that assumes the best is exactly how a false
 * badge gets back in.
 */
for (const unknown of ['Experimental', 'Experimental Foods', 'Market Acquisition', '', 'null']) {
  ok(provenanceOf(unknown) === 'unknown', `"${unknown || '(empty)'}" is unknown, not trusted`)
}
ok(provenanceOf(null) === 'unknown', 'and so is null')
ok(provenanceOf(undefined) === 'unknown', 'and undefined')

// --- 2. Who earns the tick ----------------------------------------------
console.log('\n  -- who earns the tick --')

ok(isUsdaVerified('usda_analysed'), 'a laboratory analysis earns it')
ok(isUsdaVerified('usda_reference'), "and so does USDA's own reference data")
ok(!isUsdaVerified('manufacturer'), 'a manufacturer label does NOT')
ok(!isUsdaVerified('usda_derived'), 'nor does a figure compiled from other figures')
ok(!isUsdaVerified('unknown'), 'nor an unrecognised source')

/*
 * ANTI-VACUOUS, BOTH WAYS. A function returning false for everything would
 * pass the three refusals above, and one returning true for everything would
 * pass the two acceptances. Both must be impossible.
 */
const all: FoodProvenance[] = [
  'usda_analysed',
  'usda_reference',
  'usda_derived',
  'manufacturer',
  'unknown',
]
const yes = all.filter(isUsdaVerified)
ok(yes.length === 2, 'exactly two of the five earn it -- not none, not all',
  `${yes.length}: ${yes.join(', ')}`)

// --- 3. The words shown to the client -----------------------------------
console.log('\n  -- what the client is told --')

const labels = all.map(provenanceLabel)
ok(new Set(labels).size === all.length, 'every source gets its own wording',
  `${new Set(labels).size} distinct`)
ok(labels.every((l) => l.length > 0), 'and none of them is blank')

/*
 * THE WORD "VERIFIED" MUST NOT APPEAR ON AN UNVERIFIED SOURCE. This is the
 * original defect stated as an assertion: the shield said "Verified nutrition
 * data" over a manufacturer's claim.
 */
for (const p of all) {
  const text = `${provenanceLabel(p)} ${provenanceShortLabel(p)}`.toLowerCase()
  if (!isUsdaVerified(p)) {
    ok(!text.includes('verif'), `"${p}" is never described as verified`, provenanceLabel(p))
  }
}
ok(provenanceLabel('manufacturer').toLowerCase().includes('manufacturer'),
  'a label figure says plainly that it came from the manufacturer',
  provenanceLabel('manufacturer'))
ok(provenanceLabel('usda_reference').includes('2018'),
  'and SR Legacy says when it stopped being updated -- USDA will not update it again',
  provenanceLabel('usda_reference'))

// The short labels go in a cramped row, so they have to actually be short.
for (const p of all) {
  ok(provenanceShortLabel(p).length <= 10, `the short label for "${p}" fits a row`,
    `${provenanceShortLabel(p)} (${provenanceShortLabel(p).length})`)
}

// --- 4. The route ---------------------------------------------------------
console.log('\n  -- app/api/food-search/route.ts --')

const route = read('app/api/food-search/route.ts')
ok(!/verified: true/.test(route), 'NOTHING sets verified to a literal true any more')
ok(/verified: isUsdaVerified\(provenance\)/.test(route), 'it is a judgment about the record')
ok(/const provenance = provenanceOf\(food\.dataType\)/.test(route),
  'taken from the dataType USDA sent')
ok(/provenance,/.test(route), 'and the result carries it on to the client')

/*
 * The ml-as-g handling in this route is CORRECT and must stay. USDA computes
 * a Branded record's per-100 values from the label's per-serving values using
 * the serving number as given, so where that number is millilitres the
 * per-100 is per 100 ml and multiplying back returns the label. Measured
 * against labelNutrients on 31 products: mean absolute error 0.1%.
 *
 * This check exists because the code LOOKS like the label-basis bug fixed on
 * 28 Dec and a future reader may try to "fix" it into being wrong.
 */
ok(/\['g', 'grm', 'ml', 'mlt'\]\.includes\(unit\)/.test(route),
  'the millilitre serving is still taken as given, which measurement says is right')

// --- 5. The sheet ---------------------------------------------------------
console.log('\n  -- components/studio/FoodSearchSheet.tsx --')

const sheet = read('components/studio/FoodSearchSheet.tsx')
ok(!/aria-label="Verified nutrition data"/.test(sheet),
  'the shield no longer claims "Verified nutrition data" regardless of source')
ok(/VerifiedShield = \(\{ label \}: \{ label: string \}\)/.test(sheet),
  'it takes the wording from the record')
/*
 * PINNED TO THE PARAGRAPH, not to the call.
 *
 * Found by mutation testing: a bare test for provenanceLabel(selected.provenance)
 * survived deleting the paragraph entirely, because the same call also sits in
 * the shield's label prop two lines above. The substring was satisfied by the
 * wrong occurrence -- the same trap as pinning an import instead of a call.
 *
 * It must appear TWICE: once naming the shield, once as the text a client
 * actually reads. The icon alone cannot say "the manufacturer told us this".
 */
const detailCalls = (sheet.match(/provenanceLabel\(selected\.provenance\)/g) ?? []).length
ok(detailCalls === 2, 'the detail view names the source in words AND on the shield',
  `${detailCalls} occurrences, expected 2`)
const shieldAt = sheet.indexOf('<VerifiedShield label={provenanceLabel(selected.provenance)} />')
const paraAt = sheet.indexOf('{provenanceLabel(selected.provenance)}\n                  </p>')
ok(shieldAt !== -1, 'the shield is one of them')
ok(paraAt !== -1 && paraAt > shieldAt, 'and a paragraph under it is the other',
  `shield at ${shieldAt}, paragraph at ${paraAt}`)
/*
 * THE GUARD, not just the contents.
 *
 * Also found by mutation testing: replacing the condition with `false &&`
 * left every string in this file's other checks intact while the paragraph
 * stopped rendering entirely. Reading source can prove text EXISTS; it cannot
 * prove it renders, so the condition that decides has to be pinned too.
 *
 * The condition itself matters: an 'unknown' provenance -- a recently-logged
 * food -- must show nothing rather than "Source not recorded", which would be
 * noise on a row the client already recognises.
 */
ok(sheet.includes("{selected.provenance !== 'unknown' && ("),
  'and it renders only when there is a source to name')
ok(/provenanceShortLabel\(hit\.provenance\)/.test(sheet),
  'and a manufacturer row is marked in the list')
// Its guard too, for the same reason: the branch can be switched off while
// every string inside it stays put.
ok(sheet.includes("hit.provenance === 'manufacturer' ?"),
  'on the branch that actually tests for a manufacturer row')
// A recent food has no dataType on it, so it must claim nothing.
ok(/provenance: 'unknown'/.test(sheet),
  'a recently-logged food claims no provenance, because none is recorded')

// --- 6. The typed-food path -----------------------------------------------
console.log('\n  -- the typed-food badge --')

const page = read('app/studio/nutrition/page.tsx')
ok(!/'USDA verified'/.test(page), 'the nutrition page no longer says "USDA verified"')
ok(!/'partially verified'/.test(page), 'nor "partially verified"')
ok(/provenanceShortLabel\(analysisProvenance\)/.test(page),
  'it names the dataset when it knows which one answered')
ok(/: 'USDA data'/.test(page), 'and falls back to something true when it does not')
/*
 * Stale provenance would otherwise outlive the food it described: every other
 * analysis field is cleared on reset and this one was missed when it was
 * added. Caught before commit, not after.
 */
ok(/setAnalysisProvenance\(null\)/.test(page), 'and it is cleared when the form resets')

const rec = read('lib/food-recognition.ts')
ok(/dataType\?: string/.test(rec), 'the USDA record keeps its dataType instead of discarding it')
ok(/provenance: provenanceOf\(usda\.dataType\)/.test(rec), 'and the single-ingredient path reports it')

console.log(
  failed === 0 ? `\nAll ${passed} checks passed.\n` : `\n${failed} CHECKS FAILED (${passed} passed)\n`
)
process.exit(failed === 0 ? 0 : 1)
