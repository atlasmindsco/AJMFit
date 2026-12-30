/**
 * An adaptive expenditure figure is not produced, and cannot be switched on by
 * accident.
 *
 * Phase 7 of the nutrition brief asks for adaptive expenditure. The concept is
 * sound and the data cannot support it: measured 29 Dec 2026, there are 7
 * weigh-ins across 18 clients and ZERO clients clear the gates. So the module
 * ships refusing everybody, and these checks exist to keep it that way until
 * somebody does the work the brief requires -- "Do not claim the adaptive model
 * is validated until it has undergone appropriate testing", and "Use feature
 * flags for experimental algorithms."
 *
 * The thresholds are restated here as literals. A check that imports a
 * constant and compares it to itself cannot fail.
 */
import { readFileSync } from 'node:fs'
import {
  compareToEquation,
  dataRefusal,
  buildComparison,
  ADAPTIVE_EXPENDITURE_ENABLED,
  MIN_LOGGED_DAYS,
  MIN_WEIGH_INS,
  MIN_SPAN_DAYS,
  MIN_LOGGED_SHARE,
  RANGE_SHARE,
  type AdaptiveInputs,
} from '../lib/adaptive-expenditure.ts'
import { CALORIES_PER_POUND } from '../lib/nutrition-goals.ts'
import { FINDINGS, ALIGNMENT } from '../lib/research.ts'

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

const blankComments = (src: string) =>
  src
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
    .replace(/^[ \t]*\/\/.*$/gm, (m) => ' '.repeat(m.length))
const read = (p: string) => blankComments(readFileSync(p, 'utf8').replace(/\r\n/g, '\n'))

/** A set of inputs that clears every gate, for testing what happens past them. */
const ample = (overrides: Partial<AdaptiveInputs> = {}): AdaptiveInputs => {
  const days = Array.from({ length: 30 }, (_, k) => ({
    date: `2026-11-${String(k + 1).padStart(2, '0')}`,
    calories: 2000,
  }))
  return {
    substantialDays: days,
    weighIns: [
      { date: '2026-11-01', weightLb: 200 },
      { date: '2026-11-15', weightLb: 199 },
      { date: '2026-11-30', weightLb: 198 },
    ],
    equationMaintenance: 2200,
    ...overrides,
  }
}

console.log('\nadaptive expenditure: off, and refusing\n')

// --- 1. The flag ----------------------------------------------------------
console.log('  -- the flag the brief asks for --')

ok(ADAPTIVE_EXPENDITURE_ENABLED === false,
  'ADAPTIVE_EXPENDITURE_ENABLED is false')

/*
 * AND IT REFUSES EVEN WITH PERFECT DATA. This is the check that matters: an
 * off switch that only works when the data is thin is not an off switch.
 */
const withEverything = compareToEquation(ample())
ok(withEverything.ok === false, 'a client with 30 logged days and 3 weigh-ins is still refused')
ok(withEverything.ok === false && withEverything.refusal === 'disabled',
  'and the reason given is the flag, not the data',
  withEverything.ok === false ? withEverything.refusal : 'produced a result')
ok(withEverything.ok === false && /not been tested/.test(withEverything.detail),
  'and it says the method is untested')
ok(withEverything.ok === false && /dietitian/.test(withEverything.detail),
  'and that no dietitian has reviewed it')

/*
 * THE FLAG IS CHECKED FIRST IN THE SOURCE, not merely present. A flag tested
 * after the data gates would let a well-logged client through.
 */
/*
 * ORDER INSIDE THE ENTRY POINT, not order in the file.
 *
 * This first compared positions across the whole source, which broke the
 * moment the gates were extracted into dataRefusal above compareToEquation --
 * failing on code that was correct, because the gates are now DEFINED earlier
 * and still CALLED later. The property that matters is that compareToEquation
 * returns on the flag before it consults the data at all.
 */
const src = read('lib/adaptive-expenditure.ts')
const entryAt = src.indexOf('export function compareToEquation')
const entryBody = src.slice(entryAt)
ok(entryAt > 0, 'the entry point is in the source')
const flagAt = entryBody.indexOf('if (!ADAPTIVE_EXPENDITURE_ENABLED)')
const gateCallAt = entryBody.indexOf('dataRefusal(i)')
ok(flagAt > 0, 'the flag is checked inside the entry point')
ok(gateCallAt > 0, 'and the data gates are consulted there too')
ok(flagAt < gateCallAt, 'with the flag checked BEFORE the data is consulted',
  `flag at ${flagAt}, gates at ${gateCallAt}`)
/* dataRefusal must not look at the flag itself: a gate function that silently
   depends on it would make the ordering above meaningless. */
const gateFn = src.slice(src.indexOf('export function dataRefusal'), entryAt)
ok(gateFn.length > 200, 'the gate function is located', `${gateFn.length} chars`)
ok(!/ADAPTIVE_EXPENDITURE_ENABLED/.test(gateFn),
  'and judges the data alone, without reading the flag')

// --- 2. Nothing consumes it ----------------------------------------------
console.log('\n  -- it is wired to nothing --')

/*
 * The brief: "Do not deploy unvalidated adaptive recommendations to all
 * users." The strongest form of that is no consumer at all.
 */
const consumers: string[] = []
for (const f of [
  'lib/nutrition-goals.ts',
  'lib/nutrition-adjustment.ts',
  'lib/nutrition-evaluate.ts',
  'lib/nutrition.ts',
  'lib/weekly-report.ts',
  'lib/game-plan.ts',
  'lib/assistant-progression.ts',
  'app/studio/nutrition/page.tsx',
  'app/studio/page.tsx',
]) {
  if (/adaptive-expenditure/.test(read(f))) consumers.push(f)
}
ok(consumers.length === 0,
  'no screen and no engine imports it', consumers.join(', ') || 'none')

/* And it cannot write a target even if something did import it. */
ok(!/daily_cal_target|custom_cal_target|\.update\(|\.insert\(/.test(src),
  'the module writes nothing to the database')
ok(!/export function (apply|set|save|write)/.test(src),
  'and exports nothing that sounds like it applies a change')

// --- 3. The gates, when the flag is lifted --------------------------------
console.log('\n  -- the gates behind the flag --')

/*
 * Reached by calling the gate logic through a copy of the module with the flag
 * on. Done by re-reading the source rather than by exporting a test hook: a
 * hook that bypasses the flag is the thing this file is supposed to prevent.
 */
/*
 * THE GATES ARE TESTED THROUGH dataRefusal, not through a hook that bypasses
 * the flag. An earlier version of this file tried to load a flag-flipped copy
 * of the module at runtime and then wrote `ok(true, ...)` as a fallback -- an
 * assertion that cannot fail, which is not a check at all. Deleted.
 */
ok(dataRefusal(ample()) === null, 'ample data clears every gate')

const shortLog = dataRefusal(ample({ substantialDays: ample().substantialDays.slice(0, 13) }))
ok(shortLog?.refusal === 'not_enough_logged_days',
  'thirteen logged days is refused', shortLog?.refusal ?? 'allowed')
ok(/13 fully logged days/.test(shortLog?.detail ?? ''), 'and the count is named')
ok(dataRefusal(ample({ substantialDays: ample().substantialDays.slice(0, 14) }))?.refusal
    !== 'not_enough_logged_days',
  'while fourteen clears that gate')

const twoWeighs = dataRefusal(ample({ weighIns: ample().weighIns.slice(0, 2) }))
ok(twoWeighs?.refusal === 'not_enough_weigh_ins',
  'two weigh-ins is refused', twoWeighs?.refusal ?? 'allowed')
ok(/bad morning/.test(twoWeighs?.detail ?? ''), 'and says why two is not a trend')

const shortSpan = dataRefusal(
  ample({
    weighIns: [
      { date: '2026-11-01', weightLb: 200 },
      { date: '2026-11-10', weightLb: 199 },
      { date: '2026-11-20', weightLb: 198 },
    ],
  })
)
ok(shortSpan?.refusal === 'window_too_short',
  'nineteen days between first and last weigh-in is refused', shortSpan?.refusal ?? 'allowed')
ok(/19 days/.test(shortSpan?.detail ?? ''), 'and the span is named', shortSpan?.detail?.slice(0, 36))

/* Enough days, enough weigh-ins, long enough window -- but scattered. */
const sparse = dataRefusal(
  ample({
    substantialDays: Array.from({ length: 14 }, (_, k) => ({
      date: `2026-09-${String(k + 1).padStart(2, '0')}`,
      calories: 2000,
    })),
    weighIns: [
      { date: '2026-09-01', weightLb: 200 },
      { date: '2026-10-15', weightLb: 199 },
      { date: '2026-11-30', weightLb: 198 },
    ],
  })
)
ok(sparse?.refusal === 'logging_too_sparse',
  'fourteen logged days spread over three months is refused', sparse?.refusal ?? 'allowed')
ok(/of the window/.test(sparse?.detail ?? ''), 'naming the share of the window')
ok(/had calories in them too/.test(sparse?.detail ?? ''),
  'and that the unlogged days were not zero')

/*
 * THE SHARE GATE'S BOUNDARY, found by mutation testing. The sparse case above
 * is 14 days over three months -- nowhere near the threshold -- so it did not
 * notice when the divisor changed. This one sits exactly on the line.
 *
 * 21 logged days, weigh-ins spanning 1 November to 1 December. That span is 30
 * elapsed days and THIRTY-ONE calendar days on which food could have been
 * logged, both endpoints included. 21 of 31 is 67.7%, under the 70% required,
 * so it must be refused. Dividing by the elapsed 30 instead gives exactly
 * 70.0% and would let it through -- the one case where the two differ.
 */
const onTheLine = dataRefusal({
  substantialDays: Array.from({ length: 21 }, (_, k) => ({
    date: `2026-11-${String(k + 1).padStart(2, '0')}`,
    calories: 2000,
  })),
  weighIns: [
    { date: '2026-11-01', weightLb: 200 },
    { date: '2026-11-16', weightLb: 199 },
    { date: '2026-12-01', weightLb: 198 },
  ],
  equationMaintenance: 2200,
})
ok(onTheLine?.refusal === 'logging_too_sparse',
  '21 logged days across a 31-day window is refused at 67.7%',
  onTheLine?.refusal ?? 'allowed')
ok(/68% of the window/.test(onTheLine?.detail ?? ''),
  'and the share is reported from the calendar days, not the elapsed days',
  onTheLine?.detail ?? '')
/* One more logged day clears it: 22 of 31 is 71%. */
const justOver = dataRefusal({
  substantialDays: Array.from({ length: 22 }, (_, k) => ({
    date: `2026-11-${String(k + 1).padStart(2, '0')}`,
    calories: 2000,
  })),
  weighIns: [
    { date: '2026-11-01', weightLb: 200 },
    { date: '2026-11-16', weightLb: 199 },
    { date: '2026-12-01', weightLb: 198 },
  ],
  equationMaintenance: 2200,
})
ok(justOver === null, 'while 22 of 31 clears every gate', justOver?.refusal ?? 'cleared')

/*
 * AND THE GATES CANNOT LET ANYBODY THROUGH ON THEIR OWN. dataRefusal returning
 * null is not permission: compareToEquation still refuses on the flag, which
 * the first section proved with this very same ample() input.
 */
ok(dataRefusal(ample()) === null && compareToEquation(ample()).ok === false,
  'data that clears every gate is still refused by the entry point')

ok(MIN_LOGGED_DAYS === 14, 'fourteen fully logged days are required')
ok(MIN_WEIGH_INS === 3,
  'THREE weigh-ins, not two, because the brief forbids inferring expenditure from isolated weigh-ins')
ok(MIN_SPAN_DAYS === 28,
  'spanning 28 days, because weight takes about a year to come halfway to a new level')
ok(MIN_LOGGED_SHARE === 0.7, 'and 70% of the window must be logged')
ok(RANGE_SHARE === 0.16,
  'the range is +/-16%, taken from the standard deviation of the under-reporting in RES-026')

/* The weigh-in minimum must not be looser than the trend rule elsewhere. */
const weekly = read('lib/weekly-report.ts')
const trendMin = Number(weekly.match(/MIN_WEIGH_INS_FOR_TREND = (\d+)/)?.[1] ?? '0')
ok(trendMin === 3, 'the weekly report needs 3 weigh-ins for a trend', String(trendMin))
ok(MIN_WEIGH_INS >= trendMin,
  'and this module is no looser than that', `${MIN_WEIGH_INS} vs ${trendMin}`)

// --- 3b. The comparison arithmetic ---------------------------------------
console.log('\n  -- the arithmetic, which the flag makes unreachable --')

/*
 * THIS WHOLE SECTION EXISTS BECAUSE MUTATION TESTING FOUND NOTHING HERE.
 * While the maths lived inside compareToEquation the flag refused before it
 * ran, so three deliberate breakages passed unnoticed: comparing the equation
 * to the midpoint rather than the range, flipping the verdict direction, and
 * collapsing the range to one side. buildComparison was extracted so the
 * arithmetic can be exercised; the flag still guards the only entry point.
 */
const steady = (equationMaintenance: number) =>
  buildComparison({
    substantialDays: Array.from({ length: 30 }, (_, k) => ({
      date: `2026-11-${String(k + 1).padStart(2, '0')}`,
      calories: 2000,
    })),
    weighIns: [
      { date: '2026-11-01', weightLb: 200 },
      { date: '2026-11-15', weightLb: 200 },
      { date: '2026-11-30', weightLb: 200 },
    ],
    equationMaintenance,
  })

/* Weight did not move, so the implied maintenance is simply mean intake. */
const flat = steady(2000)
ok(flat.impliedMaintenance === 2000,
  'no weight change means implied maintenance equals mean intake',
  String(flat.impliedMaintenance))
ok(flat.poundsChanged === 0, 'and no pounds changed')
ok(flat.spanDays === 29, 'over a 29-day span', String(flat.spanDays))

/* Losing a pound a week at 2,000 a day implies burning about 2,500. */
const losing = buildComparison({
  substantialDays: Array.from({ length: 30 }, (_, k) => ({
    date: `2026-11-${String(k + 1).padStart(2, '0')}`,
    calories: 2000,
  })),
  weighIns: [
    { date: '2026-11-01', weightLb: 200 },
    { date: '2026-11-15', weightLb: 198 },
    { date: '2026-11-30', weightLb: 196 },
  ],
  equationMaintenance: 2200,
})
ok(losing.poundsChanged === -4, 'four pounds lost is recorded as negative four',
  String(losing.poundsChanged))
/*
 * PINNED TO THE DIGIT, not to a range. This assertion first read
 * "> 2400 && < 2500", which was satisfied by both 2467 and 2483 -- so it did
 * not notice when the divisor changed from the elapsed span to the span plus
 * one. Mutation testing found that; a loose bound on a derived figure is
 * barely a check at all.
 *
 * 2,000 intake, 4 lb lost over a 29-day elapsed span:
 *   2000 + (4 x 3500 / 29) = 2000 + 482.76 = 2482.76, rounded to 2483.
 */
ok(losing.impliedMaintenance === 2483,
  'four pounds over a 29-day span at 2,000 a day implies exactly 2,483',
  String(losing.impliedMaintenance))
ok(losing.spanDays === 29,
  'and the span is the elapsed days, not the calendar days in the window',
  String(losing.spanDays))

/* THE RANGE IS TWO-SIDED, and the verdict is judged against it. */
ok(flat.low < flat.impliedMaintenance, 'the low end is below the midpoint',
  `${flat.low} < ${flat.impliedMaintenance}`)
ok(flat.high > flat.impliedMaintenance, 'and the high end above it',
  `${flat.high} > ${flat.impliedMaintenance}`)
ok(flat.high - flat.impliedMaintenance === flat.impliedMaintenance - flat.low,
  'symmetrically', `${flat.low}..${flat.high}`)
ok(flat.low === 1680 && flat.high === 2320,
  'at +/-16% of 2,000', `${flat.low}..${flat.high}`)

/*
 * THE VERDICT USES THE RANGE, NOT THE MIDPOINT. An equation figure of 2,100
 * differs from the implied 2,000 but sits inside the range, so it agrees. A
 * midpoint comparison would call that a disagreement, which would make almost
 * every client "inconsistent" and the whole signal meaningless.
 */
ok(steady(2100).verdict === 'consistent',
  '2,100 against an implied 2,000 is consistent, because it is inside the range',
  steady(2100).verdict)
ok(steady(2000).verdict === 'consistent', 'and so is an exact match')
ok(steady(2320).verdict === 'consistent', 'right up to the top of the range')
ok(steady(2321).verdict === 'implies_lower',
  'one calorie past it, the data implies a lower burn', steady(2321).verdict)
ok(steady(1679).verdict === 'implies_higher',
  'and one calorie below the bottom, a higher one', steady(1679).verdict)

/* THE DIRECTION MUST NOT BE BACK TO FRONT. An equation figure ABOVE the range
   means the client's own data implies they burn LESS than estimated. */
ok(steady(3000).verdict === 'implies_lower',
  'a far higher equation figure means the data implies lower', steady(3000).verdict)
ok(steady(1000).verdict === 'implies_higher',
  'and a far lower one means it implies higher', steady(1000).verdict)
ok(/work out lower/.test(steady(3000).note), 'with wording that matches the verdict')
ok(/work out higher/.test(steady(1000).note), 'in both directions')

/* Every figure finite, including the derived ones. typeof NaN is 'number'. */
for (const [name, v] of Object.entries(losing)) {
  if (typeof v === 'number') ok(Number.isFinite(v), `${name} is a finite number`, String(v))
}

// --- 4. What it would say --------------------------------------------------
console.log('\n  -- what it would say, if it ever spoke --')

/*
 * THE DIRECTION OF THE ERROR IS THE POINT. Under-reported intake makes the
 * derived maintenance too LOW. So the branch for "your data implies you burn
 * less" must blame the logging, not the metabolism -- RES-026 measured
 * expenditure within 5% of predicted while food reports were out by 47%.
 */
ok(/implies_lower/.test(src), 'there is a branch for data implying a lower burn')
/*
 * THE SLICE HAS TO BE NON-EMPTY, which is how this was found. It first ended
 * at "verdict === 'implies_higher'" -- a string that appears in the source
 * only as an assignment, never in the ternary -- so indexOf returned -1, the
 * slice came back empty, and three checks failed against correct code. An
 * empty slice could as easily have made a negative check pass for nothing.
 */
const lowerStart = src.indexOf("verdict === 'implies_lower'")
const lowerEnd = src.indexOf('return {', lowerStart)
const lowerBranch = src.slice(lowerStart, lowerEnd)
ok(lowerStart > 0 && lowerEnd > lowerStart, 'the lower-burn branch is located in the source',
  `${lowerEnd - lowerStart} chars`)
ok(lowerBranch.length > 200, 'and the slice is not empty', `${lowerBranch.length} chars`)
ok(/did not get logged/.test(lowerBranch),
  'and it names calories that were not logged')
ok(/rather than a slow metabolism/.test(lowerBranch),
  'explicitly rather than a slow metabolism')
ok(/out by about half/.test(lowerBranch),
  'citing what was measured when it was actually measured')
ok(!/your metabolism is slow|slower metabolism|metabolic damage|starvation mode/i.test(src),
  'and nothing in the module ever tells anyone their metabolism is slow')

/* Nor may it guarantee a rate, which the brief forbids outright. */
ok(!/you will lose|guaranteed|you will gain|expect to lose \d/i.test(src),
  'nothing guarantees a rate of loss or gain')

/* It must never present itself as a measurement. */
ok(/This is a check, not a measurement/.test(src),
  'the agreeing branch says it is a check and not a measurement')
ok(!/\bwe measured\b|\byour actual (burn|expenditure)\b|\bproven\b|\bvalidated\b/i.test(
    src.replace(/[A-Z_]{4,}/g, '')
  ),
  'and no wording claims measurement, proof or validation')

// --- 5. The constant is not retyped ---------------------------------------
console.log('\n  -- the shared constant, and the build --')

ok(CALORIES_PER_POUND === 3500, 'the conversion constant is 3,500')
ok(/import \{ CALORIES_PER_POUND \} from '@\/lib\/nutrition-goals'/.test(src),
  'imported from where it is defined')
const bare3500 = (src.match(/\b3500\b/g) ?? []).length
ok(bare3500 === 0, 'and written out by hand nowhere in this module', `${bare3500} occurrences`)

/*
 * A GREEN SUITE IS NOT A CLEAN BUILD -- learned in Phase 6, where a './x.ts'
 * import passed 172 verifiers and failed next build with TS5097.
 */
const tsExt = src.match(/^import .* from '\.[^']*\.ts'/gm) ?? []
ok(tsExt.length === 0, 'no sibling imported with a .ts extension', tsExt.join(' '))

// --- 6. The evidence is on the record -------------------------------------
console.log('\n  -- the evidence, cited rather than asserted --')

const ids = FINDINGS.map((f) => f.id)
ok(ids.includes('RES-026'), 'the under-reporting paper is recorded')
ok(ids.includes('RES-027'), 'and the weight-dynamics paper')
const l = FINDINGS.find((f) => f.id === 'RES-026')!
ok(l.citation.pmid === '1454084', 'with a real PMID for the first', l.citation.pmid ?? 'none')
ok(/47 \+\/- 16 percent/.test(l.outcome), 'quoting the measured under-reporting')
ok(/within 5 percent of the predicted values/.test(l.outcome),
  'and that their expenditure matched prediction, which is the whole point')
const h = FINDINGS.find((f) => f.id === 'RES-027')!
ok(h.citation.pmid === '21872751', 'a real PMID for the second', h.citation.pmid ?? 'none')
ok(/half times of about 1 year/.test(h.outcome), 'quoting the response half-time')

const entry = ALIGNMENT.find((a) => a.rule.includes('adaptive-expenditure'))
ok(entry !== undefined, 'the rule has an alignment entry')
ok(entry?.alignment === 'below_evidence',
  'marked below the evidence, because it refuses more than the science requires',
  entry?.alignment ?? 'none')
ok(entry?.findings.includes('RES-026') && entry?.findings.includes('RES-027'),
  'citing both findings')
ok(/ZERO clients clear the gates/.test(entry?.note ?? ''),
  'and recording that it refuses everybody today')

console.log(
  failed === 0 ? `\nAll ${passed} checks passed.\n` : `\n${failed} CHECKS FAILED (${passed} passed)\n`
)
process.exit(failed === 0 ? 0 : 1)
