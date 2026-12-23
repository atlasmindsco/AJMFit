/**
 * The coach's daily digest must say when it is yesterday's news.
 *
 * MEASURED 23 December 2026, from cron_runs: the same subject line went out 20
 * times in a row between 14 and 23 December, and the "3 clients are paying more
 * than once" clause inside it had not changed since 28 November. Across roughly
 * fifty runs since 28 November the digest produced four distinct messages.
 *
 * That matters because the headline IS the subject line. Twenty identical
 * subjects in an inbox are not twenty reports, they are one report already
 * read. At the same moment, of the twelve active clients the app had gone
 * silent on -- the quiet ladder stops at QUIET_CEILING_DAYS = 10 and hands them
 * to the coach by design -- exactly one had ever received an app email and NONE
 * had a coach note. The handoff the design depends on was landing in a message
 * that looked like the last nineteen.
 *
 * WHAT THIS DOES NOT DO, deliberately: it does not stop sending, batch, or
 * decide which days are worth his attention. Suppressing a report because a
 * machine judged it dull is how the one day that mattered gets lost. The mail
 * still goes every run, with the full body. Only the subject gained a prefix
 * saying nothing has moved, so a glance can tell news from repetition.
 */

import { readFileSync } from 'node:fs'

let failed = 0
const ok = (cond: boolean, label: string, extra = '') => {
  console.log(`  ${cond ? '✓' : '✖'} ${label}${cond || !extra ? '' : `  — ${extra}`}`)
  if (!cond) failed++
}

const src = readFileSync('app/api/cron/digest/route.ts', 'utf8')
/* The checks quote the code they look for, so prose must not satisfy them. */
const codeOnly = (s: string) =>
  s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
const code = codeOnly(src)

console.log('\nThe digest tells the coach when nothing has changed\n')

ok(/let subjectPrefix = ''/.test(code), 'a prefix is computed (anti-vacuous: the feature exists)')
ok(
  /subject: `AJM Fit — \$\{subjectPrefix\}\$\{headline\}`/.test(code),
  'the SUBJECT carries it — that is the line read without opening',
)
ok(/\.eq\('job', 'digest'\)/.test(code), 'it compares against previous digest runs')
ok(/\.eq\('ok', true\)/.test(code), 'failed runs are not treated as a previous report')
ok(
  /rows\[0\]\.summary === headline/.test(code),
  'the prefix appears only when the headline actually repeats',
)
ok(/no change in \$\{days\}d/.test(code), 'it says how long it has been static')

/* The whole point is that nothing is hidden. If a future edit makes the digest
   skip sending, or empties the body on a quiet day, these fail. */
ok(
  !/if\s*\(\s*subjectPrefix\s*\)\s*return/.test(code),
  'an unchanged digest is still SENT, never skipped',
)
ok(
  (code.match(/await sendMail\(/g) ?? []).length === 1,
  'there is still exactly one unconditional send',
)
ok(
  /section\('Gone quiet'/.test(code) && /section\('Never trained'/.test(code),
  'the body still carries the full lists',
)

/* The comparison must never be able to stop the mail. */
const start = code.indexOf('let subjectPrefix')
/* Sliced FROM that point. There is an earlier if (dryRun) in the
   nutrition-review branch, and indexOf found that one first, so this read a
   backwards slice, came back empty, and failed. A check that reads the wrong
   region can fail honestly or pass vacuously; this one happened to fail. */
const block = start < 0 ? '' : code.slice(start, code.indexOf('if (dryRun)', start))
ok(/catch\s*\{/.test(block), 'a failed comparison is swallowed, not thrown')

/* The ceiling this whole finding rests on, pinned so a change is noticed. */
const reminders = readFileSync('lib/reminders.ts', 'utf8')
ok(
  /QUIET_CEILING_DAYS = 10/.test(reminders),
  'the app still goes silent at 10 days, which is why the digest is the handoff',
)

console.log(failed === 0 ? `\nAll 11 checks passed.\n` : `\n${failed} CHECKS FAILED\n`)
process.exit(failed === 0 ? 0 : 1)
