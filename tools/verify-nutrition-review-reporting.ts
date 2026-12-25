/**
 * "0 proposed" must not be able to mean "nobody was assessed".
 *
 * Four real runs -- 30 Nov, 7, 14 and 21 Dec 2026 -- each wrote
 * "8 reviewed, 0 proposed, 0 applied, 0 escalated" into cron_runs, and
 * nutrition_adjustments is empty. Read plainly, that line says the engine
 * looked at eight clients and found nothing worth changing: a roster of people
 * on track.
 *
 * Running the review against production on 24 Dec 2026 returned the verdict
 * `insufficient_data` for ALL NINE clients. There is not one client the engine
 * can assess. decideAdjustment needs two weigh-ins in each of two fortnight
 * windows -- four in a month -- and the entire body_metrics table holds six
 * rows, so the gate cannot open for anybody.
 *
 * "Assessed, nothing to change" and "could not assess" are opposite findings.
 * The summary gave them the same number, which is the same mistake as counting
 * unread messages as unanswered: taking the comfortable reading of a count
 * that actually meant no data.
 *
 * These checks RUN decideAdjustment to prove the verdict is real and fires on
 * the thin data production actually has.
 */
import { readFileSync } from 'fs'
import { decideAdjustment } from '../lib/nutrition-adjustment.ts'

let failed = 0
const ok = (cond: boolean, label: string, extra = '') => {
  if (!cond) failed++
  console.log(`  ${cond ? 'ok  ' : 'FAIL'}  ${label}${extra ? '   ' + extra : ''}`)
}
const read = (f: string) => readFileSync(f, 'utf8').replace(/\r\n/g, '\n')
const codeOnly = (s: string) =>
  s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1')

const base = {
  daysBetween: 14, weighInsInWindow: 2, priorWeighInsInWindow: 2,
  currentCalories: 2000, maintenanceCalories: 2400, bmr: 1700, sex: 'male' as const,
  goal: 'lose_fat' as const, currentWeight: 185, goalWeight: 170, targetRatePctPerWeek: -0.75,
  adherence: 4, hunger: 2, energy: 4, sleep: 4, trainingPerformance: 4, waistChangeIn: -0.25,
  daysSinceLastChange: 30, priorSlowPeriods: 0, priorStrainPeriods: 0, weeksInDeficit: 4,
  medicationFlag: false, coached: false,
  priorAvgWeight: 186, currentAvgWeight: 184.5,
}

console.log('\n"0 proposed" cannot mean "nobody was assessed"\n')

// --- the verdict is real, and fires on the data production actually has ----
const thin = decideAdjustment({ ...base, weighInsInWindow: 1 })
ok(thin.verdict === 'insufficient_data', 'one weigh-in in the window cannot be assessed', thin.verdict)
ok(thin.newCalories === null, '  and changes nothing')
const thinPrior = decideAdjustment({ ...base, priorWeighInsInWindow: 1 })
ok(thinPrior.verdict === 'insufficient_data', 'nor can one weigh-in in the earlier window', thinPrior.verdict)
const tooSoon = decideAdjustment({ ...base, daysBetween: 6 })
ok(tooSoon.verdict === 'insufficient_data', 'nor six days between averages', tooSoon.verdict)
/* Production, 24 Dec 2026: six weigh-ins across the whole table, so nobody
   clears two per window. This is the live case, not a hypothetical. */
const asProduction = decideAdjustment({ ...base, weighInsInWindow: 0, priorWeighInsInWindow: 0 })
ok(asProduction.verdict === 'insufficient_data', 'and no weigh-ins at all certainly cannot', asProduction.verdict)

// Anti-vacuous: the verdict must NOT be the answer to everything.
const healthy = decideAdjustment(base)
ok(healthy.verdict !== 'insufficient_data', 'a client with real weigh-ins IS assessed', healthy.verdict)
ok(healthy.newCalories !== null, '  and can have their target moved')

// --- the count exists and is kept apart from the outcomes -----------------
const run = read('lib/nutrition-review-run.ts')
const runCode = codeOnly(run)
for (const field of ['insufficientData', 'skipped', 'evaluable']) {
  ok(new RegExp(`${field}: number`).test(run), `the result carries ${field}`)
  ok(new RegExp(`\\b${field},`).test(runCode), `  and returns it`)
}
ok(/if \(r\.verdict === 'insufficient_data'\) insufficientData\+\+/.test(runCode),
  'an unassessable client is counted as unassessable')
ok(/else evaluable\+\+/.test(runCode), '  and everyone else as assessed')
ok(/skipped\+\+/.test(runCode), 'a skipped client is counted too')

/* Exactly one of the two counters moves per evaluated client. Two increment
   sites and an else between them is what makes the totals reconcile; counting
   the sites catches a second stray increment that a regex would not. */
ok((runCode.match(/insufficientData\+\+/g) ?? []).length === 1, 'counted in exactly one place')
ok((runCode.match(/evaluable\+\+/g) ?? []).length === 1, '  and so is the other side')

// The unassessable count must be taken BEFORE the outcome counters, or a
// client with no data falls through into "proposed"/"applied".
const atVerdict = runCode.indexOf("r.verdict === 'insufficient_data'")
const atOutcomes = runCode.indexOf('if (r.escalation) escalated++')
ok(atVerdict > 0 && atOutcomes > 0, 'both the verdict check and the outcome counters are present')
ok(atVerdict < atOutcomes, 'the verdict is checked before the outcome counters')

// --- what gets written down -----------------------------------------------
const digest = codeOnly(read('app/api/cron/digest/route.ts'))
ok(/review\.evaluable/.test(digest), 'the record says how many could be assessed')
ok(/review\.insufficientData/.test(digest), '  and how many could not')
ok(/need more weigh-ins/.test(digest), '  and says plainly what is missing')
ok(!/\$\{review\.clients\} reviewed/.test(digest),
  'the old wording that called them all "reviewed" is gone')

console.log(failed === 0 ? '\nAll checks passed.\n' : `\n${failed} CHECKS FAILED\n`)
process.exit(failed === 0 ? 0 : 1)
