/**
 * "Never trained" and "never got in" are not the same client.
 *
 * FOUND 23 December 2026, while checking row-level security. The RLS audit
 * came back clean, but the query that proved it also showed this: of the eight
 * clients who have never logged a workout, FIVE with active subscriptions had
 * never opened a single screen in the app. Ever. The oldest signed up 250 days
 * earlier, on 18 April 2026.
 *
 * The digest could not see the difference. Its row for a client who had signed
 * in thirty times and not trained was word for word the row for a client who
 * had never managed to log in: "joined N days ago, never trained". It knew
 * about workouts, signup dates and assigned programs, and nothing about
 * whether the person had ever reached the app.
 *
 * Those two need opposite responses. One is a conversation about what is in
 * the way. The other is somebody who never reached the door -- an invite that
 * never arrived, a password that never worked -- and no coaching fixes it.
 *
 * This is the SAME MISTAKE as counting unread messages instead of unanswered
 * ones (see verify-digest-unanswered.ts): measuring the signal that is easy to
 * collect rather than the one that means something. Twice now. Worth saying
 * out loud rather than quietly fixing again.
 */

import { readFileSync } from 'node:fs'
import { neverTrainedLabel, splitQuiet } from '@/lib/coach-digest'

let failed = 0
const ok = (cond: boolean, label: string, extra = '') => {
  console.log(`  ${cond ? '✓' : '✖'} ${label}${cond || !extra ? '' : `  — ${extra}`}`)
  if (!cond) failed++
}
const codeOnly = (src: string) =>
  src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1')

console.log('\nA client who never got in is not a client who never trained\n')

const base = { lastWorkoutDate: null, signedUpAt: '2026-04-18T00:00:00Z', hasProgram: true }
const TODAY = '2026-12-23'

const got = splitQuiet([{ ...base, userId: 'a', hasOpenedApp: true }], TODAY)
const not = splitQuiet([{ ...base, userId: 'b', hasOpenedApp: false }], TODAY)
ok(got.neverTrained.length === 1 && not.neverTrained.length === 1, 'both land in the never-trained list (anti-vacuous)')

const labelGot = neverTrainedLabel(got.neverTrained[0])
const labelNot = neverTrainedLabel(not.neverTrained[0])
ok(labelGot !== labelNot, 'the two read DIFFERENTLY — the whole point', `${labelGot} / ${labelNot}`)
ok(/never opened the app/.test(labelNot), 'the one who never got in says so', labelNot)
ok(!/never opened the app/.test(labelGot), 'the one who did get in does NOT say so', labelGot)
ok(/never trained/.test(labelGot), 'the one who got in is still reported as never trained', labelGot)
ok(/249|250/.test(labelNot), 'the row still carries how long it has been', labelNot)

/* Never opening outranks the program note: a client who cannot get in is not
   waiting on a program. If both phrases appear the row gets longer and the
   coach has to decide which matters, which is the job being done for him. */
const neither = splitQuiet([{ ...base, userId: 'c', hasProgram: false, hasOpenedApp: false }], TODAY)
ok(
  !/nothing assigned/.test(neverTrainedLabel(neither.neverTrained[0])),
  'never-opened replaces the program note rather than stacking with it',
  neverTrainedLabel(neither.neverTrained[0]),
)
const noProgram = splitQuiet([{ ...base, userId: 'd', hasProgram: false, hasOpenedApp: true }], TODAY)
ok(
  /nothing assigned/.test(neverTrainedLabel(noProgram.neverTrained[0])),
  'but the program note still appears for someone who HAS got in',
  neverTrainedLabel(noProgram.neverTrained[0]),
)

/* An unknown signup age must not become a fake number. */
const unknown = splitQuiet([{ ...base, userId: 'e', signedUpAt: null, hasOpenedApp: false }], TODAY)
const labelUnknown = neverTrainedLabel(unknown.neverTrained[0])
ok(!/-1|NaN|undefined/.test(labelUnknown), 'an unknown signup date never prints a junk number', labelUnknown)
ok(/never opened the app/.test(labelUnknown), 'and still says they never got in', labelUnknown)

/* The digest must actually supply the field; a type that compiles with a
   hard-coded false would pass every check above and report nothing. */
const digest = codeOnly(readFileSync('app/api/cron/digest/route.ts', 'utf8'))
ok(/from\('screen_views'\)/.test(digest), 'the digest reads screen_views for its evidence')
ok(/hasOpenedApp: everOpened\.has\(id\)/.test(digest), 'and passes the real answer, not a constant')
ok(
  !/hasOpenedApp: (true|false)\b/.test(digest),
  'hasOpenedApp is never hard-coded',
)

console.log(failed === 0 ? `\nAll checks passed.\n` : `\n${failed} CHECKS FAILED\n`)
process.exit(failed === 0 ? 0 : 1)
