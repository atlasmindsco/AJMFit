/**
 * The app may only claim to have emailed somebody when it actually did.
 *
 * FOUND 24 December 2026, following the five clients who have never opened
 * the app. The obvious suspect was the email that was meant to let them in,
 * so the sending path got read rather than assumed. Two defects, both of the
 * same kind: the system's record of what it sent did not depend on sending.
 *
 * ONE. sendMail() warned and returned false when SMTP was not configured.
 * Thirteen of its fifteen call sites never looked at the return value. The
 * two that did -- the invite and the decline -- only catch throws, so for the
 * one failure mode that raises no exception they reported success. The invite
 * route would answer { sent: true } having sent nothing at all. Missing SMTP
 * config is a broken deployment, not a quiet outcome, so it throws now. Every
 * caller was read first: digest returns ok:false, notify-client skips its
 * record() and returns false, invite and decline report not sent.
 *
 * TWO. The reminder path claims a slot in notifications_sent BEFORE sending,
 * which is correct -- it is what stops two cron runs sending the same nudge
 * twice. But two paths returned false after claiming: no email address, and a
 * send that threw. The row stayed. Because occurrence_key is unique, that
 * nudge could never be retried, so one failed send meant a client silently
 * never heard from us again. The claim is now released on both paths.
 *
 * WHAT THIS DOES NOT ESTABLISH: whether this ever fired in production. SMTP is
 * configured locally and the live environment is not visible from here. These
 * are real defects that would hide exactly the failure being investigated;
 * that is not the same as proof they caused it, and the difference matters.
 */

import { readFileSync } from 'node:fs'

let failed = 0
const ok = (cond: boolean, label: string, extra = '') => {
  console.log(`  ${cond ? '✓' : '✖'} ${label}${cond || !extra ? '' : `  — ${extra}`}`)
  if (!cond) failed++
}
/* Line endings are normalised FIRST. Without it the region slicing below
   looked for '\n}\n' in a CRLF file, found nothing, and the checks that read
   that region went vacuous -- they only failed loudly because each one carries
   an anti-vacuous companion. This project's files are CRLF; a check that reads
   a slice of one must say so. */
const codeOnly = (src: string) =>
  src
    .replace(/\r\n/g, '\n')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:])\/\/.*$/gm, '$1')

console.log('\nNo email, no record of an email\n')

const email = codeOnly(readFileSync('lib/email.ts', 'utf8'))
const notify = codeOnly(readFileSync('lib/notify-client.ts', 'utf8'))

/* ONE: an unconfigured transport is an error, not a return value. */
const guard = email.slice(email.indexOf('if (!transport)'), email.indexOf('if (!transport)') + 260)
ok(guard.length > 20, 'the missing-transport guard was found (anti-vacuous)')
ok(/throw new Error/.test(guard), 'a missing transport THROWS')
ok(!/return false/.test(guard), 'and never quietly returns false')

/* TWO: the claim is given back whenever the email did not happen. */
ok(/async function unclaim\(/.test(notify), 'there is a way to release a claimed slot')
ok(
  /\.from\('notifications_sent'\)\s*\.delete\(\)/.test(notify.replace(/\s+/g, ' ').replace(/ \./g, '\n.')) ||
    /notifications_sent'\)\s*\.delete/.test(notify),
  'releasing actually deletes the row',
)
const unclaimCalls = (notify.match(/await unclaim\(/g) ?? []).length
ok(unclaimCalls >= 2, 'it is called on BOTH failure paths', `${unclaimCalls} call(s)`)

/* The reminder function must not be able to return false after claiming
   without releasing. Checked by region rather than by eye. */
const claimAt = notify.indexOf('claimed = await claim(')
ok(claimAt > 0, 'the claim-then-send flow was found (anti-vacuous)')
/* From the point the slot is held. A claim that errored is not released: we
   cannot tell whose it is, and one missed nudge beats the same one twice. */
const afterClaim = notify.slice(notify.indexOf('if (!claimed) return', claimAt))
const body = afterClaim.slice(0, afterClaim.indexOf('\n}\n') + 3)
/* sendReminder used to answer with a bare boolean and now answers with a
   word -- 'sent', 'already_sent', 'no_email' or 'failed' -- because a plain
   false meant three unrelated things and the cron summary could not tell
   them apart. This check counted `return false`, so when those became words
   it found zero exits and refused to pass vacuously, which is the
   anti-vacuous guard doing its job. Counting the words now, and `return
   false` too, so a revert does not slip past. */
const notSent = /return (?:false|'(?:already_sent|no_email|failed)')/g
const returnsFailure = (body.match(notSent) ?? []).length
const releases = (body.match(/await unclaim\(/g) ?? []).length
ok(returnsFailure > 1, 'the flow has failure exits to check (anti-vacuous)', `${returnsFailure}`)
ok(
  releases >= returnsFailure - 1,
  'every failure exit after the claim releases it (the duplicate check returns before claiming)',
  `${releases} release(s) for ${returnsFailure} exits that did not send`,
)

/* The claim must still come FIRST. Releasing is not a licence to send twice. */
ok(
  notify.indexOf('claimed = await claim(') < notify.indexOf('await unclaim('),
  'the claim still happens before any send — duplicates stay impossible',
)

/* And record() must still sit after the send, so a throw skips it. */
const coachFn = notify.slice(0, claimAt)
const sendAt = coachFn.lastIndexOf('await sendMail(')
const recordAt = coachFn.lastIndexOf('await record(')
ok(sendAt > 0 && recordAt > sendAt, 'the ledger is written AFTER the send, never before')

console.log(failed === 0 ? `\nAll checks passed.\n` : `\n${failed} CHECKS FAILED\n`)
process.exit(failed === 0 ? 0 : 1)
