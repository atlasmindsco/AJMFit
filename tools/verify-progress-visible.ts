/**
 * A client must be able to see that they are moving forward.
 *
 * ASKED 23 December 2026: "Are we making it really easy to see where they
 * progress and they're moving forward?" Measured answer at the time: no.
 * /studio/progress had 14 views by 6 people and had last been opened on 15
 * December — it sits behind the avatar menu, and lib/nav.ts already documents
 * what hiding a feature does (three of five behind the old More button had
 * never been opened by anybody, ever).
 *
 * The fix is NOT a fourth tab. Two things that already existed were simply
 * never shown:
 *
 * 1. `improvements` — which lifts beat last session — is computed during every
 *    workout and was then buried two taps deep under "Session details". The
 *    comment where it is built says it outright: "the most reinforcing thing
 *    the app can show ... it just never survived to the end of it." Meanwhile
 *    the no-record case, which is MOST sessions, showed a canned encouragement
 *    line. The improvement now takes that slot.
 *
 * 2. The week picker. Today's big button goes straight into TODAY's session,
 *    so a client who wanted a different day — because the bench was busy, the
 *    exact thing reported from the gym — had no signposted route. The week was
 *    through the My Plan card, which named the program and nothing else.
 *
 * WHAT MUST NOT DRIFT, and why each is pinned below: the improvement must not
 * become gold or be called a record (gold is the PR slot, and a smaller truer
 * thing dressed as a record devalues both); the encouragement line must
 * survive for sessions where genuinely nothing went up; and the improvement
 * must stay a real comparison — heavier, or the same weight for more reps —
 * never a rep or volume count, which go up whenever the program adds a set.
 */

import { readFileSync } from 'node:fs'
import { improvementHeadline, prHeadline } from '../lib/session-summary.ts'

let failed = 0
const ok = (cond: boolean, label: string, extra = '') => {
  console.log(`  ${cond ? '✓' : '✖'} ${label}${cond || !extra ? '' : `  — ${extra}`}`)
  if (!cond) failed++
}

const page = readFileSync('app/studio/programs/page.tsx', 'utf8')
const code = page.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\{\/\*[\s\S]*?\*\/\}/g, '').replace(/^\s*\/\/.*$/gm, '')
const home = readFileSync('app/studio/page.tsx', 'utf8')

console.log('\nA client can see they are moving forward\n')

/* The helper itself. */
ok(improvementHeadline([]) === null, 'nothing went up → no headline (the encouragement line survives)')
ok(improvementHeadline(['a']) === '1 lift up on last time', 'one improvement reads singular')
ok(improvementHeadline(['a', 'b', 'c']) === '3 lifts up on last time', 'three read plural')
ok(!/record|PR/i.test(improvementHeadline(['a']) ?? ''), 'an improvement is never called a record')
ok(prHeadline([]) === null, 'anti-vacuous: the PR helper still behaves, so the slots are distinct')

/* Wired into the screen, in the right order. */
ok(/improvementHeadline/.test(code), 'the finish screen uses it (anti-vacuous)')
const prAt = code.indexOf('prHeadline(summary.records)')
const impAt = code.indexOf('improvementHeadline(summary.improvements)')
const encAt = code.indexOf('encouragement(summary.dayName')
ok(prAt >= 0 && impAt > prAt, 'a record still outranks an improvement')
ok(encAt > impAt, 'the canned line is the LAST resort, not the first')
ok(encAt > 0, 'the encouragement line still exists for sessions where nothing went up')

/* Gold is the PR slot and must stay that way. */
const impBlock = code.slice(impAt, encAt)
ok(impBlock.length > 100, 'the improvement block was found to check', `${impBlock.length} chars`)
ok(!/brand-gold/.test(impBlock), 'the improvement is NOT gold')
ok(/setShowDetails\(true\)/.test(impBlock), 'it opens the detail sheet that lists which lifts')

/* The comparison itself must stay honest: weight, or reps AT THE SAME WEIGHT.
   A plain rep or volume count rises whenever the program adds a set. */
ok(
  /todayTop\.topWeight > prevSession\.topWeight/.test(code),
  'an improvement still means heavier than last time',
)
ok(
  /todayTop\.topWeight === prevSession\.topWeight && todayTop\.topReps > prevSession\.topReps/.test(code),
  'or the same weight for more reps — never reps alone',
)

/* The week picker is signposted from Today. */
ok(/My Plan/.test(home), 'the My Plan card still exists (anti-vacuous)')
ok(
  /start any session/.test(home),
  'Today says the week picker is through My Plan',
)

console.log(failed === 0 ? `\nAll 16 checks passed.\n` : `\n${failed} CHECKS FAILED\n`)
process.exit(failed === 0 ? 0 : 1)
