/**
 * The digest must count messages the coach has not ANSWERED, not ones he has
 * not OPENED.
 *
 * Until 23 December 2026 the query was `.is('read_at', null)`. Measured that
 * day: all seven client messages ever sent were marked read, so the digest
 * reported nobody waiting — while one client's most recent message had sat
 * 186 days with no reply after it. Opening a message cleared the flag.
 *
 * The failure mode is the nasty kind: the alert goes quietest exactly when
 * somebody has been ignored longest, because being ignored for months and
 * having been opened once are the same state to a read flag.
 *
 * The check-in query, four lines below it in the same `Promise.all`, had this
 * right from the start — `.is('coach_response', null)` asks whether he
 * answered. Two queries side by side, asking different questions. That is why
 * this check pins BOTH: the fixed one, and the sibling that was always right,
 * so a later edit cannot quietly regress either toward the other.
 */

import { readFileSync } from 'node:fs'

let failed = 0
const ok = (cond: boolean, label: string, extra = '') => {
  console.log(`  ${cond ? '✓' : '✖'} ${label}${cond || !extra ? '' : `  — ${extra}`}`)
  if (!cond) failed++
}

const src = readFileSync('app/api/cron/digest/route.ts', 'utf8')
/* Needed: the comments above quote the very filter being banned. */
const code = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')

console.log('\nThe digest counts unanswered messages, not unopened ones\n')

ok(
  /const awaitingReplyRows = /.test(code),
  'the awaiting-reply list exists (anti-vacuous: there is something to check)',
)
ok(
  !/\.is\('read_at', null\)/.test(code),
  'the messages query no longer filters on read_at',
)
ok(
  !/read_at/.test(code),
  'read state is not consulted anywhere in the digest',
)
ok(
  /\.select\('user_id, body, created_at, from_trainer'\)/.test(code),
  'it fetches both directions, so a reply can be detected',
)
ok(
  /lastReplyAt/.test(code) && /from_trainer\) lastReplyAt\.set/.test(code),
  'the latest reply per client is tracked',
)
ok(
  /!m\.from_trainer && Date\.parse\(m\.created_at\) > \(lastReplyAt\.get\(m\.user_id\) \?\? -Infinity\)/.test(code),
  'a client message counts only when no reply came after it',
)
ok(
  /\?\? -Infinity/.test(code),
  'a client who has NEVER had a reply still counts as waiting',
)

/* The sibling that was always correct. If someone "makes them consistent" by
   moving this one to a read flag, that is the same bug in a new place. */
ok(
  /\.is\('coach_response', null\)/.test(code),
  'check-ins still ask whether he ANSWERED',
)

/* The name must not drift back to saying "unread" while meaning something
   else — this file's own comments warn that a guard speaking the old language
   is what drifts. */
ok(!/unreadRows/.test(code), 'nothing is still called unreadRows')
ok(
  /clients waiting on a reply|client waiting on a reply|waiting on a reply/.test(src),
  'the headline still reports people waiting',
)

console.log(failed === 0 ? `\nAll 10 checks passed.\n` : `\n${failed} CHECKS FAILED\n`)
process.exit(failed === 0 ? 0 : 1)
