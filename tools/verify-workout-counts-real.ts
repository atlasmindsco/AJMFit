/**
 * A workout counts when it FINISHED and something was logged in it.
 *
 * A `workouts` row appears the moment somebody opens a session. That is the
 * right design -- sets need a workout to attach to, and the resume bar needs
 * to know a session is live -- but it means the row is not evidence that
 * anybody trained. 18 of the 171 rows counted as completed on 24 Dec 2026
 * held zero sets, across 8 of the 10 training clients.
 *
 * Two places turned those rows into achievement, and neither checked anything:
 *
 *   app/api/community/leaderboard  counted every row in the month, open ones
 *   included. December's board put d489 third with 6 against 3629's 5; two of
 *   those six were a session with no sets and one still running, so the true
 *   order was 3629 third with 5 and d489 fourth with 4. One client was ranked
 *   above another, BY NAME IN FRONT OF EVERYONE, on two sessions in which
 *   nothing was lifted.
 *
 *   fetchWeekStreak  described itself as "weeks in which this client logged at
 *   least one workout" and then asked only for rows. Opening the app and
 *   logging nothing kept a streak alive. No streak on the board was actually
 *   wrong when this was found -- every empty session fell in a week that also
 *   held real training -- so this one was waiting for a quiet week.
 *
 * app/api/studio/first-workout-notify already had the rule and its comment
 * says why: emailing the coach that somebody finished their first workout,
 * when they opened a screen, sends him to congratulate nothing. That guard is
 * checked here too, because it is the same rule and losing it would be worse
 * than either bug above.
 */
import { readFileSync } from 'fs'

let failed = 0
const ok = (cond: boolean, label: string, extra = '') => {
  if (!cond) failed++
  console.log(`  ${cond ? 'ok  ' : 'FAIL'}  ${label}${extra ? '   ' + extra : ''}`)
}
const read = (f: string) => readFileSync(f, 'utf8').replace(/\r\n/g, '\n')
const codeOnly = (s: string) =>
  s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1')

console.log('\nA workout counts only when it finished and holds a set\n')

const LB = 'app/api/community/leaderboard/route.ts'
const WO = 'lib/workout.ts'
const FW = 'app/api/studio/first-workout-notify/route.ts'

const lb = codeOnly(read(LB))
const wo = codeOnly(read(WO))
const fw = codeOnly(read(FW))

// Anti-vacuous: the things being checked have to be there to check.
ok(/\.from\('workouts'\)/.test(lb), 'the leaderboard queries workouts at all')
ok(/export async function fetchWeekStreak/.test(wo), 'fetchWeekStreak exists')
ok(/\.from\('workouts'\)/.test(fw), 'first-workout-notify queries workouts at all')

// --- the leaderboard ------------------------------------------------------
ok(/workout_sets!inner/.test(lb), 'the leaderboard counts only workouts holding a set')
ok(/\.not\('ended_at', 'is', null\)/.test(lb), '  and only finished ones')
/* The privacy protection already in this file must survive the change.
   It used to be a NARROWING -- read real names, but only for the top eight.
   The board is opt-in now and shows display names, so there is no real name
   left to narrow; the stronger property is that the table holding the real
   name is not read here at all. */
ok(/TOP_N/.test(lb), '  and still caps how many it returns')
ok(!/from\('users'\)/.test(lb), '  and never reads the real name at all')
ok(/leaderboard_opt_in', true/.test(lb), '  and only ranks members who opted in')

// --- the streak -----------------------------------------------------------
const streakFn = wo.slice(wo.indexOf('export async function fetchWeekStreak'))
const body = streakFn.slice(0, streakFn.indexOf('\n}\n') + 1)
ok(body.length > 200, 'the streak body was located', `${body.length} chars`)
ok(/workout_sets!inner/.test(body), 'the streak counts only workouts holding a set')
ok(/\.not\('ended_at', 'is', null\)/.test(body), '  and only finished ones')
ok(/foreignTable: 'workout_sets'/.test(body), '  and does not drag every set back to prove it')
ok(/\.limit\(400\)/.test(body), '  and still bounds the history it reads')

// --- the guard that was already right -------------------------------------
ok(/workout_sets/.test(fw), 'first-workout-notify still checks a set was logged')
// COUNTED, not merely present. This file runs two workouts queries and both
// need the filter; a single `.test()` passed happily while the first guard --
// the one deciding whether this is really their first session -- was deleted,
// because the second query still matched. Found by mutating this check.
const fwGuards = (fw.match(/\.not\('ended_at', 'is', null\)/g) ?? []).length
ok(fwGuards === 2, '  and both its workouts queries require a finished session', `${fwGuards} of 2`)

/* THE THIRD CALL SITE, found 24 Dec 2026 during the redesign.
   The leaderboard and the streak were fixed here; fetchWorkoutsThisWeek --
   the "2 of 7 workouts" on the client's OWN home screen -- was missed, and
   it was wrong in production that same week: one client's screen read 2 when
   only 1 session had a set in it. Counting rows is the bug; this is the
   function that still did it. */
const weekFn = wo.slice(wo.indexOf('export async function fetchWorkoutsThisWeek'))
  .slice(0, 900)
ok(weekFn.length > 100, 'fetchWorkoutsThisWeek exists to be checked')
ok(/workout_sets!inner/.test(weekFn), 'the week count requires at least one logged set')
ok(/\.not\('ended_at', 'is', null\)/.test(weekFn), '  and a finished session')
ok(/foreignTable: 'workout_sets'/.test(weekFn), '  and caps the nested payload')
ok(!/count: 'exact', head: true/.test(weekFn),
  '  and no longer counts rows, which is what made it wrong')

// --- the rule, stated once, so a third counting site has something to copy --
ok(
  /ended_at=not\.is\.null|not\('ended_at', 'is', null\)/.test(lb) &&
    /workout_sets!inner/.test(lb) &&
    /workout_sets!inner/.test(body),
  'both counting sites carry the same rule',
)

console.log(failed === 0 ? '\nAll checks passed.\n' : `\n${failed} CHECKS FAILED\n`)
process.exit(failed === 0 ? 0 : 1)
