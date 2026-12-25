/**
 * The weekly weigh-in has a bound on it now.
 *
 * validateSetup has always refused a weight outside 60-700 at onboarding. The
 * WEEKLY check-in -- the one clients are asked to do every week, forever --
 * had `type="number"` with no min or max and a bare `Number()` on submit,
 * straight into body_metrics. Its placeholder is "185".
 *
 * The engine turned out to be well defended, and that is worth recording
 * rather than assuming. Running typos through decideAdjustment on 24 Dec
 * 2026: 1850 lb returns `gaining_in_deficit`, 18.5 lb returns `rapid_loss`,
 * and both ESCALATE and change no calories. MAX_STEP caps any one move at 10%
 * and calorieFloorFor sets a hard floor. A typo cannot move a client's diet.
 *
 * It can still waste the alarm. `gaining_in_deficit` tells Anthony somebody is
 * putting on weight while eating in a deficit -- a signal he may act on
 * medically. Spending it on a slipped digit teaches him to discount it, which
 * is how a real one gets missed.
 *
 * These checks RUN the rules. A bound that is grepped for and never exercised
 * is how you ship one that rejects a real client's weight.
 */
import { readFileSync } from 'fs'
import {
  implausibleWeight,
  surprisingWeightChange,
  MIN_CREDIBLE_WEIGHT,
  MAX_CREDIBLE_WEIGHT,
} from '../lib/weight-plausibility.ts'

let failed = 0
const ok = (cond: boolean, label: string, extra = '') => {
  if (!cond) failed++
  console.log(`  ${cond ? 'ok  ' : 'FAIL'}  ${label}${extra ? '   ' + extra : ''}`)
}
const read = (f: string) => readFileSync(f, 'utf8').replace(/\r\n/g, '\n')
const codeOnly = (s: string) =>
  s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1')

console.log('\nA weigh-in that cannot be right is refused\n')

/* Every weight in production on 24 Dec 2026. All must pass, or the guard is
   rejecting real clients rather than typos. */
const REAL_WEIGHTS = [154, 155, 165, 226, 155, 154, 158, 175, 185, 185, 260]
ok(
  REAL_WEIGHTS.every((w) => implausibleWeight(w) === null),
  'every weight on file is accepted',
  `${REAL_WEIGHTS.length} checked`,
)
ok(REAL_WEIGHTS.length > 5, '  (and there are real weights to check)')

// --- the hard bound -------------------------------------------------------
ok(implausibleWeight(185) === null, '185 lb is fine')
ok(implausibleWeight(1850) !== null, 'the slipped digit 1850 is refused')
ok(implausibleWeight(18.5) !== null, 'the decimal slip 18.5 is refused')
ok(implausibleWeight(MIN_CREDIBLE_WEIGHT) === null, 'the lower bound itself is allowed', `${MIN_CREDIBLE_WEIGHT}`)
ok(implausibleWeight(MAX_CREDIBLE_WEIGHT) === null, 'the upper bound itself is allowed', `${MAX_CREDIBLE_WEIGHT}`)
ok(implausibleWeight(MIN_CREDIBLE_WEIGHT - 0.1) !== null, 'just under is refused')
ok(implausibleWeight(MAX_CREDIBLE_WEIGHT + 0.1) !== null, 'just over is refused')
ok(implausibleWeight('abc') !== null, 'and so is something that is not a number')
ok(implausibleWeight(NaN) !== null, 'NaN too')

// The bound must match the one onboarding already enforces. One rule, two doors.
const goals = read('lib/nutrition-goals.ts')
ok(
  new RegExp(`< ?${MIN_CREDIBLE_WEIGHT} \\|\\| \\w+ > ?${MAX_CREDIBLE_WEIGHT}`).test(goals),
  'the range is the same one validateSetup uses',
  `${MIN_CREDIBLE_WEIGHT}-${MAX_CREDIBLE_WEIGHT}`,
)

// --- the soft warning -----------------------------------------------------
ok(surprisingWeightChange(185, 184, 7) === null, 'an ordinary week is not questioned')
ok(surprisingWeightChange(186, 185, 7) === null, 'the biggest real jump on file (1 lb) is not questioned')
ok(surprisingWeightChange(225, 185, 7) !== null, 'but 40 lb in a week is')
ok(surprisingWeightChange(145, 185, 7) !== null, '  and so is 40 lb the other way')
ok(surprisingWeightChange(225, 185, 60) === null, 'the same 40 lb over two months is not')
ok(surprisingWeightChange(185, null, 7) === null, 'nothing to compare against means no warning')
ok(surprisingWeightChange(185, 0, 7) === null, '  and neither does a zero previous weight')
ok(surprisingWeightChange(200, 185, 1) !== null, 'a 15 lb jump overnight is questioned')
ok(surprisingWeightChange(190, 185, 1) === null, '  but 5 lb of water is not')

// It must never be an error: a warning that blocks is a refusal in disguise.
const warn = surprisingWeightChange(225, 185, 7)
ok(typeof warn === 'string' && warn.length > 0, 'the warning is text the client can read')
ok(!/error|invalid|refus/i.test(warn ?? ''), '  and does not read like a rejection', JSON.stringify((warn ?? '').slice(0, 36)))

// --- wired into every door ------------------------------------------------
const bm = codeOnly(read('lib/body-metrics.ts'))
ok(/implausibleWeight\(/.test(bm), 'saveBodyMetric checks the weight it is given')
ok(/throw new Error\(why\)/.test(bm), '  and refuses rather than storing it')

const wi = codeOnly(read('lib/weigh-ins.ts'))
ok(/implausibleWeight\(/.test(wi), 'recordWeighIn checks it too')

const form = codeOnly(read('app/studio/check-in/page.tsx'))
ok(/implausibleWeight\(/.test(form), 'the check-in form checks before submitting')
ok(/surprisingWeightChange\(/.test(form), '  and shows the softer warning')
ok(/&& !weightProblem/.test(form), '  and will not submit an impossible weight')
ok(/min=\{60\}/.test(form) && /max=\{700\}/.test(form), '  and the input itself carries the range')

console.log(failed === 0 ? '\nAll checks passed.\n' : `\n${failed} CHECKS FAILED\n`)
process.exit(failed === 0 ? 0 : 1)
