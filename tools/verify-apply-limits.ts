/**
 * The front door has a bound on it now.
 *
 * /api/apply is unauthenticated on purpose -- it is how all seventeen current
 * clients arrived. But a Blueprint application creates a confirmed auth
 * account and emails a password to whatever address was typed in, and nothing
 * stopped that running in a loop: anyone could have made ajmfit.com send
 * "Welcome to AJM Fit, here is your password" to a thousand strangers, from
 * Anthony's own domain and at the cost of its sending reputation.
 *
 * Nobody did. 19 applications in eight months. These checks hold a bound in
 * place, they do not clean up after an incident.
 *
 * The checks below RUN the rule. A limit that is grepped for and never
 * exercised is how you ship one that blocks the first real applicant, which
 * would cost far more here than the flood it was meant to stop.
 */
import { readFileSync } from 'fs'
import {
  applyLimitVerdict,
  APPLY_MAX_PER_HOUR,
  APPLY_MAX_PER_PERSON_PER_DAY,
} from '../lib/apply-limits.ts'

let failed = 0
const ok = (cond: boolean, label: string, extra = '') => {
  if (!cond) failed++
  console.log(`  ${cond ? 'ok  ' : 'FAIL'}  ${label}${extra ? '   ' + extra : ''}`)
}

/* Measured against production on 24 Dec 2026. If the business grows into
   these, the limits move -- but then it is a decision, not a surprise. */
const BUSIEST_HOUR_EVER = 1
const BUSIEST_DAY_EVER = 3
const MOST_FROM_ONE_PERSON_IN_A_DAY = 1

console.log('\nThe application form cannot be used as a mailing list\n')

// --- a real applicant always gets through ---------------------------------
ok(applyLimitVerdict({ lastHour: 0, personLastDay: 0 }).ok, 'the first applicant of the day gets in')
ok(
  applyLimitVerdict({ lastHour: BUSIEST_HOUR_EVER, personLastDay: MOST_FROM_ONE_PERSON_IN_A_DAY }).ok,
  'the busiest hour this form has ever had still gets in',
  `${BUSIEST_HOUR_EVER}/hr`,
)
ok(applyLimitVerdict({ lastHour: BUSIEST_DAY_EVER, personLastDay: 1 }).ok,
  'so does a whole record day arriving inside one hour')
ok(applyLimitVerdict({ lastHour: 2, personLastDay: 2 }).ok,
  'and somebody fixing a typo on their second try')

// --- fail open ------------------------------------------------------------
ok(applyLimitVerdict(null).ok, 'a failed count lets the application IN, never out')

// --- the limits actually bite --------------------------------------------
const flood = applyLimitVerdict({ lastHour: APPLY_MAX_PER_HOUR, personLastDay: 0 })
ok(!flood.ok, 'a flood of fresh addresses is stopped')
ok(typeof flood.message === 'string' && flood.message.length > 0, '  and the person is told something')
const repeat = applyLimitVerdict({ lastHour: 0, personLastDay: APPLY_MAX_PER_PERSON_PER_DAY })
ok(!repeat.ok, 'one address submitting over and over is stopped')
ok(repeat.message !== flood.message, '  and told something different from a flood')
ok(applyLimitVerdict({ lastHour: APPLY_MAX_PER_HOUR - 1, personLastDay: 0 }).ok,
  'the limit is a ceiling, not an off-by-one')

// --- the message must not teach the limits --------------------------------
for (const m of [flood.message ?? '', repeat.message ?? '']) {
  ok(!/\d/.test(m), 'the refusal names no numbers', JSON.stringify(m.slice(0, 40)))
}

// --- the limits must stay far above reality -------------------------------
ok(APPLY_MAX_PER_HOUR >= BUSIEST_HOUR_EVER * 10,
  'the hourly limit stays an order of magnitude above the busiest real hour',
  `${APPLY_MAX_PER_HOUR} vs ${BUSIEST_HOUR_EVER}`)
ok(APPLY_MAX_PER_PERSON_PER_DAY > MOST_FROM_ONE_PERSON_IN_A_DAY,
  'and one person may always resubmit at least once',
  `${APPLY_MAX_PER_PERSON_PER_DAY} vs ${MOST_FROM_ONE_PERSON_IN_A_DAY}`)

// --- it has to be wired in, and in the right place ------------------------
const route = readFileSync('app/api/apply/route.ts', 'utf8').replace(/\r\n/g, '\n')
const code = route.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1')

ok(/applyLimitVerdict\(/.test(code), 'the route calls the rule')
ok(/status: 429/.test(code), '  and answers 429 when it refuses')

const atVerdict = code.indexOf('applyLimitVerdict(')
const atFirstWrite = code.indexOf('.insert(')
const atFirstMail = code.indexOf('sendMail(')
ok(atVerdict > 0 && atFirstWrite > 0, 'the route both checks and writes', `check@${atVerdict} write@${atFirstWrite}`)
ok(atVerdict < atFirstWrite, 'the check runs BEFORE the first row is written')
ok(atVerdict < atFirstMail, 'and before a single email is sent')

// The catch must not swallow the application along with the error.
ok(/catch\s*\{[^}]*\}\s*const verdict/.test(code.replace(/\n/g, ' ')),
  'a counting failure falls through to the verdict rather than returning')

console.log(failed === 0 ? '\nAll checks passed.\n' : `\n${failed} CHECKS FAILED\n`)
process.exit(failed === 0 ? 0 : 1)
